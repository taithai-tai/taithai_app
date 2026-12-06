// Taithai account page. Loads the shared sign-in session only when this page is used.
import * as linktreeStore from '../linktree/store.js';

const AUTH_MODULE = '/firebase-auth.js?v=20260725-2';
const AUTH_SDK = '/assets/taithai-auth.js';
const copy = {
  en: {
    loading: 'Checking your account…', retry: 'Try again', loadFailed: 'We could not load your account. Check your connection, then try again.',
    signedOutTitle: 'One account for Taithai', signedOutText: 'Choose Google or email. Use the email address registered to your Taithai account to open your existing profile.',
    signIn: 'Sign in', signingIn: 'Opening sign-in…', signOut: 'Sign out', signingOut: 'Signing out…',
    profile: 'Your profile', displayName: 'Display name', nameHint: 'Choose a name to display across Taithai.',
    save: 'Save name', saving: 'Saving…', nameRequired: 'Enter a display name using 1–80 characters.', nameControl: 'Use a name without control characters.',
    saved: 'Your display name has been saved', unchanged: 'Your display name is already up to date', unsaved: 'You have an unsaved name change',
    username: 'Taithai account ID', usernameHint: 'Choose an available ID of 1–30 letters (a–z) or digits. You can use hyphens and underscores between them.',
    usernameLoading: 'Loading your username…', usernameUnavailable: 'Your username could not load. Try again.', usernameVerify: 'Sign in with a verified email to use a username.',
    usernameSave: 'Save username', usernameSaved: 'Username saved.', usernameSame: 'This is already your username.', usernameTaken: 'That username is taken. Try another one.',
    usernameSaveFailed: 'The username change could not be confirmed. Try again.', usernameUrl: 'Linktree address', usernameUrlNote: 'Changing your username changes your public address. Update links and QR codes you have shared.',
    manageLinktree: 'Edit your Linktree',
    details: 'Account details', email: 'Email', provider: 'Sign-in method', verified: 'Email verification', verifiedYes: 'Verified by your sign-in provider', verifiedNo: 'Not verified',
    created: 'Account created', lastSignIn: 'Last sign-in', missing: 'Not available', google: 'Google', other: 'Other provider',
    signUp: 'Create account', changeEmail: 'Change email', changePassword: 'Set or change password',
    passwordSaved: 'Your new password is ready to use.', pendingEmail: 'Waiting for confirmation of',
    callbackFailed: 'Open the confirmation link in the browser where you started, or sign in with your email to check your account.',
    callbackDone: 'Your account has been verified.', confirmBoth: 'Open the link in the other inbox to finish changing your email.',
    emailNote: 'You can also use an email code if you forget your password.', googleAccount: 'Open Google account',
    session: 'Your session', sessionNote: 'Signing out ends the Taithai session in this browser. Your saved movies, files, and website preferences are kept.',
    appData: 'Your app data', appDataNote: 'Each app manages its own saved content. Signing in here does not move local files or browser data to the cloud.',
    movies: 'Movie Memory account', privacy: 'Privacy and data', support: 'Get help', settings: 'Website settings',
    publicProfile: 'Your public profile', publicProfileNote: 'Choose a username and publish a profile before posting or following people. Your sign-in email is not shown on your public profile.', openProfile:'Set up or view your profile',community:'Community and posts',messages:'Private messages',
    cancelled: 'Sign-in was cancelled. You can try again whenever you are ready.', blocked: 'Google could not open. Allow pop-ups for this site, then try again.',
    offline: 'You appear to be offline. Reconnect and try again.', network: 'We could not reach the sign-in service. Check your connection and try again.',
    unauthorized: 'Sign-in is not available on this domain. Please open taithai.app or report the problem.',
    disabled: 'This account is unavailable. Contact support if you need help.', recentLogin: 'Please sign out and sign in again, then retry this change.',
    operation: 'That action could not be completed. Please try again.', notSignedIn: 'Sign in before changing your profile.', signedOut: 'You have signed out',
    discardSignOut: 'Discard your unsaved changes and sign out?', pending: 'Enter the code sent to your email', sessionChanged: 'Your account changed while saving. Check the active account and try again.',
  },
  th: {
    loading: 'กำลังตรวจสอบบัญชี…', retry: 'ลองอีกครั้ง', loadFailed: 'โหลดบัญชีไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง',
    signedOutTitle: 'บัญชีเดียวสำหรับ Taithai', signedOutText: 'เลือก Google หรืออีเมล ใช้อีเมลเดียวกับที่สมัคร Taithai เพื่อเข้าโปรไฟล์เดิม',
    signIn: 'เข้าสู่ระบบ', signingIn: 'กำลังเปิดหน้าเข้าสู่ระบบ…', signOut: 'ออกจากระบบ', signingOut: 'กำลังออกจากระบบ…',
    profile: 'โปรไฟล์ของคุณ', displayName: 'ชื่อที่แสดง', nameHint: 'เลือกชื่อที่จะแสดงใน Taithai ได้ 1–80 ตัวอักษร',
    save: 'บันทึกชื่อ', saving: 'กำลังบันทึก…', nameRequired: 'ระบุชื่อที่แสดง 1–80 ตัวอักษร', nameControl: 'ชื่อไม่สามารถมีอักขระควบคุมได้',
    saved: 'บันทึกชื่อที่แสดงแล้ว', unchanged: 'ชื่อที่แสดงเป็นชื่อปัจจุบันอยู่แล้ว', unsaved: 'มีชื่อที่แก้ไขแล้วยังไม่ได้บันทึก',
    username: 'ไอดีบัญชี Taithai', usernameHint: 'เลือกไอดีที่ยังว่าง ยาว 1–30 ตัว ใช้ a–z หรือตัวเลข และใช้ขีดกลางหรือขีดล่างคั่นได้',
    usernameLoading: 'กำลังโหลดชื่อผู้ใช้…', usernameUnavailable: 'โหลดชื่อผู้ใช้ไม่สำเร็จ ลองอีกครั้งได้', usernameVerify: 'เข้าสู่ระบบด้วยอีเมล ที่ยืนยันอีเมลแล้วเพื่อใช้ชื่อผู้ใช้',
    usernameSave: 'บันทึกชื่อผู้ใช้', usernameSaved: 'บันทึกชื่อผู้ใช้แล้ว', usernameSame: 'นี่คือชื่อผู้ใช้ปัจจุบันของคุณ', usernameTaken: 'ชื่อผู้ใช้นี้มีคนใช้แล้ว ลองเลือกชื่ออื่น',
    usernameSaveFailed: 'ยืนยันการบันทึกชื่อผู้ใช้ไม่สำเร็จ ลองอีกครั้งได้', usernameUrl: 'ที่อยู่ Linktree', usernameUrlNote: 'เมื่อเปลี่ยนชื่อผู้ใช้ ที่อยู่หน้าเผยแพร่จะเปลี่ยนด้วย กรุณาอัปเดตทั้งลิงก์และ QR ที่เคยแจก',
    manageLinktree: 'แก้ไข Linktree ของคุณ',
    details: 'ข้อมูลบัญชี', email: 'อีเมล', provider: 'วิธีเข้าสู่ระบบ', verified: 'การยืนยันอีเมล', verifiedYes: 'ยืนยันแล้วโดยผู้ให้บริการเข้าสู่ระบบ', verifiedNo: 'ยังไม่ยืนยัน',
    created: 'สร้างบัญชีเมื่อ', lastSignIn: 'เข้าสู่ระบบล่าสุด', missing: 'ไม่มีข้อมูล', google: 'Google', other: 'ผู้ให้บริการอื่น',
    signUp: 'สร้างบัญชี', changeEmail: 'เปลี่ยนอีเมล', changePassword: 'ตั้งหรือเปลี่ยนรหัสผ่าน',
    passwordSaved: 'บันทึกรหัสผ่านใหม่แล้ว', pendingEmail: 'รอยืนยันอีเมลใหม่',
    callbackFailed: 'เปิดลิงก์ยืนยันในเบราว์เซอร์ที่เริ่มไว้ หรือเข้าสู่ระบบด้วยอีเมลเพื่อตรวจบัญชี',
    callbackDone: 'ยืนยันบัญชีเรียบร้อยแล้ว', confirmBoth: 'เปิดลิงก์ในกล่องจดหมายอีกกล่องเพื่อเปลี่ยนอีเมลให้เสร็จ',
    emailNote: 'หากลืมรหัสผ่าน คุณยังรับ OTP ทางอีเมลเพื่อเข้าสู่บัญชีเดิมได้', googleAccount: 'เปิดบัญชี Google',
    session: 'การเข้าสู่ระบบ', sessionNote: 'การออกจากระบบจะสิ้นสุดการเข้าสู่ระบบ Taithai ในเบราว์เซอร์นี้ โดยยังเก็บหนัง ไฟล์ และการตั้งค่าเว็บไซต์ไว้',
    appData: 'ข้อมูลในแอปของคุณ', appDataNote: 'แต่ละแอปจัดการข้อมูลของตัวเอง การเข้าสู่ระบบที่นี่ไม่ได้ย้ายไฟล์หรือข้อมูลในเบราว์เซอร์ขึ้นคลาวด์โดยอัตโนมัติ',
    movies: 'บัญชี Movie Memory', privacy: 'ความเป็นส่วนตัวและข้อมูล', support: 'ขอความช่วยเหลือ', settings: 'ตั้งค่าเว็บไซต์',
    publicProfile: 'โปรไฟล์สาธารณะของคุณ', publicProfileNote:'เลือกชื่อผู้ใช้และเผยแพร่โปรไฟล์ก่อนโพสต์หรือติดตามบัญชีอื่น อีเมลที่ใช้เข้าสู่ระบบจะไม่แสดงบนโปรไฟล์สาธารณะ',openProfile:'ตั้งค่าหรือดูโปรไฟล์',community:'ชุมชนและโพสต์',messages:'ข้อความส่วนตัว',
    cancelled: 'ยกเลิกการเข้าสู่ระบบแล้ว สามารถลองใหม่ได้เมื่อพร้อม', blocked: 'เปิดหน้าต่าง Google ไม่ได้ อนุญาตป๊อปอัปสำหรับเว็บไซต์นี้แล้วลองอีกครั้ง',
    offline: 'ขณะนี้ออฟไลน์ เชื่อมต่ออินเทอร์เน็ตแล้วลองอีกครั้ง', network: 'เชื่อมต่อ Google ไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง',
    unauthorized: 'โดเมนนี้ยังใช้ระบบเข้าสู่ระบบไม่ได้ กรุณาเปิด taithai.app หรือแจ้งปัญหา',
    disabled: 'บัญชีนี้ไม่พร้อมใช้งาน ติดต่อศูนย์ช่วยเหลือหากต้องการความช่วยเหลือ', recentLogin: 'กรุณาออกจากระบบแล้วเข้าสู่ระบบอีกครั้ง ก่อนลองบันทึกใหม่',
    operation: 'ดำเนินการไม่สำเร็จ กรุณาลองอีกครั้ง', notSignedIn: 'เข้าสู่ระบบก่อนเปลี่ยนโปรไฟล์', signedOut: 'ออกจากระบบแล้ว',
    discardSignOut: 'ละทิ้งการแก้ไขที่ยังไม่ได้บันทึกและออกจากระบบหรือไม่', pending: 'กรอกรหัสยืนยันที่ส่งให้ทางอีเมล', sessionChanged: 'บัญชีเปลี่ยนระหว่างบันทึก ตรวจสอบบัญชีที่ใช้งานแล้วลองอีกครั้ง',
  },
};

export function normalizeDisplayName(value) {
  const name = String(value ?? '').trim();
  if (!name || [...name].length > 80) throw new Error('NAME_LENGTH');
  if (/[\u0000-\u001f\u007f-\u009f]/u.test(name)) throw new Error('NAME_CONTROL');
  return name;
}

export function authErrorMessage(error, language = 'en', online = true) {
  const t = copy[language === 'th' ? 'th' : 'en'];
  if (!online) return t.offline;
  const code = error?.code || error?.message || '';
  if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(code)) return t.cancelled;
  if (code === 'auth/popup-blocked') return t.blocked;
  if (code === 'auth/network-request-failed') return t.network;
  if (['auth/unauthorized-domain', 'AUTH_REQUIRES_HTTP'].includes(code)) return t.unauthorized;
  if (code === 'auth/user-disabled') return t.disabled;
  if (code === 'auth/requires-recent-login') return t.recentLogin;
  if (code === 'NAME_LENGTH') return t.nameRequired;
  if (code === 'NAME_CONTROL') return t.nameControl;
  return t.operation;
}

function safePhoto(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : '';
  } catch { return ''; }
}

export async function initAccountPage(options = {}) {
  const win = options.window || globalThis.window;
  const doc = options.document || win?.document;
  const root = options.root || doc?.getElementById('accountPanel');
  if (!root) return null;
  if (root.dataset.accountInitialized) return null;
  root.dataset.accountInitialized = 'true';
  const loadAuth = options.loadAuth || (() => import(AUTH_MODULE));
  const loadUpdater = options.loadUpdater || (() => import(AUTH_SDK));
  const usernameStore = options.usernameStore || linktreeStore;
  const language = () => win.TaithaiPreferences?.get?.().language === 'th' || (!win.TaithaiPreferences && doc.documentElement.lang === 'th') ? 'th' : 'en';
  let authModule;
  let user = null;
  let googleEnabled = false;
  let callbackShown = false;
  let checked = false;
  let failed = false;
  let busy = '';
  let draft = '';
  let dirty = false;
  let status = null;
  let unsubscribe = () => {};
  let disposed = false;
  let request = 0;
  let loadingTimer;
  let username = {};

  const t = () => copy[language()];
  function element(tag, text, className) {
    const el = doc.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (className) el.className = className;
    return el;
  }
  function link(text, href) {
    const a = element('a', text);
    a.href = href;
    return a;
  }
  function button(id, text, action, primary = false) {
    const b = element('button', text, `button ${primary ? 'button-primary' : 'button-secondary'}`);
    b.id = id;
    b.type = 'button';
    b.disabled = Boolean(busy);
    b.addEventListener('click', action);
    return b;
  }
  function panel(title, text) {
    const section = element('section', undefined, 'panel');
    if (title) section.append(element('h2', title));
    if (text) section.append(element('p', text, 'muted'));
    return section;
  }
  function showStatus() {
    const target = doc.getElementById('accountStatus');
    if (!target) return;
    target.textContent = status?.error ? authErrorMessage(status.error, language(), win.navigator?.onLine !== false) : (status?.key ? t()[status.key] : '');
    target.className = status?.error ? 'notice notice-error' : 'notice';
    target.hidden = !target.textContent;
  }
  function setStatus(key, error = null) {
    status = error ? { error } : { key };
    showStatus();
  }
  function date(value) {
    if (!value || !Number.isFinite(new Date(value).getTime())) return t().missing;
    return new Intl.DateTimeFormat(language() === 'th' ? 'th-TH' : 'en-GB', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Bangkok' }).format(new Date(value));
  }
  function usernameDirty() {
    return Boolean(username.profile && linktreeStore.normalizeUsername(username.draft) !== (username.profile.accountHandle || username.profile.username));
  }
  function renderUsername() {
    const section = doc.getElementById('accountUsername');
    if (!section || !user) return;
    const text = t();
    const heading = element('h2', text.username);
    heading.id = 'accountUsernameHeading';
    section.replaceChildren(heading);
    const manage = link(text.manageLinktree, '/linktree/');
    manage.className = 'button button-secondary';
    section.setAttribute('aria-busy', String(Boolean(username.pending)));
    if (!user.emailVerified) {
      section.append(element('p', text.usernameVerify, 'muted'), manage);
      return;
    }
    if (!username.profile) {
      const message = element('p', username.notice ? text[username.notice] : text.usernameLoading, 'muted');
      message.setAttribute('role', 'status');
      section.append(message);
      if (username.notice) section.append(button('accountUsernameRetry', text.retry, loadUsername));
      section.append(manage);
      return;
    }
    const form = element('form');
    form.id = 'accountUsernameForm';
    form.noValidate = true;
    const field = element('div', undefined, 'field');
    const label = element('label', text.username, 'field-label');
    label.htmlFor = 'accountUsernameInput';
    const input = element('input');
    input.id = label.htmlFor;
    input.name = 'username';
    input.type = 'text';
    input.dir = 'ltr';
    input.autocomplete = 'username';
    input.autocapitalize = 'none';
    input.spellcheck = false;
    input.required = true;
    input.maxLength = 30;
    input.value = username.draft;
    input.disabled = Boolean(busy || username.pending);
    input.setAttribute('aria-describedby', 'accountUsernameHint accountUsernameNotice');
    if (username.invalid) input.setAttribute('aria-invalid', 'true');
    const hint = element('p', text.usernameHint, 'field-hint');
    hint.id = 'accountUsernameHint';
    const notice = element('p', text[username.notice] || '', username.error ? 'notice notice-error' : 'notice');
    notice.id = 'accountUsernameNotice';
    notice.setAttribute('role', 'status');
    notice.hidden = !username.notice;
    input.addEventListener('input', () => {
      username.draft = input.value;
      username.notice = '';
      username.error = false;
      username.invalid = false;
      notice.hidden = true;
      input.removeAttribute('aria-invalid');
    });
    field.append(label, input, hint, notice);
    const submit = element('button', username.pending === 'save' ? text.saving : text.usernameSave, 'button button-primary');
    submit.id = 'accountSaveUsername';
    submit.type = 'submit';
    submit.disabled = input.disabled;
    form.append(field, submit);
    form.addEventListener('submit', saveUsername);
    const path = '/linktree/' + username.profile.username;
    const address = username.profile.published ? link('taith.app' + path, 'https://taith.app' + path) : element('span', 'taith.app' + path);
    address.id = 'accountLinktreeUrl';
    address.dir = 'ltr';
    address.style.overflowWrap = 'anywhere';
    const addressLine = element('p');
    addressLine.append(element('strong', text.usernameUrl), doc.createTextNode(' · '), address);
    section.append(form, addressLine, element('p', text.usernameUrlNote, 'field-hint'), manage);
  }
  async function loadUsername() {
    const state = username;
    const targetUser = user;
    if (!targetUser?.emailVerified || state.pending) return;
    state.pending = 'load';
    state.notice = '';
    renderUsername();
    let timer;
    try {
      const deadline = new Promise((_, reject) => {
        timer = win.setTimeout(() => reject(Error('USERNAME_UNAVAILABLE')), 12000);
      });
      const profile = await Promise.race([usernameStore.ensureAccountUsername(targetUser), deadline]);
      if (!linktreeStore.isValidUsername(profile?.username)) throw Error('INVALID_USERNAME');
      state.profile = profile;
      state.draft = profile.accountHandle || profile.username;
    } catch {
      state.notice = 'usernameUnavailable';
    } finally {
      win.clearTimeout(timer);
      state.pending = '';
      if (!disposed && username === state) renderUsername();
    }
  }
  async function saveUsername(event) {
    event.preventDefault();
    const state = username;
    const targetUser = user;
    if (!targetUser?.emailVerified || busy || state.pending || !state.profile) return;
    const nextName = linktreeStore.normalizeUsername(state.draft);
    function renderResult(notice, { error = false, invalid = false } = {}) {
      if (disposed || username !== state) return;
      Object.assign(state, { notice, error, invalid });
      renderUsername();
      if (invalid) doc.getElementById('accountUsernameInput')?.focus();
    }
    if (!linktreeStore.isValidUsername(nextName)) {
      renderResult('usernameHint', { error: true, invalid: true });
      return;
    }
    if (nextName === (state.profile.accountHandle || state.profile.username)) {
      state.draft = nextName;
      renderResult('usernameSame');
      return;
    }
    state.pending = 'save';
    renderResult('');
    try {
      const profile = await usernameStore.renameAccountUsername(targetUser, nextName);
      if (!linktreeStore.isValidUsername(profile?.username)) throw Error('INVALID_RESPONSE');
      state.profile = profile;
      state.draft = profile.accountHandle || profile.username;
      state.pending = '';
      renderResult('usernameSaved');
    } catch (error) {
      state.pending = '';
      if (error?.code === 'USERNAME_TAKEN') renderResult('usernameTaken', { error: true, invalid: true });
      else if (error?.code === 'INVALID_USERNAME') renderResult('usernameHint', { error: true, invalid: true });
      else renderResult('usernameSaveFailed', { error: true });
    }
  }
  function render() {
    if (disposed) return;
    const text = t();
    root.replaceChildren();
    root.setAttribute('aria-busy', String(!checked && !failed || Boolean(busy)));
    if (!checked) {
      const loading = panel('', failed ? text.loadFailed : text.loading);
      loading.setAttribute('role', 'status');
      if (failed) loading.append(button('accountRetry', text.retry, start));
      loading.append(link(text.manageLinktree, '/linktree/'));
      root.append(loading);
      return;
    }
    const statusBox = element('p');
    statusBox.id = 'accountStatus';
    statusBox.setAttribute('role', 'status');
    statusBox.setAttribute('aria-live', 'polite');
    statusBox.setAttribute('aria-atomic', 'true');
    root.append(statusBox);
    if (!user) {
      const signedOut = panel(text.signedOutTitle, text.signedOutText);
      const actions = element('div', undefined, 'button-row');
      actions.append(button('accountSignIn', busy === 'signIn' ? text.signingIn : text.signIn, () => signIn('code'), true),
        button('accountSignUp', text.signUp, () => signIn('signup')));
      actions.append(button('accountPasswordSignIn', language() === 'th' ? 'ใช้รหัสผ่าน' : 'Use a password', () => signIn('password')));
      const google = button(googleEnabled ? 'accountGoogle' : 'accountGoogleUnavailable',
        googleEnabled ? text.google : language() === 'th' ? 'Google · ยังไม่พร้อมใช้งาน' : 'Google · temporarily unavailable', () => signIn('google'));
      google.disabled = !googleEnabled || Boolean(busy);
      actions.append(google); signedOut.append(actions);
      const settings = element('p');
      settings.append(link(text.manageLinktree, '/linktree/'), doc.createTextNode(' · '), link(text.settings, '/settings/'));
      signedOut.append(settings);
      root.append(signedOut);
    } else {
      const profile = panel(text.profile);
      const photo = safePhoto(user.photoURL);
      if (photo) {
        const image = element('img');
        image.src = photo;
        image.alt = '';
        image.width = 56;
        image.height = 56;
        image.style.borderRadius = '50%';
        image.referrerPolicy = 'no-referrer';
        image.addEventListener('error', () => image.remove(), { once: true });
        profile.append(image);
      }
      const form = element('form');
      form.id = 'accountProfileForm';
      form.noValidate = true;
      const field = element('div', undefined, 'field');
      const label = element('label', text.displayName, 'field-label');
      label.htmlFor = 'accountDisplayName';
      const input = element('input');
      input.id = 'accountDisplayName';
      input.name = 'displayName';
      input.type = 'text';
      input.autocomplete = 'nickname';
      input.required = true;
      input.maxLength = 160; // Unicode validation counts code points, including surrogate pairs.
      input.value = draft;
      input.disabled = Boolean(busy);
      input.setAttribute('aria-describedby', 'accountNameHint accountUnsaved');
      const hint = element('p', text.nameHint, 'field-hint');
      hint.id = 'accountNameHint';
      const unsaved = element('p', text.unsaved, 'field-hint');
      unsaved.id = 'accountUnsaved';
      unsaved.hidden = !dirty;
      input.addEventListener('input', () => {
        draft = input.value;
        dirty = draft.trim() !== (user?.displayName || '');
        unsaved.hidden = !dirty;
        input.removeAttribute('aria-invalid');
      });
      field.append(label, input, hint, unsaved);
      const submit = element('button', busy === 'save' ? text.saving : text.save, 'button button-primary');
      submit.id = 'accountSaveProfile';
      submit.type = 'submit';
      submit.disabled = Boolean(busy);
      form.append(field, submit);
      form.addEventListener('submit', saveProfile);
      profile.append(form);
      root.append(profile);

      const usernamePanel = panel();
      usernamePanel.id = 'accountUsername';
      usernamePanel.setAttribute('aria-labelledby', 'accountUsernameHeading');
      root.append(usernamePanel);
      renderUsername();

      const publicProfile=panel(text.publicProfile,text.publicProfileNote);
      publicProfile.id='accountPublicProfile';
      const socialLinks=element('div',undefined,'button-row');
      const ownProfile=link(text.openProfile,'/profile/');ownProfile.className='button button-primary';
      socialLinks.append(ownProfile,link(text.community,'/community/'),link(text.messages,'/messages/'));
      publicProfile.append(socialLinks);root.append(publicProfile);

      const details = panel(text.details);
      const list = element('dl', undefined, 'account-grid');
      const providers = [...new Set((user.providerData || []).map(item => item.providerId === 'email' ? text.email : item.providerId === 'google.com' ? text.google : text.other))].join(', ') || text.missing;
      for (const [labelText, value] of [[text.email, user.email || text.missing], [text.provider, providers], [text.verified, user.emailVerified ? text.verifiedYes : text.verifiedNo], [text.created, date(user.metadata?.creationTime)], [text.lastSignIn, date(user.metadata?.lastSignInTime)]]) {
        const row = element('div');
        row.append(element('dt', labelText), element('dd', value));
        list.append(row);
      }
      details.append(list, element('p', text.emailNote, 'field-hint'));
      if (user.pendingEmail) details.append(element('p', text.pendingEmail + ' · ' + user.pendingEmail, 'notice'));
      const credentials = element('div', undefined, 'button-row');
      credentials.append(button('accountChangeEmail', text.changeEmail, () => credentialsDialog('email')),
        button('accountChangePassword', text.changePassword, () => credentialsDialog('password')));
      details.append(credentials);
      if (user.providerData?.some(item => item.providerId === 'google.com')) details.append(link(text.googleAccount, 'https://myaccount.google.com/'));
      root.append(details);
      const session = panel(text.session, text.sessionNote);
      session.append(button('accountDevices', language()==='th' ? 'ดูอุปกรณ์ที่เข้าสู่ระบบ' : 'Signed-in devices', async () => {
        const target=user;
        try {
          const module=await import('./account-devices.js');
          if(target===user)module.openDevices(doc.getElementById('accountDevices'),target);
        } catch { setStatus(null, Error('SESSION_UNAVAILABLE')); }
      }));
      session.append(button('accountSignOut', busy === 'signOut' ? text.signingOut : text.signOut, signOut));
      root.append(session);
    }
    const dataPanel = panel(text.appData, text.appDataNote);
    const links = element('nav');
    links.setAttribute('aria-label', text.appData);
    links.style.display = 'flex';
    links.style.flexWrap = 'wrap';
    links.style.gap = '16px';
    links.append(link(text.movies, '/Movie-Memory/account/'), link(text.privacy, '/privacy/'), link(text.support, '/support/'));
    dataPanel.append(links);
    root.append(dataPanel);
    showStatus();
  }
  async function credentialsDialog(mode) {
    const owner = user;
    if (!owner || busy) return;
    busy = mode; status = null; render();
    try {
      const changed = await authModule.openCredentialSettings(owner,mode);
      if (changed && user?.uid === owner.uid && mode === 'password') setStatus('passwordSaved');
    } catch (error) { setStatus(null,error); }
    finally { busy = ''; render(); }
  }
  function refreshPendingEmail() {
    if (user?.pendingEmail) void authModule?.refreshAccount?.(user).catch(() => {});
  }
  async function signIn(mode) {
    if (busy || !authModule) return;
    busy = 'signIn'; status = null; render();
    try {
      if (mode === 'google') await authModule.googleLogin();
      else {
        const result = await authModule.loginWithGoogle(mode);
        if (result) acceptUser(result);
      }
    } catch (error) { setStatus(null, error); }
    finally { busy = ''; render(); }
  }
  async function signOut() {
    if (busy || !authModule) return;
    if ((dirty || usernameDirty()) && typeof win.confirm === 'function' && !win.confirm(t().discardSignOut)) return;
    busy = 'signOut'; status = null; render();
    try {
      await authModule.logout();
      acceptUser(null);
      setStatus('signedOut');
    } catch (error) { setStatus(null, error); }
    finally { busy = ''; render(); }
  }
  async function saveProfile(event) {
    event.preventDefault();
    if (busy) return;
    if (!user) { setStatus('notSignedIn'); return; }
    const targetUser = user;
    let name;
    try { name = normalizeDisplayName(draft); }
    catch (error) {
      setStatus(null, error);
      const input = doc.getElementById('accountDisplayName');
      input?.setAttribute('aria-invalid', 'true');
      input?.focus();
      return;
    }
    if (name === (user.displayName || '')) { setStatus('unchanged'); return; }
    busy = 'save'; status = null; render();
    try {
      const sdk = await loadUpdater();
      if (user?.uid !== targetUser.uid) { setStatus('sessionChanged'); return; }
      await sdk.updateProfile(targetUser, { displayName: name });
      if (user?.uid !== targetUser.uid) { setStatus('sessionChanged'); return; }
      draft = name; dirty = false;
      setStatus('saved');
      win.dispatchEvent(new win.CustomEvent('taithai:account-updated', { detail: { displayName: name } }));
    } catch (error) { setStatus(null, error); }
    finally { busy = ''; render(); }
  }
  function acceptUser(nextUser) {
    if (disposed) return;
    win.clearTimeout(loadingTimer);
    checked = true; failed = false;
    const sameUser = user && nextUser && user.uid === nextUser.uid;
    const changedUsernameSession = !sameUser || user.emailVerified !== nextUser.emailVerified;
    user = nextUser;
    if (!sameUser || !dirty) { draft = user?.displayName || ''; dirty = false; }
    if (!sameUser) status = null;
    if (!callbackShown && authModule?.callbackNotice) { status = { key: authModule.callbackNotice }; callbackShown = true; }
    if (changedUsernameSession) username = {};
    render();
    if (changedUsernameSession && user?.emailVerified) void loadUsername();
    if (!sameUser && user?.pendingEmail) refreshPendingEmail();
  }
  async function start() {
    const currentRequest = ++request;
    unsubscribe(); unsubscribe = () => {};
    win.clearTimeout(loadingTimer);
    checked = false; failed = false; render();
    loadingTimer = win.setTimeout(() => { if (currentRequest === request && !checked && !disposed) { failed = true; render(); } }, 12000);
    try {
      const module = await loadAuth();
      if (currentRequest !== request || disposed) return;
      authModule = module;
      if (module.googleAvailable) void module.googleAvailable().then(enabled => {
        if (!disposed && currentRequest === request && enabled !== googleEnabled) { googleEnabled = enabled; render(); }
      }).catch(() => {});
      unsubscribe = module.subscribeAuth(next => { if (currentRequest === request) acceptUser(next); });
    } catch {
      if (currentRequest === request && !disposed) { win.clearTimeout(loadingTimer); failed = true; render(); }
    }
  }
  let lastLanguage = language();
  const languageChanged = () => {
    const nextLanguage = language();
    if (lastLanguage !== nextLanguage) { lastLanguage = nextLanguage; render(); }
  };
  const beforeUnload = event => {
    if (!dirty && !usernameDirty()) return;
    event.preventDefault();
    event.returnValue = '';
  };
  win.addEventListener('focus',refreshPendingEmail);
  win.addEventListener('beforeunload', beforeUnload);
  win.addEventListener('taithai:preferences', languageChanged);
  await start();
  return {
    render,
    destroy() {
      disposed = true; request++;
      unsubscribe(); win.clearTimeout(loadingTimer);
      win.removeEventListener('taithai:preferences', languageChanged);
      win.removeEventListener('focus',refreshPendingEmail);
      win.removeEventListener('beforeunload', beforeUnload);
      delete root.dataset.accountInitialized;
    },
  };
}

if (typeof window !== 'undefined' && window.document?.getElementById('accountPanel')) {
  void initAccountPage();
}
