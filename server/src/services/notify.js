// Alerts the centre pushes to parents on WhatsApp: consent request, notices, absence, marks, fee reminders, receipts.
//
// How a parent receives them: on their normal WhatsApp, from the centre's own WhatsApp Business number, in the
// parent's language (English, Kannada or Hindi). Meta allows free text only within 24 h of the parent's last
// message; outside that window a pre-approved template is used (Meta bills the centre, about ₹0.12 each).
// Only parents with consent get alerts (DPDP); every sent alert counts toward the plan's monthly cap.
//
// Two protections for the centre's number:
//  - Meta's daily cap (250 parents a day until business verification): extra alerts wait in a queue and go later.
//  - Marks go out once a day at 7 pm as one message per parent (absence alerts stay instant).
import { logger } from '../logger.js';
import { many, one, q, tx } from '../db.js';
import { hasFeature, subscription } from './plans.js';
import { bumpUsage, usageCount } from './usage.js';
import { sendTemplate, sendText } from './whatsapp.js';
import { LANGS, TEMPLATE_TEXT, T } from './i18n.js';

const NAMES = { consent: 'ramshala_consent', notice: 'ramshala_notice', absent: 'ramshala_absent', marks: 'ramshala_marks', daily: 'ramshala_daily', fee: 'ramshala_fee_due', receipt: 'ramshala_receipt' };
const EXAMPLES = {
  consent: ['Sunrise Tutorials', 'Rahul'], notice: ['Sunrise Tutorials', 'Holiday on Monday', 'The centre is closed on Monday. Classes resume on Tuesday.'],
  absent: ['Sunrise Tutorials', 'Rahul', '10th A Maths', '21 Nov'], marks: ['Sunrise Tutorials', 'Rahul', '18 / 20', 'Class Test (Maths)'],
  daily: ['Sunrise Tutorials', 'Rahul', 'Maths Weekly test 18 / 20; Science Unit test 21 / 25'],
  fee: ['Sunrise Tutorials', '₹2,500', 'Rahul (Nov 2026)', '10 Nov', 'Pay by UPI here: https://ramshala.in/pay/abc123 and send the payment screenshot to this chat.'],
  receipt: ['Sunrise Tutorials', '₹2,500', 'Rahul (Nov 2026)', 'SR/26-27/0042'],
};
/** Every template in every language, as submitted to Meta. */
export const TEMPLATES = Object.fromEntries(Object.keys(NAMES).map(k => [k, { name: NAMES[k], body: TEMPLATE_TEXT[k], example: EXAMPLES[k], buttons: k === 'consent' ? ['YES', 'NO'] : undefined }]));
const fill = (body, p) => body.replace(/\{\{(\d)\}\}/g, (_, i) => p[i - 1]);
const lang = l => (LANGS.includes(l) ? l : 'en');
const RETRY = 60 * 60_000; // try queued alerts again after an hour
const PARALLEL = 10; // alerts sent at the same time
export const BACKGROUND_OVER = 40; // more parents than this → send in the background
const META_LIMIT_ERRORS = new Set([130429, 131048, 131049, 131056, 133016]);

/** Parents (with consent) of the given students: [{ student_id, parent_id, phone, lang }]. */
export function consentingParents(centreId, studentIds) {
  if (!studentIds.length) return [];
  return many(`SELECT sp.student_id, p.id AS parent_id, p.whatsapp_no AS phone, p.language AS lang FROM student_parents sp JOIN parents p ON p.id=sp.parent_id
    WHERE p.centre_id=$1 AND sp.student_id = ANY($2) AND p.whatsapp_no <> ''
      AND EXISTS (SELECT 1 FROM consents k WHERE k.parent_id=p.id AND k.revoked_at IS NULL)`, [centreId, studentIds]);
}

/** 7 pm today in India, or now if that has passed — when the day's marks message goes. */
export function eveningSlot(now = new Date()) {
  const ist = new Date(now.getTime() + 5.5 * 3600e3); ist.setUTCHours(19, 0, 0, 0);
  const at = new Date(ist.getTime() - 5.5 * 3600e3);
  return at > now ? at : now;
}

/**
 * Send (or queue) one alert per item. Never throws: a failed alert must not undo what it is about.
 * @param {'consent'|'notice'|'absent'|'marks'|'daily'|'fee'|'receipt'} kind
 * @param {{parent_id:string, phone:string, params:string[], lang?:string}[]} items
 * @param {{at?:Date}} opt  at: queue for later (e.g. the evening marks message)
 */
export async function sendAlerts(centre, kind, items, opt = {}) {
  const out = { sent: 0, queued: 0, later: 0, notConnected: 0, failed: 0, overLimit: 0, sentTo: [] };
  if (!items.length) return out;
  const sub = subscription(centre);
  if (sub.readOnly || !hasFeature(sub, 'alerts')) return { ...out, reason: 'plan' };
  const seen = new Set(); const list = items.filter(x => { const k = x.phone + '|' + x.params.join('|'); if (seen.has(k)) return false; seen.add(k); return true; });
  if (opt.at && opt.at > new Date()) {
    for (const x of list) await queue(centre.id, kind, x, opt.at);
    return { ...out, later: list.length };
  }
  // Big lists (a notice to the whole centre) go out in the background so the owner isn't kept waiting.
  if (list.length > BACKGROUND_OVER && !opt.now) {
    for (const x of list) await queue(centre.id, kind, x, new Date());
    kick();
    return { ...out, sending: list.length };
  }
  let left = sub.limits.alerts - (await usageCount(centre.id, 'alerts'));
  // Parents this number has started a chat with in the last 24 h (Meta's daily cap counts unique people).
  const started = new Set((await many(`SELECT DISTINCT phone FROM messages WHERE centre_id=$1 AND direction='out' AND via='template' AND status='sent' AND created_at > now() - interval '24 hours'`, [centre.id])).map(r => r.phone));
  const cap = centre.wa_daily_limit || 250;
  // 1) Decide for each parent (cheap, in order): over the monthly limit, over Meta's daily cap, or send.
  const toSend = [];
  for (const x of list) {
    if (left <= 0) { out.overLimit++; continue; }
    const window = !!(await one(`SELECT 1 FROM messages WHERE centre_id=$1 AND phone=$2 AND direction='in' AND simulated=false AND created_at > now() - interval '23 hours' LIMIT 1`, [centre.id, x.phone]));
    if (!window && !started.has(x.phone) && started.size >= cap) { await queue(centre.id, kind, x, new Date(Date.now() + RETRY)); out.queued++; continue; }
    if (!window) started.add(x.phone);
    left--; toSend.push({ x, window });
  }
  // 2) Send, several at a time (Meta allows ~80 a second per number).
  for (let k = 0; k < toSend.length; k += PARALLEL) {
    await Promise.all(toSend.slice(k, k + PARALLEL).map(async ({ x, window }) => {
      const l = lang(x.lang); const text = fill(TEMPLATES[kind].body[l], x.params);
      let status = 'sent', waId = null;
      try {
        const r = window ? await sendText(centre, x.phone, text) : await sendTemplate(centre, x.phone, TEMPLATES[kind].name, x.params, l);
        waId = r.id || null;
        if (r.skipped) { status = 'not_sent'; out.notConnected++; } else { out.sent++; out.sentTo.push(x.parent_id); }
      } catch (e) {
        if (META_LIMIT_ERRORS.has(e.code)) { await queue(centre.id, kind, x, new Date(Date.now() + RETRY)); out.queued++; return; }
        status = 'failed'; out.failed++; logger.warn('alert send failed', { centre: centre.id, kind, err: e });
      }
      await tx(async db => {
        await db.query(`INSERT INTO messages(centre_id,parent_id,phone,direction,template,status,text,trace,wa_message_id,via,alert_kind,alert_params) VALUES ($1,$2,$3,'out',$4,$5,$6,$7,$8,$9,$10,$11)`,
          [centre.id, x.parent_id, x.phone, 'alert_' + kind, status, text, JSON.stringify([[`Alert: ${kind}${window ? ' (free reply window)' : ''}${l !== 'en' ? ' · ' + l : ''}`, 'bl']]), waId, window ? 'window' : 'template', kind, JSON.stringify({ params: x.params, lang: l })]);
        if (status === 'sent') await bumpUsage(db, centre.id, 'alerts');
      });
    }));
  }
  // A consent request that went out (now or later from the queue) marks the parent as asked.
  if (kind === 'consent' && out.sentTo.length) await q(`UPDATE parents SET consent_status='asked', consent_asked_at=now(), consent_asks=consent_asks+1 WHERE id = ANY($1)`, [out.sentTo]);
  if (out.overLimit) logger.info('alerts over monthly limit', { centre: centre.id, kind, skipped: out.overLimit });
  return out;
}

const queue = (centreId, kind, x, at) => q(`INSERT INTO messages(centre_id,parent_id,phone,direction,template,status,text,alert_kind,alert_params,send_after) VALUES ($1,$2,$3,'out',$4,'queued',$5,$6,$7,$8)`,
  [centreId, x.parent_id, x.phone, 'alert_' + kind, fill(TEMPLATES[kind].body[lang(x.lang)], x.params), kind, JSON.stringify({ params: x.params, lang: lang(x.lang) }), at]);

/**
 * Send what is due from the queue. Marks waiting for the evening are merged into one "today's update"
 * per parent. Runs every 15 minutes; alerts still queued after 2 days are dropped (marked failed).
 */
let running = null, again = false;
/** Start sending what is due now, without waiting (one run at a time). */
export function kick() { if (running) { again = true; return; } running = processQueue().catch(e => logger.warn('alert queue failed', { err: e })).finally(() => { running = null; if (again) { again = false; kick(); } }); }
/** Wait for background sending to finish (tests). */
export const idle = async () => { while (running) await running; };

export async function processQueue(now = new Date()) {
  await q(`UPDATE messages SET status='failed', trace='[["Not sent: still over Meta daily limit after 2 days","rd"]]' WHERE status='queued' AND created_at < now() - interval '2 days'`);
  const due = await many(`SELECT m.*, c.name AS centre_name FROM messages m JOIN centres c ON c.id=m.centre_id WHERE m.status='queued' AND m.send_after <= $1 ORDER BY m.created_at`, [now]);
  let sent = 0;
  // Centres are independent (each has its own WhatsApp number), so they are sent side by side.
  await Promise.all(Object.entries(Object.groupBy(due, m => m.centre_id)).map(async ([cid, rows]) => {
    const centre = await one('SELECT * FROM centres WHERE id=$1', [cid]);
    await q('DELETE FROM messages WHERE id = ANY($1)', [rows.map(r => r.id)]);
    // Evening marks: one message per parent with every result of the day.
    const marks = rows.filter(r => r.alert_kind === 'marks'); const others = rows.filter(r => r.alert_kind !== 'marks');
    const daily = Object.values(Object.groupBy(marks, r => r.parent_id)).map(rs => {
      const ps = rs.map(r => r.alert_params.params);
      return rs.length === 1 ? { kind: 'marks', item: { parent_id: rs[0].parent_id, phone: rs[0].phone, params: ps[0], lang: rs[0].alert_params.lang } }
        : { kind: 'daily', item: { parent_id: rs[0].parent_id, phone: rs[0].phone, lang: rs[0].alert_params.lang, params: [centre.name, [...new Set(ps.map(p => p[1]))].join(', '), ps.map(p => `${p[3]} ${p[2]}`).join('; ')] } };
    });
    const jobs = [...daily, ...others.map(r => ({ kind: r.alert_kind, item: { parent_id: r.parent_id, phone: r.phone, params: r.alert_params.params, lang: r.alert_params.lang } }))];
    for (const [kind, js] of Object.entries(Object.groupBy(jobs, j => j.kind))) sent += (await sendAlerts(centre, kind, js.map(j => j.item), { now: true })).sent;
  }));
  return sent;
}

export const MAX_ASKS = 3; // asking more often gets the centre's number blocked/reported

/**
 * Ask parents on WhatsApp for consent (they reply YES or NO). Skips parents who already agreed,
 * were asked in the last 24 h, or have been asked MAX_ASKS times.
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
    else items.push({ parent_id: p.id, phone: p.whatsapp_no, params: [centre.name, p.kids || p.name], lang: p.language });
  }
  // Consent requests go to parents who haven't agreed yet — the one alert that doesn't need prior consent.
  const r = await sendAlerts(centre, 'consent', items);
  return { ...r, skipped };
}

/** The pay line inside a fee reminder, in the parent's language. */
export const payLine = (l, link) => (link ? T(l, 'payHere', link) : T(l, 'payOffice'));

/** Plain-language summary for the owner, e.g. "WhatsApp sent to 12 parents". */
export function alertSummary(r) {
  if (!r || r.reason === 'plan') return '';
  const bits = [];
  if (r.sent) bits.push(`WhatsApp sent to ${r.sent} parent${r.sent === 1 ? '' : 's'}`);
  if (r.sending) bits.push(`Sending to ${r.sending} parents on WhatsApp now — it takes a minute or two`);
  if (r.later) bits.push(`${r.later} will go in the 7 pm update`);
  if (r.queued) bits.push(`${r.queued} waiting (WhatsApp's daily limit) — they go out automatically later`);
  if (r.notConnected) bits.push('connect your WhatsApp number in Settings to send alerts');
  if (r.overLimit) bits.push(`${r.overLimit} not sent — this month's alert limit is used up`);
  if (r.failed) bits.push(`${r.failed} failed`);
  return bits.join(' · ');
}
