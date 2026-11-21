/* 09-shell.js — App shell: navigation, header, role chooser and the render loop. */
/* ============ RENDER ============ */
const OWNER_NAV=[['dashboard','Dashboard','dash'],['students','Students','users'],['marks','Marks & Exams','book'],['attendance','Attendance','cal'],['fees','Fees & Receipts','rupee'],['enquiries','Enquiries','inbox'],['notices','Notices','bell'],['grp','Setup'],['team','Teachers & Timetable','grid'],['settings','Settings & Backup','gear'],['grp','AI'],['ai','Owner AI','brain'],['knowledge','Knowledge','file'],['grp','Trust'],['audit','Audit log','log']];
const RS_MARK=`<svg viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="11" fill="#0B6E4F"/><circle cx="20" cy="9.2" r="2.6" fill="#F59E0B"/><path d="M8.5 19.5 20 12.5l11.5 7" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M11 21.5v8.2c3.2-.9 6.3-.6 9 1.3 2.7-1.9 5.8-2.2 9-1.3v-8.2c-3.2-.9-6.3-.6-9 1.3-2.7-1.9-5.8-2.2-9-1.3z" fill="#fff"/><path d="M20 22.8V31" stroke="#0B6E4F" stroke-width="1.4"/></svg>`;
const brand=(act='home')=>`<a class="brand" href="/" data-act="${act}" aria-label="Ramshala home">${RS_MARK}<b>Ram<span>shala</span></b></a>`;
const initials=n=>String(n).split(' ').map(x=>x[0]).join('').slice(0,2).toUpperCase();
const NAV_NEEDS={enquiries:'enquiries',ai:'owner_ai',knowledge:'parent_ai',photo:'ocr'};
const navOk=([k])=>!NAV_NEEDS[k]||can(NAV_NEEDS[k]);
const OWNER_NAV_LIVE=()=>OWNER_NAV.filter(x=>x[0]!=='next').flatMap(x=>x[0]==='notices'?[x,['chats','WhatsApp chats','wa']]:[x]).filter(navOk).filter((x,i,a)=>!(x[0]==='grp'&&(!a[i+1]||a[i+1][0]==='grp')));
const teacherNav=()=>TEACHER_NAV.filter(navOk).map(x=>x[0]==='voice'&&!MIC()?['voice','Type marks','mic']:x);
const TEACHER_NAV=[['voice','Speak marks','mic'],['photo','Photo → data','cam'],['tap','Tap attendance','tap'],['mine','My batches','book']];
const VIEW_TITLE={dashboard:'Dashboard',students:'Students',marks:'Marks & Exams',attendance:'Attendance',fees:'Fees & Receipts',enquiries:'Enquiries',notices:'Notices',team:'Teachers & Timetable',settings:'Settings & Backup',ai:'Owner AI',knowledge:'Knowledge',audit:'Audit log',next:'Next phase',chats:'WhatsApp chats'};
function overlays(){return`${U.open?drawer():''}${U.paying?payDrawer():''}${U.receipt?receiptDrawer():''}${U.toast?`<div class="toast">${esc(U.toast)}</div>`:''}`}
/* Keep what the user typed when the screen redraws (e.g. after a validation message). Cleared once saved. */
const DIRTY=new Map();
function restoreTyped(){DIRTY.forEach((v,id)=>{const el=document.getElementById(id);if(!el||el.type==='file')return;if(el.type==='checkbox'||el.type==='radio')el.checked=v;else if(el.value!==v)el.value=v})}
function render(){renderInner();restoreTyped();if(U.role&&!VENDOR)loadVendor();document.title=U.page==='home'?'Ramshala — tuition, coaching & training centre management software':!U.role?(LIVE?(U.auth==='signup'?'Start free trial':'Log in')+' · Ramshala':'Live demo · Ramshala'):`${U.role==='owner'?(U.view==='team'&&LIVE?TM().tchs+' & Timetable':VIEW_TITLE[U.view]||'Dashboard'):U.role==='teacher'?((TEACHER_NAV.find(x=>x[0]===U.tab)||[])[1]||'Teacher'):'Parents on WhatsApp'} · ${LIVE?CN():'Ramshala demo'}`;try{initCharts()}catch(e){}markImgs();a11yPass()}
/* Accessibility pass after every render: tie each visible label to its field, name unlabeled
   controls (screen readers read these names), give images alt text and make the scrollable menu focusable. */
const A11Y_NAMES={bteach:'Teacher for this batch',plancyc:'How the fee is charged',planinst:'Number of instalments',planamt:'Fee amount',contact:'Who is messaging',tapb:'Batch',ocrb:'Batch',teacher:'Teacher',rsid:'Student',rsc:'Score',rname:'Test name',rmax:'Out of',trace:'Show AI steps'};
let A11Y_N=0;
function a11yPass(){const root=document.getElementById('app');if(!root)return;
 root.querySelectorAll('label:not([for])').forEach(l=>{if(l.querySelector('input,select,textarea'))return;let n=l.nextElementSibling;
  if(n&&!/^(INPUT|SELECT|TEXTAREA)$/.test(n.tagName))n=n.querySelector&&n.querySelector('input,select,textarea');
  if(n&&/^(INPUT|SELECT|TEXTAREA)$/.test(n.tagName)){if(!n.id)n.id='f'+(++A11Y_N);l.htmlFor=n.id}});
 root.querySelectorAll('input,select,textarea').forEach(c=>{if(c.type==='hidden'||c.labels&&c.labels.length||c.getAttribute('aria-label'))return;
  const nm=A11Y_NAMES[c.dataset.ch]||({gp:'Month to generate fees for',xb:'Batch',ng:'Who the notice is for'})[c.id]||({period:'Month',cls:'Class',st:'Status'})[c.dataset.k]||c.getAttribute('title')||c.getAttribute('placeholder')||(c.dataset.k?c.dataset.k:'');
  const extra=c.dataset.c?' — '+c.dataset.c:'';if(nm)c.setAttribute('aria-label',nm+extra)});
 root.querySelectorAll('.feed,.tw,.wab,.msgs,.kb,.tt,.tabs').forEach(e=>{if(!e.hasAttribute('tabindex')&&(e.scrollHeight>e.clientHeight+1||e.scrollWidth>e.clientWidth+1)){e.tabIndex=0;if(!e.getAttribute('aria-label'))e.setAttribute('aria-label','Scrollable list')}});
 root.querySelectorAll('img:not([alt])').forEach(i=>i.setAttribute('alt',''));
 root.querySelectorAll('nav.nav').forEach(n=>{if(!n.hasAttribute('tabindex')){n.tabIndex=0;n.setAttribute('aria-label','Main menu')}});
 root.querySelectorAll('[data-act]:not(a):not(button):not(input):not(select):not(label):not(.drawer)').forEach(e=>{if(!e.hasAttribute('tabindex')){e.tabIndex=0;e.setAttribute('role',e.tagName==='TR'?'row':'button')}})}
// Keyboard: Enter/Space on custom clickable elements acts like a click.
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches&&e.target.matches('[data-act][tabindex]:not(button):not(a):not(input)')){e.preventDefault();e.target.click()}});
function markImgs(){document.querySelectorAll('img[data-ph]').forEach(i=>{const f=()=>i.classList.add('missing');if(i.complete&&!i.naturalWidth)f();else i.addEventListener('error',f)})}
function renderInner(){const a=document.getElementById('app');
 if(U.page==='home'){a.innerHTML=landing()+overlays();return}
 if(!U.role){a.innerHTML=(LIVE?liveLoginView():loginView())+overlays();return}
 const me=U.role==='owner'?{n:MYNAME(),r:'Owner'}:U.role==='teacher'?{n:LIVE?S.me.name:user(U.teacherId).name||'Teacher',r:'Teacher'}:{n:'Parent view',r:'WhatsApp preview'};
 let nav,content,title;
 if(U.role==='owner'){nav=(LIVE?OWNER_NAV_LIVE().map(([k,l,i])=>[k,k==='team'?TM().tchs+' & Timetable':l,i]):OWNER_NAV).map(([k,l,i])=>k==='grp'?`<div class="grp">${l}</div>`:`<a class="${U.view===k?'on':''}" data-act="nav" data-v="${k}">${ic(i)} ${l}${k==='dashboard'&&handovers().length?`<span class="n">${handovers().length}</span>`:''}</a>`).join('');content=`<main>${roBanner()}${ownerView()}</main>`;title=VIEW_TITLE[U.view]||''}
 else if(U.role==='teacher'){if(LIVE&&!teacherNav().some(x=>x[0]===U.tab))U.tab='voice';nav='<div class="grp">My work</div>'+teacherNav().map(([k,l,i])=>`<a class="${U.tab===k?'on':''}" data-act="tab" data-t="${k}">${ic(i)} ${l}</a>`).join('');content=`<main class="narrow">${roBanner()}${teacherView()}</main>`;title=(teacherNav().find(x=>x[0]===U.tab)||[])[1]}
 else{nav='<div class="grp">Parents</div><a class="on">'+ic('wa')+' WhatsApp</a>';content=`<main class="narrow">${parentView()}</main>`;title='Parents on WhatsApp'}
 a.innerHTML=`<div class="shell"><aside class="sb">${brand()}${S.demo?`<span class="demo-pill demo-m">Demo</span>`:''}<div class="centre"><img src="${LOGO}" alt=""><div><b>${esc(CN())}</b><small>${esc(CEN().city||'')}${S.demo?' · demo centre':''}</small></div></div><nav class="nav">${nav}</nav>
 <div class="ucard"><span class="av">${initials(me.n)}</span><div><b>${esc(me.n)}</b><small>${me.r}</small></div><button data-act="logout" title="${LIVE?'Log out':'Switch role'}">${ic('out',15)}</button></div></aside>
 <div class="mainw"><div class="tb">${U.role==='owner'?`<div class="tsearch">${ic('users',18)}<input id="gsearch" placeholder="Search students or parents…" value="${esc(U.search)}"><kbd>Enter</kbd></div>`:`<div class="crumb">${esc(CN())} / <b>${esc(title)}</b></div>`}
 <div class="row" style="gap:12px">${S.demo?`<span class="demo-pill hide-m">Demo data · <a data-act="reset">reset</a></span>`:''}<span class="muted hide-m">${DAY[TODAY.getDay()]}, ${fd(T)}</span>${U.role==='owner'?`<button class="tbtn" data-act="nav" data-v="dashboard" title="Parent questions waiting">${ic('bell',20)}${handovers().length?'<i></i>':''}</button>`:''}<span class="tuser"><span class="av">${initials(me.n)}</span><span class="hide-m">${esc(me.n)}</span></span></div></div>
 ${content}<footer class="af">Ramshala by <a href="https://theramify.in" target="_blank" rel="noopener">Theramify Technologies</a> · ${LIVE?'data stored securely in India':(S.demo?'Demo — ':'')+'data stays in this browser'}</footer></div></div>${overlays()}`;if(LIVE&&S.me&&S.me.must_change_password)a.insertAdjacentHTML('beforeend',pwDrawer())}
function loginView(){return`<div class="choose"><div class="top">${brand()}<button class="btn ghost sm" data-act="home">← Back to site</button></div>
 <span class="eyebrow">${ic('check',14)} Live demo · a sample tuition centre</span>
 <h1 style="margin-top:14px">Who are you today?</h1><p class="sub">Try Ramshala as the owner, a teacher or a parent. Confirm marks as a teacher, then switch to owner or parent — it updates instantly.${S.demo?' Everything here is demo data with made-up names.':''}</p>
 <div class="rcs"><div class="rc" data-act="login" data-r="owner"><div class="ic">${ic('dash',22)}</div><h3>Owner</h3><p class="muted">Lakshmi — runs the centre.</p><ul><li>Live dashboard &amp; at-risk alerts</li><li>Fees, receipts &amp; fee sheets</li><li>Enquiries, notices, timetable</li><li>Owner AI on the centre's own data</li></ul><span class="btn" style="align-self:flex-start;margin-top:auto">Enter as owner</span></div>
 <div class="rc tc" data-act="login" data-r="teacher"><div class="ic">${ic('teacher',22)}</div><h3>Teacher</h3><p class="muted">Sees only their own batches.</p><ul><li>Speak marks &amp; absentees</li><li>Photo of marks sheet → data</li><li>Tap attendance</li><li>Review before saving</li></ul><span class="btn ghost" style="align-self:flex-start;margin-top:auto">Enter as teacher</span></div>
 <div class="rc wa" data-act="login" data-r="parent"><div class="ic">${ic('wa',22)}</div><h3>Parent</h3><p class="muted">No app, no login — just WhatsApp.</p><ul><li>Marks, attendance, fees</li><li>Timings, tests &amp; notices</li><li>Admission enquiries</li><li>Only ever about their own child</li></ul><span class="btn green" style="align-self:flex-start;margin-top:auto">Open WhatsApp demo</span></div></div>
 <p class="muted" style="margin-top:26px">Ramshala by <a href="https://theramify.in" target="_blank" rel="noopener" style="color:var(--pri)">Theramify Technologies</a>, Bengaluru</p></div>`}
