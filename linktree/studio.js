import {
  PROFILE_LIMITS, ensureAccountUsername, isInitialAccountProfile, normalizeLinkUrl, normalizeProfile, saveProfile,
} from './store.js';
import { THEMES, addIcon, element, enableGlassLighting, renderProfile } from './view.js';

const get = id => document.getElementById(id);
const form = get('profile-form');
const fields = {
  username: get('username'), displayName: get('display-name'), bio: get('bio'), accent: get('accent'),
  textTone: get('text-tone'), buttonStyle: get('button-style'), alignment: get('alignment'),
  glass: get('glass'), overlay: get('overlay'),
};
const fieldsWrapper = get('editor-fields');
const tabs = [...form.querySelectorAll('[role="tab"]')];
const themeGrid = get('theme-grid');
const linkFields = get('link-fields');
const preview = get('profile-preview');
const sessionAction = get('session-action');
const publishButton = get('publish');
const draftButton = get('save-draft');
const addLinkButton = get('add-link');
const copyButton = get('copy-url');
const openProfile = get('open-profile');
const unpublishButton = get('unpublish');

const defaultTheme = 'monogram';
const defaults = () => ({
  username: '', displayName: '', bio: '', avatar: '', background: '',
  theme: defaultTheme, accent: THEMES[defaultTheme].accent, textTone: 'dark', buttonStyle: 'glass',
  glass: 55, overlay: 4, alignment: 'center', published: false, revision: 0, links: [],
});
const example = {
  displayName: 'Mira Studio', username: 'mira-studio', bio: 'งานออกแบบ และเรื่องเล็ก ๆ ที่ชอบ',
  links: [
    { label: 'รวมผลงาน', url: 'https://example.com' },
    { label: 'Instagram', url: 'https://instagram.com' },
    { label: 'ติดต่อฉัน', url: 'https://example.com/contact' },
  ],
};
const errors = {
  SIGN_IN_REQUIRED: 'เข้าสู่ระบบด้วย Google เพื่อบันทึกโปรไฟล์',
  EMAIL_NOT_VERIFIED: 'โปรดใช้บัญชี Google ที่ยืนยันอีเมลแล้ว',
  INVALID_USERNAME: 'ตั้งชื่อผู้ใช้ 3–30 ตัวด้วย a–z, 0–9, ขีดกลาง หรือขีดล่าง และขึ้นต้นกับลงท้ายด้วยตัวอักษรหรือตัวเลข',
  USERNAME_TAKEN: 'ชื่อผู้ใช้นี้ถูกใช้แล้ว ลองเลือกชื่ออื่น',
  INVALID_NAME: 'กรอกชื่อที่แสดง 1–80 ตัวอักษร',
  INVALID_BIO: 'ใช้ข้อความแนะนำตัวที่มีความยาวไม่เกิน 360 ตัวอักษร',
  INVALID_LINK: 'ใส่ชื่อและ URL ของทุกลิงก์ให้ครบ ใช้ URL ที่เปิดได้ด้วย HTTP หรือ HTTPS',
  INVALID_LINKS: 'เพิ่มได้สูงสุด 12 ลิงก์',
  INVALID_IMAGE: 'เปิดรูปนี้ไม่ได้ เลือกไฟล์ JPG, PNG, WebP หรือ AVIF ขนาดไม่เกิน 20 MB',
  INVALID_APPEARANCE: 'ตรวจสอบตัวเลือกดีไซน์แล้วลองอีกครั้ง',
  PROFILE_CHANGED: 'โปรไฟล์มีการแก้ไขระหว่างที่หน้านี้เปิดอยู่',
  'auth/popup-blocked': 'เปิดหน้าต่าง Google ไม่ได้ อนุญาตป๊อปอัปสำหรับเว็บไซต์นี้แล้วลองอีกครั้ง',
  'auth/popup-closed-by-user': 'ปิดหน้าต่างเข้าสู่ระบบแล้ว',
  'auth/cancelled-popup-request': 'ระบบยกเลิกหน้าต่างเข้าสู่ระบบ',
};

let profile = defaults();
let saved = null;
let user = null;
let authClient;
let sessionKnown = false;
let authLoading = false;
let accountLoading = false;
let accountFailed = false;
let authAction = false;
let saving = false;
let imageJobs = new Map();
let previewFrame = 0;
let sessionVersion = 0;
let dirty = false;

document.querySelectorAll('[data-icon]').forEach(node => addIcon(node));
enableGlassLighting(preview);

function message(text = '', kind = '') {
  const status = get('editor-status');
  status.textContent = text;
  status.dataset.kind = kind;
}
function markEdited() {
  dirty = true;
  message();
  refreshControls();
  updatePreview();
}
function refreshControls() {
  const blocked = accountLoading || saving;
  fieldsWrapper.disabled = blocked;
  addLinkButton.disabled = profile.links.length >= PROFILE_LIMITS.links;
  const canSave = sessionKnown && !blocked && !accountFailed && !authAction && imageJobs.size === 0;
  publishButton.disabled = !canSave;
  draftButton.disabled = !canSave;
  draftButton.hidden = Boolean(saved?.published);
  unpublishButton.disabled = !canSave;
  unpublishButton.hidden = !saved?.published;
  get('publish-label').textContent = saving ? 'กำลังบันทึก…' : saved?.published ? 'บันทึกการแก้ไข' : 'เผยแพร่';
  sessionAction.textContent = authLoading || authAction ? 'กำลังตรวจสอบบัญชี…'
    : !authClient ? 'ลองเชื่อมต่อบัญชี'
    : user ? 'ออกจากระบบ' : 'เข้าสู่ระบบด้วย Google';
  sessionAction.disabled = authLoading || authAction || accountLoading || saving;
  get('manage-username').hidden = !user;
  get('username-hint').textContent = user
    ? 'ชื่อผู้ใช้นี้เป็นส่วนหนึ่งของ URL โปรไฟล์'
    : 'ระบบตั้งชื่อผู้ใช้ให้เมื่อเข้าสู่ระบบด้วย Google';
  copyButton.hidden = !saved?.published;
  openProfile.hidden = !saved?.published;
  if (saved?.published) openProfile.href = shareUrl(saved.username);
  else openProfile.removeAttribute('href');
}
function selectTab(tab, moveFocus = false) {
  for (const button of tabs) {
    const active = button === tab;
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
    get(button.getAttribute('aria-controls')).hidden = !active;
  }
  if (moveFocus) tab.focus();
}
tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => selectTab(tab));
  tab.addEventListener('keydown', event => {
    const next = { ArrowRight: index + 1, ArrowLeft: index + tabs.length - 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    selectTab(tabs[next % tabs.length], true);
  });
});

function shareUrl(username) {
  return new URL('/linktree/' + username + '/', window.location.origin).href;
}

function updatePreview() {
  if (previewFrame) return;
  previewFrame = requestAnimationFrame(() => {
    previewFrame = 0;
    const username = profile.username;
    const isExample = !saved && !username && !profile.displayName && !profile.bio && !profile.avatar
      && !profile.links.some(link => link.label || link.url);
    get('address-username').textContent = username || 'username';
    get('preview-caption').textContent = isExample ? 'ข้อมูลตัวอย่าง'
      : saved?.published ? (dirty ? 'การแก้ไขยังไม่ได้บันทึก' : 'เผยแพร่แล้ว') : (saved ? 'ฉบับร่าง' : 'ยังไม่ได้เผยแพร่');
    renderProfile(preview, isExample ? { ...profile, ...example } : profile, { preview: true });
  });
}

function renderAppearanceControls() {
  get('accent-value').textContent = fields.accent.value.toUpperCase();
  get('glass-value').textContent = fields.glass.value + '%';
  get('overlay-value').textContent = fields.overlay.value + '%';
  for (const button of themeGrid.children) button.setAttribute('aria-pressed', String(button.dataset.theme === profile.theme));
}
function renderImages() {
  for (const key of ['avatar', 'background']) {
    const tile = get(key + '-tile');
    get('remove-' + key).hidden = !profile[key];
    if (profile[key]) {
      const image = element('img');
      image.alt = '';
      image.src = profile[key];
      tile.replaceChildren(image);
    } else {
      addIcon(tile);
    }
  }
}
function syncForm() {
  for (const [key, input] of Object.entries(fields)) input.value = profile[key];
  renderAppearanceControls();
  renderImages();
  renderLinkFields();
  refreshControls();
  updatePreview();
}

for (const [key, input] of Object.entries(fields)) {
  if (input.readOnly) continue;
  input.addEventListener('input', () => {
    profile[key] = input.type === 'range' ? input.valueAsNumber : input.value;
    renderAppearanceControls();
    markEdited();
  });
}
for (const [key, theme] of Object.entries(THEMES)) {
  const button = element('button', 'theme-option', theme.name);
  button.type = 'button';
  button.dataset.theme = key;
  button.addEventListener('click', () => {
    profile.theme = key;
    for (const setting of ['accent', 'textTone', 'overlay']) {
      fields[setting].value = profile[setting] = theme[setting];
    }
    renderAppearanceControls();
    markEdited();
  });
  themeGrid.append(button);
}

function tool(icon, title, action) {
  const button = element('button', 'button button-quiet icon-button');
  button.type = 'button';
  button.title = title;
  button.setAttribute('aria-label', title);
  addIcon(button, icon);
  button.addEventListener('click', action);
  return button;
}
function makeLinkField(index, link, key, caption, limit) {
  const label = element('label', 'field');
  const input = element('input');
  input.type = 'text';
  input.maxLength = limit;
  input.value = link[key];
  input.id = 'link-' + key + '-' + index;
  input.placeholder = key === 'url' ? 'https://example.com' : 'เช่น รวมผลงาน';
  if (key === 'url') {
    input.inputMode = 'url';
    input.spellcheck = false;
    input.autocapitalize = 'none';
  }
  label.htmlFor = input.id;
  label.append(element('span', '', caption), input);
  input.addEventListener('input', () => {
    link[key] = input.value;
    markEdited();
  });
  return label;
}
function moveLink(index, step) {
  const position = index + step;
  [profile.links[index], profile.links[position]] = [profile.links[position], profile.links[index]];
  renderLinkFields();
  get('link-label-' + position)?.focus();
  markEdited();
}
function renderLinkFields() {
  const rows = profile.links.map((link, index) => {
    const row = element('div', 'link-entry');
    const controls = element('div', 'link-entry-tools');
    const up = tool('up', 'เลื่อนลิงก์ขึ้น', () => moveLink(index, -1));
    const down = tool('down', 'เลื่อนลิงก์ลง', () => moveLink(index, 1));
    const remove = tool('close', 'ลบลิงก์', () => {
      profile.links.splice(index, 1);
      renderLinkFields();
      (get('link-label-' + Math.min(index, profile.links.length - 1)) || addLinkButton).focus();
      markEdited();
    });
    up.disabled = index === 0;
    down.disabled = index === profile.links.length - 1;
    controls.append(up, down, remove);
    row.append(makeLinkField(index, link, 'label', 'ชื่อลิงก์', PROFILE_LIMITS.label),
      makeLinkField(index, link, 'url', 'URL', PROFILE_LIMITS.url), controls);
    return row;
  });
  linkFields.replaceChildren(...rows);
}
addLinkButton.addEventListener('click', () => {
  if (profile.links.length >= PROFILE_LIMITS.links) return;
  profile.links.push({ label: '', url: '' });
  renderLinkFields();
  get('link-label-' + (profile.links.length - 1))?.focus();
  markEdited();
});

async function prepareImage(file, key) {
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type) || file.size > 20 * 1024 * 1024) {
    throw Error('INVALID_IMAGE');
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    const avatar = key === 'avatar';
    const cropSize = Math.min(image.naturalWidth, image.naturalHeight);
    const cropWidth = avatar ? cropSize : image.naturalWidth;
    const cropHeight = avatar ? cropSize : image.naturalHeight;
    const scaled = Math.min(1, (avatar ? 420 : 1600) / Math.max(cropWidth, cropHeight));
    for (const shrink of [1, .8, .6, .44]) {
      canvas.width = Math.max(1, Math.floor(cropWidth * scaled * shrink));
      canvas.height = Math.max(1, Math.floor(cropHeight * scaled * shrink));
      context.drawImage(image, (image.naturalWidth - cropWidth) / 2, (image.naturalHeight - cropHeight) / 2,
        cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
      for (const quality of [.86, .72, .58]) {
        let result = canvas.toDataURL('image/webp', quality);
        if (!result.startsWith('data:image/webp;')) result = canvas.toDataURL('image/jpeg', quality);
        if (result.length <= PROFILE_LIMITS[key]) return result;
      }
    }
    throw Error('INVALID_IMAGE');
  } finally {
    URL.revokeObjectURL(url);
  }
}
for (const key of ['avatar', 'background']) {
  const input = get(key + '-file');
  const picker = form.querySelector('[data-pick="' + key + '"]');
  picker.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    const job = Symbol(key);
    imageJobs.set(key, job);
    refreshControls();
    message('กำลังเตรียมภาพ…');
    try {
      const image = await prepareImage(file, key);
      if (imageJobs.get(key) !== job) return;
      profile[key] = image;
      renderImages();
      markEdited();
      message('เพิ่มรูปแล้ว', 'success');
    } catch {
      if (imageJobs.get(key) === job) message(errors.INVALID_IMAGE, 'error');
    } finally {
      if (imageJobs.get(key) === job) imageJobs.delete(key);
      refreshControls();
    }
  });
  get('remove-' + key).addEventListener('click', () => {
    imageJobs.delete(key);
    profile[key] = '';
    renderImages();
    markEdited();
    picker.focus();
  });
}

function focusInvalid(code) {
  if (['INVALID_USERNAME', 'USERNAME_TAKEN', 'INVALID_NAME', 'INVALID_BIO'].includes(code)) {
    selectTab(tabs[0]);
    const field = code === 'INVALID_NAME' ? fields.displayName : code === 'INVALID_BIO' ? fields.bio : fields.username;
    field.focus();
  } else if (code === 'INVALID_LINK') {
    selectTab(tabs[1]);
    const firstInvalid = profile.links.findIndex(link => (link.label.trim() || link.url.trim()) && (!link.label.trim() || !normalizeLinkUrl(link.url)));
    if (firstInvalid >= 0) {
      const key = profile.links[firstInvalid].label.trim() ? 'url' : 'label';
      get('link-' + key + '-' + firstInvalid)?.focus();
    }
  }
}

async function useAccount(nextUser, force = false) {
  const identityChanged = user?.uid !== nextUser?.uid;
  if (sessionKnown && !force && !identityChanged) return;
  const preserveGuest = !user && nextUser && !force;
  const retryingSetup = force && !identityChanged && !saved;
  const guestDraft = preserveGuest || retryingSetup ? profile : null;
  const version = ++sessionVersion;
  user = nextUser;
  sessionKnown = true;
  accountFailed = false;
  accountLoading = Boolean(user);
  if (identityChanged && !preserveGuest) {
    imageJobs.clear();
    profile = defaults();
    saved = null;
    dirty = false;
  }
  refreshControls();
  if (!user) {
    syncForm();
    return;
  }

  message('กำลังโหลดโปรไฟล์…');
  try {
    const own = await ensureAccountUsername(user);
    if (version !== sessionVersion) return;
    saved = own;
    const mergeGuest = guestDraft && isInitialAccountProfile(own) && (dirty || imageJobs.size > 0);
    if (mergeGuest) {
      guestDraft.username = own.username;
      guestDraft.revision = own.revision;
      guestDraft.displayName ||= own.displayName;
      profile = guestDraft;
      message('ได้ชื่อผู้ใช้แล้ว บันทึกหรือเผยแพร่หน้าโปรไฟล์ได้เลย');
    } else {
      imageJobs.clear();
      profile = structuredClone(own);
      dirty = false;
      message();
    }
  } catch (error) {
    if (version !== sessionVersion) return;
    accountFailed = true;
    message(errors[error?.code] || 'โหลดโปรไฟล์ไม่ได้ ตรวจสอบการเชื่อมต่อแล้วลองใหม่', 'error');
    if (error?.code !== 'EMAIL_NOT_VERIFIED') addReloadButton();
  } finally {
    if (version === sessionVersion) {
      accountLoading = false;
      syncForm();
    }
  }
}

function addReloadButton() {
  const button = element('button', 'button button-quiet', 'โหลดโปรไฟล์ล่าสุด');
  button.type = 'button';
  button.addEventListener('click', () => void useAccount(user, true));
  get('editor-status').append(' ', button);
}

async function connectAuth() {
  authLoading = true;
  refreshControls();
  try {
    authClient = await import('../firebase-auth.js');
    authClient.subscribeAuth(nextUser => void useAccount(nextUser));
  } catch {
    message('เชื่อมต่อระบบบัญชีไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่', 'error');
  } finally {
    authLoading = false;
    refreshControls();
  }
}
async function changeSession() {
  if (authAction || saving) return;
  if (!authClient) {
    await connectAuth();
    return;
  }
  if (user && dirty && !window.confirm('ออกจากระบบและละทิ้งการแก้ไขที่ยังไม่ได้บันทึกหรือไม่')) return;
  authAction = true;
  refreshControls();
  try {
    if (user) {
      await authClient.logout();
      message('ออกจากระบบแล้ว');
    } else {
      await authClient.loginWithGoogle();
    }
  } catch (error) {
    message(errors[error?.code] || 'ดำเนินการกับบัญชีไม่สำเร็จ กรุณาลองใหม่', 'error');
  } finally {
    authAction = false;
    refreshControls();
  }
}
sessionAction.addEventListener('click', () => void changeSession());

async function persist(published, hidePublished = false) {
  if (saving || accountLoading || imageJobs.size || accountFailed) return;
  const candidate = hidePublished ? saved : profile;
  if (!candidate) return;
  if (!user) {
    await changeSession();
    return;
  }
  const version = sessionVersion;
  try {
    const links = candidate.links.filter(link => link.label.trim() || link.url.trim());
    const normalized = normalizeProfile({ ...candidate, links, published });
    saving = true;
    refreshControls();
    message('กำลังบันทึก…');
    try {
      const next = await saveProfile(user, { ...normalized, revision: candidate.revision }, saved?.username || '');
      if (version !== sessionVersion) return;
      saved = next;
      profile = hidePublished ? { ...profile, published: false, revision: next.revision } : structuredClone(next);
      if (!hidePublished) dirty = false;
      syncForm();
      message(hidePublished ? 'ยกเลิกเผยแพร่แล้ว' : published ? 'บันทึกและเผยแพร่แล้ว' : 'บันทึกฉบับร่างแล้ว', 'success');
    } finally {
      saving = false;
      refreshControls();
    }
  } catch (error) {
    if (version !== sessionVersion) return;
    const code = error?.code;
    message(errors[code] || 'บันทึกไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง', 'error');
    focusInvalid(code);
    if (code === 'PROFILE_CHANGED') addReloadButton();
  }
}
form.addEventListener('submit', event => {
  event.preventDefault();
  void persist(true);
});
draftButton.addEventListener('click', () => void persist(false));
unpublishButton.addEventListener('click', () => void persist(false, true));
copyButton.addEventListener('click', async () => {
  if (!saved?.published) return;
  try {
    await navigator.clipboard.writeText(shareUrl(saved.username));
    const original = get('preview-caption').textContent;
    get('preview-caption').textContent = 'คัดลอกลิงก์แล้ว';
    window.setTimeout(() => {
      if (get('preview-caption').textContent === 'คัดลอกลิงก์แล้ว') get('preview-caption').textContent = original;
    }, 2500);
  } catch {
    message('คัดลอกอัตโนมัติไม่ได้ เปิดหน้าโปรไฟล์แล้วคัดลอก URL จากเบราว์เซอร์', 'error');
  }
});
for (const button of document.querySelectorAll('.device-switch button')) {
  button.addEventListener('click', () => {
    for (const option of button.parentElement.children) option.setAttribute('aria-pressed', String(option === button));
    get('preview-stage').dataset.device = button.dataset.device;
  });
}
get('preview-jump').addEventListener('click', () => {
  get('preview-title').focus({ preventScroll: true });
  get('live-preview').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
});

syncForm();
void connectAuth();
