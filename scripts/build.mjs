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
console.log(`public/index.html written (${(html.length / 1024).toFixed(0)} KB)`);
