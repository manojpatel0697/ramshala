// Express app: security headers, JSON API under /api, and the web app (public/) for everything else.
import express from 'express';
import cookieParser from 'cookie-parser';
import { existsSync } from 'node:fs';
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
  app.set('trust proxy', 2); // CloudFront → app
  app.use(requestContext);

  app.get('/api/health', async (_req, res) => {
    try { await pool.query('SELECT 1'); res.json({ ok: true, db: 'up' }); } catch { res.status(503).json({ ok: false, db: 'down' }); }
  });

  // Only accept traffic that came through our CloudFront distribution.
  if (config.originVerify) app.use((req, res, next) => (safeEqual(req.get('x-origin-verify') || '', config.originVerify) ? next() : res.status(403).send('Forbidden')));

  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'microphone=(self), camera=(self), geolocation=()',
      ...(config.isProd ? { 'Strict-Transport-Security': 'max-age=63072000; includeSubDomains' } : {}),
    });
    next();
  });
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

  app.use('/api', loadSession);
  app.use('/api', waRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api', authRoutes, ownerRoutes, workRoutes);
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found')));

  // Web app
  if (existsSync(PUBLIC_DIR)) {
    app.use(express.static(PUBLIC_DIR, { index: false, maxAge: '1h', setHeaders: (res, p) => { if (p.endsWith('.html')) res.set('Cache-Control', 'no-cache'); } }));
    const index = join(PUBLIC_DIR, 'index.html');
    app.get(['/', '/app', '/app/{*rest}'], (_req, res) => res.set('Cache-Control', 'no-cache').sendFile(index));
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
