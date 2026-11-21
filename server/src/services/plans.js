// Subscription plans and limits. Mirrors the pricing shown on the landing page.
import { todayISO, addDaysISO } from './dates.js';

export const TRIAL_DAYS = 7;
export const TRIAL_OCR = 30; // marks-sheet photos allowed during a free trial
export const PLANS = {
  starter: { name: 'Starter', students: 50, teachers: 2, features: [], parentAiChats: 0, ownerAi: 0, ocr: 0 },
  plus: { name: 'Plus', students: 100, teachers: 4, features: ['voice', 'parent_ai'], parentAiChats: 600, ownerAi: 0, ocr: 0 },
  growth: { name: 'Growth', students: 250, teachers: 10, features: ['voice', 'parent_ai', 'ocr', 'owner_ai'], parentAiChats: 1000, ownerAi: 300, ocr: 300 },
  pro: { name: 'Pro', students: 500, teachers: Infinity, features: ['voice', 'parent_ai', 'ocr', 'owner_ai'], parentAiChats: 3000, ownerAi: 3000, ocr: 1000 },
};
// Extra headroom before hard blocks on students (pricing promises "nothing stops working").
export const STUDENT_GRACE = 1.2;

/** Effective subscription for a centre row. */
export function subscription(c, today = todayISO()) {
  const trialEnds = addDaysISO(c.trial_started_at, TRIAL_DAYS);
  let status = c.sub_status;
  if (status === 'trial' && today >= trialEnds) status = 'expired';
  if (status === 'active' && c.paid_until && today > c.paid_until) status = 'expired';
  // During the trial every Growth feature is on, whatever plan was picked.
  const planId = status === 'trial' ? 'growth' : c.plan;
  // Trials get every Growth feature, but paid-per-use photo reading (Textract) is capped so free trials can't run up AWS bills.
  const plan = status === 'trial' ? { ...PLANS.growth, ocr: TRIAL_OCR } : PLANS[planId] || PLANS.starter;
  const daysLeft = status === 'trial' ? Math.max(0, Math.round((new Date(trialEnds) - new Date(today)) / 864e5)) : null;
  return { plan: c.plan, effectivePlan: planId, status, started: c.trial_started_at, trialEnds, daysLeft, paidUntil: c.paid_until, limits: plan, readOnly: status === 'expired' || status === 'cancelled' };
}
export const hasFeature = (sub, f) => sub.limits.features.includes(f);
