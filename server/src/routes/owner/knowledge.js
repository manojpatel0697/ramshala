// The centre's own documents the AI answers from.
import { Router } from 'express';
import { z } from 'zod';
import { q, tx } from '../../db.js';
import { parse } from '../../http.js';
import { addDoc } from '../../services/knowledge.js';
import { deleteFile } from '../../services/storage.js';
import { W, log, own, needFeature } from './_shared.js';
import { one } from '../../db.js';
import { HttpError } from '../../http.js';

const r = Router();

/* ---------- knowledge (for the AI) ---------- */
r.post('/knowledge', ...W, needFeature('parent_ai', 'Knowledge for the parent AI'), async (req, res) => {
  const n = (await one("SELECT count(*)::int AS n FROM knowledge_docs WHERE centre_id=$1 AND (file_key IS NULL OR file_key NOT LIKE 'auto:%')", [req.user.centre_id])).n;
  if (n >= req.sub.limits.docs) throw new HttpError(402, `Your ${req.sub.limits.name} plan allows ${req.sub.limits.docs} knowledge documents. Remove an old one or move up a plan.`, 'plan');
  const b = parse(z.object({ title: z.string().trim().min(2).max(120), text: z.string().trim().min(20, 'add at least a few sentences').max(100000) }), req.body);
  const d = await tx(async db => { const x = await addDoc(db, req.user.centre_id, b.title, b.text, req.user.id); await log(db, req, `Uploaded knowledge "${b.title}" (${x.chunks} chunks embedded)`, 'knowledge'); return x; });
  res.status(201).json(d);
});
r.delete('/knowledge/:id', ...W, async (req, res) => {
  const d = await own('knowledge_docs', req.params.id, req.user.centre_id);
  await q('DELETE FROM knowledge_docs WHERE id=$1', [d.id]); if (d.file_key && !d.file_key.startsWith('auto:')) await deleteFile(d.file_key).catch(() => {});
  await log({ query: q }, req, `Removed knowledge "${d.title}"`, 'knowledge');
  res.json({ ok: true });
});

export default r;
