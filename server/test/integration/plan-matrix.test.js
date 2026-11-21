// Every plan, end to end: what the owner can do, what the teacher can do, and what parents receive.
// One fresh centre per plan, WhatsApp connected in dry-run mode (nothing leaves the machine).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './_harness.js';

let app;
before(async () => { app = await startApp({ seed: false }); });
after(() => app.stop());

// What each plan must allow (true) or refuse with 402 (false).
const EXPECT = {
  starter: { enquiries: false, knowledge: false, ownerAi: false, ocr: false, parentAi: false, reports: false, atRisk: false },
  plus: { enquiries: true, knowledge: true, ownerAi: false, ocr: false, parentAi: true, reports: true, atRisk: false },
  growth: { enquiries: true, knowledge: true, ownerAi: true, ocr: true, parentAi: true, reports: true, atRisk: true },
  pro: { enquiries: true, knowledge: true, ownerAi: true, ocr: true, parentAi: true, reports: true, atRisk: true },
};
const LIMITS = { starter: [50, 2, 300], plus: [100, 4, 800], growth: [250, 10, 2000], pro: [500, null, 5000] };

let n = 0;
async function centreOn(plan) {
  n++;
  const ph = d => `9${String(n).padStart(2, '0')}000${d}`;
  const o = app.client();
  assert.equal((await o.post('/auth/signup', { agree: true, centreName: `${plan} Academy`, city: 'Bengaluru', ownerName: 'Owner', phone: ph('0000'), password: 'owner-pass-1' })).status, 201);
  await o.post('/classes', { name: '8th' });
  const t = (await o.post('/teachers', { name: 'Teacher', phone: ph('1111') })).body;
  const tid = (await o.get('/state')).body.users.find(u => u.role === 'teacher').id;
  await o.post('/batches', { cls: '8th', subject: 'Maths', teacher_id: tid, days: [1, 2, 3, 4, 5, 6], time: '5:00 – 6:00 PM' });
  await o.put('/fee-plans', { cls: '8th', amount: 1500 });
  assert.equal((await o.post('/students', { name: 'Asha Rao', cls: '8th', parentName: 'Mrs Rao', whatsapp: ph('2222'), consent: true })).status, 201);
  assert.equal((await o.post('/students', { name: 'Bala K', cls: '8th', parentName: 'Mr K', whatsapp: ph('3333'), consent: true })).status, 201);
  assert.equal((await o.post('/students', { name: 'Chetan M', cls: '8th', parentName: 'Mr M', whatsapp: ph('4444'), consent: false })).status, 201, 'no consent → no alerts');
  await o.patch('/centre', { marks_daily: false }); // marks sent straight away here; the 7 pm update has its own test
  assert.equal((await o.put('/centre/whatsapp', { phone_number_id: '10000000' + n, token: 'test-token', waba_id: '20000000' + n })).status, 200);
  const s = (await o.get('/state')).body;
  const cid = s.centres[0].id;
  assert.equal((await app.admin('/centres/' + cid, { method: 'PATCH', body: JSON.stringify({ plan, sub_status: 'active' }) })).status, 200);
  const tc = app.client();
  await tc.post('/auth/login', { phone: ph('1111'), password: t.tempPassword });
  await tc.post('/auth/password', { current: t.tempPassword, next: 'teacher-pass-1' });
  return { o, tc, cid, s: (await o.get('/state')).body };
}

for (const plan of Object.keys(EXPECT)) {
  test(`${plan} plan: owner, teacher and parents`, async () => {
    const E = EXPECT[plan]; const { o, tc, s } = await centreOn(plan);
    const st = s.sub;
    // Limits the owner sees in Settings match the plan.
    assert.equal(st.status, 'active');
    assert.deepEqual([st.limits.students, st.limits.teachers, st.limits.meters.find(m => m.kind === 'alerts').limit], LIMITS[plan]);
    assert.equal(st.features.includes('reports'), E.reports);
    assert.equal(st.features.includes('at_risk'), E.atRisk);

    // Owner basics work on every plan.
    assert.equal((await o.post('/fees/generate', { period: 'Nov 2026' })).status, 200);
    const due = (await o.get('/state')).body.fee_dues.find(d => d.amount === 1500);
    assert.equal((await o.post('/payments', { due_id: due.id, amount: 500, method: 'UPI' })).status, 201, 'part payment');
    assert.equal((await o.post('/exams', { batch_id: s.batches[0].id, name: 'Unit test', date: '2030-01-10', max_marks: 25 })).status, 201);

    // Notice → WhatsApp to the 2 consenting parents (not the third).
    const nt = (await o.post('/notices', { title: 'Holiday', text: 'Closed on Monday.\nSee you Tuesday.', send: true })).body;
    assert.equal(nt.alerts.sent, 2, JSON.stringify(nt)); assert.match(nt.alertText, /2 parents/);

    // Fee reminders: everyone with a balance whose parent consented (Asha part-paid, Bala unpaid).
    const fr = (await o.post('/fees/remind', {})).body;
    assert.equal(fr.alerts.sent, 2, JSON.stringify(fr));
    assert.equal((await o.post('/fees/remind', {})).body.alerts.sent, 0, 'not again within 3 days');

    // Plan-gated owner features.
    const code = r => r.status === 402 ? false : (assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.body)}`), true);
    assert.equal(code(await o.post('/leads', { name: 'Walk-in', whatsapp: '9123400000', course: '8th' })), E.enquiries, 'enquiries');
    assert.equal(code(await o.post('/knowledge', { title: 'Rules', text: 'Bring your notebook to every class. Tests are on Saturdays.' })), E.knowledge, 'knowledge');
    assert.equal(code(await o.post('/ai/owner', { q: 'who has not paid fees' })), E.ownerAi, 'owner AI');

    // Teacher: typed marks + absence on every plan; photo only from Growth.
    const kids = s.students; const asha = kids.find(k => k.name === 'Asha Rao'); const bala = kids.find(k => k.name === 'Bala K');
    assert.equal((await tc.post('/voice/parse', { text: '8th maths test out of 20. Asha 15' })).status, 200);
    const ocr = await tc.post('/ocr', {});
    assert.equal(ocr.status !== 402, E.ocr, `ocr ${ocr.status}`);
    const cm = (await tc.post('/marks/commit', { batch_id: s.batches[0].id, name: 'Weekly test', max: 20, source: 'typed', hasAbsent: true,
      rows: [{ kind: 'mark', sid: asha.id, score: 15 }, { kind: 'absent', sid: bala.id }] })).body;
    assert.equal(cm.ok, true);
    assert.equal(cm.alerts.sent, 2, 'Asha marks + Bala absent: ' + JSON.stringify(cm));

    // What the parents actually received.
    const S2 = (await o.get('/state')).body; const pidOf = nm => S2.parents.find(p => p.name === nm).id;
    const out = S2.messages.filter(m => m.direction === 'out' && m.template.startsWith('alert_'));
    const rao = out.filter(m => m.parent_id === pidOf('Mrs Rao')).map(m => m.template).sort();
    assert.deepEqual(rao, ['alert_fee', 'alert_marks', 'alert_notice']);
    assert.ok(out.some(m => m.template === 'alert_absent' && /Bala was marked absent for 8th · Maths/.test(m.text)));
    assert.ok(out.some(m => m.template === 'alert_marks' && /Asha scored 15 \/ 20 in Weekly test \(Maths\)/.test(m.text)));
    assert.ok(!out.some(m => m.parent_id === pidOf('Mr M') && m.template !== 'alert_consent'), 'only the consent request until the parent agrees');
    assert.equal((await o.get('/state')).body.sub.usage.alerts, 6);

    // Parent asking on WhatsApp: menu on Starter, AI from Plus.
    const pid = (await o.get('/state')).body.parents.find(p => p.name === 'Mrs Rao').id;
    const a = (await o.post('/ai/parent-sim', { parent_id: pid, q: 'How did Asha do in maths?' })).body;
    if (E.parentAi) assert.doesNotMatch(a.text, /Reply with a number/); else assert.match(a.text, /Reply with a number/);
  });
}

test('alerts stop at the monthly limit and can be switched off', async () => {
  const { o, tc, cid, s } = await centreOn('starter');
  await app.q(`INSERT INTO ai_usage(centre_id,month,kind,count) VALUES ($1,to_char(now() AT TIME ZONE 'Asia/Kolkata','YYYY-MM'),'alerts',299)`, [cid]);
  const nt = (await o.post('/notices', { title: 'PTM', text: 'Meeting on Saturday', send: true })).body;
  assert.deepEqual([nt.alerts.sent, nt.alerts.overLimit], [1, 1]);
  assert.match(nt.alertText, /limit is used up/);
  // An add-on raises the limit.
  await app.admin('/centres/' + cid, { method: 'PATCH', body: JSON.stringify({ addons: { alerts: 1000 } }) });
  assert.equal((await o.post('/notices', { title: 'PTM 2', text: 'Meeting moved', send: true })).body.alerts.sent, 2);
  // Owner turns off absence + marks alerts.
  assert.equal((await o.patch('/centre', { alert_absent: false, alert_marks: false })).status, 200);
  const k = s.students.find(x => x.name === 'Bala K');
  const cm = (await tc.post('/marks/commit', { batch_id: s.batches[0].id, source: 'tap', hasAbsent: true, rows: [{ kind: 'absent', sid: k.id }] })).body;
  assert.equal(cm.alerts.sent, 0);
});

test('alert templates are submitted to Meta; replies inside 24 h use free text', async () => {
  const { o, s } = await centreOn('plus');
  const r = (await o.post('/centre/whatsapp/templates', {})).body;
  assert.deepEqual([...new Set(r.templates.map(x => x.name))].sort(), ['ramshala_absent', 'ramshala_consent', 'ramshala_daily', 'ramshala_fee_due', 'ramshala_marks', 'ramshala_notice', 'ramshala_receipt']);
  assert.equal(r.templates.length, 21, '7 templates × English, Kannada, Hindi');
  // Mrs Rao messaged the centre an hour ago → her alert goes as free text in the open window.
  const p = (await o.get('/state')).body.parents.find(x => x.name === 'Mrs Rao');
  await app.q(`INSERT INTO messages(centre_id,parent_id,phone,direction,status,text,created_at) VALUES ($1,$2,$3,'in','received','hi',now() - interval '1 hour')`, [s.centres[0].id, p.id, p.whatsapp_no.replace(/\D/g, '')]);
  await o.post('/notices', { title: 'Exam', text: 'Exam on Friday', send: true });
  const out = (await o.get('/state')).body.messages.filter(m => m.template === 'alert_notice');
  assert.ok(out.some(m => m.trace.some(t => /free reply window/.test(t[0]))), JSON.stringify(out.map(m => m.trace)));
});

test('Starter: knowledge, enquiries and photo are refused with an upgrade message', async () => {
  const { o, tc } = await centreOn('starter');
  const r = await o.post('/leads', { name: 'X', whatsapp: '9123400001', course: '8th' });
  assert.equal(r.status, 402); assert.match(r.body.error, /Plus plan and above/);
  assert.match((await tc.post('/ocr', {})).body.error, /Growth plan and above/);
});
