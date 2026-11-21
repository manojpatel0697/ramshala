import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { startApp } from './_harness.js';

let app;
before(async () => { app = await startApp(); });
after(() => app.stop());

test('owner AI refuses unrelated questions and answers from knowledge (pgvector)', async () => {
  const o = app.client(); await o.loginOwner();
  assert.match((await o.post('/ai/owner', { q: 'who won the cricket world cup' })).body.text, /doesn't look related/);
  const k = (await o.post('/ai/owner', { q: 'what are the centre timings' })).body;
  assert.match(k.text, /Monday to Saturday/); assert.ok(k.trace.some(t => t[0].startsWith('Vector search')));
});

test('WhatsApp webhook: verify, signature check, parent answered, unknown number becomes a lead', async () => {
  const cid = (await app.q(`SELECT id FROM centres WHERE name='Sunrise Tutorials'`)).rows[0].id;
  await app.q(`UPDATE centres SET wa_phone_number_id='1234567890' WHERE id=$1`, [cid]);
  const v = await fetch(`${app.base}/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42`);
  assert.equal(await v.text(), '42');
  assert.equal((await fetch(`${app.base}/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=42`)).status, 403);
  const parent = (await app.q(`SELECT p.whatsapp_no FROM parents p JOIN student_parents sp ON sp.parent_id=p.id JOIN students s ON s.id=sp.student_id WHERE s.name='Rahul Sharma'`)).rows[0];
  const send = async (from, text, id) => {
    const body = JSON.stringify({ entry: [{ changes: [{ value: { metadata: { phone_number_id: '1234567890' }, contacts: [{ profile: { name: 'Test Parent' } }], messages: [{ from: '91' + from, id, type: 'text', text: { body: text } }] } }] }] });
    const sig = 'sha256=' + createHmac('sha256', 'wa-secret').update(body).digest('hex');
    return fetch(`${app.base}/whatsapp/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig }, body });
  };
  assert.equal((await fetch(`${app.base}/whatsapp/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=bad' }, body: '{}' })).status, 401);
  assert.equal((await send(parent.whatsapp_no, 'Is there class on Monday?', 'wamid.1')).status, 200);
  await send(parent.whatsapp_no, 'Is there class on Monday?', 'wamid.1'); // duplicate delivery ignored
  await send('9988776655', 'Hi, do you have class 10 CBSE? I want to visit', 'wamid.2');
  await new Promise(r => setTimeout(r, 1500));
  const msgs = (await app.q(`SELECT direction, text, status FROM messages WHERE wa_message_id IN ('wamid.1','wamid.2') OR (phone IN ($1,'9988776655') AND direction='out' AND NOT simulated) ORDER BY created_at`, [parent.whatsapp_no])).rows;
  assert.equal(msgs.filter(m => m.direction === 'in').length, 2);
  assert.ok(msgs.some(m => m.direction === 'out' && /has class on Monday/.test(m.text)));
  const lead = (await app.q(`SELECT * FROM leads WHERE whatsapp_no='9988776655'`)).rows[0];
  assert.equal(lead.stage, 'Demo booked'); assert.match(lead.course, /^10th · CBSE$/, "uses the centre's own class name");
});

test('parents can reply STOP to withdraw consent and START to give it again', async () => {
  const o = app.client(); await o.loginOwner();
  const s = (await o.get('/state')).body; const pid = s.parents[2].id;
  const stop = (await o.post('/ai/parent-sim', { parent_id: pid, q: 'STOP' })).body;
  assert.match(stop.text, /unsubscribed/);
  const after = (await o.get('/state')).body;
  assert.ok(after.consents.filter(k => k.parent_id === pid).every(k => k.revoked_at), 'consent revoked');
  assert.equal((await o.post('/ai/parent-sim', { parent_id: pid, q: 'marks?' })).body.handover, true, 'no AI answers without consent');
  assert.match((await o.post('/ai/parent-sim', { parent_id: pid, q: 'start' })).body.text, /You will now get/);
  assert.ok((await o.get('/state')).body.consents.some(k => k.parent_id === pid && !k.revoked_at));
});
