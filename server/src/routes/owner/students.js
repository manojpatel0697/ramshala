// Students, parents / adult learners, WhatsApp consent and DPDP deletion.
import { Router } from 'express';
import { z } from 'zod';
import { one, q, tx } from '../../db.js';
import { bad, HttpError, normPhone, parse } from '../../http.js';
import { STUDENT_GRACE } from '../../services/plans.js';
import { joiningDues } from '../../services/fees.js';
import { W, uuid, date, log, own, needClass } from './_shared.js';
import { alertSummary, askConsent } from '../../services/notify.js';

const r = Router();

/* ---------- students & parents ---------- */
r.post('/students', ...W, async (req, res) => {
  const b = parse(z.object({ name: z.string().trim().min(2).max(80), cls: z.string().trim().min(1).max(40), parentName: z.string().trim().max(80).default(''), whatsapp: z.string(), consent: z.boolean().default(false), askConsent: z.boolean().default(true), language: z.enum(['en', 'kn', 'hi']).default('en'), dob: date.optional().or(z.literal('')), relation: z.string().max(20).default('Parent'), self: z.boolean().default(false), leadId: uuid.optional() }), req.body);
  if (b.self) { b.parentName = b.name; b.relation = 'Self'; } else if (b.parentName.length < 2) throw bad('Enter the parent / guardian name, or tick "adult learner"');
  const cid = req.user.centre_id; const w = normPhone(b.whatsapp); if (!w) throw bad('Enter a valid 10-digit WhatsApp number');
  const count = (await one(`SELECT count(*)::int n FROM students WHERE centre_id=$1 AND status='active'`, [cid])).n;
  const lim = req.sub.limits.students;
  if (count >= Math.floor(lim * STUDENT_GRACE)) throw new HttpError(402, `Your ${req.sub.limits.name} plan allows ${lim} students. Move up a plan or add 50 students for ₹99/month — message Theramify on WhatsApp.`);
  await needClass(cid, b.cls);
  const out = await tx(async db => {
    const roll = (await db.query('SELECT COALESCE(max(roll_no),0)+1 AS n FROM students WHERE centre_id=$1 AND cls=$2', [cid, b.cls])).rows[0].n;
    const s = (await db.query('INSERT INTO students(centre_id,cls,roll_no,name,dob) VALUES ($1,$2,$3,$4,$5) RETURNING *', [cid, b.cls, roll, b.name, b.dob || null])).rows[0];
    let p = (await db.query('SELECT * FROM parents WHERE centre_id=$1 AND whatsapp_no=$2', [cid, w])).rows[0];
    if (!p) p = (await db.query('INSERT INTO parents(centre_id,name,whatsapp_no,language) VALUES ($1,$2,$3,$4) RETURNING *', [cid, b.parentName, w, b.language])).rows[0];
    await db.query('INSERT INTO student_parents(student_id,parent_id,relation) VALUES ($1,$2,$3)', [s.id, p.id, b.relation]);
    if (b.consent && !(await db.query('SELECT 1 FROM consents WHERE parent_id=$1 AND revoked_at IS NULL', [p.id])).rows.length) { await db.query('INSERT INTO consents(centre_id,parent_id,channel) VALUES ($1,$2,$3)', [cid, p.id, 'in person']); await db.query("UPDATE parents SET consent_status='yes' WHERE id=$1", [p.id]); }
    s.parentId = p.id;
    // First fee dues from the class/course fee plan (monthly, quarterly, one-time or instalments).
    const fp = (await db.query('SELECT * FROM fee_plans WHERE centre_id=$1 AND cls=$2', [cid, b.cls])).rows[0];
    if (fp) for (const d of joiningDues(fp)) await db.query('INSERT INTO fee_dues(centre_id,student_id,plan_id,period,due_date,amount,note) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING', [cid, s.id, fp.id, d.period, d.due_date, d.amount, d.note]);
    if (b.leadId) await db.query(`UPDATE leads SET stage='Joined', next_followup=NULL WHERE id=$1 AND centre_id=$2`, [b.leadId, cid]);
    await log(db, req, `Added student ${b.name} (${b.cls})${b.self ? ', adult learner' : ', parent ' + b.parentName}`, 'students');
    return s;
  });
  // Not agreed in person → ask on WhatsApp straight away (YES / NO reply).
  const ask = !b.consent && b.askConsent ? await askConsent(req.centre, [out.parentId]) : null;
  res.status(201).json({ id: out.id, warn: count + 1 > lim ? `You are over your plan's ${lim}-student limit.` : undefined, consentAsk: ask, alertText: ask ? alertSummary(ask) || ask.skipped.join('; ') : '' });
});

r.patch('/students/:id', ...W, async (req, res) => {
  const b = parse(z.object({ name: z.string().trim().min(2).max(80).optional(), cls: z.string().trim().min(1).max(30).optional(), dob: date.optional().or(z.literal('')), status: z.enum(['active', 'left', 'completed']).optional() }), req.body);
  const s = await own('students', req.params.id, req.user.centre_id);
  if (b.cls) await needClass(s.centre_id, b.cls);
  await q('UPDATE students SET name=COALESCE($2,name), cls=COALESCE($3,cls), dob=CASE WHEN $4::text IS NULL THEN dob WHEN $4=\'\' THEN NULL ELSE $4::date END, status=COALESCE($5,status), completed_on=CASE WHEN $5=\'completed\' THEN COALESCE(completed_on,CURRENT_DATE) WHEN $5 IS NULL THEN completed_on ELSE NULL END WHERE id=$1', [s.id, b.name || null, b.cls || null, b.dob ?? null, b.status || null]);
  await log({ query: q }, req, b.status === 'completed' ? `${s.name} completed ${s.cls}` : `Updated student ${b.name || s.name}`, 'students');
  res.json({ ok: true });
});

// DPDP: delete everything about a student on request (marks, attendance, fees; the parent too if no other child).
r.delete('/students/:id', ...W, async (req, res) => {
  const s = await own('students', req.params.id, req.user.centre_id);
  await tx(async db => {
    const pids = (await db.query('SELECT parent_id FROM student_parents WHERE student_id=$1', [s.id])).rows.map(x => x.parent_id);
    await db.query('DELETE FROM students WHERE id=$1', [s.id]);
    for (const pid of pids) if (!(await db.query('SELECT 1 FROM student_parents WHERE parent_id=$1', [pid])).rows.length) await db.query('DELETE FROM parents WHERE id=$1', [pid]);
    await log(db, req, 'Deleted all data for a student on request (DPDP)', 'students');
  });
  res.json({ ok: true });
});

r.post('/parents/:id/consent', ...W, async (req, res) => {
  const p = await own('parents', req.params.id, req.user.centre_id);
  const k = await one('SELECT id FROM consents WHERE parent_id=$1 AND revoked_at IS NULL', [p.id]);
  if (k) { await q('UPDATE consents SET revoked_at=CURRENT_DATE WHERE id=$1', [k.id]); await log({ query: q }, req, `Consent withdrawn for ${p.name}`, 'consents'); }
  else { await q('INSERT INTO consents(centre_id,parent_id,channel) VALUES ($1,$2,$3)', [p.centre_id, p.id, 'in person']); await log({ query: q }, req, `Consent recorded for ${p.name}`, 'consents'); }
  await q('UPDATE parents SET consent_status=$2 WHERE id=$1', [p.id, k ? 'no' : 'yes']);
  res.json({ ok: true, consent: !k });
});

/* Language the parent gets WhatsApp messages in. */
r.patch('/parents/:id', ...W, async (req, res) => {
  const { language } = parse(z.object({ language: z.enum(['en', 'kn', 'hi']) }), req.body);
  const p = await own('parents', req.params.id, req.user.centre_id);
  await q('UPDATE parents SET language=$2 WHERE id=$1', [p.id, language]);
  res.json({ ok: true });
});

/* Ask again on WhatsApp — one parent, or everyone who hasn't agreed (not asked, waiting, or said no). */
r.post('/parents/ask-consent', ...W, async (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(uuid).max(1000).optional() }), req.body || {});
  const all = ids || (await q(`SELECT p.id FROM parents p WHERE p.centre_id=$1 AND NOT EXISTS (SELECT 1 FROM consents k WHERE k.parent_id=p.id AND k.revoked_at IS NULL)`, [req.user.centre_id])).rows.map(x => x.id);
  const r2 = await askConsent(req.centre, all);
  await log({ query: q }, req, `Asked ${r2.sent} parent(s) for WhatsApp consent`, 'consents');
  res.json({ ...r2, alertText: [alertSummary(r2), r2.skipped.length && ids ? r2.skipped.join('; ') : r2.skipped.length ? `${r2.skipped.length} skipped (asked recently or 3 times already)` : ''].filter(Boolean).join(' · ') || 'Nobody to ask' });
});

export default r;
