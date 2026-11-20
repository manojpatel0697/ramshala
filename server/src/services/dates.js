// Date helpers. Ramshala works in Indian time (Asia/Kolkata) regardless of the server's clock zone.
import { config } from '../config.js';

export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DAYN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const DAYFULL = DAYN.map(d => d.toLowerCase());
export const pad = n => String(n).padStart(2, '0');

const parts = (d, tz = config.timezone) => {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  const o = {}; for (const p of f.formatToParts(d)) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, hh: o.hour === '24' ? '00' : o.hour, mm: o.minute };
};

/** Today's date in India as 'YYYY-MM-DD'. */
export function todayISO(now = new Date()) { const p = parts(now); return `${p.y}-${pad(p.m)}-${pad(p.d)}`; }
/** 'YYYY-MM-DD' → Date at local midnight (used only for calendar arithmetic). */
export const toDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDaysISO = (iso, n) => { const d = toDate(iso); d.setDate(d.getDate() + n); return ymd(d); };
export const fd = s => { const d = toDate(s); return `${d.getDate()} ${MON[d.getMonth()]}`; };
/** Timestamp → '21 Nov, 09:10' in Indian time (the format the app shows for chat messages). */
export function chatTime(ts) { const p = parts(new Date(ts)); return `${p.d} ${MON[p.m - 1]}, ${p.hh}:${p.mm}`; }
export const monthKey = (iso = todayISO()) => iso.slice(0, 7);
/** Period label used for fee dues, e.g. 'Nov 2026'. */
export const periodOf = iso => { const d = toDate(iso); return `${MON[d.getMonth()]} ${d.getFullYear()}`; };
/** Indian financial year label for receipts: '26-27'. */
export function fyLabel(iso) { const d = toDate(iso); const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; return `${String(y).slice(2)}-${String(y + 1).slice(2)}`; }
