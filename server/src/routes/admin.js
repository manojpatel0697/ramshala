// Theramify platform admin: list centres and switch subscriptions on/off.
// Call with header  Authorization: Bearer <ADMIN_TOKEN>.  Disabled when ADMIN_TOKEN is empty.
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { many, one, q } from '../db.js';
import { audit, HttpError, notFound, parse } from '../http.js';
import { safeEqual } from '../services/crypto.js';
import { subscription } from '../services/plans.js';

const r = Router();
r.use((req, _res, next) => {
  const t = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!config.adminToken || !t || !safeEqual(t, config.adminToken)) return next(new HttpError(401, 'Admin token required'));
  next();
});

r.get('/centres', async (_req, res) => {
  const rows = await many(`SELECT c.*, (SELECT count(*)::int FROM students s WHERE s.centre_id=c.id AND s.status='active') AS students,
      (SELECT count(*)::int FROM users u WHERE u.centre_id=c.id AND u.role='teacher' AND u.active) AS teachers,
      (SELECT phone FROM users u WHERE u.centre_id=c.id AND u.role='owner' AND u.active LIMIT 1) AS owner_phone
    FROM centres c ORDER BY c.created_at DESC`);
  res.json(rows.map(c => ({ id: c.id, name: c.name, city: c.city, owner_phone: c.owner_phone, students: c.students, teachers: c.teachers, whatsapp: !!c.wa_phone_number_id, created_at: c.created_at, ...subscription(c) })));
});

r.patch('/centres/:id', async (req, res) => {
  const b = parse(z.object({ plan: z.enum(['starter', 'plus', 'growth', 'pro']).optional(), sub_status: z.enum(['trial', 'active', 'expired', 'cancelled', 'paused']).optional(), wa_daily_limit: z.number().int().min(250).max(1000000).optional(), paid_until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(), trial_started_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), addons: z.object({ students: z.number().int().min(0).max(5000), parent_ai: z.number().int().min(0).max(100000), alerts: z.number().int().min(0).max(100000), branches: z.number().int().min(0).max(20) }).partial().optional() }), req.body);
  const c = await one('SELECT * FROM centres WHERE id=$1', [req.params.id]); if (!c) throw notFound();
  await q(`UPDATE centres SET plan=COALESCE($2,plan), sub_status=COALESCE($3,sub_status), paid_until=CASE WHEN $5 THEN $4::date ELSE paid_until END, trial_started_at=COALESCE($6::date,trial_started_at), addons=COALESCE($7::jsonb,addons), wa_daily_limit=COALESCE($8,wa_daily_limit) WHERE id=$1`,
    [c.id, b.plan || null, b.sub_status || null, b.paid_until ?? null, 'paid_until' in b, b.trial_started_at || null, b.addons ? JSON.stringify(b.addons) : null, b.wa_daily_limit ?? null]);
  await audit({ query: q }, c.id, null, `Subscription updated by Theramify: ${JSON.stringify(b)}`, 'centre', 'theramify');
  res.json(subscription(await one('SELECT * FROM centres WHERE id=$1', [c.id])));
});

export default r;
