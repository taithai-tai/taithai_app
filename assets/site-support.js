import {createReport,listMyReports} from './site-data.js';
const api=window.TaithaiPreferences;
const lang=()=>api?.get().language==='th'?'th':'en';
const say=(th,en)=>lang()==='th'?th:en;
const form=document.getElementById('reportForm');
const fields=['app','type','subject','description','steps','expected','contact'];
const DRAFT_KEY='taithai.support-draft.v1';
let user=null,busy=false,dirty=false,persisted=false,reportId=crypto.randomUUID(),uncertain=false,historyCursor=null,historyUser='',historyRequest=0;
const status=document.getElementById('reportStatus');
function tell(th,en,error=false){status.textContent=say(th,en);status.classList.toggle('notice-error',error);status.hidden=false;}
let guestKey = '', draftKey = DRAFT_KEY, activeScope, accountEpoch = 0;
async function prepareReceipt() {
  if (user || uncertain || !crypto.subtle) return;
  if (reportId.startsWith('r2_')) {
    try { guestKey ||= sessionStorage.getItem(reportId) || ''; } catch {}
    return;
  }
  const epoch = accountEpoch;
  const secret = crypto.randomUUID();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  if (epoch !== accountEpoch) return;
  guestKey = secret;
  reportId = 'r2_' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,'0')).join('');
  try { sessionStorage.setItem(reportId, guestKey); } catch {}
}
function showReceiptLink(box, id) {
  let key = guestKey;
  if (!key) { try { key = sessionStorage.getItem(id); } catch {} }
  if (!key || !id.startsWith('r2_')) return;
  const link = document.createElement('a');
  link.href = '/support/track/#' + key;
  link.textContent = say('เปิดลิงก์ติดตามส่วนตัว','Open private tracking link');
  const note = document.createElement('p');
  note.textContent = say('บันทึกลิงก์นี้ไว้ ผู้ที่มีลิงก์เห็นสถานะและคำตอบได้','Bookmark this link. Anyone with it can see the status and reply.');
  box.append(link,note);
  try { sessionStorage.removeItem(id); } catch {}
}
function values(){return Object.fromEntries(fields.map(key=>[key,form.elements.namedItem(key).value]));}
function saveDraft(announce=false){try{localStorage.setItem(draftKey,JSON.stringify({version:1,values:values(),reportId,uncertain}));persisted=true;if(announce)tell('เก็บฉบับร่างบนอุปกรณ์นี้แล้ว ยังไม่ได้ส่ง','Draft saved on this device. It has not been sent.');}catch{persisted=false;if(announce)tell('เบราว์เซอร์ไม่อนุญาตให้เก็บฉบับร่าง กรุณาคงหน้านี้ไว้จนส่งสำเร็จ','Your browser cannot save drafts. Keep this page open until your report is confirmed.',true);}}
function restoreDraft(){
try{const draft=JSON.parse(localStorage.getItem(draftKey));if(draft?.version===1&&draft.values){for(const key of fields){const value=draft.values[key];if(typeof value==='string'){const control=form.elements.namedItem(key);if(!['app','type'].includes(key)||[...control.options].some(option=>option.value===value))control.value=value;}}if(/^[A-Za-z0-9_-]{12,128}$/.test(draft.reportId||''))reportId=draft.reportId;dirty=Boolean(draft.values.subject||draft.values.description);persisted=true;uncertain=draft.uncertain===true;if(dirty)tell('เปิดฉบับร่างที่เก็บบนอุปกรณ์นี้ ยังไม่ได้ยืนยันการส่ง','Restored your local draft. Delivery has not been confirmed.');}}catch{}
const query=new URLSearchParams(location.search);
for(const key of (dirty?[]:['app','type'])){const value=query.get(key);const input=form.elements.namedItem(key);if(value&&[...input.options].some(option=>option.value===value))input.value=value;}
}
function lockForm(locked){ for(const control of form.querySelectorAll('input,select,textarea,button')){control.disabled=locked;} if(!busy){document.getElementById('reportConsent').disabled=false;document.getElementById('reportSubmit').disabled=false;document.getElementById('reportClearDraft').disabled=false;}}
document.getElementById('addReportContext')?.addEventListener('click', () => {
  const steps = form.elements.namedItem('steps');
  const appName = form.elements.namedItem('app').value;
  const release = window.TAITHAI_RELEASE || {};
  const version = release.revision || release.updatedAt || '';
  const context = [appName, version].filter(Boolean).join(' · ');
  if (!steps.value.split('\n').includes(context)) {
    const next = [steps.value,context].filter(Boolean).join('\n');
    if (next.length > steps.maxLength) { tell('ช่องขั้นตอนเต็มแล้ว กรุณาย่อข้อความก่อนเพิ่มรุ่นเว็บ','Shorten the steps before adding the website version.',true); return; }
    steps.value=next; steps.dispatchEvent(new Event('input',{bubbles:true}));
  }
  steps.focus();
});
let saveTimer;
lockForm(uncertain);
form.addEventListener('input',()=>{if(busy||uncertain)return;dirty=true;persisted=false;clearTimeout(saveTimer);saveTimer=setTimeout(()=>saveDraft(),300);});
window.addEventListener('beforeunload',event=>{if((dirty&&!persisted)||busy){event.preventDefault();event.returnValue='';}});
document.getElementById('reportSaveDraft').addEventListener('click',()=>saveDraft(true));
document.getElementById('reportClearDraft').addEventListener('click',()=>{if(busy)return;if(!confirm(uncertain?say('คำขอเดิมอาจส่งถึงแล้ว เลขที่ '+reportId+' หากเริ่มเรื่องใหม่อาจซ้ำกัน ล้างฉบับร่างและเริ่มใหม่หรือไม่','The original request may already have arrived. ID: '+reportId+'. A new report could duplicate it. Clear the draft and start again?'):say('ล้างฉบับร่างบนอุปกรณ์นี้หรือไม่ เรื่องที่ส่งแล้วจะยังอยู่','Clear the local draft? Submitted reports will be kept.')))return;try{localStorage.removeItem(draftKey);}catch{}try{sessionStorage.removeItem(reportId);}catch{}guestKey='';form.reset();dirty=false;persisted=false;uncertain=false;reportId=crypto.randomUUID();lockForm(false);tell('ล้างฉบับร่างแล้ว','Draft cleared');});
function validate(){let first=null;for(const [id,min,max] of [['reportSubject',5,160],['reportDescription',10,6000],['reportSteps',0,3000],['reportExpected',0,3000],['reportContact',0,254]]){const input=document.getElementById(id),error=document.getElementById(id+'Error');const length=input.value.trim().length;const invalid=length<min||length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(input.value);input.setAttribute('aria-invalid',String(invalid));error.hidden=!invalid;if(invalid){error.textContent=say(`กรอก ${min}–${max.toLocaleString()} ตัวอักษร`,`Use ${min}–${max.toLocaleString()} characters`);first||=input;}}
const accepted=document.getElementById('reportConsent').checked;const consentError=document.getElementById('reportConsentError');consentError.hidden=accepted;if(!accepted){consentError.textContent=say('โปรดยอมรับการส่งข้อมูลนี้ก่อน','Please agree to sending this report');first||=document.getElementById('reportConsent');}first?.focus();return !first;}
form.addEventListener('submit',async event=>{event.preventDefault();if(busy||!validate())return;if(navigator.onLine===false){saveDraft();tell('ยังออฟไลน์อยู่ ฉบับร่างยังอยู่ กรุณาเชื่อมต่อก่อนส่ง','You are offline. Your draft is kept; reconnect before sending.',true);return;}
const submitEpoch=accountEpoch;busy=true;saveDraft();lockForm(true);const button=document.getElementById('reportSubmit');button.disabled=true;button.textContent=say('กำลังส่ง…','Sending…');form.setAttribute('aria-busy','true');tell('กำลังรอฐานข้อมูลยืนยันรับเรื่อง โปรดอย่าปิดหน้านี้','Waiting for the database to confirm your report. Keep this page open.');
try{await prepareReceipt();if(submitEpoch!==accountEpoch)return;saveDraft();const receipt=await createReport({...values(),reportId});if(submitEpoch!==accountEpoch)return;dirty=false;persisted=false;uncertain=false;clearTimeout(saveTimer);try{localStorage.removeItem(draftKey);}catch{}const box=document.getElementById('reportReceipt');box.replaceChildren();const h=document.createElement('h3');h.textContent=say('รับเรื่องเรียบร้อยแล้ว','Report received');const p=document.createElement('p');p.textContent=say('เลขที่เรื่อง','Report ID');const code=document.createElement('p');code.className='report-receipt';code.textContent=receipt.id;const note=document.createElement('p');note.className='muted';note.textContent=user?say('ติดตามสถานะและคำตอบได้ในรายการด้านล่าง','Follow the status and replies in the list below'):say('โปรดเก็บเลขที่นี้ไว้ เรื่องนี้ไม่ได้เชื่อมกับบัญชีเพราะส่งโดยไม่ล็อกอิน หากติดต่ออีกครั้งให้ระบุเลขที่เรื่อง','Keep this receipt. This guest report is not linked to an account. Include its ID if you contact us again.');box.append(h,p,code,note);if(!user)showReceiptLink(box,receipt.id);guestKey='';box.hidden=false;tell('ฐานข้อมูลยืนยันรับเรื่องแล้ว เจ้าของเว็บไซต์จะเห็นในหลังบ้าน','The database has confirmed your report. The owner can now see it in the dashboard.');form.reset();reportId=crypto.randomUUID();window.TaithaiAnalytics?.track('report_submitted',{action:'support-form'});await refreshHistory();}
catch(error){if(submitEpoch!==accountEpoch)return;uncertain=error.deliveryUnknown===true;saveDraft();if(uncertain)tell('ยังยืนยันไม่ได้ว่าส่งถึงแล้วหรือไม่ ฉบับร่างและเลขที่เรื่องเดิมยังอยู่ กดส่งอีกครั้งในหน้านี้เพื่อตรวจคำขอเดิม อย่าสร้างเรื่องซ้ำ','Delivery is not confirmed yet. Your draft and original ID are kept. Retry on this page to check the same request; do not create a duplicate.',true);else if(error.code==='permission-denied')tell('ส่งเรื่องไม่สำเร็จ หรือเลขที่เรื่องนี้อาจถูกส่งไปแล้ว เก็บเลขที่นี้ไว้และลองรีเฟรชรายการหากล็อกอิน: '+reportId,'The request was denied, or this ID may already have been submitted. Keep this ID and refresh your reports if signed in: '+reportId,true);else tell('ส่งเรื่องไม่สำเร็จ ฉบับร่างยังอยู่ ตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง','Your report could not be confirmed. The draft is kept. Check your connection and retry.',true);}
finally{if(submitEpoch===accountEpoch){busy=false;lockForm(uncertain);button.disabled=false;button.textContent=say('ส่งเรื่อง','Send report');form.removeAttribute('aria-busy');}}});
function accountNote(){document.getElementById('reportAccountNote').textContent=user?say('กำลังส่งในชื่อ '+(user.displayName||user.email)+' คุณจะดูสถานะและคำตอบได้จากหน้านี้','Submitting as '+(user.displayName||user.email)+'. You can follow the status and replies here.'):say('ส่งแบบแขกแล้วเก็บลิงก์ส่วนตัวไว้ติดตาม หรือเข้าสู่ระบบเพื่อเก็บเรื่องไว้ในบัญชี','Submit as a guest and keep your private tracking link, or sign in to keep reports in your account.');const note=document.getElementById('reportAccountNote');if(!user){const a=document.createElement('a');a.href='/account/';a.textContent=say(' ไปหน้าบัญชี',' Open account');note.append(a);}}
function statusLabel(value){return ({open:say('รับเรื่องแล้ว','Open'),in_progress:say('กำลังตรวจสอบ','In progress'),resolved:say('แก้ไขแล้ว','Resolved'),closed:say('ปิดเรื่อง','Closed')})[value]||value;}
async function refreshHistory(append=false){const request=++historyRequest;const uid=user?.uid||'';const box=document.getElementById('myReports');if(!user){box.textContent=say('เรื่องที่ส่งโดยไม่ล็อกอินไม่ถูกเชื่อมกับบัญชี เข้าสู่ระบบก่อนส่งเรื่องถัดไปเพื่อติดตามได้','Guest reports are not linked to an account. Sign in before your next submission to follow it.');historyCursor=null;return;}if(!append){historyCursor=null;box.textContent=say('กำลังโหลดเรื่องของคุณ…','Loading your reports…');}try{const response=await listMyReports({limit:20,...(append&&historyCursor?{cursor:historyCursor}:{})});if(request!==historyRequest||user?.uid!==uid)return;if(!append)box.replaceChildren();box.querySelector('[data-load-reports]')?.remove();historyCursor=response.nextCursor;for(const report of response.items){const article=document.createElement('article');article.className='notice';const h=document.createElement('h3');h.textContent=report.subject;const meta=document.createElement('p');meta.className='small';meta.textContent=`${report.app} · ${statusLabel(report.status)} · ${new Date(report.createdAt).toLocaleString(lang()==='th'?'th-TH':'en-GB',{timeZone:'Asia/Bangkok'})}`;const id=document.createElement('p');id.className='small';id.textContent=report.id;article.append(h,meta,id);if(report.publicReply){const reply=document.createElement('p');reply.style.whiteSpace='pre-wrap';reply.textContent=say('คำตอบ: ','Reply: ')+report.publicReply;article.append(reply);}box.append(article);}if(!box.children.length)box.textContent=say('ยังไม่มีเรื่องที่ส่งด้วยบัญชีนี้','No reports have been sent with this account');if(historyCursor){const button=document.createElement('button');button.dataset.loadReports='';button.type='button';button.className='button button-secondary';button.textContent=say('ดูเพิ่มเติม','Load more');button.addEventListener('click',()=>refreshHistory(true));box.append(button);}}
catch(error){if(request!==historyRequest)return;if(!append)box.replaceChildren();const note=document.createElement('p');note.className='notice notice-error';note.textContent=say('โหลดรายการเพิ่มเติมไม่สำเร็จ รายการเดิมยังอยู่ กดรีเฟรชเพื่อลองใหม่','Could not load reports. Existing rows are kept; use Refresh to try again.');box.append(note);}}
document.getElementById('refreshMyReports').addEventListener('click',()=>refreshHistory());
window.addEventListener('taithai:preferences',()=>{accountNote();refreshHistory();});
accountNote();refreshHistory();
function acceptAccount(value) {
  const nextKey = value?.uid ? DRAFT_KEY + '.' + value.uid : DRAFT_KEY;
  if (activeScope !== nextKey) {
    clearTimeout(saveTimer);
    if (busy) uncertain = true;
    if (dirty || busy) saveDraft();
    accountEpoch++;
    activeScope = draftKey = nextKey;
    dirty = persisted = busy = uncertain = false; guestKey = ''; reportId = crypto.randomUUID();
    form.reset(); form.removeAttribute('aria-busy');
    for (const error of form.querySelectorAll('[aria-invalid]')) error.removeAttribute('aria-invalid');
    for (const field of ['reportSubject','reportDescription','reportSteps','reportExpected','reportContact','reportConsent']) {
      const error = document.getElementById(field+'Error'); if(error) error.hidden=true;
    }
    status.textContent=''; status.hidden=true;
    const box=document.getElementById('reportReceipt');box.replaceChildren();box.hidden=true;
    document.getElementById('reportSubmit').textContent=say('ส่งเรื่อง','Send report');
    restoreDraft(); lockForm(uncertain);
  }
  user=value; form.inert=false; accountNote(); refreshHistory();
}
let unsubscribe = () => {}, authCycle = 0;
function observeAccount() {
  const cycle = ++authCycle;
  import('/firebase-auth.js?v=20260725-2').then(auth => {
    if (cycle === authCycle) unsubscribe = auth.subscribeAuth(value => { if (cycle === authCycle) acceptAccount(value); });
  }).catch(() => { if (cycle === authCycle) acceptAccount(null); });
}
window.addEventListener('pagehide', () => {
  authCycle++; accountEpoch++; historyRequest++;
  unsubscribe(); clearTimeout(saveTimer);
  if (busy) uncertain=true;
  if (dirty || busy) saveDraft();
  activeScope=undefined; busy=false; dirty=false; user=null; guestKey='';
  form.reset(); form.inert=true; status.textContent='';
  document.getElementById('reportReceipt').replaceChildren();
  document.getElementById('reportReceipt').hidden=true;
  document.getElementById('reportAccountNote').textContent='';
  document.getElementById('myReports').replaceChildren();
});
window.addEventListener('pageshow', event => { if (event.persisted) observeAccount(); });
form.inert=true;
observeAccount();
