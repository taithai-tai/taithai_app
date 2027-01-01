import { clearProfileOptics } from './optical-glass.js';
import { services, serviceIcon } from './services.js';
import { t } from './preferences.js';
import {
  PROFILE_LIMITS, ensureAccountUsername, isInitialAccountProfile, normalizeLinkUrl, normalizeProfile, normalizeUsername, renameAccountUsername, saveProfile,
} from './store.js';
import { THEMES, addIcon, prependIcon, element, renderProfile } from './view.js';

const get = id => document.getElementById(id);
const form = get('profile-form');
const fields = {
  username: get('username'), displayName: get('display-name'), bio: get('bio'), accent: get('accent'),
  textTone: get('text-tone'), buttonStyle: get('button-style'), alignment: get('alignment'), linkLayout: get('link-layout'), socialLabel: get('social-label'),
  glass: get('glass'), overlay: get('overlay'),
};
const fieldsWrapper = get('editor-fields');
const tabs = [...form.querySelectorAll('[role="tab"]')];
const themeGrid = get('theme-grid');
const linkFields = get('link-fields');
const preview = get('profile-preview');
const sessionAction = get('session-action');
const publishButton = get('publish');
const addLinkButton = get('add-link');
const copyButton = get('copy-url');
const shareQrButton = get('share-qr');
const openProfile = get('open-profile');
const unpublishButton = get('unpublish');

const defaultTheme = 'monogram';
const configFields = [
  'displayName', 'bio', 'avatar', 'background', 'theme', 'accent',
  'textTone', 'buttonStyle', 'glass', 'overlay', 'alignment', 'linkLayout', 'socialLabel', 'links',
];
const defaults = () => ({
  username: '', displayName: '', bio: '', avatar: '', background: '',
  theme: defaultTheme, accent: THEMES[defaultTheme].accent, textTone: 'dark', buttonStyle: 'glass',
  glass: 55, overlay: 4, alignment: 'center', linkLayout: 'list', socialLabel: 'name', published: false, revision: 0, links: [],
});
const example = () => ({
  displayName: 'Mira Studio', username: 'mira-studio', bio: t('งานออกแบบ และเรื่องเล็ก ๆ ที่ชอบ', "Design and little things I love"),
  links: [
    { label: t('รวมผลงาน', "Portfolio"), url: 'https://example.com' },
    { label: 'Instagram', url: 'https://instagram.com' },
    { label: t('ติดต่อฉัน', "Contact me"), url: 'https://example.com/contact' },
  ],
});
const linkTypes = () => ({
  link: t('ลิงก์', "Links"),
  heading: t('หัวข้อ', "Heading"),
  text: t('ข้อความ', "Note"),
  social: t('โซเชียล', "Social"),
  youtube: 'YouTube',
  spotify: 'Spotify',
  event: t('กิจกรรม', "Event"),
  milestone: t('เหตุการณ์สำคัญ', "Milestone"),
  quote: t('คำรับรอง', "Testimonial"),
});
const optionalUrlTypes = new Set(['event', 'milestone', 'quote']);
const linkText = () => ({
  heading: { title: t('หัวข้อ', "Heading") },
  text: { title: t('ข้อความ', "Note") },
  event: { title: t('ชื่อกิจกรรม', "Event name"), subtitle: t('วัน เวลา หรือสถานที่', "Date, time, or place"), hint: t('เช่น 21 มิ.ย. เวลา 18:00 น. ที่กรุงเทพฯ', "Example: 21 June at 6 PM in Bangkok") },
  milestone: { title: t('ชื่อเหตุการณ์สำคัญ', "Milestone name"), subtitle: t('วันที่หรือรายละเอียด', "Date or details"), hint: t('เช่น พฤศจิกายน 2569', "Example: November 2026") },
  quote: { title: t('ชื่อผู้ให้คำรับรอง', "Name of reviewer"), subtitle: t('ข้อความรับรอง', "Testimonial text"), hint: t('เขียนคำรับรองสั้น ๆ', "Enter a short testimonial") },
});
const allowedImageTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
const openedLinkOptions = new WeakSet();
const errors = () => ({
  SIGN_IN_REQUIRED: t('เข้าสู่ระบบด้วยอีเมล เพื่อบันทึกโปรไฟล์', "Sign in with email to save your profile"),
  EMAIL_NOT_VERIFIED: t('โปรดใช้อีเมลที่ยืนยันอีเมลแล้ว', "Sign in with a verified email address"),
  INVALID_USERNAME: t('ใช้ a–z หรือตัวเลข 1–30 ตัว คั่นด้วยขีดกลางหรือขีดล่างได้', 'Use 1–30 letters or digits, with optional hyphens or underscores between them.'),
  USERNAME_TAKEN: t('ชื่อผู้ใช้นี้ถูกใช้แล้ว ลองเลือกชื่ออื่น', "That username is taken. Try another"),
  INVALID_NAME: t('กรอกชื่อที่แสดง 1–80 ตัวอักษร', "Enter a display name of 1–80 characters"),
  INVALID_BIO: t('ใช้ข้อความแนะนำตัวที่มีความยาวไม่เกิน 360 ตัวอักษร', "Keep your bio within 360 characters"),
  INVALID_LINK: t('กรอกหัวข้อหรือชื่อรายการ และตรวจสอบว่า URL ใช้ HTTP หรือ HTTPS', "Enter a title and use an HTTP or HTTPS URL"),
  INVALID_LINKS: t('เพิ่มได้สูงสุด ', "You can add up to ") + PROFILE_LIMITS.links + t(' รายการ', " items"),
  INVALID_IMAGE: t('เปิดรูปนี้ไม่ได้ เลือกไฟล์ JPG, PNG, WebP หรือ AVIF ขนาดไม่เกิน 20 MB', "Choose a JPG, PNG, WebP, or AVIF image up to 20 MB"),
  INVALID_APPEARANCE: t('ตรวจสอบตัวเลือกดีไซน์แล้วลองอีกครั้ง', "Check your design settings and try again"),
  PROFILE_CHANGED: t('โปรไฟล์มีการแก้ไขระหว่างที่หน้านี้เปิดอยู่', "The profile was updated while this page was open"),
  'auth/popup-blocked': t('เปิดหน้าต่าง Google ไม่ได้ อนุญาตป๊อปอัปสำหรับเว็บไซต์นี้แล้วลองอีกครั้ง', "Allow pop-ups from this site and try signing in again"),
  'auth/popup-closed-by-user': t('ปิดหน้าต่างเข้าสู่ระบบแล้ว', "The sign-in window was closed"),
  'auth/cancelled-popup-request': t('ระบบยกเลิกหน้าต่างเข้าสู่ระบบ', "Sign-in was canceled"),
});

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
let autoSaving = false;
let saveTimer;
let removedLink;
const undoLink = get('undo-link');
undoLink.addEventListener('click', () => {
  const removed = removedLink;
  if (!removed || removed.version !== sessionVersion || removed.uid !== user?.uid || profile.links.length >= PROFILE_LIMITS.links) return;
  const position = Math.min(removed.index, profile.links.length);
  profile.links.splice(position, 0, removed.block);
  removedLink = null;
  renderLinkFields(); markEdited(); get('link-label-' + position)?.focus();
});
let editVersion = 0;
let imageJobs = new Map();
let previewFrame = 0;
let sessionVersion = 0;
let previousTemplate = null;
let dirty = false;

document.querySelectorAll('[data-icon]').forEach(node => addIcon(node));

function message(text = '', kind = '') {
  const status = get('editor-status');
  status.textContent = text;
  status.dataset.kind = kind;
}
function markEdited() {
  dirty = true;
  editVersion++;
  queueAutosave();
  message(user ? (navigator.onLine ? t('รอบันทึก…', 'Waiting to save…') : t('ออฟไลน์ · จะบันทึกเมื่อเชื่อมต่ออีกครั้ง','Offline · will save when connected')) : t('เข้าสู่ระบบเพื่อบันทึกฉบับร่างนี้', 'Sign in to save this draft'));
  refreshControls();
  updatePreview();
}
function refreshControls() {
  get('undo-template').hidden = !previousTemplate || previousTemplate.version !== sessionVersion;
  undoLink.hidden = !removedLink || removedLink.version !== sessionVersion || removedLink.uid !== user?.uid;
  undoLink.disabled = saving || accountLoading || profile.links.length >= PROFILE_LIMITS.links;
  const blocked = accountLoading || saving;
  fieldsWrapper.disabled = blocked || (accountFailed && !saved);
  addLinkButton.disabled = profile.links.length >= PROFILE_LIMITS.links;
  get('link-editor-count').textContent = profile.links.length + ' / ' + PROFILE_LIMITS.links + t(' รายการ', " items");
  const canSave = sessionKnown && !blocked && !accountFailed && !authAction && imageJobs.size === 0;
  publishButton.disabled = !canSave || autoSaving;
  publishButton.hidden = Boolean(saved?.published);
  unpublishButton.disabled = !canSave || autoSaving;
  unpublishButton.hidden = !saved?.published;
  get('publish-label').textContent = saving ? t('กำลังบันทึก…', "Saving…") : saved?.published ? t('บันทึกการแก้ไข', "Save changes") : user ? t('เผยแพร่', 'Publish') : t('เข้าสู่ระบบเพื่อเผยแพร่', 'Sign in to publish');
  get('session-label').textContent = authLoading || authAction ? t('กำลังตรวจสอบบัญชี…', "Checking account…")
    : !authClient ? t('ลองเชื่อมต่อบัญชี', "Reconnect account")
    : user ? t('ออกจากระบบ', "Sign out") : t('เข้าสู่ระบบด้วยอีเมล', "Sign in with email");
  sessionAction.querySelector('.session-short').textContent = authLoading || authAction ? t('รอสักครู่', 'Wait')
    : !authClient ? t('ลองใหม่', 'Retry') : user ? t('ออก', 'Sign out') : t('เข้าใช้', 'Sign in');
  sessionAction.title = get('session-label').textContent;
  sessionAction.disabled = authLoading || authAction || accountLoading || saving || autoSaving;
  get('manage-username').href = user ? '/account/#accountUsername' : '/account/';
  fields.username.disabled = !user || !saved || blocked;
  get('save-username').disabled = fields.username.disabled || autoSaving || normalizeUsername(fields.username.value) === saved?.username;
  get('username-hint').textContent = user
    ? t('ไอดีนี้ใช้ทั้งในบัญชีและลิงก์ของคุณ', 'This ID is used for your account and your public link.')
    : t('เข้าสู่ระบบเพื่อเลือกไอดีของคุณ', 'Sign in to choose your ID');
  copyButton.hidden = !saved?.published;
  shareQrButton.hidden = !saved?.published;
  openProfile.hidden = !saved?.published;
  if (saved?.published) {
    const url = shareUrl(saved.username);
    openProfile.href = url;
    shareQrButton.dataset.url = url;
  } else {
    openProfile.removeAttribute('href');
    delete shareQrButton.dataset.url;
  }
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
  const origin = ['taithai.app', 'www.taithai.app', 'taith.app'].includes(location.hostname)
    ? 'https://taith.app' : location.origin;
  return new URL('/linktree/' + username + '/', origin).href;
}

const full = get('full');
const customer = get('customer');
const visitor = get('visitor');
let previewProfile;
full.addEventListener('click', () => {
  if (!previewProfile || customer.open) return;
  customer.showModal();
  renderProfile(visitor, previewProfile);
  // Trying a link in the preview should not replace the editor or discard edits.
  for (const anchor of visitor.querySelectorAll('a[href]')) {
    anchor.target = '_blank';
    anchor.relList.add('noopener', 'noreferrer');
  }
  customer.scrollTop = 0;
});
get('backEdit').addEventListener('click', () => customer.close());
customer.addEventListener('close', () => {
  if (customer.open) return;
  clearProfileOptics(visitor);
  visitor.replaceChildren();
});

function updatePreview() {
  if (previewFrame) return;
  previewFrame = requestAnimationFrame(() => {
    previewFrame = 0;
    const username = profile.username;
    const checkingSession = authLoading && !sessionKnown && !dirty;
    const waitingForSaved = checkingSession || (!saved && Boolean(user) && (accountLoading || accountFailed));
    get('profile-address').hidden = waitingForSaved;
    if (waitingForSaved) {
      previewProfile = null;
      full.disabled = true;
      if (customer.open) customer.close();
      clearProfileOptics(preview);
      let state = t('กำลังเปิด Linktree ของคุณ…', 'Opening your Linktree…');
      if (checkingSession) state = t('กำลังตรวจสอบบัญชี…', 'Checking account…');
      if (accountFailed) state = t('ยังเปิด Linktree เดิมของคุณไม่ได้', 'Your saved Linktree is unavailable');
      get('preview-caption').textContent = state;
      const notice = element('div', 'public-state', state);
      if (accountFailed) {
        const retry = element('button', 'button button-quiet', t('ลองอีกครั้ง', 'Try again'));
        retry.type = 'button';
        prependIcon(retry, 'reload');
        retry.addEventListener('click', () => void useAccount(user, true));
        notice.append(retry);
      }
      preview.replaceChildren(notice);
      return;
    }
    const isExample = !saved && !username && !profile.displayName && !profile.bio && !profile.avatar
      && !profile.links.some(linkHasContent);
    get('address-username').textContent = username || (isExample ? example().username : 'username');
    get('preview-caption').textContent = isExample ? t('ตัวอย่าง · เข้าสู่ระบบด้วยบัญชีเดิมเพื่อเปิด Linktree ของคุณ', 'Sample · Sign in with your original account to open your Linktree')
      : saved?.published ? (dirty ? t('การแก้ไขยังไม่ได้บันทึก', "Unsaved changes") : t('เผยแพร่แล้ว', "Published")) : (saved ? t('ฉบับร่าง', "Draft") : t('ยังไม่ได้เผยแพร่', "Unpublished"));
    previewProfile = isExample ? { ...profile, ...example() } : profile;
    renderProfile(preview, previewProfile, { preview: true });
    full.disabled = false;
  });
}

function renderAppearanceControls() {
  get('accent-value').textContent = fields.accent.value.toUpperCase();
  get('glass-value').textContent = fields.glass.value + '%';
  get('overlay-value').textContent = fields.overlay.value + '%';
  for (const button of themeGrid.children) button.setAttribute('aria-pressed', String(button.dataset.theme === profile.theme && (profile.theme !== 'monogram' || button.dataset.tone === profile.textTone)));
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
  for (const [key, input] of Object.entries(fields)) input.value = profile[key] ?? defaults()[key];
  renderAppearanceControls();
  renderImages();
  renderLinkFields();
  refreshControls();
  updatePreview();
}

for (const [key, input] of Object.entries(fields)) {
  if (key === 'username') continue;
  input.addEventListener('input', () => {
    profile[key] = input.type === 'range' ? input.valueAsNumber : input.value;
    renderAppearanceControls();
    markEdited();
  });
}
fields.username.addEventListener('input', refreshControls);
fields.username.addEventListener('keydown', event => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  get('save-username').click();
});
get('save-username').addEventListener('click', async () => {
  if (!user || !saved || accountLoading || saving || autoSaving) return;
  const version = sessionVersion;
  const draft = fields.username.value;
  clearTimeout(saveTimer);
  saving = true;
  refreshControls();
  try {
    const next = await renameAccountUsername(user, draft, saved.revision);
    if (version !== sessionVersion) return;
    saved = next;
    profile.username = fields.username.value = next.username;
    profile.revision = next.revision;
    updatePreview();
    message(t('บันทึกไอดีแล้ว', 'ID saved.'), 'success');
  } catch (error) {
    if (version !== sessionVersion) return;
    message(errors()[error?.code] || t('บันทึกไอดีไม่สำเร็จ ลองอีกครั้ง', 'Could not save your ID. Try again.'), 'error');
    if (error?.code === 'PROFILE_CHANGED') addReloadButton();
  } finally {
    saving = false;
    refreshControls();
    if (version === sessionVersion) queueAutosave();
  }
});
// Black Monogram uses the same portable theme with light lettering.
const templates = Object.entries(THEMES);
templates.splice(1, 0, ['monogram', { name: 'Black Monogram', accent: '#d6d6d6', textTone: 'light', overlay: 0 }]);
for (const [key, theme] of templates) {
  const button = element('button', 'theme-option', theme.name);
  button.type = 'button';
  prependIcon(button, 'check');
  button.dataset.theme = key;
  button.dataset.tone = theme.textTone;
  button.style.setProperty('--swatch', theme.accent);
  button.addEventListener('click', () => {
    const before = {theme:profile.theme, accent:profile.accent, textTone:profile.textTone, overlay:profile.overlay};
    if (key === before.theme && theme.accent === before.accent && theme.textTone === before.textTone && theme.overlay === before.overlay) return;
    previousTemplate = {version:sessionVersion, before};
    profile.theme = key;
    for (const setting of ['accent', 'textTone', 'overlay']) {
      fields[setting].value = profile[setting] = theme[setting];
    }
    renderAppearanceControls();
    markEdited();
  });
  themeGrid.append(button);
}

const templateUses = {
  creator: ['prism', 'orchid', 'ember', 'tidal'],
  shop: ['pearl', 'matcha', 'dusk', 'monogram'],
  portfolio: ['monogram', 'glacier', 'moon', 'tidal']
};
get('template-use').addEventListener('change', event => {
  const allowed = templateUses[event.target.value];
  for (const option of themeGrid.children) option.hidden = Boolean(allowed && !allowed.includes(option.dataset.theme));
});
get('undo-template').addEventListener('click', () => {
  if (!previousTemplate || previousTemplate.version !== sessionVersion) return;
  Object.assign(profile, previousTemplate.before);
  previousTemplate = null;
  syncForm(); markEdited(); get('template-use').focus();
});

function tool(icon, title, action) {
  const button = element('button', 'button button-quiet icon-button');
  button.type = 'button';
  button.title = title;
  button.setAttribute('aria-label', title);
  addIcon(button, icon);
  button.addEventListener('click', action);
  return button;
}
function openableLink(link) {
  return link.kind !== 'heading' && link.kind !== 'text';
}
function imageLink(link) {
  return openableLink(link) && !optionalUrlTypes.has(link.kind);
}
function invalidLinkUrl(link) {
  if (!openableLink(link)) return false;
  if (optionalUrlTypes.has(link.kind) && !link.url?.trim()) return false;
  return !normalizeLinkUrl(link.url);
}
function linkHasContent(link) {
  return Boolean(link.label?.trim() || link.url?.trim() || link.subtitle?.trim() || link.thumbnail);
}
function portableSettings(source) {
  const blankName = source.displayName === undefined
    || (typeof source.displayName === 'string' && !source.displayName.trim());
  const editable = Object.fromEntries(configFields.filter(key => Object.hasOwn(source, key)).map(key => [key, source[key]]));
  const checked = normalizeProfile({
    ...defaults(), ...editable, username: 'profile-config', displayName: blankName ? t('โปรไฟล์', "Profile") : editable.displayName,
  });
  if (blankName) checked.displayName = '';
  return Object.fromEntries(configFields.map(key => [key, checked[key]]));
}

const configFile = get('config-file');
get('import-config').addEventListener('click', () => configFile.click());
configFile.addEventListener('change', async () => {
  const file = configFile.files[0];
  configFile.value = '';
  if (!file) return;
  const version = sessionVersion;
  const current = profile;
  try {
    if (file.size > 1_200_000) throw Error('CONFIG_TOO_LARGE');
    const data = JSON.parse(await file.text());
    if (data?.version !== 1 || !data.profile || typeof data.profile !== 'object' || Array.isArray(data.profile)
        || !configFields.some(key => Object.hasOwn(data.profile, key))) {
      throw Error('INVALID_CONFIG');
    }
    const imported = portableSettings(data.profile);
    if (sessionVersion !== version || profile !== current || saving) return;
    imageJobs.clear();
    profile = { ...current, ...imported };
    syncForm();
    markEdited();
    message(t('นำเข้าแล้ว ตรวจตัวอย่างก่อนบันทึก', "Imported. Preview the result before saving"), 'success');
  } catch {
    if (sessionVersion === version && profile === current) message(t('นำเข้าไม่สำเร็จ เลือกไฟล์ JSON ที่ดาวน์โหลดจาก Linktree Studio', "Import failed. Select a JSON file from Linktree Studio"), 'error');
  }
});
get('export-config').addEventListener('click', () => {
  try {
    const content = portableSettings({ ...profile, links: profile.links.filter(linkHasContent) });
    const file = new Blob([JSON.stringify({ version: 1, profile: content }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(file);
    const download = element('a');
    download.href = url;
    download.download = 'taithai-linktree.json';
    download.hidden = true;
    document.body.append(download);
    download.click();
    download.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    message(t('ดาวน์โหลดไฟล์ตั้งค่าแล้ว', "Configuration downloaded"), 'success');
  } catch (error) {
    message(errors()[error?.code] || t('ดาวน์โหลดไฟล์ตั้งค่าไม่สำเร็จ', "Couldn't download the configuration"), 'error');
  }
});
function makeLinkField(index, link, key, caption, limit, placeholder) {
  const label = element('label', 'field');
  const input = element(key === 'subtitle' ? 'textarea' : 'input');
  if (key === 'subtitle') input.rows = 2;
  else input.type = 'text';
  input.maxLength = limit;
  input.value = link[key] || '';
  input.id = 'link-' + key + '-' + index;
  input.placeholder = placeholder || '';
  if (key === 'url') {
    input.inputMode = 'url';
    input.spellcheck = false;
    input.autocapitalize = 'none';
  }
  label.htmlFor = input.id;
  label.append(element('span', '', caption), input);
  input.addEventListener('input', () => {
    if (key === 'subtitle' && !input.value) delete link.subtitle;
    else link[key] = input.value;
    markEdited();
  });
  return label;
}
function linkTypeField(link, index) {
  const label = element('label', 'field link-entry-type');
  const select = element('select');
  select.id = 'link-kind-' + index;
  for (const [value, name] of Object.entries(linkTypes())) {
    const option = element('option', '', name);
    option.value = value;
    select.append(option);
  }
  select.value = link.kind || 'link';
  label.htmlFor = select.id;
  label.append(element('span', '', t('ประเภท', "Type")), select);
  select.addEventListener('change', () => {
    if (select.value === 'link') delete link.kind;
    else link.kind = select.value;
    if (!openableLink(link)) link.url = '';
    if (!imageLink(link)) {
      delete link.thumbnail;
      delete link.featured;
      imageJobs.delete(link);
    }
    renderLinkFields();
    get(select.id)?.focus();
    markEdited();
  });
  return label;
}
function makeLinkCheck(text, checked, onChange) {
  const label = element('label');
  const input = element('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  label.append(input, element('span', '', text));
  return label;
}
function linkThumbnail(link, index) {
  const row = element('div', 'link-entry-image');
  const picture = element('span', 'avatar-tile background-tile');
  picture.setAttribute('aria-hidden', 'true');
  const label = element('span', '', t('รูปประจำลิงก์', "Link image"));
  const input = element('input');
  input.type = 'file';
  input.accept = allowedImageTypes.join(',');
  input.hidden = true;
  const actions = element('div', 'image-row-actions');
  const upload = element('button', 'button button-quiet');
  upload.type = 'button';
  upload.id = 'link-thumbnail-' + index;
  upload.addEventListener('click', () => input.click());
  const remove = tool('close', t('ลบรูปประจำลิงก์', "Remove link image"), () => {
    imageJobs.delete(link);
    delete link.thumbnail;
    paint();
    markEdited();
    upload.focus();
  });
  function paint() {
    if (link.thumbnail) {
      const image = element('img');
      image.alt = '';
      image.src = link.thumbnail;
      picture.replaceChildren(image);
    } else {
      addIcon(picture, 'image');
    }
    upload.textContent = link.thumbnail ? t('เปลี่ยนรูป', "Replace image") : t('อัปโหลดรูป', "Upload image");
    prependIcon(upload, 'upload');
    remove.hidden = !link.thumbnail;
  }
  input.addEventListener('change', () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    void queueImage(file, link, 'thumbnail', image => {
      link.thumbnail = image;
      if (row.isConnected) paint();
      else renderLinkFields();
    });
  });
  actions.append(upload, remove);
  row.append(picture, label, actions, input);
  paint();
  return row;
}
function linkOptions(link, index, row, status) {
  const options = element('details', 'link-entry-options');
  const summary = element('summary', '', t('ตัวเลือกเพิ่มเติม', "More options"));
  prependIcon(summary, 'sliders');
  const fields = element('div', 'link-entry-option-fields');
  options.open = openedLinkOptions.has(link);
  options.addEventListener('toggle', () => {
    if (options.open) openedLinkOptions.add(link);
    else openedLinkOptions.delete(link);
  });
  const checks = element('div', 'link-entry-checks');
  if (imageLink(link) && link.kind !== 'social') {
    checks.append(makeLinkCheck(t('ลิงก์เด่น', "Featured link"), Boolean(link.featured), checked => {
      if (checked) link.featured = true;
      else delete link.featured;
      markEdited();
    }));
  }
  checks.append(makeLinkCheck(t('แสดงบนหน้าโปรไฟล์', "Show on profile"), !link.hidden, checked => {
    if (checked) delete link.hidden;
    else link.hidden = true;
    row.toggleAttribute('data-link-hidden', !checked);
    status.hidden = checked;
    markEdited();
  }));
  if (link.kind !== 'social') {
    const copy = linkText()[link.kind];
    fields.append(makeLinkField(index, link, 'subtitle', copy?.subtitle || t('ข้อความประกอบ', "Description"),
      PROFILE_LIMITS.subtitle, copy?.hint || t('รายละเอียดสั้น ๆ', "Short description")));
  }
  if (link.kind === 'social') fields.append(makeLinkField(index, link, 'subtitle', t('ชื่อผู้ใช้โซเชียล (ถ้ามี)', 'Social username (optional)'), 80, '@username'));
  fields.append(checks);
  if (imageLink(link)) fields.append(linkThumbnail(link, index));
  options.append(summary, fields);
  return options;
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
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', t('รายการที่ ', "Item ") + (index + 1));
    row.toggleAttribute('data-link-hidden', Boolean(link.hidden));
    const header = element('div', 'link-entry-header');
    const controls = element('div', 'link-entry-tools');
    const metadata = element('div', 'link-entry-meta');
    const status = element('span', 'link-entry-status', t('ซ่อนอยู่', "Hidden"));
    status.hidden = !link.hidden;
    metadata.append(status);
    const up = tool('up', t('เลื่อนลิงก์ขึ้น', "Move up"), () => moveLink(index, -1));
    const down = tool('down', t('เลื่อนลิงก์ลง', "Move down"), () => moveLink(index, 1));
    const remove = tool('trash', t('ลบลิงก์', "Remove item"), () => {
      imageJobs.delete(link);
      removedLink = { block:structuredClone(link), index, uid:user?.uid, version:sessionVersion };
      profile.links.splice(index, 1);
      renderLinkFields();
      (get('link-label-' + Math.min(index, profile.links.length - 1)) || addLinkButton).focus();
      markEdited();
    });
    up.disabled = index === 0;
    down.disabled = index === profile.links.length - 1;
    controls.append(up, down, remove);
    header.append(linkTypeField(link, index), metadata, controls);
    const title = linkText()[link.kind]?.title || t('ชื่อลิงก์', "Link title");
    row.append(header, makeLinkField(index, link, 'label', title, PROFILE_LIMITS.label, t('เช่น รวมผลงาน', "Example: Portfolio")));
    if (openableLink(link)) {
      const urlHint = link.kind === 'youtube' ? 'https://www.youtube.com/watch?v=…'
        : link.kind === 'spotify' ? 'https://open.spotify.com/…' : 'https://example.com';
      row.append(makeLinkField(index, link, 'url', optionalUrlTypes.has(link.kind) ? t('URL (ถ้ามี)', "URL (optional)") : 'URL', PROFILE_LIMITS.url, urlHint));
    }
    row.append(linkOptions(link, index, row, status));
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

function containsTransparency(context, width, height) {
  const pixels = context.getImageData(0, 0, width, height).data;
  for (let index = 3; index < pixels.length; index += 4) {
    if (pixels[index] < 255) return true;
  }
  return false;
}
function chooseImageCrop(image, key) {
  const dialog = get('crop-photo'), ratio = get('crop-ratio'), x = get('crop-x'), y = get('crop-y');
  const output = get('crop-preview');
  ratio.value = key === 'avatar' ? '1' : 'original';
  ratio.disabled = key === 'avatar';
  x.value = y.value = '50';
  let area;
  function draw() {
    const width = image.naturalWidth, height = image.naturalHeight;
    const aspect = ratio.value === 'original' ? width / height : Number(ratio.value);
    const w = Math.min(width, height * aspect), h = Math.min(height, width / aspect);
    area = [(width-w) * x.valueAsNumber/100, (height-h) * y.valueAsNumber/100, w, h];
    x.disabled = width-w < 1; y.disabled = height-h < 1;
    const scale = Math.min(1, 360 / Math.max(w,h));
    output.width = Math.max(1,Math.round(w*scale)); output.height = Math.max(1,Math.round(h*scale));
    output.getContext('2d').drawImage(image,...area,0,0,output.width,output.height);
  }
  dialog.returnValue = ''; dialog.addEventListener('input',draw);
  draw(); dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => {
    dialog.removeEventListener('input',draw);
    output.width = output.height = 1;
    resolve(dialog.returnValue === 'apply' ? area : null);
  }, {once:true}));
}
async function prepareImage(file, key) {
  if (!allowedImageTypes.includes(file.type) || file.size > 20 * 1024 * 1024) {
    throw Error('INVALID_IMAGE');
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    const square = key === 'avatar';
    const maximumSide = { avatar: 420, thumbnail: 480, background: 1600 }[key];
    const cropSize = Math.min(image.naturalWidth, image.naturalHeight);
    let cropWidth = square ? cropSize : image.naturalWidth;
    let cropHeight = square ? cropSize : image.naturalHeight;
    let cropX = (image.naturalWidth-cropWidth)/2, cropY = (image.naturalHeight-cropHeight)/2;
    if (get('crop-' + key)?.checked) {
      const selected = await chooseImageCrop(image, key);
      if (!selected) return null;
      [cropX, cropY, cropWidth, cropHeight] = selected;
    }
    const scaled = Math.min(1, maximumSide / Math.max(cropWidth, cropHeight));
    let fallbackType;
    for (const shrink of [1, .8, .6, .44, .33, .25]) {
      canvas.width = Math.max(1, Math.floor(cropWidth * scaled * shrink));
      canvas.height = Math.max(1, Math.floor(cropHeight * scaled * shrink));
      context.drawImage(image, cropX, cropY,
        cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
      for (const quality of [.86, .72, .58]) {
        let result = canvas.toDataURL(fallbackType || 'image/webp', quality);
        if (!fallbackType && !result.startsWith('data:image/webp;')) {
          const needsAlpha = file.type === 'image/png'
            || (file.type !== 'image/jpeg' && containsTransparency(context, canvas.width, canvas.height));
          fallbackType = needsAlpha ? 'image/png' : 'image/jpeg';
          result = canvas.toDataURL(fallbackType, quality);
        }
        if (result !== 'data:,' && result.length <= PROFILE_LIMITS[key]) return result;
        if (fallbackType === 'image/png') break; // Canvas does not apply quality to lossless PNG.
      }
    }
    throw Error('INVALID_IMAGE');
  } finally {
    URL.revokeObjectURL(url);
  }
}
async function queueImage(file, slot, key, apply) {
  const job = Symbol(key);
  imageJobs.set(slot, job);
  refreshControls();
  message(t('กำลังเตรียมภาพ…', "Preparing image…"));
  try {
    const image = await prepareImage(file, key);
    if (imageJobs.get(slot) !== job) return;
    if (!image) { message(t('ยกเลิกการเลือกรูปแล้ว', 'Image selection cancelled')); return; }
    apply(image);
    markEdited();
    const payload = image.slice(image.indexOf(',') + 1);
    const bytes = Math.floor(payload.length * 3 / 4) - (payload.match(/=+$/)?.[0].length || 0);
    message(t('เพิ่มรูปแล้ว · ', 'Image added · ') + Math.max(1, Math.round(bytes / 1024)) + ' KB', 'success');
  } catch {
    if (imageJobs.get(slot) === job) message(errors.INVALID_IMAGE, 'error');
  } finally {
    if (imageJobs.get(slot) === job) imageJobs.delete(slot);
    refreshControls();
  }
}
for (const key of ['avatar', 'background']) {
  const input = get(key + '-file');
  const picker = form.querySelector('[data-pick="' + key + '"]');
  picker.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    void queueImage(file, key, key, image => {
      profile[key] = image;
      renderImages();
    });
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
    const firstInvalid = profile.links.findIndex(link => linkHasContent(link) && (!link.label?.trim() || invalidLinkUrl(link)));
    if (firstInvalid >= 0) {
      const key = profile.links[firstInvalid].label?.trim() ? 'url' : 'label';
      get('link-' + key + '-' + firstInvalid)?.focus();
    }
  }
}

async function waitForAccount(request) {
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Account request timed out')), 12000);
  });
  try {
    return await Promise.race([request, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

async function useAccount(nextUser, force = false) {
  const identityChanged = user?.uid !== nextUser?.uid;
  if (sessionKnown && !force && !identityChanged) return;
  const preserveGuest = !user && nextUser && !force;
  const retryingSetup = force && !identityChanged && !saved;
  const guestDraft = preserveGuest || retryingSetup ? profile : null;
  // Keep the full preview open during autosave, but never carry it to another account.
  if (customer.open) customer.close();
  full.disabled = true;
  previewProfile = null;
  const version = ++sessionVersion;
  user = nextUser;
  sessionKnown = true;
  accountFailed = false;
  accountLoading = Boolean(user);
  if (identityChanged && get('crop-photo').open) get('crop-photo').close('cancel');
  if (identityChanged && !preserveGuest) {
    imageJobs.clear();
    profile = defaults();
    saved = null;
    dirty = false;
  }
  syncForm();
  if (!user) return;

  message(t('กำลังโหลดโปรไฟล์…', "Loading profile…"));
  try {
    const own = await waitForAccount(ensureAccountUsername(user));
    if (version !== sessionVersion) return;
    saved = own;
    const mergeGuest = guestDraft && isInitialAccountProfile(own) && (dirty || imageJobs.size > 0);
    if (mergeGuest) {
      guestDraft.username = own.username;
      guestDraft.revision = own.revision;
      guestDraft.displayName ||= own.displayName;
      profile = guestDraft;
      message(t('ได้ชื่อผู้ใช้แล้ว บันทึกหรือเผยแพร่หน้าโปรไฟล์ได้เลย', "Username assigned. You can now save or publish"));
    } else {
      imageJobs.clear();
      profile = structuredClone(own);
      dirty = false;
      message();
    }
  } catch (error) {
    if (version !== sessionVersion) return;
    accountFailed = true;
    message(errors()[error?.code] || t('ยังโหลดโปรไฟล์ของคุณไม่ได้ กรุณาลองอีกครั้ง', "Your profile is unavailable. Please try again."), 'error');
    if (error?.code !== 'EMAIL_NOT_VERIFIED') addReloadButton();
  } finally {
    if (version === sessionVersion) {
      accountLoading = false;
      syncForm();
      queueAutosave();
    }
  }
}

function addReloadButton() {
  const button = element('button', 'button button-quiet', t('โหลดโปรไฟล์ล่าสุด', "Reload profile"));
  button.type = 'button';
  prependIcon(button, 'reload');
  button.addEventListener('click', () => void useAccount(user, true));
  get('editor-status').append(' ', button);
}

async function connectAuth() {
  authLoading = true;
  refreshControls();
  try {
    authClient = await waitForAccount(import('../firebase-auth.js'));
    authClient.subscribeAuth(nextUser => void useAccount(nextUser));
  } catch {
    message(t('เชื่อมต่อระบบบัญชีไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่', "Couldn't connect to sign-in. Check your connection and retry"), 'error');
  } finally {
    authLoading = false;
    refreshControls();
    updatePreview();
  }
}
async function changeSession() {
  if (authAction || saving) return;
  if (!authClient) {
    await connectAuth();
    return;
  }
  if (user && dirty && !window.confirm(t('ออกจากระบบและละทิ้งการแก้ไขที่ยังไม่ได้บันทึกหรือไม่', "Sign out and discard unsaved changes?"))) return;
  authAction = true;
  refreshControls();
  try {
    if (user) {
      await authClient.logout();
      message(t('ออกจากระบบแล้ว', "Signed out"));
    } else {
      await authClient.loginWithGoogle();
    }
  } catch (error) {
    message(errors()[error?.code] || t('ดำเนินการกับบัญชีไม่สำเร็จ กรุณาลองใหม่', "Account action failed. Try again"), 'error');
  } finally {
    authAction = false;
    refreshControls();
    queueAutosave();
  }
}
sessionAction.addEventListener('click', () => void changeSession());

function queueAutosave() {
  clearTimeout(saveTimer);
  if (!navigator.onLine || !dirty || !user || accountLoading || accountFailed || authAction) return;
  saveTimer = setTimeout(() => void persist(Boolean(saved?.published), false, true), 650);
}
window.addEventListener('online', queueAutosave);
window.addEventListener('offline', () => {
  if (dirty && user) message(t('ออฟไลน์ · การเปลี่ยนแปลงยังอยู่ในแท็บนี้', 'Offline · your changes are still in this tab'));
});
window.addEventListener('beforeunload', event => {
  if (dirty && user) { event.preventDefault(); event.returnValue = ''; }
});

async function persist(published, hidePublished = false, automatic = false) {
  if (autoSaving || saving || accountLoading || imageJobs.size || accountFailed) return;
  const candidate = hidePublished ? saved : profile;
  if (!candidate) return;
  if (!user) {
    await changeSession();
    return;
  }
  clearTimeout(saveTimer);
  const version = sessionVersion;
  const edits = editVersion;
  try {
    const links = candidate.links.filter(linkHasContent);
    const normalized = normalizeProfile({ ...candidate, links, published });
    autoSaving = automatic;
    saving = !automatic;
    refreshControls();
    message(t('กำลังบันทึก…', "Saving…"));
    try {
      const next = await saveProfile(user, { ...normalized, revision: candidate.revision }, saved?.username || '');
      if (version !== sessionVersion) return;
      saved = next;
      if (automatic) {
        profile.revision = next.revision;
        profile.published = next.published;
        dirty = edits !== editVersion;
        refreshControls();
        updatePreview();
        if (!dirty) message(t('บันทึกอัตโนมัติแล้ว', 'Saved automatically'), 'success');
        return;
      }
      profile = hidePublished ? { ...profile, published: false, revision: next.revision } : structuredClone(next);
      if (!hidePublished) dirty = false;
      syncForm();
      message(hidePublished ? t('ยกเลิกเผยแพร่แล้ว', "Unpublished") : published ? t('บันทึกและเผยแพร่แล้ว', "Saved and published") : t('บันทึกฉบับร่างแล้ว', "Draft saved"), 'success');
    } finally {
      saving = false;
      autoSaving = false;
      refreshControls();
      if (automatic && edits !== editVersion) queueAutosave();
    }
  } catch (error) {
    if (version !== sessionVersion) return;
    const code = error?.code;
    message(errors()[code] || t('บันทึกไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง', "Couldn't save. Check your connection and retry"), 'error');
    if (!automatic) focusInvalid(code);
    if (code === 'PROFILE_CHANGED') addReloadButton();
  }
}
form.addEventListener('submit', event => {
  event.preventDefault();
  void persist(true);
});
unpublishButton.addEventListener('click', () => void persist(false, true));
let copyFeedbackTimer;
copyButton.addEventListener('click', async () => {
  if (!saved?.published) return;
  try {
    await navigator.clipboard.writeText(shareUrl(saved.username));
    clearTimeout(copyFeedbackTimer);
    get('preview-caption').textContent = t('คัดลอกลิงก์แล้ว', "Link copied");
    copyFeedbackTimer = window.setTimeout(updatePreview, 2500);
  } catch {
    message(t('คัดลอกอัตโนมัติไม่ได้ เปิดหน้าโปรไฟล์แล้วคัดลอก URL จากเบราว์เซอร์', "Open the profile and copy its URL from the browser"), 'error');
  }
});
for (const button of document.querySelectorAll('.device-switch button')) {
  button.addEventListener('click', () => {
    for (const option of button.parentElement.children) option.setAttribute('aria-pressed', String(option === button));
    get('preview-stage').dataset.device = button.dataset.device;
  });
}
if (location.hash === '#export-config') { selectTab(get('tab-design')); requestAnimationFrame(() => get('export-config').focus()); }
get('editor-jump').addEventListener('click', () => {
  const currentTab = tabs.find(tab => tab.getAttribute('aria-selected') === 'true');
  currentTab.focus({ preventScroll: true });
  form.scrollIntoView({ block: 'start' });
});

syncForm();
void connectAuth();

const serviceSearch = get('service-search');
const serviceResults = get('service-results');
function showServices() {
  const query = serviceSearch.value.trim().toLowerCase();
  const matches = services.filter(([name, , domains]) => [name, ...domains].some(value => value.toLowerCase().includes(query)));
  serviceResults.replaceChildren(...matches.map(service => {
    const button = element('button', 'button button-quiet');
    button.type = 'button';
    button.append(serviceIcon(service), document.createTextNode(service[0]));
    button.addEventListener('click', () => {
      if (profile.links.length >= PROFILE_LIMITS.links) {
        message(t('รายการเต็มแล้ว', 'Your profile has reached its item limit'), 'error');
        return;
      }
      profile.links.push({ label: service[0], url: 'https://' + service[2][0] + '/', kind: 'social' });
      renderLinkFields();
      const urlField = get('link-url-' + (profile.links.length - 1));
      urlField?.focus();
      urlField?.select();
      markEdited();
    });
    return button;
  }));
  if (!matches.length) serviceResults.textContent = t('ไม่พบบริการ', 'No services found');
}
serviceSearch.addEventListener('input', showServices);
let currentLanguage = document.documentElement.lang;
window.addEventListener('linktree:appearance', () => {
  if (currentLanguage !== document.documentElement.lang) {
    currentLanguage = document.documentElement.lang;
    renderLinkFields();
    showServices();
  }
  refreshControls();
  updatePreview();
});
showServices();
