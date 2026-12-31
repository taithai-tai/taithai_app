import { subscribeAuth, refreshOwnerAppSession } from '/firebase-auth.js';
import { isAppOwner } from '/assets/site-owner-session.js';
import { clock, subtitleText, resumeKey, saveTime, savedTime } from './media.js';

const $ = id => document.getElementById(id);
const main = document.querySelector('main');
const video = $('film');
const api = '/api/taiflix/';
const language = () => document.documentElement.lang === 'th';
const t = (th,en) => language() ? th : en;
const title = item => item.name.replace(/\.[^.]+$/, '') || item.name;
const messages = {
  invalid: ['เลือกไฟล์ MP4, M4V, MOV หรือ WebM ที่มีข้อมูล', 'Select a non-empty MP4, M4V, MOV or WebM file.'],
  format: ['เล่นไฟล์นี้ไม่ได้ ลองใช้ MP4 ที่เป็น H.264 หรือเลือกเรื่องอื่น', 'Cannot play this video. Try H.264 MP4 or select another film.'],
  sub: ['เพิ่มซับแล้ว ปิดหรือเปิดได้ในเครื่องเล่น', 'Subtitles added. Toggle them in the player.'],
  badSub: ['เปิดซับไม่ได้ เลือก SRT หรือ VTT แบบ UTF-8 ขนาดไม่เกิน 5 MB', 'Choose a valid UTF-8 SRT or VTT file up to 5 MB.'],
  offline: ['เปิดคลังออนไลน์ไม่ได้ ยังเลือกหนังจากเครื่องได้', 'Library unavailable. You can still open device files.'],
  duplicate: ['ไฟล์นี้อยู่ในคิวแล้ว', 'Already in your queue.'],
  locked: ['กรุณายืนยันบัญชีเจ้าของเพื่อดูหนัง', 'Verify the owner account to watch.'],
  checkFailed: ['ตรวจสอบบัญชีไม่ได้ในขณะนี้', 'Account verification unavailable.'],
};
let owner = null, dead = false, generation = 0, playback = 0, libraryLoaded = false;
let queue = [], library = [], current = null, objectUrl = '', subUrl = '', message = '';
let lastSave = 0, pending = false, queueGeneration = 0;
const notice = key => { message = key; $('notice').textContent = key ? t(...messages[key]) : ''; };
function translate() {
  document.querySelectorAll('[data-en]').forEach(el => {
    el.dataset.th ??= el.textContent;
    el.textContent = language() ? el.dataset.th : el.dataset.en;
  });
  $('lang').setAttribute('aria-label', t('เปลี่ยนเป็นภาษาอังกฤษ','Switch to Thai'));
  $('find').placeholder = t('ค้นหาในคิว','Search queue');
  $('find').setAttribute('aria-label',$('find').placeholder);
  if (!$('cloud').hidden) $('cloud').textContent = t(...messages.offline);
  if (dead) $('checking').textContent = t(...messages[message]);
  else { notice(message); render(); }
}
$('lang').onclick = () => window.TaithaiPreferences.set({ language: language() ? 'en' : 'th' });
window.addEventListener('taithai:preferences',translate);

function save() {
  if (current && video.readyState >= 1 && !video.error)
    saveTime(current.key, video.currentTime, video.duration, video.ended);
}
function releaseSub() {
  video.querySelector('track')?.remove();
  if (subUrl) URL.revokeObjectURL(subUrl);
  subUrl = '';
}
function release() {
  ++playback;
  save();
  current = null;
  video.pause();
  video.onloadedmetadata = video.onerror = null;
  video.removeAttribute('src');
  releaseSub();
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = '';
  video.load();
  $('title').textContent = $('position').textContent = '';
  $('captions').value = '';
}
function closeQueue() {
  ++queueGeneration;
  release();
  queue = [];
  $('files').value = $('find').value = '';
  notice('');
  render();
}
function lock(reason = 'locked') {
  if (dead) return;
  dead = true;
  generation++;
  main.hidden = true;
  owner = null;
  libraryLoaded = false;
  library = [];
  closeQueue();
  message = reason;
  $('checking').removeAttribute('data-en');
  $('checking').textContent = t(...messages[reason]);
  $('gate').hidden = false;
}
function createRow(item, index, online) {
  const row = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.number = String(index + 1).padStart(2,'0');
  const label = document.createElement('span');
  label.textContent = title(item);
  const hint = document.createElement('small');
  const when = savedTime(item.key);
  const playing = current?.key === item.key;
  const origin = item.file ? t('ในเครื่อง','Device') : t('ออนไลน์','Online');
  hint.textContent = (playing ? t('กำลังเลือก','Selected') : when ? t('ดูต่อ ','Resume ') + clock(when) : origin)
    + ' · ' + item.name.split('.').pop().toUpperCase() + ' · ' + Math.max(0.1,Math.round(item.size / 104857.6) / 10) + ' MB';
  label.append(hint);
  if (playing) button.setAttribute('aria-current','true');
  button.append(label);
  button.onclick = () => {
    if (!owner || dead) return;
    if (online && !queue.some(x => x.key === item.key)) queue.push(item);
    choose(queue.find(x => x.key === item.key),true);
    if (!dead) video.scrollIntoView({block:'nearest'});
  };
  row.append(button);
  return row;
}
function render() {
  const i = queue.indexOf(current);
  $('empty').hidden = Boolean(current);
  $('theater').hidden = !current;
  $('playlist').hidden = !queue.length;
  $('shelf').hidden = !libraryLoaded;
  $('noCloud').hidden = Boolean(library.length);
  $('next').disabled = i < 0 || i === queue.length - 1;
  $('count').textContent = queue.length ? '('+queue.length+')' : '';
  $('find').hidden = queue.length < 5;
  const search = $('find').value.toLowerCase().trim();
  $('list').replaceChildren(...queue.flatMap((item,index) =>
    item.name.toLowerCase().includes(search) ? [createRow(item,index,false)] : []));
  $('nothing').hidden = !queue.length || Boolean($('list').childElementCount);
  $('library').replaceChildren(...library.map((item,index) => createRow(item,index,true)));
  if (current) {
    $('title').textContent = title(current);
    $('position').textContent = t('เรื่องที่ ','FILM ') + (i+1) + ' / ' + queue.length;
  }
}
function choose(item, play) {
  if (dead || !owner || !item) return;
  if (current?.key === item.key && !video.error) {
    if (play) video.play().catch(() => {});
    return;
  }
  release();
  const epoch = playback;
  current = item;
  lastSave = 0;
  notice('');
  render();
  video.onloadedmetadata = () => {
    if (epoch !== playback) return;
    const when = savedTime(item.key);
    if (when && when < video.duration) video.currentTime = when;
    video.playbackRate = Number($('speed').value);
  };
  video.onerror = () => {
    if (epoch !== playback) return;
    notice('format');
    if (!item.file) void check();
  };
  if (item.file) objectUrl = URL.createObjectURL(item.file);
  video.src = objectUrl || api + '?file=' + encodeURIComponent(item.id);
  if (play) video.play().catch(() => { /* Native controls remain available if autoplay is blocked. */ });
}
async function add(files) {
  const session = owner, epoch = queueGeneration;
  if (dead || !session) return;
  const valid = files.filter(f => f.size > 0 && /\.(mp4|webm|mov|m4v)$/i.test(f.name));
  if (!valid.length) return notice('invalid');
  const items = await Promise.all(valid.map(async file => {
    const item = { file, name: file.name, size: file.size };
    item.key = await resumeKey(session.uid,item);
    return item;
  }));
  if (dead || session.uid !== owner?.uid || epoch !== queueGeneration) return;
  const before = queue.length;
  for (const item of items) if (!queue.some(x => x.key === item.key)) queue.push(item);
  $('find').value = '';
  if (!current) choose(queue[0], true);
  else { notice(before === queue.length ? 'duplicate' : ''); render(); }
  if (valid.length !== files.length) notice('invalid');
}
document.querySelectorAll('.add').forEach(button => button.onclick = () => {
  if (!dead && owner) $('files').click();
});
$('files').onchange = e => {
  const files = Array.from(e.target.files);
  e.target.value = '';
  void add(files);
};
document.addEventListener('dragover',e => { e.preventDefault(); if (owner) main.classList.add('drag'); });
document.addEventListener('dragleave',e => { if (!e.relatedTarget) main.classList.remove('drag'); });
document.addEventListener('drop',e => {
  e.preventDefault();
  main.classList.remove('drag');
  if (owner) void add(Array.from(e.dataTransfer.files));
});
$('find').oninput = render;
$('clear').onclick = closeQueue;
$('next').onclick = () => choose(queue[queue.indexOf(current) + 1],true);
$('speed').onchange = () => { video.playbackRate = Number($('speed').value); };
function seek(amount) {
  if (current && Number.isFinite(video.duration)) video.currentTime = Math.max(0, Math.min(video.currentTime + amount, video.duration));
}
$('back').onclick = () => seek(-10);
$('ahead').onclick = () => seek(10);
$('restart').onclick = () => { if (current) { video.currentTime = 0; save(); } };
$('subs').onclick = () => { if (current) $('captions').click(); };
$('captions').onchange = async e => {
  const [file] = e.target.files;
  e.target.value = '';
  if (!current || !file) return;
  const epoch = playback;
  try {
    if (!/\.(srt|vtt)$/i.test(file.name) || file.size > 5 * 1024 * 1024) throw Error();
    const text = subtitleText(await file.text());
    if (epoch !== playback || dead) return;
    releaseSub();
    subUrl = URL.createObjectURL(new Blob([text],{type:'text/vtt'}));
    const track = document.createElement('track');
    track.kind = 'subtitles'; track.label = t('ซับของฉัน','My subtitles'); track.srclang = 'und';
    track.src = subUrl; track.default = true;
    track.onload = () => { if (track.isConnected) notice('sub'); };
    track.onerror = () => { if (track.isConnected) notice('badSub'); };
    video.append(track); track.track.mode = 'showing';
  } catch { if (epoch === playback) notice('badSub'); }
};
video.addEventListener('timeupdate', () => {
  if (Date.now() - lastSave > 5000) { save(); lastSave = Date.now(); }
});
for (const event of ['pause','ended','seeked']) video.addEventListener(event,save);
document.addEventListener('keydown',e => {
  if (!current || e.altKey || e.metaKey || e.ctrlKey || e.target.closest('input,select,textarea,button,a,[contenteditable]')) return;
  if (e.key.toLowerCase() === 'j') seek(-10);
  if (e.key.toLowerCase() === 'l') seek(10);
  if (e.key.toLowerCase() === 'k') video.paused ? video.play().catch(()=>{}) : video.pause();
});

async function check(user = owner) {
  if (dead) return;
  if (!isAppOwner(user) || (owner && owner.uid !== user.uid)) return lock();
  if (pending) return;
  pending = true;
  const epoch = ++generation;
  try {
    if (!await refreshOwnerAppSession(user)) return lock();
    if (dead || epoch !== generation) return;
    const opts = { credentials:'same-origin', cache:'no-store', signal:AbortSignal.timeout(15000) };
    const response = await fetch(api,{ ...opts, method:'HEAD' });
    if (dead || epoch !== generation) return;
    if (response.status !== 204) return lock(response.status === 403 ? 'locked' : 'checkFailed');
    if (owner) return;
    owner = user;
    $('gate').hidden = true;
    main.hidden = false;
    try {
      const list = await fetch(api,{ ...opts });
      if (list.status === 403) return lock();
      if (!list.ok) throw Error();
      const { active, items } = await list.json();
      const rows = await Promise.all(items.map(async item => ({...item, key:await resumeKey(user.uid,item)})));
      if (dead || epoch !== generation) return;
      library = rows;
      libraryLoaded = active;
      render();
    } catch {
      if (!dead) { $('cloud').hidden = false; $('cloud').textContent = t(...messages.offline); }
    }
  } catch { lock('checkFailed'); }
  finally { pending = false; }
}
translate();
subscribeAuth(user => { void check(user); });
window.setInterval(() => { if (owner) void check(); }, 90000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) save();
  else if (owner) void check();
});
window.addEventListener('pagehide',() => lock());
window.addEventListener('pageshow',e => { if (e.persisted) window.location.reload(); });
