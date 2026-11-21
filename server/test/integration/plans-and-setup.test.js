import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './_harness.js';

let app;
before(async () => { app = await startApp(); });
after(() => app.stop());

test('new centre setup: batch, teacher temp password, student, fee generation, plan limits', async () => {
  const o = app.client(); assert.equal((await o.post('/auth/signup', { agree: true, centreName: 'Bright Minds Academy', city: 'Mysuru', ownerName: 'Kavya', phone: '9000011111', password: 'brightminds1' })).status, 201);
  const t = (await o.post('/teachers', { name: 'Deepa', phone: '9000022222' })).body; assert.ok(t.tempPassword);
  const tid = (await o.get('/state')).body.users.find(u => u.role === 'teacher').id;
  assert.equal((await o.post('/batches', { cls: '10th A', subject: 'maths', teacher_id: tid, days: [1, 3, 5], time: '5:00 – 6:00 PM' })).status, 400, 'class must exist first');
  assert.deepEqual((await o.post('/classes', { name: '10th', sections: ['A', 'B'], board: 'CBSE' })).body.labels, ['10th A', '10th B']);
  assert.equal((await o.post('/classes', { name: 'NEET Crash Course' })).status, 201);
  assert.equal((await o.post('/classes', { name: '10th', sections: ['B'] })).status, 400, 'duplicate section');
  assert.equal((await o.post('/batches', { cls: '10th A', subject: 'maths', teacher_id: tid, days: [1, 3, 5], time: '5:00 – 6:00 PM' })).status, 201);
  assert.equal((await o.post('/students', { name: 'Ravi', cls: '9th', parentName: 'P', whatsapp: '9000033333' })).status, 400, 'unknown class');
  assert.equal((await o.post('/students', { name: 'Nisha', cls: 'NEET Crash Course', parentName: 'Mrs. N', whatsapp: '9000066666' })).status, 201, 'class without a batch is fine');
  const neet = (await o.get('/state')).body.classes.find(c => c.label === 'NEET Crash Course');
  assert.equal((await o.del('/classes/' + neet.id)).status, 400, 'class in use');
  assert.equal((await o.patch('/classes/' + neet.id, { name: 'NEET 2027' })).body.label, 'NEET 2027');
  assert.ok((await o.get('/state')).body.students.some(x => x.name === 'Nisha' && x.cls === 'NEET 2027'), 'rename follows students');
  assert.equal((await o.put('/fee-plans', { cls: '10th A', amount: 3000 })).status, 200);
  assert.equal((await o.post('/students', { name: 'Ravi Teja', cls: '10th A', parentName: 'Mr. Teja', whatsapp: '9000033333', consent: true })).status, 201);
  const s = (await o.get('/state')).body;
  assert.equal(s.fee_dues.filter(d => d.amount === 3000).length, 1);
  assert.ok(s.knowledge_docs.some(d => d.title === 'Batch timings'), 'auto knowledge updated');
  // teacher must change temp password
  const tc = app.client(); await tc.post('/auth/login', { phone: '9000022222', password: t.tempPassword });
  assert.equal((await tc.get('/state')).body.me.must_change_password, true);
  assert.equal((await tc.post('/auth/password', { current: t.tempPassword, next: 'deepa-maths-1' })).status, 200);
  // Starter plan: no voice / AI
  const cid = s.centres[0].id;
  const adm = (p, b) => fetch(`${app.base}/admin/centres/${cid}`, { method: 'PATCH', headers: { authorization: 'Bearer admin-secret', 'content-type': 'application/json' }, body: JSON.stringify(b) });
  assert.equal((await fetch(`${app.base}/admin/centres`)).status, 401);
  assert.equal((await adm(null, { plan: 'starter', sub_status: 'active' })).status, 200);
  assert.equal((await tc.post('/voice/parse', { text: '10th A maths Ravi 20' })).status, 200, 'Starter teachers can type marks');
  assert.equal((await o.post('/ai/owner', { q: 'who has not paid' })).status, 402);
  // Starter parents get the numbered menu, not AI
  const pid = s.parents.find(p => p.name === 'Mr. Teja').id;
  const m = (await o.post('/ai/parent-sim', { parent_id: pid, q: 'hi' })).body; assert.match(m.text, /Reply with a number/);
  const m2 = (await o.post('/ai/parent-sim', { parent_id: pid, q: '2' })).body; assert.match(m2.text, /fee for Ravi Teja/);
  // Starter: 2 teacher logins max
  assert.equal((await o.post('/teachers', { name: 'T2', phone: '9000044444' })).status, 201);
  assert.equal((await o.post('/teachers', { name: 'T3', phone: '9000055555' })).status, 402);
  // Expired → read only
  await adm(null, { sub_status: 'expired' });
  assert.equal((await o.post('/notices', { title: 'Hello', text: 'World' })).status, 402);
  assert.equal((await o.get('/state')).status, 200, 'still readable');
  assert.equal((await o.get('/export')).status, 200, 'still exportable');
  await adm(null, { sub_status: 'active', plan: 'growth' });
});

test('computer institute: courses, adult learners, instalment and one-time fees, course completion', async () => {
  const o = app.client();
  assert.equal((await o.post('/auth/signup', { agree: true, centreName: 'Byte Computer Academy', city: 'Hubballi', ownerName: 'Irfan', phone: '9000077777', password: 'byte-academy-1', kind: 'computer' })).status, 201);
  await o.post('/classes', { name: 'Tally Prime with GST', board: '3-month course' });
  await o.post('/classes', { name: 'Python Programming' });
  await o.post('/batches', { cls: 'Tally Prime with GST', subject: 'Morning batch', days: [0, 6], time: '8:00 – 9:30 AM' });
  assert.equal((await o.put('/fee-plans', { cls: 'Tally Prime with GST', amount: 9000, cycle: 'installments', installments: 3 })).status, 200);
  assert.equal((await o.put('/fee-plans', { cls: 'Python Programming', amount: 12000, cycle: 'one_time' })).status, 200);
  assert.equal((await o.post('/students', { name: 'Ramya K', cls: 'Tally Prime with GST', whatsapp: '9000088888', self: true, consent: true })).status, 201, 'adult learner, no parent');
  assert.equal((await o.post('/students', { name: 'Arun M', cls: 'Python Programming', whatsapp: '9000099999', self: true, consent: true })).status, 201);
  assert.equal((await o.post('/students', { name: 'Kid', cls: 'Python Programming', whatsapp: '9000099990' })).status, 400, 'parent name needed unless adult');
  const s = (await o.get('/state')).body;
  assert.equal(s.centres[0].kind, 'computer');
  const ramya = s.students.find(x => x.name === 'Ramya K');
  const dues = s.fee_dues.filter(d => d.student_id === ramya.id);
  assert.deepEqual(dues.map(d => d.note), ['Instalment 1 of 3', 'Instalment 2 of 3', 'Instalment 3 of 3']);
  assert.equal(dues.reduce((a, d) => a + d.amount, 0), 9000);
  assert.equal(s.student_parents.find(x => x.student_id === ramya.id).relation, 'Self');
  assert.ok(s.knowledge_docs.find(d => d.title === 'Fee rules').text.includes('payable in 3 monthly instalments'));
  // monthly generation must not double-bill course fees
  const now = new Date(); const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  assert.equal((await o.post('/fees/generate', { period: `${mon[now.getMonth()]} ${now.getFullYear()}` })).body.created, 0);
  // the learner asks on WhatsApp herself
  const pid = s.student_parents.find(x => x.student_id === ramya.id).parent_id;
  const fee = (await o.post('/ai/parent-sim', { parent_id: pid, q: 'How much fee is pending?' })).body;
  assert.match(fee.text, /Instalment 1 of 3/);
  const sun = (await o.post('/ai/parent-sim', { parent_id: pid, q: 'Is there class on Sunday?' })).body;
  assert.match(sun.text, /Yes, Ramya has class on Sunday/);
  const enq = (await o.post('/ai/parent-sim', { parent_id: 'new', phone: '9000012121', q: 'hello' })).body;
  assert.match(enq.text, /Which course are you interested in/);
  // finish the course
  assert.equal((await o.patch('/students/' + ramya.id, { status: 'completed' })).status, 200);
  const after = (await o.get('/state')).body.students.find(x => x.id === ramya.id);
  assert.equal(after.status, 'completed'); assert.ok(after.completed_on);
});
