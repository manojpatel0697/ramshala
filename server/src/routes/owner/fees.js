// Fee plans (monthly, quarterly, one-time, instalments), monthly generation and payments with receipts.
import { Router } from 'express';
import { z } from 'zod';
import { tx } from '../../db.js';
import { bad, notFound, parse } from '../../http.js';
import { MON, fyLabel, todayISO, pad } from '../../services/dates.js';
import { syncAutoDocs } from '../../services/knowledge.js';
import { CYCLES, CYCLE_LABEL } from '../../services/fees.js';
import { W, uuid, date, inr, log, needClass } from './_shared.js';
import { fd } from '../../services/dates.js';
import { alertSummary, consentingParents, sendAlerts } from '../../services/notify.js';
import { many, q } from '../../db.js';

const r = Router();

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
  for (const d of open) for (const p of ps.filter(x => x.student_id === d.student_id)) items.push({ ...p, params: [req.centre.name, inr(d.balance), `${d.name.split(' ')[0]} (${d.period})`, fd(d.due_date)] });
  const alerts = await sendAlerts(req.centre, 'fee', items);
  if (alerts.sent) await q('UPDATE fee_dues SET reminded_at=$2 WHERE id = ANY($1)', [open.map(d => d.id), today]);
  await log({ query: q }, req, `Fee reminders: ${alerts.sent} sent for ${open.length} pending fees`, 'fees');
  res.json({ pending: open.length, alerts, alertText: alertSummary(alerts) || (open.length ? 'No parent with WhatsApp consent for these fees' : 'No pending fees to remind (reminders repeat at most every 3 days)') });
});

export default r;
