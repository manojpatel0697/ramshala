// Owner routes: students, parents, teachers, batches, fees, exams, enquiries, notices, knowledge, settings.
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { one, many, q, tx } from '../db.js';
import { hashPassword, requireOwner, requireWritable } from '../auth.js';
import { audit, bad, forbidden, fmtPhone, HttpError, normPhone, notFound, parse } from '../http.js';
import { encrypt, tempPassword } from '../services/crypto.js';
import { MON, fd, fyLabel, periodOf, todayISO, toDate, pad } from '../services/dates.js';
import { addDoc, syncAutoDocs } from '../services/knowledge.js';
import { STUDENT_GRACE } from '../services/plans.js';
import { CYCLES, CYCLE_LABEL, joiningDues } from '../services/fees.js';
import { deleteFile, getFile, putFile } from '../services/storage.js';
import { sendText } from '../services/whatsapp.js';
import { loadState } from '../services/state.js';

const r = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });
const W = [requireOwner, requireWritable];
const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'use YYYY-MM-DD');
const inr = n => '₹' + Number(n).toLocaleString('en-IN');
const log = (db, req, text, entity) => audit(db, req.user.centre_id, req.user.id, text, entity);
const own = async (table, id, cid) => { const row = await one(`SELECT * FROM ${table} WHERE id=$1 AND centre_id=$2`, [id, cid]); if (!row) throw notFound(); return row; };

/* ---------- classes & sections (owner decides) ---------- */
const labelOf = (name, section) => [name.trim(), section.trim()].filter(Boolean).join(' ');
async function needClass(cid, label) { if (!(await one('SELECT 1 FROM classes WHERE centre_id=$1 AND label=$2', [cid, label]))) throw bad(`"${label}" is not one of your classes. Add it in Teachers & Timetable → Classes & sections.`); }
const nameRule = z.string().trim().min(1).max(40);
const sectionRule = z.string().trim().max(20);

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

/* ---------- students & parents ---------- */
r.post('/students', ...W, async (req, res) => {
  const b = parse(z.object({ name: z.string().trim().min(2).max(80), cls: z.string().trim().min(1).max(40), parentName: z.string().trim().max(80).default(''), whatsapp: z.string(), consent: z.boolean().default(false), dob: date.optional().or(z.literal('')), relation: z.string().max(20).default('Parent'), self: z.boolean().default(false), leadId: uuid.optional() }), req.body);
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
    if (!p) p = (await db.query('INSERT INTO parents(centre_id,name,whatsapp_no) VALUES ($1,$2,$3) RETURNING *', [cid, b.parentName, w])).rows[0];
    await db.query('INSERT INTO student_parents(student_id,parent_id,relation) VALUES ($1,$2,$3)', [s.id, p.id, b.relation]);
    if (b.consent && !(await db.query('SELECT 1 FROM consents WHERE parent_id=$1 AND revoked_at IS NULL', [p.id])).rows.length) await db.query('INSERT INTO consents(centre_id,parent_id) VALUES ($1,$2)', [cid, p.id]);
    // First fee dues from the class/course fee plan (monthly, quarterly, one-time or instalments).
    const fp = (await db.query('SELECT * FROM fee_plans WHERE centre_id=$1 AND cls=$2', [cid, b.cls])).rows[0];
    if (fp) for (const d of joiningDues(fp)) await db.query('INSERT INTO fee_dues(centre_id,student_id,plan_id,period,due_date,amount,note) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING', [cid, s.id, fp.id, d.period, d.due_date, d.amount, d.note]);
    if (b.leadId) await db.query(`UPDATE leads SET stage='Joined', next_followup=NULL WHERE id=$1 AND centre_id=$2`, [b.leadId, cid]);
    await log(db, req, `Added student ${b.name} (${b.cls})${b.self ? ', adult learner' : ', parent ' + b.parentName}`, 'students');
    return s;
  });
  res.status(201).json({ id: out.id, warn: count + 1 > lim ? `You are over your plan's ${lim}-student limit.` : undefined });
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
  else { await q('INSERT INTO consents(centre_id,parent_id) VALUES ($1,$2)', [p.centre_id, p.id]); await log({ query: q }, req, `Consent recorded for ${p.name}`, 'consents'); }
  res.json({ ok: true, consent: !k });
});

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

/* ---------- fees ---------- */
r.put('/fee-plans', ...W, async (req, res) => {
  const b = parse(z.object({ cls: z.string().trim().min(1).max(40), amount: z.number().int().positive().max(1000000), cycle: z.enum(CYCLES).optional(), installments: z.number().int().min(1).max(24).optional() }), req.body);
  const cid = req.user.centre_id; await needClass(cid, b.cls);
  await tx(async db => {
    const r2 = (await db.query(`INSERT INTO fee_plans(centre_id,cls,name,amount,cycle,installments) VALUES ($1,$2,$3,$4,COALESCE($5,'monthly'),COALESCE($6,1))
      ON CONFLICT (centre_id,cls) DO UPDATE SET amount=EXCLUDED.amount, cycle=COALESCE($5,fee_plans.cycle), installments=COALESCE($6,fee_plans.installments) RETURNING cycle, installments`, [cid, b.cls, b.cls + ' · fee', b.amount, b.cycle || null, b.installments || null])).rows[0];
    await log(db, req, `Fee plan ${b.cls}: ${inr(b.amount)} ${CYCLE_LABEL[r2.cycle]}${r2.cycle === 'installments' ? ` (${r2.installments} parts)` : ''}`, 'fees'); await syncAutoDocs(db, cid);
  });
  res.json({ ok: true });
});

r.post('/fees/generate', ...W, async (req, res) => {
  const { period } = parse(z.object({ period: z.string().regex(/^[A-Z][a-z]{2} \d{4}$/, 'like "Nov 2026"') }), req.body);
  const [mn, yr] = period.split(' '); const mi = MON.indexOf(mn); if (mi < 0) throw bad('Unknown month');
  const due = `${yr}-${pad(mi + 1)}-10`; const cid = req.user.centre_id;
  const out = await tx(async db => {
    const r1 = await db.query(`INSERT INTO fee_dues(centre_id,student_id,plan_id,period,due_date,amount)
      SELECT s.centre_id, s.id, f.id, $2, $3, f.amount FROM students s JOIN fee_plans f ON f.centre_id=s.centre_id AND f.cls=s.cls
       WHERE s.centre_id=$1 AND s.status='active' AND (f.cycle='monthly' OR (f.cycle='quarterly'
         AND ((EXTRACT(YEAR FROM $3::date)*12+EXTRACT(MONTH FROM $3::date)) - (EXTRACT(YEAR FROM s.joined)*12+EXTRACT(MONTH FROM s.joined)))::int % 3 = 0))
       ON CONFLICT (student_id, period) DO NOTHING`, [cid, period, due]);
    await db.query(`UPDATE fee_dues SET note='Quarterly fee' WHERE centre_id=$1 AND period=$2 AND note='' AND plan_id IN (SELECT id FROM fee_plans WHERE cycle='quarterly')`, [cid, period]);
    const miss = (await db.query(`SELECT DISTINCT s.cls FROM students s LEFT JOIN fee_plans f ON f.centre_id=s.centre_id AND f.cls=s.cls WHERE s.centre_id=$1 AND s.status='active' AND f.id IS NULL`, [cid])).rows.map(x => x.cls);
    await log(db, req, `Generated ${period} fees for ${r1.rowCount} students`, 'fees');
    return { created: r1.rowCount, missingPlans: miss };
  });
  res.json(out);
});

r.post('/payments', ...W, async (req, res) => {
  const b = parse(z.object({ due_id: uuid, amount: z.number().int().positive().optional(), method: z.enum(['Cash', 'UPI', 'Bank transfer', 'Cheque', 'Card']).default('Cash'), txn_ref: z.string().max(60).default(''), paid_at: date.optional() }), req.body);
  const cid = req.user.centre_id;
  const p = await tx(async db => {
    const d = (await db.query('SELECT d.*, s.name AS sname FROM fee_dues d JOIN students s ON s.id=d.student_id WHERE d.id=$1 AND d.centre_id=$2 FOR UPDATE OF d', [b.due_id, cid])).rows[0];
    if (!d) throw notFound();
    const paid = (await db.query('SELECT COALESCE(sum(amount),0)::int AS n FROM payments WHERE due_id=$1', [d.id])).rows[0].n;
    const balance = d.amount - paid; const amt = b.amount ?? balance;
    if (!(amt > 0) || amt > balance) throw bad(`Enter an amount between 1 and ${balance}`);
    const paidAt = b.paid_at || todayISO(); if (paidAt > todayISO()) throw bad('Payment date cannot be in the future');
    const c = (await db.query('UPDATE centres SET receipt_seq=receipt_seq+1 WHERE id=$1 RETURNING receipt_prefix, receipt_seq', [cid])).rows[0];
    const receipt = `${c.receipt_prefix}/${fyLabel(paidAt)}/${String(c.receipt_seq).padStart(4, '0')}`;
    const x = (await db.query('INSERT INTO payments(centre_id,due_id,amount,method,txn_ref,paid_at,receipt_no,received_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, receipt_no', [cid, d.id, amt, b.method, b.txn_ref.trim(), paidAt, receipt, req.user.id])).rows[0];
    await log(db, req, `fee.paid — ${d.sname} ${inr(amt)} (${b.method}), receipt ${receipt}`, 'fees');
    return x;
  });
  res.status(201).json(p);
});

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

/* ---------- enquiries ---------- */
const STAGES = ['New', 'Demo booked', 'Follow-up', 'Joined'];
r.post('/leads', ...W, async (req, res) => {
  const b = parse(z.object({ name: z.string().trim().min(2).max(80), whatsapp: z.string().default(''), course: z.string().max(60).default('') }), req.body);
  const w = b.whatsapp ? normPhone(b.whatsapp) : ''; if (b.whatsapp && !w) throw bad('Enter a valid 10-digit WhatsApp number');
  const l = await one(`INSERT INTO leads(centre_id,name,whatsapp_no,course,next_followup) VALUES ($1,$2,$3,$4,CURRENT_DATE+1) RETURNING id`, [req.user.centre_id, b.name, w, b.course || '—']);
  await log({ query: q }, req, `enquiry.created — ${b.name}`, 'leads');
  res.status(201).json(l);
});
r.patch('/leads/:id', ...W, async (req, res) => {
  const b = parse(z.object({ stage: z.enum(STAGES).optional(), move: z.number().int().min(-1).max(1).optional(), next_followup: date.optional() }), req.body);
  const l = await own('leads', req.params.id, req.user.centre_id);
  const stage = b.stage || (b.move != null ? STAGES[Math.max(0, Math.min(3, STAGES.indexOf(l.stage) + b.move))] : l.stage);
  await q('UPDATE leads SET stage=$2, next_followup=CASE WHEN $2=\'Joined\' THEN NULL ELSE COALESCE($3::date,next_followup) END WHERE id=$1', [l.id, stage, b.next_followup || null]);
  if (stage !== l.stage) await log({ query: q }, req, `Lead ${l.name} → ${stage}`, 'leads');
  res.json({ ok: true, stage });
});
r.delete('/leads/:id', ...W, async (req, res) => { const l = await own('leads', req.params.id, req.user.centre_id); await q('DELETE FROM leads WHERE id=$1', [l.id]); res.json({ ok: true }); });

/* ---------- notices ---------- */
r.post('/notices', ...W, async (req, res) => {
  const b = parse(z.object({ title: z.string().trim().min(2).max(100), text: z.string().trim().min(2).max(2000), target: z.string().max(30).default('all') }), req.body);
  const n = await one('INSERT INTO notices(centre_id,title,text,target,created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id', [req.user.centre_id, b.title, b.text, b.target, req.user.id]);
  await log({ query: q }, req, `Posted notice "${b.title}"`, 'notices');
  res.status(201).json(n);
});
r.delete('/notices/:id', ...W, async (req, res) => { const n = await own('notices', req.params.id, req.user.centre_id); await q('DELETE FROM notices WHERE id=$1', [n.id]); await log({ query: q }, req, `Removed notice "${n.title}"`, 'notices'); res.json({ ok: true }); });

/* ---------- knowledge (for the AI) ---------- */
r.post('/knowledge', ...W, async (req, res) => {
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

/* ---------- parent questions handed to the owner ---------- */
r.post('/messages/:id/reply', ...W, async (req, res) => {
  const { text } = parse(z.object({ text: z.string().trim().min(1).max(2000) }), req.body);
  const m = await own('messages', req.params.id, req.user.centre_id);
  const c = req.centre; let status = m.simulated ? 'simulated' : 'sent', waId = null, warn;
  if (!m.simulated && m.phone) {
    try { const r2 = await sendText(c, m.phone, text); waId = r2.id || null; if (r2.skipped) { status = 'not_sent'; warn = 'WhatsApp is not connected, so the reply was saved but not sent.'; } }
    catch (e) { status = 'failed'; warn = e.message.includes('24') || e.message.includes('window') ? 'WhatsApp only allows replies within 24 hours of the parent\'s last message.' : 'WhatsApp could not deliver the reply: ' + e.message; }
  }
  await tx(async db => {
    await db.query(`INSERT INTO messages(centre_id,parent_id,lead_id,phone,direction,template,status,text,wa_message_id,simulated) VALUES ($1,$2,$3,$4,'out','owner_reply',$5,$6,$7,$8)`, [m.centre_id, m.parent_id, m.lead_id, m.phone, status, text, waId, m.simulated]);
    await db.query('UPDATE messages SET resolved=true WHERE id=$1', [m.id]);
    await log(db, req, 'Replied to a parent question on WhatsApp', 'messages');
  });
  res.json({ ok: true, status, warn });
});

/* ---------- centre settings ---------- */
r.patch('/centre', ...W, async (req, res) => {
  const b = parse(z.object({ name: z.string().trim().min(2).max(80).optional(), city: z.string().trim().max(60).optional(), address: z.string().trim().max(200).optional(), phone: z.string().trim().max(20).optional(), receipt_prefix: z.string().trim().regex(/^[A-Z0-9]{1,6}$/, '1–6 capital letters or digits').optional(), kind: z.enum(['tuition', 'coaching', 'computer', 'language', 'arts', 'other']).optional() }), req.body);
  await tx(async db => {
    await db.query('UPDATE centres SET name=COALESCE($2,name), city=COALESCE($3,city), address=COALESCE($4,address), phone=COALESCE($5,phone), receipt_prefix=COALESCE($6,receipt_prefix), kind=COALESCE($7,kind) WHERE id=$1', [req.user.centre_id, b.name, b.city, b.address, b.phone, b.receipt_prefix, b.kind]);
    await log(db, req, 'Updated centre details', 'centre'); await syncAutoDocs(db, req.user.centre_id);
  });
  res.json({ ok: true });
});
r.post('/centre/logo', ...W, upload.single('logo'), async (req, res) => {
  const f = req.file; if (!f || !/^image\/(png|jpeg|webp)$/.test(f.mimetype)) throw bad('Upload a PNG, JPG or WebP image');
  if (f.size > 1024 * 1024) throw bad('Logo must be under 1 MB');
  const key = `centres/${req.user.centre_id}/logo-${Date.now()}.${f.mimetype.split('/')[1]}`;
  await putFile(key, f.buffer, f.mimetype);
  const old = req.centre.logo_key;
  await q('UPDATE centres SET logo_key=$2 WHERE id=$1', [req.user.centre_id, key]);
  if (old) await deleteFile(old).catch(() => {});
  res.json({ ok: true });
});
r.get('/centre/logo', async (req, res) => {
  if (!req.user || !req.centre.logo_key) throw notFound();
  const f = await getFile(req.centre.logo_key);
  const ext = req.centre.logo_key.split('.').pop();
  res.set('Content-Type', f.contentType && f.contentType !== 'application/octet-stream' ? f.contentType : `image/${ext}`).set('Cache-Control', 'private, max-age=300').send(f.body);
});
r.put('/centre/whatsapp', ...W, async (req, res) => {
  const b = parse(z.object({ phone_number_id: z.string().regex(/^\d{6,20}$/).or(z.literal('')), token: z.string().max(1000).default('') }), req.body);
  if (b.phone_number_id) {
    const other = await one('SELECT 1 FROM centres WHERE wa_phone_number_id=$1 AND id<>$2', [b.phone_number_id, req.user.centre_id]);
    if (other) throw bad('That WhatsApp number is already connected to another centre');
  }
  await q('UPDATE centres SET wa_phone_number_id=$2, wa_token_enc=CASE WHEN $3=\'\' THEN wa_token_enc ELSE $3 END WHERE id=$1', [req.user.centre_id, b.phone_number_id || null, b.token ? encrypt(b.token) : '']);
  await log({ query: q }, req, b.phone_number_id ? 'Connected WhatsApp Business number' : 'Disconnected WhatsApp', 'centre');
  res.json({ ok: true });
});

/* ---------- export (DPDP: data is yours) ---------- */
r.get('/export', requireOwner, async (req, res) => {
  const S = await loadState(req.centre, req.user);
  const extra = {
    attendance_all: await many('SELECT student_id, batch_id, date, status, source FROM attendance WHERE centre_id=$1 ORDER BY date', [req.user.centre_id]),
    messages_all: await many('SELECT direction, phone, template, text, created_at FROM messages WHERE centre_id=$1 ORDER BY created_at', [req.user.centre_id]),
  };
  res.set('Content-Disposition', `attachment; filename="ramshala-export-${todayISO()}.json"`).json({ exported_at: new Date().toISOString(), ...S, ...extra });
});

export default r;
