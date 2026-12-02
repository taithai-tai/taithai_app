import {
  PROFILE_LIMITS, ensureAccountUsername, isInitialAccountProfile, normalizeLinkUrl, normalizeProfile, saveProfile,
} from './store.js';
import { THEMES, addIcon, element, renderProfile } from './view.js';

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
const shareQrButton = get('share-qr');
const openProfile = get('open-profile');
const unpublishButton = get('unpublish');

const defaultTheme = 'monogram';
const configFields = [
  'displayName', 'bio', 'avatar', 'background', 'theme', 'accent',
  'textTone', 'buttonStyle', 'glass', 'overlay', 'alignment', 'links',
];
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
const linkTypes = Object.freeze({
  link: 'ลิงก์',
  heading: 'หัวข้อ',
  text: 'ข้อความ',
  social: 'โซเชียล',
  youtube: 'YouTube',
  spotify: 'Spotify',
  event: 'กิจกรรม',
  milestone: 'เหตุการณ์สำคัญ',
  quote: 'คำรับรอง',
});
const optionalUrlTypes = new Set(['event', 'milestone', 'quote']);
const linkText = Object.freeze({
  heading: { title: 'หัวข้อ' },
  text: { title: 'ข้อความ' },
  event: { title: 'ชื่อกิจกรรม', subtitle: 'วัน เวลา หรือสถานที่', hint: 'เช่น 21 มิ.ย. เวลา 18:00 น. ที่กรุงเทพฯ' },
  milestone: { title: 'ชื่อเหตุการณ์สำคัญ', subtitle: 'วันที่หรือรายละเอียด', hint: 'เช่น พฤศจิกายน 2569' },
  quote: { title: 'ชื่อผู้ให้คำรับรอง', subtitle: 'ข้อความรับรอง', hint: 'เขียนคำรับรองสั้น ๆ' },
});
const allowedImageTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
const openedLinkOptions = new WeakSet();
const errors = {
  SIGN_IN_REQUIRED: 'เข้าสู่ระบบด้วย Google เพื่อบันทึกโปรไฟล์',
  EMAIL_NOT_VERIFIED: 'โปรดใช้บัญชี Google ที่ยืนยันอีเมลแล้ว',
  INVALID_USERNAME: 'ตั้งชื่อผู้ใช้ 3–30 ตัวด้วย a–z, 0–9, ขีดกลาง หรือขีดล่าง และขึ้นต้นกับลงท้ายด้วยตัวอักษรหรือตัวเลข',
  USERNAME_TAKEN: 'ชื่อผู้ใช้นี้ถูกใช้แล้ว ลองเลือกชื่ออื่น',
  INVALID_NAME: 'กรอกชื่อที่แสดง 1–80 ตัวอักษร',
  INVALID_BIO: 'ใช้ข้อความแนะนำตัวที่มีความยาวไม่เกิน 360 ตัวอักษร',
  INVALID_LINK: 'กรอกหัวข้อหรือชื่อรายการ และตรวจสอบว่า URL ใช้ HTTP หรือ HTTPS',
  INVALID_LINKS: 'เพิ่มได้สูงสุด ' + PROFILE_LIMITS.links + ' รายการ',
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
  get('link-editor-count').textContent = profile.links.length + ' / ' + PROFILE_LIMITS.links + ' รายการ';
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
  return new URL('/linktree/' + username + '/', window.location.origin).href;
}

function updatePreview() {
  if (previewFrame) return;
  previewFrame = requestAnimationFrame(() => {
    previewFrame = 0;
    const username = profile.username;
    const isExample = !saved && !username && !profile.displayName && !profile.bio && !profile.avatar
      && !profile.links.some(linkHasContent);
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
    ...defaults(), ...editable, username: 'profile-config', displayName: blankName ? 'โปรไฟล์' : editable.displayName,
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
    message('นำเข้าแล้ว ตรวจตัวอย่างก่อนบันทึก', 'success');
  } catch {
    if (sessionVersion === version && profile === current) message('นำเข้าไม่สำเร็จ เลือกไฟล์ JSON ที่ดาวน์โหลดจาก Linktree Studio', 'error');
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
    message('ดาวน์โหลดไฟล์ตั้งค่าแล้ว', 'success');
  } catch (error) {
    message(errors[error?.code] || 'ดาวน์โหลดไฟล์ตั้งค่าไม่สำเร็จ', 'error');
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
  for (const [value, name] of Object.entries(linkTypes)) {
    const option = element('option', '', name);
    option.value = value;
    select.append(option);
  }
  select.value = link.kind || 'link';
  label.htmlFor = select.id;
  label.append(element('span', '', 'ประเภท'), select);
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
  const label = element('span', '', 'รูปประจำลิงก์');
  const input = element('input');
  input.type = 'file';
  input.accept = allowedImageTypes.join(',');
  input.hidden = true;
  const actions = element('div', 'image-row-actions');
  const upload = element('button', 'button button-quiet');
  upload.type = 'button';
  upload.id = 'link-thumbnail-' + index;
  upload.addEventListener('click', () => input.click());
  const remove = tool('close', 'ลบรูปประจำลิงก์', () => {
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
    upload.textContent = link.thumbnail ? 'เปลี่ยนรูป' : 'อัปโหลดรูป';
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
  const summary = element('summary', '', 'ตัวเลือกเพิ่มเติม');
  const fields = element('div', 'link-entry-option-fields');
  options.open = openedLinkOptions.has(link);
  options.addEventListener('toggle', () => {
    if (options.open) openedLinkOptions.add(link);
    else openedLinkOptions.delete(link);
  });
  const checks = element('div', 'link-entry-checks');
  if (imageLink(link) && link.kind !== 'social') {
    checks.append(makeLinkCheck('ลิงก์เด่น', Boolean(link.featured), checked => {
      if (checked) link.featured = true;
      else delete link.featured;
      markEdited();
    }));
  }
  checks.append(makeLinkCheck('แสดงบนหน้าโปรไฟล์', !link.hidden, checked => {
    if (checked) delete link.hidden;
    else link.hidden = true;
    row.toggleAttribute('data-link-hidden', !checked);
    status.hidden = checked;
    markEdited();
  }));
  if (link.kind !== 'social') {
    const copy = linkText[link.kind];
    fields.append(makeLinkField(index, link, 'subtitle', copy?.subtitle || 'ข้อความประกอบ',
      PROFILE_LIMITS.subtitle, copy?.hint || 'รายละเอียดสั้น ๆ'));
  }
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
    row.setAttribute('aria-label', 'รายการที่ ' + (index + 1));
    row.toggleAttribute('data-link-hidden', Boolean(link.hidden));
    const header = element('div', 'link-entry-header');
    const controls = element('div', 'link-entry-tools');
    const metadata = element('div', 'link-entry-meta');
    const status = element('span', 'link-entry-status', 'ซ่อนอยู่');
    status.hidden = !link.hidden;
    metadata.append(status);
    const up = tool('up', 'เลื่อนลิงก์ขึ้น', () => moveLink(index, -1));
    const down = tool('down', 'เลื่อนลิงก์ลง', () => moveLink(index, 1));
    const remove = tool('close', 'ลบลิงก์', () => {
      imageJobs.delete(link);
      profile.links.splice(index, 1);
      renderLinkFields();
      (get('link-label-' + Math.min(index, profile.links.length - 1)) || addLinkButton).focus();
      markEdited();
    });
    up.disabled = index === 0;
    down.disabled = index === profile.links.length - 1;
    controls.append(up, down, remove);
    header.append(linkTypeField(link, index), metadata, controls);
    const title = linkText[link.kind]?.title || 'ชื่อลิงก์';
    row.append(header, makeLinkField(index, link, 'label', title, PROFILE_LIMITS.label, 'เช่น รวมผลงาน'));
    if (openableLink(link)) {
      const urlHint = link.kind === 'youtube' ? 'https://www.youtube.com/watch?v=…'
        : link.kind === 'spotify' ? 'https://open.spotify.com/…' : 'https://example.com';
      row.append(makeLinkField(index, link, 'url', optionalUrlTypes.has(link.kind) ? 'URL (ถ้ามี)' : 'URL', PROFILE_LIMITS.url, urlHint));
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
    const cropWidth = square ? cropSize : image.naturalWidth;
    const cropHeight = square ? cropSize : image.naturalHeight;
    const scaled = Math.min(1, maximumSide / Math.max(cropWidth, cropHeight));
    let fallbackType;
    for (const shrink of [1, .8, .6, .44, .33, .25]) {
      canvas.width = Math.max(1, Math.floor(cropWidth * scaled * shrink));
      canvas.height = Math.max(1, Math.floor(cropHeight * scaled * shrink));
      context.drawImage(image, (image.naturalWidth - cropWidth) / 2, (image.naturalHeight - cropHeight) / 2,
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
  message('กำลังเตรียมภาพ…');
  try {
    const image = await prepareImage(file, key);
    if (imageJobs.get(slot) !== job) return;
    apply(image);
    markEdited();
    message('เพิ่มรูปแล้ว', 'success');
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
    const links = candidate.links.filter(linkHasContent);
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
