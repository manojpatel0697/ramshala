// Express app: security headers, JSON API under /api, and the web app (public/) for everything else.
import payRoutes from './routes/pay.js';
import express from 'express';
import cookieParser from 'cookie-parser';
import { existsSync, readFileSync } from 'node:fs';
import rateLimit from 'express-rate-limit';
import compression from 'compression';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { config } from './config.js';
import { pool } from './db.js';
import { loadSession } from './auth.js';
import { logger } from './logger.js';
import { requestContext } from './middleware.js';
import { HttpError } from './http.js';
import { safeEqual } from './services/crypto.js';
import authRoutes from './routes/auth.js';
import ownerRoutes from './routes/owner/index.js';
import workRoutes from './routes/work.js';
import waRoutes from './routes/whatsapp.js';
import adminRoutes from './routes/admin.js';

const here = dirname(fileURLToPath(import.meta.url));
export const PUBLIC_DIR = process.env.PUBLIC_DIR || join(here, '..', '..', 'public');

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // Exactly one proxy (CloudFront) sits in front of the app: trust only the address it appends,
  // so a client can't fake its IP with its own X-Forwarded-For header to dodge rate limits.
  app.set('trust proxy', 1);
  app.use(requestContext);
  app.use(compression());

  app.get('/api/health', async (_req, res) => {
    try { await pool.query('SELECT 1'); res.json({ ok: true, db: 'up' }); } catch { res.status(503).json({ ok: false, db: 'down' }); }
  });

  // Only accept traffic that came through our CloudFront distribution.
  if (config.originVerify) app.use((req, res, next) => (safeEqual(req.get('x-origin-verify') || '', config.originVerify) ? next() : res.status(403).send('Forbidden')));

  // Content Security Policy built with the page (only our own scripts may run), plus the usual hardening headers.
  const cspFile = join(PUBLIC_DIR, 'csp.txt');
  const csp = (existsSync(cspFile) ? readFileSync(cspFile, 'utf8').trim() : "default-src 'self'; object-src 'none'; frame-ancestors 'none'") + (config.isProd ? '; upgrade-insecure-requests' : '');
  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy': csp,
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'microphone=(self), camera=(self), geolocation=(), payment=(), usb=()',
      'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin',
      ...(config.isProd ? { 'Strict-Transport-Security': 'max-age=63072000; includeSubDomains' } : {}),
    });
    next();
  });
  // Rate limits (per IP): overall API, AI endpoints (cost), admin.
  const limit = (windowMs, max, msg) => rateLimit({ windowMs, limit: max, standardHeaders: true, legacyHeaders: false, message: { error: msg } });
  app.use('/api', (req, res, next) => (req.path.startsWith('/whatsapp/') || req.path === '/health' ? next() : apiLimiter(req, res, next)));
  const apiLimiter = limit(60_000, +(process.env.RATE_API_PER_MIN || 600), 'Too many requests. Please slow down and try again in a minute.');
  app.use(['/api/ai', '/api/voice', '/api/ocr'], limit(60_000, +(process.env.RATE_AI_PER_MIN || 60), 'Too many questions at once. Please wait a minute.'));
  app.use('/api/admin', limit(60_000, 30, 'Too many admin requests.'));
  app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => { if (req.url.startsWith('/api/whatsapp')) req.rawBody = Buffer.from(buf); } }));
  app.use(cookieParser());

  // CSRF guard: browsers send Origin on cross-site POSTs; refuse ones from other sites.
  app.use('/api', (req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || req.path.startsWith('/whatsapp/') || req.path.startsWith('/admin/')) return next();
    const origin = req.get('origin'); if (!origin) return next();
    const hosts = [req.get('x-forwarded-host'), req.get('host'), ...[config.publicUrl, ...config.allowedOrigins].map(u => { try { return new URL(u).host; } catch { return null; } })].filter(Boolean);
    try { if (hosts.includes(new URL(origin).host)) return next(); } catch {}
    next(new HttpError(403, 'Cross-site request refused'));
  });

  app.use(payRoutes); // public UPI pay page /pay/<token>
  app.use('/api', loadSession);
  app.use('/api', waRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api', authRoutes, ownerRoutes, workRoutes);
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found')));

  // Web app
  if (existsSync(PUBLIC_DIR)) {
    const origin = req => config.publicUrl && !config.publicUrl.includes('localhost') ? config.publicUrl.replace(/\/$/, '') : `${req.protocol}://${req.get('x-forwarded-host') || req.get('host')}`;
    // Search engines: index the public pages, keep the app and API out.
    app.get('/robots.txt', (req, res) => res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /app\nDisallow: /api/\n\nSitemap: ${origin(req)}/sitemap.xml\n`));
    app.get('/sitemap.xml', (req, res) => {
      const o = origin(req); const pages = ['/', '/privacy', '/terms', '/refund', '/cookies', '/grievance'];
      res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map(p => `  <url><loc>${o}${p}</loc></url>`).join('\n')}\n</urlset>\n`);
    });
    app.use(express.static(PUBLIC_DIR, {
      index: false, extensions: ['html'], dotfiles: 'deny',
      setHeaders: (res, p) => res.set('Cache-Control', p.endsWith('.html') ? 'no-cache' : /\/(vendor|fonts|img)\//.test(p) ? 'public, max-age=2592000' : 'public, max-age=3600'),
    }));
    const index = readFileSync(join(PUBLIC_DIR, 'index.html'), 'utf8');
    const page = (req, res) => { const o = origin(req);
      res.set('Cache-Control', 'no-cache').type('html').send(index.replace('<link rel="canonical" href="/">', `<link rel="canonical" href="${o}/">`)
        .replace('<meta property="og:url" content="/">', `<meta property="og:url" content="${o}/">`).replaceAll('content="/og-image.png"', `content="${o}/og-image.png"`)); };
    app.get('/', page);
    app.get(['/app', '/app/{*rest}'], (req, res) => { res.set('X-Robots-Tag', 'noindex'); page(req, res); });
    const notFound = join(PUBLIC_DIR, '404.html');
    app.use((req, res, next) => (req.method === 'GET' && existsSync(notFound) && !req.path.startsWith('/api') ? res.status(404).sendFile(notFound) : next()));
  }

  // Errors → JSON
  app.use((err, req, res, _next) => {
    if (err.name === 'MulterError') err = new HttpError(400, err.code === 'LIMIT_FILE_SIZE' ? 'That file is too large' : 'Upload failed: ' + err.message);
    const status = err.status || err.statusCode || 500;
    if (status >= 500) logger.error('request failed', { id: req.id, method: req.method, path: req.originalUrl, err });
    const msg = status >= 500 && !(err instanceof HttpError) ? 'Something went wrong. Please try again.' : err.type === 'entity.too.large' ? 'That file is too large' : err.type === 'entity.parse.failed' ? 'Invalid request body' : err.message;
    res.status(status).json({ error: msg, code: err.code, requestId: status >= 500 ? req.id : undefined });
  });
  return app;
}
