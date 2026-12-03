const prefs = window.TaithaiPreferences;
const root = document.documentElement;
const settingsEvent = 'linktree:appearance';
export function t(th, en) {
  return root.lang === 'th' ? th : en;
}

// Older cached glass modules still import this named export during startup.
export function materialMode() { return 'glass'; }

const themeToggle = document.getElementById('theme-toggle');
themeToggle?.addEventListener('click', () => {
  prefs.set({ theme: root.dataset.theme === 'dark' ? 'light' : 'dark' });
});
const languageToggle = document.getElementById('language-toggle');
languageToggle?.addEventListener('click', () => {
  prefs.set({ language: root.lang === 'th' ? 'en' : 'th' });
});

function apply() {
  themeToggle?.setAttribute('aria-pressed', String(root.dataset.theme === 'dark'));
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
