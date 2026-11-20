import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';

const key = () => createHash('sha256').update('ramshala:' + config.appSecret).digest();

export function encrypt(plain) {
  if (!plain) return null;
  const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map(b => b.toString('base64')).join('.');
}
export function decrypt(blob) {
  if (!blob) return null;
  const [iv, tag, enc] = blob.split('.').map(s => Buffer.from(s, 'base64'));
  const d = createDecipheriv('aes-256-gcm', key(), iv); d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}
export const sha256 = s => createHash('sha256').update(s).digest('hex');
export const randomToken = (n = 32) => randomBytes(n).toString('base64url');
export function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}
/** Readable temporary password, e.g. 'tulsi-4821'. */
export function tempPassword() {
  const w = ['mango', 'tulsi', 'neem', 'lotus', 'kaveri', 'sitar', 'chalk', 'slate', 'diya', 'peacock', 'banyan', 'jasmine'];
  return `${w[randomBytes(1)[0] % w.length]}-${1000 + (randomBytes(2).readUInt16BE() % 9000)}`;
}
