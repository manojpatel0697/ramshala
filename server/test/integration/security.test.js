import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './_harness.js';

let app;
before(async () => { app = await startApp(); });
after(() => app.stop());

test('tenancy: another centre cannot read or change Sunrise data', async () => {
  const x = app.client();
  assert.equal((await x.post('/auth/signup', { agree: true, centreName: 'Bright Minds Academy', city: 'Mysuru', ownerName: 'Kavya', phone: '9000011111', password: 'brightminds1' })).status, 201);
  const s = (await x.get('/state')).body;
  assert.equal(s.centres[0].name, 'Bright Minds Academy'); assert.equal(s.students.length, 0); assert.equal(s.sub.status, 'trial');
  const sunriseStudent = (await app.q(`SELECT s.id FROM students s JOIN centres c ON c.id=s.centre_id WHERE c.name='Sunrise Tutorials' LIMIT 1`)).rows[0].id;
  assert.equal((await x.del('/students/' + sunriseStudent)).status, 404);
  assert.equal((await x.patch('/students/' + sunriseStudent, { name: 'Hacked' })).status, 404);
  const sunriseParent = (await app.q(`SELECT p.id FROM parents p JOIN centres c ON c.id=p.centre_id WHERE c.name='Sunrise Tutorials' LIMIT 1`)).rows[0].id;
  assert.equal((await x.post('/ai/parent-sim', { parent_id: sunriseParent, q: 'fees?' })).status, 404);
  assert.equal((await x.post('/auth/signup', { agree: true, centreName: 'Dup', ownerName: 'Dup', phone: '9000011111', password: 'xxxxxxxx' })).status, 400, 'phone already used');
});

test('security: cross-site POST refused, student delete removes parent data (DPDP)', async () => {
  const o = app.client(); await o.loginOwner();
  assert.equal((await o.call('POST', '/notices', { title: 'x', text: 'y' }, { origin: 'https://evil.example' })).status, 403);
  const s = (await o.get('/state')).body;
  const st = s.students.find(x => x.name === 'Swathi K'); const pid = s.student_parents.find(x => x.student_id === st.id).parent_id;
  assert.equal((await o.del('/students/' + st.id)).status, 200);
  assert.equal((await app.q('SELECT count(*)::int n FROM parents WHERE id=$1', [pid])).rows[0].n, 0);
  assert.equal((await app.q('SELECT count(*)::int n FROM marks WHERE student_id=$1', [st.id])).rows[0].n, 0);
});

test('SQL injection attempts are stored as plain text, never executed', async () => {
  const o = app.client(); await o.loginOwner();
  const evil = "Robert'); DROP TABLE students;--";
  assert.equal((await o.post('/leads', { name: evil, course: "' OR 1=1 --" })).status, 201);
  const s = (await o.get('/state')).body;
  assert.ok(s.leads.some(l => l.name === evil)); assert.ok(s.students.length > 0, 'students table intact');
  assert.equal((await o.get("/students/' OR '1'='1")).status, 404);
  assert.equal((await o.del("/students/1 OR 1=1")).status >= 400, true);
});

test('script tags are stored as text (the app escapes them on screen; see e2e test)', async () => {
  const o = app.client(); await o.loginOwner();
  await o.post('/notices', { title: '<img src=x onerror=alert(1)>', text: '<script>alert(1)</script>' });
  const n = (await o.get('/state')).body.notices.find(x => x.text.includes('<script>'));
  assert.ok(n, 'kept verbatim');
});

test('IDs from another centre are not accepted anywhere', async () => {
  const x = app.client(); await x.post('/auth/signup', { agree: true, centreName: 'Other Centre', ownerName: 'Other', phone: '9000000004', password: 'other-centre-1' });
  const sunrise = id => app.q(`SELECT t.id FROM ${id} t JOIN centres c ON c.id=t.centre_id WHERE c.name='Sunrise Tutorials' LIMIT 1`).then(r => r.rows[0].id);
  const [due, batch, msg, exam, lead, notice] = await Promise.all(['fee_dues', 'batches', 'messages', 'exams', 'leads', 'notices'].map(sunrise));
  assert.equal((await x.post('/payments', { due_id: due, amount: 100 })).status, 404);
  assert.equal((await x.patch('/batches/' + batch, { time: 'hacked' })).status, 404);
  assert.equal((await x.post(`/messages/${msg}/reply`, { text: 'hi' })).status, 404);
  assert.equal((await x.del('/exams/' + exam)).status, 404);
  assert.equal((await x.patch('/leads/' + lead, { stage: 'Joined' })).status, 404);
  assert.equal((await x.del('/notices/' + notice)).status, 404);
  assert.equal((await x.post('/exams', { batch_id: batch, name: 'Hack', date: '2099-01-01', max_marks: 10 })).status, 404);
});

test('admin API needs the admin token', async () => {
  assert.equal((await fetch(app.base + '/admin/centres')).status, 401);
  assert.equal((await fetch(app.base + '/admin/centres', { headers: { authorization: 'Bearer wrong' } })).status, 401);
  assert.equal((await app.admin('/centres')).status, 200);
});

test('requests that bypass CloudFront are refused when ORIGIN_VERIFY is set', async () => {
  const { config } = await import('../../src/config.js'); const { createApp } = await import('../../src/app.js');
  config.originVerify = 'cf-secret';
  const srv = createApp().listen(0); const url = `http://127.0.0.1:${srv.address().port}/api/me`;
  try {
    assert.equal((await fetch(url)).status, 403);
    assert.equal((await fetch(url, { headers: { 'x-origin-verify': 'cf-secret' } })).status, 200);
  } finally { srv.close(); config.originVerify = ''; }
});

test('security headers and request ids are set; errors do not leak internals', async () => {
  const r = await fetch(app.base + '/me');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.ok(r.headers.get('x-request-id')); assert.equal(r.headers.get('x-powered-by'), null);
  const bad = await fetch(app.base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{not json' });
  assert.equal(bad.status, 400); const txt = await bad.text(); assert.ok(!/\n\s+at /.test(txt), 'no stack trace'); assert.match(txt, /Invalid request/);
});

test('Content Security Policy and other headers are sent with every page', async () => {
  const r = await fetch(app.base.replace('/api', '/'));
  const csp = r.headers.get('content-security-policy');
  assert.match(csp, /script-src 'self' 'sha256-/); assert.match(csp, /object-src 'none'/); assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
  assert.equal(r.headers.get('cross-origin-opener-policy'), 'same-origin');
});

test('private files are never served', async () => {
  const root = app.base.replace('/api', '');
  for (const p of ['/.env', '/.git/config', '/server/src/config.js', '/package.json', '/src/js/01-core.js', '/../server/.devdb', '/csp.txt.bak', '/index.html.map'])
    assert.notEqual((await fetch(root + p)).status, 200, p);
});

test('uploads are checked by their real content, not the claimed type', async () => {
  const login = await fetch(app.base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: '9876543210', password: 'ramshala-demo' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const up = (bytes, type) => { const f = new FormData(); f.append('logo', new Blob([bytes], { type }), 'logo.png'); return fetch(app.base + '/centre/logo', { method: 'POST', body: f, headers: { cookie } }); };
  assert.equal((await up(Buffer.from('<script>alert(1)</script> pretending to be png'), 'image/png')).status, 400, 'HTML disguised as PNG refused');
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(40)]);
  assert.equal((await up(png, 'application/octet-stream')).status, 200, 'real PNG accepted even with a wrong label');
});

test('sign-up needs the terms checkbox and blocks simple bots', async () => {
  const c = app.client(); const base = { centreName: 'Spam Centre', ownerName: 'Spam', phone: '9000000777', password: 'spam-password-1' };
  assert.equal((await c.post('/auth/signup', base)).status, 400, 'no consent');
  assert.equal((await c.post('/auth/signup', { ...base, agree: true, website: 'http://spam.example' })).status, 400, 'honeypot filled');
  assert.equal((await c.post('/auth/signup', { ...base, agree: true, elapsedMs: 300 })).status, 400, 'form filled too fast');
  assert.equal((await c.post('/auth/signup', { ...base, agree: true, elapsedMs: 9000 })).status, 201);
  assert.ok((await app.q(`SELECT terms_accepted_at FROM users WHERE phone='9000000777'`)).rows[0].terms_accepted_at, 'consent time stored');
});

test('AI endpoints have their own rate limit', async () => {
  const { config } = await import('../../src/config.js'); void config;
  const c = app.client(); await c.loginOwner(); let last;
  for (let i = 0; i < 65; i++) last = await c.post('/ai/owner', { q: 'how many students' });
  assert.equal(last.status, 429);
});
