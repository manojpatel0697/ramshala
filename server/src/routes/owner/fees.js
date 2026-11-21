// Fee plans (monthly, quarterly, one-time, instalments), monthly generation and payments with receipts.
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { tx } from '../../db.js';
import { bad, notFound, parse } from '../../http.js';
import { MON, todayISO, pad } from '../../services/dates.js';
import { payLink, recordPayment } from '../../services/payments.js';
import { getFile } from '../../services/storage.js';
import { syncAutoDocs } from '../../services/knowledge.js';
import { CYCLES, CYCLE_LABEL } from '../../services/fees.js';
import { W, uuid, date, inr, log, needClass } from './_shared.js';
import { fd } from '../../services/dates.js';
import { alertSummary, consentingParents, payLine, sendAlerts } from '../../services/notify.js';
import { many, one, q } from '../../db.js';

const r = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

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
  res.status(201).json(await tx(db => recordPayment(db, req.user.centre_id, req.user.id, b)));
});

/* WhatsApp fee reminders to parents of students with a balance (at most one per fee every 3 days). */
r.post('/fees/remind', ...W, async (req, res) => {
  const { period } = parse(z.object({ period: z.string().max(20).optional() }), req.body || {});
  const cid = req.user.centre_id; const today = todayISO();
  const dues = await many(`SELECT d.id, d.student_id, d.period, d.due_date, d.amount - COALESCE((SELECT sum(amount) FROM payments p WHERE p.due_id=d.id),0) AS balance, s.name
    FROM fee_dues d JOIN students s ON s.id=d.student_id
    WHERE d.centre_id=$1 AND s.status='active' AND d.due_date <= ($2::date + 3) AND ($3::text IS NULL OR d.period=$3)
      AND (d.reminded_at IS NULL OR d.reminded_at <= $2::date - 3)`, [cid, today, period || null]);
  const open = dues.filter(d => d.balance > 0);
  const ps = await consentingParents(cid, [...new Set(open.map(d => d.student_id))]);
  const items = [];
  const upi = !!req.centre.upi_id; const links = {};
  if (upi) for (const d of open) links[d.id] = await tx(db => payLink(db, d.id));
  for (const d of open) for (const p of ps.filter(x => x.student_id === d.student_id)) items.push({ ...p, params: [req.centre.name, inr(d.balance), `${d.name.split(' ')[0]} (${d.period})`, fd(d.due_date), payLine(p.lang, upi && links[d.id])] });
  const alerts = await sendAlerts(req.centre, 'fee', items);
  if (alerts.sent) await q('UPDATE fee_dues SET reminded_at=$2 WHERE id = ANY($1)', [open.map(d => d.id), today]);
  await log({ query: q }, req, `Fee reminders: ${alerts.sent} sent for ${open.length} pending fees`, 'fees');
  res.json({ pending: open.length, alerts, alertText: alertSummary(alerts) || (open.length ? 'No parent with WhatsApp consent for these fees' : 'No pending fees to remind (reminders repeat at most every 3 days)') });
});

/* Pay link for one fee (owner can copy it and send it themselves). */
r.post('/fees/:id/paylink', ...W, async (req, res) => {
  if (!req.centre.upi_id) throw bad('Add your UPI ID in Settings first');
  const d = await one('SELECT id FROM fee_dues WHERE id=$1 AND centre_id=$2', [req.params.id, req.user.centre_id]); if (!d) throw notFound();
  res.json({ url: await tx(db => payLink(db, d.id)) });
});

/* Payments parents say they made (screenshot, pay page or message): the owner confirms or rejects each one. */
/** Confirm one claim: receipt + WhatsApp receipt to the parent. */
async function confirmClaim(centre, userId, c, { due_id, amount, ref } = {}) {
  const dueId = due_id || c.due_id; if (!dueId) throw bad('Pick which fee this payment is for');
  const p = await tx(async db => {
    const x = await recordPayment(db, c.centre_id, userId, { due_id: dueId, amount: amount ?? c.amount ?? undefined, method: 'UPI', txn_ref: ref ?? c.ref });
    await db.query(`UPDATE payment_claims SET status='confirmed', payment_id=$2, due_id=$3 WHERE id=$1`, [c.id, x.id, dueId]);
    return x;
  });
  const par = c.parent_id && await one('SELECT whatsapp_no, language FROM parents WHERE id=$1', [c.parent_id]);
  const alerts = par ? await sendAlerts(centre, 'receipt', [{ parent_id: c.parent_id, phone: par.whatsapp_no, lang: par.language, params: [centre.name, inr(p.amount), `${p.student.split(' ')[0]} (${p.period})`, p.receipt_no] }]) : null;
  return { ...p, alertText: alertSummary(alerts) };
}

/* Payments parents say they made (screenshot, pay page or message): the owner confirms or rejects each one. */
r.post('/payments/claims/:id/confirm', ...W, async (req, res) => {
  const b = parse(z.object({ due_id: uuid.optional(), amount: z.number().int().positive().optional(), ref: z.string().max(60).optional() }), req.body || {});
  const c = await one(`SELECT * FROM payment_claims WHERE id=$1 AND centre_id=$2 AND status='pending'`, [req.params.id, req.user.centre_id]); if (!c) throw notFound();
  res.json(await confirmClaim(req.centre, req.user.id, c, b));
});

/* Bank statement (CSV from net banking): every pending claim whose UPI reference and amount appear in it is confirmed at once. */
r.post('/payments/statement', ...W, upload.single('file'), async (req, res) => {
  const text = req.file ? req.file.buffer.toString('utf8') : String(req.body?.text || '');
  if (!text.trim()) throw bad('Upload the bank statement as a CSV file (net banking → statement → download CSV)');
  const lines = text.split(/\r?\n/);
  const claims = await many(`SELECT * FROM payment_claims WHERE centre_id=$1 AND status='pending' AND ref<>''`, [req.user.centre_id]);
  const amountIn = (line, a) => line.replace(/,/g, '').split(/[^\d.]+/).some(n => n && Math.round(+n) === a);
  const done = [], check = [];
  for (const c of claims) {
    const line = lines.find(l => l.includes(c.ref));
    if (!line) continue;
    if (c.amount && !amountIn(line, c.amount)) { check.push(`${c.ref}: amount differs in the bank statement`); continue; }
    try { done.push((await confirmClaim(req.centre, req.user.id, c)).receipt_no); } catch (e) { check.push(`${c.ref}: ${e.message}`); }
  }
  await log({ query: q }, req, `Bank statement: ${done.length} UPI payments confirmed automatically`, 'fees');
  res.json({ confirmed: done.length, receipts: done, check, pending: claims.length - done.length });
});

r.post('/payments/claims/:id/reject', ...W, async (req, res) => {
  const c = await one(`UPDATE payment_claims SET status='rejected' WHERE id=$1 AND centre_id=$2 AND status='pending' RETURNING id`, [req.params.id, req.user.centre_id]); if (!c) throw notFound();
  await log({ query: q }, req, 'Rejected a payment claim (payment not found in the bank)', 'fees');
  res.json({ ok: true });
});
r.get('/payments/claims/:id/image', ...W.slice(0, 1), async (req, res) => {
  const c = await one(`SELECT file_key FROM payment_claims WHERE id=$1 AND centre_id=$2`, [req.params.id, req.user.centre_id]); if (!c || !c.file_key) throw notFound();
  const f = await getFile(c.file_key);
  res.set('Content-Type', 'image/jpeg').set('Cache-Control', 'private, max-age=300').send(f.body);
});

export default r;
