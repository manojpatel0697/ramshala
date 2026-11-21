// Scheduled tests and notices.
import { Router } from 'express';
import { z } from 'zod';
import { one, q } from '../../db.js';
import { bad, parse } from '../../http.js';
import { fd, todayISO } from '../../services/dates.js';
import { W, uuid, date, log, own } from './_shared.js';
import { alertSummary, consentingParents, sendAlerts } from '../../services/notify.js';

const r = Router();

/* ---------- exams ---------- */
r.post('/exams', ...W, async (req, res) => {
  const b = parse(z.object({ batch_id: uuid, name: z.string().trim().min(2).max(60), date, max_marks: z.number().positive().max(1000) }), req.body);
  if (b.date < todayISO()) throw bad('Pick today or a future date');
  const x = await own('batches', b.batch_id, req.user.centre_id);
  const e = await one('INSERT INTO exams(centre_id,batch_id,name,subject,max_marks,date) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [x.centre_id, x.id, b.name, x.subject, b.max_marks, b.date]);
  await log({ query: q }, req, `Scheduled ${b.name} for ${x.cls} · ${x.subject} on ${fd(b.date)}`, 'exams');
  res.status(201).json(e);
});
r.delete('/exams/:id', ...W, async (req, res) => {
  const e = await own('exams', req.params.id, req.user.centre_id);
  await q('DELETE FROM exams WHERE id=$1', [e.id]); await log({ query: q }, req, `Removed test ${e.name}`, 'exams');
  res.json({ ok: true });
});

/* ---------- notices ---------- */
r.post('/notices', ...W, async (req, res) => {
  const b = parse(z.object({ title: z.string().trim().min(2).max(100), text: z.string().trim().min(2).max(2000), target: z.string().max(30).default('all'), send: z.boolean().default(false) }), req.body);
  const n = await one('INSERT INTO notices(centre_id,title,text,target,created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id', [req.user.centre_id, b.title, b.text, b.target, req.user.id]);
  await log({ query: q }, req, `Posted notice "${b.title}"`, 'notices');
  let alerts = null;
  if (b.send) {
    const ids = (await q(`SELECT id FROM students WHERE centre_id=$1 AND status='active' AND ($2='all' OR cls=$2)`, [req.user.centre_id, b.target])).rows.map(x => x.id);
    const seen = new Set(); const items = (await consentingParents(req.user.centre_id, ids)).filter(p => !seen.has(p.parent_id) && seen.add(p.parent_id)).map(p => ({ ...p, params: [req.centre.name, b.title, b.text] }));
    alerts = await sendAlerts(req.centre, 'notice', items);
    await q('UPDATE notices SET sent=$2 WHERE id=$1', [n.id, alerts.sent]);
  }
  res.status(201).json({ ...n, alerts, alertText: alertSummary(alerts) });
});
r.delete('/notices/:id', ...W, async (req, res) => { const n = await own('notices', req.params.id, req.user.centre_id); await q('DELETE FROM notices WHERE id=$1', [n.id]); await log({ query: q }, req, `Removed notice "${n.title}"`, 'notices'); res.json({ ok: true }); });

export default r;
