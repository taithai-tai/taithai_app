import { t } from './preferences.js';
import { isValidUsername, loadPublicProfile } from './store.js';
import { element, prependIcon, renderProfile } from './view.js';
import { clearProfileOptics } from './optical-glass.js';

const target = document.querySelector('#public-profile');
const username = window.location.pathname.match(/^\/linktree\/([^/]+)\/?$/)?.[1] || '';
let visibleProfile;
let visibleStatus;
function showStatus(title, copy, canRetry = false) {
  visibleStatus = [title, copy, canRetry];
  clearProfileOptics(target);
  const status = element('div', 'public-state');
  const back = element('a', 'button button-quiet', t('ไปที่ Linktree Studio', 'Open Linktree Studio'));
  prependIcon(back, 'link');
  back.href = '/linktree/';
  status.append(element('h1', '', t(...title)), element('p', '', t(...copy)));
  if (canRetry) {
    const retry = element('button', 'button button-bright', t('ลองอีกครั้ง', 'Retry'));
    prependIcon(retry, 'reload');
    retry.type = 'button';
    retry.addEventListener('click', load);
    status.append(retry);
  }
  status.append(back);
  target.replaceChildren(status);
}

async function load() {
  if (target.getAttribute('aria-busy') === 'true') return;
  target.setAttribute('aria-busy', 'true');
  const retry = target.querySelector('button');
  if (retry) {
    retry.disabled = true;
    retry.textContent = t('กำลังโหลด…', 'Loading…');
  }
  try {
    const seed = target.querySelector('#published-profile-data');
    const profile = seed ? JSON.parse(seed.textContent) : isValidUsername(username) ? await loadPublicProfile(username) : null;
    if (profile?.published && profile.redirectedFrom === username && profile.username !== username && isValidUsername(profile.username)) {
      window.location.replace('/linktree/' + encodeURIComponent(profile.username) + '/');
      return;
    }
    if (!profile) {
      showStatus(['ไม่พบโปรไฟล์', 'Profile not found'], ['ตรวจสอบชื่อผู้ใช้และเปิดลิงก์อีกครั้ง', 'Check the username and try the link again']);
      return;
    }
    document.title = profile.displayName + ' · Taithai Linktree';
    visibleProfile = profile;
    renderVisitorProfile();
    target.removeAttribute('aria-live');
  } catch (error) {
    const copy = error?.code === 'PROFILE_SERVICE_UNAVAILABLE'
      ? ['ระบบโปรไฟล์ยังไม่พร้อมใช้งาน กรุณาลองอีกครั้งภายหลัง', 'The profile service is temporarily unavailable. Please try again later.']
      : ['ตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง', 'Check your connection and try again'];
    showStatus(['เปิดโปรไฟล์ไม่ได้', 'Profile unavailable'], copy, true);
  } finally {
    target.removeAttribute('aria-busy');
  }
}

void load();

function renderVisitorProfile() {
  renderProfile(target, visibleProfile);
}

window.addEventListener('linktree:appearance', () => {
  if (visibleProfile) renderVisitorProfile();
  else if (visibleStatus) showStatus(...visibleStatus);
});
