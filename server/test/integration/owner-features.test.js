// Owner screens not covered elsewhere: settings, logo, WhatsApp connection, knowledge, enquiries, batches, tests, notices.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './_harness.js';

let app, o, S;
before(async () => { app = await startApp(); o = app.client(); await o.loginOwner(); S = (await o.get('/state')).body; });
after(() => app.stop());
const refresh = async () => (S = (await o.get('/state')).body);

test('centre details update the AI knowledge; bad receipt prefix refused', async () => {
  assert.equal((await o.patch('/centre', { address: '12th Cross, Vijayanagar', phone: '080 1234 5678' })).status, 200);
  await refresh();
  assert.equal(S.centres[0].address, '12th Cross, Vijayanagar');
  assert.match(S.knowledge_docs.find(d => d.title.startsWith('About')).text, /12th Cross/);
  assert.equal((await o.patch('/centre', { receipt_prefix: 'bad prefix!' })).status, 400);
});

test('logo upload: type and size checked, served back to the owner only', async () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
  const up = (buf, type, name) => { const f = new FormData(); f.append('logo', new Blob([buf], { type }), name); return fetch(app.base + '/centre/logo', { method: 'POST', body: f, headers: { cookie: o.cookie } }); };
  // reuse the client's cookie
  const login = await fetch(app.base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: '9876543210', password: 'ramshala-demo' }) });
  o.cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await up(Buffer.from('hello'), 'text/plain', 'a.txt')).status, 400);
  assert.equal((await up(Buffer.alloc(1100 * 1024), 'image/png', 'big.png')).status, 400);
  assert.equal((await up(png, 'image/png', 'logo.png')).status, 200);
  const got = await fetch(app.base + '/centre/logo', { headers: { cookie: o.cookie } });
  assert.equal(got.status, 200); assert.equal(got.headers.get('content-type'), 'image/png');
  assert.equal((await fetch(app.base + '/centre/logo')).status, 404, 'not public');
});

test('WhatsApp connection: token stored encrypted, number cannot be shared between centres', async () => {
  assert.equal((await o.put('/centre/whatsapp', { phone_number_id: '555000111', token: 'EAAG-secret-token' })).status, 200);
  const row = (await app.q(`SELECT wa_token_enc FROM centres WHERE wa_phone_number_id='555000111'`)).rows[0];
  assert.ok(row.wa_token_enc && !row.wa_token_enc.includes('EAAG'), 'encrypted at rest');
  assert.equal((await o.get('/state')).body.centres[0].wa_connected, true);
  const x = app.client(); await x.post('/auth/signup', { agree: true, centreName: 'Copycat Centre', ownerName: 'Cc', phone: '9000000501', password: 'copycat-pass' });
  assert.equal((await x.put('/centre/whatsapp', { phone_number_id: '555000111', token: 't' })).status, 400);
  assert.equal((await o.put('/centre/whatsapp', { phone_number_id: '', token: '' })).status, 200, 'disconnect');
});

test('knowledge: add a document, AI uses it, delete removes it', async () => {
  const r = await o.post('/knowledge', { title: 'Transport', text: 'A school van picks up students from Vijayanagar and Chandra Layout. The van fee is 800 rupees a month.' });
  assert.equal(r.status, 201); assert.ok(r.body.chunks >= 1);
  assert.match((await o.post('/ai/owner', { q: 'what is the van fee for transport?' })).body.text, /800 rupees/);
  assert.equal((await o.post('/knowledge', { title: 'Short', text: 'too short' })).status, 400);
  assert.equal((await o.del('/knowledge/' + r.body.id)).status, 200);
  assert.ok(!(await refresh()).knowledge_docs.some(d => d.title === 'Transport'));
});

test('enquiries: add, move through stages, convert to student, delete', async () => {
  const l = (await o.post('/leads', { name: 'Mrs. Test Lead', whatsapp: '9000000601', course: 'Class 9' })).body;
  assert.equal((await o.post('/leads', { name: 'Bad Number', whatsapp: '123' })).status, 400);
  assert.equal((await o.patch('/leads/' + l.id, { move: 1 })).body.stage, 'Demo booked');
  assert.equal((await o.patch('/leads/' + l.id, { move: -1 })).body.stage, 'New');
  assert.equal((await o.post('/students', { name: 'Lead Child', cls: '9th B', parentName: 'Mrs. Test Lead', whatsapp: '9000000601', consent: true, leadId: l.id })).status, 201);
  const lead = (await refresh()).leads.find(x => x.id === l.id);
  assert.equal(lead.stage, 'Joined'); assert.equal(lead.next_followup, '');
  assert.equal((await o.del('/leads/' + l.id)).status, 200);
});

test('owner replies to a question handed over by the AI', async () => {
  const pid = S.parents[0].id;
  const r = (await o.post('/ai/parent-sim', { parent_id: pid, q: 'Can my child get a scholarship for the next term?' })).body;
  assert.equal(r.handover, true);
  const m = (await refresh()).messages.find(x => x.id === r.inId);
  assert.ok(m.handover && !m.resolved);
  const rep = (await o.post(`/messages/${m.id}/reply`, { text: 'Yes, please meet us on Saturday.' })).body;
  assert.equal(rep.status, 'simulated');
  assert.ok((await refresh()).messages.find(x => x.id === m.id).resolved);
});

test('batches: change teacher and time, remove; other centres\' teachers refused', async () => {
  const b = S.batches[0]; const t2 = S.users.find(u => u.role === 'teacher' && u.id !== b.teacher_id);
  assert.equal((await o.patch('/batches/' + b.id, { teacher_id: t2.id, time: '6:00 – 7:00 PM' })).status, 200);
  const nb = (await refresh()).batches.find(x => x.id === b.id); assert.equal(nb.teacher_id, t2.id); assert.equal(nb.time, '6:00 – 7:00 PM');
  assert.equal((await o.patch('/batches/' + b.id, { teacher_id: '00000000-0000-0000-0000-000000000000' })).status, 400);
  assert.equal((await o.post('/batches', { cls: b.cls, subject: b.subject, days: [1], time: '1 PM' })).status, 400, 'duplicate batch');
  const extra = (await o.post('/batches', { cls: b.cls, subject: 'Hindi', days: [2], time: '3:00 – 4:00 PM' })).body;
  assert.equal((await o.del('/batches/' + extra.id)).status, 200);
});

test('tests and notices: schedule, refuse past dates, delete', async () => {
  const b = S.batches[0];
  assert.equal((await o.post('/exams', { batch_id: b.id, name: 'Old test', date: '2020-01-01', max_marks: 20 })).status, 400);
  const e = (await o.post('/exams', { batch_id: b.id, name: 'Unit Test 9', date: '2099-01-05', max_marks: 40 })).body;
  assert.ok((await refresh()).exams.some(x => x.id === e.id));
  assert.equal((await o.del('/exams/' + e.id)).status, 200);
  const n = (await o.post('/notices', { title: 'PTM', text: 'Meeting on Saturday', target: b.cls })).body;
  assert.match((await o.post('/ai/parent-sim', { parent_id: S.student_parents.find(sp => S.students.find(s => s.id === sp.student_id).cls === b.cls).parent_id, q: 'any notice?' })).body.text, /PTM/);
  assert.equal((await o.del('/notices/' + n.id)).status, 200);
});

test('consent can be withdrawn and recorded again; without consent the AI does not answer', async () => {
  const p = S.parents[1];
  assert.equal((await o.post(`/parents/${p.id}/consent`)).body.consent, false);
  const r = (await o.post('/ai/parent-sim', { parent_id: p.id, q: 'marks?' })).body;
  assert.equal(r.handover, true); assert.match(r.text, /reply YES/); assert.doesNotMatch(r.text, /\d/, 'no marks or data before consent');
  assert.equal((await o.post(`/parents/${p.id}/consent`)).body.consent, true);
});

test('export contains everything for the centre', async () => {
  const r = await o.get('/export');
  assert.equal(r.status, 200); assert.match(r.headers.get('content-disposition'), /ramshala-export/);
  assert.ok(r.body.students.length && r.body.attendance_all.length && r.body.payments.length);
});

test('robots.txt, sitemap.xml, legal pages and the 404 page', async () => {
  const root = app.base.replace('/api', '');
  const robots = await (await fetch(root + '/robots.txt')).text();
  assert.match(robots, /Disallow: \/app/); assert.match(robots, /Sitemap: http/);
  const sm = await (await fetch(root + '/sitemap.xml')).text();
  for (const p of ['/privacy', '/terms', '/refund', '/cookies', '/grievance']) { assert.ok(sm.includes(p)); assert.equal((await fetch(root + p)).status, 200, p); }
  const nf = await fetch(root + '/no-such-page'); assert.equal(nf.status, 404); assert.match(await nf.text(), /Page not found/);
  const home = await (await fetch(root + '/')).text(); assert.match(home, /<link rel="canonical" href="http[^"]+\/">/); assert.match(home, /og:image" content="http/);
  assert.equal((await fetch(root + '/app')).headers.get('x-robots-tag'), 'noindex');
});
