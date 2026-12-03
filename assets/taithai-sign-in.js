let pending;
export function openSignInDialog({ sendEmailCode, verifyEmailCode, channels }) {
  if (pending) return pending;
  const t = (th, en) => document.documentElement.lang === 'th' ? th : en;
  const make = (tag, text) => { const el = document.createElement(tag); if (text) el.textContent = text; return el; };
  const dialog = make('dialog');
  dialog.className = 'taithai-sign-in';
  dialog.setAttribute('aria-labelledby', 'taithai-signin-title');
  const sheet = make('link');
  sheet.rel = 'stylesheet'; sheet.href = '/assets/taithai-sign-in.css';
  if (!document.querySelector('link[href="/assets/taithai-sign-in.css"]')) document.head.append(sheet);
  const title = make('h2', t('เข้าสู่ระบบ Taithai', 'Sign in to Taithai'));
  title.id = 'taithai-signin-title';
  const close = make('button', t('ปิด', 'Close'));
  close.className = 'signin-close'; close.type = 'button'; close.onclick = () => dialog.close();
  const form = make('form');
  const label = make('label', t('อีเมลของคุณ', 'Your email'));
  const input = make('input');
  input.type = 'email'; input.required = true; input.maxLength = 254; input.autocomplete = 'email';
  label.append(input);
  const status = make('p'); status.setAttribute('role','status');
  const submit = make('button', t('ส่งรหัสทางอีเมล', 'Email me a code'));
  submit.type = 'submit';
  const restart = make('button', t('เปลี่ยนอีเมลหรือขอรหัสใหม่', 'Change email or request a new code'));
  restart.type = 'button'; restart.hidden = true;
  const google = make('button', t('Google · ยังไม่พร้อมใช้งาน', 'Google · temporarily unavailable'));
  google.disabled = true; google.type = 'button';
  form.append(label, submit, restart, status);
  dialog.append(close, title, form, google);
  document.body.append(dialog);
  let email = '', busy = false, result = null;
  const toEmail = () => {
    label.firstChild.textContent = t('อีเมลของคุณ','Your email');
    input.type='email'; input.autocomplete='email'; input.inputMode='email'; input.removeAttribute('pattern');
    input.maxLength=254; input.value=email; email=''; restart.hidden=true; status.textContent='';
    submit.textContent=t('ส่งรหัสทางอีเมล','Email me a code'); input.focus();
  };
  restart.onclick = toEmail;
  form.onsubmit = async event => {
    event.preventDefault();
    if (busy || input.disabled || !form.reportValidity()) return;
    busy=true; submit.disabled=true; restart.disabled=true; input.readOnly=true;
    try {
      if (!email) {
        const address=input.value.trim();
        await sendEmailCode(address);
        if (!dialog.open) return;
        email=address; label.firstChild.textContent=t('รหัสยืนยันในอีเมล','Code from your email');
        input.type='text'; input.autocomplete='one-time-code'; input.inputMode='numeric';
        input.pattern='[0-9]{6,10}'; input.maxLength=10; input.value='';
        status.textContent=t('ตรวจกล่องจดหมายของ ','Check the inbox for ')+email;
        submit.textContent=t('ยืนยันรหัส','Verify code'); restart.hidden=false;
      } else {
        result=await verifyEmailCode(email,input.value.trim());
        if (dialog.open) dialog.close();
      }
    } catch (error) {
      status.textContent = error?.status===429 ? t('ขอรหัสถี่เกินไป โปรดรอสักครู่','Too many requests. Please wait before retrying.')
        : email ? t('รหัสไม่ถูกต้องหรือหมดอายุแล้ว','The code is incorrect or has expired.')
        : t('ยังส่งรหัสไม่ได้ กรุณาลองอีกครั้งภายหลัง','We could not send the code. Please try again later.');
    } finally { busy=false; submit.disabled=false; restart.disabled=false; input.readOnly=false; if(dialog.open) input.focus(); }
  };
  pending = new Promise(resolve => dialog.addEventListener('close', () => {
    dialog.remove(); pending=undefined; resolve(result);
  }, {once:true}));
  submit.disabled=true; input.disabled=true;
  status.textContent=t('กำลังตรวจช่องทางเข้าสู่ระบบ…','Checking sign-in…');
  dialog.showModal();
  Promise.resolve().then(channels).then(available => {
    if (!dialog.open) return;
    if (!available?.email) {
      status.textContent=t('กำลังเชื่อมต่อผู้ส่งอีเมล ยังขอรหัสไม่ได้','Email delivery is being set up. Codes are not available yet.');
      return;
    }
    status.textContent=''; submit.disabled=false; input.disabled=false; input.focus();
  }).catch(()=>{ if(dialog.open) status.textContent=t('ตรวจระบบบัญชีไม่ได้ กรุณาเปิดใหม่อีกครั้ง','Sign-in could not be checked. Close and try again.'); });
  return pending;
}
