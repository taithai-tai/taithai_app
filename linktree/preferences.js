const prefs = window.TaithaiPreferences;
const root = document.documentElement;
const settingsEvent = 'linktree:appearance';
let material = 'glass';
try { if (localStorage.getItem('taithai.linktree.material') === 'simple') material = 'simple'; } catch {}

export function t(th, en) {
  return root.lang === 'th' ? th : en;
}

export function materialMode() { return material; }

const strings = new Map();
const controls = [
  ['theme', 'ธีม', 'Theme', [['system', 'อัตโนมัติ', 'Auto'], ['light', 'สว่าง', 'Light'], ['dark', 'มืด', 'Dark']]],
  ['language', 'ภาษา', 'Language', [['th', 'ไทย', 'ไทย'], ['en', 'English', 'English']]],
  ['material', 'พื้นผิว', 'Material', [['glass', 'Liquid Glass', 'Liquid Glass'], ['simple', 'เรียบ', 'Simple']]],
];

const themeToggle = document.getElementById('theme-toggle');
themeToggle?.addEventListener('click', () => {
  prefs.set({ theme: root.dataset.theme === 'dark' ? 'light' : 'dark' });
});
const settings = document.querySelector('.studio-settings');
if (settings) {
  document.addEventListener('pointerdown', event => {
    if (settings.open && !settings.contains(event.target)) settings.open = false;
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && settings.open) {
      settings.open = false;
      settings.querySelector('summary').focus();
    }
  });
}

const mount = document.querySelector('[data-linktree-controls]');
for (const [key, th, en, options] of controls) {
  const label = document.createElement('label');
  const caption = document.createElement('span');
  caption.dataset.en = en;
  caption.dataset.th = th;
  const select = document.createElement('select');
  for (const [value, thai, english] of options) {
    const option = new Option(thai, value);
    option.dataset.th = thai;
    option.dataset.en = english;
    select.add(option);
  }
  strings.set(key, select);
  select.addEventListener('change', () => {
    if (key !== 'material') { prefs.set({ [key]: select.value }); return; }
    material = select.value;
    try { localStorage.setItem('taithai.linktree.material', material); } catch {}
    apply();
  });
  label.append(caption, select);
  mount?.append(label);
}

function apply() {
  themeToggle?.setAttribute('aria-pressed', String(root.dataset.theme === 'dark'));
  root.dataset.linktreeMaterial = mount ? material : 'glass';
  for (const [key, select] of strings) select.value = key === 'material' ? material : prefs.get()[key];
  for (const node of document.querySelectorAll('[data-en][data-th]')) node.textContent = node.dataset[root.lang] || node.dataset.en;
  for (const attribute of ['placeholder', 'aria-label', 'title']) {
    for (const node of document.querySelectorAll('[data-en-' + attribute + ']')) {
      const name = 'data-' + (root.lang === 'th' ? 'th' : 'en') + '-' + attribute;
      node.setAttribute(attribute, node.getAttribute(name));
    }
  }
  document.querySelector('meta[name="theme-color"]').content = root.dataset.theme === 'dark' ? '#000000' : '#f7f5f1';
  window.dispatchEvent(new Event(settingsEvent));
}

window.addEventListener('taithai:preferences', apply);
apply();
