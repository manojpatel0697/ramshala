// Session auth: random token in an httpOnly cookie, only its SHA-256 is stored in the database.
import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { one, q } from './db.js';
import { sha256, randomToken } from './services/crypto.js';
import { subscription } from './services/plans.js';
import { HttpError, forbidden } from './http.js';

export const COOKIE = 'rs_sid';

export const hashPassword = pw => bcrypt.hash(pw, 11);
export const checkPassword = (pw, hash) => bcrypt.compare(pw, hash);

export async function createSession(res, userId, userAgent = '') {
  const token = randomToken();
  const expires = new Date(Date.now() + config.sessionDays * 864e5);
  await q('INSERT INTO sessions(token_hash,user_id,expires_at,user_agent) VALUES ($1,$2,$3,$4)', [sha256(token), userId, expires, String(userAgent).slice(0, 200)]);
  await q('UPDATE users SET last_login_at=now() WHERE id=$1', [userId]);
  res.cookie(COOKIE, token, { httpOnly: true, secure: config.cookieSecure, sameSite: 'lax', path: '/', expires });
}

export async function destroySession(req, res) {
  const t = req.cookies?.[COOKIE];
  if (t) await q('DELETE FROM sessions WHERE token_hash=$1', [sha256(t)]);
  res.clearCookie(COOKIE, { path: '/' });
}

/** Attaches req.user, req.centre and req.sub when a valid session cookie is present. */
export async function loadSession(req, _res, next) {
  const t = req.cookies?.[COOKIE];
  if (t) {
    const row = await one(
      `SELECT u.id, u.centre_id, u.name, u.phone, u.role, u.must_change_password, row_to_json(c.*) AS centre
         FROM sessions s JOIN users u ON u.id=s.user_id JOIN centres c ON c.id=u.centre_id
        WHERE s.token_hash=$1 AND s.expires_at>now() AND u.active`, [sha256(t)]);
    if (row) {
      req.centre = row.centre; delete row.centre;
      req.user = row;
      req.sub = subscription(req.centre);
    }
  }
  next();
}

export function requireAuth(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Please log in', 'auth'));
  next();
}
export function requireOwner(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Please log in', 'auth'));
  if (req.user.role !== 'owner') return next(forbidden('Only the centre owner can do this'));
  next();
}
/** Blocks changes once the trial/subscription has ended (data stays readable and exportable). */
export function requireWritable(req, _res, next) {
  if (req.sub?.status === 'paused') return next(new HttpError(402, 'Your centre is on a break (paused plan). Your data is safe. Message Theramify on WhatsApp (+91 80736 69684) to switch back on.', 'subscription'));
  if (req.sub?.readOnly) return next(new HttpError(402, 'Your Ramshala trial or plan has ended. Your data is safe and can be exported — message Theramify on WhatsApp (+91 80736 69684) to continue.', 'subscription'));
  next();
}
