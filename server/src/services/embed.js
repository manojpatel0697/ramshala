// In-house text embeddings (no paid API): feature hashing of word stems, word bigrams and
// character trigrams into 384 dimensions, L2-normalised. Stored in pgvector and searched with
// cosine distance. Fast, free and good enough for "find the related paragraph" on a centre's
// own documents. The column size matches bge-small-en (384) so a neural model can replace this
// later without a schema change.
import { toks } from './brain.js';

export const DIM = 384;

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

export function embed(text) {
  const v = new Float32Array(DIM);
  const t = toks(text);
  const add = (f, w) => { const h = fnv1a(f); v[h % DIM] += (h & 0x80000000 ? -1 : 1) * w; };
  t.forEach((w, i) => {
    add('w:' + w, 1);
    if (i) add('b:' + t[i - 1] + ' ' + w, 0.7);
    const p = `#${w}#`;
    for (let j = 0; j + 3 <= p.length; j++) add('c:' + p.slice(j, j + 3), 0.25);
  });
  let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1;
  return Array.from(v, x => +(x / n).toFixed(5));
}

export const toPgVector = arr => '[' + arr.join(',') + ']';
