// End-to-end API tests against a throwaway PGlite database (Postgres + pgvector in WebAssembly).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { startPglite } from '../scripts/pglite.js';

let pg, server, base, q, seedDemo;
before(async () => {
  pg = await startPglite({ port: 54330 });
  Object.assign(process.env, { DATABASE_URL: pg.url, PG_POOL_MAX: '1', WA_DRY_RUN: '1', WA_APP_SECRET: 'wa-secret', WA_VERIFY_TOKEN: 'verify-me', ADMIN_TOKEN: 'admin-secret', OCR_PROVIDER: 'none', STORAGE: 'local', LOCAL_UPLOAD_DIR: '/tmp/ramshala-test-uploads' });
  const { migrate } = await import('../src/migrate.js');
  const { createApp } = await import('../src/app.js');
  ({ q } = await import('../src/db.js'));
  ({ seedDemo } = await import('../scripts/seed-demo.js'));
  await migrate(() => {});
  await seedDemo();
  server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => { server?.close(); const { pool } = await import('../src/db.js'); await pool.end(); await pg.stop(); });

/** Tiny client that keeps its own session cookie. */
function client() {
  let cookie = '';
  const call = async (method, path, body, headers = {}) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const text = await r.text(); let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: r.status, body: json };
  };
  return { get: p => call('GET', p), post: (p, b = {}) => call('POST', p, b), patch: (p, b) => call('PATCH', p, b), put: (p, b) => call('PUT', p, b), del: p => call('DELETE', p), call };
}

test('owner login and centre state', async () => {
  const c = client();
  assert.equal((await c.post('/auth/login', { phone: '98765 43210', password: 'wrong' })).status, 401);
  assert.equal((await c.post('/auth/login', { phone: '98765 43210', password: 'ramshala-demo' })).status, 200);
  const s = (await c.get('/state')).body;
  assert.equal(s.centres[0].name, 'Sunrise Tutorials');
  assert.equal(s.students.length, 42);
  assert.ok(s.payments.length > 100);
  assert.equal(s.me.role, 'owner');
});

test('teacher sees only own classes and no fees/parents; cannot use owner routes', async () => {
  const t = client();
  await t.post('/auth/login', { phone: '9845010001', password: 'teacher-demo' });
  const s = (await t.get('/state')).body;
  assert.deepEqual([...new Set(s.students.map(x => x.cls))].sort(), ['10th A', '9th B']);
  assert.equal(s.parents.length, 0); assert.equal(s.fee_dues.length, 0); assert.equal(s.messages.length, 0);
  assert.equal((await t.post('/ai/owner', { q: 'who has not paid' })).status, 403);
  assert.equal((await t.post('/students', { name: 'X Y', cls: '10th A', parentName: 'P Q', whatsapp: '9876500000' })).status, 403);
  const puc = s.batches.find(b => b.cls === 'PUC 1');
  const r = await t.post('/marks/commit', { batch_id: puc.id, rows: [], hasAbsent: true, source: 'tap' });
  assert.equal(r.status, 403, 'cannot write to another teacher\'s batch');
});

test('voice marks: parse, confirm, then owner AI sees the new average', async () => {
  const t = client(); await t.post('/auth/login', { phone: '9845010001', password: 'teacher-demo' });
  const p = (await t.post('/voice/parse', { text: '9th B maths revision test out of twenty. Ananya 18, Rohan twelve, Pooja 15. Absent Varun' })).body;
  assert.ok(p.batch_id); assert.equal(p.max, 20); assert.equal(p.rows.filter(r => r.kind === 'mark').length, 3);
  assert.ok(p.rows.every(r => r.status === 'ok'));
  const c = await t.post('/marks/commit', { batch_id: p.batch_id, name: p.name, max: p.max, rows: p.rows.map(r => ({ kind: r.kind, sid: r.sid, score: r.score ?? null })), hasAbsent: true, source: 'voice', raw: p.raw });
  assert.equal(c.status, 200); assert.equal(c.body.avg, 75);
  const o = client(); await o.post('/auth/login', { phone: '9876543210', password: 'ramshala-demo' });
  const a = (await o.post('/ai/owner', { q: 'average of 9th B maths' })).body;
  assert.match(a.text, /Revision Test.*75% average/);
});

test('owner AI refuses unrelated questions and answers from knowledge (pgvector)', async () => {
  const o = client(); await o.post('/auth/login', { phone: '9876543210', password: 'ramshala-demo' });
  assert.match((await o.post('/ai/owner', { q: 'who won the cricket world cup' })).body.text, /doesn't look related/);
  const k = (await o.post('/ai/owner', { q: 'what are the centre timings' })).body;
  assert.match(k.text, /Monday to Saturday/); assert.ok(k.trace.some(t => t[0].startsWith('Vector search')));
});

test('payments: receipts numbered in sequence, overpay refused, fee status updates', async () => {
  const o = client(); await o.post('/auth/login', { phone: '9876543210', password: 'ramshala-demo' });
  const s = (await o.get('/state')).body;
  const paid = id => s.payments.filter(p => p.due_id === id).reduce((a, p) => a + p.amount, 0);
  const due = s.fee_dues.find(d => paid(d.id) === 0 && d.amount === 4500);
  assert.equal((await o.post('/payments', { due_id: due.id, amount: 9999 })).status, 400);
  const p1 = (await o.post('/payments', { due_id: due.id, amount: 2000, method: 'UPI', txn_ref: 'UPI123' })).body;
  const p2 = (await o.post('/payments', { due_id: due.id, method: 'Cash' })).body; // rest of the balance
  const n = x => +x.receipt_no.split('/').pop();
  assert.equal(n(p2), n(p1) + 1); assert.match(p1.receipt_no, /^SR\/\d\d-\d\d\/\d{4}$/);
  assert.equal((await o.post('/payments', { due_id: due.id, amount: 1 })).status, 400, 'nothing left to pay');
});

test('tenancy: another centre cannot read or change Sunrise data', async () => {
  const x = client();
  assert.equal((await x.post('/auth/signup', { centreName: 'Bright Minds Academy', city: 'Mysuru', ownerName: 'Kavya', phone: '9000011111', password: 'brightminds1' })).status, 201);
  const s = (await x.get('/state')).body;
  assert.equal(s.centres[0].name, 'Bright Minds Academy'); assert.equal(s.students.length, 0); assert.equal(s.sub.status, 'trial');
  const sunriseStudent = (await q(`SELECT s.id FROM students s JOIN centres c ON c.id=s.centre_id WHERE c.name='Sunrise Tutorials' LIMIT 1`)).rows[0].id;
  assert.equal((await x.del('/students/' + sunriseStudent)).status, 404);
  assert.equal((await x.patch('/students/' + sunriseStudent, { name: 'Hacked' })).status, 404);
  const sunriseParent = (await q(`SELECT p.id FROM parents p JOIN centres c ON c.id=p.centre_id WHERE c.name='Sunrise Tutorials' LIMIT 1`)).rows[0].id;
  assert.equal((await x.post('/ai/parent-sim', { parent_id: sunriseParent, q: 'fees?' })).status, 404);
  assert.equal((await x.post('/auth/signup', { centreName: 'Dup', ownerName: 'Dup', phone: '9000011111', password: 'xxxxxxxx' })).status, 400, 'phone already used');
});

test('new centre setup: batch, teacher temp password, student, fee generation, plan limits', async () => {
  const o = client(); await o.post('/auth/login', { phone: '9000011111', password: 'brightminds1' });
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
  const tc = client(); await tc.post('/auth/login', { phone: '9000022222', password: t.tempPassword });
  assert.equal((await tc.get('/state')).body.me.must_change_password, true);
  assert.equal((await tc.post('/auth/password', { current: t.tempPassword, next: 'deepa-maths-1' })).status, 200);
  // Starter plan: no voice / AI
  const cid = s.centres[0].id;
  const adm = (p, b) => fetch(`${base}/admin/centres/${cid}`, { method: 'PATCH', headers: { authorization: 'Bearer admin-secret', 'content-type': 'application/json' }, body: JSON.stringify(b) });
  assert.equal((await fetch(`${base}/admin/centres`)).status, 401);
  assert.equal((await adm(null, { plan: 'starter', sub_status: 'active' })).status, 200);
  assert.equal((await tc.post('/voice/parse', { text: '10th A maths Ravi 20' })).status, 402);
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

test('WhatsApp webhook: verify, signature check, parent answered, unknown number becomes a lead', async () => {
  const cid = (await q(`SELECT id FROM centres WHERE name='Sunrise Tutorials'`)).rows[0].id;
  await q(`UPDATE centres SET wa_phone_number_id='1234567890' WHERE id=$1`, [cid]);
  const v = await fetch(`${base}/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42`);
  assert.equal(await v.text(), '42');
  assert.equal((await fetch(`${base}/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=42`)).status, 403);
  const parent = (await q(`SELECT p.whatsapp_no FROM parents p JOIN student_parents sp ON sp.parent_id=p.id JOIN students s ON s.id=sp.student_id WHERE s.name='Rahul Sharma'`)).rows[0];
  const send = async (from, text, id) => {
    const body = JSON.stringify({ entry: [{ changes: [{ value: { metadata: { phone_number_id: '1234567890' }, contacts: [{ profile: { name: 'Test Parent' } }], messages: [{ from: '91' + from, id, type: 'text', text: { body: text } }] } }] }] });
    const sig = 'sha256=' + createHmac('sha256', 'wa-secret').update(body).digest('hex');
    return fetch(`${base}/whatsapp/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig }, body });
  };
  assert.equal((await fetch(`${base}/whatsapp/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=bad' }, body: '{}' })).status, 401);
  assert.equal((await send(parent.whatsapp_no, 'Is there class on Monday?', 'wamid.1')).status, 200);
  await send(parent.whatsapp_no, 'Is there class on Monday?', 'wamid.1'); // duplicate delivery ignored
  await send('9988776655', 'Hi, do you have class 10 CBSE? I want to visit', 'wamid.2');
  await new Promise(r => setTimeout(r, 1500));
  const msgs = (await q(`SELECT direction, text, status FROM messages WHERE wa_message_id IN ('wamid.1','wamid.2') OR (phone IN ($1,'9988776655') AND direction='out' AND NOT simulated) ORDER BY created_at`, [parent.whatsapp_no])).rows;
  assert.equal(msgs.filter(m => m.direction === 'in').length, 2);
  assert.ok(msgs.some(m => m.direction === 'out' && /has class on Monday/.test(m.text)));
  const lead = (await q(`SELECT * FROM leads WHERE whatsapp_no='9988776655'`)).rows[0];
  assert.equal(lead.stage, 'Demo booked'); assert.match(lead.course, /^10th · CBSE$/, "uses the centre's own class name");
});

test('OCR: Textract table response becomes review rows matched to students', async () => {
  const { rowsFromTextract, reviewFromRows } = await import('../src/services/ocr.js');
  const W = (id, t, c = 99) => ({ Id: id, BlockType: 'WORD', Text: t, Confidence: c });
  const cell = (id, r, c, words) => ({ Id: id, BlockType: 'CELL', RowIndex: r, ColumnIndex: c, Relationships: [{ Type: 'CHILD', Ids: words }] });
  const blocks = [
    { Id: 'l1', BlockType: 'LINE', Text: 'Test: Weekly Test 4' }, { Id: 'l2', BlockType: 'LINE', Text: 'Out of: 25' },
    W('w1', 'Roll'), W('w2', 'Name'), W('w3', 'Marks'), W('w4', '1'), W('w5', 'Rahul'), W('w6', 'Sharma'), W('w7', '22'), W('w8', '2'), W('w9', 'Prya'), W('w10', '1', 60), W('w11', '8', 60),
    cell('c1', 1, 1, ['w1']), cell('c2', 1, 2, ['w2']), cell('c3', 1, 3, ['w3']), cell('c4', 2, 1, ['w4']), cell('c5', 2, 2, ['w5', 'w6']), cell('c6', 2, 3, ['w7']), cell('c7', 3, 1, ['w8']), cell('c8', 3, 2, ['w9']), cell('c9', 3, 3, ['w10', 'w11']),
    { Id: 't1', BlockType: 'TABLE', Relationships: [{ Type: 'CHILD', Ids: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9'] }] },
  ];
  const parsed = rowsFromTextract({ Blocks: blocks });
  assert.equal(parsed.max, 25); assert.equal(parsed.testName, 'Weekly Test 4');
  assert.deepEqual(parsed.rows.map(r => [r.name, r.score]), [['Rahul Sharma', 22], ['Prya', 18]]);
  const review = reviewFromRows(parsed, [{ id: 'a', name: 'Rahul Sharma' }, { id: 'b', name: 'Priya Nair' }], 'B');
  assert.equal(review.rows[0].sid, 'a'); assert.equal(review.rows[0].status, 'ok');
  assert.equal(review.rows[1].sid, 'b'); assert.equal(review.rows[1].status, 'unsure', 'low confidence → teacher checks');
});

test('security: cross-site POST refused, student delete removes parent data (DPDP)', async () => {
  const o = client(); await o.post('/auth/login', { phone: '9876543210', password: 'ramshala-demo' });
  assert.equal((await o.call('POST', '/notices', { title: 'x', text: 'y' }, { origin: 'https://evil.example' })).status, 403);
  const s = (await o.get('/state')).body;
  const st = s.students.find(x => x.name === 'Swathi K'); const pid = s.student_parents.find(x => x.student_id === st.id).parent_id;
  assert.equal((await o.del('/students/' + st.id)).status, 200);
  assert.equal((await q('SELECT count(*)::int n FROM parents WHERE id=$1', [pid])).rows[0].n, 0);
  assert.equal((await q('SELECT count(*)::int n FROM marks WHERE student_id=$1', [st.id])).rows[0].n, 0);
});

test('computer institute: courses, adult learners, instalment and one-time fees, course completion', async () => {
  const o = client();
  assert.equal((await o.post('/auth/signup', { centreName: 'Byte Computer Academy', city: 'Hubballi', ownerName: 'Irfan', phone: '9000077777', password: 'byte-academy-1', kind: 'computer' })).status, 201);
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
