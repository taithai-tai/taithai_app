import {subscribeAuth, auth} from './taithai-auth.js';
import {callBackend} from './taithai-backend.js';
const panel=document.querySelector('#my-shortlinks');
const list=document.querySelector('#my-shortlink-list');
const more=document.querySelector('#more-shortlinks');
const status=document.querySelector('#my-shortlinks-status');
let generation=0;
let cursor=null;
function node(tag,text) { const item=document.createElement(tag); if(text)item.textContent=text; return item; }
function row(record,user) {
  const form=node('form'); const url=node('a','taith.app/S/'+record.code+'/');
  url.href='https://taith.app/S/'+record.code+'/';
  const dest=node('p',record.destination);
  const title=node('input');title.maxLength=80;title.value=record.label;title.placeholder='ชื่อช่วยจำ';title.setAttribute('aria-label','ชื่อช่วยจำของ '+record.code);
  const active=node('input');active.type='checkbox';active.checked=record.active;
  const label=node('label',' เปิดใช้ลิงก์');label.prepend(active);
  const save=node('button','บันทึก');save.type='submit';
  const qr=node('a','สร้าง QR');qr.href='/QR%20Code%20Generator%20/#url='+encodeURIComponent(url.href);
  form.append(url,dest,title,label,save,qr);
  form.addEventListener('submit', async event=>{
    event.preventDefault();save.disabled=true;
    try{
      const ok=await callBackend('taithai_shortlink_update',{short_code:record.code,title:title.value,enabled:active.checked},await user.getIdToken());
      if(auth.currentUser?.uid===user.uid)status.textContent=ok?'บันทึกการเปลี่ยนแปลงแล้ว':'ไม่พบลิงก์ของบัญชีนี้';
    }catch{if(auth.currentUser?.uid===user.uid)status.textContent='บันทึกไม่ได้ กรุณาลองอีกครั้ง';}
    finally{save.disabled=false;}
  });
  return form;
}
async function load(append=false) {
  const version=++generation;
  const user=auth.currentUser;
  if(!append){list.replaceChildren();cursor=null;status.textContent='';}
  panel.hidden=!user;more.hidden=true;
  if(!user)return;
  try {
    const rows=await callBackend('taithai_shortlink_list',{before_time:cursor?.created_at||null,before_code:cursor?.code||''},await user.getIdToken());
    if(version!==generation || auth.currentUser?.uid!==user.uid)return;
    list.append(...rows.map(record=>row(record,user)));
    cursor=rows.at(-1);more.hidden=rows.length<50;
    status.textContent=list.childElementCount?'':'ลิงก์ที่สร้างขณะเข้าสู่ระบบจะแสดงที่นี่';
  }catch{if(version===generation){status.textContent='โหลดรายการไม่ได้';more.hidden=false;}}
}
more.addEventListener('click',()=>load(true));
window.addEventListener('shortlinks:created',()=>load());
window.addEventListener('pagehide',()=>{generation++;list.replaceChildren();panel.hidden=true;status.textContent='';});
window.addEventListener('pageshow',event=>{if(event.persisted)load();});
subscribeAuth(()=>load());
