// Alerts the centre pushes to parents on WhatsApp: notices, absence, new marks and fee reminders.
//
// How a parent receives them: on their normal WhatsApp, from the centre's own WhatsApp Business number.
// Meta allows free text only within 24 h of the parent's last message to the centre; outside that window
// a pre-approved "utility" template is used (Meta bills the centre's WhatsApp account, about ₹0.12 each).
// Only parents with consent on record get alerts (DPDP); every alert counts toward the plan's monthly cap.
import { logger } from '../logger.js';
import { many, one, q, tx } from '../db.js';
import { hasFeature, subscription } from './plans.js';
import { bumpUsage, usageCount } from './usage.js';
import { sendTemplate, sendText } from './whatsapp.js';

export const TEMPLATES = {
  consent: { name: 'ramshala_consent', body: 'Hello from {{1}}! We would like to send you {{2}}\'s attendance, marks, fee reminders and notices on WhatsApp. Reply YES to agree, or NO if you do not want these messages.', example: ['Sunrise Tutorials', 'Rahul'], buttons: ['YES', 'NO'] },
  notice: { name: 'ramshala_notice', body: 'Notice from {{1}}\n\n*{{2}}*\n{{3}}\n\nReply here if you have a question. Reply STOP to stop these messages.', example: ['Sunrise Tutorials', 'Holiday on Monday', 'The centre is closed on Monday. Classes resume on Tuesday.'] },
  absent: { name: 'ramshala_absent', body: 'Attendance update from {{1}}: {{2}} was marked absent for {{3}} on {{4}}. If this is a mistake, please reply to this message. Reply STOP to stop these messages.', example: ['Sunrise Tutorials', 'Rahul', '10th A Maths', '21 Nov'] },
  marks: { name: 'ramshala_marks', body: 'Marks update from {{1}}: {{2}} scored {{3}} in {{4}}. Reply 1 to see all recent marks. Reply STOP to stop these messages.', example: ['Sunrise Tutorials', 'Rahul', '18 / 20', 'Class Test (Maths)'] },
  fee: { name: 'ramshala_fee_due', body: 'Fee reminder from {{1}}: {{2}} for {{3}} is pending, due on {{4}}. {{5}} Please ignore this message if you have already paid. Reply STOP to stop these messages.', example: ['Sunrise Tutorials', '₹2,500', 'Rahul (Nov 2026)', '10 Nov', 'Pay by UPI here: https://ramshala.in/pay/abc123 and send the payment screenshot to this chat.'] },
  receipt: { name: 'ramshala_receipt', body: 'Payment received by {{1}}: {{2}} for {{3}}. Receipt number {{4}}. Thank you!', example: ['Sunrise Tutorials', '₹2,500', 'Rahul (Nov 2026)', 'SR/26-27/0042'] },
};
const fill = (body, p) => body.replace(/\{\{(\d)\}\}/g, (_, i) => p[i - 1]);

/** Parents (with consent) of the given students: [{ student_id, parent_id, phone }]. */
export function consentingParents(centreId, studentIds) {
  if (!studentIds.length) return [];
  return many(`SELECT sp.student_id, p.id AS parent_id, p.whatsapp_no AS phone FROM student_parents sp JOIN parents p ON p.id=sp.parent_id
    WHERE p.centre_id=$1 AND sp.student_id = ANY($2) AND p.whatsapp_no <> ''
      AND EXISTS (SELECT 1 FROM consents k WHERE k.parent_id=p.id AND k.revoked_at IS NULL)`, [centreId, studentIds]);
}

/**
 * Send one alert per item. Never throws: a failed alert must not undo the marks or notice it is about.
 * @param {object} centre centres row
 * @param {'notice'|'absent'|'marks'|'fee'} kind
 * @param {{parent_id:string, phone:string, params:string[]}[]} items
 * @returns {Promise<{sent:number, notConnected:number, failed:number, overLimit:number, reason?:string}>}
 */
export async function sendAlerts(centre, kind, items) {
  const out = { sent: 0, notConnected: 0, failed: 0, overLimit: 0, sentTo: [] };
  if (!items.length) return out;
  const sub = subscription(centre);
  if (sub.readOnly || !hasFeature(sub, 'alerts')) return { ...out, reason: 'plan' };
  const t = TEMPLATES[kind];
  // One message per phone per alert text (a parent with two children in the batch gets two, one each).
  const seen = new Set(); const list = items.filter(x => { const k = x.phone + '|' + x.params.join('|'); if (seen.has(k)) return false; seen.add(k); return true; });
  let left = sub.limits.alerts - (await usageCount(centre.id, 'alerts'));
  for (const x of list) {
    if (left <= 0) { out.overLimit++; continue; }
    const text = fill(t.body, x.params);
    let status = 'sent', waId = null, via = kind;
    try {
      const recent = await one(`SELECT 1 FROM messages WHERE centre_id=$1 AND phone=$2 AND direction='in' AND simulated=false AND created_at > now() - interval '23 hours' LIMIT 1`, [centre.id, x.phone]);
      const r = recent ? await sendText(centre, x.phone, text) : await sendTemplate(centre, x.phone, t.name, x.params);
      if (recent) via += ' (free reply window)';
      waId = r.id || null;
      if (r.skipped) { status = 'not_sent'; out.notConnected++; } else { out.sent++; out.sentTo.push(x.parent_id); }
    } catch (e) { status = 'failed'; out.failed++; logger.warn('alert send failed', { centre: centre.id, kind, err: e }); }
    await tx(async db => {
      await db.query(`INSERT INTO messages(centre_id,parent_id,phone,direction,template,status,text,trace,wa_message_id) VALUES ($1,$2,$3,'out',$4,$5,$6,$7,$8)`,
        [centre.id, x.parent_id, x.phone, 'alert_' + kind, status, text, JSON.stringify([[`Alert: ${via}`, 'bl']]), waId]);
      if (status === 'sent') { await bumpUsage(db, centre.id, 'alerts'); left--; }
    });
  }
  if (out.overLimit) logger.info('alerts over monthly limit', { centre: centre.id, kind, skipped: out.overLimit });
  return out;
}

export const MAX_ASKS = 3; // asking more often gets the centre's number blocked/reported

/**
 * Ask parents on WhatsApp for consent (they reply YES or NO). Skips parents who already agreed,
 * were asked in the last 24 h, or have been asked MAX_ASKS times.
 * @returns {Promise<{sent:number, skipped:string[], notConnected:number, failed:number, overLimit:number}>}
 */
export async function askConsent(centre, parentIds) {
  const ps = await many(`SELECT p.*, (SELECT string_agg(split_part(s.name,' ',1), ' and ' ORDER BY s.name) FROM student_parents sp JOIN students s ON s.id=sp.student_id WHERE sp.parent_id=p.id AND s.status='active') AS kids,
      EXISTS (SELECT 1 FROM consents k WHERE k.parent_id=p.id AND k.revoked_at IS NULL) AS agreed
    FROM parents p WHERE p.centre_id=$1 AND p.id = ANY($2)`, [centre.id, parentIds]);
  const skipped = []; const items = [];
  for (const p of ps) {
    if (p.agreed) skipped.push(`${p.name}: already agreed`);
    else if (p.consent_asks >= MAX_ASKS) skipped.push(`${p.name}: already asked ${MAX_ASKS} times — please call them`);
    else if (p.consent_asked_at && Date.now() - new Date(p.consent_asked_at) < 864e5) skipped.push(`${p.name}: asked in the last 24 hours`);
    else items.push({ parent_id: p.id, phone: p.whatsapp_no, params: [centre.name, p.kids || p.name] });
  }
  // Consent requests go to parents who haven't agreed yet — the one alert that doesn't need prior consent.
  const r = await sendAlerts(centre, 'consent', items);
  if (r.sent) await q(`UPDATE parents SET consent_status='asked', consent_asked_at=now(), consent_asks=consent_asks+1 WHERE id = ANY($1)`, [r.sentTo]);
  return { ...r, skipped };
}

/** Plain-language summary for the owner, e.g. "WhatsApp sent to 12 parents". */
export function alertSummary(r) {
  if (!r || r.reason === 'plan') return '';
  const bits = [];
  if (r.sent) bits.push(`WhatsApp sent to ${r.sent} parent${r.sent === 1 ? '' : 's'}`);
  if (r.notConnected) bits.push('connect your WhatsApp number in Settings to send alerts');
  if (r.overLimit) bits.push(`${r.overLimit} not sent — this month's alert limit is used up`);
  if (r.failed) bits.push(`${r.failed} failed`);
  return bits.join(' · ');
}
