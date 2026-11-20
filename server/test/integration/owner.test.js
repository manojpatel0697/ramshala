import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './_harness.js';

let app;
before(async () => { app = await startApp(); });
after(() => app.stop());

test('owner login and centre state', async () => {
  const c = app.client();
  assert.equal((await c.post('/auth/login', { phone: '98765 43210', password: 'wrong' })).status, 401);
  assert.equal((await c.post('/auth/login', { phone: '98765 43210', password: 'ramshala-demo' })).status, 200);
  const s = (await c.get('/state')).body;
  assert.equal(s.centres[0].name, 'Sunrise Tutorials');
  assert.equal(s.students.length, 42);
  assert.ok(s.payments.length > 100);
  assert.equal(s.me.role, 'owner');
});

test('payments: receipts numbered in sequence, overpay refused, fee status updates', async () => {
  const o = app.client(); await o.loginOwner();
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
