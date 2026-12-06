const t = (th, en) => document.documentElement.lang.startsWith('th') ? th : en;
function element(tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}
const paths = {
  close: 'm6 6 12 12M18 6 6 18', arrow: 'M4 12h15m-6-6 6 6-6 6',
  mail: 'M3 5h18v14H3z m0 1 9 7 9-7', user: 'M15 21H3v-2a6 6 0 0 1 12 0z M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M19 7v8m-4-4h8',
  key: 'M11 15a6 6 0 1 1 2-5l9 0v4h-3v3h-4l-3-3', check: 'm4 12 5 5L20 6',
  back: 'm11 5-7 7 7 7M4 12h16', refresh: 'M20 8a8 8 0 1 0 0 8 M20 3v5h-5'
};
function button(title, icon, action, type = 'button') {
  const node = element('button');
  node.type = type;
  if (icon) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    const path = document.createElementNS(svg.namespaceURI,'path');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    path.setAttribute('d',paths[icon]);
    svg.append(path); node.append(svg);
  }
  node.append(document.createTextNode(title));
  if (action) node.onclick = action;
  return node;
}
function field(form, title, name, type, autocomplete) {
  const label = element('label', title);
  const input = element('input');
  Object.assign(input, { name, type, autocomplete, required: true });
  if (type === 'email') Object.assign(input, { maxLength: 254, autocapitalize: 'none', spellcheck: false, dir: 'ltr' });
  if (autocomplete === 'one-time-code') Object.assign(input, { inputMode: 'numeric', pattern: '[0-9]{6,10}', maxLength: 10, dir: 'ltr' });
  if (autocomplete === 'new-password') input.minLength = 8;
  label.append(input); form.append(label);
  return input;
}
const passwordLabel = () => t('รหัสผ่านใหม่ (อย่างน้อย 8 ตัวอักษร)', 'New password (at least 8 characters)');
const codeLabel = () => t('รหัส OTP ในอีเมล', 'Code from your email');
const emailLabel = () => t('อีเมล', 'Email');
const resendLabel = () => t('ส่งรหัสอีกครั้ง', 'Resend code');
const sentTo = email => t('ตรวจกล่องจดหมายของ ', 'Check the inbox for ') + email;
function friendly(error, fallback) {
  const code = error?.code || error?.message;
  if (error?.status === 429) return t('ขอรหัสถี่เกินไป รอสักครู่แล้วลองอีกครั้ง', 'Too many requests. Wait a moment and try again.');
  if (code === 'ACCOUNT_CHANGED') return t('บัญชีที่เปิดอยู่เปลี่ยนแล้ว กรุณาปิดหน้าต่างนี้แล้วลองอีกครั้ง', 'Your account changed. Close this window and try again.');
  if (code === 'SAME_EMAIL') return t('กรุณาใส่อีเมลใหม่ที่ต่างจากอีเมลปัจจุบัน', 'Enter a different email address.');
  if (code === 'weak_password' || code === 'same_password') return t('กรุณาเลือกรหัสผ่านใหม่ที่ยาวขึ้นและต่างจากรหัสเดิม', 'Choose a longer password that differs from the previous one.');
  if (code === 'otp_expired') return t('รหัสไม่ถูกต้องหรือหมดอายุแล้ว ขอรหัสใหม่ได้', 'The code is incorrect or expired. You can request another.');
  return fallback;
}
let active;
function sheet() {
  if (!document.querySelector('link[href="/assets/taithai-sign-in.css"]')) {
    const css = element('link'); css.rel = 'stylesheet'; css.href = '/assets/taithai-sign-in.css'; document.head.append(css);
  }
  const dialog = element('dialog'); dialog.className = 'taithai-sign-in';
  const heading = element('h2'); heading.id = 'taithai-auth-heading'; dialog.setAttribute('aria-labelledby',heading.id);
  const close = button(t('ปิด','Close'), 'close', () => dialog.close());
  close.className = 'signin-close'; close.setAttribute('aria-label',t('ปิด','Close'));
  const header = element('header'); header.append(heading,close);
  const hint = element('p'); hint.className = 'signin-hint';
  const form = element('form');
  const status = element('p'); status.setAttribute('role','status'); status.className = 'signin-status';
  const actions = element('div'); actions.className = 'signin-actions';
  dialog.append(header,hint,form,status,actions); document.body.append(dialog);
  let result = null, busy = false;
  const done = new Promise(resolve => dialog.addEventListener('close', () => {
    dialog.remove(); active = null; resolve(result);
  }, { once:true }));
  active = done; dialog.showModal();
  function screen(title, note = '') {
    heading.textContent = title; hint.textContent = note; hint.hidden = !note;
    form.replaceChildren(); actions.replaceChildren(); status.textContent = ''; form.onsubmit = null;
  }
  async function run(task, fallback) {
    if (busy || !dialog.open) return;
    busy = true; dialog.setAttribute('aria-busy','true'); form.inert = true; actions.inert = true;
    status.textContent = t('กำลังดำเนินการ…','Please wait…');
    try { await task(); }
    catch (error) { if (dialog.open) status.textContent = friendly(error, fallback); }
    finally {
      busy = false; form.inert = false; actions.inert = false; dialog.removeAttribute('aria-busy');
      if (dialog.open && !form.contains(document.activeElement) && !actions.contains(document.activeElement)) form.querySelector('input,button')?.focus();
    }
  }
  function submit(title, icon, task, fallback) {
    form.append(button(title,icon,null,'submit'));
    form.onsubmit = event => { event.preventDefault(); if (form.reportValidity()) void run(task, fallback); };
  }
  function finish(value) { result = value; if (dialog.open) dialog.close(); }
  return { dialog, form, actions, status, screen, run, submit, finish, done };
}
const sendError = () => t('ส่งอีเมลไม่สำเร็จ กรุณาลองอีกครั้ง', 'The email could not be sent. Please try again.');
const verifyError = () => t('ตรวจสอบรหัสไม่ได้ กรุณาตรวจรหัสหรือลองขอใหม่', 'We could not verify the code. Check it or request another.');

export function openSignInDialog(api, mode = 'code') {
  if (active) return active;
  const ui = sheet();
  let email = '', mailReady = null, googleReady = false;
  const modes = {
    code: t('เข้าสู่ระบบด้วย OTP','Sign in with a code'),
    password: t('เข้าสู่ระบบด้วยรหัสผ่าน','Sign in with a password'),
    signup: t('สร้างบัญชี','Create account')
  };
  function show(next) {
    if (!ui.dialog.open) return;
    mode = next in modes ? next : 'code';
    const signup = mode === 'signup', otp = mode === 'code';
    ui.screen(modes[mode], signup ? t('ใช้อีเมลที่คุณเปิดรับรหัส OTP ได้ ชื่อที่แสดงซ้ำกับคนอื่นได้', 'Use an email inbox you can open. Your display name can be shared by others.') : '');
    const name = signup ? field(ui.form,t('ชื่อที่แสดง','Display name'),'name','text','nickname') : null;
    if (name) name.maxLength = 160;
    const address = field(ui.form,emailLabel(),'email','email','email'); address.value = email;
    const pass = otp ? null : field(ui.form, signup ? passwordLabel() : t('รหัสผ่าน','Password'), 'password','password', signup ? 'new-password' : 'current-password');
    ui.submit(otp ? t('ส่ง OTP ทางอีเมล','Email me a code') : modes[mode], otp ? 'mail' : 'arrow', async () => {
      email = address.value.trim().toLowerCase();
      if (signup) {
        const displayName = name.value.trim();
        if (!displayName || [...displayName].length > 80 || /[\u0000-\u001f\u007f-\u009f]/u.test(displayName)) {
          ui.status.textContent = t('ใส่ชื่อที่แสดง 1–80 ตัวอักษร','Enter a display name of 1–80 characters.'); name.focus(); return;
        }
        const user = await api.register({ email, name: displayName, password: pass.value });
        pass.value = '';
        if (user) ui.finish(user); else challenge(true);
      } else if (otp) {
        await api.sendEmailCode(email); challenge(false);
      } else {
        try { ui.finish(await api.passwordLogin(email,pass.value)); }
        catch (error) {
          if (error?.code !== 'email_not_confirmed') throw error;
          challenge(true);
        }
      }
    }, signup ? t('สมัครไม่สำเร็จ ลองอีกครั้งหรือใช้อีเมลเดิมเข้าสู่ระบบ','Could not register. Try again or sign in with your existing email.')
      : otp ? sendError() : t('เข้าสู่ระบบไม่ได้ ตรวจอีเมลและรหัสผ่าน หรือใช้ OTP ทางอีเมล', 'Check your email and password, or sign in with an email code.'));
    for (const [key,title] of Object.entries(modes)) {
      if (key !== mode) ui.actions.append(button(mode === 'password' && key === 'code' ? t('ลืมรหัสผ่าน? รับ OTP ทางอีเมล','Forgot password? Get an email code') : title, {code:'mail', password:'key', signup:'user'}[key], () => { email = address.value; show(key); }));
    }
    const google = button(googleReady ? t('ดำเนินการต่อด้วย Google','Continue with Google') : t('Google · ยังไม่พร้อมใช้งาน','Google · temporarily unavailable'), null,
      () => ui.run(api.googleLogin, t('เปิด Google ไม่สำเร็จ กรุณาลองอีกครั้ง','Could not open Google. Try again.')));
    google.dataset.google = ''; google.disabled = !googleReady; ui.actions.append(google);
    updateDelivery();
    (name || address).focus();
  }
  function updateDelivery() {
    const send = ui.form.querySelector('[type=submit]');
    if (!send || !ui.form.querySelector('[type=email]') || mode === 'password') return;
    send.disabled = mailReady !== true;
    ui.status.textContent = mailReady === null ? t('กำลังตรวจระบบอีเมล…','Checking email delivery…')
      : mailReady ? '' : t('ยังส่ง OTP ไม่ได้ กรุณาลองอีกครั้งภายหลัง', 'Email codes are temporarily unavailable. Please try again later.');
  }
  function challenge(signup) {
    if (!ui.dialog.open) return;
    ui.screen(t('ยืนยันอีเมล','Verify your email'), signup ? sentTo(email) + t(' หากใช้อีเมลนี้สมัครแล้ว ให้เข้าสู่บัญชีเดิมด้วย OTP หรือรหัสผ่าน', '. Already registered? Sign in to the same account with a code or password.') : sentTo(email));
    const token = field(ui.form,codeLabel(),'code','text','one-time-code');
    ui.submit(t('ยืนยันรหัส','Verify code'),'check', async () => ui.finish(await api.verifyEmailCode(email,token.value.trim())), verifyError());
    ui.actions.append(button(resendLabel(),'refresh', () => ui.run(async () => {
      if (signup) await api.resendRegistration(email); else await api.sendEmailCode(email);
      ui.status.textContent = t('ตรวจอีเมลเพื่อดูรหัสล่าสุด','Check your inbox for the latest code.');
    },sendError())), button(t('กลับไปเข้าสู่ระบบ','Back to sign in'),'back', () => show('code')));
    if (signup) ui.actions.prepend(button(t('รับ OTP เข้าบัญชีเดิม','Get a code for my existing account'), 'mail', () => ui.run(async () => {
      await api.sendEmailCode(email, false); challenge(false);
    }, sendError())));
    token.focus();
  }
  show(mode);
  Promise.resolve().then(api.channels).then(value => { mailReady = Boolean(value?.email); updateDelivery(); })
    .catch(() => { mailReady = false; updateDelivery(); });
  Promise.resolve().then(api.googleAvailable).then(value => {
    googleReady = Boolean(value);
    const control = ui.actions.querySelector('[data-google]');
    if (control && googleReady) { control.disabled = false; control.textContent = t('ดำเนินการต่อด้วย Google','Continue with Google'); }
  }).catch(() => {});
  return ui.done;
}

export function openCredentialsDialog(api, user, mode) {
  if (active) return active;
  const ui = sheet();
  if (mode === 'email') {
    ui.screen(t('เปลี่ยนอีเมล','Change email'), t('อีเมลปัจจุบัน · ','Current email · ') + user.email);
    const address = field(ui.form,t('อีเมลใหม่','New email'),'email','email','email');
    ui.submit(t('ส่งลิงก์ยืนยัน','Send confirmation links'),'mail',async () => {
      await api.changeEmail(user,address.value);
      ui.screen(t('ยืนยันอีเมลทั้งสองกล่อง','Confirm both email addresses'),
        t('เปิดลิงก์ที่ส่งไปยังอีเมลเดิมและอีเมลใหม่ เมื่อยืนยันครบแล้วให้เปิดหน้าบัญชีอีกครั้ง', 'Open the links in your current and new inboxes. Once both are confirmed, reopen your account.'));
      ui.actions.append(button(t('เสร็จแล้ว','Done'),'check', () => ui.finish(true)));
    },t('เปลี่ยนอีเมลไม่ได้ ตรวจที่อยู่ใหม่หรือลองอีกครั้ง','Could not change email. Check the new address or try again.'));
  } else {
    const title = t('ตั้งหรือเปลี่ยนรหัสผ่าน','Set or change password');
    ui.screen(title, t('ยืนยันด้วย OTP ที่ส่งไปยัง ','Verify with a code sent to ') + user.email);
    ui.submit(t('ส่ง OTP ทางอีเมล','Email me a code'),'mail', async () => {
      await api.sendPasswordCode(user); if (!ui.dialog.open) return;
      ui.screen(title,sentTo(user.email));
      const token = field(ui.form,codeLabel(),'code','text','one-time-code');
      const pass = field(ui.form,passwordLabel(),'password','password','new-password');
      ui.submit(t('บันทึกรหัสผ่าน','Save password'),'key',async () => {
        await api.changePassword(user,token.value.trim(),pass.value);
        pass.value = ''; ui.finish(true);
      },verifyError());
      ui.actions.append(button(resendLabel(),'refresh', () => ui.run(async () => {
        await api.sendPasswordCode(user); ui.status.textContent = sentTo(user.email);
      },sendError())));
    },sendError());
  }
  ui.form.querySelector('input,button')?.focus();
  return ui.done;
}
