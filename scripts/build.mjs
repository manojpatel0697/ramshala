// Builds public/index.html from the source modules:
//   src/index.html (page skeleton) + src/styles/*.css + src/js/*.js (in file-name order) + inlined logo.
// The JS modules share one global scope (classic script), so their numeric prefixes define load order.
import { readFileSync, writeFileSync, mkdirSync, existsSync, cpSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { transformSync } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(root, p), 'utf8');
const ordered = dir => readdirSync(join(root, dir)).filter(f => /^\d\d-.*\.(css|js)$/.test(f)).sort();

export function assemble() {
  const css = ordered('src/styles').map(f => read(`src/styles/${f}`).replace(/\n$/, '')).join('\n');
  const js = ordered('src/js').map(f => read(`src/js/${f}`).replace(/\n$/, '')).join('\n');
  // Catch syntax errors at build time rather than in the browser.
  try { new Function(js); } catch (e) { throw new Error('JavaScript syntax error in src/js: ' + e.message); }
  // Minify. Top-level names are kept (the modules share one global scope).
  const minJs = transformSync(js, { loader: 'js', minifyWhitespace: true, minifySyntax: true, target: 'es2020', legalComments: 'none' }).code;
  const minCss = transformSync(css, { loader: 'css', minify: true }).code;
  const ga4 = /^G-[A-Z0-9]{4,12}$/.test(process.env.GA4_ID || '') ? process.env.GA4_ID : '';
  let html = read('src/index.html').replace('{{CSS}}', () => minCss).replace('{{JS}}', () => minJs.replace("'{{GA4}}'", JSON.stringify(ga4)).replace('"{{GA4}}"', JSON.stringify(ga4)));
  const b64 = p => readFileSync(join(root, 'src/assets', p)).toString('base64');
  for (const [key, file] of Object.entries({ LOGOPNG: 'brand/logo-mark.png', LOGO: 'brand/logo-mark.webp' })) html = html.split(`{{${key}}}`).join(b64(file));
  // Content Security Policy: only this page's own inline script (by hash) and files from our own origin may run.
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  const csp = ["default-src 'self'", `script-src 'self' ${inline.join(' ')}${ga4 ? ' https://www.googletagmanager.com' : ''}`, "style-src 'self' 'unsafe-inline'", `img-src 'self' data: blob:${ga4 ? ' https://*.google-analytics.com https://*.googletagmanager.com' : ''}`, "font-src 'self'",
    `connect-src 'self'${ga4 ? ' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com' : ''}`, "media-src 'self' blob:", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'"].join('; ');
  // <meta> CSP cannot carry frame-ancestors (the server sends it as a header; X-Frame-Options covers Vercel).
  html = html.replace('{{CSP}}', csp.replace("; frame-ancestors 'none'", ''));
  if (/\{\{[A-Z0-9]+\}\}/.test(html)) throw new Error('Unreplaced placeholder left in the page');
  return { html, csp };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { html, csp } = assemble();
  mkdirSync(join(root, 'public'), { recursive: true });
  writeFileSync(join(root, 'public/index.html'), html);
  writeFileSync(join(root, 'public/csp.txt'), csp + '\n'); // the server sends this as the CSP header
  if (existsSync(join(root, 'src/img'))) cpSync(join(root, 'src/img'), join(root, 'public/img'), { recursive: true });
  // Self-host the PDF and chart libraries (no dependency on an outside CDN).
  const vendor = { 'jspdf.umd.min.js': 'jspdf/dist/jspdf.umd.min.js', 'jspdf.plugin.autotable.min.js': 'jspdf-autotable/dist/jspdf.plugin.autotable.min.js', 'apexcharts.min.js': 'apexcharts/dist/apexcharts.min.js' };
  mkdirSync(join(root, 'public/vendor'), { recursive: true });
  mkdirSync(join(root, 'public/fonts'), { recursive: true });
  const font = join(root, 'node_modules/@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2');
  if (existsSync(font)) cpSync(font, join(root, 'public/fonts/outfit-latin-wght-normal.woff2'));
  for (const [out, src] of Object.entries(vendor)) {
    const f = join(root, 'node_modules', src);
    if (existsSync(f)) writeFileSync(join(root, 'public/vendor', out), readFileSync(f, 'utf8').replace(/\n?\/\/# sourceMappingURL=\S+\s*$/, '\n'));
    else if (!existsSync(join(root, 'public/vendor', out))) throw new Error('Run npm install first (missing ' + src + ')');
  }
  // Legal pages, 404 and icons.
  const layout = read('src/pages/_layout.html'); let pages = 0;
  for (const f of readdirSync(join(root, 'src/pages')).filter(f => f.endsWith('.html') && !f.startsWith('_'))) {
    const src = read(`src/pages/${f}`); const meta = Object.fromEntries((src.match(/<!--([^>]*)-->/)?.[1] || '').split('|').map(x => x.split(':').map(y => y.trim())).filter(x => x[1]).map(([k, ...v]) => [k, v.join(':')]));
    const out = layout.replace('{{TITLE}}', meta.title || 'Ramshala').replace('{{DESCRIPTION}}', meta.description || '').replace('{{ROBOTS}}', meta.robots || 'index,follow').replace('{{BODY}}', src.replace(/<!--[^>]*-->\n?/, ''));
    writeFileSync(join(root, 'public', f), out); pages++;
  }
  for (const f of ['favicon.svg', 'favicon-32.png', 'apple-touch-icon.png', 'og-image.png', 'favicon.ico']) if (existsSync(join(root, 'src/assets/brand', f))) cpSync(join(root, 'src/assets/brand', f), join(root, 'public', f));
  console.log(`${pages} pages written`);
  console.log(`public/index.html written (${(html.length / 1024).toFixed(0)} KB) from ${ordered('src/js').length} JS and ${ordered('src/styles').length} CSS modules`);
}
