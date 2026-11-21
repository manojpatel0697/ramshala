import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { linesFromBoxes, rowsFromLines, reviewFromRows, readSheet, tiltOf } from '../../src/services/ocr.js';

const box = (text, x, y, w = 80, h = 30, mean = 0.99) => ({ text, mean, box: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] });

test('OCR: text boxes become rows, read left to right', () => {
  const lines = linesFromBoxes([box('22', 700, 102), box('Rahul Sharma', 150, 100, 300), box('1', 60, 101, 20), box('Out of 25', 60, 20, 200), box('Prya', 150, 160), box('18', 700, 158, 40, 30, 0.6), box('2', 60, 161, 20)]);
  assert.deepEqual(lines.map(l => l.text), ['Out of 25', '1 Rahul Sharma 22', '2 Prya 18']);
  const parsed = rowsFromLines(lines);
  assert.equal(parsed.max, 25);
  assert.deepEqual(parsed.rows.map(r => [r.name, r.score]), [['Rahul Sharma', 22], ['Prya', 18]]);
  const review = reviewFromRows(parsed, [{ id: 'a', name: 'Rahul Sharma' }, { id: 'b', name: 'Priya Nair' }], 'B');
  assert.equal(review.rows[0].sid, 'a'); assert.equal(review.rows[0].status, 'ok');
  assert.equal(review.rows[1].sid, 'b'); assert.equal(review.rows[1].status, 'unsure', 'low confidence → teacher checks');
});

test('OCR: real photo — tilted, blurred, noisy 25-row sheet is read on our own server', { timeout: 120000 }, async () => {
  const img = readFileSync(new URL('../fixtures/marks-sheet-tilted.jpg', import.meta.url));
  const truth = JSON.parse(readFileSync(new URL('../fixtures/marks-sheet-tilted.json', import.meta.url), 'utf8')).filter(([, m]) => m !== 'AB');
  assert.ok(Math.abs(Math.abs(await tiltOf(img)) - 6) <= 1, 'tilt found');
  const { rows, max } = await readSheet(img);
  assert.equal(max, 50);
  const right = truth.filter(([n, m]) => rows.some(r => r.name.toLowerCase().startsWith(n.toLowerCase()) && r.score === +m)).length;
  assert.ok(right / truth.length >= 0.9, `read ${right}/${truth.length} rows right`);
});
