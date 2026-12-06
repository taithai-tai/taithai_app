import {backendOrigin, publishableKey} from './taithai-backend.js';

const button = document.querySelector('#check-again');
const list = document.querySelector('#service-checks');
const time = document.querySelector('#status-time');
const t = (th,en) => document.documentElement.lang === 'th' ? th : en;
async function request(url, options={}) {
  const r=await fetch(url,{...options,cache:'no-store',signal:AbortSignal.timeout(12000)});
  if(!r.ok) throw Error('Unavailable');
  return r;
}
const checks = [
  [['ระบบบัญชี','Account service'], async()=>{
    const r=await request(backendOrigin+'/auth/v1/settings',{headers:{apikey:publishableKey}});
    const data=await r.json();
    return typeof data.external?.email==='boolean' ? t('ตอบสนอง','Responding') : t('ยืนยันสถานะไม่ได้','Could not confirm');
  }],
  [['การส่งรหัสทางอีเมล','Email code channel'], async()=>{
    const r=await request(backendOrigin+'/rest/v1/rpc/taithai_auth_channels',{method:'POST',headers:{apikey:publishableKey,'Content-Type':'application/json'},body:'{}'});
    return (await r.json()).email ? t('เปิดรับคำขอส่งรหัส · เวลาส่งถึงขึ้นกับกล่องจดหมาย','Enabled · inbox delivery time can vary') : t('พักการส่งรหัส','Paused');
  }],
  [['โปรไฟล์เผยแพร่','Published profiles'], async()=>{
    const r=await request('/linktree/t.taithai/');
    const doc=new DOMParser().parseFromString(await r.text(),'text/html');
    if(!doc.querySelector('.profile-name')||!doc.querySelector('.profile-links a[href]')) throw Error('Unavailable');
    return t('เปิดโปรไฟล์ตัวอย่างและพบลิงก์','Sample profile and links available');
  }],
  [['ตัวอ่านใบเกรด','Transcript reader'], async()=>{
    await Promise.all(['/assets/pdfjs/pdf.min.mjs','/assets/pdfjs/pdf.worker.min.mjs'].map(url=>request(url,{method:'HEAD'})));
    return t('โหลดตัวอ่านได้','Reader files available');
  }],
  [['พื้นที่ Public Drive','Public Drive storage'], async()=>{
    const r=await request('https://taithai-public-drive.taithai5002.workers.dev/health');
    if(!(await r.json()).ready) throw Error('Unavailable');
    return t('เชื่อมต่อพื้นที่เก็บไฟล์ได้','Storage connected');
  }],
  [['เดโม AI ของ ACE','ACE live AI'], async()=>{
    const data=await (await request('/api/ace/')).json();
    return data.configured ? t('ตั้งค่าบริการแล้ว · ยังไม่ได้เรียกโมเดล','Configured · model not invoked') : t('เดโมสดยังไม่เปิด','Live demo unavailable');
  }]
];
let version=0;
async function refresh() {
  const current=++version; button.disabled=true; list.replaceChildren(); time.textContent='';
  await Promise.allSettled(checks.map(async ([name,check])=>{
    const item=document.createElement('li');item.style.marginBlock='.75rem';
    const label=document.createElement('strong');label.textContent=t(...name);
    const message=document.createElement('span');message.textContent=t('กำลังตรวจ…','Checking…');
    item.append(label,document.createElement('br'),message);list.append(item);
    try { message.textContent=await check(); }
    catch { message.textContent=t('ตรวจจากอุปกรณ์นี้ไม่สำเร็จ','Unable to confirm from this device'); }
  }));
  if(current===version) {
    time.textContent=t('ตรวจล่าสุด ','Last checked ')+new Date().toLocaleTimeString(document.documentElement.lang);
    button.disabled=false;
  }
}
button.addEventListener('click',refresh);
window.addEventListener('taithai:preferences',refresh);
refresh();
