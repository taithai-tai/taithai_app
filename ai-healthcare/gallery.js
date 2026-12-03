import { auth, loginWithGoogle, logout, subscribeAuth } from '../firebase-auth.js';
import { callBackend } from '../assets/taithai-backend.js';
const list = document.querySelector('#history-list');
const status = document.querySelector('#history-status');
const more = document.querySelector('#history-more');
const login = document.querySelector('#gallery-login');
const loginStatus = document.querySelector('#login-status');
const logoutButton = document.querySelector('#gallery-logout');
const account = document.querySelector('#gallery-account');
const pageSize = 6;
let cursor;
let requestId = 0;

export function galleryUser() {
  return auth.currentUser;
}

export async function saveImage(image, imageId) {
  const user = galleryUser();
  if (!user) throw new Error('ลงชื่อเข้าใช้ ก่อนบันทึกรูป');
  await callBackend('taithai_health_save',{image_id:imageId,jpeg:image},await user.getIdToken());
}

export function mountGallery(onReuse, onAccountChange) {
  async function load(reset = false) {
    const uid = galleryUser()?.uid;
    if (!uid) return;
    const id = ++requestId;
    more.disabled = true;
    status.textContent = 'กำลังโหลดประวัติรูป…';
    try {
      const page = await callBackend('taithai_health_list', {page_size:pageSize,
        before_time:reset ? null : cursor?.createdAt || null, before_id:reset ? '' : cursor?.id || ''
      },await galleryUser().getIdToken());
      if (id !== requestId || galleryUser()?.uid !== uid) return;
      if (reset) list.replaceChildren();
      for (const item of page) {
        const { image, createdAt } = item;
        if (typeof image !== 'string' || !image.startsWith('data:image/jpeg;base64,/9j/')) continue;
        const card = document.createElement('article');
        card.className = 'history-entry';
        const date = document.createElement('time');
        date.textContent = new Date(createdAt).toLocaleString('th-TH');
        const thumbnail = new Image();
        thumbnail.alt = 'รูปในประวัติส่วนตัว';
        thumbnail.loading = 'lazy';
        thumbnail.src = image;
        const actions = document.createElement('div');
        actions.className = 'history-actions';
        const reuse = document.createElement('button');
        reuse.textContent = 'ใช้รูปนี้ถาม AI';
        reuse.onclick = () => { if (galleryUser()?.uid === uid) onReuse(image); };
        actions.append(reuse);
        if (uid === galleryUser()?.uid) {
          const remove = document.createElement('button');
          remove.textContent = 'ลบรูปของฉัน';
          remove.onclick = async () => {
            if (!window.confirm('ลบรูปนี้ออกจากประวัติ?')) return;
            try {
              await callBackend('taithai_health_delete',{image_id:item.id},await galleryUser().getIdToken());
              card.remove();
              if (!list.children.length) status.textContent = 'ยังไม่มีรูปในหน้านี้';
            } catch {
              status.textContent = 'ลบรูปไม่สำเร็จ กรุณาลองใหม่';
            }
          };
          actions.append(remove);
        }
        card.append(date, thumbnail, actions);
        list.append(card);
      }
      cursor = page.at(-1) ?? cursor;
      more.hidden = page.length < pageSize;
      status.textContent = list.children.length ? '' : 'ยังไม่มีรูปในประวัติ';
    } catch {
      if (id === requestId) status.textContent = 'โหลดประวัติไม่ได้ กรุณาลองรีเฟรชหน้า';
    } finally {
      if (id === requestId) more.disabled = false;
    }
  }

  login.onclick = async () => {
    try {
      await loginWithGoogle();
    } catch {
      loginStatus.textContent = 'เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่';
    }
  };
  logoutButton.onclick = async () => {
    try {
      await logout();
    } catch {
      loginStatus.textContent = 'ออกจากระบบไม่สำเร็จ กรุณาลองใหม่';
    }
  };
  let activeUid = null;
  subscribeAuth((user) => {
    requestId++;
    const uid = user?.uid ?? null;
    if (activeUid !== null && activeUid !== uid) onAccountChange();
    activeUid = uid;
    cursor = undefined;
    list.replaceChildren();
    more.hidden = true;
    loginStatus.textContent = '';
    login.hidden = Boolean(user);
    logoutButton.hidden = !user;
    account.textContent = user?.email ?? '';
    status.textContent = user ? '' : 'เข้าสู่ระบบเพื่อดูประวัติรูปของคุณ';
    if (user) void load(true);
  });
  more.onclick = () => load();
  return () => load(true);
}
