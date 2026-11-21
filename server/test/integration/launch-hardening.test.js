// Protections added before launch: setup window, Kannada/Hindi messages, Meta's daily cap queue,
// one 7 pm marks message per parent, summer pause and confirming UPI payments from a bank statement.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './_harness.js';

let app, o, tc, cid, S;
const state = async () => (S = (await o.get('/state')).body);
before(async () => {
  app = await startApp({ seed: false });
  o = app.client();
  await o.post('/auth/signup', { agree: true, centreName: 'Kaveri Tutorials', city: 'Mandya', ownerName: 'Shobha', phone: '9500000000', password: 'kaveri-pass-1' });
  await state(); cid = S.centres[0].id;
  await o.post('/classes', { name: '9th' });
  const t = (await o.post('/teachers', { name: 'Ravi', phone: '9500000009' })).body;
  const tid = (await o.get('/state')).body.users.find(u => u.role === 'teacher').id;
  await o.post('/batches', { cls: '9th', subject: 'Maths', teacher_id: tid, days: [1, 2, 3, 4, 5, 6], time: '5 – 6 PM' });
  await o.post('/batches', { cls: '9th', subject: 'Science', teacher_id: tid, days: [1, 2, 3, 4, 5, 6], time: '6 – 7 PM' });
  await o.put('/fee-plans', { cls: '9th', amount: 2000 });
  await o.post('/students', { name: 'Anu G', cls: '9th', parentName: 'Mrs G', whatsapp: '9500000001', consent: true, language: 'kn' });
  await o.post('/students', { name: 'Bharath H', cls: '9th', parentName: 'Mr H', whatsapp: '9500000002', consent: true, language: 'hi' });
  await o.post('/students', { name: 'Chandan K', cls: '9th', parentName: 'Mr K', whatsapp: '9500000003', consent: true });
  tc = app.client(); await tc.post('/auth/login', { phone: '9500000009', password: t.tempPassword }); await tc.post('/auth/password', { current: t.tempPassword, next: 'ravi-pass-11' });
});
after(() => app.stop());

test('setup window: no trial clock until WhatsApp is connected', async () => {
  assert.equal(S.sub.setup, true); assert.equal(S.sub.status, 'trial');
  await o.put('/centre/whatsapp', { phone_number_id: '50000001', token: 'test-token' });
  await state();
  assert.equal(S.sub.setup, false); assert.equal(S.sub.daysLeft, 2);
  await app.admin('/centres/' + cid, { method: 'PATCH', body: JSON.stringify({ plan: 'starter', sub_status: 'active' }) });
});

test('parents get alerts in their own language', async () => {
  await o.post('/notices', { title: 'Holiday', text: 'Closed on Monday', send: true });
  await state();
  const byParent = name => S.messages.find(m => m.template === 'alert_notice' && m.parent_id === S.parents.find(p => p.name === name).id).text;
  assert.match(byParent('Mrs G'), /^ಸೂಚನೆ: Kaveri Tutorials/);
  assert.match(byParent('Mr H'), /^सूचना: Kaveri Tutorials/);
  assert.match(byParent('Mr K'), /^Notice from Kaveri Tutorials/);
  // A parent writing in Kannada switches to Kannada.
  const k = S.parents.find(p => p.name === 'Mr K');
  await o.post('/ai/parent-sim', { parent_id: k.id, q: 'ಅಂಕಗಳು?' });
  assert.equal((await state()).parents.find(p => p.name === 'Mr K').language, 'kn');
  await o.patch('/parents/' + k.id, { language: 'en' });
});

test("marks wait for one 7 pm message per parent; absence goes straight away", async () => {
  const [maths, sci] = S.batches; const id = n => S.students.find(s => s.name.startsWith(n)).id;
  const m1 = (await tc.post('/marks/commit', { batch_id: maths.id, name: 'Weekly test', max: 20, source: 'typed', hasAbsent: true, rows: [{ kind: 'mark', sid: id('Anu'), score: 18 }, { kind: 'absent', sid: id('Chandan') }] })).body;
  assert.equal(m1.alerts.sent, 1, 'absence now'); assert.equal(m1.alerts.later, 1); assert.match(m1.alertText, /7 pm update/);
  await tc.post('/marks/commit', { batch_id: sci.id, name: 'Unit test', max: 25, source: 'typed', rows: [{ kind: 'mark', sid: id('Anu'), score: 21 }] });
  const { processQueue } = await import('../../src/services/notify.js');
  assert.equal(await processQueue(new Date()), 0, 'nothing due before 7 pm');
  assert.equal(await processQueue(new Date(Date.now() + 864e5)), 1, 'one merged message for Mrs G');
  await state();
  const daily = S.messages.find(m => m.template === 'alert_daily');
  assert.match(daily.text, /ಇಂದಿನ ಮಾಹಿತಿ \(Kaveri Tutorials\) - Anu: Weekly test \(Maths\) 18 \/ 20; Unit test \(Science\) 21 \/ 25/);
  assert.ok(!S.messages.some(m => m.status === 'queued'));
});

test("over Meta's daily cap: alerts wait in the queue and go out later", async () => {
  await app.q('UPDATE centres SET wa_daily_limit=1 WHERE id=$1', [cid]);
  await app.q(`UPDATE messages SET created_at = now() - interval '2 days' WHERE centre_id=$1`, [cid]); // forget today's chats
  const r = (await o.post('/notices', { title: 'PTM', text: 'Saturday 10 am', send: true })).body;
  assert.deepEqual([r.alerts.sent, r.alerts.queued], [1, 2]); assert.match(r.alertText, /waiting \(WhatsApp's daily limit\)/);
  await app.q('UPDATE centres SET wa_daily_limit=1000 WHERE id=$1', [cid]);
  const { processQueue } = await import('../../src/services/notify.js');
  assert.equal(await processQueue(new Date(Date.now() + 2 * 3600e3)), 2);
});

test('bank statement CSV confirms matching UPI payments automatically', async () => {
  await o.patch('/centre', { upi_id: 'kaveritutorials@okaxis' });
  await state();
  const pid = n => S.parents.find(p => p.name === n).id;
  await o.post('/ai/parent-sim', { parent_id: pid('Mr H'), q: 'Fee paid UTR 611122223333' });
  await o.post('/ai/parent-sim', { parent_id: pid('Mr K'), q: 'Paid. Ref 622233334444' });
  const csv = 'Date,Narration,Debit,Credit,Balance\n21/11/2026,UPI/611122223333/BHARATH FEE,,"2,000.00","52,000.00"\n21/11/2026,UPI/622233334444/MR K,,500.00,52500.00\n';
  const r = (await o.call('POST', '/payments/statement', { text: csv })).body;
  assert.equal(r.confirmed, 1); assert.equal(r.check.length, 1, 'amount differs → owner checks'); assert.match(r.check[0], /622233334444/);
  await state();
  assert.ok(S.payments.some(p => p.txn_ref === '611122223333'));
  assert.equal(S.pay_claims.length, 1);
});

test('summer pause: read-only for the owner, polite reply to parents, no alerts', async () => {
  await app.admin('/centres/' + cid, { method: 'PATCH', body: JSON.stringify({ sub_status: 'paused' }) });
  const r = await o.post('/notices', { title: 'x', text: 'y' });
  assert.equal(r.status, 402); assert.match(r.body.error, /on a break/);
  const k = S.parents.find(p => p.name === 'Mr K');
  const { handleInbound } = await import('../../src/services/conversation.js');
  const centre = (await app.q('SELECT * FROM centres WHERE id=$1', [cid])).rows[0];
  assert.match((await handleInbound(centre, k.whatsapp_no.replace(/\D/g, ''), 'fees?', { simulated: true })).text, /on a break/);
  assert.equal((await o.get('/export')).status, 200);
});
