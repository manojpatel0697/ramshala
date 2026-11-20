// Teachers / trainers and batches.
import { Router } from 'express';
import { z } from 'zod';
import { one, q, tx } from '../../db.js';
import { hashPassword } from '../../auth.js';
import { bad, fmtPhone, HttpError, normPhone, notFound, parse } from '../../http.js';
import { tempPassword } from '../../services/crypto.js';
import { syncAutoDocs } from '../../services/knowledge.js';
import { W, uuid, log, own, needClass } from './_shared.js';

const r = Router();

/* ---------- teachers ---------- */
r.post('/teachers', ...W, async (req, res) => {
  const b = parse(z.object({ name: z.string().trim().min(2).max(60), phone: z.string() }), req.body);
  const ph = normPhone(b.phone); if (!ph) throw bad('Enter a valid 10-digit mobile number');
  const n = (await one(`SELECT count(*)::int n FROM users WHERE centre_id=$1 AND role='teacher' AND active`, [req.user.centre_id])).n;
  if (n >= req.sub.limits.teachers) throw new HttpError(402, `Your ${req.sub.limits.name} plan allows ${req.sub.limits.teachers} teacher logins. Move up a plan to add more.`);
  if (await one('SELECT 1 FROM users WHERE phone=$1 AND active', [ph])) throw bad('This mobile number already has a Ramshala login');
  const pw = tempPassword();
  const u = await one(`INSERT INTO users(centre_id,name,phone,role,password_hash,must_change_password) VALUES ($1,$2,$3,'teacher',$4,true) RETURNING id`, [req.user.centre_id, b.name, ph, await hashPassword(pw)]);
  await log({ query: q }, req, `Added teacher ${b.name}`, 'users');
  res.status(201).json({ id: u.id, tempPassword: pw, login: fmtPhone(ph) });
});
r.post('/teachers/:id/reset-password', ...W, async (req, res) => {
  const u = await one(`SELECT * FROM users WHERE id=$1 AND centre_id=$2 AND role='teacher' AND active`, [req.params.id, req.user.centre_id]); if (!u) throw notFound();
  const pw = tempPassword();
  await q('UPDATE users SET password_hash=$2, must_change_password=true WHERE id=$1', [u.id, await hashPassword(pw)]);
  await q('DELETE FROM sessions WHERE user_id=$1', [u.id]);
  await log({ query: q }, req, `Reset password for ${u.name}`, 'users');
  res.json({ tempPassword: pw, login: fmtPhone(u.phone) });
});
r.delete('/teachers/:id', ...W, async (req, res) => {
  const u = await one(`SELECT * FROM users WHERE id=$1 AND centre_id=$2 AND role='teacher'`, [req.params.id, req.user.centre_id]); if (!u) throw notFound();
  await q('UPDATE users SET active=false WHERE id=$1', [u.id]); await q('DELETE FROM sessions WHERE user_id=$1', [u.id]);
  await q('UPDATE batches SET teacher_id=NULL WHERE teacher_id=$1', [u.id]);
  await log({ query: q }, req, `Removed teacher ${u.name}`, 'users');
  res.json({ ok: true });
});

/* ---------- batches ---------- */
const batchBody = z.object({ cls: z.string().trim().min(1).max(40), subject: z.string().trim().min(1).max(40), teacher_id: uuid.nullable().optional(), days: z.array(z.number().int().min(0).max(6)).min(1), time: z.string().trim().min(3).max(40) });
async function checkTeacher(cid, tid) { if (tid && !(await one(`SELECT 1 FROM users WHERE id=$1 AND centre_id=$2 AND role='teacher' AND active`, [tid, cid]))) throw bad('Pick a teacher from your centre'); }
r.post('/batches', ...W, async (req, res) => {
  const b = parse(batchBody, req.body); const cid = req.user.centre_id; await checkTeacher(cid, b.teacher_id); await needClass(cid, b.cls);
  const subject = b.subject[0].toUpperCase() + b.subject.slice(1);
  if (await one('SELECT 1 FROM batches WHERE centre_id=$1 AND cls=$2 AND lower(subject)=lower($3)', [cid, b.cls, subject])) throw bad('That batch already exists');
  const id = await tx(async db => {
    const x = (await db.query('INSERT INTO batches(centre_id,cls,subject,teacher_id,days,time_text) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [cid, b.cls, subject, b.teacher_id || null, b.days, b.time])).rows[0];
    await log(db, req, `Added batch ${b.cls} · ${subject}`, 'batches'); await syncAutoDocs(db, cid); return x.id;
  });
  const hasPlan = await one('SELECT 1 FROM fee_plans WHERE centre_id=$1 AND cls=$2', [cid, b.cls]);
  res.status(201).json({ id, hint: hasPlan ? undefined : 'set its fee in Settings' });
});
r.patch('/batches/:id', ...W, async (req, res) => {
  const b = parse(batchBody.partial(), req.body); const x = await own('batches', req.params.id, req.user.centre_id);
  if ('teacher_id' in b) await checkTeacher(x.centre_id, b.teacher_id);
  if (b.cls) await needClass(x.centre_id, b.cls);
  await tx(async db => {
    await db.query('UPDATE batches SET cls=COALESCE($2,cls), subject=COALESCE($3,subject), teacher_id=CASE WHEN $7 THEN $4::uuid ELSE teacher_id END, days=COALESCE($5,days), time_text=COALESCE($6,time_text) WHERE id=$1',
      [x.id, b.cls || null, b.subject || null, b.teacher_id || null, b.days || null, b.time || null, 'teacher_id' in b]);
    const t = b.teacher_id ? (await db.query('SELECT name FROM users WHERE id=$1', [b.teacher_id])).rows[0]?.name : null;
    await log(db, req, 'teacher_id' in b ? `${x.cls} · ${x.subject} assigned to ${t || 'no teacher'}` : `Updated batch ${x.cls} · ${x.subject}`, 'batches');
    await syncAutoDocs(db, x.centre_id);
  });
  res.json({ ok: true });
});
r.delete('/batches/:id', ...W, async (req, res) => {
  const x = await own('batches', req.params.id, req.user.centre_id);
  await tx(async db => { await db.query('DELETE FROM batches WHERE id=$1', [x.id]); await log(db, req, `Removed batch ${x.cls} · ${x.subject}`, 'batches'); await syncAutoDocs(db, x.centre_id); });
  res.json({ ok: true });
});

export default r;
