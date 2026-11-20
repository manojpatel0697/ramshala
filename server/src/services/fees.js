// Fee schedules for every kind of institute.
import { MON, pad, toDate, todayISO } from './dates.js';

export const CYCLES = ['monthly', 'quarterly', 'one_time', 'installments'];
export const CYCLE_LABEL = { monthly: 'per month', quarterly: 'every 3 months', one_time: 'one-time course fee', installments: 'course fee in instalments' };

const periodOfDate = d => `${MON[d.getMonth()]} ${d.getFullYear()}`;

/** Dues to create when a student joins a class/course with this fee plan. */
export function joiningDues(plan, today = todayISO()) {
  const t = toDate(today); const out = [];
  const dueIn = k => { const d = new Date(t.getFullYear(), t.getMonth() + k, 1); const iso = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-10`; return { period: periodOfDate(d), due_date: k === 0 && iso < today ? today : iso }; };
  if (plan.cycle === 'installments') {
    const n = Math.max(1, plan.installments || 1); const part = Math.floor(plan.amount / n);
    for (let i = 0; i < n; i++) out.push({ ...dueIn(i), amount: i === n - 1 ? plan.amount - part * (n - 1) : part, note: `Instalment ${i + 1} of ${n}` });
  } else {
    out.push({ ...dueIn(0), amount: plan.amount, note: plan.cycle === 'one_time' ? 'Course fee' : plan.cycle === 'quarterly' ? 'Quarterly fee' : '' });
  }
  return out;
}

/** Sentence for the AI's "Fee rules" knowledge. */
export function feeSentence(f) {
  const amt = `${Number(f.amount).toLocaleString('en-IN')} rupees`;
  if (f.cycle === 'one_time') return `${f.cls}: ${amt} one-time course fee`;
  if (f.cycle === 'installments') return `${f.cls}: ${amt} course fee, payable in ${f.installments} monthly instalments`;
  if (f.cycle === 'quarterly') return `${f.cls}: ${amt} every 3 months`;
  return `${f.cls}: ${amt} per month`;
}
