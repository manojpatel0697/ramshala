import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createBrain, chunkText, fuzzy, toks, wordsToNum, lev } from '../../src/services/brain.js';

const T = '2026-11-21'; // a Saturday
function centre(over = {}) {
  const S = {
    classes: [{ name: '10th', section: 'A', label: '10th A' }, { name: '10th', section: 'B', label: '10th B' }, { name: 'Tally Prime', section: '', label: 'Tally Prime' }],
    batches: [
      { id: 'b1', cls: '10th A', subject: 'Maths', teacher_id: 't1', days: [1, 3, 5], time: '5:00 – 6:00 PM' },
      { id: 'b2', cls: '10th B', subject: 'Maths', teacher_id: 't1', days: [2, 4], time: '6:00 – 7:00 PM' },
      { id: 'b3', cls: 'Tally Prime', subject: 'Weekend batch', teacher_id: 't2', days: [0, 6], time: '8:00 – 9:30 AM' },
    ],
    students: [
      { id: 's1', name: 'Rahul Sharma', cls: '10th A', status: 'active' }, { id: 's2', name: 'Priya Nair', cls: '10th A', status: 'active' },
      { id: 's3', name: 'Arjun Rao', cls: '10th A', status: 'active' }, { id: 's4', name: 'Ramya K', cls: 'Tally Prime', status: 'active' },
    ],
    student_parents: [{ student_id: 's1', parent_id: 'p1' }, { student_id: 's4', parent_id: 'p4' }],
    exams: [{ id: 'e1', batch_id: 'b1', name: 'Unit Test 1', max_marks: 50, date: '2026-11-01' }, { id: 'e2', batch_id: 'b1', name: 'Unit Test 2', max_marks: 50, date: '2026-11-14' }],
    marks: [{ exam_id: 'e1', student_id: 's1', score: 45 }, { exam_id: 'e2', student_id: 's1', score: 30 }, { exam_id: 'e2', student_id: 's2', score: 40 }],
    attendance: [], fee_dues: [{ id: 'd1', student_id: 's1', period: 'Nov 2026', due_date: '2026-11-10', amount: 3000, note: '' }, { id: 'd4', student_id: 's4', period: 'Nov 2026', due_date: '2026-11-21', amount: 3000, note: 'Instalment 1 of 3' }],
    payments: [{ due_id: 'd1', amount: 1000, method: 'UPI', paid_at: '2026-11-05', receipt_no: 'SR/26-27/0001' }],
    leads: [], notices: [{ title: 'Holiday', text: 'Closed Monday', target: 'all', date: '2026-11-20' }],
    knowledge_docs: [{ id: 'k1', title: 'Timings' }], knowledge_chunks: [{ id: 'c1', doc_id: 'k1', text: 'The centre is open Monday to Saturday from 10 AM to 9 PM. Sunday is a holiday.' }],
    ...over,
  };
  return { S, brain: createBrain(S, { today: T, centreName: 'Test Centre', kind: over.kind }) };
}

describe('text helpers', () => {
  test('toks drops stop words and stems', () => assert.deepEqual(toks('What are the marks of Rahul?'), ['mark', 'rahul']));
  test('wordsToNum handles compound numbers', () => assert.equal(wordsToNum('forty two out of fifty'), '42 out of 50'));
  test('lev distance', () => { assert.equal(lev('priya', 'prya'), 1); assert.equal(lev('', 'abc'), 3); });
  test('chunkText splits long text on sentences, keeps short text whole', () => {
    assert.deepEqual(chunkText('One. Two.'), ['One. Two.']);
    const long = Array.from({ length: 30 }, (_, i) => `Sentence number ${i} is here.`).join(' ');
    const parts = chunkText(long); assert.ok(parts.length > 1); assert.ok(parts.every(p => p.length <= 360));
  });
  test('fuzzy: exact, typo (unsure), unknown', () => {
    const pool = [{ id: 1, name: 'Priya Nair' }, { id: 2, name: 'Rahul Sharma' }];
    assert.equal(fuzzy('Rahul', pool).status, 'ok');
    assert.equal(fuzzy('Prya', pool).s.id, 1);
    assert.equal(fuzzy('Zzz', pool).status, 'nomatch');
  });
});

describe('classes the owner named', () => {
  const { brain } = centre();
  test('exact class + section', () => assert.deepEqual(brain.classesIn('10th A maths'), ['10th A']));
  test('ordinal and "class" wording', () => assert.deepEqual(brain.classesIn('class 10 section b'), ['10th B']));
  test('bare class name returns all sections', () => assert.deepEqual(brain.classesIn('10th std').sort(), ['10th A', '10th B']));
  test('course names', () => assert.deepEqual(brain.classesIn('tally prime weekend'), ['Tally Prime']));
  test('numbers in marks are not mistaken for classes', () => assert.deepEqual(brain.classesIn('Rahul 10, Priya 12'), []));
});

describe('owner AI', () => {
  const { brain } = centre();
  test('unrelated questions are refused', () => assert.match(brain.askOwner('who won the cricket match').text, /doesn't look related/));
  test('unpaid fees', () => assert.match(brain.askOwner("who hasn't paid fees").text, /Rahul Sharma .*₹2,000 balance \(part paid\)/));
  test('average for a named class', () => assert.match(brain.askOwner('average of 10th A maths').text, /Unit Test 2.*70% average \(previous 90%\)/));
  test('falls back to knowledge search', () => assert.match(brain.askOwner('what are the timings of the centre').text, /Monday to Saturday/));
});

describe('parent / learner AI', () => {
  const { brain } = centre();
  test('answers only about own child', () => assert.match(brain.askParent('p1', 'what did Priya score?').text, /For privacy/));
  test('own child marks', () => assert.match(brain.askParent('p1', 'marks?').text, /Rahul Sharma — latest marks/));
  test('fee with instalment wording', () => assert.match(brain.askParent('p4', 'how much fee is pending').text, /Instalment 1 of 3 \(Nov 2026\) for Ramya K: ₹3,000 pending/));
  test('weekend batch answers Sunday', () => assert.match(brain.askParent('p4', 'is there class on sunday').text, /Yes, Ramya has class on Sunday/));
  test('unsure → handed to owner', () => assert.equal(brain.askParent('p1', 'can I get a transport facility?').handover, true));
  test('starter menu', () => { assert.match(brain.menuParent('p1', 'hi').text, /Reply with a number/); assert.match(brain.menuParent('p1', '2').text, /pending/); });
  test('enquiry wording by institute type', () => {
    assert.match(centre().brain.askNew('hello', { course: 'Not shared yet', stage: 'New' }).text, /class and board/);
    assert.match(centre({ kind: 'computer' }).brain.askNew('hello', { course: 'Not shared yet', stage: 'New' }).text, /Which course/);
  });
  test('enquiry picks up the course and visit request', () => {
    const r = centre({ kind: 'computer' }).brain.askNew('I want to join Tally Prime, can I visit?', { course: 'Not shared yet', stage: 'New' });
    assert.equal(r.lead.course, 'Tally Prime'); assert.equal(r.lead.stage, 'Demo booked');
  });
});

describe('voice marks parser', () => {
  const { brain } = centre();
  test('batch, test name, out of, marks and absentees', () => {
    const p = brain.parseVoice('10th A maths unit test 3 out of fifty. Rahul 42, Prya thirty eight. Absent Arjun', 't1');
    assert.equal(p.batch_id, 'b1'); assert.equal(p.max, 50); assert.equal(p.name, 'Unit Test 3');
    assert.deepEqual(p.rows.map(r => [r.kind, r.sid, r.score ?? null]), [['mark', 's1', 42], ['mark', 's2', 38], ['absent', 's3', null]]);
  });
  test('score above "out of" is flagged', () => assert.equal(brain.parseVoice('10th A maths out of 25. Rahul 40', 't1').rows[0].status, 'nomatch'));
  test('unknown batch is reported', () => assert.ok(brain.parseVoice('Rahul 40', 't1').errors.length));
  test('teacher with one batch need not say it', () => assert.equal(brain.parseVoice('Ramya 20 out of 25', 't2').batch_id, 'b3'));
});

describe('owner AI intents', () => {
  const { brain } = centre({ attendance: [
    { student_id: 's1', batch_id: 'b1', date: '2026-11-21', status: 'A' }, { student_id: 's2', batch_id: 'b1', date: '2026-11-21', status: 'P' },
    { student_id: 's1', batch_id: 'b1', date: '2026-11-18', status: 'A' }, { student_id: 's1', batch_id: 'b1', date: '2026-11-16', status: 'A' }],
    leads: [{ name: 'Mrs. K', course: 'Class 9', stage: 'New', next_followup: '2026-11-22' }],
    students: [{ id: 's1', name: 'Rahul Sharma', cls: '10th A', status: 'active', dob: '2011-11-23' }, { id: 's2', name: 'Priya Nair', cls: '10th A', status: 'active' }, { id: 's4', name: 'Ramya K', cls: 'Tally Prime', status: 'active' }],
    exams: [{ id: 'e1', batch_id: 'b1', name: 'Unit Test 1', max_marks: 50, date: '2026-11-01' }, { id: 'e2', batch_id: 'b1', name: 'Unit Test 2', max_marks: 50, date: '2026-11-14' }, { id: 'e3', batch_id: 'b1', name: 'Unit Test 3', max_marks: 50, date: '2026-11-25' }] });
  const cases = [
    ['who was absent 3 or more days', /Rahul Sharma .*3 days/], ['who is at risk', /Rahul Sharma.*90% → 60%/], ['attendance today', /1 present, 1 absent/],
    ['how many students', /3 active students/], ['any upcoming tests', /Unit Test 3/], ['birthdays this month', /Rahul Sharma/],
    ['how much fee collected this month', /Collected this month.*₹1,000/], ['show enquiries', /Mrs\. K/], ['draft a holiday notice', /Dear Parents/],
    ['Rahul attendance', /present 0 of 3/], ['Rahul fee', /Nov 2026 fee ₹3,000 — partial/],
  ];
  for (const [q, re] of cases) test(q, () => assert.match(brain.askOwner(q).text, re));
});
