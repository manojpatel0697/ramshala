import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseProof, upiUri, VPA } from '../../src/services/payments.js';

test('payment proof: amount and 12-digit UPI reference from screenshot text or a message', () => {
  assert.deepEqual(parseProof('9:41\n天1,500\nPaid to Vidya Classes\nUPI transaction ID\n432198765432'), { amount: 1500, ref: '432198765432' }, 'reader misread ₹');
  assert.deepEqual(parseProof('₹ 3,500.00 paid successfully. UTR: 412345678901'), { amount: 3500, ref: '412345678901' });
  assert.deepEqual(parseProof('Paid the fee, UTR 555512345678'), { amount: null, ref: '555512345678' }, 'reference is not an amount');
  assert.deepEqual(parseProof('Rs.2500 sent'), { amount: 2500, ref: '' });
  assert.deepEqual(parseProof('hello'), { amount: null, ref: '' });
});

test('UPI link and UPI ID check', () => {
  assert.equal(upiUri({ vpa: 'abc@okaxis', name: 'Sunrise Tutorials', amount: 1500, note: 'Rahul Nov 2026 fee' }), 'upi://pay?pa=abc%40okaxis&pn=Sunrise+Tutorials&am=1500&cu=INR&tn=Rahul+Nov+2026+fee');
  assert.ok(VPA.test('sunrise.tutorials@okhdfcbank') && VPA.test('9876543210@ybl'));
  assert.ok(!VPA.test('not a vpa') && !VPA.test('abc@') && !VPA.test('@okaxis'));
});
