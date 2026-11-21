// Pure service modules: fees, dates, plans, embeddings, crypto, phone numbers, config, WhatsApp parsing.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { joiningDues, feeSentence } from '../../src/services/fees.js';
import { addDaysISO, fyLabel, periodOf, fd, chatTime, todayISO } from '../../src/services/dates.js';
import { subscription, hasFeature } from '../../src/services/plans.js';
import { embed, DIM, toPgVector } from '../../src/services/embed.js';
import { encrypt, decrypt, sha256, safeEqual, tempPassword } from '../../src/services/crypto.js';
import { normPhone, fmtPhone, parse } from '../../src/http.js';
import { validateConfig, config } from '../../src/config.js';
import { inboundMessages, verifySignature } from '../../src/services/whatsapp.js';
import { z } from 'zod';

describe('fees', () => {
  test('monthly → one due this month', () => assert.deepEqual(joiningDues({ cycle: 'monthly', amount: 2500 }, '2026-11-05'), [{ period: 'Nov 2026', due_date: '2026-11-10', amount: 2500, note: '' }]));
  test('due date never in the past', () => assert.equal(joiningDues({ cycle: 'monthly', amount: 1 }, '2026-11-21')[0].due_date, '2026-11-21'));
  test('instalments add up to the course fee and run monthly across years', () => {
    const d = joiningDues({ cycle: 'installments', installments: 4, amount: 10001 }, '2026-11-21');
    assert.equal(d.reduce((a, x) => a + x.amount, 0), 10001);
    assert.deepEqual(d.map(x => x.period), ['Nov 2026', 'Dec 2026', 'Jan 2027', 'Feb 2027']);
  });
  test('one-time and quarterly notes', () => {
    assert.equal(joiningDues({ cycle: 'one_time', amount: 5000 })[0].note, 'Course fee');
    assert.equal(joiningDues({ cycle: 'quarterly', amount: 5000 })[0].note, 'Quarterly fee');
  });
  test('fee sentences for the AI', () => assert.match(feeSentence({ cls: 'Python', amount: 12000, cycle: 'installments', installments: 3 }), /12,000 rupees course fee, payable in 3 monthly instalments/));
});

describe('dates (Indian time)', () => {
  test('addDays across month end', () => assert.equal(addDaysISO('2026-01-30', 3), '2026-02-02'));
  test('financial year label', () => { assert.equal(fyLabel('2026-03-31'), '25-26'); assert.equal(fyLabel('2026-04-01'), '26-27'); });
  test('period and short date', () => { assert.equal(periodOf('2026-11-21'), 'Nov 2026'); assert.equal(fd('2026-11-01'), '1 Nov'); });
  test('chat time is IST', () => assert.equal(chatTime('2026-11-20T19:40:00Z'), '21 Nov, 01:10'));
  test('today in IST after UTC midnight shift', () => assert.equal(todayISO(new Date('2026-11-20T19:00:00Z')), '2026-11-21'));
});

describe('plans & subscription', () => {
  const c = (o) => ({ plan: 'starter', sub_status: 'trial', trial_started_at: '2026-11-15', paid_until: null, ...o });
  test('trial has Growth features', () => { const s = subscription(c({ wa_connected_on: '2026-11-15' }), '2026-11-16'); assert.equal(s.status, 'trial'); assert.equal(s.setup, false); assert.ok(hasFeature(s, 'owner_ai')); assert.equal(s.daysLeft, 1); });
  test('setup window: the trial clock waits until WhatsApp is connected', () => {
    const s = subscription(c(), '2026-11-20'); assert.equal(s.status, 'trial'); assert.equal(s.setup, true); assert.equal(s.setupEnds, '2026-11-29'); assert.equal(s.readOnly, false);
    const t = subscription(c({ wa_connected_on: '2026-11-20' }), '2026-11-21'); assert.equal(t.setup, false); assert.equal(t.trialEnds, '2026-11-22');
    assert.equal(subscription(c({ wa_connected_on: '2026-11-20' }), '2026-11-22').status, 'expired');
    assert.equal(subscription(c(), '2026-12-01').status, 'expired', 'never connected: trial runs after the 14-day setup window anyway');
  });
  test('summer pause: read-only, no alerts', () => { const s = subscription(c({ sub_status: 'paused', plan: 'growth' }), '2026-11-16'); assert.equal(s.readOnly, true); assert.deepEqual(s.limits.features, []); });
  test('add-ons raise limits on paid plans', () => { const s = subscription(c({ sub_status: 'active', plan: 'starter', addons: { students: 50, alerts: 1000 } }), '2026-11-16'); assert.equal(s.limits.students, 100); assert.equal(s.limits.alerts, 1300); assert.equal(s.limits.parentAiChats, 0); });
  test('every plan includes alerts; features grow with the plan', () => { const f = p => subscription(c({ sub_status: 'active', plan: p }), '2026-11-16').limits.features; assert.deepEqual(f('starter'), ['alerts']); assert.ok(f('plus').includes('reports') && !f('plus').includes('ocr')); assert.ok(f('growth').includes('at_risk')); });
  test('trial caps paid photo reading', () => assert.equal(subscription(c(), '2026-11-16').limits.ocr, 30));
  test('trial expires after 2 days → read-only', () => { const s = subscription(c({ wa_connected_on: '2026-11-15' }), '2026-11-17'); assert.equal(s.status, 'expired'); assert.equal(s.readOnly, true); });
  test('starter has no AI', () => assert.equal(hasFeature(subscription(c({ sub_status: 'active' }), '2026-12-01'), 'parent_ai'), false));
  test('paid plan ends after paid_until', () => assert.equal(subscription(c({ plan: 'pro', sub_status: 'active', paid_until: '2026-12-31' }), '2027-01-01').status, 'expired'));
});

describe('embeddings', () => {
  const cos = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
  test('fixed size, unit length', () => { const v = embed('fees are due by the 10th'); assert.equal(v.length, DIM); assert.ok(Math.abs(cos(v, v) - 1) < 1e-3); });
  test('similar text is closer than unrelated text', () => {
    const q = embed('when is the fee due'); assert.ok(cos(q, embed('Fees are due by the 10th of every month')) > cos(q, embed('Sunday is a holiday for everyone')));
  });
  test('pgvector literal', () => assert.equal(toPgVector([0.1, -0.2]), '[0.1,-0.2]'));
});

describe('crypto', () => {
  test('encrypt/decrypt round trip, ciphertext differs each time', () => { const a = encrypt('token-123'); assert.notEqual(a, encrypt('token-123')); assert.equal(decrypt(a), 'token-123'); });
  test('tampering is detected', () => { const [iv, tag, enc] = encrypt('secret').split('.'); assert.throws(() => decrypt([iv, tag, Buffer.from('x' + enc).toString('base64')].join('.'))); });
  test('helpers', () => { assert.equal(sha256('a').length, 64); assert.ok(safeEqual('x', 'x')); assert.ok(!safeEqual('x', 'xy')); assert.match(tempPassword(), /^[a-z]+-\d{4}$/); });
});

describe('phone numbers & validation', () => {
  test('normalises Indian mobiles', () => { for (const p of ['98765 43210', '+91 98765-43210', '09876543210', '919876543210']) assert.equal(normPhone(p), '9876543210'); });
  test('rejects invalid numbers', () => { for (const p of ['12345', '5876543210', '', null]) assert.equal(normPhone(p), null); });
  test('formats', () => assert.equal(fmtPhone('9876543210'), '98765 43210'));
  test('parse() gives a friendly 400', () => assert.throws(() => parse(z.object({ a: z.number() }), { a: 'x' }), e => e.status === 400 && /a:/.test(e.message)));
});

describe('production config checks', () => {
  test('dev passes, unsafe prod config is refused', () => {
    assert.deepEqual(validateConfig({ ...config, isProd: false }), []);
    const p = validateConfig({ ...config, isProd: true, appSecret: 'short', originVerify: '', storage: 's3', s3Bucket: '', cookieSecure: false, databaseUrl: '' });
    assert.ok(p.length >= 4);
  });
});

describe('WhatsApp webhook parsing', () => {
  test('extracts text, button and list replies', () => {
    const body = { entry: [{ changes: [{ value: { metadata: { phone_number_id: '1' }, contacts: [{ profile: { name: 'A' } }], messages: [
      { from: '919800000000', id: 'm1', type: 'text', text: { body: 'hi' } },
      { from: '919800000000', id: 'm2', type: 'interactive', interactive: { button_reply: { title: 'Fees' } } },
      { from: '919800000000', id: 'm3', type: 'image' }] } }] }] };
    assert.deepEqual(inboundMessages(body).map(m => m.text), ['hi', 'Fees', '']);
  });
  test('signature check', () => {
    config.waAppSecret = 'abc'; const raw = Buffer.from('{"x":1}');
    assert.ok(verifySignature(raw, 'sha256=' + createHmac('sha256', 'abc').update(raw).digest('hex')));
    assert.ok(!verifySignature(raw, 'sha256=00')); config.waAppSecret = '';
    assert.ok(!verifySignature(raw, 'anything'), 'refuses when no secret configured');
  });
});
