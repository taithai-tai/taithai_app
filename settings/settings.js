// Settings belong to this page. Identity, consent, and backups use the shared Taithai modules.
const byId = id => document.getElementById(id);
const t = (th, en) => document.documentElement.lang === 'th' ? th : en;
const links = [...document.querySelectorAll('[data-section]')];
const blocks = [...document.querySelectorAll('[data-block]')];
function showSection() {
  const hash = location.hash.slice(1);
  const section = hash === 'my-data' || hash === 'consentState' ? 'privacy'
    : hash === 'backup' ? 'apps' : links.some(a => a.dataset.section === hash) ? hash : 'account';
  for (const block of blocks) block.hidden = block.dataset.block !== section;
  for (const a of links) {
    if (a.dataset.section === section) a.setAttribute('aria-current', 'location');
    else a.removeAttribute('aria-current');
  }
  byId('preferenceSaveState').hidden = section === 'privacy';
  if (hash === 'my-data') requestAnimationFrame(() => byId('my-data').scrollIntoView());
}
window.addEventListener('hashchange', showSection);
showSection();
byId('stImport').onclick = () => byId('importPreferences').click();

const dialog = byId('stDialog');
const picker = byId('stPicker');
const input = byId('stInput');
const notice = byId('stMessage');
const avatar = byId('stAvatar');
const placeholder = avatar.firstElementChild.cloneNode(true);
let account, current, target, busy = false, switching = false;
let statusText;
const sameUser = () => target && target.uid === account.auth.currentUser?.uid;
function message(th, en, error = false) {
  statusText = th ? [th, en] : null;
  notice.textContent = th ? t(th, en) : '';
  notice.hidden = !th;
  notice.classList.toggle('notice-error', error);
}
function failed() {
  message('ดำเนินการไม่สำเร็จ โปรดตรวจบัญชีและการเชื่อมต่อแล้วลองอีกครั้ง',
    'Could not complete the request. Check your account and connection, then try again.', true);
}
function paint() {
  if (current === undefined) return;
  const name = current ? current.displayName || t('บัญชีของฉัน','My account') : t('ผู้เยี่ยมชม','Guest');
  byId('stName').textContent = name;
  byId('stEmail').textContent = current?.email || '';
  byId('stEmail').hidden = !current?.email;
  if (current) {
    const text = current.displayName || current.email || name;
    const first = typeof Intl.Segmenter === 'function'
      ? new Intl.Segmenter().segment(text)[Symbol.iterator]().next().value?.segment : Array.from(text)[0];
    avatar.textContent = first?.toUpperCase() || 'T';
  } else avatar.replaceChildren(placeholder);
  for (const id of ['stSwitch', 'stSigned', 'stLogout']) byId(id).hidden = !current;
  byId('stFallback').hidden = true;
  byId('stLogin').hidden = !!current;
  if (statusText) notice.textContent = t(...statusText);
}
window.addEventListener('taithai:preferences', paint);
function changed(user) {
  if (current?.uid !== user?.uid) {
    message();
    if (dialog.open) dialog.close();
  }
  current = user;
  paint();
}
function lock(value) {
  busy = value;
  for (const id of ['stClose','stCancel','stSave','stExit','stEdit','stDevices','stSwitch','stLogout','stLogin']) byId(id).disabled = value;
  input.readOnly = value;
}
function open(kind, th, en) {
  if (!current || busy || dialog.open || account.auth.currentUser?.uid !== current.uid) return;
  message();
  target = current;
  byId('stTitle').textContent = t(th, en);
  for (const [node, tab] of [['stForm','edit'],['stSave','edit'],['stConfirm','exit'],['stExit','exit'],['stPicker','switch']]) {
    byId(node).hidden = tab !== kind;
  }
  byId('stIssue').hidden = true;
  if (kind === 'switch') {
    picker.querySelector('strong').textContent = byId('stName').textContent;
    picker.querySelector('small').textContent = current.email;
    picker.querySelector('.st-avatar').textContent = avatar.textContent;
  }
  if (kind === 'edit') input.value = current.displayName;
  dialog.showModal();
  if (kind === 'edit') { input.focus(); input.select(); }
  else byId(kind === 'exit' ? 'stCancel' : 'stOther').focus();
}
function clean() {
  input.value = '';
  picker.querySelector('strong').textContent = '';
  picker.querySelector('small').textContent = '';
  picker.querySelector('.st-avatar').textContent = '';
  target = null;
}
dialog.onclose = () => { if (!dialog.open) clean(); };
dialog.oncancel = event => { if (busy) event.preventDefault(); };
byId('stClose').onclick = byId('stCancel').onclick = () => dialog.close();
byId('stSwitch').onclick = () => open('switch','เลือกบัญชี','Choose account');
byId('stLogout').onclick = () => open('exit','ออกจากบัญชีนี้?','Sign out of this account?');
byId('stEdit').onclick = () => open('edit','แก้ไขชื่อที่แสดง','Edit display name');
byId('stDevices').onclick = async event => {
  const user = current, trigger = event.currentTarget;
  if (!user || busy) return;
  try {
    const { openDevices } = await import('/assets/account-devices.js');
    if (current?.uid === user.uid) openDevices(trigger, user);
  } catch { failed(); }
};

// Ask the provider to select an identity, keeping the old session until sign-in succeeds.
// No parallel session cache, account list or credentials in the preferences backup.
async function signIn() {
  if (busy || switching) return;
  const previous = current?.uid;
  if (previous && !sameUser()) return;
  if (dialog.open) dialog.close();
  switching = true;
  message();
  try {
    let user;
    if (!previous) user = await account.openSignIn();
    else {
      const [{ openSignInDialog }, { callBackend }] = await Promise.all([
        import('/assets/taithai-sign-in.js'), import('/assets/taithai-backend.js')
      ]);
      if (account.auth.currentUser?.uid !== previous) return;
      user = await openSignInDialog({
        ...account,
        channels: () => callBackend('taithai_auth_channels', {}),
        async googleLogin() {
          const client = await account.getBackendClient();
          const { error } = await client.auth.signInWithOAuth({
            provider: 'google', options: { redirectTo: 'https://taithai.app/account/', queryParams: { prompt: 'select_account' } }
          });
          if (error) throw error;
        }
      });
    }
    if (user && user.uid === account.auth.currentUser?.uid) {
      if (user.uid === previous) message('กำลังใช้บัญชีเดิม','Still using this account');
      else if (previous) message('สลับบัญชีแล้ว','Account switched');
      else message('เข้าสู่ระบบแล้ว','Signed in');
    }
  } catch { failed(); }
  finally {
    switching = false;
    byId(current ? 'stSwitch' : 'stLogin').focus({preventScroll:true});
  }
}
byId('stOther').onclick = byId('stLogin').onclick = signIn;
byId('stExit').onclick = async () => {
  if (busy || !sameUser()) return;
  lock(true);
  try {
    await account.logout();
    if (!account.auth.currentUser) message('ออกจากระบบแล้ว','Signed out');
  } catch { failed(); }
  finally {
    lock(false);
    if (dialog.open) dialog.close();
    byId(current ? 'stSwitch' : 'stLogin').focus({preventScroll:true});
  }
};
byId('stForm').onsubmit = async event => {
  event.preventDefault();
  if (busy || !sameUser()) return;
  const owner = target, issue = byId('stIssue');
  lock(true);
  try {
    const { normalizeDisplayName } = await import('/assets/site-account.js');
    const displayName = normalizeDisplayName(input.value);
    if (!sameUser() || !dialog.open) return;
    if (displayName !== owner.displayName) await account.updateProfile(owner, {displayName});
    if (!sameUser()) return;
    changed({...account.auth.currentUser,displayName});
    window.dispatchEvent(new CustomEvent('taithai:account-updated', {detail:{displayName}}));
    dialog.close();
    message('บันทึกชื่อแล้ว','Display name saved');
  } catch (err) {
    if (!sameUser()) return;
    issue.textContent = ['NAME_LENGTH','NAME_CONTROL'].includes(err.message)
      ? t('กรอกชื่อที่แสดง 1–80 ตัวอักษร','Enter a display name of 1–80 characters.')
      : t('บันทึกชื่อไม่สำเร็จ ลองอีกครั้ง','Could not save the name. Try again.');
    issue.hidden = false;
    input.focus();
  } finally { lock(false); }
};
let unsubscribe, generation = 0;
async function init() {
  const request = ++generation;
  try {
    account = await import('/assets/taithai-auth.js');
    await account.auth.authStateReady();
    if (request === generation) unsubscribe = account.subscribeAuth(changed);
  } catch {
    if (request !== generation) return;
    byId('stName').textContent = t('ตรวจสอบบัญชีไม่ได้','Account unavailable');
    byId('stFallback').hidden = false;
  }
}
window.addEventListener('pagehide', () => {
  generation++; unsubscribe?.();
  if (dialog.open) dialog.close();
  clean(); changed(null);
  byId('stLogin').hidden = true;
  byId('stFallback').hidden = false;
});
window.addEventListener('pageshow', event => { if (event.persisted) { showSection(); void init(); } });
void init();
