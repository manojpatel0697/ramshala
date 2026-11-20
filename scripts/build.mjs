// Builds public/index.html from the source modules:
//   src/index.html (page skeleton) + src/styles/*.css + src/js/*.js (in file-name order) + inlined logo.
// The JS modules share one global scope (classic script), so their numeric prefixes define load order.
import { readFileSync, writeFileSync, mkdirSync, existsSync, cpSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(root, p), 'utf8');
const ordered = dir => readdirSync(join(root, dir)).filter(f => /^\d\d-.*\.(css|js)$/.test(f)).sort();

export function assemble() {
  const css = ordered('src/styles').map(f => read(`src/styles/${f}`).replace(/\n$/, '')).join('\n');
  const js = ordered('src/js').map(f => read(`src/js/${f}`).replace(/\n$/, '')).join('\n');
  let html = read('src/index.html').replace('{{CSS}}', () => css).replace('{{JS}}', () => js);
  const b64 = p => readFileSync(join(root, 'src/assets', p)).toString('base64');
  for (const [key, file] of Object.entries({ LOGOPNG: 'brand/logo-mark.png', LOGO: 'brand/logo-mark.webp' })) html = html.split(`{{${key}}}`).join(b64(file));
  if (/\{\{[A-Z0-9]+\}\}/.test(html)) throw new Error('Unreplaced placeholder left in the page');
  // Catch syntax errors at build time rather than in the browser.
  try { new Function(js); } catch (e) { throw new Error('JavaScript syntax error in src/js: ' + e.message); }
  return html;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const html = assemble();
  mkdirSync(join(root, 'public'), { recursive: true });
  writeFileSync(join(root, 'public/index.html'), html);
  if (existsSync(join(root, 'src/img'))) cpSync(join(root, 'src/img'), join(root, 'public/img'), { recursive: true });
  // Self-host the PDF and chart libraries (no dependency on an outside CDN).
  const vendor = { 'jspdf.umd.min.js': 'jspdf/dist/jspdf.umd.min.js', 'jspdf.plugin.autotable.min.js': 'jspdf-autotable/dist/jspdf.plugin.autotable.min.js', 'apexcharts.min.js': 'apexcharts/dist/apexcharts.min.js' };
  mkdirSync(join(root, 'public/vendor'), { recursive: true });
  for (const [out, src] of Object.entries(vendor)) {
    const f = join(root, 'node_modules', src);
    if (existsSync(f)) cpSync(f, join(root, 'public/vendor', out));
    else if (!existsSync(join(root, 'public/vendor', out))) throw new Error('Run npm install first (missing ' + src + ')');
  }
  console.log(`public/index.html written (${(html.length / 1024).toFixed(0)} KB) from ${ordered('src/js').length} JS and ${ordered('src/styles').length} CSS modules`);
}
