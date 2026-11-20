/* 08-commit.js — Demo-mode saving of confirmed marks and attendance. */
/* ============ COMMIT (events → audit, analytics) ============ */
function commitMarks(d,teacherId,source){const b=d.batch;const marks=d.rows.filter(r=>r.kind==='mark');const abs=d.rows.filter(r=>r.kind==='absent');
 const ids=marks.map(r=>r.sid);const errs=[];if(marks.some(r=>!r.sid)||abs.some(r=>!r.sid))errs.push('Pick a student for every row (or remove it).');
 if(new Set(ids).size!==ids.length)errs.push('Same student appears twice in marks.');if(marks.length&&!(d.max>0))errs.push('Enter "out of" marks.');if(marks.some(r=>!(r.score>=0)||r.score>d.max))errs.push(`Scores must be between 0 and ${d.max}.`);
 if(errs.length)return errs;
 if(marks.length){let e=S.exams.find(x=>x.batch_id===b.id&&!hasMarks(x)&&x.name.toLowerCase()===(d.name||'').toLowerCase());if(e){e.date=T;e.max_marks=d.max}else{e={id:'e'+(++S.seq),batch_id:b.id,name:d.name||'Class Test',subject:b.subject,max_marks:d.max,date:T};S.exams.push(e)}
  marks.forEach(r=>S.marks.push({id:'m'+(++S.seq),exam_id:e.id,student_id:r.sid,score:+r.score,source,confirmed_by:teacherId,confirmed_at:new Date().toISOString()}));
  log(S,teacherId,`marks.confirmed — ${bLabel(b)} ${e.name}: ${marks.length} students via ${source}, avg ${examAvg(e)}%`,'marks')}
 if(d.hasAbsent){S.attendance=S.attendance.filter(a=>!(a.batch_id===b.id&&a.date===T));const A=new Set(abs.map(r=>r.sid));
  studentsOf(b).forEach(s=>S.attendance.push({id:'a'+(++S.seq),student_id:s.id,batch_id:b.id,date:T,status:A.has(s.id)?'A':'P',source,marked_by:teacherId}));
  log(S,teacherId,`attendance — ${bLabel(b)}: ${studentsOf(b).length-A.size} present, ${A.size} absent (${[...A].map(i=>stu(i).name.split(' ')[0]).join(', ')||'none'}) via ${source}`,'attendance');
  A.forEach(i=>log(S,'system',`student.absent — ${stu(i).name}; parent alert queued for next phase`,'events'))}
 S.uploads.push({id:'up'+(++S.seq),centre_id:'c1',type:source==='voice'?'voice':'photo',file_url:'(prototype)',processed:true,text:d.raw||''});
 save();return null}

