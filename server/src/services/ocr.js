// Marks-sheet photo → rows. Uses Amazon Textract (AnalyzeDocument, TABLES) on AWS.
// Each table row is read as: [roll] name ... score. Numbers are matched to the batch's students.
import { TextractClient, AnalyzeDocumentCommand } from '@aws-sdk/client-textract';
import { config } from '../config.js';
import { fuzzy } from './brain.js';

let tx;
const client = () => (tx ||= new TextractClient({ region: config.awsRegion }));

export const ocrEnabled = () => config.ocrProvider === 'textract';

export async function analyze(imageBytes) {
  if (!ocrEnabled()) { const e = new Error('Photo reading is not switched on for this server.'); e.status = 501; throw e; }
  return client().send(new AnalyzeDocumentCommand({ Document: { Bytes: imageBytes }, FeatureTypes: ['TABLES'] }));
}

const textOf = (blk, byId) => (blk.Relationships || []).filter(r => r.Type === 'CHILD').flatMap(r => r.Ids).map(id => byId[id]).filter(b => b && (b.BlockType === 'WORD' || b.BlockType === 'SELECTION_ELEMENT')).map(b => b.Text || '').join(' ').trim();
const confOf = (blk, byId) => { const w = (blk.Relationships || []).filter(r => r.Type === 'CHILD').flatMap(r => r.Ids).map(id => byId[id]).filter(b => b && b.BlockType === 'WORD'); return w.length ? Math.min(...w.map(b => b.Confidence || 0)) : 0; };

/** Turn a Textract response into [{name, score, conf}] plus any 'out of' and test name found on the page. */
export function rowsFromTextract(resp) {
  const blocks = resp.Blocks || []; const byId = Object.fromEntries(blocks.map(b => [b.Id, b]));
  const lines = blocks.filter(b => b.BlockType === 'LINE').map(b => b.Text).join('\n');
  const max = +((lines.match(/out\s*of\s*[:\-]?\s*(\d{1,3})/i) || [])[1] || 0) || null;
  const testName = ((lines.match(/test\s*[:\-]\s*([A-Za-z0-9 ]{3,30})/i) || [])[1] || '').trim() || null;
  const rows = [];
  for (const table of blocks.filter(b => b.BlockType === 'TABLE')) {
    const cells = (table.Relationships || []).filter(r => r.Type === 'CHILD').flatMap(r => r.Ids).map(id => byId[id]).filter(b => b && b.BlockType === 'CELL');
    const grid = {}; cells.forEach(c => { (grid[c.RowIndex] ||= {})[c.ColumnIndex] = { text: textOf(c, byId), conf: confOf(c, byId) }; });
    for (const r of Object.keys(grid).map(Number).sort((a, b) => a - b)) {
      const cols = Object.keys(grid[r]).map(Number).sort((a, b) => a - b).map(k => grid[r][k]);
      const nameCell = cols.find(c => /[A-Za-z]{2,}/.test(c.text) && !/^(name|roll|marks?|score|total|sl|no)\b/i.test(c.text));
      const numCells = cols.filter(c => c !== nameCell && /\d/.test(c.text));
      const scoreCell = numCells.at(-1);
      if (!nameCell || !scoreCell) continue;
      const n = scoreCell.text.replace(/\s+/g, '').match(/\d{1,3}(?:\.5)?/);
      if (!n) continue;
      rows.push({ name: nameCell.text.replace(/[^A-Za-z .']/g, '').trim(), score: +n[0], conf: Math.round(Math.min(nameCell.conf, scoreCell.conf)) });
    }
  }
  // No table found: fall back to "Name ... 23" lines.
  if (!rows.length) {
    for (const l of lines.split('\n')) {
      const m = l.match(/^\s*(?:\d{1,3}[.)\s]+)?([A-Za-z][A-Za-z .']{1,40}?)\s+(\d{1,3}(?:\.5)?)\s*$/);
      if (m && !/out of|total|date|batch/i.test(l)) rows.push({ name: m[1].trim(), score: +m[2], conf: 80 });
    }
  }
  return { rows, max, testName };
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
