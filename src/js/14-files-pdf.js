/* 14-files-pdf.js — Downloads: receipts, fee sheets, report cards, attendance registers, certificates (PDF) and CSV. */
/* ============ FILES: downloads, PDFs, CSV ============ */
let DL=null,DICT=null,DBASE='';
function setupDict(d){DICT=d;if(!d)return;
 d.onPartial(({text})=>{const t=document.getElementById('vt');if(t)t.value=DBASE+text});
 d.onFinal(({text})=>{DBASE+=text+' ';const t=document.getElementById('vt');if(t)t.value=DBASE});
 d.onState(({state})=>{const was=U.listening;U.listening=state==='listening';const b=document.getElementById('micb');if(b){b.textContent=U.listening?'■ Stop':'🎤 Speak now';b.classList.toggle('red',U.listening)}
  if(was&&!U.listening){const t=document.getElementById('vt');if(t&&t.value.trim()){U.voice=parseVoice(t.value.trim(),U.teacherId);render()}}});
 if(U.role==='teacher')render()}
/* Browser speech recognition (Chrome/Edge) — used when hosted on your own domain, e.g. Vercel */
function webSpeech(){const SR=window.SpeechRecognition||window.webkitSpeechRecognition;if(!SR)return null;let r=null;const h={p:[],f:[],s:[]};
 return{onPartial:f=>h.p.push(f),onFinal:f=>h.f.push(f),onState:f=>h.s.push(f),
  start(){return new Promise((res,rej)=>{r=new SR();r.lang='en-IN';r.interimResults=true;r.continuous=true;
   r.onresult=e=>{let interim='';for(let i=e.resultIndex;i<e.results.length;i++){const t=e.results[i][0].transcript;if(e.results[i].isFinal)h.f.forEach(f=>f({text:t.trim()}));else interim+=t}if(interim)h.p.forEach(f=>f({text:interim}))};
   r.onstart=()=>{h.s.forEach(f=>f({state:'listening'}));res()};r.onend=()=>h.s.forEach(f=>f({state:'idle',reason:'stopped'}));
   r.onerror=e=>{if(e.error==='not-allowed'||e.error==='service-not-allowed')rej({code:'not_granted'})};try{r.start()}catch(er){rej({code:'unavailable'})}})},
  stop(){try{r&&r.stop()}catch(e){}return Promise.resolve()}}}
try{if(window.claude&&claude.use){claude.use('downloads').then(x=>{DL=x}).catch(()=>{});claude.use('dictation').then(d=>setupDict(d||webSpeech())).catch(()=>setupDict(webSpeech()))}else setupDict(webSpeech())}catch(e){}
async function saveFile(name,data){if(DL){try{await DL.save({filename:name,data});toast('Saved '+name)}catch(e){if(e&&e.code==='declined')return;toast('Could not save: '+((e&&(e.message||e.code))||'unavailable'))}return}
 try{const url=URL.createObjectURL(data instanceof Blob?data:new Blob([data]));const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);toast('Downloaded '+name)}catch(e){toast('Downloads are not available in this view')}}
// eslint-disable-next-line no-control-regex -- strips characters the PDF fonts cannot draw
const P=x=>String(x??'').replace(/₹\s?/g,'Rs. ').replace(/[–—]/g,'-').replace(/[·•]/g,'-').replace(/[^\x00-\xFF]/g,'');
const rs=n=>'Rs. '+fmtN(n);
function newPdf(opt){if(!(window.jspdf&&window.jspdf.jsPDF)){toast('PDF tool is still loading — try again in a moment');return null}const doc=new window.jspdf.jsPDF(Object.assign({unit:'mm',format:'a4'},opt||{}));if(!doc.autoTable){toast('PDF table tool is still loading — try again');return null}return doc}
function pdfHead(doc,title,sub){const W=doc.internal.pageSize.getWidth();try{doc.addImage(LOGO_PNG,'PNG',12,9,17,16)}catch(e){}
 doc.setFont('helvetica','bold');doc.setFontSize(17);doc.setTextColor(2,70,150);const nmw=P(CN()).split(' ');doc.text(nmw[0],32,16);const w=doc.getTextWidth(nmw[0]+' ');doc.setTextColor(230,92,0);doc.text(nmw.slice(1).join(' '),32+w,16);
 doc.setFont('helvetica','normal');doc.setFontSize(8);doc.setTextColor(107,115,133);doc.text(P(CADDR()),32,21);if(CEN().phone)doc.text(P('Ph: '+CEN().phone),32,25);
 doc.setDrawColor(245,184,0);doc.setLineWidth(.9);doc.line(12,29,W-12,29);
 doc.setFont('helvetica','bold');doc.setFontSize(13);doc.setTextColor(27,42,92);doc.text(P(title),12,37);if(sub){doc.setFont('helvetica','normal');doc.setFontSize(9);doc.setTextColor(107,115,133);doc.text(P(sub),12,42)}return sub?47:42}
function pdfFoot(doc,text){const n=doc.getNumberOfPages();for(let i=1;i<=n;i++){doc.setPage(i);const W=doc.internal.pageSize.getWidth(),H=doc.internal.pageSize.getHeight();doc.setFont('helvetica','normal');doc.setFontSize(7.5);doc.setTextColor(150);doc.text(P(text||'Generated with Ramshala - tuition centre management'),12,H-7);doc.text(`Page ${i} of ${n}`,W-12,H-7,{align:'right'})}}
const TH={headStyles:{fillColor:[27,42,92],textColor:255,fontStyle:'bold',fontSize:8.5},styles:{fontSize:8.5,cellPadding:1.8,lineColor:[227,231,239],lineWidth:.2},alternateRowStyles:{fillColor:[244,246,250]},margin:{left:12,right:12}};
const fdl=s=>{const d=new Date(s+'T00:00');return `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`};
function pdfCertificate(sid){const s=stu(sid);const doc=newPdf({orientation:'landscape'});if(!doc)return;const W=doc.internal.pageSize.getWidth(),H=doc.internal.pageSize.getHeight();
 doc.setDrawColor(11,110,79);doc.setLineWidth(1.6);doc.rect(10,10,W-20,H-20);doc.setDrawColor(245,158,11);doc.setLineWidth(.6);doc.rect(14,14,W-28,H-28);
 try{doc.addImage(LOGO_PNG,'PNG',W/2-12,22,24,24)}catch(e){}
 doc.setFont('helvetica','bold');doc.setFontSize(20);doc.setTextColor(11,110,79);doc.text(P(CN()),W/2,56,{align:'center'});
 doc.setFont('helvetica','normal');doc.setFontSize(9);doc.setTextColor(107,115,133);doc.text(P([CADDR(),CEN().phone].filter(Boolean).join(' - ')),W/2,62,{align:'center'});
 doc.setFont('times','bold');doc.setFontSize(30);doc.setTextColor(27,42,92);doc.text('Certificate of Completion',W/2,82,{align:'center'});
 doc.setFont('helvetica','normal');doc.setFontSize(12);doc.setTextColor(60);doc.text('This is to certify that',W/2,98,{align:'center'});
 doc.setFont('times','bolditalic');doc.setFontSize(26);doc.setTextColor(11,110,79);doc.text(P(s.name),W/2,113,{align:'center'});
 doc.setFont('helvetica','normal');doc.setFontSize(12);doc.setTextColor(60);doc.text(P(`has successfully completed the ${TM().cls.toLowerCase().split(' ')[0]}`),W/2,126,{align:'center'});
 doc.setFont('helvetica','bold');doc.setFontSize(16);doc.setTextColor(27,42,92);doc.text(P(s.cls),W/2,137,{align:'center'});
 const done=s.completed_on||T;doc.setFont('helvetica','normal');doc.setFontSize(11);doc.setTextColor(60);doc.text(P(`Joined ${fd(s.joined)} ${String(s.joined).slice(0,4)}  -  Completed ${fd(done)} ${done.slice(0,4)}`),W/2,147,{align:'center'});
 doc.setDrawColor(150);doc.setLineWidth(.3);doc.line(30,H-36,95,H-36);doc.line(W-95,H-36,W-30,H-36);doc.setFontSize(10);doc.text('Date',62,H-30,{align:'center'});doc.text('Authorised signatory',W-62,H-30,{align:'center'});doc.text(P(`${fd(done)} ${done.slice(0,4)}`),62,H-39,{align:'center'});
 doc.setFontSize(7.5);doc.setTextColor(150);doc.text(P(`Certificate no. ${(CEN().receipt_prefix||'RS')}/C/${String(s.id).slice(0,8).toUpperCase()} - generated with Ramshala`),W/2,H-18,{align:'center'});
 saveFile(`Certificate ${s.name}.pdf`,doc.output('blob'))}
function pdfReceipt(pid){const p=S.payments.find(x=>x.id===pid);const d=S.fee_dues.find(x=>x.id===p.due_id);const s=stu(d.student_id);const par=parentOf(s.id);
 const doc=newPdf({format:'a5'});if(!doc)return;const W=doc.internal.pageSize.getWidth();let y=pdfHead(doc,'FEE RECEIPT');
 doc.setFont('helvetica','normal');doc.setFontSize(9);doc.setTextColor(51,58,77);doc.text('Receipt No: '+p.receipt_no,12,y);doc.text('Date: '+fdl(p.paid_at),W-12,y,{align:'right'});
 doc.autoTable({startY:y+3,theme:'plain',margin:{left:12,right:12},styles:{fontSize:10,cellPadding:1.7,textColor:[51,58,77]},columnStyles:{0:{fontStyle:'bold',textColor:[107,115,133],cellWidth:34}},
  body:[['Student',P(s.name)],['Class / Roll',P(`${s.cls} / ${s.roll_no}`)],['Parent',P(par?par.name:'')],['Fee for',P(d.note?d.note+' - '+d.period:d.period+' fee')],['Total fee',rs(d.amount)],['Paid earlier',rs((()=>{const ps=S.payments.filter(x=>x.due_id===d.id);return ps.slice(0,ps.indexOf(p)).reduce((a,x)=>a+x.amount,0)})())],['Mode',P(p.method+(p.txn_ref?'  (Ref: '+p.txn_ref+')':''))],['Balance after this',rs(d.amount-(()=>{const ps=S.payments.filter(x=>x.due_id===d.id);return ps.slice(0,ps.indexOf(p)+1).reduce((a,x)=>a+x.amount,0)})())]]});
 y=doc.lastAutoTable.finalY+4;doc.setFillColor(244,246,250);doc.roundedRect(12,y,W-24,17,2,2,'F');doc.setFont('helvetica','bold');doc.setFontSize(13);doc.setTextColor(27,42,92);doc.text('Amount received: '+rs(p.amount),16,y+7);
 doc.setFont('helvetica','normal');doc.setFontSize(8.5);doc.setTextColor(107,115,133);doc.text(P('Rupees '+words(p.amount)+' only'),16,y+13);
 y+=34;doc.setDrawColor(150);doc.setLineWidth(.2);doc.line(W-62,y,W-12,y);doc.setFontSize(8.5);doc.text('Received by (signature & seal)',W-37,y+4,{align:'center'});
 doc.text('Fees once paid are refundable only as per the written refund terms given at admission.',12,y+14);pdfFoot(doc,'Computer-generated receipt - '+CN()+' - via Ramshala');
 saveFile(`Receipt ${p.receipt_no.replace(/\//g,'-')} ${s.name}.pdf`,doc.output('blob'))}
function pdfFeeSheet(kind){const f=Object.assign({},U.feeF,{st:kind});const list=feeRows(f);const doc=newPdf();if(!doc)return;
 const ttl=kind==='paid'?'Fee Paid Sheet':'Pending Fees List';let y=pdfHead(doc,`${ttl} - ${f.period}`,`Class: ${f.cls==='all'?'All classes':f.cls}   Generated: ${fdl(T)}   Students: ${list.length}`);
 const body=list.map((d,i)=>{const s=stu(d.student_id);const ps=S.payments.filter(x=>x.due_id===d.id);const par=parentOf(s.id);
  return kind==='paid'?[i+1,P(s.name),s.cls,P(par?par.name:''),fmtN(d.amount),fmtN(paidOf(d)),P(ps.map(x=>x.method).join(', ')),P(ps.map(x=>x.receipt_no.split('/').pop()).join(', ')),ps.length?fd(ps.at(-1).paid_at):'',''] :[i+1,P(s.name),s.cls,P(par?par.name+' '+par.whatsapp_no:''),fmtN(d.amount),fmtN(paidOf(d)),fmtN(bal(d)),d.status==='partial'?'Part paid':d.status==='overdue'?'Overdue':'Due',fd(d.due_date),'']});
 const tot=list.reduce((a,d)=>a+(kind==='paid'?paidOf(d):bal(d)),0);
 doc.autoTable(Object.assign({},TH,{startY:y,head:[kind==='paid'?['#','Student','Class','Parent','Fee (Rs.)','Paid (Rs.)','Mode','Receipt','Date','Sign']:['#','Student','Class','Parent / WhatsApp','Fee (Rs.)','Paid (Rs.)','Balance (Rs.)','Status','Due','Remarks']],body,
  foot:[['','Total','','',fmtN(list.reduce((a,d)=>a+d.amount,0)),fmtN(list.reduce((a,d)=>a+paidOf(d),0)),kind==='paid'?'':fmtN(tot),'','','']],footStyles:{fillColor:[255,244,204],textColor:[27,42,92],fontStyle:'bold'}}));
 if(kind==='paid'){const by={};S.payments.filter(x=>list.some(d=>d.id===x.due_id)).forEach(x=>by[x.method]=(by[x.method]||0)+x.amount);y=doc.lastAutoTable.finalY+6;doc.setFontSize(9);doc.setTextColor(51,58,77);doc.text('Collection by mode: '+(Object.entries(by).map(([k,v])=>k+' '+rs(v)).join('   ')||'-'),12,y)}
 y=(doc.lastAutoTable.finalY||y)+20;doc.setDrawColor(150);doc.line(140,y,198,y);doc.setFontSize(8.5);doc.setTextColor(107,115,133);doc.text('Checked by (Owner)',169,y+4,{align:'center'});
 pdfFoot(doc);saveFile(`${ttl} ${f.period}${f.cls==='all'?'':' '+f.cls}.pdf`,doc.output('blob'))}
function csvFees(){const f=U.feeF;const list=feeRows(f);const q=v=>`"${String(v??'').replace(/"/g,'""')}"`;
 const rows=[['Student','Class','Roll','Parent','WhatsApp','Period','Fee','Paid','Balance','Status','Receipts','Modes','Last paid']].concat(list.map(d=>{const s=stu(d.student_id);const par=parentOf(s.id)||{};const ps=S.payments.filter(x=>x.due_id===d.id);return[s.name,s.cls,s.roll_no,par.name,par.whatsapp_no,d.period,d.amount,paidOf(d),bal(d),d.status,ps.map(x=>x.receipt_no).join(' '),ps.map(x=>x.method).join(' '),ps.length?ps.at(-1).paid_at:'']}));
 saveFile(`Fees ${f.period}.csv`,'﻿'+rows.map(r=>r.map(q).join(',')).join('\r\n'))}
function pdfReportCards(list,fname){const doc=newPdf();if(!doc)return;
 list.forEach((s,idx)=>{if(idx)doc.addPage();let y=pdfHead(doc,'PROGRESS REPORT',`${s.name}   Class ${s.cls}   Roll ${s.roll_no}   Issued ${fdl(T)}`);const ser=seriesOf(s.id);const a=attOf(s.id,30);const par=parentOf(s.id);
  doc.autoTable(Object.assign({},TH,{startY:y,head:[['Subject','Test','Date','Marks','Out of','%','Batch avg %']],body:ser.map(x=>[x.b.subject,P(x.e.name),fd(x.e.date),x.m.score,x.e.max_marks,x.pct,examAvg(x.e)])}));
  y=doc.lastAutoTable.finalY+6;const subs={};ser.forEach(x=>(subs[x.b.subject]=subs[x.b.subject]||[]).push(x.pct));
  doc.autoTable(Object.assign({},TH,{startY:y,head:[['Subject','Average %','Trend']],body:Object.entries(subs).map(([k,v])=>[k,Math.round(v.reduce((a,b)=>a+b,0)/v.length),v.length>1?(v.at(-1)-v.at(-2)>=0?'Improving (+':'Down (')+(v.at(-1)-v.at(-2))+')':'-'])}));
  y=doc.lastAutoTable.finalY+7;const av=avgPct(s.id);doc.setFont('helvetica','bold');doc.setFontSize(10);doc.setTextColor(27,42,92);doc.text(`Attendance (last 30 days): ${a.present} of ${a.total} classes (${a.pct??'-'}%)`,12,y);doc.text(`Overall average: ${av??'-'}%`,12,y+6);
  const rem=av==null?'':av>=85?'Excellent work. Keep up the consistency.':av>=70?'Good progress. Regular revision will push the scores higher.':av>=55?'Steady effort needed. Please ensure regular attendance and practice at home.':'Needs extra attention. We recommend one-to-one support - please meet the teacher.';
  doc.setFont('helvetica','normal');doc.setFontSize(9.5);doc.setTextColor(51,58,77);doc.text('Remarks: '+rem,12,y+13,{maxWidth:186});
  y+=40;doc.setDrawColor(150);doc.line(12,y,62,y);doc.line(80,y,130,y);doc.line(148,y,198,y);doc.setFontSize(8.5);doc.setTextColor(107,115,133);doc.text('Class teacher',37,y+4,{align:'center'});doc.text('Owner',105,y+4,{align:'center'});doc.text(P('Parent ('+(par?par.name:'')+')'),173,y+4,{align:'center'})});
 pdfFoot(doc,'Results depend on each student\'s own effort. '+CN());saveFile(fname,doc.output('blob'))}
function pdfAttendance(bid){const b=batch(bid);const st=studentsOf(b);const m0=T.slice(0,7);const ds=[...new Set(S.attendance.filter(a=>a.date.startsWith(m0)&&(a.batch_id===b.id||st.some(s=>s.id===a.student_id))).map(a=>a.date))].sort();
 const doc=newPdf({orientation:'landscape'});if(!doc)return;const y=pdfHead(doc,`Attendance Register - ${b.cls} (${MON[TODAY.getMonth()]} ${TODAY.getFullYear()})`,`Batches: ${S.batches.filter(x=>x.cls===b.cls).map(bLabel).join(', ')}   Generated ${fdl(T)}`);
 doc.autoTable(Object.assign({},TH,{startY:y,styles:Object.assign({},TH.styles,{fontSize:7.5,halign:'center',cellPadding:1.2}),columnStyles:{1:{halign:'left',cellWidth:38}},head:[['Roll','Student',...ds.map(d=>d.slice(8)),'P','A','%']],
  body:st.map(s=>{const r=ds.map(d=>{const x=S.attendance.find(a=>a.student_id===s.id&&a.date===d);return x?x.status:''});const p=r.filter(x=>x==='P').length,a=r.filter(x=>x==='A').length;return[s.roll_no,P(s.name),...r,p,a,p+a?Math.round(100*p/(p+a)):'']}),
  didParseCell:c=>{if(c.section==='body'&&c.cell.raw==='A'){c.cell.styles.textColor=[214,47,47];c.cell.styles.fontStyle='bold'}}}));
 pdfFoot(doc);saveFile(`Attendance ${b.cls} ${MON[TODAY.getMonth()]} ${TODAY.getFullYear()}.pdf`,doc.output('blob'))}
function copyText(t){try{navigator.clipboard.writeText(t).then(()=>toast('Copied — paste it in WhatsApp'),()=>toast('Copy blocked here — select and copy the text'))}catch(e){toast('Copy not available here')}}

