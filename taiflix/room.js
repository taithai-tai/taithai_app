import { auth, subscribeAuth, refreshOwnerAppSession } from '/firebase-auth.js';
import { getBackendClient } from '/assets/taithai-auth.js';
import { isAppOwner } from '/assets/site-owner-session.js';
import { clock, resumeKey, saveTime, savedTime } from './media.js';
import { installTracks } from './tracks.js';
import { incomingFilm, driveShelf, driveLink, newFilm, matchCopy, sameRuntime, posterCode, posterURL } from './drive.js';

let incoming = incomingFilm(location.hash);
if (location.hash.startsWith('#drive=')) history.replaceState(null,'',location.pathname);
const $ = id => document.getElementById(id);
const main = document.querySelector('main');
const video = $('film');
const api = '/api/taiflix/';
const language = () => document.documentElement.lang === 'th';
const t = (th,en) => language() ? th : en;
const title = item => item.drive ? item.name : item.name.replace(/\.(mp4|webm|mov|m4v)$/i,'') || item.name;
const messages = {
  posterSaved:['บันทึกโปสเตอร์แล้ว','Poster saved.'],
  saved:['เพิ่มเข้าคลังแล้ว เปิดได้จากอุปกรณ์ที่ใช้บัญชีเดียวกัน','Saved to your library for devices signed in to this account.'],
  removed:['นำลิงก์ออกจากคลังแล้ว ไฟล์ยังอยู่ใน Drive','Link removed. The original is still in Drive.'],
  private:['ยังเชื่อมคลังส่วนตัวไม่ได้ ลองโหลดหน้าอีกครั้ง','Private library unavailable. Reload to try again.'],
  badLink:['กรอกชื่อและใช้ลิงก์วิดีโอจาก drive.google.com','Enter a title and a drive.google.com video link.'],
  reload:['คลังมีการเปลี่ยนแปลง กรุณาโหลดหน้าอีกครั้ง','Your library changed. Please reload.'],
  full:['พื้นที่เก็บลิงก์เต็ม ลองย่อชื่อหรือนำลิงก์ที่ไม่ใช้ออก','Link storage full. Shorten the title or remove a link.'],
  failed:['ยังยืนยันการบันทึกไม่ได้ กรุณาโหลดหน้าใหม่เพื่อตรวจสอบ','Unable to verify this change. Reload to check.'],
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
let queue = [], library = [], current = null, objectUrl = '', message = '';
let lastSave = 0, pending = false, queueGeneration = 0;
const notice = key => { message = key; $('notice').textContent = key ? t(...messages[key]) : ''; };
let synced=null, highlight=null, storageRows=[], updating=false;
const tracks=installTracks({video,button:$('tracks'),language,notice});
const stillOwner = uid => !dead && owner?.uid === uid && auth.currentUser?.uid === uid && isAppOwner(auth.currentUser);
function info(item) {
  const parts = [item.drive ? 'Google Drive' : item.file ? t('ในเครื่อง','Device') : t('คลังออนไลน์','Online')];
  if (item.seconds) parts.push(clock(item.seconds));
  if (item.size) parts.push(item.size>=1e9 ? (item.size/1e9).toFixed(2)+' GB' : Math.max(0.1,Math.round(item.size/1e5)/10)+' MB');
  const when = !item.drive && savedTime(item.key);
  if (when) parts.push(t('ดูต่อ ','Resume ')+clock(when));
  return parts.join('   ·   ');
}
function keyed(entry) { return {...entry,key:'drive:'+entry.id}; }
function listed(film) { return film && library.some(row=>row.key===film.key); }
function combine() {
  library=[...(synced?.rows() || []).map(keyed),...storageRows];
  if (incoming && listed(keyed(incoming))) incoming=null;
  highlight=(incoming && keyed(incoming)) || library[0] || queue[0] || null;
}
function translate() {
  document.querySelectorAll('[data-en]').forEach(el => {
    el.dataset.th ??= el.textContent;
    el.textContent = language() ? el.dataset.th : el.dataset.en;
  });
  $('lang').setAttribute('aria-label', t('เปลี่ยนเป็นภาษาอังกฤษ','Switch to Thai'));
  $('find').placeholder = t('ค้นหาหนัง','Search films');
  $('find').setAttribute('aria-label',$('find').placeholder);
  if (!$('cloud').hidden) $('cloud').textContent = t(...messages.offline);
  $('cancel').setAttribute('aria-label',t('ปิด','Close'));
  tracks.refresh();
  if (dead) $('checking').textContent = t(...messages[message]);
  else { notice(message); render(); }
}
$('lang').onclick = () => window.TaithaiPreferences.set({ language: language() ? 'en' : 'th' });
window.addEventListener('taithai:preferences',translate);

function save() {
  if (current && !current.drive && video.readyState >= 1 && !video.error)
    saveTime(current.key, video.currentTime, video.duration, video.ended);
}
function release() {
  ++playback;
  save();
  current = null;
  video.pause();
  video.onloadedmetadata = video.onerror = null;
  video.removeAttribute('src');
  tracks.reset();
  $('viewer').replaceChildren();
  $('openDrive').removeAttribute('href');
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = '';
  video.load();
  $('title').textContent = $('position').textContent = '';

}
function closeQueue() {
  ++queueGeneration;
  release();
  queue = [];
  combine();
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
  library = []; storageRows=[]; synced=null; incoming=highlight=null;
  $('tabs').hidden = true;
  $('dialog').close();
  $('url').value=$('filmName').value=$('explain').textContent=$('modalTitle').textContent='';
  $('confirm').onclick=$('unlink').onclick=$('artwork').onclick=null;
  $('posterUrl').value='';
  $('previewBox').replaceChildren();
  closeQueue();
  message = reason;
  $('checking').removeAttribute('data-en');
  $('checking').textContent = t(...messages[reason]);
  $('gate').hidden = false;
}

function paired(item) {
  return item?.drive && queue.find(row=>row.copyOf===item.id);
}
function playItem(item) {
  if (!owner || dead || !item) return;
  item=paired(item) || item;
  if (!queue.some(x=>x.key===item.key)) queue.push(item);
  choose(queue.find(x=>x.key===item.key),true);
  window.scrollTo({top:0});
}
function placePoster(host,film,feature=false) {
  const url=posterURL(film?.poster);
  const old=host.querySelector('img');
  if (url && old?.src===url) return;
  old?.remove();
  if (feature) host.hidden=true;
  if (!url) return;
  const img=new Image();
  img.decoding='async';
  img.referrerPolicy='no-referrer';
  img.alt='';
  img.onload=()=>{
    if (!img.isConnected || dead) return;
    if (feature) host.hidden=false;
    else host.classList.add('illustrated');
  };
  img.onerror=()=>img.remove();
  img.src=url;
  host.prepend(img);
}
function createRow(item,index) {
  const row = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.className='card';
  const art = document.createElement('div');
  art.className='cover';
  const source = document.createElement('small');
  source.textContent = item.drive ? 'DRIVE' : item.file ? t('ในเครื่อง','LOCAL') : 'CLOUD';
  const icon = $('watch').querySelector('svg').cloneNode(true);
  art.append(source,icon);
  if (posterURL(item.poster)) {
    row.classList.add('posterRow');
    placePoster(art,item);
  }
  const label = document.createElement('strong');
  label.textContent = title(item);
  const hint=document.createElement('small');
  hint.textContent = info(item);
  if (posterURL(item.poster)) {
    const year=/\s+\(((?:19|20)\d\d)\)$/.exec(title(item));
    if (year) label.textContent=title(item).slice(0,year.index);
    hint.textContent=[year?.[1],item.seconds ? clock(item.seconds) : 'Google Drive'].filter(Boolean).join(' · ');
  }
  if (current?.key === item.key || (item.drive && current?.copyOf===item.id)) button.setAttribute('aria-current','true');
  button.append(art,label,hint);
  button.onclick = () => playItem(item);
  row.append(button);
  if (item.drive) {
    const detail=document.createElement('button');
    detail.className='details'; detail.type='button'; detail.textContent='•••';
    detail.setAttribute('aria-label',t('รายละเอียด ','Details ')+title(item));
    detail.onclick=()=>show('details',item);
    row.append(detail);
  }
  return row;
}
function render() {
  const i = queue.indexOf(current), drive=!!current?.drive;
  if (current) $('home').removeAttribute('aria-current'); else $('home').setAttribute('aria-current','page');
  $('empty').hidden = Boolean(current);
  $('theater').hidden = !current;
  $('playlist').hidden = !queue.length;
  $('shelf').hidden = !libraryLoaded && !library.length && $('find').hidden;
  $('noCloud').hidden = Boolean(library.length) || !$('find').hidden || Boolean(incoming);
  if (incoming && !library.length && $('find').hidden) $('shelf').hidden=true;
  $('next').hidden = i<0 || i>=queue.length-1;
  $('count').textContent = queue.length ? '('+queue.length+')' : '';
  const search=$('find').value.trim().toLowerCase();
  for (const [id,rows] of [['list',queue],['library',library]]) {
    $(id).replaceChildren(...rows.filter(x=>x.name.toLowerCase().includes(search)).map(createRow));
  }
  $('nothing').hidden = !search || Boolean($('list').childElementCount || $('library').childElementCount);
  placePoster($('featurePoster'),highlight,true);
  $('featurePoster').setAttribute('aria-label',highlight ? t('เล่น ','Play ')+title(highlight) : '');
  const year=highlight && /\s+\(((?:19|20)\d\d)\)$/.exec(title(highlight));
  $('feature').textContent= highlight ? (year ? title(highlight).slice(0,year.index) : title(highlight)) : t('โรงหนังของคุณ','Your cinema');
  $('category').textContent= highlight ? t('หนังของฉัน','MY MOVIES') : 'TAIFLIX  /  CINEMA';
  const copy=paired(highlight);
  $('meta').textContent= highlight ? (year?year[1]+'   ·   ':'')+info(copy || highlight) : t('ดูหนังจาก Google Drive หรือเลือกวิดีโอในเครื่อง','Watch from Google Drive or play a device file.');
  $('watch').querySelector('span').textContent=highlight ? ((copy || !highlight.drive) && savedTime((copy || highlight).key) ? t('ดูต่อ','Resume') : t('เล่นเลย','Play')) : t('เพิ่มจาก Drive','Add from Drive');
  const canPin=highlight?.drive && !listed(highlight);
  $('pin').hidden=!canPin;
  $('pin').disabled=!libraryLoaded;
  $('keep').disabled=!libraryLoaded;
  $('local').hidden=Boolean(highlight);
  $('playCopy').hidden=!highlight?.drive || !!copy;
  $('toStream').hidden=!current?.copyOf;
  $('more').hidden=!highlight || !!canPin;
  $('hint').hidden=!canPin;
  $('hint').textContent=canPin ? t('บันทึกเพื่อให้เรื่องนี้แสดงบนอุปกรณ์อื่นด้วย','Save once to see this title across devices.') : '';
  video.hidden=$('controls').hidden=drive;
  $('viewer').hidden=$('remote').hidden=$('help').hidden=!drive;
  $('keep').hidden=!drive || listed(current);
  if (current) {
    $('title').textContent=title(current);
    $('position').textContent=(drive ? 'Google Drive   ·   ' : current.file ? t('ไฟล์ในเครื่อง   ·   ','On device   ·   ') : '') + t('เรื่องที่ ','FILM ') + (i+1) + ' / ' + queue.length;
  }
}
function choose(item, play) {
  if (dead || !owner || !item) return;
  if (current?.key === item.key && !video.error) {
    if (item.drive) return;
    if (play) video.play().catch(() => {});
    return;
  }
  release();
  const epoch = playback;
  current = item;
  lastSave = 0;
  notice('');
  render();
  if (item.drive) {
    const viewer=document.createElement('iframe');
    viewer.title=title(item);
    viewer.referrerPolicy='no-referrer';
    viewer.allow='fullscreen; encrypted-media; picture-in-picture';
    viewer.src=driveLink(item,true);
    $('openDrive').href=driveLink(item);
    $('viewer').replaceChildren(viewer);
    return;
  }
  video.onloadedmetadata = () => {
    if (epoch !== playback) return;
    if (item.match) {
      const match=item.match;
      delete item.match;
      if (sameRuntime(match,video.duration) && listed(match)) {
        item.copyOf=match.id;
        item.seconds=video.duration;
        item.poster=match.poster;
        queue=queue.filter(x=>!x.drive || x.id!==match.id);
        render();
      }
    }
    tracks.refresh();
    const when = savedTime(item.key);
    if (when && when < video.duration) video.currentTime = when;
    video.playbackRate = Number($('speed').value);
  };
  video.onerror = () => {
    if (epoch !== playback) return;
    notice('format');
    if (!item.file) void check();
    else if(item.copyOf) {delete item.copyOf;delete item.poster;render();}
  };
  if (item.file) objectUrl = URL.createObjectURL(item.file);
  video.src = objectUrl || api + '?file=' + encodeURIComponent(item.id);
  if (play) video.play().catch(() => { /* Native controls remain available if autoplay is blocked. */ });
}

let sidecar=false;
async function add(files,external=false) {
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
  for (const item of items) {
    const match=matchCopy(item.file,library);
    const row=queue.find(x=>x.key===item.key);
    if (match) {
      for (const old of queue) if (old.copyOf===match.id && old.key!==item.key) {
        delete old.copyOf;delete old.poster;
      }
      item.match=match;
    }
    if (!row) queue.push(item);
    else if (row!==current || video.error) Object.assign(row,item);
  }
  $('find').value = '';
  combine();
  if (external) {
    choose(queue.find(row=>row.key===items[0].key),false);
    $('tracks').click();
  }
  else if (!current || current.drive || video.error) {choose(queue.find(row=>row.key===items[0].key), true); window.scrollTo({top:0});}
  else { notice(before === queue.length ? 'duplicate' : ''); render(); }
  if (valid.length !== files.length) notice('invalid');
}
document.querySelectorAll('.add').forEach(button => button.onclick = () => {
  if (!dead && owner) { sidecar=false; $('files').click(); }
});
$('files').onchange = e => {
  const files = Array.from(e.target.files);
  e.target.value = '';
  if (files.length) void add(files,sidecar);
  sidecar=false;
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


function goHome() {
  release();
  $('find').hidden=true; $('find').value='';
  notice(''); combine(); render();
  window.scrollTo({top:0});
}
window.addEventListener('hashchange',()=>{
  if (!location.hash.startsWith('#drive=')) return;
  const candidate=incomingFilm(location.hash);
  history.replaceState(null,'',location.pathname);
  if (!dead && candidate) {
    incoming=candidate;
    if (owner) {if (dlg.open && !updating) dlg.close();goHome();}
  }
});
$('home').onclick=$('return').onclick=goHome;
$('browse').onclick=()=>{
  $('find').hidden=true; $('find').value=''; render();
  ($('shelf').hidden ? document.querySelector('.sources') : $('shelf')).scrollIntoView({block:'start'});
};
$('search').onclick=()=>{
  $('find').hidden=false; render();
  $('shelf').scrollIntoView({block:'start'}); $('find').focus({preventScroll:true});
};
$('watch').onclick=()=>highlight ? playItem(highlight) : show('add');
$('featurePoster').onclick=()=>playItem(highlight);
$('more').onclick=()=>show('details',highlight);
$('pin').onclick=()=>show('save',highlight);
$('keep').onclick=()=>show('save',current);
$('retry').onclick=()=>{
  if (!current?.drive || dead) return;
  const item=current;
  release();choose(item,true);
};
$('toStream').onclick=()=>{
  if (!current?.copyOf || dead) return;
  const row=library.find(x=>x.drive && x.id===current.copyOf);
  if (!row) return;
  const old=current;
  release();
  queue=queue.map(x=>x===old?row:x);
  playItem(row);
};
$('remoteTracks').onclick=()=>show('tracks',current);
document.querySelectorAll('.linkDrive').forEach(button=>button.onclick=()=>show('add'));
const dlg=$('dialog');
$('cancel').onclick=()=>dlg.close();
dlg.addEventListener('close',()=>{
  $('url').value=$('filmName').value='';
  $('confirm').onclick=$('unlink').onclick=$('artwork').onclick=null;
  $('posterUrl').value='';
  $('previewBox').replaceChildren();
});
async function persist(item,remove=false,artChange=false) {
  if (!synced || !owner || dead) { $('problem').textContent=t(...messages.private);return; }
  if (updating) return;
  updating=true;
  $('confirm').disabled=$('cancel').disabled=true;
  try {
    await synced.change(item,remove);
    if (dead) return;
    if (remove) {
      if (current?.id===item.id || current?.copyOf===item.id) release();
      queue=queue.filter(x=>x.id!==item.id && x.copyOf!==item.id);
    }
    if (artChange) for (const row of queue) if ((row.drive && row.id===item.id) || row.copyOf===item.id) row.poster=item.poster;
    if (incoming?.id===item.id) incoming=null;
    $('find').value='';
    combine();render();dlg.close();
    notice(remove ? 'removed':artChange?'posterSaved':'saved');
    if (!remove && !current) window.scrollTo({top:0});
  } catch(err) {
    if (!dead) {
      combine();render();
      $('problem').textContent=t(...messages[err.message==='FULL'?'full':err.message==='RELOAD'?'reload':'failed']);
    }
  } finally { updating=false;$('confirm').disabled=$('cancel').disabled=false; }
}
dlg.addEventListener('cancel',e=>{if(updating)e.preventDefault();});
function previewPoster() {
  const field=$('posterUrl'), raw=field.value.trim(), code=posterCode(raw);
  const box=$('previewBox');
  box.replaceChildren();
  $('confirm').disabled=!!raw;
  $('problem').textContent=raw && !code ? t('ใช้ลิงก์รูปภาพจาก Warner Bros. UK หรือ TMDB','Use an image link from Warner Bros. UK or TMDB.') : '';
  if (!code) return;
  const img=new Image();
  img.referrerPolicy='no-referrer';
  img.alt=t('ตัวอย่างโปสเตอร์','Poster preview');
  img.onload=()=>{
    if (!box.contains(img)) return;
    if (img.naturalWidth >= img.naturalHeight) {
      $('problem').textContent=t('เลือกรูปโปสเตอร์แนวตั้ง','Choose a portrait poster.');
      return;
    }
    $('confirm').disabled=false;
  };
  img.onerror=()=>{
    if (!box.contains(img)) return;
    img.remove();
    $('problem').textContent=t('โหลดภาพไม่ได้ ลองลิงก์อื่น','Could not load this image. Try another link.');
  };
  box.append(img);
  img.src=posterURL(code);
}
$('posterUrl').oninput=previewPoster;
function show(mode,film) {
  if (!owner || dead || updating) return;
  const edit=mode==='poster';
  $('posterFields').hidden=!edit;
  $('confirm').disabled=false;
  const add=mode==='add', pin=mode==='save', audio=mode==='tracks', remove=mode==='remove';
  $('modalTitle').textContent=add?t('เพิ่มจาก Google Drive','Add from Google Drive'):audio?t('เสียงและคำบรรยาย','Audio & subtitles'):remove?t('นำลิงก์ออกจากคลังหรือไม่','Remove this link?'):title(film);
  $('explain').textContent=add || pin ?
    t('บันทึกชื่อและลิงก์ไว้กับบัญชี taithai เพื่อใช้ข้ามอุปกรณ์ ไฟล์ยังอยู่ใน Drive และสิทธิ์เดิมไม่เปลี่ยน','Save the title and link to your taithai account. The file and its permissions stay in Drive.')
    : audio ? t('ใน Drive เลือกได้เฉพาะแทร็กที่เครื่องเล่นของ Google แสดง หากต้องการเพิ่มเสียงหรือซับเอง ให้เลือกวิดีโอเดิมจากเครื่องหรือโฟลเดอร์ Drive ที่เชื่อมไว้ แล้วเพิ่มไฟล์เสียงหรือซับใน taiflix','Drive offers its own track controls. To add audio or captions, select the original video from your device or synced Drive folder, then choose the extra files in taiflix.')
    : remove ? title(film)+ t(' จะหายจากคลังทุกอุปกรณ์ ไฟล์ใน Drive ยังคงอยู่',' will leave your library on all devices. The Drive file will remain.')
    : info(film) + (film.drive ? t('  ใช้บัญชี Google ที่มีสิทธิ์เปิดไฟล์','  Requires a Google account with access.') : '');
  $('fields').hidden=!add; $('problem').textContent='';
  $('unlink').hidden=mode!=='details' || !film?.drive || !listed(film);
  $('unlink').onclick=()=>show('remove',film);
  $('confirm').textContent=add||pin?t('บันทึกเข้าคลัง','Save to library'):audio?t('เลือกไฟล์วิดีโอ','Choose video'):remove?t('นำลิงก์ออก','Remove link'):t('เล่นเลย','Play');
  $('artwork').hidden=$('unlink').hidden;
  $('artwork').onclick=()=>show('poster',film);
  if (edit) {
    $('explain').textContent=t('ใช้ลิงก์รูปแนวตั้งจาก Warner Bros. UK หรือ TMDB บันทึกช่องว่างเพื่อกลับไปใช้ภาพพื้นหลัง','Use a portrait image link from Warner Bros. UK or TMDB. Save an empty field to restore the default cover.');
    $('confirm').textContent=t('บันทึกโปสเตอร์','Save poster');
    $('posterUrl').value=posterURL(film.poster);
    previewPoster();
  }
  $('confirm').onclick=()=>{
    if (edit) {
      const raw=$('posterUrl').value.trim(),poster=posterCode(raw);
      if (raw && !poster) return;
      void persist({...film,poster},false,true);
      return;
    }
    if (add) {
      const item = newFilm($('url').value.trim(),$('filmName').value);
      if (!item) { $('problem').textContent=t(...messages.badLink);return; }
      if (listed(keyed(item))) {dlg.close();playItem(library.find(x=>x.id===item.id));return;}
      void persist(item);
    } else if (pin||remove) void persist(film,remove);
    else if (audio) {dlg.close(); sidecar=true; $('files').click();}
    else {dlg.close();playItem(film);}
  };
  if (!dlg.open) dlg.showModal();
  (edit?$('posterUrl'):add?$('url'):$('confirm')).focus();
}

video.addEventListener('timeupdate', () => {
  if (Date.now() - lastSave > 5000) { save(); lastSave = Date.now(); }
});
for (const event of ['pause','ended','seeked']) video.addEventListener(event,save);
document.addEventListener('keydown',e => {
  if (!current || current.drive || document.querySelector('dialog[open]') || e.altKey || e.metaKey || e.ctrlKey || e.target.closest('input,select,textarea,button,a,[contenteditable]')) return;
  if (e.key.toLowerCase() === 'j') seek(-10);
  if (e.key.toLowerCase() === 'l') seek(10);
  if (e.key.toLowerCase() === 'k') video.paused ? video.play().catch(()=>{}) : video.pause();
});

async function check(user = auth.currentUser) {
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
    if (owner) {owner=user;return;}
    owner=user;
    $('gate').hidden=true; main.hidden=false; $('tabs').hidden=false;
    libraryLoaded=false;
    combine();render();
    const fetchLibrary=async()=>{
      try {
        const list=await fetch(api,{...opts});
        if (list.status===403) return lock();
        if (!list.ok) throw Error();
        const {items}=await list.json();
        const rows=await Promise.all(items.map(async item=>({...item,key:await resumeKey(user.uid,item)})));
        if (!dead && epoch===generation) storageRows=rows;
      } catch {
        if (!dead) { $('cloud').hidden=false;$('cloud').textContent=t(...messages.offline); }
      }
    };
    const fetchDrive=async()=>{
      try {
        const shelf=await driveShelf(await getBackendClient(),user.uid,stillOwner);
        if (!dead && epoch===generation) synced=shelf;
      } catch {
        if (!dead) notice('private');
      }
    };
    await Promise.all([fetchLibrary(),fetchDrive()]);
    if (!dead && epoch===generation) {libraryLoaded=true;combine();render();}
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
