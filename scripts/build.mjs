// Builds public/index.html: inlines the centre logo into src/app.html so the app is one self-contained file.
import { readFileSync, writeFileSync, mkdirSync, existsSync, cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const b64 = (p) => readFileSync(join(root, 'src/assets', p)).toString('base64');
const assets = {
  LOGOPNG: 'brand/logo-mark.png',
  LOGO: 'brand/logo-mark.webp',
};
let html = readFileSync(join(root, 'src/app.html'), 'utf8');
for (const [key, file] of Object.entries(assets)) html = html.split(`{{${key}}}`).join(b64(file));
if (/\{\{[A-Z0-9]+\}\}/.test(html)) throw new Error('Unreplaced placeholder left in src/app.html');
mkdirSync(join(root, 'public'), { recursive: true });
writeFileSync(join(root, 'public/index.html'), html);
if (existsSync(join(root, 'src/img'))) cpSync(join(root, 'src/img'), join(root, 'public/img'), { recursive: true });
// Self-host the PDF and chart libraries (no dependency on an outside CDN).
const vendor = { 'jspdf.umd.min.js': 'jspdf/dist/jspdf.umd.min.js', 'jspdf.plugin.autotable.min.js': 'jspdf-autotable/dist/jspdf.plugin.autotable.min.js', 'apexcharts.min.js': 'apexcharts/dist/apexcharts.min.js' };
mkdirSync(join(root, 'public/vendor'), { recursive: true });
for (const [out, src] of Object.entries(vendor)) { const f = join(root, 'node_modules', src); if (existsSync(f)) cpSync(f, join(root, 'public/vendor', out)); else if (!existsSync(join(root, 'public/vendor', out))) throw new Error('Run npm install first (missing ' + src + ')'); }
console.log(`public/index.html written (${(html.length / 1024).toFixed(0)} KB)`);
