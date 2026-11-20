import { test } from 'node:test';
import assert from 'node:assert/strict';

test('OCR: Textract table response becomes review rows matched to students', async () => {
  const { rowsFromTextract, reviewFromRows } = await import('../../src/services/ocr.js');
  const W = (id, t, c = 99) => ({ Id: id, BlockType: 'WORD', Text: t, Confidence: c });
  const cell = (id, r, c, words) => ({ Id: id, BlockType: 'CELL', RowIndex: r, ColumnIndex: c, Relationships: [{ Type: 'CHILD', Ids: words }] });
  const blocks = [
    { Id: 'l1', BlockType: 'LINE', Text: 'Test: Weekly Test 4' }, { Id: 'l2', BlockType: 'LINE', Text: 'Out of: 25' },
    W('w1', 'Roll'), W('w2', 'Name'), W('w3', 'Marks'), W('w4', '1'), W('w5', 'Rahul'), W('w6', 'Sharma'), W('w7', '22'), W('w8', '2'), W('w9', 'Prya'), W('w10', '1', 60), W('w11', '8', 60),
    cell('c1', 1, 1, ['w1']), cell('c2', 1, 2, ['w2']), cell('c3', 1, 3, ['w3']), cell('c4', 2, 1, ['w4']), cell('c5', 2, 2, ['w5', 'w6']), cell('c6', 2, 3, ['w7']), cell('c7', 3, 1, ['w8']), cell('c8', 3, 2, ['w9']), cell('c9', 3, 3, ['w10', 'w11']),
    { Id: 't1', BlockType: 'TABLE', Relationships: [{ Type: 'CHILD', Ids: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9'] }] },
  ];
  const parsed = rowsFromTextract({ Blocks: blocks });
  assert.equal(parsed.max, 25); assert.equal(parsed.testName, 'Weekly Test 4');
  assert.deepEqual(parsed.rows.map(r => [r.name, r.score]), [['Rahul Sharma', 22], ['Prya', 18]]);
  const review = reviewFromRows(parsed, [{ id: 'a', name: 'Rahul Sharma' }, { id: 'b', name: 'Priya Nair' }], 'B');
  assert.equal(review.rows[0].sid, 'a'); assert.equal(review.rows[0].status, 'ok');
  assert.equal(review.rows[1].sid, 'b'); assert.equal(review.rows[1].status, 'unsure', 'low confidence → teacher checks');
});
