(() => {
  const api = window.MovieMemoryPreferences;
  if (!api) return;

  const toast = document.getElementById('settingsToast');
  let toastTimer = null;

  function showToast(key) {
    clearTimeout(toastTimer);
    toast.textContent = api.t(api.canPersist?.() === false && ['settings.saved', 'settings.resetDone'].includes(key) ? 'settings.sessionOnly' : key);
    toast.classList.add('show');
    toastTimer = setTimeout(() => toast.classList.remove('show'), 1800);
  }

  function sync(prefs = api.get()) {
    document.querySelectorAll('[data-setting][data-value]').forEach(button => {
      button.setAttribute('aria-pressed', String(prefs[button.dataset.setting] === button.dataset.value));
    });
    const remember = document.getElementById('rememberFiltersSwitch');
    remember.setAttribute('aria-checked', String(prefs.rememberFilters));
    api.translateDOM(document);
  }

  document.querySelectorAll('[data-setting][data-value]').forEach(button => {
    button.addEventListener('click', () => {
      const motion = window.TaithaiMotion;
      motion?.finishAppearance();
      const {setting, value} = button.dataset;
      const apply = () => {
        sync(api.update({[setting]:value}));
        showToast('settings.saved');
      };
      if (motion && setting === 'language' && value !== api.get().language) motion.changeLanguage(apply);
      else apply();
    });
  });

  document.getElementById('rememberFiltersSwitch').addEventListener('click', event => {
    const enabled = event.currentTarget.getAttribute('aria-checked') !== 'true';
    const prefs = api.update({ rememberFilters: enabled });
    sync(prefs);
    showToast('settings.saved');
  });

  document.getElementById('resetFiltersBtn').addEventListener('click', () => {
    try {
      localStorage.removeItem('mm_filter_settings_v1');
      showToast('settings.filtersReset');
    } catch { showToast('settings.filtersFailed'); }
  });

  document.getElementById('resetPreferencesBtn').addEventListener('click', () => {
    window.TaithaiMotion?.finishAppearance();
    const prefs = api.reset();
    sync(prefs);
    showToast('settings.resetDone');
  });

  window.addEventListener('movie-memory:preferences', event => sync(event.detail));
  sync();
})();
