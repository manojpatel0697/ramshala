import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { sha256 } from '../services/crypto.js';
import { one, q, tx } from '../db.js';
import { createSession, destroySession, hashPassword, checkPassword, requireAuth } from '../auth.js';
import { audit, bad, HttpError, normPhone, parse } from '../http.js';
import { syncAutoDocs } from '../services/knowledge.js';
import { loadState } from '../services/state.js';

const r = Router();
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Please wait 15 minutes and try again.' } });
const password = z.string().min(8, 'must be at least 8 characters').max(100);

r.post('/auth/signup', limiter, async (req, res) => {
  if (!config.allowSignup) throw new HttpError(403, 'New sign-ups are closed. Message Theramify on WhatsApp to get started.');
  const b = parse(z.object({
    centreName: z.string().trim().min(2).max(80), city: z.string().trim().max(60).default(''),
    ownerName: z.string().trim().min(2).max(60), phone: z.string(), password,
    kind: z.enum(['tuition', 'coaching', 'computer', 'language', 'arts', 'other']).default('tuition'),
    agree: z.literal(true, { message: 'Please accept the Terms and Privacy Policy' }),
    website: z.string().max(200).optional(),          // honeypot: hidden field, people leave it empty
    elapsedMs: z.number().optional(),                  // time spent on the form
  }), req.body);
  if (b.website || (b.elapsedMs != null && b.elapsedMs < 2500)) throw bad('Sign-up could not be completed. Please try again.', 'spam');
  const phone = normPhone(b.phone); if (!phone) throw bad('Enter a valid 10-digit mobile number');
  if (await one('SELECT 1 FROM users WHERE phone=$1 AND active', [phone])) throw bad('This mobile number already has a Ramshala login. Log in instead.');
  const hash = await hashPassword(b.password);
  const user = await tx(async db => {
    const c = (await db.query(`INSERT INTO centres(name,city,phone,receipt_prefix,kind) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [b.centreName, b.city, phone.slice(0, 5) + ' ' + phone.slice(5), b.centreName.replace(/[^A-Za-z ]/g, '').split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 3).toUpperCase() || 'RS', b.kind])).rows[0];
    const u = (await db.query(`INSERT INTO users(centre_id,name,phone,role,password_hash,terms_accepted_at) VALUES ($1,$2,$3,'owner',$4,now()) RETURNING id`, [c.id, b.ownerName, phone, hash])).rows[0];
    await syncAutoDocs(db, c.id);
    await audit(db, c.id, u.id, `Centre created — 7-day free trial started`, 'centre');
    return u;
  });
  await createSession(res, user.id, req.get('user-agent'));
  res.status(201).json({ ok: true });
});

r.post('/auth/login', limiter, async (req, res) => {
  const b = parse(z.object({ phone: z.string(), password: z.string().min(1).max(100) }), req.body);
  const phone = normPhone(b.phone);
  const u = phone && await one('SELECT id, password_hash FROM users WHERE phone=$1 AND active', [phone]);
  if (!u || !(await checkPassword(b.password, u.password_hash))) throw new HttpError(401, 'Wrong mobile number or password');
  await createSession(res, u.id, req.get('user-agent'));
  res.json({ ok: true });
});

r.post('/auth/logout', async (req, res) => { await destroySession(req, res); res.json({ ok: true }); });

r.post('/auth/password', requireAuth, async (req, res) => {
  const b = parse(z.object({ current: z.string(), next: password }), req.body);
  const u = await one('SELECT password_hash FROM users WHERE id=$1', [req.user.id]);
  if (!(await checkPassword(b.current, u.password_hash))) throw bad('Current password is wrong');
  await q('UPDATE users SET password_hash=$2, must_change_password=false WHERE id=$1', [req.user.id, await hashPassword(b.next)]);
  // Log out other devices.
  await q('DELETE FROM sessions WHERE user_id=$1 AND token_hash <> $2', [req.user.id, sha256(req.cookies.rs_sid || '')]);
  await audit({ query: q }, req.user.centre_id, req.user.id, 'Changed password', 'users');
  res.json({ ok: true });
});

r.get('/me', async (req, res) => {
  if (!req.user) return res.json({ user: null });
  res.json({ user: req.user, centre: { id: req.centre.id, name: req.centre.name }, sub: req.sub });
});

r.get('/state', requireAuth, async (req, res) => {
  const S = await loadState(req.centre, req.user);
  S.me = { id: req.user.id, name: req.user.name, role: req.user.role, must_change_password: req.user.must_change_password };
  res.json(S);
});

export default r;
