/* Mail mask settings. The database enforces every rule; this page explains them. */
import { subscribeAuth, auth, openSignIn } from './taithai-auth.js';
import { callBackend } from './taithai-backend.js';
import { cleanName, nameProblem, cleanDestination, MASK_DOMAIN } from './mailmask-rules.js';

const $ = id => document.getElementById(id);
const say = (th, en) => window.TaithaiPreferences?.get().language === 'en' ? en : th;
const messages = {
  EMAIL_NOT_VERIFIED: ['ยืนยันอีเมลของบัญชี Taithai ก่อนใช้หน้ากากเมล', 'Verify your Taithai account email first.'],
  MAILMASK_CLOSED: ['หน้ากากเมลยังอยู่ในช่วงทดสอบ และยังไม่เปิดให้บัญชีนี้ใช้', 'Mail masks are still being tested and are not open to this account yet.'],
  INVALID_MASK: ['ใช้ตัวอักษรอังกฤษ ตัวเลข หรือขีดกลาง 3–30 ตัว ห้ามขึ้นต้นหรือลงท้ายด้วยขีด และห้ามใส่จุด', 'Use 3–30 English letters, numbers or hyphens. No dots, and no hyphen at either end.'],
  MASK_TAKEN: ['ชื่อนี้มีผู้ใช้แล้วหรือสงวนไว้ ลองชื่ออื่น', 'This name is taken or reserved. Try another one.'],
  MASK_LIMIT: ['บัญชีนี้ใช้สิทธิ์จองชื่อครบแล้ว กลับมาใช้ชื่อเดิมได้', 'This account has used all its names. You can reuse one of them.'],
  INVALID_DESTINATION: ['ใส่ที่อยู่ Gmail ที่ถูกต้อง เช่น you@gmail.com', 'Enter a valid Gmail address, such as you@gmail.com.'],
  CODE_LIMIT: ['ขอรหัสบ่อยเกินไป รอ 1 นาทีแล้วลองใหม่ หากยังไม่ได้ ให้ลองพรุ่งนี้', 'Too many codes requested. Wait a minute; if it still fails, try tomorrow.'],
  SEND_FAILED: ['ส่งรหัสไม่สำเร็จ รอ 1 นาทีแล้วลองใหม่', 'The code could not be sent. Wait a minute and try again.'],
  NOT_CONFIGURED: ['ระบบส่งเมลยังไม่พร้อม รหัสจึงยังส่งไม่ได้ ชื่อของคุณจองไว้แล้ว', 'Email sending is not ready yet, so no code was sent. Your name is saved.'],
  WRONG: ['รหัสไม่ถูกต้อง', 'That code is not correct.'],
  EXPIRED: ['รหัสหมดอายุหรือใส่ผิดเกินกำหนด ขอรหัสใหม่', 'The code expired or was tried too many times. Request a new one.']
};
const fallback = ['เชื่อมต่อไม่สำเร็จ ลองอีกครั้ง', 'Connection failed. Please try again.'];

let state = null, view = 'loading', epoch = 0, busy = false, note = null;
function announce(value, error = false) { note = value && { value, error }; renderNote(); }
function renderNote() {
  const status = $('maskMessage');
  status.hidden = !note;
  status.classList.toggle('notice-error', Boolean(note?.error));
  status.textContent = note ? say(...note.value) : '';
}
function preview() {
  $('maskPreview').textContent = `${cleanName($('maskName').value) || 'name'}.shopping@${MASK_DOMAIN}`;
}
function render() {
  for (const part of document.querySelectorAll('[data-mask-view]')) part.hidden = !part.dataset.maskView.split(' ').includes(view);
  for (const control of document.querySelectorAll('#main button, #main input')) control.disabled = busy;
  renderNote(); preview();
  const released = state?.released || [];
  $('maskReleased').hidden = !released.length;
  $('maskReleased').textContent = released.length ? say('ชื่อที่คุณเคยใช้และกลับมาใช้ได้: ', 'Names you can use again: ') + released.join(', ') : '';
  const mask = state?.mask;
  if (!mask) return;
  $('maskAddress').textContent = `${mask.name}.*@${MASK_DOMAIN}`;
  $('maskExample').textContent = `${mask.name}.shopping@${MASK_DOMAIN}`;
  $('maskDestination').textContent = mask.destination || say('ยังไม่ได้ยืนยัน', 'Not verified yet');
  $('maskState').textContent = !mask.destination ? say('รอยืนยัน Gmail', 'Waiting for verification') : mask.enabled ? say('กำลังส่งต่อ', 'Forwarding') : say('ปิดอยู่', 'Off');
  $('maskToggle').hidden = !mask.destination;
  $('maskToggle').textContent = mask.enabled ? say('ปิดการส่งต่อ', 'Turn off') : say('เปิดการส่งต่อ', 'Turn on');
  $('maskUsage').textContent = say(`ส่งต่อแล้ว ${mask.sent} จาก ${mask.limit} ฉบับใน 24 ชั่วโมง`, `${mask.sent} of ${mask.limit} messages forwarded in 24 hours`)
    + (mask.held ? say(` · ไม่ได้ส่งต่อ ${mask.held} ฉบับ`, ` · ${mask.held} not forwarded`) : '');
  $('maskVerify').hidden = !mask.pending;
  $('maskPending').textContent = mask.pending || '';
}
async function run(work) {
  if (busy) return;
  const user = auth.currentUser, current = epoch;
  if (!user) return;
  busy = true; announce(null); render();
  try { await work(async (name, payload) => {
    const result = await callBackend(name, payload, await user.getIdToken());
    if (current !== epoch) throw Error('ACCOUNT_CHANGED');
    return result;
  }, user); }
  catch (error) { if (current === epoch) announce(messages[error.code] || fallback, true); }
  finally { if (current === epoch) { busy = false; render(); } }
}
function accept(next) { state = next; view = next.mask ? 'active' : 'claim'; }
const fail = code => { throw Object.assign(Error(code), { code }); };
async function requestCode(user) {
  const response = await fetch('/api/mailmask/?action=code', {
    method: 'POST', cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(45000),
    headers: { Authorization: 'Bearer ' + await user.getIdToken() }
  });
  if (!response.ok) fail((await response.json().catch(() => ({}))).error || 'SEND_FAILED');
  announce(['ส่งรหัส 6 หลักแล้ว หากไม่พบ ให้ดูในโฟลเดอร์สแปม', 'A 6-digit code is on its way. Check spam if you cannot find it.']);
}
async function afterDestination(next, user) {
  accept(next); render();
  if (next.mask.pending) await requestCode(user);
  else announce(['พร้อมใช้งานแล้ว', 'Your mail mask is ready.']);
}
async function load(user) {
  const current = ++epoch;
  state = null; busy = false; note = null; view = user ? 'loading' : 'signed-out'; render();
  for (const form of document.querySelectorAll('#main form')) form.reset();
  if (!user) return;
  $('maskEmail').value = cleanDestination(user.email);
  try {
    const next = await callBackend('taithai_mailmask', {}, await user.getIdToken());
    if (current !== epoch) return;
    accept(next);
  } catch (error) {
    if (current !== epoch) return;
    view = 'error'; announce(messages[error.code] || fallback, true);
  }
  render();
}

$('maskSignIn').addEventListener('click', () => openSignIn());
$('maskRetry').addEventListener('click', () => load(auth.currentUser));
$('maskName').addEventListener('input', preview);
$('maskClaim').addEventListener('submit', event => {
  event.preventDefault();
  const name = cleanName($('maskName').value), email = cleanDestination($('maskEmail').value);
  run(async (call, user) => {
    const problem = nameProblem(name) || (email ? '' : 'INVALID_DESTINATION');
    if (problem) fail(problem);
    await afterDestination(await call('taithai_mailmask_claim', { mask_name: name, email }), user);
  });
});
$('maskChange').addEventListener('submit', event => {
  event.preventDefault();
  const email = cleanDestination($('maskNewEmail').value);
  run(async (call, user) => {
    if (!email) fail('INVALID_DESTINATION');
    await afterDestination(await call('taithai_mailmask_destination', { email }), user);
    $('maskNewEmail').value = '';
  });
});
$('maskVerify').addEventListener('submit', event => {
  event.preventDefault();
  const code = $('maskCode').value.replace(/\s/g, '');
  run(async call => {
    const result = await call('taithai_mailmask_confirm', { code });
    if (result !== 'OK') fail(result);
    accept(await call('taithai_mailmask', {}));
    $('maskCode').value = '';
    announce(['ยืนยันแล้ว เมลใหม่จะส่งไปที่ Gmail นี้', 'Verified. New mail will go to this Gmail address.']);
  });
});
$('maskResend').addEventListener('click', () => run((_call, user) => requestCode(user)));
$('maskToggle').addEventListener('click', () => run(async call => {
  accept(await call('taithai_mailmask_enable', { turn_on: !state.mask.enabled }));
}));
$('maskDelete').addEventListener('click', () => {
  if (!confirm(say('ลบหน้ากากเมลนี้หรือไม่ เมลที่ส่งมาหลังจากนี้จะไม่ถูกส่งต่อ ชื่อยังสงวนไว้ให้บัญชีคุณ', 'Delete this mail mask? New mail will no longer be forwarded. The name stays reserved for your account.'))) return;
  run(async call => {
    accept(await call('taithai_mailmask_release', {}));
    announce(['ลบแล้ว', 'Deleted.']);
  });
});
window.addEventListener('taithai:preferences', render);
let shown;
subscribeAuth(user => {
  const key = user ? user.uid + ' ' + user.email : '';
  if (key === shown) return;
  shown = key; void load(user);
});
