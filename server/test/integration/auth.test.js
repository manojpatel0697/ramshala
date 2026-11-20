import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './_harness.js';

let app;
before(async () => { app = await startApp(); });
after(() => app.stop());

test('sign-up validates input', async () => {
  const c = app.client();
  assert.equal((await c.post('/auth/signup', { agree: true, centreName: 'X', ownerName: 'Ab', phone: '9000000001', password: 'longenough1' })).status, 400, 'centre name too short');
  assert.equal((await c.post('/auth/signup', { agree: true, centreName: 'Good Name', ownerName: 'Ab', phone: '12345', password: 'longenough1' })).status, 400, 'bad phone');
  assert.equal((await c.post('/auth/signup', { agree: true, centreName: 'Good Name', ownerName: 'Ab', phone: '9000000001', password: 'short' })).status, 400, 'short password');
  assert.equal((await c.post('/auth/signup', { agree: true, centreName: 'Good Name', ownerName: 'Ab', phone: '9000000001', password: 'longenough1', kind: 'astrology' })).status, 400, 'unknown institute type');
});

test('session cookie is httpOnly + SameSite and never exposes the password hash', async () => {
  const c = app.client(); const r = await c.loginOwner();
  const cookie = r.headers.get('set-cookie'); assert.match(cookie, /HttpOnly/i); assert.match(cookie, /SameSite=Lax/i);
  const me = (await c.get('/me')).body; assert.equal(me.user.role, 'owner');
  assert.ok(!JSON.stringify(me).includes('password_hash'));
  assert.ok(!JSON.stringify((await c.get('/state')).body).includes('$2'), 'no bcrypt hashes anywhere in state');
});

test('logout ends the session', async () => {
  const c = app.client(); await c.loginOwner();
  assert.equal((await c.get('/state')).status, 200);
  await c.post('/auth/logout');
  assert.equal((await c.get('/state')).status, 401);
});

test('changing password logs out other devices', async () => {
  const phone = '9000000002', pw = 'first-password';
  const a = app.client(); await a.post('/auth/signup', { agree: true, centreName: 'Pw Test Centre', ownerName: 'Pw', phone, password: pw });
  const b = app.client(); await b.post('/auth/login', { phone, password: pw });
  assert.equal((await a.post('/auth/password', { current: 'wrong', next: 'second-password' })).status, 400);
  assert.equal((await a.post('/auth/password', { current: pw, next: 'second-password' })).status, 200);
  assert.equal((await a.get('/state')).status, 200, 'this device stays logged in');
  assert.equal((await b.get('/state')).status, 401, 'other device logged out');
  assert.equal((await app.client().post('/auth/login', { phone, password: pw })).status, 401, 'old password no longer works');
});

test('removed teacher cannot log in; reset password invalidates old one', async () => {
  const o = app.client(); await o.loginOwner();
  const t = (await o.post('/teachers', { name: 'Temp Teacher', phone: '9000000003' })).body;
  const tc = app.client(); assert.equal((await tc.post('/auth/login', { phone: '9000000003', password: t.tempPassword })).status, 200);
  const id = (await o.get('/state')).body.users.find(u => u.name === 'Temp Teacher').id;
  const r = (await o.post(`/teachers/${id}/reset-password`)).body;
  assert.equal((await tc.get('/state')).status, 401, 'session ended by reset');
  assert.equal((await app.client().post('/auth/login', { phone: '9000000003', password: t.tempPassword })).status, 401);
  assert.equal((await app.client().post('/auth/login', { phone: '9000000003', password: r.tempPassword })).status, 200);
  await o.del('/teachers/' + id);
  assert.equal((await app.client().post('/auth/login', { phone: '9000000003', password: r.tempPassword })).status, 401);
});

test('login is rate limited against password guessing', async () => {
  const c = app.client(); let last;
  for (let i = 0; i < 25; i++) last = await c.post('/auth/login', { phone: '9000000099', password: 'guess' + i });
  assert.equal(last.status, 429);
});
