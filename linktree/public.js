import { isValidUsername, loadPublicProfile } from './store.js';
import { element, renderProfile } from './view.js';
import { clearProfileOptics } from './optical-glass.js';

const target = document.querySelector('#public-profile');
const username = window.location.pathname.match(/^\/linktree\/([^/]+)\/?$/)?.[1] || '';
function showStatus(title, copy, canRetry = false) {
  clearProfileOptics(target);
  const status = element('div', 'public-state');
  const back = element('a', 'button button-quiet', 'ไปที่ Linktree Studio');
  back.href = '/linktree/';
  status.append(element('h1', '', title), element('p', '', copy));
  if (canRetry) {
    const retry = element('button', 'button button-bright', 'ลองอีกครั้ง');
    retry.type = 'button';
    retry.addEventListener('click', load);
    status.append(retry);
  }
  status.append(back);
  target.replaceChildren(status);
}

async function load() {
  target.setAttribute('aria-busy', 'true');
  try {
    const profile = isValidUsername(username) ? await loadPublicProfile(username) : null;
    if (!profile) {
      showStatus('ไม่พบโปรไฟล์', 'ตรวจสอบชื่อผู้ใช้และเปิดลิงก์อีกครั้ง');
      return;
    }
    document.title = profile.displayName + ' · Taithai Linktree';
    document.querySelector('meta[name="theme-color"]').content = profile.textTone === 'light' ? '#1d2228' : '#f7f5f1';
    renderProfile(target, profile);
    target.removeAttribute('aria-live');
  } catch {
    showStatus('เปิดโปรไฟล์ไม่ได้', 'ตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง', true);
  } finally {
    target.removeAttribute('aria-busy');
  }
}

void load();
