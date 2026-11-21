// Teacher + owner work: voice/typed marks parsing, marks-sheet photos, confirming marks & attendance, and AI.
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { one, many, tx } from '../db.js';
import { requireAuth, requireOwner, requireWritable } from '../auth.js';
import { audit, bad, forbidden, HttpError, normPhone, notFound, parse } from '../http.js';
import { createBrain } from '../services/brain.js';
import { brainFor, handleInbound } from '../services/conversation.js';
import { todayISO } from '../services/dates.js';
import { ocrEnabled, readSheet, reviewFromRows } from '../services/ocr.js';
import { putFile } from '../services/storage.js';
import { sniffImage } from '../services/filetype.js';
import { bumpUsage, usageCount } from '../services/usage.js';
import { alertSummary, consentingParents, eveningSlot, sendAlerts } from '../services/notify.js';
import { fd } from '../services/dates.js';
import { needFeature } from './owner/_shared.js';

const r = Router();

/** Photos waiting to be read, one at a time, results kept 15 minutes for the teacher's app to collect. */
const MAX_WAITING = 40;
const photoQueue = (() => {
  const jobs = new Map(); let seq = 0, chain = Promise.resolve(), waiting = 0;
  return {
    waiting: () => waiting,
    add(userId, fn) {
      const id = `${Date.now().toString(36)}${(++seq).toString(36)}`; const j = { userId, status: 'waiting', place: ++waiting };
      jobs.set(id, j);
      chain = chain.then(async () => { j.status = 'reading'; try { j.review = await fn(); j.status = 'done'; } catch (e) { j.status = 'error'; j.err = e.message; } waiting--; for (const o of jobs.values()) if (o.status === 'waiting') o.place--; });
      setTimeout(() => jobs.delete(id), 15 * 60_000).unref();
      return id;
    },
    status(id, userId) { const j = jobs.get(id); if (!j || j.userId !== userId) return null; return { job: id, status: j.status, ahead: j.status === 'waiting' ? j.place - 1 : 0, ...(j.review || {}) }; },
  };
})();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const W = [requireAuth, requireWritable];

/** Batches this user may enter marks for. Owners: all. Teachers: their own. */
async function allowedBatches(user) {
  return user.role === 'owner'
    ? many('SELECT * FROM batches WHERE centre_id=$1', [user.centre_id])
    : many('SELECT * FROM batches WHERE centre_id=$1 AND teacher_id=$2', [user.centre_id, user.id]);
}
const studentsOfCls = (cid, cls) => many(`SELECT id, name, cls FROM students WHERE centre_id=$1 AND cls=$2 AND status='active' ORDER BY roll_no, name`, [cid, cls]);

/* Parse what the teacher said or typed into rows to review. Nothing is saved here. */
// Typed marks work on every plan (parsing text costs nothing); the microphone is a Plus+ feature in the app.
r.post('/voice/parse', ...W, async (req, res) => {
  const { text } = parse(z.object({ text: z.string().trim().min(2).max(3000) }), req.body);
  const mine = await allowedBatches(req.user);
  if (!mine.length) throw bad('No batches are assigned to you yet. Ask the owner to assign your batches.');
  const classes_ = [...new Set(mine.map(b => b.cls))];
  const students = await many(`SELECT id, name, cls, status FROM students WHERE centre_id=$1 AND cls = ANY($2) AND status='active'`, [req.user.centre_id, classes_]);
  const classes = await many('SELECT name, section, label FROM classes WHERE centre_id=$1 AND label = ANY($2)', [req.user.centre_id, classes_]);
  const S = { classes, batches: mine.map(b => ({ id: b.id, cls: b.cls, subject: b.subject, teacher_id: b.teacher_id, days: b.days, time: b.time_text })), students, student_parents: [], exams: [], marks: [], attendance: [], fee_dues: [], payments: [], leads: [], notices: [], knowledge_docs: [], knowledge_chunks: [] };
  const out = createBrain(S, { today: todayISO(), centreName: req.centre.name }).parseVoice(text, null);
  res.json(out);
});

/* Photo of a printed/handwritten marks sheet → rows to review (read on our own server). */
r.post('/ocr', ...W, needFeature('ocr', 'Photo of marks sheet'), upload.single('photo'), async (req, res) => {
  const f = req.file; const type = f && sniffImage(f.buffer); if (!type || type === 'image/webp') throw bad('Upload a JPG or PNG photo of the marks sheet');
  f.mimetype = type;
  if (!ocrEnabled()) throw new HttpError(501, 'Photo reading is not switched on for this server yet.');
  const { batch_id } = parse(z.object({ batch_id: z.string().uuid() }), req.body);
  const b = (await allowedBatches(req.user)).find(x => x.id === batch_id); if (!b) throw forbidden('That is not one of your batches');
  const used = await usageCount(req.user.centre_id, 'ocr');
  if (used >= req.sub.limits.ocr) throw new HttpError(402, `You have used this month's ${req.sub.limits.ocr} photo reads. Type or speak the marks instead.`);
  if (photoQueue.waiting() >= MAX_WAITING) throw new HttpError(503, 'Many photos are being read right now. Please try again in a minute.');
  const key = `sheets/${req.user.centre_id}/${todayISO()}/${Date.now()}.${f.mimetype === 'image/png' ? 'png' : 'jpg'}`;
  await putFile(key, f.buffer, f.mimetype);
  await tx(async db => {
    await bumpUsage(db, req.user.centre_id, 'ocr');
    await db.query(`INSERT INTO uploads(centre_id,kind,file_key,text,uploaded_by) VALUES ($1,'photo',$2,$3,$4)`, [req.user.centre_id, key, 'photo queued', req.user.id]);
  });
  // Reading takes a few seconds per photo and photos are read one at a time, so the app gets a job
  // number at once and asks for the result (no request waits long enough for CloudFront to give up).
  const pool = await studentsOfCls(req.user.centre_id, b.cls);
  const job = photoQueue.add(req.user.id, async () => reviewFromRows(await readSheet(f.buffer), pool, b.id));
  res.status(202).json(photoQueue.status(job, req.user.id));
});
r.get('/ocr/:job', requireAuth, (req, res) => {
  const st = photoQueue.status(req.params.job, req.user.id); if (!st) throw notFound();
  if (st.status === 'error') throw new HttpError(502, 'Could not read the photo. Try again with a clearer photo, or type the marks.');
  res.json(st);
});

/* Confirm reviewed marks and/or attendance. This is the only place marks are written. */
r.post('/marks/commit', ...W, async (req, res) => {
  const b = parse(z.object({
    batch_id: z.string().uuid(), name: z.string().trim().max(60).default('Class Test'), max: z.number().positive().max(1000).nullable().optional(),
    rows: z.array(z.object({ kind: z.enum(['mark', 'absent']), sid: z.string(), score: z.number().nullable().optional() })).max(600),
    hasAbsent: z.boolean().default(false), source: z.enum(['voice', 'ocr', 'tap', 'typed']).default('tap'), raw: z.string().max(3000).default(''),
  }), req.body);
  const batch = (await allowedBatches(req.user)).find(x => x.id === b.batch_id); if (!batch) throw forbidden('That is not one of your batches');
  const pool = await studentsOfCls(req.user.centre_id, batch.cls); const ids = new Set(pool.map(s => s.id));
  const marks = b.rows.filter(x => x.kind === 'mark'); const abs = b.rows.filter(x => x.kind === 'absent');
  const errs = [];
  if (b.rows.some(x => !ids.has(x.sid))) errs.push('Pick a student for every row (or remove it).');
  if (new Set(marks.map(x => x.sid)).size !== marks.length) errs.push('Same student appears twice in marks.');
  if (marks.length && !(b.max > 0)) errs.push('Enter "out of" marks.');
  if (marks.some(x => !(x.score >= 0) || x.score > b.max)) errs.push(`Scores must be between 0 and ${b.max}.`);
  if (!marks.length && !b.hasAbsent) errs.push('Nothing to save.');
  if (errs.length) throw bad(errs.join(' '));
  const T = todayISO(); const cid = req.user.centre_id; const label = `${batch.cls} · ${batch.subject}`;
  const out = await tx(async db => {
    let examId = null, avg = null;
    if (marks.length) {
      let e = (await db.query(`SELECT e.* FROM exams e WHERE e.batch_id=$1 AND lower(e.name)=lower($2) AND NOT EXISTS (SELECT 1 FROM marks m WHERE m.exam_id=e.id) ORDER BY e.date LIMIT 1`, [batch.id, b.name || 'Class Test'])).rows[0];
      if (e) await db.query('UPDATE exams SET date=$2, max_marks=$3 WHERE id=$1', [e.id, T, b.max]);
      else e = (await db.query('INSERT INTO exams(centre_id,batch_id,name,subject,max_marks,date) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [cid, batch.id, b.name || 'Class Test', batch.subject, b.max, T])).rows[0];
      for (const m of marks) await db.query(`INSERT INTO marks(centre_id,exam_id,student_id,score,source,confirmed_by) VALUES ($1,$2,$3,$4,$5,$6)
        ON CONFLICT (exam_id,student_id) DO UPDATE SET score=EXCLUDED.score, source=EXCLUDED.source, confirmed_by=EXCLUDED.confirmed_by, confirmed_at=now()`, [cid, e.id, m.sid, m.score, b.source, req.user.id]);
      avg = Math.round(100 * marks.reduce((a, m) => a + m.score, 0) / marks.length / b.max);
      examId = e.id;
      await audit(db, cid, req.user.id, `marks.confirmed — ${label} ${e.name}: ${marks.length} students via ${b.source}, avg ${avg}%`, 'marks');
    }
    if (b.hasAbsent) {
      const A = new Set(abs.map(x => x.sid));
      await db.query('DELETE FROM attendance WHERE batch_id=$1 AND date=$2', [batch.id, T]);
      for (const s of pool) await db.query('INSERT INTO attendance(centre_id,student_id,batch_id,date,status,source,marked_by) VALUES ($1,$2,$3,$4,$5,$6,$7)', [cid, s.id, batch.id, T, A.has(s.id) ? 'A' : 'P', b.source, req.user.id]);
      const names = pool.filter(s => A.has(s.id)).map(s => s.name.split(' ')[0]);
      await audit(db, cid, req.user.id, `attendance — ${label}: ${pool.length - A.size} present, ${A.size} absent (${names.join(', ') || 'none'}) via ${b.source}`, 'attendance');
    }
    if (b.source === 'voice' || b.source === 'typed') await db.query(`INSERT INTO uploads(centre_id,kind,text,uploaded_by) VALUES ($1,'voice',$2,$3)`, [cid, b.raw, req.user.id]);
    return { examId, avg, examName: b.name || 'Class Test' };
  });
  // WhatsApp alerts to parents: who was absent, and the new marks (each can be turned off in Settings).
  const c = req.centre; const first = n => n.split(' ')[0];
  const byId = new Map(pool.map(s => [s.id, s]));
  const items = { absent: [], marks: [] };
  const absIds = c.alert_absent !== false && b.hasAbsent ? abs.map(x => x.sid) : [];
  const markIds = c.alert_marks !== false ? marks.map(x => x.sid) : [];
  const ps = await consentingParents(cid, [...new Set([...absIds, ...markIds])]);
  for (const p of ps) {
    const s = byId.get(p.student_id);
    if (absIds.includes(p.student_id)) items.absent.push({ ...p, params: [c.name, first(s.name), label, fd(T)] });
    const m = markIds.includes(p.student_id) && marks.find(x => x.sid === p.student_id);
    if (m) items.marks.push({ ...p, params: [c.name, first(s.name), `${m.score} / ${b.max}`, `${out.examName} (${batch.subject})`] });
  }
  // Absence goes now; marks go in the parent's single 7 pm update (unless the owner switched that off).
  const sent = { absent: await sendAlerts(c, 'absent', items.absent), marks: await sendAlerts(c, 'marks', items.marks, { at: c.marks_daily !== false ? eveningSlot() : undefined }) };
  const tot = Object.fromEntries(['sent', 'later', 'queued', 'notConnected', 'overLimit', 'failed'].map(k => [k, sent.absent[k] + sent.marks[k]])); tot.reason = sent.absent.reason || sent.marks.reason;
  res.json({ ok: true, ...out, alerts: tot, alertText: alertSummary(tot) });
});

/* Owner AI: questions on the centre's own data. */
r.post('/ai/owner', requireOwner, needFeature('owner_ai', 'Owner AI'), async (req, res) => {
  const { q: question } = parse(z.object({ q: z.string().trim().min(1).max(500) }), req.body);
  const used = await usageCount(req.user.centre_id, 'owner_ai');
  if (used >= req.sub.limits.ownerAi) throw new HttpError(402, `You have used this month's ${req.sub.limits.ownerAi} Owner AI questions.`);
  const { brain } = await brainFor(req.centre, question);
  const out = brain.askOwner(question);
  await tx(db => bumpUsage(db, req.user.centre_id, 'owner_ai'));
  res.json(out);
});

/* Owner tries the parent WhatsApp experience in the app (same engine as real WhatsApp; nothing is sent). */
r.post('/ai/parent-sim', requireOwner, requireWritable, async (req, res) => {
  const b = parse(z.object({ parent_id: z.string(), q: z.string().trim().min(1).max(1000), phone: z.string().optional() }), req.body);
  let phone;
  if (b.parent_id === 'new') { phone = normPhone(b.phone || '9900012345'); if (!phone) throw bad('Enter a valid 10-digit number'); }
  else if (b.parent_id.startsWith('lead:')) { const l = await one('SELECT whatsapp_no FROM leads WHERE id=$1 AND centre_id=$2', [b.parent_id.slice(5), req.user.centre_id]); if (!l || !l.whatsapp_no) throw notFound(); phone = l.whatsapp_no; }
  else { const p = await one('SELECT whatsapp_no FROM parents WHERE id=$1 AND centre_id=$2', [b.parent_id, req.user.centre_id]); if (!p) throw notFound(); phone = p.whatsapp_no; }
  const out = await handleInbound(req.centre, phone, b.q, { simulated: true });
  res.json(out);
});

export default r;
