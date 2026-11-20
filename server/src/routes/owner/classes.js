// Classes & sections — each centre names its own classes or courses.
import { Router } from 'express';
import { z } from 'zod';
import { one, many, tx } from '../../db.js';
import { bad, parse } from '../../http.js';
import { syncAutoDocs } from '../../services/knowledge.js';
import { W, log, own, labelOf } from './_shared.js';

const r = Router();

const nameRule = z.string().trim().min(1).max(40);
const sectionRule = z.string().trim().max(20);

/* ---------- classes & sections (owner decides) ---------- */

r.post('/classes', ...W, async (req, res) => {
  const b = parse(z.object({ name: nameRule, sections: z.array(sectionRule).max(26).default([]), board: z.string().trim().max(40).default('') }), req.body);
  const cid = req.user.centre_id; const secs = [...new Set(b.sections.map(x => x.trim()).filter(Boolean))];
  const labels = (secs.length ? secs : ['']).map(sec => ({ sec, label: labelOf(b.name, sec) }));
  const clash = await many('SELECT label FROM classes WHERE centre_id=$1 AND label = ANY($2)', [cid, labels.map(l => l.label)]);
  if (clash.length) throw bad(`Already added: ${clash.map(c => c.label).join(', ')}`);
  const n = (await one('SELECT COALESCE(max(sort_order),0)::int n FROM classes WHERE centre_id=$1', [cid])).n;
  await tx(async db => {
    for (const [i, l] of labels.entries()) await db.query('INSERT INTO classes(centre_id,name,section,board,label,sort_order) VALUES ($1,$2,$3,$4,$5,$6)', [cid, b.name, l.sec, b.board, l.label, n + i + 1]);
    await log(db, req, `Added class ${labels.map(l => l.label).join(', ')}`, 'classes');
  });
  res.status(201).json({ labels: labels.map(l => l.label) });
});

// Rename a class/section: every batch, student, fee plan and notice using it follows.
r.patch('/classes/:id', ...W, async (req, res) => {
  const b = parse(z.object({ name: nameRule.optional(), section: sectionRule.optional(), board: z.string().trim().max(40).optional(), sort_order: z.number().int().optional() }), req.body);
  const c = await own('classes', req.params.id, req.user.centre_id);
  const name = b.name ?? c.name, section = b.section ?? c.section, label = labelOf(name, section);
  if (label !== c.label && await one('SELECT 1 FROM classes WHERE centre_id=$1 AND label=$2', [c.centre_id, label])) throw bad(`"${label}" already exists`);
  await tx(async db => {
    await db.query('UPDATE classes SET name=$2, section=$3, board=COALESCE($4,board), label=$5, sort_order=COALESCE($6,sort_order) WHERE id=$1', [c.id, name, section, b.board ?? null, label, b.sort_order ?? null]);
    if (label !== c.label) {
      for (const t of ['batches', 'students', 'fee_plans']) await db.query(`UPDATE ${t} SET cls=$3 WHERE centre_id=$1 AND cls=$2`, [c.centre_id, c.label, label]);
      await db.query(`UPDATE fee_plans SET name=$2 || ' · monthly' WHERE centre_id=$1 AND cls=$2`, [c.centre_id, label]);
      await db.query('UPDATE notices SET target=$3 WHERE centre_id=$1 AND target=$2', [c.centre_id, c.label, label]);
      await log(db, req, `Renamed class ${c.label} → ${label}`, 'classes');
      await syncAutoDocs(db, c.centre_id);
    }
  });
  res.json({ ok: true, label });
});

r.delete('/classes/:id', ...W, async (req, res) => {
  const c = await own('classes', req.params.id, req.user.centre_id);
  const used = await one(`SELECT (SELECT count(*)::int FROM students WHERE centre_id=$1 AND cls=$2 AND status='active') st, (SELECT count(*)::int FROM batches WHERE centre_id=$1 AND cls=$2) bt`, [c.centre_id, c.label]);
  if (used.st || used.bt) throw bad(`${c.label} still has ${used.st} students and ${used.bt} batches. Move or remove them first.`);
  await tx(async db => { await db.query('DELETE FROM classes WHERE id=$1', [c.id]); await db.query('DELETE FROM fee_plans WHERE centre_id=$1 AND cls=$2', [c.centre_id, c.label]); await log(db, req, `Removed class ${c.label}`, 'classes'); await syncAutoDocs(db, c.centre_id); });
  res.json({ ok: true });
});

export default r;
