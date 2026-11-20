// WhatsApp Cloud API (Meta): verify webhook signatures and send text replies.
import { createHmac } from 'node:crypto';
import { config } from '../config.js';
import { decrypt, safeEqual } from './crypto.js';

export function verifySignature(rawBody, header) {
  if (!config.waAppSecret) return false;
  const expected = 'sha256=' + createHmac('sha256', config.waAppSecret).update(rawBody).digest('hex');
  return !!header && safeEqual(expected, header);
}

/** Extract inbound text messages from a webhook payload. */
export function inboundMessages(body) {
  const out = [];
  for (const entry of body?.entry || []) for (const ch of entry.changes || []) {
    const v = ch.value || {}; const pnid = v.metadata?.phone_number_id;
    for (const m of v.messages || []) {
      const text = m.type === 'text' ? m.text?.body : m.type === 'button' ? m.button?.text : m.type === 'interactive' ? (m.interactive?.button_reply?.title || m.interactive?.list_reply?.title) : null;
      out.push({ phoneNumberId: pnid, from: m.from, id: m.id, text: text || '', type: m.type, name: v.contacts?.[0]?.profile?.name || '' });
    }
  }
  return out;
}

/** Send a free-form text reply (allowed within 24 h of the parent's last message). */
export async function sendText(centre, toDigits, text) {
  if (!centre.wa_phone_number_id || !centre.wa_token_enc) return { skipped: 'not_connected' };
  const to = toDigits.length === 10 ? '91' + toDigits : toDigits;
  if (config.waDryRun) return { dryRun: true, to };
  const r = await fetch(`https://graph.facebook.com/${config.waGraphVersion}/${centre.wa_phone_number_id}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${decrypt(centre.wa_token_enc)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { preview_url: false, body: text.slice(0, 4000) } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`WhatsApp send failed (${r.status}): ${j.error?.message || 'unknown error'}`);
  return { id: j.messages?.[0]?.id };
}
