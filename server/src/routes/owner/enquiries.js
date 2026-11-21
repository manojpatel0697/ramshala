// Admission enquiries and replies to parent questions handed to the owner.
import { Router } from 'express';
import { z } from 'zod';
import { one, q, tx } from '../../db.js';
import { bad, normPhone, parse } from '../../http.js';
import { sendText } from '../../services/whatsapp.js';
import { W, date, log, own, needFeature } from './_shared.js';

const r = Router();

/* ---------- enquiries ---------- */
const STAGES = ['New', 'Demo booked', 'Follow-up', 'Joined'];
r.post('/leads', ...W, needFeature('enquiries', 'The enquiries pipeline'), async (req, res) => {
  const b = parse(z.object({ name: z.string().trim().min(2).max(80), whatsapp: z.string().default(''), course: z.string().max(60).default('') }), req.body);
  const w = b.whatsapp ? normPhone(b.whatsapp) : ''; if (b.whatsapp && !w) throw bad('Enter a valid 10-digit WhatsApp number');
  const l = await one(`INSERT INTO leads(centre_id,name,whatsapp_no,course,next_followup) VALUES ($1,$2,$3,$4,CURRENT_DATE+1) RETURNING id`, [req.user.centre_id, b.name, w, b.course || '—']);
  await log({ query: q }, req, `enquiry.created — ${b.name}`, 'leads');
  res.status(201).json(l);
});
r.patch('/leads/:id', ...W, needFeature('enquiries', 'The enquiries pipeline'), async (req, res) => {
  const b = parse(z.object({ stage: z.enum(STAGES).optional(), move: z.number().int().min(-1).max(1).optional(), next_followup: date.optional() }), req.body);
  const l = await own('leads', req.params.id, req.user.centre_id);
  const stage = b.stage || (b.move != null ? STAGES[Math.max(0, Math.min(3, STAGES.indexOf(l.stage) + b.move))] : l.stage);
  await q('UPDATE leads SET stage=$2, next_followup=CASE WHEN $2=\'Joined\' THEN NULL ELSE COALESCE($3::date,next_followup) END WHERE id=$1', [l.id, stage, b.next_followup || null]);
  if (stage !== l.stage) await log({ query: q }, req, `Lead ${l.name} → ${stage}`, 'leads');
  res.json({ ok: true, stage });
});
r.delete('/leads/:id', ...W, async (req, res) => { const l = await own('leads', req.params.id, req.user.centre_id); await q('DELETE FROM leads WHERE id=$1', [l.id]); res.json({ ok: true }); });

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

export default r;
