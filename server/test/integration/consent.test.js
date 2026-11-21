// Parents are asked for consent on WhatsApp first; YES turns alerts on, NO goes to the owner, who can ask again.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './_harness.js';

let app;
before(async () => { app = await startApp({ seed: false }); });
after(() => app.stop());

test('consent by WhatsApp: ask on admission, NO reaches the owner, ask again, YES turns alerts on', async () => {
  const o = app.client();
  await o.post('/auth/signup', { agree: true, centreName: 'Vidya Classes', city: 'Mysuru', ownerName: 'Uma', phone: '9300000000', password: 'vidya-pass-1' });
  await o.post('/classes', { name: '7th' });
  await o.put('/centre/whatsapp', { phone_number_id: '30000001', token: 'test-token' });
  const cid = (await o.get('/state')).body.centres[0].id;
  await app.admin('/centres/' + cid, { method: 'PATCH', body: JSON.stringify({ plan: 'starter', sub_status: 'active' }) });

  // Added without in-person consent → the parent gets the YES/NO request at once.
  const add = (await o.post('/students', { name: 'Arya S', cls: '7th', parentName: 'Mrs S', whatsapp: '9300000001' })).body;
  assert.equal(add.consentAsk.sent, 1, JSON.stringify(add));
  // Ticked "agreed in person" → no message, already agreed.
  const add2 = (await o.post('/students', { name: 'Dev P', cls: '7th', parentName: 'Mr P', whatsapp: '9300000002', consent: true })).body;
  assert.equal(add2.consentAsk, null);
  let S = (await o.get('/state')).body;
  const mrsS = () => S.parents.find(p => p.name === 'Mrs S');
  assert.equal(mrsS().consent_status, 'asked'); assert.equal(mrsS().consent_asks, 1);
  assert.equal(S.parents.find(p => p.name === 'Mr P').consent_status, 'yes');
  const req = S.messages.find(m => m.template === 'alert_consent');
  assert.match(req.text, /Hello from Vidya Classes! .*Arya's attendance.*Reply YES to agree, or NO/);

  // Asking again within 24 h is refused (protects the centre's number from being reported).
  const again = (await o.post('/parents/ask-consent', { ids: [mrsS().id] })).body;
  assert.equal(again.sent, 0); assert.match(again.alertText, /asked in the last 24 hours/);

  // Parent says NO → no alerts, and the owner sees it as a message to handle.
  const no = (await o.post('/ai/parent-sim', { parent_id: mrsS().id, q: 'No' })).body;
  assert.match(no.text, /will not send you automatic WhatsApp messages/); assert.equal(no.handover, true);
  S = (await o.get('/state')).body;
  assert.equal(mrsS().consent_status, 'no');
  assert.ok(S.messages.some(m => m.direction === 'in' && m.text === 'No' && m.handover && !m.resolved), 'owner sees the NO');
  assert.equal((await o.post('/notices', { title: 'Holiday', text: 'Closed Monday', send: true })).body.alerts.sent, 1, 'only Mr P');

  // A day later the owner asks again (bulk: everyone who hasn't agreed); the parent replies "haan".
  await app.q(`UPDATE parents SET consent_asked_at = now() - interval '25 hours' WHERE centre_id=$1`, [cid]);
  const bulk = (await o.post('/parents/ask-consent', {})).body;
  assert.equal(bulk.sent, 1);
  const yes = (await o.post('/ai/parent-sim', { parent_id: mrsS().id, q: 'Haan' })).body;
  assert.match(yes.text, /You will now get attendance, marks/);
  S = (await o.get('/state')).body;
  assert.equal(mrsS().consent_status, 'yes'); assert.equal(mrsS().consent_asks, 2);
  assert.equal((await o.post('/notices', { title: 'PTM', text: 'Saturday 10 am', send: true })).body.alerts.sent, 2, 'both parents now');

  // STOP withdraws; after 3 asks the app says to call instead.
  await o.post('/ai/parent-sim', { parent_id: mrsS().id, q: 'STOP' });
  await app.q(`UPDATE parents SET consent_asks=3, consent_asked_at = now() - interval '3 days' WHERE name='Mrs S' AND centre_id=$1`, [cid]);
  const third = (await o.post('/parents/ask-consent', { ids: [mrsS().id] })).body;
  assert.equal(third.sent, 0); assert.match(third.alertText, /3 times — please call them/);
});
