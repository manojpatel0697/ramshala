// "Ten centres doing the same thing at the same moment" — a realistic peak, not a synthetic hammer.
// Each centre: owner + teacher, 60 students with consenting parents, WhatsApp connected.
// Then all ten at once: post a notice to every parent, save marks + attendance, upload a marks-sheet photo,
// send fee reminders, 20 parents ask a question each, and owners open the dashboard.
//   BASE_URL=http://localhost:8095 ADMIN_TOKEN=... node tests/load/ten-centres.js
import { readFileSync } from 'node:fs';

const BASE = process.env.BASE_URL || 'http://localhost:8095';
const ADMIN = { authorization: 'Bearer ' + (process.env.ADMIN_TOKEN || 'test-admin'), 'content-type': 'application/json' };
const CENTRES = +(process.env.CENTRES || 10), STUDENTS = +(process.env.STUDENTS || 60);
const photo = readFileSync(new URL('../../server/test/fixtures/marks-sheet-tilted.jpg', import.meta.url));

function client(ip) {
  let cookie = '';
  return async (method, path, body, form) => {
    const r = await fetch(BASE + '/api' + path, { method, headers: { ...(form ? {} : { 'content-type': 'application/json' }), cookie, 'x-forwarded-for': ip }, body: form || (body === undefined ? undefined : JSON.stringify(body)) });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${j.error || ''}`);
    return j;
  };
}
const timed = async fn => { const t = Date.now(); try { await fn(); return { ms: Date.now() - t, ok: true }; } catch (e) { return { ms: Date.now() - t, ok: false, err: e.message }; } };
const report = (name, rs) => {
  const ms = rs.map(r => r.ms).sort((a, b) => a - b); const bad = rs.filter(r => !r.ok);
  console.log(`${name.padEnd(46)} fastest ${String(ms[0]).padStart(6)} ms · slowest ${String(ms.at(-1)).padStart(6)} ms · errors ${bad.length}/${rs.length}${bad.length ? ' — ' + bad[0].err : ''}`);
  return { name, slowest: ms.at(-1), errors: bad.length };
};

console.log(`Setting up ${CENTRES} centres × ${STUDENTS} students…`);
const centres = await Promise.all(Array.from({ length: CENTRES }, async (_, i) => {
  const ip = `10.0.${i}.1`; const o = client(ip); const ph = d => `8${String(i).padStart(2, '0')}${String(d).padStart(7, '0')}`;
  await o('POST', '/auth/signup', { agree: true, centreName: `Load Centre ${i}`, city: 'Bengaluru', ownerName: 'Owner', phone: ph(0), password: 'load-pass-1' });
  await o('POST', '/classes', { name: '10th' });
  const t = await o('POST', '/teachers', { name: 'Teacher', phone: ph(9999999) });
  const s0 = await o('GET', '/state'); const tid = s0.users.find(u => u.role === 'teacher').id;
  await o('POST', '/batches', { cls: '10th', subject: 'Maths', teacher_id: tid, days: [0, 1, 2, 3, 4, 5, 6], time: '5 – 6 PM' });
  await o('PUT', '/fee-plans', { cls: '10th', amount: 2500 });
  for (let k = 1; k <= STUDENTS; k++) await o('POST', '/students', { name: `Student${k} Kumar`, cls: '10th', parentName: `Parent ${k}`, whatsapp: ph(k), consent: true });
  await o('PUT', '/centre/whatsapp', { phone_number_id: String(900000 + i), token: 'load-token' });
  await o('PATCH', '/centre', { marks_daily: false, upi_id: `loadcentre${i}@okaxis` });
  const s = await o('GET', '/state');
  await fetch(`${BASE}/api/admin/centres/${s.centres[0].id}`, { method: 'PATCH', headers: ADMIN, body: JSON.stringify({ plan: 'pro', sub_status: 'active', wa_daily_limit: 2000 }) });
  await o('POST', '/fees/generate', { period: 'Nov 2026' });
  const tc = client(`10.0.${i}.2`);
  await tc('POST', '/auth/login', { phone: ph(9999999), password: t.tempPassword }); await tc('POST', '/auth/password', { current: t.tempPassword, next: 'teacher-pass-1' });
  return { o, tc, s: await o('GET', '/state') };
}));

console.log(`\nAll ${CENTRES} centres at the same moment:`);
const results = [];
const all = fn => Promise.all(centres.map(c => timed(() => fn(c))));
results.push(report(`Owner posts notice to all ${STUDENTS} parents`, await all(c => c.o('POST', '/notices', { title: 'Holiday', text: 'Closed on Monday', send: true }))));
// Big sends go out in the background: time until every parent's notice has actually gone.
const t0 = Date.now(); let sentAll = 0;
while (Date.now() - t0 < 300000) { sentAll = (await Promise.all(centres.map(async c => (await c.o('GET', '/state')).messages.filter(m => m.template === 'alert_notice' && m.status === 'sent').length))).reduce((a, n) => a + n, 0); if (sentAll >= CENTRES * STUDENTS) break; await new Promise(f => setTimeout(f, 500)); }
console.log(`${'…all notices delivered to WhatsApp'.padEnd(46)} ${sentAll}/${CENTRES * STUDENTS} in ${Date.now() - t0} ms (background)`);
results.push(report(`Teacher saves marks + attendance (${STUDENTS})`, await all(c => c.tc('POST', '/marks/commit', { batch_id: c.s.batches[0].id, name: 'Unit test', max: 50, source: 'typed', hasAbsent: true,
  rows: c.s.students.map((s, k) => (k % 10 === 0 ? { kind: 'absent', sid: s.id } : { kind: 'mark', sid: s.id, score: 20 + (k % 30) })) }))));
const jobs = [];
results.push(report('Teacher uploads a marks-sheet photo', await all(async c => { const f = new FormData(); f.append('batch_id', c.s.batches[0].id); f.append('photo', new Blob([photo], { type: 'image/jpeg' }), 'sheet.jpg'); jobs.push({ c, j: await c.tc('POST', '/ocr', undefined, f) }); })));
console.log(`${'…photos read (teacher sees "N ahead" meanwhile)'.padEnd(46)}`, (await Promise.all(jobs.map(({ c, j }) => timed(async () => { let r = j; while (r.status !== 'done') { await new Promise(f => setTimeout(f, 500)); r = await c.tc('GET', '/ocr/' + j.job); } })))).map(r => r.ms).sort((a, b) => a - b).filter((_, k, a) => k === 0 || k === a.length - 1).map(ms => ms + ' ms').join(' … '));
results.push(report(`Owner sends fee reminders (${STUDENTS} parents)`, await all(c => c.o('POST', '/fees/remind', {}))));
const asks = await Promise.all(centres.flatMap(c => c.s.parents.slice(0, 20).map(p => timed(() => c.o('POST', '/ai/parent-sim', { parent_id: p.id, q: 'What were my child\'s maths marks?' })))));
results.push(report(`${CENTRES * 20} parents ask a question at once`, asks));
results.push(report('Owner opens the dashboard', await all(c => c.o('GET', '/state'))));
const slow = results.filter(r => r.slowest > 30000 || r.errors);
console.log(slow.length ? `\nPROBLEMS: ${slow.map(r => r.name).join('; ')}` : '\nAll steps finished without errors and under 30 s (CloudFront\'s default wait).');
process.exit(slow.length ? 1 : 0);
