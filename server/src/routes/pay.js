// Public UPI pay page for one fee: /pay/<token> (link sent in the WhatsApp fee reminder).
// The money goes straight to the centre's own UPI ID; Ramshala never handles it.
import { createHash } from 'node:crypto';
import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';
import QRCode from 'qrcode';
import { one, tx } from '../db.js';
import { esc } from '../http.js';
import { fd } from '../services/dates.js';
import { createClaim, inr, upiUri } from '../services/payments.js';

const r = Router();
const CSS = 'body{font-family:system-ui,sans-serif;margin:0;background:#f4f6f8;color:#1f2937}main{max-width:420px;margin:0 auto;padding:24px 18px}.c{background:#fff;border-radius:14px;padding:20px;box-shadow:0 1px 4px #0001;text-align:center}h1{font-size:20px;margin:0 0 4px}.a{font-size:34px;font-weight:700;color:#0B6E4F;margin:12px 0}.m{color:#6b7280;font-size:14px}.b{display:block;background:#0B6E4F;color:#fff;text-decoration:none;padding:14px;border-radius:10px;font-weight:600;margin:16px 0}.q svg{width:200px;height:200px}input{width:100%;box-sizing:border-box;padding:12px;border:1px solid #d1d5db;border-radius:8px;font-size:16px;margin:8px 0}button{width:100%;padding:12px;border:0;border-radius:8px;background:#1f2937;color:#fff;font-size:15px}.ok{color:#0B6E4F;font-weight:600}hr{border:0;border-top:1px solid #e5e7eb;margin:18px 0}.f{text-align:center}form p{margin:0}';
const CSP = `default-src 'none'; style-src 'sha256-${createHash('sha256').update(CSS).digest('base64')}'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`;
const page = (res, body, status = 200) => res.status(status).set({ 'Content-Security-Policy': CSP, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' })
  .type('html').send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pay fees</title><style>${CSS}</style></head><body><main><div class="c">${body}</div><p class="m f">Secure UPI payment · powered by Ramshala</p></main></body></html>`);

async function feeOf(token) {
  if (!/^[\w-]{10,40}$/.test(token)) return null;
  return one(`SELECT d.id, d.period, d.due_date, d.amount - COALESCE((SELECT sum(amount) FROM payments p WHERE p.due_id=d.id),0) AS balance, s.name AS student, s.id AS student_id,
      c.id AS centre_id, c.name AS centre, c.upi_id, c.upi_name, (SELECT parent_id FROM student_parents WHERE student_id=s.id LIMIT 1) AS parent_id
    FROM fee_dues d JOIN students s ON s.id=d.student_id JOIN centres c ON c.id=d.centre_id WHERE d.pay_token=$1`, [token]);
}

r.get('/pay/:token', async (req, res) => {
  const f = await feeOf(req.params.token);
  if (!f || !f.upi_id) return page(res, '<h1>Link not valid</h1><p class="m">Please ask the centre for a new payment link.</p>', 404);
  const first = esc(f.student.split(' ')[0]);
  if (f.balance <= 0) return page(res, `<h1>${esc(f.centre)}</h1><p class="ok">${first}'s ${esc(f.period)} fee is fully paid. Thank you!</p>`);
  const uri = upiUri({ vpa: f.upi_id, name: f.upi_name || f.centre, amount: f.balance, note: `${f.student.split(' ')[0]} ${f.period} fee` });
  const qr = await QRCode.toString(uri, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
  page(res, `<h1>${esc(f.centre)}</h1><p class="m">${first} · ${esc(f.period)} fee · due ${fd(f.due_date)}</p><div class="a">${inr(f.balance)}</div>
    <a class="b" href="${esc(uri)}">Pay with UPI app</a><p class="m">Or scan with GPay, PhonePe, Paytm or any bank app:</p><div class="q">${qr}</div>
    <p class="m">Money goes directly to ${esc(f.upi_name || f.centre)} (${esc(f.upi_id)}).</p><hr>
    <form method="post"><p class="m">Paid? Enter the 12-digit UPI reference (UTR) from your payment app, or send the screenshot on WhatsApp.</p>
    <input name="ref" inputmode="numeric" pattern="[0-9]{12}" maxlength="12" placeholder="12-digit UPI reference" required aria-label="UPI reference number"><button>I have paid</button></form>`);
});

r.post('/pay/:token', rateLimit({ windowMs: 15 * 60_000, limit: 10 }), express.urlencoded({ extended: false, limit: '2kb' }), async (req, res) => {
  const f = await feeOf(req.params.token);
  const ref = String(req.body?.ref || '').replace(/\D/g, '');
  if (!f || !f.upi_id) return page(res, '<h1>Link not valid</h1>', 404);
  if (ref.length !== 12) return page(res, '<h1>Check the number</h1><p class="m">The UPI reference is the 12-digit number in your payment app. Go back and try again.</p>', 400);
  const dup = await one(`SELECT 1 FROM payment_claims WHERE centre_id=$1 AND ref=$2 AND status<>'rejected' UNION SELECT 1 FROM payments WHERE centre_id=$1 AND txn_ref=$2`, [f.centre_id, ref]);
  if (!dup) await tx(db => createClaim(db, f.centre_id, f.parent_id, { amount: f.balance, ref, source: 'pay_page', dueId: f.id }));
  page(res, `<h1>Thank you!</h1><p class="ok">We have told ${esc(f.centre)} about your payment.</p><p class="m">You will get the receipt on WhatsApp once they confirm it.</p>`);
});

export default r;
