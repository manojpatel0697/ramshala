// Centre details, logo, WhatsApp connection and full data export.
import { Router } from 'express';
import { sniffImage } from '../../services/filetype.js';
import multer from 'multer';
import { z } from 'zod';
import { one, many, q, tx } from '../../db.js';
import { requireOwner } from '../../auth.js';
import { bad, notFound, parse } from '../../http.js';
import { encrypt } from '../../services/crypto.js';
import { TEMPLATES } from '../../services/notify.js';
import { VPA } from '../../services/payments.js';
import { createTemplates } from '../../services/whatsapp.js';
import { todayISO } from '../../services/dates.js';
import { syncAutoDocs } from '../../services/knowledge.js';
import { deleteFile, getFile, putFile } from '../../services/storage.js';
import { loadState } from '../../services/state.js';
import { W, log } from './_shared.js';

const r = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });

/* ---------- centre settings ---------- */
r.patch('/centre', ...W, async (req, res) => {
  const b = parse(z.object({ name: z.string().trim().min(2).max(80).optional(), city: z.string().trim().max(60).optional(), address: z.string().trim().max(200).optional(), phone: z.string().trim().max(20).optional(), receipt_prefix: z.string().trim().regex(/^[A-Z0-9]{1,6}$/, '1–6 capital letters or digits').optional(), kind: z.enum(['tuition', 'coaching', 'computer', 'language', 'arts', 'other']).optional(), alert_absent: z.boolean().optional(), alert_marks: z.boolean().optional(), marks_daily: z.boolean().optional(), upi_id: z.string().trim().regex(VPA, 'UPI ID looks like name@bank').or(z.literal('')).optional(), upi_name: z.string().trim().max(50).optional() }), req.body);
  await tx(async db => {
    await db.query('UPDATE centres SET name=COALESCE($2,name), city=COALESCE($3,city), address=COALESCE($4,address), phone=COALESCE($5,phone), receipt_prefix=COALESCE($6,receipt_prefix), kind=COALESCE($7,kind), alert_absent=COALESCE($8,alert_absent), alert_marks=COALESCE($9,alert_marks), upi_id=CASE WHEN $10::text IS NULL THEN upi_id ELSE NULLIF($10,\'\') END, upi_name=COALESCE($11,upi_name), marks_daily=COALESCE($12,marks_daily) WHERE id=$1', [req.user.centre_id, b.name, b.city, b.address, b.phone, b.receipt_prefix, b.kind, b.alert_absent ?? null, b.alert_marks ?? null, b.upi_id ?? null, b.upi_name ?? null, b.marks_daily ?? null]);
    await log(db, req, 'Updated centre details', 'centre'); await syncAutoDocs(db, req.user.centre_id);
  });
  res.json({ ok: true });
});
r.post('/centre/logo', ...W, upload.single('logo'), async (req, res) => {
  const f = req.file; const type = f && sniffImage(f.buffer); if (!type) throw bad('Upload a PNG, JPG or WebP image');
  f.mimetype = type;
  if (f.size > 1024 * 1024) throw bad('Logo must be under 1 MB');
  const key = `centres/${req.user.centre_id}/logo-${Date.now()}.${f.mimetype.split('/')[1]}`;
  await putFile(key, f.buffer, f.mimetype);
  const old = req.centre.logo_key;
  await q('UPDATE centres SET logo_key=$2 WHERE id=$1', [req.user.centre_id, key]);
  if (old) await deleteFile(old).catch(() => {});
  res.json({ ok: true });
});
r.get('/centre/logo', async (req, res) => {
  if (!req.user || !req.centre.logo_key) throw notFound();
  const f = await getFile(req.centre.logo_key);
  const ext = req.centre.logo_key.split('.').pop();
  res.set('Content-Type', f.contentType && f.contentType !== 'application/octet-stream' ? f.contentType : `image/${ext}`).set('Cache-Control', 'private, max-age=300').send(f.body);
});
r.put('/centre/whatsapp', ...W, async (req, res) => {
  const b = parse(z.object({ phone_number_id: z.string().regex(/^\d{6,20}$/).or(z.literal('')), token: z.string().max(1000).default(''), waba_id: z.string().regex(/^\d{6,20}$/).or(z.literal('')).optional() }), req.body);
  if (b.phone_number_id) {
    const other = await one('SELECT 1 FROM centres WHERE wa_phone_number_id=$1 AND id<>$2', [b.phone_number_id, req.user.centre_id]);
    if (other) throw bad('That WhatsApp number is already connected to another centre');
  }
  await q('UPDATE centres SET wa_phone_number_id=$2, wa_token_enc=CASE WHEN $3=\'\' THEN wa_token_enc ELSE $3 END, wa_waba_id=CASE WHEN $4::text IS NULL THEN wa_waba_id ELSE NULLIF($4,\'\') END, wa_connected_on=CASE WHEN $2::text IS NOT NULL THEN COALESCE(wa_connected_on, CURRENT_DATE) ELSE wa_connected_on END WHERE id=$1', [req.user.centre_id, b.phone_number_id || null, b.token ? encrypt(b.token) : '', b.waba_id ?? null]);
  await log({ query: q }, req, b.phone_number_id ? 'Connected WhatsApp Business number' : 'Disconnected WhatsApp', 'centre');
  res.json({ ok: true });
});

/* Ask Meta to approve the 4 alert templates on the centre's WhatsApp account (approval usually takes minutes to a day). */
r.post('/centre/whatsapp/templates', ...W, async (req, res) => {
  const c = await one('SELECT * FROM centres WHERE id=$1', [req.user.centre_id]);
  if (!c.wa_waba_id) throw bad('Add your WhatsApp Business Account ID first (Meta → WhatsApp → API setup)');
  const out = await createTemplates(c, Object.values(TEMPLATES));
  await log({ query: q }, req, `Submitted WhatsApp alert templates: ${out.map(x => x.name + ' ' + x.status).join(', ')}`, 'centre');
  res.json({ templates: out });
});

/* ---------- export (DPDP: data is yours) ---------- */
r.get('/export', requireOwner, async (req, res) => {
  const S = await loadState(req.centre, req.user);
  const extra = {
    attendance_all: await many('SELECT student_id, batch_id, date, status, source FROM attendance WHERE centre_id=$1 ORDER BY date', [req.user.centre_id]),
    messages_all: await many('SELECT direction, phone, template, text, created_at FROM messages WHERE centre_id=$1 ORDER BY created_at', [req.user.centre_id]),
  };
  res.set('Content-Disposition', `attachment; filename="ramshala-export-${todayISO()}.json"`).json({ exported_at: new Date().toISOString(), ...S, ...extra });
});

export default r;
