// Handles one inbound parent / enquiry message: answer from the centre's data, store both
// messages, hand unsure questions to the owner, and (for real WhatsApp) send the reply.
import { logger } from '../logger.js';
import { one, tx } from '../db.js';
import { audit, fmtPhone } from '../http.js';
import { createBrain } from './brain.js';
import { todayISO, addDaysISO } from './dates.js';
import { vectorHits } from './knowledge.js';
import { hasFeature, subscription } from './plans.js';
import { loadState } from './state.js';
import { bumpUsage, usageCount } from './usage.js';
import { sendText } from './whatsapp.js';
import { ocrEnabled, readText } from './ocr.js';
import { createClaim, inr, parseProof } from './payments.js';
import { putFile } from './storage.js';
import { sniffImage } from './filetype.js';
import { T, detectLang } from './i18n.js';

const YES = new Set(['YES', 'Y', 'YA', 'YEAH', 'OK', 'OKAY', 'AGREE', 'HAAN', 'HAA', 'HA', 'HAN', 'JI', 'HOUDU', 'SARI', 'SARIYA']);
const NO = new Set(['NO', 'N', 'NAHI', 'NAHIN', 'NA', 'ILLA', 'BEDA']);
// The same answers typed in Kannada or Hindi script.
const YES_N = new Set(['ಹೌದು', 'ಸರಿ', 'ಒಪ್ಪಿಗೆ', 'ಒಪ್ಪುತ್ತೇನೆ', 'हाँ', 'हां', 'हा', 'जी', 'ठीक है', 'सहमत']);
const NO_N = new Set(['ಇಲ್ಲ', 'ಬೇಡ', 'नहीं', 'नही', 'ना']);

export async function brainFor(centre, question) {
  const [S, hits] = await Promise.all([loadState(centre, null), question ? vectorHits(centre.id, question) : []]);
  return { S, brain: createBrain(S, { today: todayISO(), kind: centre.kind, centreName: centre.name, centrePhone: centre.phone, centreAddress: [centre.address, centre.city].filter(Boolean).join(', '), vectorHits: hits }) };
}

/**
 * @param {object} centre centres row
 * @param {string} phone 10-digit number of the sender
 * @param {string} text message
 * @param {{simulated?:boolean, waMessageId?:string, profileName?:string}} opt
 */
export async function handleInbound(centre, phone, text, opt = {}) {
  const sub = subscription(centre);
  const parent = await one('SELECT p.*, EXISTS(SELECT 1 FROM consents k WHERE k.parent_id=p.id AND k.revoked_at IS NULL) AS consent FROM parents p WHERE centre_id=$1 AND whatsapp_no=$2', [centre.id, phone]);
  // DPDP: "STOP" withdraws WhatsApp consent, "START" gives it again — handled before any AI.
  // Writing in Kannada or Hindi switches that parent's messages to the same language.
  const dl = parent && detectLang(text);
  if (dl && dl !== parent.language) { parent.language = dl; await one('UPDATE parents SET language=$2 WHERE id=$1 RETURNING id', [parent.id, dl]); }
  const keyword = text.trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (parent && ['STOP', 'UNSUBSCRIBE', 'START'].includes(keyword)) return consentKeyword(centre, parent, phone, text, keyword === 'START', opt);
  // Answer to the consent request ("Reply YES to agree, or NO…"), in English, Hindi or Kannada.
  const said = text.trim().replace(/[.!।]+$/, '');
  if (parent && !parent.consent && (YES.has(keyword) || YES_N.has(said))) return consentKeyword(centre, parent, phone, text, true, opt);
  if (parent && !parent.consent && (NO.has(keyword) || NO_N.has(said))) return consentKeyword(centre, parent, phone, text, false, opt);
  // "Paid, UTR 432198765432" → payment for the owner to confirm.
  if (parent && /(?<!\d)\d{12}(?!\d)/.test(text)) { const r = await handlePaymentProof(centre, phone, { text }, opt); if (r) return r; }
  const { brain } = await brainFor(centre, text);
  const aiOn = hasFeature(sub, 'parent_ai') && !sub.readOnly && (await usageCount(centre.id, 'parent_ai')) < sub.limits.parentAiChats;

  return tx(async db => {
    let reply, parentId = null, leadId = null, template;
    if (parent) {
      parentId = parent.id;
      if (!parent.consent) reply = { text: T(parent.language, 'noConsent', centre.name), trace: [['No WhatsApp consent on record → owner', 'yl']], handover: true };
      else if (sub.status === 'paused') reply = { text: T(parent.language, 'paused', centre.name), trace: [['Centre paused → owner', 'yl']], handover: true };
      else if (aiOn) reply = brain.askParent(parent.id, text);
      else if (!sub.readOnly && (opt.simulated || (await usageCount(centre.id, 'menu')) < sub.limits.menu)) reply = brain.menuParent(parent.id, text);
      else reply = { text: T(parent.language, 'office', centre.name), trace: [['Monthly menu-reply limit reached → owner', 'yl']], handover: true };
      template = aiOn && parent.consent ? 'ai_reply' : 'menu_reply';
    } else {
      let lead = (await db.query('SELECT * FROM leads WHERE centre_id=$1 AND whatsapp_no=$2 ORDER BY created_at DESC LIMIT 1', [centre.id, phone])).rows[0];
      if (!lead) {
        lead = (await db.query(`INSERT INTO leads(centre_id,name,whatsapp_no,course,stage,next_followup) VALUES ($1,$2,$3,'Not shared yet','New',$4) RETURNING *`,
          [centre.id, opt.profileName || 'WhatsApp enquiry ' + fmtPhone(phone), phone, addDaysISO(todayISO(), 1)])).rows[0];
        lead.isNew = true;
        await audit(db, centre.id, null, `enquiry.created — new WhatsApp number ${fmtPhone(phone)}`, 'leads');
      }
      leadId = lead.id;
      if (aiOn) {
        reply = brain.askNew(text, lead); template = 'ai_reply';
        const u = reply.lead || {};
        if (Object.keys(u).length) {
          await db.query('UPDATE leads SET course=COALESCE($2,course), stage=COALESCE($3,stage), next_followup=COALESCE($4,next_followup) WHERE id=$1', [lead.id, u.course || null, u.stage || null, u.next_followup || null]);
          if (u.stage) await audit(db, centre.id, null, `Lead ${fmtPhone(phone)} → ${u.stage}`, 'leads');
        }
      } else {
        reply = { text: `Hi! This is ${centre.name}. Thank you for your enquiry — the office will reply here shortly. Please share your child's class and board.`, trace: [['Enquiry → owner', 'yl']], handover: true };
        template = 'menu_reply';
      }
    }
    const handover = !!reply.handover;
    const inMsg = (await db.query(`INSERT INTO messages(centre_id,parent_id,lead_id,phone,direction,status,text,handover,wa_message_id,simulated)
      VALUES ($1,$2,$3,$4,'in','received',$5,$6,$7,$8) RETURNING id`, [centre.id, parentId, leadId, phone, text, handover, opt.waMessageId || null, !!opt.simulated])).rows[0];
    if (template === 'ai_reply') await bumpUsage(db, centre.id, 'parent_ai');
    if (template === 'menu_reply' && parent && !opt.simulated && !reply.handover) await bumpUsage(db, centre.id, 'menu');
    if (handover) await audit(db, centre.id, null, 'Parent question handed to owner (AI unsure)', 'messages');

    let status = opt.simulated ? 'simulated' : 'sent', waId = null;
    if (!opt.simulated) {
      try { const r = await sendText(centre, phone, reply.text); waId = r.id || null; if (r.skipped) status = 'not_sent'; }
      catch (e) { status = 'failed'; logger.warn('whatsapp send failed', { centre: centre.id, err: e }); }
    }
    await db.query(`INSERT INTO messages(centre_id,parent_id,lead_id,phone,direction,template,status,text,trace,wa_message_id,simulated)
      VALUES ($1,$2,$3,$4,'out',$5,$6,$7,$8,$9,$10)`, [centre.id, parentId, leadId, phone, template, status, reply.text, JSON.stringify(reply.trace || []), waId, !!opt.simulated]);
    return { inId: inMsg.id, text: reply.text, trace: reply.trace, handover, status };
  });
}

/** YES/START → consent recorded. NO/STOP → no consent, and the owner sees it in WhatsApp chats to follow up. */
async function consentKeyword(centre, parent, phone, text, grant, opt) {
  const word = text.trim().toUpperCase().replace(/[^A-Z]/g, '');
  const via = ['STOP', 'UNSUBSCRIBE', 'START'].includes(word) ? word : grant ? 'YES' : 'NO';
  return tx(async db => {
    if (grant && !parent.consent) await db.query('INSERT INTO consents(centre_id,parent_id,channel) VALUES ($1,$2,$3)', [centre.id, parent.id, 'whatsapp']);
    if (!grant && parent.consent) await db.query('UPDATE consents SET revoked_at=CURRENT_DATE WHERE parent_id=$1 AND revoked_at IS NULL', [parent.id]);
    await db.query('UPDATE parents SET consent_status=$2 WHERE id=$1', [parent.id, grant ? 'yes' : 'no']);
    await audit(db, centre.id, null, `${grant ? 'Consent given' : 'Said no to WhatsApp messages'}: ${parent.name} replied ${via} on WhatsApp`, 'consents');
    const reply = T(parent.language, grant ? 'yes' : via === 'NO' ? 'no' : 'stop', centre.name);
    // A "no" is handed to the owner so they can talk to the parent and ask again.
    const inMsg = (await db.query(`INSERT INTO messages(centre_id,parent_id,phone,direction,status,text,handover,wa_message_id,simulated) VALUES ($1,$2,$3,'in','received',$4,$5,$6,$7) RETURNING id`, [centre.id, parent.id, phone, text, !grant, opt.waMessageId || null, !!opt.simulated])).rows[0];
    let status = opt.simulated ? 'simulated' : 'sent';
    if (!opt.simulated) { try { const r = await sendText(centre, phone, reply); if (r.skipped) status = 'not_sent'; } catch (e) { status = 'failed'; logger.warn('whatsapp send failed', { centre: centre.id, err: e }); } }
    await db.query(`INSERT INTO messages(centre_id,parent_id,phone,direction,template,status,text,simulated) VALUES ($1,$2,$3,'out','consent_reply',$4,$5,$6)`, [centre.id, parent.id, phone, status, reply, !!opt.simulated]);
    return { inId: inMsg.id, text: reply, trace: [[grant ? `Consent given (${via})` : `No consent (${via}) → owner`, grant ? 'or' : 'yl']], handover: !grant, status };
  });
}

/**
 * A parent sends a payment screenshot (or a message with the 12-digit UPI reference): read it on our server,
 * queue it for the owner to confirm, and tell the parent. Returns null if it isn't a payment from a known parent.
 */
export async function handlePaymentProof(centre, phone, { bytes = null, text = '' }, opt = {}) {
  const parent = await one('SELECT * FROM parents WHERE centre_id=$1 AND whatsapp_no=$2', [centre.id, phone]);
  if (!parent) return null;
  let read = text;
  if (bytes && ocrEnabled()) { try { read += '\n' + await readText(bytes); } catch (e) { logger.warn('screenshot read failed', { err: e }); } }
  const { amount, ref } = parseProof(read);
  if (!bytes && !ref) return null;
  const dup = ref && await one(`SELECT 1 FROM payment_claims WHERE centre_id=$1 AND ref=$2 AND status<>'rejected' UNION SELECT 1 FROM payments WHERE centre_id=$1 AND txn_ref=$2`, [centre.id, ref]);
  const type = bytes && sniffImage(bytes);
  const key = type && !dup ? await putFile(`payproof/${centre.id}/${Date.now()}.${type === 'image/png' ? 'png' : 'jpg'}`, bytes, type) : '';
  return tx(async db => {
    if (!dup) await createClaim(db, centre.id, parent.id, { amount, ref, source: bytes ? 'screenshot' : 'message', file_key: key });
    const reply = dup ? T(parent.language, 'payDup', centre.name, ref) : T(parent.language, 'payThanks', centre.name, amount && inr(amount), ref);
    const inMsg = (await db.query(`INSERT INTO messages(centre_id,parent_id,phone,direction,status,text,wa_message_id,simulated) VALUES ($1,$2,$3,'in','received',$4,$5,$6) RETURNING id`, [centre.id, parent.id, phone, text || '[payment screenshot]', opt.waMessageId || null, !!opt.simulated])).rows[0];
    let status = opt.simulated ? 'simulated' : 'sent';
    if (!opt.simulated) { try { const r = await sendText(centre, phone, reply); if (r.skipped) status = 'not_sent'; } catch (e) { status = 'failed'; logger.warn('whatsapp send failed', { centre: centre.id, err: e }); } }
    await db.query(`INSERT INTO messages(centre_id,parent_id,phone,direction,template,status,text,trace,simulated) VALUES ($1,$2,$3,'out','payment_reply',$4,$5,$6,$7)`, [centre.id, parent.id, phone, status, reply, JSON.stringify([['Payment proof → owner confirms', 'bl']]), !!opt.simulated]);
    return { inId: inMsg.id, text: reply, trace: [['Payment proof → owner confirms', 'bl']], handover: false, status };
  });
}
