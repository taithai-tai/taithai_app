import {auth, getBackendClient, subscribeAuth} from './taithai-auth.js';
import {callBackend} from './taithai-backend.js';

export function openDevices(trigger,user) {
  if(document.querySelector('#account-devices') || auth.currentUser?.uid!==user.uid) return;
  const t=(th,en)=>document.documentElement.lang==='th'?th:en;
  const node=(tag,copy)=>{const el=document.createElement(tag);if(copy)el.textContent=copy;return el;};
  const dlg=node('dialog');dlg.id='account-devices';dlg.className='account-dialog';
  const title=node('h2',t('อุปกรณ์ที่เข้าสู่ระบบ','Signed-in devices'));title.id='devices-heading';dlg.setAttribute('aria-labelledby',title.id);
  const list=node('ul');const status=node('p');status.setAttribute('role','status');
  const others=node('button',t('ออกจากระบบเครื่องอื่น','Sign out other devices'));others.className='button button-secondary';others.hidden=true;
  const close=node('button',t('ปิด','Close'));close.className='button button-secondary';
  const actions=node('div');actions.className='button-row';actions.append(close,others);
  dlg.append(title,list,status,actions);document.body.append(dlg);dlg.showModal();close.focus();
  const active=()=>dlg.open && auth.currentUser?.uid===user.uid;
  const unsubscribe=subscribeAuth(current=>{if(current?.uid!==user.uid && dlg.open)dlg.close();});
  const hide=()=>{if(dlg.open)dlg.close();};
  window.addEventListener('pagehide',hide);
  dlg.addEventListener('close',()=>{unsubscribe();window.removeEventListener('pagehide',hide);dlg.remove();if(trigger.isConnected)trigger.focus();},{once:true});
  close.onclick=hide;
  async function refresh() {
    status.textContent=t('กำลังโหลด…','Loading…');
    const rows=await callBackend('taithai_my_sessions',{},await user.getIdToken());
    if(!active())return;
    list.replaceChildren(...rows.map(r=>{
      const name=[r.browser,r.platform].filter(Boolean).join(' · ')||t('อุปกรณ์','Device');
      return node('li',name+(r.current?t(' · เครื่องนี้',' · this device'):'')+' · '+new Date(r.seen).toLocaleString(document.documentElement.lang));
    }));
    status.textContent=rows.length?'':t('ยังไม่มีข้อมูลอุปกรณ์','No device details yet');
    others.hidden=!rows.some(r=>!r.current);
  }
  function failed(){if(active())status.textContent=t('ยังยืนยันผลไม่ได้ ปิดแล้วลองอีกครั้ง','Could not confirm. Close and try again.');}
  others.onclick=async()=>{
    if(!window.confirm(t('ออกจากระบบ Taithai ทุกเครื่องยกเว้นเครื่องนี้หรือไม่?','Sign out every other device on this account?')))return;
    others.disabled=true;
    try{
      const client=await getBackendClient();if(!active())return;
      const {error}=await client.auth.signOut({scope:'others'});if(error)throw error;
      if(!active())return;
      await refresh();
      if(active())status.textContent=t('ยกเลิกการต่ออายุเซสชันบนเครื่องอื่นแล้ว เครื่องที่เปิดอยู่จะออกเมื่อสิทธิ์ปัจจุบันหมดอายุ','Other devices can no longer renew their sessions. Current access ends when their tokens expire.');
    }catch{failed();}finally{others.disabled=false;}
  };
  refresh().catch(failed);
}
