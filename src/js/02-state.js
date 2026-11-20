/* 02-state.js — Global app state: S (the centre data) and U (what the screen is showing). */
/* ============ SEED (mirrors the ER diagram tables) ============ */
const LS='ramshala-demo-v4';
let S,U={bill:'m',page:location.hash==='#demo'?'demo':'home',role:null,view:'dashboard',teacherId:'u2',tab:'voice',contact:null,voice:null,ocr:null,ocrBatch:null,ocrImg:null,ocrScores:null,tap:{},tapBatch:null,marksBatch:'b1',attBatch:'b1',search:'',open:null,ownerChat:[],showTrace:true,toast:null};
