/* 15-actions.js — User actions (clicks and changes). Demo actions change S locally; LIVE_ACT sends them to the server. */
/* ============ ACTIONS ============ */
/* Show a message without redrawing the screen when it goes away (so nothing typed is lost). */
function toast(t){U.toast=null;render();let el=document.getElementById('toastx');if(!el){el=document.createElement('div');el.id='toastx';el.className='toast';el.setAttribute('role','status');el.setAttribute('aria-live','polite');document.body.appendChild(el)}el.textContent=t;clearTimeout(toast.h);toast.h=setTimeout(()=>el.remove(),2600)}
function scrollChats(){const w=document.getElementById('wab');if(w)w.scrollTop=w.scrollHeight;const o=document.getElementById('ochat');if(o)o.scrollTop=o.scrollHeight}
const val=id=>(document.getElementById(id)||{}).value||'';
const ACT={
 ckall:()=>{try{localStorage.setItem('rs-consent','all')}catch(e){}U.consentAsk=false;loadAnalytics();render()},
 ckessential:()=>{try{localStorage.setItem('rs-consent','essential')}catch(e){}U.consentAsk=false;render()},
 lwmenu:()=>{U.menu=!U.menu;render()},
 cookieprefs:()=>{try{localStorage.removeItem('rs-consent')}catch(e){}U.consentAsk=true;render()},
 home:()=>{U.page='home';U.role=null;U.open=null;try{history.replaceState(null,'',location.pathname)}catch(e){}render();scrollTo(0,0)},
 demo:()=>{U.page='demo';try{location.hash='demo'}catch(e){}render();scrollTo(0,0)},
 scroll:a=>{U.menu=false;render();const el=document.getElementById(a.dataset.to);if(el)el.scrollIntoView({behavior:'smooth'})},
 bill:a=>{U.bill=a.dataset.v;render()},
 login:a=>{U.role=a.dataset.r;U.view='dashboard';render();scrollTo(0,0)},logout:()=>{U.role=null;U.open=null;render()},
 reset:()=>{U.confirmReset=false;try{localStorage.removeItem(LS)}catch(e){}S=seed();save();Object.assign(U,{feeF:null,ocrScores:null,voice:null,ocr:null,ocrImg:null,tap:{},ownerChat:[],contact:null,open:null});toast('Demo data reset')},
 nav:a=>{DIRTY.clear();U.view=a.dataset.v;U.adding=U.addingLead=false;render();scrollTo(0,0)},
 open:a=>{U.open=a.dataset.id;render()},close:()=>{U.open=null;render()},closebg:(a,e)=>{if(e.target===a){U.open=null;U.adding=false;U.paying=null;U.receipt=null;U.confirmDel=null;render()}},
 search:()=>{U.search=val('srch');render()},
 bt:a=>{U[a.dataset.k]=a.dataset.id;render()},
 addstu:()=>{if(!S.batches.length)return toast('Add a batch first in Teachers & Timetable');U.adding=!U.adding;render()},
 savestu:()=>{const n=val('an').trim(),c=val('ac'),pn=val('ap').trim(),w=val('aw').trim();if(!n||!pn||!/^\d[\d ]{9,11}$/.test(w))return toast('Enter student name, parent name and a 10-digit WhatsApp number');
  const b=S.batches.find(x=>x.cls===c);const sid='s'+(++S.seq),pid='p'+(++S.seq);S.students.push({id:sid,centre_id:'c1',batch_id:b.id,cls:c,roll_no:S.students.filter(s=>s.cls===c).length+1,name:n,dob:'',status:'active',ability:.7});
  S.parents.push({id:pid,centre_id:'c1',name:pn,whatsapp_no:w,language:'en'});S.student_parents.push({student_id:sid,parent_id:pid,relation:'Parent'});
  if(document.getElementById('ak').checked)S.consents.push({id:'k'+(++S.seq),parent_id:pid,granted_at:T,revoked_at:null,channel:'whatsapp'});
  const fp=S.fee_plans.find(f=>f.cls===c);const due=new Date(TODAY.getFullYear(),TODAY.getMonth(),10);if(fp)S.fee_dues.push({id:'d'+(++S.seq),student_id:sid,plan_id:fp.id,period:MON[due.getMonth()]+' '+due.getFullYear(),due_date:ymd(due<TODAY?TODAY:due),amount:fp.amount,status:'due'});
  log(S,'u1',`Added student ${n} (${c}), parent ${pn}`,'students');U.adding=false;save();toast(`${n} added to ${c}`)},
 paid:a=>{const d=S.fee_dues.find(x=>x.id===a.dataset.id);const m=val('pm-'+d.id)||'Cash';d.status='paid';S.payments.push({id:'y'+(++S.seq),due_id:d.id,amount:d.amount,method:m,txn_ref:'',paid_at:T});log(S,'u1',`fee.paid — ${stu(d.student_id).name} ${inr(d.amount)} (${m})`,'fees');save();toast(`Marked paid · receipt logged`)},
 addlead:()=>{U.addingLead=!U.addingLead;render()},
 savelead:()=>{const n=val('ln').trim();if(!n)return toast('Enter a name');S.leads.unshift({id:'l'+(++S.seq),centre_id:'c1',name:n,whatsapp_no:val('lw'),course:val('lc')||'—',stage:'New',next_followup:ymd(addDays(1))});log(S,'u1',`enquiry.created — ${n}`,'leads');U.addingLead=false;save();render()},
 mv:a=>{const st=['New','Demo booked','Follow-up','Joined'];const l=S.leads.find(x=>x.id===a.dataset.id);l.stage=st[Math.max(0,Math.min(3,st.indexOf(l.stage)+ +a.dataset.d))];if(l.stage==='Joined')l.next_followup='';log(S,'u1',`Lead ${l.name} → ${l.stage}`,'leads');save();render()},
 convert:a=>{const l=S.leads.find(x=>x.id===a.dataset.id);U.view='students';U.adding=true;render();document.getElementById('ap').value=l.name;document.getElementById('aw').value=l.whatsapp_no;l.student_id='pending';save()},
 oask:a=>{const q=(a.dataset.q||val('oq')).trim();if(!q)return;const r=askOwner(q);U.ownerChat.push({me:true,text:q},{text:r.text,trace:r.trace});render();scrollChats()},
 adddoc:()=>{const t=val('kt').trim(),x=val('kx').trim();if(!t||x.length<20)return toast('Add a title and some text');addDoc(S,t,x,'u1');save();toast('Saved — the AI can use it now')},
 deldoc:a=>{const d=S.knowledge_docs.find(x=>x.id===a.dataset.id);S.knowledge_docs=S.knowledge_docs.filter(x=>x!==d);S.knowledge_chunks=S.knowledge_chunks.filter(c=>c.doc_id!==d.id);log(S,'u1',`Removed knowledge "${d.title}"`);save();render()},
 hreply:a=>{const m=S.messages.find(x=>x.id===a.dataset.id);const t=val('hv-'+m.id).trim();if(!t)return toast('Type a reply');S.messages.push({id:'mg'+(++S.seq),centre_id:'c1',parent_id:m.parent_id,direction:'out',template:'owner_reply',status:'sent',cost:0,text:t,time:nowT()});m.resolved=true;log(S,'u1','Replied to a parent question on WhatsApp','messages');save();toast('Reply sent — see it in the Parent WhatsApp view')},
 tab:a=>{U.tab=a.dataset.t;render()},
 copy:a=>copyText(a.dataset.t),
 pay:a=>{U.paying=a.dataset.id;render()},closepay:()=>{U.paying=null;render()},closercpt:()=>{U.receipt=null;render()},
 savepay:()=>{const d=S.fee_dues.find(x=>x.id===U.paying);const amt=+val('pa');if(!(amt>0)||amt>bal(d))return toast(`Enter an amount between 1 and ${bal(d)}`);const dt=val('pdt')||T;
  const p={id:'y'+(++S.seq),due_id:d.id,amount:amt,method:val('pmd'),txn_ref:val('prf').trim(),paid_at:dt,received_by:'u1'};p.receipt_no=nextReceipt(S,dt);S.payments.push(p);syncDue(d);
  log(S,'u1',`fee.paid — ${stu(d.student_id).name} ${inr(amt)} (${p.method}), receipt ${p.receipt_no}`,'fees');U.paying=null;U.receipt=p.id;save();render()},
 rcpt:a=>{U.receipt=a.dataset.id;U.open=null;render()},
 pdfrcpt:a=>pdfReceipt(a.dataset.id),pdfsheet:a=>pdfFeeSheet(a.dataset.k),csv:()=>csvFees(),
 pdfrc:a=>{if(!can('reports'))return toast(upMsg('reports','Report cards'));const b=batch(a.dataset.id);pdfReportCards(studentsOf(b),`Report cards ${b.cls} ${fd(T)}.pdf`)},
 pdfrc1:a=>{if(!can('reports'))return toast(upMsg('reports','Report cards'));const s=stu(a.dataset.id);pdfReportCards([s],`Report card ${s.name}.pdf`)},
 pdfatt:()=>can('reports')?pdfAttendance(U.attBatch):toast(upMsg('reports','Monthly attendance registers')),
 addexam:()=>{const n=val('xn').trim(),d=val('xd'),m=+val('xm');if(!n||!d||!(m>0))return toast('Enter test name, date and max marks');if(d<T)return toast('Pick today or a future date');const b=batch(val('xb'));S.exams.push({id:'e'+(++S.seq),batch_id:b.id,name:n,subject:b.subject,max_marks:m,date:d});log(S,'u1',`Scheduled ${n} for ${bLabel(b)} on ${fd(d)}`,'exams');save();toast('Test scheduled')},
 delexam:a=>{S.exams=S.exams.filter(e=>e.id!==a.dataset.id);save();render()},
 addnotice:()=>{const t=val('nt').trim(),x=val('nx').trim();if(!t||!x)return toast('Add a title and message');(S.notices=S.notices||[]).push({id:'n'+(++S.seq),title:t,text:x,target:val('ng'),date:T,by:'u1'});log(S,'u1',`Posted notice "${t}"`,'notices');save();toast('Notice posted — parents can ask for it on WhatsApp')},
 delnotice:a=>{S.notices=S.notices.filter(n=>n.id!==a.dataset.id);save();render()},
 addteacher:()=>{const n=val('tn').trim(),ph=val('tp').trim();if(!n||!/^\d[\d ]{9,11}$/.test(ph))return toast('Enter name and 10-digit phone');S.users.push({id:'u'+(++S.seq),centre_id:'c1',name:n,phone:ph,role:'teacher'});log(S,'u1',`Added teacher ${n}`,'users');save();toast(n+' added')},
 addbatch:()=>{const c=val('bc').trim(),sb=val('bs').trim(),t=val('bt'),tm=val('bti').trim();const days=[...document.querySelectorAll('.bday:checked')].map(x=>+x.value);if(!c||!sb||!tm||!days.length)return toast('Fill class, subject, time and days');
  if(S.batches.some(b=>b.cls===c&&b.subject.toLowerCase()===sb.toLowerCase()))return toast('That batch already exists');const sub=sb[0].toUpperCase()+sb.slice(1);S.batches.push({id:'b'+(++S.seq),centre_id:'c1',cls:c,name:c,subject:sub,teacher_id:t,days,time:tm});log(S,'u1',`Added batch ${c} · ${sub}`,'batches');save();toast('Batch added'+(S.fee_plans.some(f=>f.cls===c)?'':' — set its fee in Settings'))},
 gendues:()=>{const per=val('gp');const [mn,yr]=per.split(' ');const mi=MON.indexOf(mn);const due=ymd(new Date(+yr,mi,10));let n=0,miss=[];
  S.students.filter(x=>x.status==='active').forEach(st=>{if(S.fee_dues.some(d=>d.student_id===st.id&&d.period===per))return;const fp=S.fee_plans.find(f=>f.cls===st.cls);if(!fp){miss.push(st.cls);return}const d={id:'d'+(++S.seq),student_id:st.id,plan_id:fp.id,period:per,due_date:due,amount:fp.amount,status:'due'};syncDue(d);S.fee_dues.push(d);n++});
  log(S,'u1',`Generated ${per} fees for ${n} students`,'fees');save();toast(n?`${n} fee dues created for ${per}`+(miss.length?` (no fee plan: ${[...new Set(miss)].join(', ')})`:''):'Nothing new to generate')},
 backup:()=>saveFile(`ramshala-backup-${T}.json`,JSON.stringify(S)),
 askreset:()=>{U.confirmReset=true;render();setTimeout(()=>{U.confirmReset=false},5000)},
 askempty:()=>{U.confirmEmpty=true;render();setTimeout(()=>{U.confirmEmpty=false},5000)},
 goempty:()=>{U.confirmEmpty=false;S=emptySeed();save();Object.assign(U,{voice:null,ocr:null,ocrImg:null,ocrScores:null,tap:{},ownerChat:[],contact:null,open:null,feeF:null});toast('Started empty. Next: Teachers & Timetable → add teachers and batches, then Settings → fee plans')},
 consent:a=>{const k=S.consents.find(c=>c.parent_id===a.dataset.id&&!c.revoked_at);if(k){k.revoked_at=T;log(S,'u1',`Consent withdrawn for ${S.parents.find(p=>p.id===a.dataset.id).name}`,'consents')}else{S.consents.push({id:'k'+(++S.seq),parent_id:a.dataset.id,granted_at:T,revoked_at:null,channel:'whatsapp'});log(S,'u1','Consent recorded','consents')}save();render()},
 askdel:a=>{U.confirmDel=a.dataset.id;render()},
 delstu:a=>{const id=a.dataset.id;const nm=stu(id).name;const dues=S.fee_dues.filter(d=>d.student_id===id).map(d=>d.id);const pl=S.student_parents.filter(x=>x.student_id===id).map(x=>x.parent_id);
  S.students=S.students.filter(x=>x.id!==id);S.marks=S.marks.filter(x=>x.student_id!==id);S.attendance=S.attendance.filter(x=>x.student_id!==id);S.fee_dues=S.fee_dues.filter(x=>x.student_id!==id);S.payments=S.payments.filter(x=>!dues.includes(x.due_id));S.student_parents=S.student_parents.filter(x=>x.student_id!==id);
  pl.forEach(pid=>{if(!S.student_parents.some(x=>x.parent_id===pid)){S.parents=S.parents.filter(p=>p.id!==pid);S.messages=S.messages.filter(m=>m.parent_id!==pid);S.consents=S.consents.filter(c=>c.parent_id!==pid)}});
  log(S,'u1',`Deleted all data for a student on request (DPDP)`,'students');U.open=null;U.confirmDel=null;if(pl.includes(U.contact))U.contact=null;save();toast(nm+"'s data deleted")},
 mic:()=>{if(!DICT)return;if(U.listening){DICT.stop().catch(()=>{});return}const t=document.getElementById('vt');DBASE=t&&t.value.trim()?t.value.trim()+' ':'';
  DICT.start().catch(e=>toast(e&&e.code==='not_granted'?'Microphone not allowed — you can type instead':'Could not start the mic — type instead'))},
 vex:a=>{document.getElementById('vt').value=a.dataset.q;ACT.vparse()},
 vparse:()=>{const t=val('vt').trim();if(!t)return toast('Type what the teacher said');U.voice=parseVoice(t,U.teacherId);render()},
 osample:()=>{const b=batch(U.ocrBatch);U.ocrScores=ocrScores(b);U.ocrImg=sampleSheet(b,U.ocrScores);U.ocr=null;render()},
 oread:()=>{const b=batch(U.ocrBatch);const sc=U.ocrScores||ocrScores(b);const st=studentsOf(b);const pick=sc.unsure;
  U.ocr={batch:b,name:'Weekly Test',max:25,errors:[],raw:'photo',rows:st.map((s,i)=>({kind:'mark',heard:`Row ${i+1}: ${s.name.split(' ')[0]} · ${sc.v[i]}${i===pick?' (or '+sc.alt+'?)':''}`,sid:s.id,score:sc.v[i],sim:i===pick?.62:.97,status:i===pick?'unsure':'ok'}))};render()},
 rdel:a=>{const d=U[a.dataset.k];d.rows.splice(+a.dataset.i,1);render()},
 rcancel:a=>{U[a.dataset.k]=null;if(a.dataset.k==='ocr')U.ocrImg=null;render()},
 rconfirm:a=>{const k=a.dataset.k;const d=U[k];const err=commitMarks(d,U.teacherId,k==='ocr'?'ocr':'voice');if(err)return toast(err.join(' '));U[k]=null;if(k==='ocr')U.ocrImg=null;toast('Saved to CRM ✓ Owner sees it live; parents can ask on WhatsApp')},
 tapt:a=>{U.tap[a.dataset.id]=U.tap[a.dataset.id]==='A'?'P':'A';render()},
 tapsave:()=>{const b=batch(U.tapBatch);const st=studentsOf(b);commitMarks({batch:b,rows:st.filter(s=>U.tap[s.id]==='A').map(s=>({kind:'absent',sid:s.id,status:'ok'})),hasAbsent:true,raw:''},U.teacherId,'tap');toast('Attendance saved ✓')},
 pask:a=>{const q=(a.dataset.q||val('pq')).trim();if(!q)return;const pid=U.contact;const r=pid==='new'?askNew(q):askParent(pid,q);
  const m={id:'mg'+(++S.seq),centre_id:'c1',parent_id:pid,direction:'in',template:'',status:'received',cost:0,text:q,time:nowT(),handover:!!r.handover,resolved:false};S.messages.push(m);
  S.messages.push({id:'mg'+(++S.seq),centre_id:'c1',parent_id:pid,direction:'out',template:'ai_reply',status:'sent',cost:0,text:r.text,trace:r.trace,time:nowT()});
  if(r.handover)log(S,'system','Parent question handed to owner (AI unsure)','messages');save();render();scrollChats()}
};
/* Live-mode actions: every change goes to the server, then the centre's data is reloaded. */
const LIVE_ACT={
 home:()=>{location.href='/'},demo:()=>{location.href='/#demo'},
 lvmode:a=>{DIRTY.clear();U.auth=a.dataset.m;U.bootErr=null;U.formAt=Date.now();render()},
 lvlogin:async()=>{const ph=val('lph'),pw=val('lpw');if(!ph||!pw)return toast('Enter your mobile number and password');try{await api('/auth/login',{body:{phone:ph,password:pw}});DIRTY.clear();U.bootErr=null;await liveBoot()}catch(e){toast(e.message)}},
 lvsignup:async()=>{if(!document.getElementById('sgagree').checked)return toast('Please accept the Terms and Privacy Policy');const b={agree:true,website:val('sgweb'),elapsedMs:Date.now()-(U.formAt||0),centreName:val('sgc').trim(),kind:val('sgk')||'tuition',city:val('sgy').trim(),ownerName:val('sgn').trim(),phone:val('sgp'),password:val('sgw')};if(!b.centreName||!b.ownerName)return toast('Enter the centre name and your name');if(b.password.length<8)return toast('Password needs at least 8 characters');try{await api('/auth/signup',{body:b});DIRTY.clear();await liveBoot();U.view='team';render();toast('Welcome! Start by adding your classes and sections')}catch(e){toast(e.message)}},
 logout:async()=>{try{await api('/auth/logout',{body:{}})}catch(e){}U.role=null;S=BLANK();U.auth='login';render()},
 lvpw:async()=>{const a=val('pw0'),b=val('pw1');if(b.length<8)return toast('New password needs at least 8 characters');await run(()=>api('/auth/password',{body:{current:a,next:b}}),'Password changed')},
 savestu:()=>{const n=val('an').trim(),c=val('ac'),pn=val('ap').trim(),w=val('aw').trim();const self=!!(document.getElementById('aself')||{}).checked;if(!n||!w||(!self&&!pn))return toast(self?'Enter the student name and WhatsApp number':'Enter student name, parent name and WhatsApp number');
  const lead=U.convertLead;run(()=>api('/students',{body:{name:n,cls:c,parentName:pn,self,whatsapp:w,consent:document.getElementById('ak').checked,language:(document.getElementById('alg')||{}).value||'en',leadId:lead||undefined}}),r=>{U.adding=false;U.convertLead=null;return r.warn||`${n} added to ${c}`+(r.alertText?' · consent request: '+r.alertText:'')})},
 savepay:()=>{const d=S.fee_dues.find(x=>x.id===U.paying);const amt=+val('pa');if(!(amt>0)||amt>bal(d))return toast(`Enter an amount between 1 and ${bal(d)}`);
  run(()=>api('/payments',{body:{due_id:d.id,amount:amt,method:val('pmd')||'Cash',txn_ref:val('prf').trim(),paid_at:val('pdt')||T}}),r=>{U.paying=null;U.receipt=r.id;return'Payment saved · receipt '+r.receipt_no})},
 savelead:()=>{const n=val('ln').trim();if(!n)return toast('Enter a name');run(()=>api('/leads',{body:{name:n,whatsapp:val('lw'),course:val('lc')}}),()=>{U.addingLead=false;return'Enquiry added'})},
 mv:a=>run(()=>api('/leads/'+a.dataset.id,{method:'PATCH',body:{move:+a.dataset.d}})),
 convert:a=>{const l=S.leads.find(x=>x.id===a.dataset.id);U.view='students';U.adding=true;U.convertLead=l.id;render();document.getElementById('ap').value=l.name;document.getElementById('aw').value=l.whatsapp_no},
 oask:async a=>{const q=(a.dataset.q||val('oq')).trim();if(!q||BUSY)return;U.ownerChat.push({me:true,text:q},{text:'…'});render();scrollChats();
  try{const r=await api('/ai/owner',{body:{q}});U.ownerChat[U.ownerChat.length-1]={text:r.text,trace:r.trace}}catch(e){U.ownerChat[U.ownerChat.length-1]={text:e.message}}render();scrollChats()},
 adddoc:()=>{const t=val('kt').trim(),x=val('kx').trim();if(!t||x.length<20)return toast('Add a title and some text');run(()=>api('/knowledge',{body:{title:t,text:x}}),r=>`Saved — ${r.chunks} chunks, the AI can use it now`)},
 deldoc:a=>run(()=>api('/knowledge/'+a.dataset.id,{method:'DELETE'}),'Removed'),
 hreply:a=>{const t=val('hv-'+a.dataset.id).trim();if(!t)return toast('Type a reply');run(()=>api(`/messages/${a.dataset.id}/reply`,{body:{text:t}}),r=>r.warn||(r.status==='simulated'?'Reply saved (test chat — not sent)':'Reply sent on WhatsApp'))},
 addexam:()=>{const n=val('xn').trim(),d=val('xd'),m=+val('xm');if(!n||!d||!(m>0))return toast('Enter test name, date and max marks');run(()=>api('/exams',{body:{batch_id:val('xb'),name:n,date:d,max_marks:m}}),'Test scheduled')},
 delexam:a=>run(()=>api('/exams/'+a.dataset.id,{method:'DELETE'}),'Test removed'),
 addnotice:()=>{const t=val('nt').trim(),x=val('nx').trim();if(!t||!x)return toast('Add a title and message');const send=!!(document.getElementById('nsend')||{}).checked;run(()=>api('/notices',{body:{title:t,text:x,target:val('ng'),send}}),r=>'Notice posted'+(r.alertText?' · '+r.alertText:' — parents can ask for it on WhatsApp'))},
 askall:()=>run(()=>api('/parents/ask-consent',{body:{}}),r=>r.alertText),
 askone:a=>run(()=>api('/parents/ask-consent',{body:{ids:[a.dataset.id]}}),r=>r.alertText),
 paylink:a=>run(()=>api(`/fees/${a.dataset.id}/paylink`,{body:{}}),r=>{copyText(r.url);return'Pay link copied: '+r.url}),
 claimok:a=>{const id=a.dataset.id;const amt=+val('cla-'+id);const due=val('cld-'+id);run(()=>api(`/payments/claims/${id}/confirm`,{body:{...(amt>0?{amount:amt}:{}),...(due?{due_id:due}:{})}}),r=>`Receipt ${r.receipt_no} created`+(r.alertText?' · '+r.alertText:''))},
 claimno:a=>run(()=>api(`/payments/claims/${a.dataset.id}/reject`,{body:{}}),'Marked as not received'),
 feeremind:()=>run(()=>api('/fees/remind',{body:{}}),r=>r.alertText),
 lvalerts:()=>run(()=>api('/centre',{method:'PATCH',body:{alert_absent:!!document.getElementById('alA').checked,alert_marks:!!document.getElementById('alM').checked,marks_daily:!!document.getElementById('alD').checked}}),'Alert settings saved'),
 lvtpl:()=>run(()=>api('/centre/whatsapp/templates',{body:{}}),r=>'Sent to Meta for approval: '+r.templates.map(x=>x.name.replace('ramshala_','')+' '+String(x.status).toLowerCase()).join(', ')),
 delnotice:a=>run(()=>api('/notices/'+a.dataset.id,{method:'DELETE'}),'Notice removed'),
 addteacher:()=>{const n=val('tn').trim(),ph=val('tp').trim();if(!n||!ph)return toast('Enter name and 10-digit phone');run(()=>api('/teachers',{body:{name:n,phone:ph}}),r=>{U.tempPw={name:n,login:r.login,pw:r.tempPassword};return n+' added'})},
 lvtreset:a=>{const t=S.users.find(u=>u.id===a.dataset.id);run(()=>api(`/teachers/${t.id}/reset-password`,{body:{}}),r=>{U.tempPw={name:t.name,login:r.login,pw:r.tempPassword};return'New temporary password created'})},
 lvtdel:a=>{const t=S.users.find(u=>u.id===a.dataset.id);if(U.confirmT!==t.id){U.confirmT=t.id;setTimeout(()=>{U.confirmT=null},4000);return toast(`Tap Remove again to remove ${t.name}`)}U.confirmT=null;run(()=>api('/teachers/'+t.id,{method:'DELETE'}),t.name+' removed')},
 addbatch:()=>{const c=val('bc').trim(),sb=val('bs').trim(),t=val('bt'),tm=val('bti').trim();const days=[...document.querySelectorAll('.bday:checked')].map(x=>+x.value);if(!c||!sb||!tm||!days.length)return toast('Fill class, subject, time and days');
  run(()=>api('/batches',{body:{cls:c,subject:sb,teacher_id:t||null,days,time:tm}}),r=>'Batch added'+(r.hint?' — '+r.hint:''))},
 gendues:()=>run(()=>api('/fees/generate',{body:{period:val('gp')}}),r=>r.created?`${r.created} fee dues created`+(r.missingPlans.length?` (no fee plan: ${r.missingPlans.join(', ')})`:''):'Nothing new to generate'),
 consent:a=>run(()=>api(`/parents/${a.dataset.id}/consent`,{body:{}}),r=>r.consent?'Consent recorded':'Consent withdrawn'),
 delstu:a=>{const nm=stu(a.dataset.id).name;run(()=>api('/students/'+a.dataset.id,{method:'DELETE'}),()=>{U.open=null;U.confirmDel=null;return nm+"'s data deleted"})},
 addstu:()=>{if(!(S.classes||[]).length){U.view='team';render();return toast('Add your classes first (Classes & sections)')}U.adding=!U.adding;render()},
 lvcladd:()=>{const n=val('ncn').trim();if(!n)return toast('Enter the class or course name');const secs=val('ncs').split(/[,/]+/).map(x=>x.trim()).filter(Boolean);
  run(()=>api('/classes',{body:{name:n,sections:secs,board:val('ncb').trim()}}),r=>'Added '+r.labels.join(', '))},
 lvcledit:a=>{U.editCls=a.dataset.id||null;render()},
 lvclsave:a=>run(()=>api('/classes/'+a.dataset.id,{method:'PATCH',body:{name:val('ecn').trim(),section:val('ecs').trim(),board:val('ecb').trim()}}),r=>{U.editCls=null;return'Saved as '+r.label}),
 lvcldel:a=>{const c=S.classes.find(x=>x.id===a.dataset.id);if(U.confirmCl!==c.id){U.confirmCl=c.id;setTimeout(()=>{U.confirmCl=null},4000);return toast(`Tap Remove again to remove ${c.label}`)}U.confirmCl=null;run(()=>api('/classes/'+c.id,{method:'DELETE'}),c.label+' removed')},
 lvdone:a=>{const s=stu(a.dataset.id);run(()=>api('/students/'+s.id,{method:'PATCH',body:{status:'completed'}}),`${s.name} marked completed — download the certificate`)},
 pdfcert:a=>pdfCertificate(a.dataset.id),
 lvcentre:()=>run(()=>api('/centre',{method:'PATCH',body:{name:val('cen').trim(),city:val('cec').trim(),address:val('cea').trim(),phone:val('cep').trim(),receipt_prefix:val('cer').trim().toUpperCase(),kind:val('cek'),upi_id:val('ceu').trim(),upi_name:val('cun').trim()}}),'Centre details saved'),
 lvwa:()=>{const id=val('wpn').trim(),tk=val('wtk').trim();if(id&&!tk&&!CEN().wa_connected)return toast('Enter the access token too');run(()=>api('/centre/whatsapp',{method:'PUT',body:{phone_number_id:id,token:tk,...(val('wwb').trim()?{waba_id:val('wwb').trim()}:{})}}),id?'WhatsApp number saved':'WhatsApp disconnected')},
 vparse:async()=>{const t=val('vt').trim();if(!t)return toast('Type what you said');try{const r=await api('/voice/parse',{body:{text:t}});r.batch=r.batch_id?batch(r.batch_id):null;U.voice=r;render()}catch(e){toast(e.message)}},
 oread:async()=>{if(!U.ocrFile)return toast('Upload a photo first');const fd2=new FormData();fd2.append('batch_id',U.ocrBatch);fd2.append('photo',U.ocrFile);U.ocrBusy=true;render();
  try{let r=await api('/ocr',{form:fd2});const t0=Date.now();
   while(r.status!=='done'){if(Date.now()-t0>180000)throw new Error('Reading is taking too long. Please try again, or type the marks.');U.ocrAhead=r.ahead;render();await new Promise(f=>setTimeout(f,1500));r=await api('/ocr/'+r.job)}
   r.batch=batch(r.batch_id);U.ocr=r}catch(e){toast(e.message)}U.ocrBusy=false;U.ocrAhead=0;render()},
 rconfirm:a=>{const k=a.dataset.k;const d=U[k];if(!d||!d.batch)return;
  run(()=>api('/marks/commit',{body:{batch_id:d.batch.id,name:d.name||'Class Test',max:d.max||null,rows:d.rows.map(r=>({kind:r.kind,sid:r.sid,score:r.kind==='mark'?+r.score:null})),hasAbsent:!!d.hasAbsent,source:k==='ocr'?'ocr':MIC()?'voice':'typed',raw:d.raw||''}}),r=>{U[k]=null;if(k==='ocr'){U.ocrImg=null;U.ocrFile=null}return'Saved ✓'+(r.alertText?' · '+r.alertText:' The owner sees it live; parents can ask on WhatsApp')})},
 tapsave:()=>{const b=batch(U.tapBatch);const st=studentsOf(b);run(()=>api('/marks/commit',{body:{batch_id:b.id,rows:st.filter(s=>U.tap[s.id]==='A').map(s=>({kind:'absent',sid:s.id})),hasAbsent:true,source:'tap'}}),r=>'Attendance saved ✓'+(r.alertText?' · '+r.alertText:''))},
 pask:async a=>{const q=(a.dataset.q||val('pq')).trim();if(!q||BUSY)return;const isNew=U.contact==='new';if(isNew)U.simPhone=val('simph')||U.simPhone||'99000 12345';
  const r=await run(()=>api('/ai/parent-sim',{body:{parent_id:U.contact,q,phone:isNew?U.simPhone:undefined}}));
  if(r&&isNew){const d=U.simPhone.replace(/\D/g,'').slice(-10);const l=S.leads.find(x=>x.whatsapp_no.replace(/\D/g,'')===d);if(l)U.contact='lead:'+l.id;render()}scrollChats()}
};
const LIVE_CH={
 plancyc:e=>run(()=>api('/fee-plans',{method:'PUT',body:{cls:e.target.dataset.c,amount:S.fee_plans.find(f=>f.cls===e.target.dataset.c).amount,cycle:e.target.value,installments:e.target.value==='installments'?3:undefined}}),'Fee type saved'),
 planinst:e=>{const v=Math.round(+e.target.value);if(!(v>=1&&v<=24))return toast('Between 1 and 24 parts');run(()=>api('/fee-plans',{method:'PUT',body:{cls:e.target.dataset.c,amount:S.fee_plans.find(f=>f.cls===e.target.dataset.c).amount,installments:v}}),'Saved')},
 bteach:e=>run(()=>api('/batches/'+e.target.dataset.id,{method:'PATCH',body:{teacher_id:e.target.value||null}}),'Batch teacher updated'),
 planamt:e=>{const v=Math.round(+e.target.value);if(!(v>0))return;run(()=>api('/fee-plans',{method:'PUT',body:{cls:e.target.dataset.c,amount:v}}),'Fee plan saved')}
};
const CH={plang:e=>run(()=>api('/parents/'+e.target.dataset.id,{method:'PATCH',body:{language:e.target.value}}),'Language saved'),stun:e=>{const v=Math.max(0,Math.round(+e.target.value||0));U.stuN=v||null;render();const el=document.getElementById('stun');if(el){el.focus();try{el.setSelectionRange(99,99)}catch(x){}}},
 feef:e=>{U.feeF[e.target.dataset.k]=e.target.value;render()},bteach:e=>{const b=batch(e.target.dataset.id);b.teacher_id=e.target.value;log(S,'u1',`${bLabel(b)} assigned to ${user(b.teacher_id).name}`,'batches');save();render()},
 planamt:e=>{const c=e.target.dataset.c,v=+e.target.value;if(!(v>0))return;let fp=S.fee_plans.find(f=>f.cls===c);if(fp)fp.amount=v;else S.fee_plans.push({id:'f'+(++S.seq),centre_id:'c1',name:c+' · monthly',cls:c,amount:v,cycle:'monthly'});log(S,'u1',`Fee plan ${c} set to ${inr(v)}/month`,'fees');save();toast('Fee plan saved')},teacher:e=>{U.teacherId=e.target.value;U.voice=U.ocr=null;U.ocrImg=null;U.ocrScores=null;U.tap={};render()},ocrb:e=>{U.ocrBatch=e.target.value;U.ocr=null;U.ocrImg=null;U.ocrScores=null;render()},tapb:e=>{U.tapBatch=e.target.value;U.tap={};render()},
 contact:e=>{U.contact=e.target.value;render();scrollChats()},trace:e=>{U.showTrace=e.target.checked;render();scrollChats()},
 rname:e=>{U[e.target.dataset.k].name=e.target.value},rmax:e=>{U[e.target.dataset.k].max=+e.target.value},
 rsid:e=>{const r=U[e.target.dataset.k].rows[+e.target.dataset.i];r.sid=e.target.value;r.status=r.sid?'ok':'nomatch';r.warn='';render()},
 rsc:e=>{const d=U[e.target.dataset.k];const r=d.rows[+e.target.dataset.i];r.score=+e.target.value;if(r.sid)r.status=d.max&&r.score>d.max?'nomatch':'ok';r.warn=d.max&&r.score>d.max?`more than ${d.max}`:'';render()}};
