// Fee payments: recording a payment with a numbered receipt, UPI pay links straight to the centre's
// own UPI ID (no gateway, no fee), and payment claims from parents for the owner to confirm.
import { randomBytes } from 'node:crypto';
import { config } from '../config.js';
import { audit } from '../http.js';
import { fyLabel, todayISO } from './dates.js';

export const inr = n => '₹' + Number(n).toLocaleString('en-IN');
export const VPA = /^[\w.-]{2,256}@[A-Za-z][A-Za-z0-9]{1,63}$/;

/** Record a payment against a fee due and issue the next receipt number. Call inside a transaction. */
export async function recordPayment(db, cid, userId, { due_id, amount, method = 'Cash', txn_ref = '', paid_at }) {
  const d = (await db.query('SELECT d.*, s.name AS sname FROM fee_dues d JOIN students s ON s.id=d.student_id WHERE d.id=$1 AND d.centre_id=$2 FOR UPDATE OF d', [due_id, cid])).rows[0];
  if (!d) { const e = new Error('Fee not found'); e.status = 404; throw e; }
  const paid = (await db.query('SELECT COALESCE(sum(amount),0)::int AS n FROM payments WHERE due_id=$1', [d.id])).rows[0].n;
  const balance = d.amount - paid; const amt = amount ?? balance;
  if (!(amt > 0) || amt > balance) { const e = new Error(balance > 0 ? `Enter an amount between 1 and ${balance}` : 'This fee is already fully paid'); e.status = 400; throw e; }
  const at = paid_at || todayISO(); if (at > todayISO()) { const e = new Error('Payment date cannot be in the future'); e.status = 400; throw e; }
  const ref = txn_ref.trim();
  if (ref) { const dup = (await db.query('SELECT receipt_no FROM payments WHERE centre_id=$1 AND txn_ref=$2', [cid, ref])).rows[0]; if (dup) { const e = new Error(`UPI reference ${ref} is already on receipt ${dup.receipt_no}`); e.status = 400; throw e; } }
  const c = (await db.query('UPDATE centres SET receipt_seq=receipt_seq+1 WHERE id=$1 RETURNING receipt_prefix, receipt_seq', [cid])).rows[0];
  const receipt = `${c.receipt_prefix}/${fyLabel(at)}/${String(c.receipt_seq).padStart(4, '0')}`;
  const x = (await db.query('INSERT INTO payments(centre_id,due_id,amount,method,txn_ref,paid_at,receipt_no,received_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, receipt_no', [cid, d.id, amt, method, ref, at, receipt, userId])).rows[0];
  await audit(db, cid, userId, `fee.paid — ${d.sname} ${inr(amt)} (${method}), receipt ${receipt}`, 'fees');
  return { ...x, amount: amt, student: d.sname, student_id: d.student_id, period: d.period };
}

/** The pay link for a fee due (created once, valid until paid). */
export async function payLink(db, dueId) {
  const r = (await db.query(`UPDATE fee_dues SET pay_token=COALESCE(pay_token,$2) WHERE id=$1 RETURNING pay_token`, [dueId, randomBytes(12).toString('base64url')])).rows[0];
  return `${config.publicUrl}/pay/${r.pay_token}`;
}

/** Standard UPI deep link — every UPI app (GPay, PhonePe, Paytm, BHIM, bank apps) understands it. */
export const upiUri = ({ vpa, name, amount, note }) => 'upi://pay?' + new URLSearchParams({ pa: vpa, pn: name.slice(0, 50), am: String(amount), cu: 'INR', tn: note.slice(0, 60) }).toString();

/** Amount and 12-digit UPI reference from a payment screenshot's text or a parent's message. */
export function parseProof(text) {
  const t = String(text || '');
  const ref = (t.match(/(?<!\d)(\d{12})(?!\d)/) || [])[1] || '';
  // "₹1,500" — or, when the reader misses the ₹ sign, a line that is just one symbol and an amount (UPI apps show it big).
  const m = t.match(/(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/i) || t.match(/^\s*\S?\s*(\d{1,3}(?:,\d{2,3})+|\d{2,6})(?:\.\d{1,2})?\s*$/m)
    || t.match(/(?:paid|amount|sent)\D{0,15}(\d{1,3}(?:,\d{2,3})+|\d{2,6})(?![\d,])/i);
  const amount = m ? Math.round(+m[1].replace(/,/g, '')) || null : null;
  return { amount, ref };
}

/** A parent says they paid: match it to their open fee (same amount first, else the oldest) and queue it for the owner. */
export async function createClaim(db, cid, parentId, { amount, ref = '', source, file_key = '', dueId = null }) {
  const open = (await db.query(`SELECT d.id, d.amount - COALESCE((SELECT sum(amount) FROM payments p WHERE p.due_id=d.id),0) AS balance
    FROM fee_dues d JOIN student_parents sp ON sp.student_id=d.student_id WHERE d.centre_id=$1 AND sp.parent_id=$2 ORDER BY d.due_date`, [cid, parentId])).rows.filter(d => d.balance > 0);
  const due = (dueId && open.find(d => d.id === dueId)) || open.find(d => d.balance === amount) || open[0] || null;
  const c = (await db.query(`INSERT INTO payment_claims(centre_id,parent_id,due_id,amount,ref,source,file_key) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [cid, parentId, due?.id || null, amount || due?.balance || null, ref, source, file_key])).rows[0];
  await audit(db, cid, null, `Payment to confirm: ${amount ? inr(amount) : 'amount not read'}${ref ? ', UPI ref ' + ref : ''} (${source.replace('_', ' ')})`, 'fees');
  return c;
}
