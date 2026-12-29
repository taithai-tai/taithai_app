/* Use the same preference store on tools, recovery pages and movie subpages.
   The tool owns the contents of its workspace, including any unsaved form. */
const root = document.documentElement;
const body = document.body;
const ui = root.dataset.ui;
const prefs = window.TaithaiPreferences;
const pick = selector => document.querySelector(selector);
const thai = () => (body.lang || root.lang).startsWith('th');


// The alternate build owns its button handlers. Replay only the selected
// preference action inside the same transition as the rest of the site.
const alternate = body.hasAttribute('data-rust-page');
function syncAlternate() {
  const key = 'taithai.preferences.v1';
  try { window.dispatchEvent(new StorageEvent('storage', {key,newValue:localStorage.getItem(key)})); } catch { /* In-memory preferences remain available. */ }
}
if (alternate) {
  const playing = new WeakSet();
  document.addEventListener('click', event => {
    const button = event.target.closest('button');
    const motion = window.TaithaiMotion;
    if (!button || !motion || playing.has(button) || button.getAttribute('aria-pressed') === 'true') return;
    const theme = button.matches('#themeSwitch,[data-pref="theme"]');
    if (!theme && !button.matches('#languageSwitch,[data-language],[data-setting="language"]')) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    const apply = () => {
      if (!button.isConnected) return;
      playing.add(button);
      try { button.click(); } finally { playing.delete(button); }
    };
    if (theme) motion.changeTheme(button,apply); else motion.changeLanguage(apply);
  }, true);
}

function install() {
  if ((alternate && ui === "classic") || !prefs || pick('#serviceTheme,.page-appearance')) return;
  let target;
  const bar = document.createElement('div');
  bar.className = 'page-appearance';
  const switcher = document.createElement('button');
  switcher.className = 'page-tone';
  switcher.type = 'button';
  switcher.setAttribute('role','switch');
  switcher.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="moon" d="M21 13a9 9 0 1 1-10-10 7.6 7.6 0 0 0 10 10Z"/><g class="sun"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></g></svg>';
  bar.append(switcher);
  const movie = window.MovieMemoryPreferences;
  const movieLang = movie && pick('[data-mm-i18n]') && !pick('[data-setting="language"]');
  const language = document.createElement('button');
  if (movieLang) {
    language.className = 'page-locale';
    language.type = 'button';
    bar.append(language);
    language.addEventListener('click', () => {
      const motion = window.TaithaiMotion;
      motion?.finishAppearance();
      const next = movie.get().language === 'th' ? 'en' : 'th';
      const apply = () => movie.update({language:next});
      if (motion) motion.changeLanguage(apply); else apply();
    });
  }
  function reflect() {
    const dark = root.dataset.theme === 'dark';
    switcher.setAttribute('aria-checked', String(dark));
    switcher.setAttribute('aria-label', thai() ? 'โหมดมืด' : 'Dark mode');
    switcher.title = thai() ? (dark ? 'ใช้โหมดสว่าง' : 'ใช้โหมดมืด') : (dark ? 'Light mode' : 'Dark mode');
    if (movieLang) {
      const th = movie.get().language === 'th';
      language.textContent = th ? 'EN' : 'ไทย';
      language.setAttribute('aria-label', th ? 'เปลี่ยนเป็นภาษาอังกฤษ' : 'Switch to Thai');
    }
  }
  switcher.addEventListener('click', () => {
    const motion = window.TaithaiMotion;
    motion?.finishAppearance();
    const theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    const apply = () => {
      const language = root.lang;
      if (alternate) syncAlternate();
      prefs.set({theme});
      if (alternate) syncAlternate();
      // Some apps maintain a language choice separate from the main site.
      if (language && language !== root.lang) root.lang = language;
      reflect();
    };
    if (motion) motion.changeTheme(switcher, apply); else apply();
  });
  if (body.matches('.tt-qr,.tt-shortlink,.tt-gallery,.tt-downloader') || pick('#receiptStatus')) {
    const main = pick('.card,.gallery-main,.site-main');
    if (!main) return;
    target = document.createElement('div');
    target.className = 'page-topline';
    const home = pick('a.portal-exit') || document.createElement('a');
    home.className = 'portal-exit';
    home.href = '/';
    home.textContent = 'Taithai Apps';
    const gear = document.createElement('a');
    gear.href = '/settings/';
    gear.className = 'page-gear';
    gear.setAttribute('aria-label', thai() ? 'ตั้งค่าเว็บไซต์' : 'Site settings');
    gear.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.5"/><path d="M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1Z"/></svg>';
    bar.append(gear);
    target.append(home);
    main.prepend(target);
  } else if (alternate && ui === 'services') {
    target = pick('.header-tools');
  } else if (ui === 'cinema') {
    target = pick('header .nav-actions,header .page-nav,header nav:has(.actions)') || pick('header');
  } else if (body.matches('.tt-chat,.tt-chordly')) {
    target = pick('.site-utility__links');
  } else if (body.matches('.tt-public,.tt-private')) {
    target = pick('.nav-inner,header');
  } else if (ui === 'news') target = pick('.topline');
  else if (ui === 'lab') target = pick('.site-header');
  else if (ui === 'arcade') target = pick('.header-inner');
  if (!target) return;
  if (alternate) new MutationObserver(reflect).observe(root,{attributes:true,attributeFilter:['data-theme','lang']});
  if (target.matches('.site-utility__links')) target.prepend(bar);
  else target.append(bar);
  if (body.matches(".tt-chat")) body.style.setProperty("--tt-utility-height", target.closest("nav").getBoundingClientRect().height + "px");
  reflect();
  window.addEventListener('taithai:preferences',reflect);
  window.addEventListener('movie-memory:preferences',reflect);
}
if (body.matches('.tt-chat,.tt-chordly') && !pick('.site-utility__links')) {
  const wait = new MutationObserver(() => {
    if (pick('.site-utility__links')) { wait.disconnect(); install(); }
  });
  wait.observe(body,{childList:true});
} else install();
