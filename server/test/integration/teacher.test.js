import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './_harness.js';

let app;
before(async () => { app = await startApp(); });
after(() => app.stop());

test('teacher sees only own classes and no fees/parents; cannot use owner routes', async () => {
  const t = app.client();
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
  const t = app.client(); await t.loginTeacher();
  const p = (await t.post('/voice/parse', { text: '9th B maths revision test out of twenty. Ananya 18, Rohan twelve, Pooja 15. Absent Varun' })).body;
  assert.ok(p.batch_id); assert.equal(p.max, 20); assert.equal(p.rows.filter(r => r.kind === 'mark').length, 3);
  assert.ok(p.rows.every(r => r.status === 'ok'));
  const c = await t.post('/marks/commit', { batch_id: p.batch_id, name: p.name, max: p.max, rows: p.rows.map(r => ({ kind: r.kind, sid: r.sid, score: r.score ?? null })), hasAbsent: true, source: 'voice', raw: p.raw });
  assert.equal(c.status, 200); assert.equal(c.body.avg, 75);
  const o = app.client(); await o.loginOwner();
  const a = (await o.post('/ai/owner', { q: 'average of 9th B maths' })).body;
  assert.match(a.text, /Revision Test.*75% average/);
});
