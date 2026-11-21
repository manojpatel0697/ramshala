// Subscription plans and limits. Mirrors the pricing shown on the landing page (src/js/10-landing.js).
// Monthly counters (parent_ai, owner_ai, ocr, alerts, menu) reset on the 1st of each month.
import { todayISO, addDaysISO } from './dates.js';

export const TRIAL_DAYS = 2;

// What each feature unlocks:
//   alerts     WhatsApp alerts to parents: notices, absence, new marks, fee reminders
//   voice      speaking marks with the microphone (typing works on every plan)
//   parent_ai  parents can ask anything on WhatsApp (otherwise a numbered menu), plus the Knowledge page
//   reports    report cards and monthly attendance registers (PDF)
//   enquiries  enquiries → admissions pipeline
//   ocr        photo of a marks sheet → marks
//   owner_ai   Owner AI questions
//   at_risk    at-risk student alerts on the dashboard
const STARTER_F = ['alerts'];
const PLUS_F = [...STARTER_F, 'voice', 'parent_ai', 'reports', 'enquiries'];
const GROWTH_F = [...PLUS_F, 'ocr', 'owner_ai', 'at_risk'];

export const PLANS = {
  starter: { name: 'Starter', students: 50, teachers: 2, branches: 1, features: STARTER_F, menu: 1000, parentAiChats: 0, ownerAi: 0, ocr: 0, alerts: 300, docs: 0, photoMonths: 0 },
  plus: { name: 'Plus', students: 100, teachers: 4, branches: 1, features: PLUS_F, menu: 1000, parentAiChats: 600, ownerAi: 0, ocr: 0, alerts: 800, docs: 20, photoMonths: 0 },
  growth: { name: 'Growth', students: 250, teachers: 10, branches: 1, features: GROWTH_F, menu: 2000, parentAiChats: 1000, ownerAi: 300, ocr: 300, alerts: 2000, docs: 50, photoMonths: 6 },
  pro: { name: 'Pro', students: 500, teachers: Infinity, branches: 2, features: GROWTH_F, menu: 5000, parentAiChats: 3000, ownerAi: 3000, ocr: 1000, alerts: 5000, docs: 200, photoMonths: 12 },
};

// A free trial gets every Growth feature, but anything that costs real money per use is capped
// so a trial can't run up AWS (photo reading) or Meta (alert template) bills.
export const TRIAL = { ...PLANS.growth, name: 'Free trial', parentAiChats: 200, ownerAi: 50, ocr: 30, alerts: 100, photoMonths: 1 };

// Extra headroom before hard blocks on students (pricing promises "nothing stops working").
export const STUDENT_GRACE = 1.2;

// Monthly counters shown to the owner in Settings, with the limit key in the plan.
export const METERS = [['alerts', 'alerts', 'WhatsApp alerts to parents'], ['menu', 'menu', 'Parent menu replies'], ['parent_ai', 'parentAiChats', 'Parent AI chats'], ['owner_ai', 'ownerAi', 'Owner AI questions'], ['ocr', 'ocr', 'Marks-sheet photos read']];

// Days a new centre gets to set up (classes, students, WhatsApp) before the trial clock starts anyway.
export const SETUP_DAYS = 14;
// Summer pause: data kept, app read-only, no alerts. Parents asking on WhatsApp are told the centre is on a break.
export const PAUSED = { ...PLANS.starter, name: 'Paused', features: [], alerts: 0, menu: 0 };

/**
 * Effective subscription for a centre row.
 * Trial: a setup window (until WhatsApp is connected, at most SETUP_DAYS), then TRIAL_DAYS with every Growth feature.
 */
export function subscription(c, today = todayISO()) {
  let status = c.sub_status;
  const setupEnds = addDaysISO(c.trial_started_at, SETUP_DAYS);
  const trialStart = c.wa_connected_on && c.wa_connected_on < setupEnds ? c.wa_connected_on : setupEnds;
  const trialEnds = addDaysISO(trialStart, TRIAL_DAYS);
  const setup = status === 'trial' && today < trialStart;
  if (status === 'trial' && today >= trialEnds) status = 'expired';
  if (status === 'active' && c.paid_until && today > c.paid_until) status = 'expired';
  const planId = status === 'trial' ? 'growth' : c.plan;
  const base = status === 'trial' ? TRIAL : status === 'paused' ? PAUSED : PLANS[planId] || PLANS.starter;
  // Paid add-ons (set by Theramify in the admin panel) raise the plan's limits.
  const a = (status === 'active' && c.addons) || {};
  const plan = { ...base, students: base.students + (a.students || 0), parentAiChats: base.parentAiChats + (a.parent_ai || 0), alerts: base.alerts + (a.alerts || 0), branches: base.branches + (a.branches || 0) };
  const days = d => Math.max(0, Math.round((new Date(d) - new Date(today)) / 864e5));
  const daysLeft = status !== 'trial' ? null : setup ? days(trialStart) + TRIAL_DAYS : days(trialEnds);
  return { plan: c.plan, effectivePlan: planId, status, setup, setupEnds: setup ? trialStart : null, started: c.trial_started_at, trialEnds, daysLeft, paidUntil: c.paid_until, limits: plan, readOnly: ['expired', 'cancelled', 'paused'].includes(status) };
}
export const hasFeature = (sub, f) => sub.limits.features.includes(f);

/** Which plan first includes a feature — used in "upgrade to …" messages. */
export const planWith = f => Object.values(PLANS).find(p => p.features.includes(f))?.name || 'Pro';
