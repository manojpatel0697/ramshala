/* 04-demo-data.js — Demo mode (/#demo): the made-up Sunrise Tutorials centre stored in the browser. */
function seed(){
 const r=rng(42),s={seq:100,demo:true,rseq:0,centres:[{id:'c1',name:'Sunrise Tutorials',city:'Bengaluru',plan:'prototype',created_at:T}]};
 s.users=[{id:'u1',centre_id:'c1',name:'Lakshmi',phone:'98765 43210',role:'owner'},
  {id:'u2',centre_id:'c1',name:'Ravi Kumar',phone:'98450 10001',role:'teacher'},
  {id:'u3',centre_id:'c1',name:'Meena S',phone:'98450 10002',role:'teacher'},
  {id:'u4',centre_id:'c1',name:'Anitha R',phone:'98450 10003',role:'teacher'},
  {id:'u5',centre_id:'c1',name:'Prakash H',phone:'98450 10004',role:'teacher'}];
 const B=(id,cls,subject,teacher_id,days,time)=>({id,centre_id:'c1',cls,name:cls,subject,teacher_id,days,time});
 s.batches=[B('b1','10th A','Maths','u2',[1,3,5],'5:00 – 6:30 PM'),B('b2','10th A','Science','u3',[2,4,6],'5:00 – 6:30 PM'),
  B('b3','9th B','Maths','u2',[2,4,6],'4:00 – 5:30 PM'),B('b4','PUC 1','Physics','u3',[1,3,5],'6:45 – 8:15 PM'),
  B('b5','8th A','Maths','u5',[1,3,5],'4:00 – 5:00 PM'),B('b6','8th A','Science','u3',[2,4],'4:00 – 5:00 PM'),
  B('b7','9th B','Science','u3',[1,3],'4:00 – 5:30 PM'),B('b8','10th A','English','u4',[6],'3:00 – 4:30 PM'),
  B('b9','PUC 1','Chemistry','u4',[2,4,6],'6:45 – 8:15 PM'),B('b10','PUC 2','Physics','u3',[2,4,6],'7:00 – 8:30 PM'),
  B('b11','PUC 2','Maths','u5',[1,3,5],'6:45 – 8:15 PM'),B('b12','PUC 1','Maths','u5',[2,4,6],'5:00 – 6:30 PM')];
 const roster={'8th A':[['Aarav K','Mr. Kiran Kumar'],['Ishita Rao','Mrs. Smitha Rao'],['Yash Patil','Mr. Sandeep Patil'],['Bhavana S','Mrs. Shilpa S'],['Rakesh N','Mr. Nagaraj N'],['Tanvi Hegde','Mrs. Rekha Hegde'],['Chirag M','Mr. Mahesh M']],
  '9th B':[['Ananya Iyer','Mrs. Radha Iyer'],['Rohan Das','Mr. Amit Das'],['Pooja Shetty','Mrs. Sudha Shetty'],['Varun Naik','Mr. Prakash Naik'],['Kavya Murthy','Mr. Shankar Murthy'],['Nikhil Joshi','Mrs. Anita Joshi'],['Shreya Kulkarni','Mrs. Vidya Kulkarni'],['Abhishek Gowda','Mr. Ramesh Gowda'],['Nandini R','Mrs. Roopa R']],
  '10th A':[['Rahul Sharma','Mr. Suresh Sharma'],['Priya Nair','Mrs. Lakshmi Nair'],['Arjun Rao','Mr. Venkatesh Rao'],['Kiran Gowda','Mr. Manjunath Gowda'],['Sneha Reddy','Mrs. Kavitha Reddy'],['Aditya Bhat','Mr. Ganesh Bhat'],['Divya Hegde','Mrs. Shobha Hegde'],['Manish Kumar','Mr. Ramesh Kumar'],['Vikram Shenoy','Mr. Dinesh Shenoy'],['Anjali Menon','Mrs. Asha Menon'],['Pranav Joshi','Mr. Girish Joshi'],['Swathi K','Mrs. Usha K']],
  'PUC 1':[['Harsha V','Mr. Vasudev'],['Lakshmi P','Mrs. Padma'],['Siddharth M','Mr. Mohan'],['Meghana K','Mrs. Kumari'],['Tejas R','Mr. Raghu'],['Deepak S','Mr. Srinivas'],['Sahana B','Mrs. Bharathi'],['Karthik N','Mr. Narayan']],
  'PUC 2':[['Akshay R','Mr. Ravindra'],['Spoorthi M','Mrs. Manjula'],['Gautam P','Mr. Prasad'],['Rashmi K','Mrs. Kamala'],['Sunil D','Mr. Devaraj'],['Keerthana V','Mrs. Vanaja']]};
 const birthYear={'8th A':2013,'9th B':2012,'10th A':2011,'PUC 1':2010,'PUC 2':2009};
 s.students=[];s.parents=[];s.student_parents=[];s.consents=[];let n=0;
 for(const cls of ['10th A','9th B','PUC 1','8th A','PUC 2']){roster[cls].forEach(([nm,pn],i)=>{n++;const sid='s'+n,pid='p'+n;const b=s.batches.find(b=>b.cls===cls);const by=birthYear[cls];
  const soon=nm.startsWith('Priya')?2:nm.startsWith('Varun')?5:nm.startsWith('Ishita')?0:null;
  const dob=soon!=null?ymd(new Date(by,addDays(soon).getMonth(),addDays(soon).getDate())):`${by}-${pad(1+Math.floor(r()*12))}-${pad(1+Math.floor(r()*28))}`;
  s.students.push({id:sid,centre_id:'c1',batch_id:b.id,cls,roll_no:i+1,name:nm,dob,status:'active',ability:.5+r()*.42,joined:'2026-06-01'});
  s.parents.push({id:pid,centre_id:'c1',name:pn,whatsapp_no:'9'+(8+Math.floor(r()*2))+String(Math.floor(r()*900)+100)+' '+String(10000+Math.floor(r()*89999)),language:r()<.3?'kn':'en'});
  s.student_parents.push({student_id:sid,parent_id:pid,relation:pn.startsWith('Mrs')?'Mother':'Father'});
  s.consents.push({id:'k'+n,parent_id:pid,granted_at:'2026-06-01',revoked_at:null,channel:'whatsapp'})})}
 const sid=nm=>s.students.find(x=>x.name.startsWith(nm)).id;
 const ay=TODAY.getMonth()>=5?TODAY.getFullYear():TODAY.getFullYear()-1;const start=new Date(ay,5,1);
 /* attendance: last ~10 weeks of class days */
 const days=[];for(let i=1;i<=70;i++){const d=addDays(-i);if(d<start)break;if(d.getDay())days.push(d)}
 const cut14=addDays(-14);s.attendance=[];
 const forcedN={[sid('Kiran')]:4,[sid('Rohan')]:3};
 s.students.forEach(st=>{const bs=s.batches.filter(b=>b.cls===st.cls);const mine=days.filter(d=>bs.some(b=>b.days.includes(d.getDay())));
  const recent=mine.filter(d=>d>=cut14);const fa=forcedN[st.id]?new Set(recent.filter((_,i)=>i%2===0).slice(0,forcedN[st.id]).map(ymd)):null;let rc=0;
  mine.forEach(d=>{const k=ymd(d);const bb=bs.find(b=>b.days.includes(d.getDay()));let A;
   if(fa)A=d>=cut14?fa.has(k):r()<.04;else{A=r()<(st.ability<.6?.07:.035);if(A&&d>=cut14){if(rc>=2)A=false;else rc++}}
   s.attendance.push({id:'a'+(++s.seq),student_id:st.id,batch_id:bb.id,date:k,status:A?'A':'P',source:r()<.5?'tap':'voice',marked_by:bb.teacher_id})})});
 /* exams: monthly tests, mid-term, unit tests */
 const tests=[['Monthly Test 1',new Date(ay,6,18),25,'tap'],['Monthly Test 2',new Date(ay,7,22),25,'tap'],['Mid-term Exam',new Date(ay,8,24),100,'ocr'],['Unit Test 1',addDays(-21),50,'tap'],['Unit Test 2',addDays(-7),50,'voice']].filter(t=>t[1]>=start&&t[1]<TODAY).sort((a,b)=>a[1]-b[1]);
 s.exams=[];s.marks=[];
 s.batches.forEach(b=>{tests.forEach(([nm,dt,mx,src],k)=>{const e={id:'e'+(++s.seq),batch_id:b.id,name:nm,subject:b.subject,max_marks:mx,date:ymd(dt)};s.exams.push(e);const last=k===tests.length-1,prev=k===tests.length-2;
  s.students.filter(x=>x.cls===b.cls).forEach(st=>{let p=Math.min(.98,Math.max(.25,st.ability+(k-2)*.012+(r()-.5)*.14));let sc=Math.round(mx*p);
   if(b.id==='b1'&&st.name.startsWith('Kiran')){if(prev)sc=41;if(last)sc=31}if(b.id==='b3'&&st.name.startsWith('Rohan')){if(prev)sc=40;if(last)sc=29}
   s.marks.push({id:'m'+(++s.seq),exam_id:e.id,student_id:st.id,score:sc,source:src,confirmed_by:b.teacher_id,confirmed_at:e.date})})})});
 s.batches.forEach((b,i)=>s.exams.push({id:'e'+(++s.seq),batch_id:b.id,name:'Unit Test 3',subject:b.subject,max_marks:50,date:ymd(addDays(4+(i%6)))}));
 /* fees: every month since June */
 s.fee_plans=[['8th A',2500],['9th B',3000],['10th A',3500],['PUC 1',4500],['PUC 2',4500]].map(([c,a],i)=>({id:'f'+(i+1),centre_id:'c1',name:c+' · monthly',cls:c,amount:a,cycle:'monthly'}));
 s.fee_dues=[];s.payments=[];
 const months=[];for(let m=new Date(start);m<=TODAY;m=new Date(m.getFullYear(),m.getMonth()+1,1))months.push(new Date(m));
 const unpaidNow=['Kiran','Manish','Rohan','Tejas','Gautam'];
 months.forEach((m,mi)=>{const cur=mi===months.length-1,prevM=mi===months.length-2;const due=new Date(m.getFullYear(),m.getMonth(),10);
  s.students.forEach(st=>{const fp=s.fee_plans.find(f=>f.cls===st.cls);const d={id:'d'+(++s.seq),student_id:st.id,plan_id:fp.id,period:MON[m.getMonth()]+' '+m.getFullYear(),due_date:ymd(due),amount:fp.amount,status:'due'};
   let pay=fp.amount;if(cur&&unpaidNow.some(x=>st.name.startsWith(x)))pay=0;if(cur&&st.name.startsWith('Nikhil'))pay=1500;if(prevM&&st.name.startsWith('Manish'))pay=0;
   if(cur&&st.name.startsWith('Kiran'))pay=0;
   if(pay){let pd=addDays(Math.floor(r()*14)-9,due);if(pd>=TODAY)pd=addDays(-1-Math.floor(r()*3));if(pd<m)pd=new Date(m);
    s.payments.push({id:'y'+(++s.seq),due_id:d.id,amount:pay,method:r()<.55?'UPI':'Cash',txn_ref:'',paid_at:ymd(pd),received_by:'u1'})}
   d.status=pay>=fp.amount?'paid':pay>0?'partial':(T>d.due_date?'overdue':'due');s.fee_dues.push(d)})});
 s.payments.sort((a,b)=>a.paid_at<b.paid_at?-1:1).forEach(p=>{p.receipt_no=nextReceipt(s,p.paid_at);if(p.method==='UPI')p.txn_ref='UPI'+String(Math.floor(r()*9e8)+1e8)});
 /* enquiries */
 const L=(name,w,course,stage,f)=>({id:'l'+(++s.seq),centre_id:'c1',name,whatsapp_no:w,course,stage,next_followup:f==null?'':ymd(addDays(f))});
 s.leads=[L('Mrs. Kavitha','98450 11223','Class 10 · CBSE','New',1),L('Mr. Irfan Ahmed','99860 23411','Class 8 · State','New',1),L('Mrs. Deepa','90360 77120','PUC 1 · Karnataka PUC','New',0),
  L('Mr. Prakash','99001 44556','PUC 1 · Karnataka PUC','Demo booked',2),L('Mrs. Sowmya','97391 55402','Class 9 · ICSE','Demo booked',3),
  L('Mrs. Rekha','97412 77889','Class 8 · State','Follow-up',3),L('Mr. Naveen','98808 61230','Class 10 · State','Follow-up',1),L('Mrs. Farzana','95911 40087','PUC 2 · Karnataka PUC','Follow-up',4),
  L('Mr. Anand','90080 33221','Class 9 · ICSE','Joined',null),L('Mrs. Geetha','96635 12098','Class 8 · CBSE','Joined',null)];
 /* WhatsApp history */
 const M=(pid,dir,text,time,extra)=>Object.assign({id:'mg'+(++s.seq),centre_id:'c1',parent_id:pid,direction:dir,template:dir==='out'?'ai_reply':'',status:dir==='out'?'sent':'received',cost:0,text,time},extra||{});
 const pk=nm=>s.student_parents.find(x=>x.student_id===sid(nm)).parent_id;
 s.messages=[M(pk('Rahul'),'in','Will there be class on Kannada Rajyotsava?','31 Oct, 19:42'),M(pk('Rahul'),'out','No, the centre is closed on 1 November for Kannada Rajyotsava. Classes resume on the next working day.','31 Oct, 19:42'),
  M(pk('Kiran'),'in','Kiran was unwell this week, sorry for the absence. Please share the notes.','14 Nov, 08:15',{handover:true,resolved:true}),M(pk('Kiran'),'out',"Thank you for letting us know. Get well soon, Kiran! Ravi sir will share the notes in class. — Sunrise Tutorials",'14 Nov, 10:02',{template:'owner_reply'}),
  M(pk('Rohan'),'in','Can Rohan get extra classes for maths before the test?',`${fd(T)}, 09:10`,{handover:true,resolved:false}),M(pk('Rohan'),'out',"I'm not fully sure about this one, so I've passed your question to the Sunrise Tutorials office. They'll reply here soon.",`${fd(T)}, 09:10`)];
 s.uploads=[];s.audit_log=[];
 s.notices=[{id:'n1',title:'Kannada Rajyotsava holiday',text:'The centre will remain closed on 1 November for Kannada Rajyotsava. Classes resume on the next working day.',target:'all',date:ymd(new Date(ay,9,30)),by:'u1'},
  {id:'n2',title:'Parent–teacher meeting',text:'Parent–teacher meeting for Class 10 on Saturday, 5 PM at the centre. Please attend to discuss Unit Test 2 results.',target:'10th A',date:ymd(addDays(-3)),by:'u1'},
  {id:'n3',title:'Unit Test 3 schedule',text:'Unit Test 3 for all classes starts next week. Syllabus: chapters covered till 20 November. Timetable will be shared in class.',target:'all',date:ymd(addDays(-1)),by:'u1'}];
 s.knowledge_docs=[];s.knowledge_chunks=[];
 kdocs(s).forEach(([t,x])=>addDoc(s,t,x,'u1',true));
 /* history in the audit log */
 const A=(uid,text,date,hh,entity)=>s.audit_log.push({id:'al'+(++s.seq),centre_id:'c1',user_id:uid,entity:entity||'',text,at:new Date(date+'T'+hh+':00').toISOString()});
 s.exams.filter(e=>s.marks.some(m=>m.exam_id===e.id)).forEach(e=>{const b=s.batches.find(x=>x.id===e.batch_id);const ms=s.marks.filter(m=>m.exam_id===e.id);A(b.teacher_id,`marks.confirmed — ${b.cls} · ${b.subject} ${e.name}: ${ms.length} students via ${ms[0].source}`,e.date,'19:30','marks')});
 s.payments.filter(p=>p.paid_at>=ymd(addDays(-10))).forEach(p=>{const d=s.fee_dues.find(x=>x.id===p.due_id);const st=s.students.find(x=>x.id===d.student_id);A('u1',`fee.paid — ${st.name} ₹${fmtN(p.amount)} (${p.method}), receipt ${p.receipt_no}`,p.paid_at,'18:'+pad(10+Math.floor(r()*40)),'fees')});
 s.notices.forEach(x=>A('u1',`Posted notice "${x.title}"`,x.date,'11:00','notices'));
 A('u1','Demo data loaded (all names and numbers are made up)',T,'00:00');
 s.audit_log.sort((a,b)=>a.at<b.at?1:-1);
 return s;
}
function emptySeed(){const s={seq:100,demo:false,rseq:0,centres:[{id:'c1',name:'Sunrise Tutorials',city:'Bengaluru',plan:'live',created_at:T}],users:[{id:'u1',centre_id:'c1',name:'Lakshmi',phone:'98765 43210',role:'owner'}],
 batches:[],students:[],parents:[],student_parents:[],consents:[],attendance:[],exams:[],marks:[],fee_plans:[],fee_dues:[],payments:[],leads:[],messages:[],uploads:[],audit_log:[],knowledge_docs:[],knowledge_chunks:[],notices:[]};
 kdocs(s).filter(([t])=>/^About|^Admissions/.test(t)).forEach(([t,x])=>addDoc(s,t,x,'u1',true));log(s,'u1','Started with empty data for real use');return s}
const DAYN=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const listJoin=a=>a.length<2?a.join(''):a.slice(0,-1).join(', ')+' and '+a.at(-1);
function kdocs(s){return[
['About Sunrise Tutorials',`Centre timings: Sunrise Tutorials is open Monday to Saturday, 10 AM to 9 PM. Sunday is a holiday. Address and location: the centre is on 1st Main Road, Bengaluru. Contact phone number: 98765 43210. We teach Class 8, 9, 10 and PUC students from ICSE, CBSE and State syllabus. Subjects: Mathematics, Science (Physics, Chemistry, Biology), English, Kannada, Sanskrit, Social Science and Computer Applications. One-to-one sessions are available for students who need extra attention. Weekly tests are held so students know where they stand.`],
['Batch timings',s.batches.map(b=>`${b.cls} ${b.subject} class is on ${listJoin(b.days.map(d=>DAYN[d]))} from ${b.time.replace(' – ',' to ')}.`).join(' ')+' There is no class on Sunday. Classes run as usual unless a holiday notice is sent.'],
['Fee rules (placeholder amounts)',(s.fee_plans.length?'Monthly tuition fee is '+listJoin(s.fee_plans.map(f=>`${fmtN(f.amount)} rupees for ${f.cls.replace(/^(\d+)th \w$/,'Class $1')}`))+'. ':'')+`Fees are due by the 10th of every month. Fees can be paid in cash at the office or by UPI. A receipt is given for every payment. Refund terms are given in writing at admission and on the disclosures page of the website.`],
['Admissions and visits',`Admissions are open for Class 8, 9, 10 and PUC. To join: call or send an enquiry with your child's class and board, visit the centre on 9th Main Road to meet the teachers, confirm batch timing and fees, then join the batch. Parents can book a visit or a trial class by replying with the child's class and board. We do not guarantee marks or ranks; results depend on the student's own effort.`],
['Holidays (placeholder)',`The centre is closed on Sundays and on public holidays such as Kannada Rajyotsava on 1 November, Christmas on 25 December and Sankranti in January. Classes resume on the next working day. A holiday notice is sent to all parents on WhatsApp before any extra holiday.`]]}

function nextReceipt(s,date){const d=new Date(date+'T00:00');const y=d.getMonth()>=3?d.getFullYear():d.getFullYear()-1;s.rseq=(s.rseq||0)+1;return`SR/${String(y).slice(2)}-${String(y+1).slice(2)}/${String(s.rseq).padStart(4,'0')}`}
function addDoc(s,title,text,by,quiet){const id='kd'+(++s.seq);s.knowledge_docs.push({id,centre_id:'c1',title,file_url:'',uploaded_by:by,text});
 const sents=text.replace(/\s+/g,' ').match(/[^.!?]+[.!?]*/g)||[text];let cur='';
 sents.forEach(x=>{if((cur+x).length>320&&cur){s.knowledge_chunks.push({id:'kc'+(++s.seq),doc_id:id,text:cur.trim()});cur=''}cur+=x});
 if(cur.trim())s.knowledge_chunks.push({id:'kc'+(++s.seq),doc_id:id,text:cur.trim()});
 if(!quiet)log(s,by,`Uploaded knowledge "${title}" (${s.knowledge_chunks.filter(c=>c.doc_id===id).length} chunks embedded)`);return id}
function log(s,uid,txt,entity){(s.audit_log=s.audit_log||[]).unshift({id:'al'+(++s.seq),centre_id:'c1',user_id:uid,entity:entity||'',text:txt,at:new Date().toISOString()})}
function save(){DIRTY.clear();try{localStorage.setItem(LS,JSON.stringify(S))}catch(e){}}
function load(){try{const x=localStorage.getItem(LS);if(x){S=JSON.parse(x);return}}catch(e){}S=seed();save()}

