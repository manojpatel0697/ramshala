/* 05-queries.js — Read helpers over S: students of a batch, attendance %, fee balances, at-risk students. */
/* ============ QUERIES ============ */
const user=id=>S.users.find(u=>u.id===id)||{name:'System'};
const batch=id=>S.batches.find(b=>b.id===id);
const stu=id=>S.students.find(s=>s.id===id);
const bLabel=b=>`${b.cls} · ${b.subject}`;
const studentsOf=b=>S.students.filter(s=>s.cls===b.cls&&s.status==='active');
const parentOf=sid=>{const l=S.student_parents.find(x=>x.student_id===sid);return l&&S.parents.find(p=>p.id===l.parent_id)};
const childrenOf=pid=>S.student_parents.filter(x=>x.parent_id===pid).map(x=>stu(x.student_id));
const since=n=>ymd(addDays(-n));
function attOf(sid,days=30){const a=S.attendance.filter(x=>x.student_id===sid&&x.date>=since(days));const p=a.filter(x=>x.status==='P').length;return{total:a.length,present:p,absent:a.length-p,pct:a.length?Math.round(100*p/a.length):null,absDates:a.filter(x=>x.status==='A').map(x=>x.date).sort()}}
const hasMarks=e=>S.marks.some(m=>m.exam_id===e.id);
const examsOf=bid=>S.exams.filter(e=>e.batch_id===bid&&hasMarks(e)).sort((a,b)=>a.date<b.date?-1:1);
const upcoming=(bids)=>S.exams.filter(e=>(!bids||bids.includes(e.batch_id))&&!hasMarks(e)&&e.date>=T).sort((a,b)=>a.date<b.date?-1:1);
const paidOf=d=>S.payments.filter(p=>p.due_id===d.id).reduce((a,p)=>a+p.amount,0);
const bal=d=>Math.max(0,d.amount-paidOf(d));
function syncDue(d){const p=paidOf(d);d.status=p>=d.amount?'paid':p>0?'partial':(T>d.due_date?'overdue':'due')}
const fmtN=n=>Number(n).toLocaleString('en-IN');
function birthdays(days=7){return S.students.filter(s=>s.status==='active'&&s.dob).map(s=>{const d=new Date(s.dob+'T00:00');let n=new Date(TODAY.getFullYear(),d.getMonth(),d.getDate());if(n<TODAY)n.setFullYear(n.getFullYear()+1);return{s,next:n,age:n.getFullYear()-d.getFullYear(),inDays:Math.round((n-TODAY)/864e5)}}).filter(x=>x.inDays<days).sort((a,b)=>a.inDays-b.inDays)}
const noticesFor=cls=>(S.notices||[]).filter(n=>n.target==='all'||n.target===cls).sort((a,b)=>a.date<b.date?1:-1);
const markOf=(eid,sid)=>S.marks.find(m=>m.exam_id===eid&&m.student_id===sid);
function seriesOf(sid){const out=[];S.batches.filter(b=>b.cls===stu(sid).cls).forEach(b=>examsOf(b.id).forEach(e=>{const m=markOf(e.id,sid);if(m)out.push({b,e,m,pct:Math.round(100*m.score/e.max_marks)})}));return out}
function avgPct(sid){const s=seriesOf(sid);return s.length?Math.round(s.reduce((a,x)=>a+x.pct,0)/s.length):null}
function examAvg(e){const ms=S.marks.filter(m=>m.exam_id===e.id);return ms.length?Math.round(100*ms.reduce((a,m)=>a+m.score,0)/ms.length/e.max_marks):null}
function atRisk(){const out=[];S.students.filter(s=>s.status==='active').forEach(s=>{const a=attOf(s.id,14);let drop=null;
 S.batches.filter(b=>b.cls===s.cls).forEach(b=>{const ser=examsOf(b.id).map(e=>({e,m:markOf(e.id,s.id)})).filter(x=>x.m);if(ser.length>=2){const p1=100*ser.at(-2).m.score/ser.at(-2).e.max_marks,p2=100*ser.at(-1).m.score/ser.at(-1).e.max_marks;if(p1-p2>=10&&(!drop||p1-p2>drop.d))drop={d:Math.round(p1-p2),b,p1:Math.round(p1),p2:Math.round(p2)}}});
 if(drop&&a.absent>=3)out.push({s,abs:a.absent,drop})});return out}
const dueOf=sid=>S.fee_dues.filter(d=>d.student_id===sid&&d.due_date.slice(0,7)<=T.slice(0,7)).sort((a,b)=>a.due_date<b.due_date?1:-1)[0];
const unpaid=()=>S.fee_dues.filter(d=>d.status!=='paid'&&d.due_date.slice(0,7)<=T.slice(0,7)&&stu(d.student_id));

