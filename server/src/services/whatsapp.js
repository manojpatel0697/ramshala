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
      out.push({ phoneNumberId: pnid, from: m.from, id: m.id, text: text || (m.type === 'image' ? m.image?.caption || '' : ''), type: m.type, mediaId: m.type === 'image' ? m.image?.id : undefined, name: v.contacts?.[0]?.profile?.name || '' });
    }
  }
  return out;
}

/** Download an image a parent sent (e.g. a payment screenshot). Max 5 MB. */
export async function downloadMedia(centre, mediaId) {
  if (config.waDryRun || !centre.wa_token_enc) return null;
  const auth = { Authorization: `Bearer ${decrypt(centre.wa_token_enc)}` };
  const meta = await (await fetch(`https://graph.facebook.com/${config.waGraphVersion}/${mediaId}`, { headers: auth })).json();
  if (!meta.url || meta.file_size > 5e6) return null;
  const r = await fetch(meta.url, { headers: auth });
  return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
}

/** Send a free-form text reply (allowed within 24 h of the parent's last message). */
export async function sendText(centre, toDigits, text) {
  if (!centre.wa_phone_number_id || !centre.wa_token_enc) return { skipped: 'not_connected' };
  const to = toDigits.length === 10 ? '91' + toDigits : toDigits;
  if (config.waDryRun) { if (config.waDryRunDelayMs) await new Promise(r => setTimeout(r, config.waDryRunDelayMs)); return { dryRun: true, to }; }
  const r = await fetch(`https://graph.facebook.com/${config.waGraphVersion}/${centre.wa_phone_number_id}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${decrypt(centre.wa_token_enc)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { preview_url: false, body: text.slice(0, 4000) } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(`WhatsApp send failed (${r.status}): ${j.error?.message || 'unknown error'}`); e.code = j.error?.code; throw e; }
  return { id: j.messages?.[0]?.id };
}

/** WhatsApp only allows plain text inside a template parameter: no new lines, tabs or long runs of spaces. */
const cleanParam = t => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, 900) || '-';

/** Send a Meta-approved template (needed outside the 24 h window; billed by Meta to the centre's WhatsApp account). */
export async function sendTemplate(centre, toDigits, name, params, lang = 'en') {
  if (!centre.wa_phone_number_id || !centre.wa_token_enc) return { skipped: 'not_connected' };
  const to = toDigits.length === 10 ? '91' + toDigits : toDigits;
  if (config.waDryRun) { if (config.waDryRunDelayMs) await new Promise(r => setTimeout(r, config.waDryRunDelayMs)); return { dryRun: true, to, template: name }; }
  const r = await fetch(`https://graph.facebook.com/${config.waGraphVersion}/${centre.wa_phone_number_id}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${decrypt(centre.wa_token_enc)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name, language: { code: lang }, components: [{ type: 'body', parameters: params.map(t => ({ type: 'text', text: cleanParam(t) })) }] } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(`WhatsApp template ${name} failed (${r.status}): ${j.error?.message || 'unknown error'}`); e.code = j.error?.code; throw e; }
  return { id: j.messages?.[0]?.id };
}

/** Ask Meta to approve Ramshala's alert templates (every language) on the centre's WhatsApp Business Account. */
export async function createTemplates(centre, templates) {
  if (!centre.wa_waba_id || !centre.wa_token_enc) return templates.map(t => ({ name: t.name, status: 'not_connected' }));
  if (config.waDryRun) return templates.flatMap(t => Object.keys(t.body).map(language => ({ name: t.name, language, status: 'dry_run' })));
  const out = [];
  for (const tpl of templates) for (const [language, body] of Object.entries(tpl.body)) {
    const t = { ...tpl, body, language };
    const r = await fetch(`https://graph.facebook.com/${config.waGraphVersion}/${centre.wa_waba_id}/message_templates`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${decrypt(centre.wa_token_enc)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: t.name, language: t.language, category: 'UTILITY', components: [{ type: 'BODY', text: t.body, example: { body_text: [t.example] } }, ...(t.buttons ? [{ type: 'BUTTONS', buttons: t.buttons.map(text => ({ type: 'QUICK_REPLY', text })) }] : [])] }),
    });
    const j = await r.json().catch(() => ({}));
    out.push({ name: t.name, language: t.language, status: r.ok ? (j.status || 'PENDING') : /already exists|duplicate/i.test(j.error?.error_user_msg || j.error?.message || '') ? 'EXISTS' : 'FAILED', error: r.ok ? undefined : j.error?.error_user_msg || j.error?.message });
  }
  return out;
}
