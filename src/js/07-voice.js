/* 07-voice.js — Demo-mode voice parser and fuzzy name matching (live mode parses on the server). */
/* ============ VOICE ENGINE: rule parser + fuzzy match (Fuse.js stand-in) ============ */
function lev(a,b){const m=a.length,n=b.length;const d=Array.from({length:m+1},(_,i)=>[i,...Array(n).fill(0)]);for(let j=1;j<=n;j++)d[0][j]=j;for(let i=1;i<=m;i++)for(let j=1;j<=n;j++)d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1]===b[j-1]?0:1));return d[m][n]}
function fuzzy(name,pool){const h=name.toLowerCase().replace(/[^a-z ]/g,'').trim();let best=null,second=0;
 pool.forEach(s=>{const f=s.name.toLowerCase().split(' ')[0],full=s.name.toLowerCase();const sim=Math.max(1-lev(h,f)/Math.max(h.length,f.length),1-lev(h,full)/Math.max(h.length,full.length));if(!best||sim>best.sim){second=best?best.sim:0;best={s,sim}}else if(sim>second)second=sim});
 if(!best)return{s:null,sim:0,status:'nomatch'};const st=best.sim>=.85&&best.sim-second>.1?'ok':best.sim>=.5?'unsure':'nomatch';return{s:st==='nomatch'?null:best.s,sim:+best.sim.toFixed(2),status:st}}
const NUMW={zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19,twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90,hundred:100};
function wordsToNum(t){return t.replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-](one|two|three|four|five|six|seven|eight|nine)\b/gi,(m,a,b)=>NUMW[a.toLowerCase()]+NUMW[b.toLowerCase()]).replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)\b/gi,m=>NUMW[m.toLowerCase()])}
function parseVoice(text,teacherId){let t=wordsToNum(text.replace(/[–—]/g,'-'));const out={raw:text,rows:[],errors:[]};
 const mine=S.batches.filter(b=>b.teacher_id===teacherId);let bs=batchIn(t).filter(b=>mine.includes(b));
 if(bs.length!==1){const byCls=bs.length?bs:mine.filter(b=>batchIn(t.replace(/\b(maths?|mathematics|science|physics|chemistry|english)\b/gi,'')).includes(b));bs=byCls.length===1?byCls:bs}
 out.batch=bs.length===1?bs[0]:null;if(!out.batch)out.errors.push(bs.length?'Which batch? I heard more than one.':"Couldn't find one of your batches (say e.g. \"10th A, Maths\").");
 const mx=t.match(/out of\s*(\d+)/i);out.max=mx?+mx[1]:null;
 const tn=t.match(/((?:unit|weekly|class|revision|monthly|surprise|mid[\s-]?term|chapter)\s*(?:test|exam)\s*\d*|quiz\s*\d*|test\s*\d+)/i);out.name=tn?tn[1].trim().replace(/\s+/g,' ').replace(/\b\w/g,c=>c.toUpperCase()):'Class Test';
 const ai=t.search(/\babsent(ees)?\b/i);const markPart=(mx?t.slice(t.indexOf(mx[0])+mx[0].length):t).slice(0,ai>=0?(ai-(mx?t.indexOf(mx[0])+mx[0].length:0)):undefined);
 const pool=out.batch?studentsOf(out.batch):[];
 const re=/([A-Za-z][A-Za-z.']+(?:\s+[A-Z][a-z]+)?)\s*(?:got|scored|has|gets|is|-|:|=)?\s*(\d{1,3}(?:\.5)?)/g;let m;
 const skip=/^(and|test|unit|out|of|marks?|scored|got|class|today|maths?|science|physics|the|for|in)$/i;
 if(mx||!/\babsent/i.test(t)||ai>0)while((m=re.exec(markPart))){let nm=m[1].trim();if(skip.test(nm))continue;nm=nm.replace(/^(and|&)\s+/i,'');const f=fuzzy(nm,pool);
  out.rows.push({kind:'mark',heard:`${nm} ${m[2]}`,sid:f.s?f.s.id:'',score:+m[2],sim:f.sim,status:f.status})}
 if(ai>=0){const tail=t.slice(ai).replace(/^\s*absent(ees)?\s*(today|students)?\s*(are|is|were)?\s*[:-]?/i,'');tail.split(/,|\band\b|&|\./i).map(x=>x.trim()).filter(x=>x&&!/^(today|nobody|none|no one)$/i.test(x)).forEach(nm=>{const f=fuzzy(nm,pool);out.rows.push({kind:'absent',heard:nm,sid:f.s?f.s.id:'',sim:f.sim,status:f.status})});out.hasAbsent=true}
 out.rows.forEach(r=>{if(r.kind==='mark'&&out.max&&r.score>out.max){r.status='nomatch';r.warn=`more than ${out.max}`}});
 if(!out.rows.length)out.errors.push('No names with marks or absentees heard.');return out}

