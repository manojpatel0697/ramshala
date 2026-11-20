// Ramshala "brain": the related-or-not check, intent → data answers, RAG over the centre's knowledge,
// and the voice-marks parser. Pure functions over a centre snapshot S (same shape the web app uses),
// so the server and the app give the same answers. No external AI API is called.
import { MON, DAY, DAYN, DAYFULL, fd, addDaysISO, toDate, ymd } from './dates.js';
import { feeSentence } from './fees.js';

const inr = n => '₹' + Number(n).toLocaleString('en-IN');
const listJoin = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1));

export const STOP = new Set('a an the is are was were be been to of in on for and or what which who whom how much many my me i you your our we it its this that there do does did has have had any all with by at from as can could will would please tell about get give show list kindly sir madam hi hello ok okay where when why there here he she his her him they them'.split(' '));
export const stem = w => (w.length > 4 ? (/ies$/.test(w) ? w.replace(/ies$/, 'y') : w.replace(/(ings|ing|es|s)$/, '')) : w);
export const toks = s => (String(s).toLowerCase().match(/[a-z0-9]+/g) || []).filter(w => !STOP.has(w)).map(stem);
export const RAG_STOP = new Set('child kid son daughter student next get want need term year month week day please know also like would'.split(' ').map(w => (w.length > 4 ? (/ies$/.test(w) ? w.replace(/ies$/, 'y') : w.replace(/(ings|ing|es|s)$/, '')) : w)));
export const DOMAIN = 'transport van bus pickup drop uniform book material notes study extra revision online offline teacher sir madam mam miss leave sick holiday vacation refund discount scholarship sibling timing course module practical lab project certificate certification instalment installment emi level grade session lesson trainer training institute coaching computer typing coding programming software language spoken music dance art yoga practice performance mark score test exam fee paid pay attendance absent present class batch timing time holiday admission join demo visit course student teacher math maths science physics chemistry biology english kannada result report enquiry tuition centre center notice pending due average avg risk syllabus board cbse icse state puc leave receipt upi refund draft parent child son daughter today week month monday tuesday wednesday thursday friday saturday sunday open close address location phone fees unit weak improve topper rank homework doubt one-to-one session'.split(' ').map(stem);

/** Split knowledge text into ~320-character chunks on sentence boundaries. */
export function chunkText(text) {
  const sents = text.replace(/\s+/g, ' ').match(/[^.!?]+[.!?]*/g) || [text];
  const out = []; let cur = '';
  for (const x of sents) { if ((cur + x).length > 320 && cur) { out.push(cur.trim()); cur = ''; } cur += x; }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const NUMW = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 };
export function wordsToNum(t) {
  return t.replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-](one|two|three|four|five|six|seven|eight|nine)\b/gi, (m, a, b) => NUMW[a.toLowerCase()] + NUMW[b.toLowerCase()])
    .replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)\b/gi, m => NUMW[m.toLowerCase()]);
}
export function lev(a, b) {
  const m = a.length, n = b.length; const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n];
}
/** Fuzzy-match a heard/read name to a student in pool. status: ok | unsure | nomatch */
export function fuzzy(name, pool) {
  const h = name.toLowerCase().replace(/[^a-z ]/g, '').trim(); let best = null, second = 0;
  if (!h) return { s: null, sim: 0, status: 'nomatch' };
  pool.forEach(s => {
    const f = s.name.toLowerCase().split(' ')[0], full = s.name.toLowerCase();
    const sim = Math.max(1 - lev(h, f) / Math.max(h.length, f.length), 1 - lev(h, full) / Math.max(h.length, full.length));
    if (!best || sim > best.sim) { second = best ? best.sim : 0; best = { s, sim }; } else if (sim > second) second = sim;
  });
  if (!best) return { s: null, sim: 0, status: 'nomatch' };
  const st = best.sim >= 0.85 && best.sim - second > 0.1 ? 'ok' : best.sim >= 0.5 ? 'unsure' : 'nomatch';
  return { s: st === 'nomatch' ? null : best.s, sim: +best.sim.toFixed(2), status: st };
}

/**
 * @param {object} S centre snapshot (students, batches, exams, marks, attendance, fee_dues, payments, leads, notices, knowledge_docs, knowledge_chunks, parents, student_parents)
 * @param {{today:string, centreName:string, centrePhone?:string, centreAddress?:string, vectorHits?:Array<{id:string,doc_id:string,text:string,vsim:number}>}} o
 */
export function createBrain(S, o) {
  const T = o.today;
  const KIND = o.kind || 'tuition'; const school = KIND === 'tuition' || KIND === 'coaching';
  const ASKCLASS = school ? 'Which class and board is your child in?' : 'Which course are you interested in?';
  const CN = o.centreName || 'the centre';
  const since = n => addDaysISO(T, -n);
  const batch = id => S.batches.find(b => b.id === id);
  const stu = id => S.students.find(s => s.id === id);
  const bLabel = b => `${b.cls} · ${b.subject}`;
  const studentsOf = b => S.students.filter(s => s.cls === b.cls && s.status === 'active');
  const childrenOf = pid => S.student_parents.filter(x => x.parent_id === pid).map(x => stu(x.student_id)).filter(Boolean);
  const hasMarks = e => S.marks.some(m => m.exam_id === e.id);
  const examsOf = bid => S.exams.filter(e => e.batch_id === bid && hasMarks(e)).sort((a, b) => (a.date < b.date ? -1 : 1));
  const upcoming = bids => S.exams.filter(e => (!bids || bids.includes(e.batch_id)) && !hasMarks(e) && e.date >= T).sort((a, b) => (a.date < b.date ? -1 : 1));
  const paidOf = d => S.payments.filter(p => p.due_id === d.id).reduce((a, p) => a + p.amount, 0);
  const bal = d => Math.max(0, d.amount - paidOf(d));
  const statusOf = d => { const p = paidOf(d); return p >= d.amount ? 'paid' : p > 0 ? 'partial' : T > d.due_date ? 'overdue' : 'due'; };
  S.fee_dues.forEach(d => { d.status = statusOf(d); });
  const markOf = (eid, sid) => S.marks.find(m => m.exam_id === eid && m.student_id === sid);
  const noticesFor = cls => (S.notices || []).filter(n => n.target === 'all' || n.target === cls).sort((a, b) => (a.date < b.date ? 1 : -1));
  function attOf(sid, days = 30) {
    const a = S.attendance.filter(x => x.student_id === sid && x.date >= since(days)); const p = a.filter(x => x.status === 'P').length;
    return { total: a.length, present: p, absent: a.length - p, pct: a.length ? Math.round(100 * p / a.length) : null, absDates: a.filter(x => x.status === 'A').map(x => x.date).sort() };
  }
  function seriesOf(sid) {
    const out = []; const s = stu(sid); if (!s) return out;
    S.batches.filter(b => b.cls === s.cls).forEach(b => examsOf(b.id).forEach(e => { const m = markOf(e.id, sid); if (m) out.push({ b, e, m, pct: Math.round(100 * m.score / e.max_marks) }); }));
    return out;
  }
  function examAvg(e) { const ms = S.marks.filter(m => m.exam_id === e.id); return ms.length ? Math.round(100 * ms.reduce((a, m) => a + m.score, 0) / ms.length / e.max_marks) : null; }
  function atRisk() {
    const out = [];
    S.students.filter(s => s.status === 'active').forEach(s => {
      const a = attOf(s.id, 14); let drop = null;
      S.batches.filter(b => b.cls === s.cls).forEach(b => {
        const ser = examsOf(b.id).map(e => ({ e, m: markOf(e.id, s.id) })).filter(x => x.m);
        if (ser.length >= 2) {
          const p1 = 100 * ser.at(-2).m.score / ser.at(-2).e.max_marks, p2 = 100 * ser.at(-1).m.score / ser.at(-1).e.max_marks;
          if (p1 - p2 >= 10 && (!drop || p1 - p2 > drop.d)) drop = { d: Math.round(p1 - p2), b, p1: Math.round(p1), p2: Math.round(p2) };
        }
      });
      if (drop && a.absent >= 3) out.push({ s, abs: a.absent, drop });
    });
    return out;
  }
  const dueOf = sid => S.fee_dues.filter(d => d.student_id === sid && d.due_date.slice(0, 7) <= T.slice(0, 7)).sort((a, b) => (a.due_date < b.due_date ? 1 : -1))[0];
  const unpaid = () => S.fee_dues.filter(d => d.status !== 'paid' && d.due_date.slice(0, 7) <= T.slice(0, 7) && stu(d.student_id));
  function birthdays(days = 7) {
    const today = toDate(T);
    return S.students.filter(s => s.status === 'active' && s.dob).map(s => {
      const d = toDate(s.dob); const n = new Date(today.getFullYear(), d.getMonth(), d.getDate()); if (n < today) n.setFullYear(n.getFullYear() + 1);
      return { s, next: n, inDays: Math.round((n - today) / 864e5) };
    }).filter(x => x.inDays < days).sort((a, b) => a.inDays - b.inDays);
  }

  // ---- related-or-not check (domain vocabulary model) ----
  let VOCAB = null;
  function vocab() {
    if (VOCAB) return VOCAB;
    const v = new Set(DOMAIN);
    S.knowledge_chunks.forEach(c => toks(c.text).forEach(t => v.add(t)));
    S.students.forEach(s => toks(s.name).forEach(t => v.add(t)));
    S.batches.forEach(b => { toks(b.cls).forEach(t => v.add(t)); toks(b.subject).forEach(t => v.add(t)); });
    (S.classes || []).forEach(c => toks(c.label + ' ' + c.board).forEach(t => v.add(t)));
    return (VOCAB = v);
  }
  function classify(q) {
    const t = toks(q); if (!t.length) return { related: false, conf: 0.9 };
    const v = vocab(); const hits = t.filter(w => v.has(w)).length; const ratio = hits / t.length;
    return { related: hits > 0 && ratio >= 0.25, conf: +(hits ? Math.min(0.99, 0.6 + 0.4 * ratio) : 0.9).toFixed(2) };
  }

  // ---- RAG: pgvector candidates (o.vectorHits) reranked with TF-IDF + bigram overlap ----
  function retrieve(q) {
    const C = o.vectorHits && o.vectorHits.length ? o.vectorHits : S.knowledge_chunks;
    // Words that appear in almost any parent question carry no meaning for finding the right paragraph.
    const qt = toks(q).filter(w => !RAG_STOP.has(w)); const N = S.knowledge_chunks.length || C.length; if (!C.length || !qt.length) return [];
    const df = {}; S.knowledge_chunks.forEach(c => new Set(toks(c.text)).forEach(w => (df[w] = (df[w] || 0) + 1)));
    const idf = w => Math.log(1 + N / (1 + (df[w] || 0)));
    const vec = t => { const v = {}; t.forEach(w => (v[w] = (v[w] || 0) + 1)); for (const k in v) v[k] *= idf(k); return v; };
    const qv = vec(qt), qn = Math.hypot(...Object.values(qv)); const qb = new Set(qt.slice(1).map((w, i) => qt[i] + ' ' + w));
    return C.map(c => {
      const ct = toks(c.text); const v = vec(ct); let dot = 0; for (const k in qv) dot += qv[k] * (v[k] || 0);
      const cos = dot / (qn * Math.hypot(...Object.values(v)) || 1);
      const cb = new Set(ct.slice(1).map((w, j) => ct[j] + ' ' + w)); let bh = 0; qb.forEach(b => cb.has(b) && bh++);
      const lex = cos + (qb.size ? 0.15 * bh / qb.size : 0);
      return { c, lex, score: lex + 0.1 * (c.vsim || 0) };
    }).sort((a, b) => b.score - a.score);
  }
  function bestSentences(text, q) {
    const qt = new Set(toks(q)); const ss = text.match(/[^.!?]+[.!?]*/g) || [text];
    const sc = ss.map(s => ({ s: s.trim(), k: toks(s).filter(w => qt.has(w)).length }));
    const top = sc.filter(x => x.k).sort((a, b) => b.k - a.k).slice(0, 2);
    return (top.length ? ss.filter(s => top.some(t => t.s === s.trim())).map(s => s.trim()) : [ss[0].trim()]).join(' ');
  }
  function ragAnswer(q, trace) {
    const r = retrieve(q); const top = r[0];
    if (!top || top.lex < 0.12) { trace.push(['Vector search: no close match', 'yl']); return null; }
    const doc = S.knowledge_docs.find(d => d.id === top.c.doc_id) || { title: 'Knowledge' };
    trace.push([`Vector search → "${doc.title}" (${top.score.toFixed(2)})`, 'bl'], ['Reranked top ' + Math.min(3, r.length), 'bl']);
    return bestSentences(top.c.text, q);
  }

  function namesIn(q, pool) {
    const ql = ' ' + q.toLowerCase().replace(/[^a-z ]/g, ' ') + ' ';
    return pool.filter(s => { const f = s.name.toLowerCase().split(' ')[0]; return ql.includes(' ' + f + ' ') || ql.includes(' ' + f + 's '); });
  }
  // ---- classes are whatever the owner created ("10th A", "Class 6 B", "PUC 1", "NEET 2027") ----
  const normCls = x => ' ' + String(x).toLowerCase().replace(/(\d+)\s*(st|nd|rd|th)\b/g, '$1').replace(/\biii\b/g, '3').replace(/\bii\b/g, '2')
    .replace(/\b(class|std|standard|grade|section|sec|div|division)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  const classLabels = () => [...new Set([...(S.classes || []).map(c => c.label), ...S.batches.map(b => b.cls)])];
  /** Class labels mentioned in q. Most specific wins ("10th A" over "10th"); a bare class name returns all its sections. */
  function classesIn(q) {
    const nq = normCls(q);
    const found = (label, nl) => {
      if (nl.trim() === '' || !nq.includes(nl)) return false;
      if (/^\d+$/.test(nl.trim())) { const n = nl.trim(); return new RegExp(`\\b(class|std|standard|grade)\\s*${n}\\b|\\b${n}\\s*(st|nd|rd|th)\\b`, 'i').test(q); }
      return true;
    };
    let hits = classLabels().filter(l => found(l, normCls(l)));
    if (hits.length > 1) { const max = Math.max(...hits.map(l => normCls(l).length)); hits = hits.filter(l => normCls(l).length === max); }
    if (!hits.length && S.classes) { const names = [...new Set(S.classes.map(c => c.name))].filter(n => found(n, normCls(n))); hits = S.classes.filter(c => names.includes(c.name)).map(c => c.label); }
    return hits;
  }
  function batchIn(q) {
    const ql = q.toLowerCase(); const cls = classesIn(q);
    const subs = [...new Set(S.batches.map(b => b.subject.toLowerCase()))];
    const sub = ['maths', 'math', 'mathematics', ...subs].find(w => new RegExp('\\b' + w.replace(/[^a-z ]/g, '') + '\\b').test(ql));
    const subj = sub ? (sub.startsWith('math') ? S.batches.find(b => /^math/i.test(b.subject))?.subject || 'Maths' : S.batches.find(b => b.subject.toLowerCase() === sub)?.subject || sub[0].toUpperCase() + sub.slice(1)) : null;
    return S.batches.filter(b => (!cls.length || cls.includes(b.cls)) && (!subj || b.subject === subj) && (cls.length || subj));
  }
  function studentMarksText(s, q) {
    const ser = seriesOf(s.id); const b = batchIn(q).filter(b => b.cls === s.cls); const f = b.length ? ser.filter(x => b.some(y => y.id === x.b.id)) : ser;
    if (!f.length) return `No marks recorded yet for ${s.name}.`;
    const latest = {}; f.forEach(x => (latest[x.b.id] = x));
    return `${s.name} — latest marks:\n` + Object.values(latest).map(x => `• ${x.b.subject}, ${x.e.name} (${fd(x.e.date)}): ${x.m.score}/${x.e.max_marks} (${x.pct}%)`).join('\n');
  }
  function studentAttText(s) {
    const a = attOf(s.id, 30);
    return `${s.name} — last 30 days: present ${a.present} of ${a.total} classes (${a.pct ?? '–'}%).` + (a.absDates.length ? `\nAbsent on: ${a.absDates.map(fd).join(', ')}.` : '\nNo absences. 👏');
  }
  const curMonth = () => { const d = toDate(T); return MON[d.getMonth()]; };

  function askOwner(q) {
    const tr = []; const c = classify(q); tr.push([`Related check: ${c.related ? 'related' : 'not related'} (${c.conf})`, c.related ? 'gr' : 'rd']);
    if (!c.related) return { text: `That doesn't look related to ${CN}, so I won't guess. Ask me about students, marks, attendance, fees, enquiries or the centre's own knowledge.`, trace: tr };
    const ql = q.toLowerCase(); let it, txt;
    if (/(n'?t|not|un)\s*paid|unpaid|pending fee|fees? (pending|due)|overdue|not paid|hasn'?t paid|haven'?t paid|fee defaulter/.test(ql)) {
      it = 'fees.unpaid'; const u = unpaid();
      txt = u.length ? `${new Set(u.map(d => d.student_id)).size} students haven't fully paid (${inr(u.reduce((a, d) => a + bal(d), 0))} pending):\n` + u.map(d => { const s = stu(d.student_id); return `• ${s.name} (${s.cls}) — ${inr(bal(d))}${d.status === 'partial' ? ' balance (part paid)' : ''}, ${d.status === 'overdue' ? 'overdue since ' + fd(d.due_date) : 'due ' + fd(d.due_date)}`; }).join('\n') : 'Everyone has paid this month. ✅';
    } else if (/absent/.test(ql) && /(\d+)\s*(\+|or more|and above|or above)?\s*(days?|times|classes)|more than|at least|often/.test(ql)) {
      it = 'attendance.absent_n'; const n = +((ql.match(/(\d+)/) || [])[1] || 3);
      const l = S.students.map(s => ({ s, a: attOf(s.id, 14) })).filter(x => x.a.absent >= n).sort((a, b) => b.a.absent - a.a.absent);
      txt = l.length ? `Absent ${n}+ days in the last 2 weeks:\n` + l.map(x => `• ${x.s.name} (${x.s.cls}) — ${x.a.absent} days: ${x.a.absDates.map(fd).join(', ')}`).join('\n') : `No student was absent ${n}+ days in the last 2 weeks.`;
    } else if (/risk|dropping|struggl|weak student|falling/.test(ql)) {
      it = 'analytics.at_risk'; const r = atRisk();
      txt = r.length ? 'At-risk (marks down 10%+ and absent 3+ days):\n' + r.map(x => `• ${x.s.name} (${x.s.cls}) — ${x.drop.b.subject} ${x.drop.p1}% → ${x.drop.p2}%, absent ${x.abs} days`).join('\n') : 'No at-risk students right now.';
    } else if (/average|avg|mean/.test(ql)) {
      it = 'marks.average'; const bs = batchIn(q); const list = bs.length ? bs : S.batches;
      txt = list.length ? list.map(b => { const ex = examsOf(b.id); if (!ex.length) return `• ${bLabel(b)}: no tests yet`; const l = ex.at(-1); return `• ${bLabel(b)} — ${l.name} (${fd(l.date)}): ${examAvg(l)}% average` + (ex.length > 1 ? ` (previous ${examAvg(ex.at(-2))}%)` : ''); }).join('\n') : 'No batches yet.';
    } else if (/collect|received|income|how much.*(paid|fee)/.test(ql) && !/who|pending/.test(ql)) {
      it = 'fees.collection'; const ps = S.payments.filter(p => p.paid_at.slice(0, 7) === T.slice(0, 7)); const by = {}; ps.forEach(p => (by[p.method] = (by[p.method] || 0) + p.amount));
      txt = `Collected this month (${curMonth()}): ${inr(ps.reduce((a, p) => a + p.amount, 0))} from ${ps.length} receipts` + (Object.keys(by).length ? ' (' + Object.entries(by).map(([k, v]) => k + ' ' + inr(v)).join(', ') + ')' : '') + `.\nStill pending: ${inr(unpaid().reduce((a, d) => a + bal(d), 0))}.`;
    } else if (/upcoming|next test|next exam|tests? (this|next) week|exam schedule|scheduled test/.test(ql)) {
      it = 'exams.upcoming'; const u = upcoming();
      txt = u.length ? 'Upcoming tests:\n' + u.map(e => `• ${bLabel(batch(e.batch_id))} — ${e.name}, ${DAY[toDate(e.date).getDay()]} ${fd(e.date)} (out of ${e.max_marks})`).join('\n') : 'No tests scheduled. Add one in Marks & Exams.';
    } else if (/birthday/.test(ql)) {
      it = 'students.birthdays'; const b = birthdays(30);
      txt = b.length ? 'Birthdays in the next 30 days:\n' + b.map(x => `• ${x.s.name} (${x.s.cls}) — ${fd(ymd(x.next))}${x.inDays === 0 ? ' (today 🎂)' : ''}`).join('\n') : 'No birthdays in the next 30 days.';
    } else if (/(draft|write|prepare).*(notice|message|announcement)|holiday notice/.test(ql)) {
      it = 'draft.notice'; tr.push(['Template draft', 'bl']);
      txt = `Draft notice (edit, then send to all parents):\n\nDear Parents,\n${CN} will remain closed on [date] on account of [occasion]. Regular classes resume on [date] as per the usual timetable.${o.centrePhone ? `\nFor any questions, call ${o.centrePhone}.` : ''}\n\n— ${CN}`;
    } else if (/today/.test(ql) && /attend|absent|present/.test(ql)) {
      it = 'attendance.today'; const recs = S.attendance.filter(a => a.date === T);
      txt = recs.length ? `Today: ${recs.filter(a => a.status === 'P').length} present, ${recs.filter(a => a.status === 'A').length} absent.` + (recs.some(a => a.status === 'A') ? '\nAbsent: ' + recs.filter(a => a.status === 'A').map(a => stu(a.student_id)?.name).filter(Boolean).join(', ') : '') : 'Attendance has not been marked yet today.';
    } else if (/how many students|total students|student count|number of students/.test(ql)) {
      it = 'students.count'; const act = S.students.filter(s => s.status === 'active');
      txt = `${act.length} active students` + (act.length ? ': ' + [...new Set(act.map(s => s.cls))].map(c => `${c} — ${act.filter(s => s.cls === c).length}`).join(', ') : '.');
    } else if (/enquir|leads?\b|admission/.test(ql) && !/\bhow\b|process|\bjoin/.test(ql)) {
      it = 'enquiries.summary'; const st = ['New', 'Demo booked', 'Follow-up', 'Joined'];
      txt = 'Enquiries: ' + st.map(x => `${x} ${S.leads.filter(l => l.stage === x).length}`).join(' · ') + '\n' + S.leads.filter(l => l.stage !== 'Joined').map(l => `• ${l.name} — ${l.course} (${l.stage}${l.next_followup ? ', follow up ' + fd(l.next_followup) : ''})`).join('\n');
    } else {
      const ns = namesIn(q, S.students);
      if (ns.length) {
        const s = ns[0];
        if (/attend|absent|present|leave/.test(ql)) { it = 'student.attendance'; txt = studentAttText(s); }
        else if (/fee|paid|pay/.test(ql)) { it = 'student.fees'; const d = dueOf(s.id); txt = d ? `${s.name}: ${d.note ? d.note + ' (' + d.period + ')' : d.period + ' fee'} ${inr(d.amount)} — ${d.status}${d.status !== 'paid' ? `, ${inr(bal(d))} pending` : ''}.` : `No fee due recorded for ${s.name} yet.`; }
        else { it = 'student.marks'; txt = studentMarksText(s, q); }
      }
    }
    if (it) { tr.push([`Intent: ${it} → SQL`, 'or']); return { text: txt, trace: tr, intent: it }; }
    const rag = ragAnswer(q, tr); if (rag) return { text: rag, trace: tr, intent: 'rag' };
    tr.push(['Unsure → no guess', 'yl']);
    return { text: `I'm not sure about that from ${CN}'s data or uploaded knowledge. Try rephrasing, or upload a document that covers it in Knowledge.`, trace: tr };
  }

  function askParent(pid, q) {
    const tr = []; const kids = childrenOf(pid); const ql = q.toLowerCase(); const c = classify(q);
    tr.push([`Related check: ${c.related ? 'related' : 'not related'} (${c.conf})`, c.related ? 'gr' : 'rd']);
    if (!kids.length) return { text: `Sorry, I couldn't find the student record for this number. I've passed your message to the ${CN} office.`, trace: tr, handover: true };
    if (!c.related) return { text: `Sorry, I can only help with ${CN} questions — marks, attendance, fees, class timings or admissions.`, trace: tr };
    const others = namesIn(q, S.students.filter(s => !kids.includes(s)));
    if (others.length && !namesIn(q, kids).length) { tr.push(['Privacy guard: other child', 'rd']); return { text: `For privacy, I can only share details about ${kids.map(k => k.name.split(' ')[0]).join(' / ')}.`, trace: tr }; }
    const k = namesIn(q, kids)[0] || kids[0]; let it, txt;
    if (/next test|upcoming|when is the (test|exam)|exam date|test date|any test/.test(ql)) {
      it = 'child.upcoming'; const u = upcoming(S.batches.filter(b => b.cls === k.cls).map(b => b.id));
      txt = u.length ? `Upcoming tests for ${k.name.split(' ')[0]}:\n` + u.map(e => `• ${batch(e.batch_id).subject} — ${e.name}, ${DAY[toDate(e.date).getDay()]} ${fd(e.date)} (out of ${e.max_marks})`).join('\n') : 'No tests are scheduled right now.';
    } else if (/notice|announcement|any news|update|circular|meeting|ptm/.test(ql)) {
      it = 'child.notices'; const n = noticesFor(k.cls).slice(0, 3); txt = n.length ? n.map(x => `📢 ${x.title} (${fd(x.date)})\n${x.text}`).join('\n\n') : 'There are no new notices.';
    } else if (/mark|score|test|exam|result|how.*doing|performance/.test(ql)) { it = 'child.marks'; txt = studentMarksText(k, q); }
    else if (/absent|attend|present|leave|miss/.test(ql)) { it = 'child.attendance'; txt = studentAttText(k); }
    else if (/fee|pay|paid|due|pending|balance|receipt/.test(ql)) {
      it = 'child.fees'; const d = dueOf(k.id);
      if (!d) txt = `No fee is due for ${k.name} right now.`;
      else { const pay = S.payments.filter(p => p.due_id === d.id).at(-1);
        const what = d.note ? `${d.note} (${d.period})` : `${d.period} fee`;
        txt = d.status === 'paid' ? `${what} of ${inr(d.amount)} for ${k.name} is paid (${pay ? pay.method + ', ' + fd(pay.paid_at) + ', receipt ' + pay.receipt_no : 'recorded'}). Thank you! 🙏` : `${what} for ${k.name}: ${inr(bal(d))} pending${d.status === 'partial' ? ' (part paid: ' + inr(paidOf(d)) + ')' : ''}, ${d.status === 'overdue' ? 'it was due on' : 'due by'} ${fd(d.due_date)}. You can pay in cash at the office or by UPI.`; }
    } else {
      const di = DAYFULL.findIndex(d => ql.includes(d)); const today = toDate(T).getDay();
      const tm = /tomorrow/.test(ql) ? (today + 1) % 7 : /today/.test(ql) ? today : di;
      if (tm >= 0 && /class|timing|open|holiday|batch|is there/.test(ql)) {
        it = 'child.schedule'; const bs = S.batches.filter(b => b.cls === k.cls && b.days.includes(tm)); const dn = DAYN[tm];
        txt = tm === 0 && !bs.length ? 'No, Sunday is a holiday — there is no class. 🙂' : bs.length ? `Yes, ${k.name.split(' ')[0]} has class on ${dn}:\n` + bs.map(b => `• ${b.subject}, ${b.time}`).join('\n') : `${k.cls} has no class scheduled on ${dn}.`;
      } else if (/timing|time|schedule|when/.test(ql) && /class|batch/.test(ql)) {
        it = 'child.schedule'; txt = `${k.cls} timetable:\n` + S.batches.filter(b => b.cls === k.cls).map(b => `• ${b.subject}: ${b.days.map(d => DAY[d]).join(', ')} · ${b.time}`).join('\n');
      }
    }
    if (it) { tr.push([`Intent: ${it} → SQL (scoped to own child)`, 'or']); return { text: txt, trace: tr, intent: it }; }
    const rag = ragAnswer(q, tr); if (rag) return { text: rag, trace: tr, intent: 'rag' };
    tr.push([`Unsure → handed to ${CN}`, 'yl']);
    return { text: `I'm not fully sure about this one, so I've passed your question to the ${CN} office. They'll reply here soon.`, trace: tr, handover: true };
  }

  /** Unknown number (admission enquiry). Returns lead changes for the caller to save. */
  function askNew(q, lead) {
    const tr = []; const ql = q.toLowerCase(); const c = classify(q); const upd = {};
    tr.push([`Related check: ${c.related ? 'related' : 'not related'} (${c.conf})`, c.related ? 'gr' : 'rd']);
    if (lead.isNew) tr.push(['enquiry.created', 'or']);
    if (!c.related) return { text: `Hi! This is ${CN}. I can help with courses, batch timings, fees and admissions. ${ASKCLASS}`, trace: tr, lead: upd };
    const own = classesIn(q); const ownName = own.length ? ((S.classes || []).find(c => c.label === own[0])?.name || own[0]) : null;
    const m = ownName ? null : ql.match(/\b(?:class|std|grade)\s*(\d{1,2})\b|\b(\d{1,2})(?:st|nd|rd|th)\b/); const brd = (ql.match(/cbse|icse|igcse|state board|state|ib\b|karnataka puc/) || [])[0];
    if (ownName || m || brd) {
      const base = ownName || (m ? 'Class ' + (m[1] || m[2]) : (lead.course === 'Not shared yet' ? '' : lead.course.split(' · ')[0]));
      upd.course = [base, brd ? brd.toUpperCase() : ''].filter(Boolean).join(' · ') || lead.course; tr.push(['Lead updated: course', 'or']);
    }
    const loc = [o.centreAddress, 'open Mon–Sat'].filter(Boolean).join(' · ');
    if (/demo|visit|trial|book|meet|come/.test(ql)) {
      if (lead.stage === 'New') upd.stage = 'Demo booked'; upd.next_followup = addDaysISO(T, 1); tr.push(['Lead → Demo booked', 'or']);
      const course = upd.course || lead.course;
      return { text: `Done ✅ I've noted your visit request. The office will confirm a time with you on this chat.${o.centreAddress ? `\nCentre: ${loc}.` : ''}${course === 'Not shared yet' ? '\n\n' + ASKCLASS : ''}`, trace: tr, lead: upd };
    }
    const rag = ragAnswer(q, tr);
    if (rag) return { text: rag + ((upd.stage || lead.stage) === 'New' ? '\n\nWould you like to book a visit to the centre? Just reply "book a visit".' : ''), trace: tr, lead: upd };
    tr.push([`Unsure → handed to ${CN}`, 'yl']);
    return { text: 'Let me check with the office and get back to you here.', trace: tr, handover: true, lead: upd };
  }

  /** Starter plan: numbered WhatsApp menu instead of AI. */
  const MENU = { '1': 'marks', '2': 'fee pending', '3': 'attendance', '4': 'class timings', '5': 'upcoming test', '6': 'notices' };
  function menuParent(pid, q) {
    const key = q.trim().replace(/[^0-9]/g, '');
    if (MENU[key]) { const r = askParent(pid, MENU[key]); r.trace = [['Menu option ' + key, 'bl'], ...r.trace.slice(1)]; return r; }
    return { text: `Hello from ${CN}! Reply with a number:\n1 · Marks\n2 · Fees\n3 · Attendance\n4 · Class timings\n5 · Upcoming tests\n6 · Notices\n\nFor anything else, the office will reply here.`, trace: [['Menu shown', 'bl']], handover: !!q.trim() && !/^(hi|hello|menu|hey)\b/i.test(q.trim()) && q.trim().length > 12 };
  }

  // ---- voice / typed marks parser ----
  function parseVoice(text, teacherId) {
    const t = wordsToNum(text.replace(/[–—]/g, '-')); const out = { raw: text, rows: [], errors: [] };
    const mine = S.batches.filter(b => !teacherId || b.teacher_id === teacherId); let bs = batchIn(t).filter(b => mine.includes(b));
    if (bs.length !== 1) { const byCls = bs.length ? bs : mine.filter(b => batchIn(t.replace(/\b(maths?|mathematics|science|physics|chemistry|english)\b/gi, '')).includes(b)); bs = byCls.length === 1 ? byCls : bs; }
    if (bs.length !== 1 && mine.length === 1) bs = mine;
    out.batch_id = bs.length === 1 ? bs[0].id : null;
    if (!out.batch_id) out.errors.push(bs.length ? 'Which batch? I heard more than one.' : "Couldn't find one of your batches (say e.g. \"10th A, Maths\").");
    const mx = t.match(/out of\s*(\d+)/i); out.max = mx ? +mx[1] : null;
    const tn = t.match(/((?:unit|weekly|class|revision|monthly|surprise|mid[\s-]?term|chapter)\s*(?:test|exam)\s*\d*|quiz\s*\d*|test\s*\d+)/i);
    out.name = tn ? tn[1].trim().replace(/\s+/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : 'Class Test';
    const ai = t.search(/\babsent(ees)?\b/i); const off = mx ? t.indexOf(mx[0]) + mx[0].length : 0;
    const markPart = t.slice(off).slice(0, ai >= 0 ? ai - off : undefined);
    const pool = out.batch_id ? studentsOf(batch(out.batch_id)) : [];
    const re = /([A-Za-z][A-Za-z.']+(?:\s+[A-Z][a-z]+)?)\s*(?:got|scored|has|gets|is|-|:|=)?\s*(\d{1,3}(?:\.5)?)/g; let m;
    const skip = /^(and|test|unit|out|of|marks?|scored|got|class|today|maths?|science|physics|the|for|in)$/i;
    if (mx || !/\babsent/i.test(t) || ai > 0) while ((m = re.exec(markPart))) {
      let nm = m[1].trim(); if (skip.test(nm)) continue; nm = nm.replace(/^(and|&)\s+/i, ''); const f = fuzzy(nm, pool);
      out.rows.push({ kind: 'mark', heard: `${nm} ${m[2]}`, sid: f.s ? f.s.id : '', score: +m[2], sim: f.sim, status: f.status });
    }
    if (ai >= 0) {
      const tail = t.slice(ai).replace(/^\s*absent(ees)?\s*(today|students)?\s*(are|is|were)?\s*[:-]?/i, '');
      tail.split(/,|\band\b|&|\./i).map(x => x.trim()).filter(x => x && !/^(today|nobody|none|no one)$/i.test(x)).forEach(nm => { const f = fuzzy(nm, pool); out.rows.push({ kind: 'absent', heard: nm, sid: f.s ? f.s.id : '', sim: f.sim, status: f.status }); });
      out.hasAbsent = true;
    }
    out.rows.forEach(r => { if (r.kind === 'mark' && out.max && r.score > out.max) { r.status = 'nomatch'; r.warn = `more than ${out.max}`; } });
    if (!out.rows.length) out.errors.push('No names with marks or absentees heard.');
    return out;
  }

  return { classify, classesIn, retrieve, askOwner, askParent, askNew, menuParent, parseVoice, studentsOf, batch, examAvg, bLabel, kbFacts: { listJoin, DAYN } };
}

/** Default knowledge documents for a new centre (built from its own batches and fee plans). */
export function starterKnowledge(c, batches, plans) {
  const docs = [];
  const kindName = { tuition: 'tuition centre', coaching: 'coaching institute', computer: 'computer training institute', language: 'language and spoken English institute', arts: 'music, dance and arts school', other: 'training institute' }[c.kind] || 'tuition centre';
  docs.push(['About ' + c.name, `${c.name} is a ${kindName}${c.city ? ' in ' + c.city : ''}.${c.address ? ' Address and location: ' + c.address + '.' : ''}${c.phone ? ' Contact phone number: ' + c.phone + '.' : ''} Weekly tests are held so students know where they stand. One-to-one help is available for students who need extra attention.`]);
  if (batches.length) docs.push(['Batch timings', batches.map(b => `${b.cls} ${b.subject} class is on ${listJoin(b.days.map(d => DAYN[d]))} from ${String(b.time_text || b.time || '').replace(' – ', ' to ')}.`).join(' ')]);
  if (plans.length) docs.push(['Fee rules', 'Fees: ' + listJoin(plans.map(f => feeSentence(f))) + '. Fees are due by the 10th of the month. Fees can be paid in cash at the office or by UPI. A receipt is given for every payment.']);
  return docs;
}
