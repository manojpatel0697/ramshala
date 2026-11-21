// Marks-sheet photos are read as background jobs: the upload answers at once, the app asks for the result.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startApp } from './_harness.js';

let app;
before(async () => { app = await startApp({ env: { OCR_PROVIDER: 'paddle' } }); });
after(() => app.stop());

test('upload → job number at once → result when read; only the uploader can collect it', { timeout: 180000 }, async () => {
  const t = app.client(); await t.loginTeacher();
  const login = await fetch(app.base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: '9845010001', password: 'teacher-demo' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const st = (await t.get('/state')).body; const batch = st.batches.find(b => b.teacher_id === st.me.id);
  const up = () => { const f = new FormData(); f.append('batch_id', batch.id); f.append('photo', new Blob([readFileSync(new URL('../fixtures/marks-sheet-tilted.jpg', import.meta.url))], { type: 'image/jpeg' }), 's.jpg'); return fetch(app.base + '/ocr', { method: 'POST', headers: { cookie }, body: f }); };
  const t0 = Date.now(); const [r1, r2] = await Promise.all([up(), up()]);
  assert.ok(Date.now() - t0 < 3000, 'upload answers straight away');
  const j1 = await r1.json(); const j2 = await r2.json(); assert.equal(r1.status, 202, JSON.stringify(j1));
  assert.equal(Math.max(j1.ahead, j2.ahead), 1, 'second photo waits behind the first');
  const owner = app.client(); await owner.loginOwner();
  assert.equal((await owner.get('/ocr/' + j1.job)).status, 404, "someone else's job");
  let r; for (let k = 0; k < 120; k++) { r = (await t.get('/ocr/' + j2.job)).body; if (r.status === 'done') break; await new Promise(f => setTimeout(f, 500)); }
  assert.equal(r.status, 'done'); assert.equal(r.max, 50); assert.ok(r.rows.length >= 20, `${r.rows.length} rows`);
});
