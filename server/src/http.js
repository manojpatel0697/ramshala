// Small HTTP helpers shared by routes.
export class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
export const bad = (msg, code) => new HttpError(400, msg, code);
export const forbidden = (msg = 'Not allowed', code) => new HttpError(403, msg, code);
export const notFound = (msg = 'Not found') => new HttpError(404, msg);

/** Validate req.body with a zod schema; throw a friendly 400. */
export function parse(schema, data) {
  const r = schema.safeParse(data ?? {});
  if (!r.success) {
    const i = r.error.issues[0];
    throw bad(`${i.path.join('.') || 'input'}: ${i.message}`);
  }
  return r.data;
}

/** '+91 98765-43210' → '9876543210' (10 digits) or null. */
export function normPhone(p) {
  let d = String(p || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}
export const fmtPhone = d => (d && d.length === 10 ? `${d.slice(0, 5)} ${d.slice(5)}` : d || '');

export async function audit(db, centreId, userId, text, entity = '', actor = '') {
  await db.query('INSERT INTO audit_log(centre_id,user_id,actor,entity,text) VALUES ($1,$2,$3,$4,$5)', [centreId, userId || null, actor || (userId ? '' : 'system'), entity, text]);
}

/** Escape text for HTML. */
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
