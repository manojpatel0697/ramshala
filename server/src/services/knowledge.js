import { many } from '../db.js';
import { chunkText } from './brain.js';
import { embed, toPgVector } from './embed.js';

/** Save a knowledge document, split it into chunks and store their embeddings. Returns chunk count. */
export async function addDoc(db, centreId, title, text, userId, fileKey = null) {
  const doc = (await db.query('INSERT INTO knowledge_docs(centre_id,title,text,uploaded_by,file_key) VALUES ($1,$2,$3,$4,$5) RETURNING id', [centreId, title, text, userId || null, fileKey])).rows[0];
  const chunks = chunkText(text);
  for (let i = 0; i < chunks.length; i++) {
    await db.query('INSERT INTO knowledge_chunks(centre_id,doc_id,idx,text,embedding) VALUES ($1,$2,$3,$4,$5::vector)', [centreId, doc.id, i, chunks[i], toPgVector(embed(chunks[i]))]);
  }
  return { id: doc.id, chunks: chunks.length };
}

/** pgvector cosine search over this centre's chunks. */
export function vectorHits(centreId, question, k = 8) {
  return many(`SELECT id, doc_id, text, 1 - (embedding <=> $2::vector) AS vsim
                 FROM knowledge_chunks WHERE centre_id=$1 ORDER BY embedding <=> $2::vector LIMIT ${k}`, [centreId, toPgVector(embed(question))]);
}

/** Rebuild the automatic knowledge docs (About, Batch timings, Fee rules) from current data. */
export async function syncAutoDocs(db, centreId) {
  const { starterKnowledge } = await import('./brain.js');
  const c = (await db.query('SELECT * FROM centres WHERE id=$1', [centreId])).rows[0];
  const batches = (await db.query('SELECT cls, subject, days, time_text FROM batches WHERE centre_id=$1 ORDER BY cls, subject', [centreId])).rows;
  const plans = (await db.query('SELECT cls, amount, cycle, installments FROM fee_plans WHERE centre_id=$1 ORDER BY cls', [centreId])).rows;
  await db.query(`DELETE FROM knowledge_docs WHERE centre_id=$1 AND file_key LIKE 'auto:%'`, [centreId]);
  const keys = ['auto:about', 'auto:batches', 'auto:fees'];
  const docs = starterKnowledge(c, batches, plans);
  for (const [t, x] of docs) {
    const key = t.startsWith('About') ? keys[0] : t.startsWith('Batch') ? keys[1] : keys[2];
    await addDoc(db, centreId, t, x, null, key);
  }
}
