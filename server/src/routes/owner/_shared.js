// Helpers shared by the owner route modules.
import { z } from 'zod';
import { one } from '../../db.js';
import { requireOwner, requireWritable } from '../../auth.js';
import { audit, bad, notFound, HttpError } from '../../http.js';
import { hasFeature, planWith } from '../../services/plans.js';

/** Owner-only, and blocked once the trial/plan has ended. */
export const W = [requireOwner, requireWritable];
/** Block a request unless the centre's plan includes the feature (402 → the app shows an upgrade message). */
export const needFeature = (f, label) => (req, _res, next) => (hasFeature(req.sub, f) ? next() : next(new HttpError(402, `${label} is on the ${planWith(f)} plan and above. Message Theramify on WhatsApp to move up a plan.`, 'plan')));
export const uuid = z.string().uuid();
export const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'use YYYY-MM-DD');
export const inr = n => '₹' + Number(n).toLocaleString('en-IN');
export const log = (db, req, text, entity) => audit(db, req.user.centre_id, req.user.id, text, entity);

const OWNED_TABLES = new Set(['students', 'parents', 'batches', 'exams', 'leads', 'notices', 'knowledge_docs', 'messages', 'classes']);
/** Load a row that belongs to this centre, or 404 (never reveals other centres' data). */
export async function own(table, id, cid) {
  if (!OWNED_TABLES.has(table)) throw new Error(`own(): table ${table} not allowed`);
  const row = await one(`SELECT * FROM ${table} WHERE id=$1 AND centre_id=$2`, [id, cid]);
  if (!row) throw notFound();
  return row;
}

export const labelOf = (name, section) => [name.trim(), section.trim()].filter(Boolean).join(' ');
/** The class/course label must be one the owner created. */
export async function needClass(cid, label) {
  if (!(await one('SELECT 1 FROM classes WHERE centre_id=$1 AND label=$2', [cid, label]))) throw bad(`"${label}" is not one of your classes. Add it in Teachers & Timetable → Classes & sections.`);
}
