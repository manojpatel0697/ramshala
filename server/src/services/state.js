// Loads a centre's data in the shape the web app uses (the "S" object), scoped to the user's role.
import { many } from '../db.js';
import { fmtPhone } from '../http.js';
import { addDaysISO, chatTime, todayISO } from './dates.js';
import { subscription, METERS } from './plans.js';
import { monthKey } from './dates.js';

/** Limits as JSON (Infinity → null = unlimited) plus the monthly meters for the Settings page. */
const limitsJSON = l => ({ name: l.name, students: l.students, teachers: Number.isFinite(l.teachers) ? l.teachers : null, branches: l.branches, docs: l.docs, photoMonths: l.photoMonths, meters: METERS.map(([kind, key, label]) => ({ kind, label, limit: l[key] })) });

const ATT_DAYS = 200;      // attendance window sent to the app
const MSG_LIMIT = 400;
const AUDIT_LIMIT = 300;

const mapBatch = b => ({ id: b.id, centre_id: b.centre_id, cls: b.cls, name: b.cls, subject: b.subject, teacher_id: b.teacher_id, days: b.days || [], time: b.time_text });

/**
 * @param {object} centre centres row
 * @param {{id:string, role:'owner'|'teacher'}|null} user  null = full snapshot for the AI (server only)
 */
export async function loadState(centre, user) {
  const cid = centre.id;
  const owner = !user || user.role === 'owner';
  const today = todayISO();
  const attSince = addDaysISO(today, -ATT_DAYS);

  const [users, batchesRaw, classes] = await Promise.all([
    many('SELECT id, centre_id, name, phone, role, must_change_password FROM users WHERE centre_id=$1 AND active ORDER BY role DESC, created_at', [cid]),
    many('SELECT * FROM batches WHERE centre_id=$1 ORDER BY cls, subject', [cid]),
    many('SELECT id, name, section, board, label, sort_order FROM classes WHERE centre_id=$1', [cid]),
  ]);
  classes.sort((a, b) => a.sort_order - b.sort_order || a.label.localeCompare(b.label, 'en', { numeric: true }));
  const batches = batchesRaw.map(mapBatch);
  const myClasses = owner ? null : [...new Set(batches.filter(b => b.teacher_id === user.id).map(b => b.cls))];
  const myBatchIds = owner ? null : batches.filter(b => myClasses.includes(b.cls)).map(b => b.id);

  const clsFilter = owner ? '' : ' AND cls = ANY($2)';
  const bFilter = owner ? '' : ' AND batch_id = ANY($2)';
  const p2 = owner ? [cid] : [cid, myClasses];
  const pb = owner ? [cid] : [cid, myBatchIds];

  const [students, exams, attendance, notices] = await Promise.all([
    many(`SELECT id, centre_id, cls, roll_no, name, dob, status, joined, completed_on FROM students WHERE centre_id=$1${clsFilter} ORDER BY cls, roll_no, name`, p2),
    many(`SELECT id, batch_id, name, subject, max_marks, date FROM exams WHERE centre_id=$1${bFilter} ORDER BY date`, pb),
    many(`SELECT id, student_id, batch_id, date, status, source, marked_by FROM attendance WHERE centre_id=$1 AND date >= $${owner ? 2 : 3}${bFilter} ORDER BY date`, owner ? [cid, attSince] : [cid, myBatchIds, attSince]),
    many('SELECT id, title, text, target, date, sent, created_by AS by FROM notices WHERE centre_id=$1 ORDER BY date DESC', [cid]),
  ]);
  const examIds = exams.map(e => e.id);
  const marks = examIds.length ? await many('SELECT id, exam_id, student_id, score, source, confirmed_by, confirmed_at FROM marks WHERE centre_id=$1 AND exam_id = ANY($2)', [cid, examIds]) : [];
  const firstBatch = {}; batches.forEach(b => { if (!firstBatch[b.cls]) firstBatch[b.cls] = b.id; });
  students.forEach(s => { s.batch_id = firstBatch[s.cls] || null; s.dob = s.dob || ''; s.ability = 0.7; });

  const sub = subscription(centre, today);
  const usage = Object.fromEntries((await many('SELECT kind, count FROM ai_usage WHERE centre_id=$1 AND month=$2', [cid, monthKey()])).map(x => [x.kind, x.count]));
  const S = {
    live: true, demo: false, seq: 0,
    centres: [{ id: cid, kind: centre.kind, name: centre.name, city: centre.city, address: centre.address, phone: centre.phone, plan: centre.plan, has_logo: !!centre.logo_key, wa_connected: !!centre.wa_phone_number_id, wa_waba: !!centre.wa_waba_id, alert_absent: centre.alert_absent !== false, alert_marks: centre.alert_marks !== false, marks_daily: centre.marks_daily !== false, wa_daily_limit: centre.wa_daily_limit, upi_id: owner ? centre.upi_id || '' : '', upi_name: owner ? centre.upi_name || '' : '', receipt_prefix: centre.receipt_prefix }],
    sub: { plan: sub.status === 'trial' ? 'growth' : sub.plan, chosen: sub.plan, status: sub.status, setup: sub.setup, setupEnds: sub.setupEnds, started: sub.started, daysLeft: sub.daysLeft, paidUntil: sub.paidUntil, readOnly: sub.readOnly, features: sub.limits.features, limits: limitsJSON(sub.limits), usage },
    users: users.map(u => ({ ...u, phone: owner ? fmtPhone(u.phone) : '' })),
    classes, batches, students, exams, marks, attendance, notices,
    parents: [], student_parents: [], consents: [], fee_plans: [], fee_dues: [], payments: [], leads: [], messages: [],
    knowledge_docs: [], knowledge_chunks: [], uploads: [], audit_log: [],
  };
  if (!owner) return S;

  const [parents, sp, consents, plans, dues, pays, leads, docs, chunks, claims] = await Promise.all([
    many('SELECT id, name, whatsapp_no, language, consent_status, consent_asks, consent_asked_at FROM parents WHERE centre_id=$1', [cid]),
    many('SELECT sp.student_id, sp.parent_id, sp.relation FROM student_parents sp JOIN students s ON s.id=sp.student_id WHERE s.centre_id=$1', [cid]),
    many('SELECT id, parent_id, granted_at, revoked_at, channel FROM consents WHERE centre_id=$1', [cid]),
    many('SELECT id, name, cls, amount, cycle, installments FROM fee_plans WHERE centre_id=$1 ORDER BY cls', [cid]),
    many('SELECT id, student_id, plan_id, period, due_date, amount, note FROM fee_dues WHERE centre_id=$1 ORDER BY due_date', [cid]),
    many('SELECT id, due_id, amount, method, txn_ref, paid_at, receipt_no, received_by FROM payments WHERE centre_id=$1 ORDER BY created_at', [cid]),
    many('SELECT id, name, whatsapp_no, course, stage, next_followup FROM leads WHERE centre_id=$1 ORDER BY created_at DESC', [cid]),
    many('SELECT id, title, text, uploaded_by, created_at FROM knowledge_docs WHERE centre_id=$1 ORDER BY created_at', [cid]),
    many('SELECT id, doc_id, text FROM knowledge_chunks WHERE centre_id=$1 ORDER BY doc_id, idx', [cid]),
    many(`SELECT id, parent_id, due_id, amount, ref, source, (file_key<>'') AS has_image, created_at FROM payment_claims WHERE centre_id=$1 AND status='pending' ORDER BY created_at`, [cid]),
  ]);
  Object.assign(S, {
    parents: parents.map(p => ({ ...p, whatsapp_no: fmtPhone(p.whatsapp_no) })),
    student_parents: sp, consents, fee_plans: plans, fee_dues: dues, payments: pays,
    leads: leads.map(l => ({ ...l, whatsapp_no: fmtPhone(l.whatsapp_no), next_followup: l.next_followup || '' })),
    knowledge_docs: docs, knowledge_chunks: chunks, pay_claims: claims,
  });
  if (!user) return S; // AI snapshot: no chat history or audit needed

  const [msgs, audit] = await Promise.all([
    many(`SELECT * FROM (SELECT id, parent_id, lead_id, phone, direction, template, status, text, trace, handover, resolved, simulated, created_at
            FROM messages WHERE centre_id=$1 ORDER BY created_at DESC LIMIT ${MSG_LIMIT}) m
          UNION SELECT id, parent_id, lead_id, phone, direction, template, status, text, trace, handover, resolved, simulated, created_at
            FROM messages WHERE centre_id=$1 AND handover AND NOT resolved
          ORDER BY created_at`, [cid]),
    many(`SELECT id, user_id, actor, entity, text, at FROM audit_log WHERE centre_id=$1 ORDER BY at DESC LIMIT ${AUDIT_LIMIT}`, [cid]),
  ]);
  S.messages = msgs.map(m => ({ id: m.id, parent_id: m.parent_id || (m.lead_id ? 'lead:' + m.lead_id : 'new'), direction: m.direction, template: m.template, status: m.status, text: m.text, trace: m.trace || undefined, handover: m.handover, resolved: m.resolved, simulated: m.simulated, time: chatTime(m.created_at), at: m.created_at }));
  S.audit_log = audit.map(a => ({ id: String(a.id), user_id: a.user_id || a.actor || 'system', entity: a.entity, text: a.text, at: a.at }));
  return S;
}
