// Marks-sheet photo → rows, read on our own server (no outside service, no per-photo cost).
// Engine: PaddleOCR v4 (open source, MIT/Apache-2.0) via ONNX. Steps: straighten the photo,
// read every text box, group boxes into table rows, then take "name … score" from each row.
import Ocr from '@gutenye/ocr-node';
import sharp from 'sharp';
import { config } from '../config.js';
import { fuzzy } from './brain.js';

export const ocrEnabled = () => config.ocrProvider !== 'none';

let engine; // loaded once (~1 GB), on the first photo
let queue = Promise.resolve(); // one photo at a time keeps memory flat

/** Tilt of the page in degrees (projection-profile method): the angle where text lines form the sharpest stripes. */
export async function tiltOf(img) {
  const m = await sharp(img).metadata(); const cx = Math.round(m.width * 0.15), cy = Math.round(m.height * 0.15); // skip photo edges
  const { data, info } = await sharp(img).extract({ left: cx, top: cy, width: m.width - 2 * cx, height: m.height - 2 * cy }).grayscale().resize({ width: 400 }).normalise().raw().toBuffer({ resolveWithObject: true });
  const ink = []; for (let i = 0; i < data.length; i++) if (data[i] < 110) ink.push([(i % info.width) - info.width / 2, Math.floor(i / info.width) - info.height / 2]);
  let best = 0, top = -1;
  for (let d = -10; d <= 10; d += 0.25) {
    const r = d * Math.PI / 180, s = Math.sin(r), c = Math.cos(r), h = new Float64Array(info.height * 2);
    for (const [x, y] of ink) { const k = Math.round(x * s + y * c + info.height); if (k >= 0 && k < h.length) h[k]++; }
    let score = 0; for (let k = 1; k < h.length; k++) score += (h[k] - h[k - 1]) ** 2;
    if (score > top) { top = score; best = d; }
  }
  return best;
}

/** Text boxes → lines of text, top to bottom, each read left to right. */
export function linesFromBoxes(texts) {
  const items = texts.map(t => { const ys = t.box.map(p => p[1]); return { text: t.text, conf: t.mean, x: Math.min(...t.box.map(p => p[0])), y: (Math.min(...ys) + Math.max(...ys)) / 2, h: Math.max(...ys) - Math.min(...ys) }; }).sort((a, b) => a.y - b.y);
  const rows = [];
  for (const it of items) {
    const r = rows.at(-1);
    if (r && Math.abs(it.y - r.y) < Math.max(it.h, r.h) * 0.6) { r.items.push(it); r.y = (r.y + it.y) / 2; r.h = Math.max(r.h, it.h); } else rows.push({ y: it.y, h: it.h, items: [it] });
  }
  return rows.map(r => { r.items.sort((a, b) => a.x - b.x); return { text: r.items.map(i => i.text).join(' '), conf: Math.round(100 * Math.min(...r.items.map(i => i.conf))) }; });
}

/** Lines → [{name, score, conf}] plus any "out of" and test name found on the page. */
export function rowsFromLines(lines) {
  const all = lines.map(l => l.text).join('\n');
  const max = +((all.match(/out\s*of\s*[:-]?\s*(\d{1,3})/i) || [])[1] || 0) || null;
  const testName = ((all.match(/test\s*[:-]\s*([A-Za-z0-9 ]{3,30})/i) || [])[1] || '').trim() || null;
  const rows = [];
  for (const l of lines) {
    const m = l.text.match(/^\s*(?:\d{1,3}[.)]?\s+)?([A-Za-z][A-Za-z .']{1,40}?)\s+(\d{1,3}(?:\.5)?)\s*$/);
    if (m && !/out of|total|date|batch|roll|name|marks/i.test(l.text)) rows.push({ name: m[1].trim(), score: +m[2], conf: l.conf });
  }
  return { rows, max, testName };
}

/** Run one job with the reader, one photo at a time. */
function withEngine(fn) {
  if (!ocrEnabled()) { const e = new Error('Photo reading is not switched on for this server.'); e.status = 501; throw e; }
  const job = queue.then(async () => fn(engine ||= await Ocr.create()));
  queue = job.catch(() => {});
  return job;
}
const rgba = async img => { const { data, info } = await sharp(img).toColourspace('srgb').ensureAlpha(1).raw().toBuffer({ resolveWithObject: true }); return { data, width: info.width, height: info.height }; };

/** All text in an image, line by line (used for payment screenshots). */
export const readText = imageBytes => withEngine(async eng => linesFromBoxes((await eng.detect(await rgba(await sharp(imageBytes).rotate().toBuffer()))).texts).map(l => l.text).join('\n'));

/** Read a marks-sheet photo. Returns {rows, max, testName}. */
export function readSheet(imageBytes) {
  return withEngine(async eng => {
    const upright = await sharp(imageBytes).rotate().toBuffer(); // phone EXIF orientation
    const clean = await sharp(upright).rotate(await tiltOf(upright), { background: '#ffffff' }).grayscale().normalise().png().toBuffer();
    return rowsFromLines(linesFromBoxes((await eng.detect(await rgba(clean))).texts));
  });
}

/** Build the same review structure the voice parser returns. */
export function reviewFromRows({ rows, max, testName }, pool, batchId) {
  return {
    raw: 'photo', batch_id: batchId, name: testName || 'Class Test', max: max || null, errors: rows.length ? [] : ['No names with marks could be read from the photo. Try a straighter, brighter photo.'],
    rows: rows.map((r, i) => {
      const f = fuzzy(r.name, pool);
      const unsure = r.conf < 85 || f.status !== 'ok';
      return { kind: 'mark', heard: `Row ${i + 1}: ${r.name} · ${r.score}${r.conf < 85 ? ' (unclear)' : ''}`, sid: f.s ? f.s.id : '', score: r.score, sim: f.sim, status: f.s ? (unsure ? 'unsure' : 'ok') : 'nomatch', warn: max && r.score > max ? `more than ${max}` : '' };
    }),
  };
}
