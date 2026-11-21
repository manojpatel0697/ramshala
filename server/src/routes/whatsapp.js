// Meta WhatsApp Cloud API webhook. Configure in Meta → WhatsApp → Configuration:
//   Callback URL: https://<your domain>/api/whatsapp/webhook   Verify token: WA_VERIFY_TOKEN
import { logger } from '../logger.js';
import { Router } from 'express';
import { config } from '../config.js';
import { one } from '../db.js';
import { normPhone } from '../http.js';
import { handleInbound, handlePaymentProof } from '../services/conversation.js';
import { downloadMedia, inboundMessages, verifySignature } from '../services/whatsapp.js';

const r = Router();

r.get('/whatsapp/webhook', (req, res) => {
  const ok = req.query['hub.mode'] === 'subscribe' && config.waVerifyToken && req.query['hub.verify_token'] === config.waVerifyToken;
  return ok ? res.type('text/plain').send(String(req.query['hub.challenge'] || '')) : res.sendStatus(403);
});

r.post('/whatsapp/webhook', async (req, res) => {
  if (!verifySignature(req.rawBody || Buffer.from(''), req.get('x-hub-signature-256'))) return res.sendStatus(401);
  res.sendStatus(200); // acknowledge fast; Meta retries on slow responses
  for (const m of inboundMessages(req.body)) {
    try {
      if (!m.text && !m.mediaId) continue;
      const centre = await one('SELECT * FROM centres WHERE wa_phone_number_id=$1', [m.phoneNumberId]);
      const phone = normPhone(m.from);
      if (!centre || !phone) continue;
      if (await one('SELECT 1 FROM messages WHERE wa_message_id=$1', [m.id])) continue; // duplicate delivery
      // A photo from a parent is treated as a payment screenshot.
      if (m.mediaId && await handlePaymentProof(centre, phone, { bytes: await downloadMedia(centre, m.mediaId), text: m.text.slice(0, 1000) }, { waMessageId: m.id })) continue;
      if (m.text) await handleInbound(centre, phone, m.text.slice(0, 1000), { waMessageId: m.id, profileName: m.name });
    } catch (e) { logger.error('whatsapp inbound failed', { err: e }); }
  }
});

export default r;
