/* 06-ai.js — Demo-mode AI (live mode asks the server): related check, intents, knowledge search. */
/* ============ AI: classifier + intents + RAG (stand-ins for DistilBERT / bge-small / pgvector / reranker) ============ */
const STOP=new Set('a an the is are was were be been to of in on for and or what which who whom how much many my me i you your our we it its this that there do does did has have had any all with by at from as can could will would please tell about get give show list kindly sir madam hi hello ok okay where when why there here he she his her him they them'.split(' '));
const stem=w=>w.length>4?w.replace(/(ings|ing|ies|es|s)$/,''):w;
const toks=s=>(String(s).toLowerCase().match(/[a-z0-9]+/g)||[]).filter(w=>!STOP.has(w)).map(stem);
const DOMAIN='mark score test exam fee paid pay attendance absent present class batch timing time holiday admission join demo visit course student teacher math maths science physics chemistry biology english kannada result report enquiry tuition centre center notice pending due average avg risk syllabus board cbse icse state puc leave receipt upi refund draft parent child son daughter today week month monday tuesday wednesday thursday friday saturday sunday open close address location phone fees unit weak improve topper rank homework doubt one-to-one session'.split(' ').map(stem);
function vocab(){const v=new Set(DOMAIN);S.knowledge_chunks.forEach(c=>toks(c.text).forEach(t=>v.add(t)));S.students.forEach(s=>toks(s.name).forEach(t=>v.add(t)));S.batches.forEach(b=>toks(b.cls).forEach(t=>v.add(t)));return v}
function classify(q){const t=toks(q);if(!t.length)return{related:false,conf:.9};const v=vocab();const hits=t.filter(w=>v.has(w)).length;const ratio=hits/t.length;return{related:hits>0&&ratio>=.25,conf:+(hits?Math.min(.99,.6+.4*ratio):.9).toFixed(2)}}
function retrieve(q){const qt=toks(q);const C=S.knowledge_chunks;const N=C.length;if(!N||!qt.length)return[];const df={};const ct=C.map(c=>{const t=toks(c.text);new Set(t).forEach(w=>df[w]=(df[w]||0)+1);return t});
 const idf=w=>Math.log(1+N/(1+(df[w]||0)));const vec=t=>{const v={};t.forEach(w=>v[w]=(v[w]||0)+1);for(const k in v)v[k]*=idf(k);return v};
 const qv=vec(qt),qn=Math.hypot(...Object.values(qv));const qb=new Set(qt.slice(1).map((w,i)=>qt[i]+' '+w));
 return C.map((c,i)=>{const v=vec(ct[i]);let dot=0;for(const k in qv)dot+=qv[k]*(v[k]||0);const cos=dot/(qn*Math.hypot(...Object.values(v))||1);
  const cb=new Set(ct[i].slice(1).map((w,j)=>ct[i][j]+' '+w));let bh=0;qb.forEach(b=>cb.has(b)&&bh++);return{c,score:cos+(qb.size?.15*bh/qb.size:0)}}).sort((a,b)=>b.score-a.score)}
function bestSentences(text,q){const qt=new Set(toks(q));const ss=text.match(/[^.!?]+[.!?]*/g)||[text];const sc=ss.map(s=>({s:s.trim(),k:toks(s).filter(w=>qt.has(w)).length}));const top=sc.filter(x=>x.k).sort((a,b)=>b.k-a.k).slice(0,2);return(top.length?ss.filter(s=>top.some(t=>t.s===s.trim())).map(s=>s.trim()):[ss[0].trim()]).join(' ')}
function ragAnswer(q,trace){const r=retrieve(q);const top=r[0];
 if(!top||top.score<.12){trace.push(['Vector search: no close match','yl']);return null}
 const doc=S.knowledge_docs.find(d=>d.id===top.c.doc_id);trace.push([`Vector search → "${doc.title}" (${top.score.toFixed(2)})`,'bl'],['Reranked top '+Math.min(3,r.length),'bl']);
 return bestSentences(top.c.text,q)}
function namesIn(q,pool){const ql=' '+q.toLowerCase().replace(/[^a-z ]/g,' ')+' ';return pool.filter(s=>{const f=s.name.toLowerCase().split(' ')[0];return ql.includes(' '+f+' ')||ql.includes(' '+f+'s ')})}
function batchIn(q){const ql=q.toLowerCase();const cm=ql.match(/\b(\d{1,2})\s*(?:st|nd|rd|th)?\s*(?:std|class)?\s*([a-d])\b/)||null;let cls=cm?`${cm[1]}th ${cm[2].toUpperCase()}`:/puc\s*(2|ii\b|two)/.test(ql)?'PUC 2':/puc\s*(1|i\b|one)/.test(ql)?'PUC 1':null;
 const sub=['maths','math','mathematics','science','physics','chemistry','english'].find(w=>new RegExp('\\b'+w+'\\b').test(ql));const subj=sub?(sub.startsWith('math')?'Maths':sub[0].toUpperCase()+sub.slice(1)):null;
 return S.batches.filter(b=>(!cls||b.cls===cls)&&(!subj||b.subject===subj)&&(cls||subj))}
function studentMarksText(s,q){const ser=seriesOf(s.id);const b=batchIn(q).filter(b=>b.cls===s.cls);const f=b.length?ser.filter(x=>b.some(y=>y.id===x.b.id)):ser;if(!f.length)return`No marks recorded yet for ${s.name}.`;
 const latest={};f.forEach(x=>latest[x.b.id]=x);return`${s.name} — latest marks:\n`+Object.values(latest).map(x=>`• ${x.b.subject}, ${x.e.name} (${fd(x.e.date)}): ${x.m.score}/${x.e.max_marks} (${x.pct}%)`).join('\n')}
function studentAttText(s){const a=attOf(s.id,30);return`${s.name} — last 30 days: present ${a.present} of ${a.total} classes (${a.pct??'–'}%).`+(a.absDates.length?`\nAbsent on: ${a.absDates.map(fd).join(', ')}.`:'\nNo absences. 👏')}

function askOwner(q){const tr=[];const c=classify(q);tr.push([`Related check: ${c.related?'related':'not related'} (${c.conf})`,c.related?'gr':'rd']);
 if(!c.related)return{text:"That doesn't look related to Sunrise Tutorials, so I won't guess. Ask me about students, marks, attendance, fees, enquiries or the centre's own knowledge.",trace:tr};
 const ql=q.toLowerCase();let it,txt;
 if(/(n'?t|not|un)\s*paid|unpaid|pending fee|fees? (pending|due)|overdue|not paid|hasn'?t paid|haven'?t paid|fee defaulter/.test(ql)){it='fees.unpaid';const u=unpaid();
  txt=u.length?`${new Set(u.map(d=>d.student_id)).size} students haven't fully paid (${inr(u.reduce((a,d)=>a+bal(d),0))} pending):\n`+u.map(d=>{const s=stu(d.student_id);return`• ${s.name} (${s.cls}) — ${inr(bal(d))}${d.status==='partial'?' balance (part paid)':''}, ${d.status==='overdue'?'overdue since '+fd(d.due_date):'due '+fd(d.due_date)}`}).join('\n'):'Everyone has paid this month. ✅'}
 else if(/absent/.test(ql)&&/(\d+)\s*\+?\s*(days?|times|classes)|more than|often/.test(ql)){it='attendance.absent_n';const n=+((ql.match(/(\d+)/)||[])[1]||3);
  const l=S.students.map(s=>({s,a:attOf(s.id,14)})).filter(x=>x.a.absent>=n).sort((a,b)=>b.a.absent-a.a.absent);
  txt=l.length?`Absent ${n}+ days in the last 2 weeks:\n`+l.map(x=>`• ${x.s.name} (${x.s.cls}) — ${x.a.absent} days: ${x.a.absDates.map(fd).join(', ')}`).join('\n'):`No student was absent ${n}+ days in the last 2 weeks.`}
 else if(/risk|dropping|struggl|weak student|falling/.test(ql)){it='analytics.at_risk';const r=atRisk();txt=r.length?'At-risk (marks down 10%+ and absent 3+ days):\n'+r.map(x=>`• ${x.s.name} (${x.s.cls}) — ${x.drop.b.subject} ${x.drop.p1}% → ${x.drop.p2}%, absent ${x.abs} days`).join('\n'):'No at-risk students right now.'}
 else if(/average|avg|mean/.test(ql)){it='marks.average';const bs=batchIn(q);const list=bs.length?bs:S.batches;
  txt=list.map(b=>{const ex=examsOf(b.id);if(!ex.length)return`• ${bLabel(b)}: no tests yet`;const l=ex.at(-1);return`• ${bLabel(b)} — ${l.name} (${fd(l.date)}): ${examAvg(l)}% average`+(ex.length>1?` (previous ${examAvg(ex.at(-2))}%)`:'')}).join('\n')}
 else if(/collect|received|income|how much.*(paid|fee)/.test(ql)&&!/who|pending/.test(ql)){it='fees.collection';const per=MON[TODAY.getMonth()];const ps=S.payments.filter(p=>p.paid_at.slice(0,7)===T.slice(0,7));const by={};ps.forEach(p=>by[p.method]=(by[p.method]||0)+p.amount);
  txt=`Collected this month: ${inr(ps.reduce((a,p)=>a+p.amount,0))} from ${ps.length} receipts`+(Object.keys(by).length?' ('+Object.entries(by).map(([k,v])=>k+' '+inr(v)).join(', ')+')':'')+`.\nStill pending: ${inr(unpaid().reduce((a,d)=>a+bal(d),0))}.`}
 else if(/upcoming|next test|next exam|tests? (this|next) week|exam schedule|scheduled test/.test(ql)){it='exams.upcoming';const u=upcoming();txt=u.length?'Upcoming tests:\n'+u.map(e=>`• ${bLabel(batch(e.batch_id))} — ${e.name}, ${DAY[new Date(e.date+'T00:00').getDay()]} ${fd(e.date)} (out of ${e.max_marks})`).join('\n'):'No tests scheduled. Add one in Marks & Exams.'}
 else if(/birthday/.test(ql)){it='students.birthdays';const b=birthdays(30);txt=b.length?'Birthdays in the next 30 days:\n'+b.map(x=>`• ${x.s.name} (${x.s.cls}) — ${fd(ymd(x.next))}${x.inDays===0?' (today 🎂)':''}`).join('\n'):'No birthdays in the next 30 days.'}
 else if(/(draft|write|prepare).*(notice|message|announcement)|holiday notice/.test(ql)){it='draft.notice';tr.push(['Template draft','bl']);
  txt=`Draft notice (edit, then send to all parents):\n\nDear Parents,\nSunrise Tutorials will remain closed on [date] on account of [occasion]. Regular classes resume on [date] as per the usual timetable.\nFor any questions, call 98765 43210.\n\n— Sunrise Tutorials`}
 else if(/today/.test(ql)&&/attend|absent|present/.test(ql)){it='attendance.today';const recs=S.attendance.filter(a=>a.date===T);
  txt=recs.length?`Today: ${recs.filter(a=>a.status==='P').length} present, ${recs.filter(a=>a.status==='A').length} absent.`+(recs.some(a=>a.status==='A')?'\nAbsent: '+recs.filter(a=>a.status==='A').map(a=>stu(a.student_id).name).join(', '):''):'Attendance has not been marked yet today.'}
 else if(/how many students|total students|student count|number of students/.test(ql)){it='students.count';txt=`${S.students.filter(s=>s.status==='active').length} active students: `+[...new Set(S.students.map(s=>s.cls))].map(c=>`${c} — ${S.students.filter(s=>s.cls===c&&s.status==='active').length}`).join(', ')}
 else if(/enquir|leads?\b|admission/.test(ql)&&!/how|process|join/.test(ql)){it='enquiries.summary';const st=['New','Demo booked','Follow-up','Joined'];txt='Enquiries: '+st.map(x=>`${x} ${S.leads.filter(l=>l.stage===x).length}`).join(' · ')+'\n'+S.leads.filter(l=>l.stage!=='Joined').map(l=>`• ${l.name} — ${l.course} (${l.stage}${l.next_followup?', follow up '+fd(l.next_followup):''})`).join('\n')}
 else{const ns=namesIn(q,S.students);if(ns.length){const s=ns[0];if(/attend|absent|present|leave/.test(ql)){it='student.attendance';txt=studentAttText(s)}else if(/fee|paid|pay/.test(ql)){it='student.fees';const d=dueOf(s.id);txt=`${s.name}: ${d.period} fee ${inr(d.amount)} — ${d.status}.`}else{it='student.marks';txt=studentMarksText(s,q)}}}
 if(it){tr.push([`Intent: ${it} → SQL`,'or']);return{text:txt,trace:tr}}
 const rag=ragAnswer(q,tr);if(rag)return{text:rag,trace:tr};tr.push(['Unsure → no guess','yl']);
 return{text:"I'm not sure about that from Sunrise Tutorials' data or uploaded knowledge. Try rephrasing, or upload a document that covers it in Knowledge.",trace:tr}}

function askParent(pid,q){const tr=[];const kids=childrenOf(pid);const ql=q.toLowerCase();const c=classify(q);tr.push([`Related check: ${c.related?'related':'not related'} (${c.conf})`,c.related?'gr':'rd']);
 if(!c.related)return{text:"Sorry, I can only help with Sunrise Tutorials questions — your child's marks, attendance, fees, class timings or admissions.",trace:tr};
 const others=namesIn(q,S.students.filter(s=>!kids.includes(s)));if(others.length&&!namesIn(q,kids).length){tr.push(['Privacy guard: other child','rd']);return{text:`For privacy, I can only share details about ${kids.map(k=>k.name.split(' ')[0]).join(' / ')}.`,trace:tr}}
 const k=kids[0];let it,txt;
 if(/next test|upcoming|when is the (test|exam)|exam date|test date|any test/.test(ql)){it='child.upcoming';const u=upcoming(S.batches.filter(b=>b.cls===k.cls).map(b=>b.id));txt=u.length?`Upcoming tests for ${k.name.split(' ')[0]}:\n`+u.map(e=>`• ${batch(e.batch_id).subject} — ${e.name}, ${DAY[new Date(e.date+'T00:00').getDay()]} ${fd(e.date)} (out of ${e.max_marks})`).join('\n'):'No tests are scheduled right now.'}
 else if(/notice|announcement|any news|update|circular|meeting|ptm/.test(ql)){it='child.notices';const n=noticesFor(k.cls).slice(0,3);txt=n.length?n.map(x=>`📢 ${x.title} (${fd(x.date)})\n${x.text}`).join('\n\n'):'There are no new notices.'}
 else if(/mark|score|test|exam|result|how.*doing|performance/.test(ql)){it='child.marks';txt=studentMarksText(k,q)}
 else if(/absent|attend|present|leave|miss/.test(ql)){it='child.attendance';txt=studentAttText(k)}
 else if(/fee|pay|paid|due|pending|balance|receipt/.test(ql)){it='child.fees';const d=dueOf(k.id);const pay=S.payments.filter(p=>p.due_id===d.id).at(-1);
  txt=d.status==='paid'?`${d.period} fee of ${inr(d.amount)} for ${k.name} is paid (${pay?pay.method+', '+fd(pay.paid_at)+', receipt '+pay.receipt_no:'recorded'}). Thank you! 🙏`:`${d.period} fee for ${k.name}: ${inr(bal(d))} pending${d.status==='partial'?' (part paid: '+inr(paidOf(d))+')':''}, ${d.status==='overdue'?'it was due on':'due by'} ${fd(d.due_date)}. You can pay in cash at the office or by UPI.`}
 else{const di=DAYFULL.findIndex(d=>ql.includes(d));const tm=/tomorrow/.test(ql)?(TODAY.getDay()+1)%7:/today/.test(ql)?TODAY.getDay():di;
  if(tm>=0&&/class|timing|open|holiday|batch|is there/.test(ql)){it='child.schedule';const bs=S.batches.filter(b=>b.cls===k.cls&&b.days.includes(tm));
   txt=tm===0?'No, Sunday is a holiday — there is no class. 🙂':bs.length?`Yes, ${k.name.split(' ')[0]} has class on ${DAYFULL[tm][0].toUpperCase()+DAYFULL[tm].slice(1)}:\n`+bs.map(b=>`• ${b.subject}, ${b.time}`).join('\n'):`${k.cls} has no class scheduled on ${DAYFULL[tm][0].toUpperCase()+DAYFULL[tm].slice(1)}.`}
  else if(/timing|time|schedule|when/.test(ql)&&/class|batch/.test(ql)){it='child.schedule';txt=`${k.cls} timetable:\n`+S.batches.filter(b=>b.cls===k.cls).map(b=>`• ${b.subject}: ${b.days.map(d=>DAY[d]).join(', ')} · ${b.time}`).join('\n')}}
 if(it){tr.push([`Intent: ${it} → SQL (scoped to own child)`,'or']);return{text:txt,trace:tr}}
 const rag=ragAnswer(q,tr);if(rag)return{text:rag,trace:tr};
 tr.push(['Unsure → handed to Sunrise Tutorials','yl']);return{text:"I'm not fully sure about this one, so I've passed your question to the Sunrise Tutorials office. They'll reply here soon.",trace:tr,handover:true}}

function askNew(q){const tr=[];const ql=q.toLowerCase();const c=classify(q);tr.push([`Related check: ${c.related?'related':'not related'} (${c.conf})`,c.related?'gr':'rd']);
 let lead=S.leads.find(l=>l.id==='lnew');if(!lead){lead={id:'lnew',centre_id:'c1',name:'New WhatsApp enquiry',whatsapp_no:'99000 12345',course:'Not shared yet',stage:'New',next_followup:ymd(addDays(1))};S.leads.unshift(lead);log(S,'system','enquiry.created — new WhatsApp number 99000 12345','leads');tr.push(['enquiry.created','or'])}
 if(!c.related)return{text:"Hi! This is Sunrise Tutorials. I can help with courses, batch timings, fees and admissions. Which class and board is your child in?",trace:tr};
 const m=ql.match(/\b(8|9|10)(?:th)?\b|puc\s*(1|2|i{1,2})/);const brd=(ql.match(/cbse|icse|state|karnataka puc/)||[])[0];
 if(m||brd){lead.course=(m?(m[1]?'Class '+m[1]:'PUC '+(m[2].length>1||m[2]==='2'?'2':'1')):lead.course.split(' · ')[0])+(brd?' · '+brd.toUpperCase():'');tr.push(['Lead updated: course','or'])}
 if(/demo|visit|trial|book|meet|come/.test(ql)){if(lead.stage==='New')lead.stage='Demo booked';lead.next_followup=ymd(addDays(1));log(S,'system',`Lead ${lead.whatsapp_no} → Demo booked`,'leads');tr.push(['Lead → Demo booked','or']);
  return{text:`Done ✅ I've noted your visit request. The office will confirm a time with you on this chat.\nCentre: 1st Main Road, Bengaluru. Open Mon–Sat, 10 AM – 9 PM.${lead.course==='Not shared yet'?"\n\nWhich class and board is your child in?":''}`,trace:tr}}
 const rag=ragAnswer(q,tr);if(rag)return{text:rag+(lead.stage==='New'?"\n\nWould you like to book a visit to the centre? Just reply \"book a visit\".":''),trace:tr};
 tr.push(['Unsure → handed to Sunrise Tutorials','yl']);return{text:"Let me check with the office and get back to you here.",trace:tr,handover:true}}

