import test from 'node:test';
import assert from 'node:assert/strict';
import { initAccountPage, normalizeDisplayName, authErrorMessage } from '../assets/site-account.js';

class Element {
  constructor(tag, document) { this.tagName = tag; this.document = document; this.children = []; this.dataset = {}; this.attributes = {}; this.listeners = {}; this.style = {}; this.hidden = false; this.disabled = false; this.textContent = ''; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = [...nodes]; }
  setAttribute(k, v) { this.attributes[k] = v; }
  removeAttribute(k) { delete this.attributes[k]; }
  addEventListener(name, callback) { (this.listeners[name] ||= []).push(callback); }
  async fire(name, event = {}) { await Promise.all((this.listeners[name] || []).map(callback => callback({ preventDefault() {}, ...event }))); }
  focus() { this.document.activeElement = this; }
  remove() { this.removed = true; }
}
function createDOM(language = 'en') {
  let currentLanguage = language;
  const document = { documentElement: { lang: language }, activeElement: null };
  const root = new Element('section', document); root.id = 'accountPanel';
  document.createElement = tag => new Element(tag, document);
  document.createTextNode = text => Object.assign(new Element('#text', document), { textContent: text });
  document.getElementById = id => {
    function find(element) { if (element.id === id) return element; for (const child of element.children) { const result = find(child); if (result) return result; } return null; }
    return find(root);
  };
  const events = new EventTarget();
  const window = {
    document, navigator: { onLine: true }, setTimeout, clearTimeout, CustomEvent,
    addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events),
    TaithaiPreferences: { get: () => ({ language: currentLanguage }) },
  };
  return { root, document, window, language(value) { currentLanguage = value; window.dispatchEvent(new CustomEvent('taithai:preferences')); } };
}
const person = () => ({ uid: 'u1', displayName: 'Taithai', email: 'test@example.com', emailVerified: true, providerData: [{ providerId: 'google.com' }], metadata: { creationTime: '2026-01-01T12:00:00Z', lastSignInTime: '2026-11-21T05:00:00Z' } });
const tick = () => new Promise(resolve => setImmediate(resolve));
async function setup(user = null, options = {}) {
  const dom = createDOM(); let callback;
  const auth = {
    subscribeAuth(fn) { callback = fn; fn(user); return () => {}; },
    async loginWithGoogle() { user ||= person(); callback(user); return user; },
    async logout() { user = null; callback(null); },
  };
  const usernameStore = {
    ensureAccountUsername: async () => ({ username: 'taithai', published: false }),
    renameAccountUsername: async (_, username) => ({ username, published: false }),
  };
  const controller = await initAccountPage({ ...dom, loadAuth: async () => auth, loadUpdater: async () => ({ updateProfile: async (target, changes) => Object.assign(target, changes) }), usernameStore, ...options });
  return { ...dom, auth, controller, notify: value => { user = value; callback(value); } };
}

test('display names are trimmed, Unicode-safe, bounded, and reject controls', () => {
  assert.equal(normalizeDisplayName('  ไทย  '), 'ไทย');
  assert.equal(normalizeDisplayName('😀'.repeat(80)), '😀'.repeat(80));
  assert.throws(() => normalizeDisplayName('😀'.repeat(81)), /NAME_LENGTH/);
  assert.throws(() => normalizeDisplayName('  '), /NAME_LENGTH/);
  assert.throws(() => normalizeDisplayName('line\nbreak'), /NAME_CONTROL/);
});

test('specific auth errors are readable and never expose raw backend messages', () => {
  assert.match(authErrorMessage({ code: 'auth/popup-blocked' }), /pop-ups/);
  assert.match(authErrorMessage({ code: 'auth/popup-closed-by-user' }), /cancelled/);
  assert.match(authErrorMessage({ code: 'auth/network-request-failed' }, 'en', false), /offline/);
  assert.doesNotMatch(authErrorMessage({ message: 'secret backend detail' }), /secret/);
  assert.match(authErrorMessage({ code: 'auth/popup-blocked' }, 'th'), /ป๊อปอัป/);
});

test('signed-out users can sign in and sign out with the existing auth interface', async () => {
  const app = await setup();
  assert.ok(app.document.getElementById('accountSignIn'));
  assert.equal(app.document.getElementById('accountProfileForm'), null);
  await app.document.getElementById('accountSignIn').fire('click');
  assert.ok(app.document.getElementById('accountProfileForm'));
  assert.equal(app.document.getElementById('accountDisplayName').value, 'Taithai');
  await app.document.getElementById('accountSignOut').fire('click');
  assert.ok(app.document.getElementById('accountSignIn'));
  assert.equal(app.document.getElementById('accountProfileForm'), null);
  assert.match(app.document.getElementById('accountStatus').textContent, /signed out/);
  app.controller.destroy();
});

test('public profile setup is a separate signed-in choice and never publishes the sign-in email',async()=>{
  const app=await setup(person());const panel=app.document.getElementById('accountPublicProfile');
  assert.ok(panel);const links=panel.children.flatMap(child=>child.children || []).filter(child=>child.tagName==='a');
  assert.deepEqual(links.map(link=>link.href),['/profile/','/community/','/messages/']);
  assert.match(panel.children[1].textContent,/sign-in email is not shown/);
  assert.ok(!JSON.stringify(panel.children.map(child=>child.textContent)).includes('test@example.com'));
  await app.notify(null);assert.equal(app.document.getElementById('accountPublicProfile'),null);app.controller.destroy();
});

test('invalid names stay in the form, surface errors, focus the field, and do not save', async () => {
  let writes = 0;
  const app = await setup(person(), { loadUpdater: async () => ({ updateProfile: async () => writes++ }) });
  const input = app.document.getElementById('accountDisplayName');
  input.value = ''; await input.fire('input');
  await app.document.getElementById('accountProfileForm').fire('submit');
  assert.equal(writes, 0);
  assert.equal(input.attributes['aria-invalid'], 'true');
  assert.equal(app.document.activeElement, input);
  assert.match(app.document.getElementById('accountStatus').textContent, /1–80/);
  app.controller.destroy();
});

test('a valid name is persisted with updateProfile; unsafe-looking names render only as text', async () => {
  const user = person(); const calls = [];
  const app = await setup(user, { loadUpdater: async () => ({ updateProfile: async (target, data) => { calls.push(data); Object.assign(target, data); } }) });
  const input = app.document.getElementById('accountDisplayName');
  input.value = '  <img src=x onerror=alert(1)>  '; await input.fire('input');
  await app.document.getElementById('accountProfileForm').fire('submit');
  assert.deepEqual(calls, [{ displayName: '<img src=x onerror=alert(1)>' }]);
  assert.equal(user.displayName, '<img src=x onerror=alert(1)>');
  assert.equal(app.document.getElementById('accountDisplayName').value, user.displayName);
  assert.equal(app.document.getElementById('accountUnsaved').hidden, true);
  assert.match(app.document.getElementById('accountStatus').textContent, /saved/);
  app.controller.destroy();
});

test('switching language preserves an unsaved profile draft', async () => {
  const app = await setup(person());
  const input = app.document.getElementById('accountDisplayName');
  input.value = 'ชื่อใหม่'; await input.fire('input');
  app.language('th');
  assert.equal(app.document.getElementById('accountDisplayName').value, 'ชื่อใหม่');
  assert.equal(app.document.getElementById('accountUnsaved').hidden, false);
  assert.equal(app.document.getElementById('accountSaveProfile').textContent, 'บันทึกชื่อ');
  app.controller.destroy();
});

test('account changed while a profile operation loads cannot save into another account', async () => {
  let release; let writes = 0;
  const app = await setup(person(), { loadUpdater: () => new Promise(resolve => { release = () => resolve({ updateProfile: async () => writes++ }); }) });
  const input = app.document.getElementById('accountDisplayName');
  input.value = 'New name'; await input.fire('input');
  const operation = app.document.getElementById('accountProfileForm').fire('submit');
  app.notify({ ...person(), uid: 'other' });
  release(); await operation;
  assert.equal(writes, 0);
  assert.match(app.document.getElementById('accountStatus').textContent, /account changed/);
  app.controller.destroy();
});

test('blocked SDK loading renders a retry action rather than a dead account page', async () => {
  const app = await setup(null, { loadAuth: async () => { throw new Error('blocked'); } });
  assert.ok(app.document.getElementById('accountRetry'));
  assert.ok(app.root.children[0].children.some(child => child.href === '/linktree/'));
  assert.equal(app.root.attributes['aria-busy'], 'false');
  app.controller.destroy();
});

test('an unavailable username leaves account details and Linktree accessible, then retries the original profile', async () => {
  const dom = createDOM();
  const timers = new Set();
  dom.window.setTimeout = callback => { timers.add(callback); return callback; };
  dom.window.clearTimeout = timer => timers.delete(timer);
  let finishFirst;
  let attempts = 0;
  const app = await setup(person(), { ...dom, usernameStore: {
    ensureAccountUsername: () => ++attempts === 1
      ? new Promise(resolve => { finishFirst = resolve; })
      : Promise.resolve({ username: 'original-profile', published: true }),
  } });
  for (const callback of [...timers]) callback();
  await tick();
  assert.equal(dom.document.getElementById('accountDisplayName').value, 'Taithai');
  assert.ok(dom.document.getElementById('accountUsername').children.some(child => child.href === '/linktree/'));
  await dom.document.getElementById('accountUsernameRetry').fire('click');
  finishFirst({ username: 'late-response', published: false });
  await tick();
  assert.equal(dom.document.getElementById('accountLinktreeUrl').href, 'https://taith.app/linktree/original-profile');
  app.controller.destroy();
});

test('account username loads on Google sign-in and renaming updates the published Linktree address', async () => {
  const loads = [], renames = [];
  const app = await setup(null, { usernameStore: {
    ensureAccountUsername: async user => { loads.push(user.uid); return { username: 'taithai-7', published: true }; },
    renameAccountUsername: async (user, username) => { renames.push([user.uid, username]); return { username, published: true }; },
  } });
  assert.deepEqual(loads, []);
  await app.document.getElementById('accountSignIn').fire('click');
  assert.deepEqual(loads, ['u1']);
  assert.equal(app.document.getElementById('accountUsernameInput').value, 'taithai-7');
  assert.equal(app.document.getElementById('accountLinktreeUrl').href, 'https://taith.app/linktree/taithai-7');
  const input = app.document.getElementById('accountUsernameInput');
  input.value = '  New_Name '; await input.fire('input');
  app.language('th');
  assert.equal(app.document.getElementById('accountUsernameInput').value, '  New_Name ');
  await app.document.getElementById('accountUsernameForm').fire('submit');
  assert.deepEqual(renames, [['u1', 'new_name']]);
  assert.equal(app.document.getElementById('accountLinktreeUrl').href, 'https://taith.app/linktree/new_name');
  assert.equal(app.document.getElementById('accountDisplayName').value, 'Taithai');
  assert.equal(app.document.getElementById('accountUsernameNotice').textContent, 'บันทึกชื่อผู้ใช้แล้ว');
  app.controller.destroy();
});

test('a shared account ID preserves the existing published address when saved unchanged', async () => {
  const renames = [];
  const app = await setup(person(), { usernameStore: {
    ensureAccountUsername: async () => ({ accountHandle: 'artist', username: 't.artist', published: true }),
    renameAccountUsername: async (_, name) => { renames.push(name); },
  } });
  await tick();
  assert.equal(app.document.getElementById('accountUsernameInput').value, 'artist');
  await app.document.getElementById('accountUsernameForm').fire('submit');
  assert.deepEqual(renames, []);
  assert.equal(app.document.getElementById('accountLinktreeUrl').href, 'https://taith.app/linktree/t.artist');
  app.controller.destroy();
});

test('unavailable usernames can retry and invalid or taken drafts remain editable without changing the profile', async () => {
  let attempts = 0, writes = 0;
  const app = await setup(person(), { usernameStore: {
    ensureAccountUsername: async () => {
      if (++attempts === 1) throw Error('KEY_INTERNAL');
      return { username: 'taithai', published: false };
    },
    renameAccountUsername: async () => { writes++; throw Object.assign(Error('KEY_INTERNAL'), { code: 'USERNAME_TAKEN' }); },
  } });
  await tick();
  assert.ok(app.document.getElementById('accountSignOut'));
  await app.document.getElementById('accountUsernameRetry').fire('click');
  assert.equal(app.document.getElementById('accountLinktreeUrl').href, undefined);
  let input = app.document.getElementById('accountUsernameInput');
  input.value = 'ชื่อไทย'; await input.fire('input');
  await app.document.getElementById('accountUsernameForm').fire('submit');
  assert.equal(writes, 0);
  input = app.document.getElementById('accountUsernameInput');
  assert.equal(input.attributes['aria-invalid'], 'true');
  assert.equal(app.document.activeElement, input);
  input.value = 'occupied'; await input.fire('input');
  await app.document.getElementById('accountUsernameForm').fire('submit');
  assert.equal(writes, 1);
  assert.equal(app.document.getElementById('accountUsernameInput').value, 'occupied');
  assert.match(app.document.getElementById('accountUsernameNotice').textContent, /taken/);
  assert.equal(app.document.getElementById('accountLinktreeUrl').textContent, 'taith.app/linktree/taithai');
  app.controller.destroy();
});

test('username loads and saves from old account sessions cannot replace the active account', async () => {
  let finishLoad, finishSave;
  const oldUser = person();
  const nextUser = { ...person(), uid: 'u2' };
  const app = await setup(oldUser, { usernameStore: {
    ensureAccountUsername: user => user.uid === 'u1'
      ? new Promise(resolve => { finishLoad = resolve; })
      : Promise.resolve({ username: 'second', published: true }),
    renameAccountUsername: () => new Promise(resolve => { finishSave = resolve; }),
  } });
  app.notify(nextUser);
  finishLoad({ username: 'old-first', published: true });
  await tick();
  assert.equal(app.document.getElementById('accountUsernameInput').value, 'second');
  const input = app.document.getElementById('accountUsernameInput');
  input.value = 'new-second'; await input.fire('input');
  const save = app.document.getElementById('accountUsernameForm').fire('submit');
  app.notify(oldUser);
  finishLoad({ username: 'first', published: true });
  finishSave({ username: 'new-second', published: true }); await save;
  assert.equal(app.document.getElementById('accountLinktreeUrl').href, 'https://taith.app/linktree/first');
  assert.equal(app.document.getElementById('accountUsernameNotice').hidden, true);
  app.controller.destroy();
});

test('manual signup opens on the shared account, and private settings target the signed-in owner', async () => {
  let current = null;
  let notify;
  const calls = [];
  const module = {
    subscribeAuth(fn) { notify = fn; fn(current); return () => {}; },
    async loginWithGoogle(mode) { calls.push(mode); return null; },
    async openCredentialSettings(owner, setting) { calls.push([owner.uid, setting]); return true; }
  };
  const app = await setup(null, { loadAuth: async () => module });
  assert.equal(app.document.getElementById('accountGoogleUnavailable').disabled, true);
  assert.equal(app.document.getElementById('accountChangePassword'), null);
  await app.document.getElementById('accountSignUp').fire('click');
  current = person(); notify(current);
  await app.document.getElementById('accountChangeEmail').fire('click');
  await app.document.getElementById('accountChangePassword').fire('click');
  assert.deepEqual(calls, ['signup', [current.uid,'email'], [current.uid,'password']]);
  assert.match(app.document.getElementById('accountStatus').textContent, /password is ready/);
  app.controller.destroy();
});
