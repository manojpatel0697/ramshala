// Parents pay fees by UPI straight to the centre; the owner confirms and the receipt goes out on WhatsApp.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startApp } from './_harness.js';

let app, o, cid, S;
before(async () => {
  app = await startApp({ seed: false, env: { OCR_PROVIDER: 'paddle', PUBLIC_URL: 'https://app.test' } });
  o = app.client();
  await o.post('/auth/signup', { agree: true, centreName: 'Vidya Classes', city: 'Mysuru', ownerName: 'Uma', phone: '9400000000', password: 'vidya-pass-1' });
  await o.post('/classes', { name: '7th' });
  await o.put('/fee-plans', { cls: '7th', amount: 1500 });
  await o.put('/centre/whatsapp', { phone_number_id: '40000001', token: 'test-token' });
  await o.post('/students', { name: 'Arya S', cls: '7th', parentName: 'Mrs S', whatsapp: '9400000001', consent: true });
  await o.post('/students', { name: 'Dev P', cls: '7th', parentName: 'Mr P', whatsapp: '9400000002', consent: true });
  cid = (await o.get('/state')).body.centres[0].id;
  await app.admin('/centres/' + cid, { method: 'PATCH', body: JSON.stringify({ plan: 'starter', sub_status: 'active' }) });
});
after(() => app.stop());
const state = async () => (S = (await o.get('/state')).body);
const pid = name => S.parents.find(p => p.name === name).id;

test('owner sets a UPI ID; fee reminders carry a pay link', async () => {
  assert.equal((await o.patch('/centre', { upi_id: 'not a vpa' })).status, 400);
  assert.equal((await o.patch('/centre', { upi_id: 'vidyaclasses@okaxis', upi_name: 'Vidya Classes' })).status, 200);
  assert.equal((await o.post('/fees/remind', {})).body.alerts.sent, 2);
  await state();
  const msg = S.messages.find(m => m.template === 'alert_fee');
  assert.match(msg.text, /Pay by UPI here: https:\/\/app\.test\/pay\/[\w-]+ and send the payment screenshot/);
});

test('pay page: exact amount, UPI app button, QR; parent enters the UPI reference', async () => {
  const link = S.messages.find(m => m.template === 'alert_fee' && m.parent_id === pid('Mrs S')).text.match(/\/pay\/([\w-]+)/)[0];
  const root = app.base.replace('/api', '');
  const page = await fetch(root + link);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /₹1,500/); assert.match(html, /upi:\/\/pay\?pa=vidyaclasses%40okaxis&amp;pn=Vidya\+Classes&amp;am=1500&amp;cu=INR/);
  assert.match(html, /<svg/, 'QR code'); assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
  assert.equal((await fetch(root + '/pay/not-a-real-token-123')).status, 404);
  const post = ref => fetch(root + link, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'ref=' + ref });
  assert.equal((await post('123')).status, 400);
  assert.equal((await post('412345678901')).status, 200);
  assert.equal((await post('412345678901')).status, 200, 'same reference twice → still one claim');
  await state();
  assert.equal(S.pay_claims.length, 1);
  assert.deepEqual([S.pay_claims[0].amount, S.pay_claims[0].ref, S.pay_claims[0].source], [1500, '412345678901', 'pay_page']);
});

test('owner confirms → numbered receipt, receipt on WhatsApp, fee paid; the link then says paid', async () => {
  const c = S.pay_claims[0];
  const r = (await o.post(`/payments/claims/${c.id}/confirm`, {})).body;
  assert.match(r.receipt_no, /\/0001$/); assert.match(r.alertText, /WhatsApp sent to 1 parent/);
  await state();
  assert.equal(S.pay_claims.length, 0);
  assert.ok(S.payments.some(p => p.txn_ref === '412345678901' && p.method === 'UPI' && p.amount === 1500));
  assert.match(S.messages.find(m => m.template === 'alert_receipt').text, /Payment received by Vidya Classes: ₹1,500 for Arya \(.+\)\. Receipt number .+0001/);
  const link = S.messages.find(m => m.template === 'alert_fee' && m.parent_id === pid('Mrs S')).text.match(/\/pay\/([\w-]+)/)[0];
  assert.match(await (await fetch(app.base.replace('/api', '') + link)).text(), /fully paid/);
});

test('payment screenshot on WhatsApp is read on our server and queued for the owner', { timeout: 120000 }, async () => {
  const { handlePaymentProof } = await import('../../src/services/conversation.js');
  const centre = (await app.q('SELECT * FROM centres WHERE id=$1', [cid])).rows[0];
  const out = await handlePaymentProof(centre, '9400000002', { bytes: readFileSync(new URL('../fixtures/upi-screenshot.jpg', import.meta.url)) });
  assert.match(out.text, /payment of ₹1,500 \(UPI ref 432198765432\)/);
  await state();
  const c = S.pay_claims[0];
  assert.deepEqual([c.amount, c.ref, c.source, c.has_image], [1500, '432198765432', 'screenshot', true]);
  assert.equal((await o.get(`/payments/claims/${c.id}/image`)).status, 200);
  // Same screenshot again → not a second claim.
  assert.match((await handlePaymentProof(centre, '9400000002', { bytes: readFileSync(new URL('../fixtures/upi-screenshot.jpg', import.meta.url)) })).text, /already have this payment/);
  assert.equal((await o.post(`/payments/claims/${c.id}/reject`, {})).status, 200);
});

test('a WhatsApp message with the UPI reference also becomes a claim; references cannot be reused', async () => {
  const r = (await o.post('/ai/parent-sim', { parent_id: pid('Mr P'), q: 'Paid the fee, UTR 555512345678' })).body;
  assert.match(r.text, /sent your payment .*555512345678/);
  await state();
  const c = S.pay_claims.find(x => x.ref === '555512345678');
  assert.equal(c.source, 'message'); assert.equal(c.amount, 1500, 'amount taken from the pending fee');
  assert.equal((await o.post(`/payments/claims/${c.id}/confirm`, { ref: '412345678901' })).status, 400, 'reference already on a receipt');
  assert.equal((await o.post(`/payments/claims/${c.id}/confirm`, {})).status, 200);
});
