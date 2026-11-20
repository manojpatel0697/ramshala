// Creates the demo centre "Sunrise Tutorials" (all names and numbers made up) with ~5 months of data.
// Logins:  owner 98765 43210 / ramshala-demo     teachers 98450 10001…10004 / teacher-demo
// Run: npm run seed:demo   (skips if the demo centre already exists; pass --reset to recreate it)
import { pool, tx } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { addDoc, syncAutoDocs } from '../src/services/knowledge.js';
import { MON, todayISO, toDate, ymd, pad, fyLabel } from '../src/services/dates.js';

function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const bulk = (db, table, cols, rows) => rows.length ? db.query(`INSERT INTO ${table}(${cols.join(',')}) SELECT ${cols.join(',')} FROM json_populate_recordset(null::${table}, $1::json)`, [JSON.stringify(rows)]) : null;

export async function seedDemo({ reset = false } = {}) {
  const existing = (await pool.query(`SELECT id FROM centres WHERE demo AND name='Sunrise Tutorials'`)).rows[0];
  if (existing && !reset) { console.log('Demo centre already exists.'); return existing.id; }
  const r = rng(42); const T = todayISO(); const TODAY = toDate(T);
  const addDays = (n, base = TODAY) => { const d = new Date(base); d.setDate(d.getDate() + n); return d; };
  const ownerPw = await hashPassword('ramshala-demo'), teacherPw = await hashPassword('teacher-demo');

  return tx(async db => {
    if (existing) { await db.query('DELETE FROM centres WHERE id=$1', [existing.id]); }
    await db.query(`UPDATE users SET active=false WHERE phone IN ('9876543210','9845010001','9845010002','9845010003','9845010004') AND active`);
    const ay = TODAY.getMonth() >= 5 ? TODAY.getFullYear() : TODAY.getFullYear() - 1; const start = new Date(ay, 5, 1);
    const c = (await db.query(`INSERT INTO centres(name,city,address,phone,plan,sub_status,trial_started_at,receipt_prefix,demo) VALUES ('Sunrise Tutorials','Bengaluru','1st Main Road, Bengaluru','98765 43210','growth','active',$1,'SR',true) RETURNING id`, [ymd(start)])).rows[0];
    const cid = c.id;
    const U = async (name, phone, role) => (await db.query('INSERT INTO users(centre_id,name,phone,role,password_hash) VALUES ($1,$2,$3,$4,$5) RETURNING id', [cid, name, phone, role, role === 'owner' ? ownerPw : teacherPw])).rows[0].id;
    const owner = await U('Lakshmi', '9876543210', 'owner');
    const ravi = await U('Ravi Kumar', '9845010001', 'teacher'), meena = await U('Meena S', '9845010002', 'teacher'), anitha = await U('Anitha R', '9845010003', 'teacher'), prakash = await U('Prakash H', '9845010004', 'teacher');
    for (const [i, [name, section, board]] of [['8th', 'A', 'State'], ['9th', 'B', 'State'], ['10th', 'A', 'State'], ['PUC 1', '', 'Karnataka PUC'], ['PUC 2', '', 'Karnataka PUC']].entries())
      await db.query('INSERT INTO classes(centre_id,name,section,board,label,sort_order) VALUES ($1,$2,$3,$4,$5,$6)', [cid, name, section, board, [name, section].filter(Boolean).join(' '), i + 1]);
    const B = [['10th A', 'Maths', ravi, [1, 3, 5], '5:00 – 6:30 PM'], ['10th A', 'Science', meena, [2, 4, 6], '5:00 – 6:30 PM'], ['9th B', 'Maths', ravi, [2, 4, 6], '4:00 – 5:30 PM'], ['PUC 1', 'Physics', meena, [1, 3, 5], '6:45 – 8:15 PM'],
      ['8th A', 'Maths', prakash, [1, 3, 5], '4:00 – 5:00 PM'], ['8th A', 'Science', meena, [2, 4], '4:00 – 5:00 PM'], ['9th B', 'Science', meena, [1, 3], '4:00 – 5:30 PM'], ['10th A', 'English', anitha, [6], '3:00 – 4:30 PM'],
      ['PUC 1', 'Chemistry', anitha, [2, 4, 6], '6:45 – 8:15 PM'], ['PUC 2', 'Physics', meena, [2, 4, 6], '7:00 – 8:30 PM'], ['PUC 2', 'Maths', prakash, [1, 3, 5], '6:45 – 8:15 PM'], ['PUC 1', 'Maths', prakash, [2, 4, 6], '5:00 – 6:30 PM']];
    const batches = [];
    for (const [cls, subject, t, days, time] of B) batches.push({ ...(await db.query('INSERT INTO batches(centre_id,cls,subject,teacher_id,days,time_text) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [cid, cls, subject, t, days, time])).rows[0], cls, subject, teacher_id: t, days });
    const roster = { '8th A': [['Aarav K', 'Mr. Kiran Kumar'], ['Ishita Rao', 'Mrs. Smitha Rao'], ['Yash Patil', 'Mr. Sandeep Patil'], ['Bhavana S', 'Mrs. Shilpa S'], ['Rakesh N', 'Mr. Nagaraj N'], ['Tanvi Hegde', 'Mrs. Rekha Hegde'], ['Chirag M', 'Mr. Mahesh M']],
      '9th B': [['Ananya Iyer', 'Mrs. Radha Iyer'], ['Rohan Das', 'Mr. Amit Das'], ['Pooja Shetty', 'Mrs. Sudha Shetty'], ['Varun Naik', 'Mr. Prakash Naik'], ['Kavya Murthy', 'Mr. Shankar Murthy'], ['Nikhil Joshi', 'Mrs. Anita Joshi'], ['Shreya Kulkarni', 'Mrs. Vidya Kulkarni'], ['Abhishek Gowda', 'Mr. Ramesh Gowda'], ['Nandini R', 'Mrs. Roopa R']],
      '10th A': [['Rahul Sharma', 'Mr. Suresh Sharma'], ['Priya Nair', 'Mrs. Lakshmi Nair'], ['Arjun Rao', 'Mr. Venkatesh Rao'], ['Kiran Gowda', 'Mr. Manjunath Gowda'], ['Sneha Reddy', 'Mrs. Kavitha Reddy'], ['Aditya Bhat', 'Mr. Ganesh Bhat'], ['Divya Hegde', 'Mrs. Shobha Hegde'], ['Manish Kumar', 'Mr. Ramesh Kumar'], ['Vikram Shenoy', 'Mr. Dinesh Shenoy'], ['Anjali Menon', 'Mrs. Asha Menon'], ['Pranav Joshi', 'Mr. Girish Joshi'], ['Swathi K', 'Mrs. Usha K']],
      'PUC 1': [['Harsha V', 'Mr. Vasudev'], ['Lakshmi P', 'Mrs. Padma'], ['Siddharth M', 'Mr. Mohan'], ['Meghana K', 'Mrs. Kumari'], ['Tejas R', 'Mr. Raghu'], ['Deepak S', 'Mr. Srinivas'], ['Sahana B', 'Mrs. Bharathi'], ['Karthik N', 'Mr. Narayan']],
      'PUC 2': [['Akshay R', 'Mr. Ravindra'], ['Spoorthi M', 'Mrs. Manjula'], ['Gautam P', 'Mr. Prasad'], ['Rashmi K', 'Mrs. Kamala'], ['Sunil D', 'Mr. Devaraj'], ['Keerthana V', 'Mrs. Vanaja']] };
    const birthYear = { '8th A': 2013, '9th B': 2012, '10th A': 2011, 'PUC 1': 2010, 'PUC 2': 2009 };
    const students = [];
    for (const cls of ['10th A', '9th B', 'PUC 1', '8th A', 'PUC 2']) for (const [i, [nm, pn]] of roster[cls].entries()) {
      const by = birthYear[cls]; const soon = nm.startsWith('Priya') ? 2 : nm.startsWith('Varun') ? 5 : nm.startsWith('Ishita') ? 0 : null;
      const dob = soon != null ? ymd(new Date(by, addDays(soon).getMonth(), addDays(soon).getDate())) : `${by}-${pad(1 + Math.floor(r() * 12))}-${pad(1 + Math.floor(r() * 28))}`;
      const s = (await db.query('INSERT INTO students(centre_id,cls,roll_no,name,dob,joined) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [cid, cls, i + 1, nm, dob, ymd(start)])).rows[0];
      const phone = '9' + (8 + Math.floor(r() * 2)) + String(Math.floor(r() * 900) + 100) + String(10000 + Math.floor(r() * 89999));
      const p = (await db.query('INSERT INTO parents(centre_id,name,whatsapp_no,language) VALUES ($1,$2,$3,$4) RETURNING id', [cid, pn, phone, r() < 0.3 ? 'kn' : 'en'])).rows[0];
      await db.query('INSERT INTO student_parents VALUES ($1,$2,$3)', [s.id, p.id, pn.startsWith('Mrs') ? 'Mother' : 'Father']);
      await db.query('INSERT INTO consents(centre_id,parent_id,granted_at) VALUES ($1,$2,$3)', [cid, p.id, ymd(start)]);
      students.push({ id: s.id, cls, name: nm, ability: 0.5 + r() * 0.42, parent_id: p.id });
    }
    const sid = nm => students.find(x => x.name.startsWith(nm));
    // attendance
    const days = []; for (let i = 1; i <= 70; i++) { const d = addDays(-i); if (d < start) break; if (d.getDay()) days.push(d); }
    const cut14 = addDays(-14); const forced = { [sid('Kiran').id]: 4, [sid('Rohan').id]: 3 }; const att = [];
    for (const st of students) {
      const bs = batches.filter(b => b.cls === st.cls); const mine = days.filter(d => bs.some(b => b.days.includes(d.getDay())));
      const recent = mine.filter(d => d >= cut14); const fa = forced[st.id] ? new Set(recent.filter((_, i) => i % 2 === 0).slice(0, forced[st.id]).map(ymd)) : null; let rc = 0;
      for (const d of mine) {
        const bb = bs.find(b => b.days.includes(d.getDay())); let A;
        if (fa) A = d >= cut14 ? fa.has(ymd(d)) : r() < 0.04; else { A = r() < (st.ability < 0.6 ? 0.07 : 0.035); if (A && d >= cut14) { if (rc >= 2) A = false; else rc++; } }
        att.push({ centre_id: cid, student_id: st.id, batch_id: bb.id, date: ymd(d), status: A ? 'A' : 'P', source: r() < 0.5 ? 'tap' : 'voice', marked_by: bb.teacher_id });
      }
    }
    await bulk(db, 'attendance', ['centre_id', 'student_id', 'batch_id', 'date', 'status', 'source', 'marked_by'], att);
    // exams & marks
    const tests = [['Monthly Test 1', new Date(ay, 6, 18), 25, 'tap'], ['Monthly Test 2', new Date(ay, 7, 22), 25, 'tap'], ['Mid-term Exam', new Date(ay, 8, 24), 100, 'ocr'], ['Unit Test 1', addDays(-21), 50, 'tap'], ['Unit Test 2', addDays(-7), 50, 'voice']].filter(t => t[1] >= start && t[1] < TODAY).sort((a, b) => a[1] - b[1]);
    const marks = [];
    for (const b of batches) {
      for (const [k, [nm, dt, mx, src]] of tests.entries()) {
        const e = (await db.query('INSERT INTO exams(centre_id,batch_id,name,subject,max_marks,date) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [cid, b.id, nm, b.subject, mx, ymd(dt)])).rows[0];
        const last = k === tests.length - 1, prev = k === tests.length - 2;
        for (const st of students.filter(x => x.cls === b.cls)) {
          let sc = Math.round(mx * Math.min(0.98, Math.max(0.25, st.ability + (k - 2) * 0.012 + (r() - 0.5) * 0.14)));
          if (b.cls === '10th A' && b.subject === 'Maths' && st.name.startsWith('Kiran')) { if (prev) sc = 41; if (last) sc = 31; }
          if (b.cls === '9th B' && b.subject === 'Maths' && st.name.startsWith('Rohan')) { if (prev) sc = 40; if (last) sc = 29; }
          marks.push({ centre_id: cid, exam_id: e.id, student_id: st.id, score: sc, source: src, confirmed_by: b.teacher_id, confirmed_at: ymd(dt) + 'T19:30:00+05:30' });
        }
      }
    }
    await bulk(db, 'marks', ['centre_id', 'exam_id', 'student_id', 'score', 'source', 'confirmed_by', 'confirmed_at'], marks);
    for (const [i, b] of batches.entries()) await db.query('INSERT INTO exams(centre_id,batch_id,name,subject,max_marks,date) VALUES ($1,$2,$3,$4,50,$5)', [cid, b.id, 'Unit Test 3', b.subject, ymd(addDays(4 + (i % 6)))]);
    // fees
    const plans = {};
    for (const [cls, amt] of [['8th A', 2500], ['9th B', 3000], ['10th A', 3500], ['PUC 1', 4500], ['PUC 2', 4500]]) plans[cls] = { id: (await db.query('INSERT INTO fee_plans(centre_id,cls,name,amount) VALUES ($1,$2,$3,$4) RETURNING id', [cid, cls, cls + ' · monthly', amt])).rows[0].id, amount: amt };
    const months = []; for (let m = new Date(start); m <= TODAY; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) months.push(new Date(m));
    const unpaidNow = ['Kiran', 'Manish', 'Rohan', 'Tejas', 'Gautam']; const pays = [];
    for (const [mi, m] of months.entries()) {
      const cur = mi === months.length - 1, prevM = mi === months.length - 2; const due = new Date(m.getFullYear(), m.getMonth(), 10);
      for (const st of students) {
        const fp = plans[st.cls];
        const d = (await db.query('INSERT INTO fee_dues(centre_id,student_id,plan_id,period,due_date,amount) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [cid, st.id, fp.id, MON[m.getMonth()] + ' ' + m.getFullYear(), ymd(due), fp.amount])).rows[0];
        let pay = fp.amount; if (cur && unpaidNow.some(x => st.name.startsWith(x))) pay = 0; if (cur && st.name.startsWith('Nikhil')) pay = 1500; if (prevM && st.name.startsWith('Manish')) pay = 0;
        if (pay) { let pd = addDays(Math.floor(r() * 14) - 9, due); if (pd >= TODAY) pd = addDays(-1 - Math.floor(r() * 3)); if (pd < m) pd = new Date(m);
          pays.push({ due_id: d.id, amount: pay, method: r() < 0.55 ? 'UPI' : 'Cash', paid_at: ymd(pd) }); }
      }
    }
    pays.sort((a, b) => (a.paid_at < b.paid_at ? -1 : 1)).forEach((p, i) => { p.centre_id = cid; p.receipt_no = `SR/${fyLabel(p.paid_at)}/${String(i + 1).padStart(4, '0')}`; p.txn_ref = p.method === 'UPI' ? 'UPI' + String(Math.floor(r() * 9e8) + 1e8) : ''; p.received_by = owner; });
    await bulk(db, 'payments', ['centre_id', 'due_id', 'amount', 'method', 'txn_ref', 'paid_at', 'receipt_no', 'received_by'], pays);
    await db.query('UPDATE centres SET receipt_seq=$2 WHERE id=$1', [cid, pays.length]);
    // enquiries
    const L = [['Mrs. Kavitha', '9845011223', 'Class 10 · CBSE', 'New', 1], ['Mr. Irfan Ahmed', '9986023411', 'Class 8 · State', 'New', 1], ['Mrs. Deepa', '9036077120', 'PUC 1 · Karnataka PUC', 'New', 0], ['Mr. Prakash', '9900144556', 'PUC 1 · Karnataka PUC', 'Demo booked', 2], ['Mrs. Sowmya', '9739155402', 'Class 9 · ICSE', 'Demo booked', 3],
      ['Mrs. Rekha', '9741277889', 'Class 8 · State', 'Follow-up', 3], ['Mr. Naveen', '9880861230', 'Class 10 · State', 'Follow-up', 1], ['Mrs. Farzana', '9591140087', 'PUC 2 · Karnataka PUC', 'Follow-up', 4], ['Mr. Anand', '9008033221', 'Class 9 · ICSE', 'Joined', null], ['Mrs. Geetha', '9663512098', 'Class 8 · CBSE', 'Joined', null]];
    for (const [n, w, course, stage, f] of L) await db.query('INSERT INTO leads(centre_id,name,whatsapp_no,course,stage,next_followup) VALUES ($1,$2,$3,$4,$5,$6)', [cid, n, w, course, stage, f == null ? null : ymd(addDays(f))]);
    // WhatsApp history (simulated, nothing was sent)
    const M = (st, dir, text, at, extra = {}) => db.query(`INSERT INTO messages(centre_id,parent_id,direction,template,status,text,handover,resolved,simulated,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true,$9)`,
      [cid, sid(st).parent_id, dir, dir === 'out' ? (extra.template || 'ai_reply') : '', dir === 'out' ? 'simulated' : 'received', text, !!extra.handover, !!extra.resolved, at]);
    await M('Rahul', 'in', 'Will there be class on Kannada Rajyotsava?', `${ay}-10-31T19:42:00+05:30`);
    await M('Rahul', 'out', 'No, the centre is closed on 1 November for Kannada Rajyotsava. Classes resume on the next working day.', `${ay}-10-31T19:42:05+05:30`);
    await M('Kiran', 'in', 'Kiran was unwell this week, sorry for the absence. Please share the notes.', ymd(addDays(-7)) + 'T08:15:00+05:30', { handover: true, resolved: true });
    await M('Kiran', 'out', 'Thank you for letting us know. Get well soon, Kiran! Ravi sir will share the notes in class. — Sunrise Tutorials', ymd(addDays(-7)) + 'T10:02:00+05:30', { template: 'owner_reply' });
    await M('Rohan', 'in', 'Can Rohan get extra classes for maths before the test?', T + 'T09:10:00+05:30', { handover: true });
    await M('Rohan', 'out', "I'm not fully sure about this one, so I've passed your question to the Sunrise Tutorials office. They'll reply here soon.", T + 'T09:10:04+05:30');
    // notices
    await db.query(`INSERT INTO notices(centre_id,title,text,target,date,created_by) VALUES
      ($1,'Kannada Rajyotsava holiday','The centre will remain closed on 1 November for Kannada Rajyotsava. Classes resume on the next working day.','all',$2,$5),
      ($1,'Parent–teacher meeting','Parent–teacher meeting for Class 10 on Saturday, 5 PM at the centre. Please attend to discuss Unit Test 2 results.','10th A',$3,$5),
      ($1,'Unit Test 3 schedule','Unit Test 3 for all classes starts next week. Syllabus: chapters covered till 20 November. Timetable will be shared in class.','all',$4,$5)`,
      [cid, `${ay}-10-30`, ymd(addDays(-3)), ymd(addDays(-1)), owner]);
    // knowledge
    await syncAutoDocs(db, cid);
    await addDoc(db, cid, 'Admissions and visits', "Admissions are open for Class 8, 9, 10 and PUC. To join: call or send an enquiry with your child's class and board, visit the centre on 1st Main Road to meet the teachers, confirm batch timing and fees, then join the batch. Parents can book a visit or a trial class by replying with the child's class and board. We do not guarantee marks or ranks; results depend on the student's own effort.", owner);
    await addDoc(db, cid, 'Holidays', 'The centre is closed on Sundays and on public holidays such as Kannada Rajyotsava on 1 November, Christmas on 25 December and Sankranti in January. Classes resume on the next working day. A holiday notice is sent to all parents on WhatsApp before any extra holiday.', owner);
    await addDoc(db, cid, 'Centre timings and subjects', 'Centre timings: Sunrise Tutorials is open Monday to Saturday, 10 AM to 9 PM. Sunday is a holiday. We teach Class 8, 9, 10 and PUC students from ICSE, CBSE and State syllabus. Subjects: Mathematics, Science (Physics, Chemistry, Biology), English, Kannada, Sanskrit, Social Science and Computer Applications. One-to-one sessions are available for students who need extra attention.', owner);
    await db.query(`INSERT INTO audit_log(centre_id,actor,text,entity) VALUES ($1,'system','Demo data loaded (all names and numbers are made up)','')`, [cid]);
    console.log(`Demo centre created: ${students.length} students, ${att.length} attendance rows, ${marks.length} marks, ${pays.length} payments.`);
    console.log('Owner login 98765 43210 / ramshala-demo · Teacher login 98450 10001 / teacher-demo');
    return cid;
  });
}

if (process.argv[1] && process.argv[1].endsWith('seed-demo.js')) {
  const { migrate } = await import('../src/migrate.js');
  await migrate(); await seedDemo({ reset: process.argv.includes('--reset') }); await pool.end();
}
