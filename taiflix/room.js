import { auth, subscribeAuth, refreshOwnerAppSession } from '/firebase-auth.js';
import { getBackendClient } from '/assets/taithai-auth.js';
import { isAppOwner } from '/assets/site-owner-session.js';
import { clock, resumeKey, saveTime, savedTime } from './media.js';
import { journal, follow, episode, parseMark } from './journey.js';
import { installTracks } from './tracks.js';
import { incomingFilm, driveShelf, driveLink, newFilm, matchCopy, sameRuntime, posterCode, posterURL, playerCode, playerURL, newWebFilm } from './drive.js';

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
  unmatched:['ไฟล์นี้ไม่ตรงกับเรื่องที่เลือก ลองเลือกไฟล์เดิมอีกครั้ง','That file does not match. Select the original video to resume.'],
  posterSaved:['บันทึกโปสเตอร์แล้ว','Poster saved.'],
  saved:['เพิ่มเข้าคลังแล้ว เปิดได้จากอุปกรณ์ที่ใช้บัญชีเดียวกัน','Saved to your library for devices signed in to this account.'],
  removed:['นำลิงก์ออกจากคลังแล้ว','Link removed from your library.'],
  sourceSaved:['บันทึกแหล่งเล่นแล้ว กดที่ปกเพื่อดูหนัง','Playback source saved. Select the poster to play.'],
  badPlayer:['ใช้ลิงก์เครื่องเล่นจาก ดูหนังสด.com หรือ play.mv18k.com','Use a player link from ดูหนังสด.com or play.mv18k.com.'],
  private:['ยังเชื่อมคลังส่วนตัวไม่ได้ ลองโหลดหน้าอีกครั้ง','Private library unavailable. Reload to try again.'],
  badLink:['กรอกชื่อและลิงก์วิดีโอจากเว็บที่รองรับ','Enter a title and a supported video link.'],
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
let useBackup=false;
function webName(item) {
  const url=playerURL(item?.player);
  return !url ? '' : url.startsWith('https://play.mv18k.com/') ? 'play.mv18k.com' : 'ดูหนังสด.com';
}
function playLabel(item) {
  return item?.drive && !paired(item) ? t('เปิดเครื่องเล่น','Open player') : t('เล่นเลย','Play');
}
function streamOptions(drive, external) {
  $('streamOptions').hidden=!drive;
  if (!drive) return;
  // The parent cannot read a cross-origin player's errors. Keep a real link
  // available immediately, without a timer, window.open or an automatic redirect.
  $('streamHint').textContent=external
    ? t('ถ้า Safari เล่นไม่ได้ ให้เปิดเว็บต้นทาง','If Safari won’t play, open the source site')
    : t('ถ้าเล่นไม่ได้ ให้เปิดใน Drive','If playback fails, open in Drive');
  $('streamNote').textContent=external
    ? t('แตะ ▶ ในจอเพื่อดูที่นี่ หรือเปิดแท็บใหม่ที่อาจมีโฆษณา','Tap ▶ to watch here. The source opens in a new tab and may show ads.')
    : t('แตะ ▶ ในจอ หรือเปิดแท็บใหม่ด้วยบัญชีที่มีสิทธิ์ดู','Tap ▶ here or open a new tab with a Google account that has access.');
  $('openDrive').querySelector('span').textContent=external
    ? t('เปิดเว็บต้นทาง','Open source site') : t('เปิดใน Drive','Open in Drive');
}
const tracks=installTracks({video,button:$('tracks'),language,notice});
const stillOwner = uid => !dead && owner?.uid === uid && auth.currentUser?.uid === uid && isAppOwner(auth.currentUser);
const advanced=new Set();
let logbook=null, filter='all', cancelAuto=false, state='', wanted='', metadataReady=false;
function syncState(value) {
  state=value;
  $('historyState').hidden=!value || value==='ok';
  $('historyState').textContent=value==='memory'
    ? t('เบราว์เซอร์ปิดการเก็บประวัติในเครื่อง','Device history is unavailable in this browser.')
    : value==='full'?t('พื้นที่บัญชีสำหรับการซิงก์เต็ม ประวัติยังอยู่ในเครื่อง','Account sync is full. Keeping history on this device.')
    : value==='limited'?t('ซิงก์เฉพาะรายการล่าสุดที่มีพื้นที่พอ ประวัติที่เหลืออยู่ในเครื่อง','Only the newest records fit in account storage. Older entries stay on this device.')
    : value==='offline'?t('ซิงก์ไม่ได้ชั่วคราว เก็บเวลาในเบราว์เซอร์นี้ก่อน','Sync unavailable. Keeping progress in this browser for now.'):'';
}
const progress=item=>item && logbook ? logbook.get(item) : {};
function positionOf(item) {
  const record=progress(item);
  if(record.status) return record.status==='seen'?record.time:0;
  return item && !item.drive ? savedTime(item.key) : 0;
}
function catalog() {
  return Array.from(new Map([...library,...queue].map(x=>[x.key,x])).values());
}
// Older releases saved only a position keyed to an account and its file.
function recentItems(pool){
  if(!logbook)return [];
  const recent=logbook.recent(pool);
  for(const item of pool){
    if(!item.drive && !progress(item).status && savedTime(item.key)>0)recent.push(item);
  }
  return recent;
}
function picks() {
  const pool=catalog();
  const recent=recentItems(pool).filter(x=>!x.reselect);
  const ranked=[...(incoming?[keyed(incoming)]:[]),...recent,...pool];
  return Array.from(new Map(ranked.map(x=>[x.key,x])).values());
}
function meter(host,item) {
  const {status,total}=progress(item);
  const seconds=positionOf(item), length=total || item?.seconds;
  if(!seconds || !length || status==='done')return;
  const bar=document.createElement('progress');
  bar.className='meter';bar.max=length;bar.value=seconds;
  bar.setAttribute('aria-label',clock(seconds)+' / '+clock(length));
  host.append(bar);
}
function forget(item) {
  if(!logbook||dead||current)return;
  if(!item.drive && !item.reselect)saveTime(item.key,0,1,true);
  logbook.put(item,{time:0,total:0,status:'clear'},true);
  combine();render();
  ($('rail').querySelector('button')||$('home')).focus();
}
function renderRecent() {
  const recent=current?[]:recentItems(catalog());
  $('continue').hidden=!recent.length;
  $('rail').replaceChildren(...recent.map(x=>{
    const row=createRow(x,true);
    const remove=document.createElement('button');
    remove.type='button';remove.textContent='×';remove.className='removeMark';
    remove.title=t('เอาออกจากดูต่อ ','Remove from Continue watching ')+title(x);
    remove.setAttribute('aria-label',remove.title);
    remove.onclick=()=>forget(x);row.append(remove);
    return row;
  }));
  updateArrows();
}
function updateArrows(){
  const rail=$('rail');
  const limit=rail.scrollWidth-rail.clientWidth;
  $('prevRail').parentNode.hidden=limit<3;
  $('prevRail').disabled=rail.scrollLeft<2;
  $('nextRail').disabled=rail.scrollLeft>=limit-2;
}
$('rail').onscroll=updateArrows;
window.addEventListener('resize',updateArrows);
for (const [key,dir] of [['prev',-1],['next',1]]) {
  $(key+'Slide').onclick=()=>{
    const pool=picks(), i=pool.findIndex(x=>x.key===highlight?.key);
    if(!pool.length)return;
    highlight=pool[(i+dir+pool.length)%pool.length];render();
  };
  $(key+'Rail').onclick=()=>$('rail').scrollBy({left:dir*$('rail').clientWidth*.8,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}
// Same interaction as Home. Choose once to preview, choose again to play.
let firstChoice=0;
function choices(pool,index){
  $('pickGuide').textContent=pool.length?t('เลือกเรื่องเพื่อดูรายละเอียด กดซ้ำเพื่อเล่น','Select a title to preview it. Select again to play.')
    :t('เปิดไฟล์ในเครื่อง หรือเพิ่มลิงก์ไว้ในคลังของคุณ','Open a file or add a video link to your library.');
  $('seeAll').hidden=!pool.length;
  $('firstLink').hidden=!!pool.length;
  $('choices').replaceChildren();
  if(index<firstChoice || index>=firstChoice+3 || firstChoice+3>pool.length)
    firstChoice=Math.max(0,Math.min(pool.length-3,Math.floor(index/3)*3));
  const offset=firstChoice;
  for(const item of pool.slice(offset,offset+3)){
    const row=document.createElement('button');
    row.type='button';
    row.setAttribute('aria-pressed',String(item.key===highlight?.key));
    row.title=title(item);
    const icon=document.createElement('span'), label=document.createElement('span');
    icon.className='tile';
    const pos=positionOf(item), part=episode(item.name);
    const kind=part.kind==='ep'?t('ตอน ','Episode ')+part.n:part.kind==='part'?t('ภาค ','Part ')+part.n:t('ภาพยนตร์','Film');
    const path=part.kind==='ep'
      ? 'M4 5h16q1 0 1 1v11H3V6q0-1 1-1ZM8 21h8M10 8l5 3-5 3Z'
      : 'M3 4h18v16H3ZM7 4v16M17 4v16M3 9h4m10 0h4M3 15h4m10 0h4M7 12h10';
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('class','ico');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    const line=document.createElementNS(svg.namespaceURI,'path');
    line.setAttribute('d',path);svg.append(line);icon.append(svg);
    const name=document.createElement('strong'), summary=document.createElement('small');
    name.textContent=title(item);
    summary.textContent=pos?t('ดูต่อ ','Resume ')+clock(pos):progress(item).status==='done'?t('ดูจบแล้ว','Watched'):kind;
    label.append(name,summary);
    if(part.kind!=='single'){
      const short=document.createElement('strong'), code=document.createElement('small');
      short.className=code.className='compact';
      const full=title(item).replace(/[._]+/g,' ');
      short.textContent=full.toLowerCase().startsWith(part.series)?full.slice(0,part.series.length):part.series;
      code.textContent=part.kind==='ep' && part.season>1?'S'+part.season+' · '+kind:kind;
      label.append(short,code);
    }
    const arrow=document.createElement('span');arrow.textContent='›';arrow.setAttribute('aria-hidden','true');
    row.append(icon,label,arrow);
    row.onclick=()=>{
      if(current || dead)return;
      if(item.key===highlight?.key)return playItem(item);
      highlight=item;render();
      $('choices').querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
    };
    $('choices').append(row);
  }
  $('billboard').dataset.scene=String(highlight?sceneOf(highlight):0);
  $('billboard').querySelector('.sky').dataset.scene=$('billboard').dataset.scene;
}
function sceneOf(item){
  return Array.from(episode(item.name).series).reduce((n,x)=>n+x.codePointAt(0),0)%4;
}
let swipe=null;
$('billboard').addEventListener('touchstart',e=>{
  swipe=e.touches.length===1?e.touches[0]:null;
},{passive:true});
$('billboard').addEventListener('touchend',e=>{
  if(!swipe || current || dead || $('carousel').hidden)return;
  const dx=e.changedTouches[0].clientX-swipe.clientX,dy=e.changedTouches[0].clientY-swipe.clientY;
  swipe=null;
  if(Math.abs(dx)>55 && Math.abs(dx)>2*Math.abs(dy))$(dx<0?'nextSlide':'prevSlide').click();
},{passive:true});
let matches=[], cursor=-1;
function hideMatches(){
  matches=[];cursor=-1;
  $('query').removeAttribute('aria-activedescendant');
  $('query').setAttribute('aria-expanded','false');
  $('suggestions').hidden=true;$('suggestions').replaceChildren();
}
function showMatches(){
  hideMatches();
  const q=$('query').value.trim().toLowerCase();
  if(!q || dead || !owner || !logbook)return;
  const pool=catalog();
  matches=[...pool,...logbook.recent(pool).filter(x=>x.reselect)].filter(x=>title(x).toLowerCase().includes(q)).slice(0,6);
  $('query').setAttribute('aria-expanded','true');
  $('suggestions').hidden=false;
  if(!matches.length)$('suggestions').textContent=t('ไม่พบเรื่องนี้','No matching titles');
  matches.forEach((x,i)=>{
    const el=document.createElement('button');
    el.id='match-'+i;el.type='button';el.setAttribute('role','option');el.tabIndex=-1;
    const when=positionOf(x);
    el.textContent=title(x)+(when?' · '+clock(when):'');
    el.onmousedown=e=>e.preventDefault();
    el.onclick=()=>openMatch(x);
    $('suggestions').append(el);
  });
}
function openMatch(x){
  hideMatches();$('quick').classList.remove('expanded');$('query').value='';$('query').blur();
  playItem(x);
}
$('query').oninput=$('query').onfocus=showMatches;
$('query').onkeydown=e=>{
  if(e.isComposing)return;
  if(e.key==='Escape'){hideMatches();$('quick').classList.remove('expanded');$('query').blur();return}
  if(!matches.length)return;
  if(e.key==='Enter'){e.preventDefault();openMatch(matches[Math.max(cursor,0)]);return}
  if(!['ArrowUp','ArrowDown'].includes(e.key))return;
  e.preventDefault();
  cursor=cursor===-1?(e.key==='ArrowUp'?matches.length-1:0):(cursor+(e.key==='ArrowUp'?-1:1)+matches.length)%matches.length;
  $('query').setAttribute('aria-activedescendant','match-'+cursor);
  [...$('suggestions').children].forEach((el,i)=>el.setAttribute('aria-selected',String(cursor===i)));
};
document.addEventListener('pointerdown',e=>{if(!$('quick').contains(e.target)){hideMatches();$('quick').classList.remove('expanded')}});
document.addEventListener('focusin',e=>{if(!$('quick').contains(e.target)){hideMatches();$('quick').classList.remove('expanded')}});
function displayShelf() {
  const pool=picks(), index=pool.findIndex(x=>x.key===highlight?.key);
  if(!current)choices(pool,index);
  $('carousel').hidden=pool.length<2;
  $('slideNo').textContent=(index+1)+' / '+pool.length;
  for(const key of ['Slide','Rail']) {
    $('prev'+key).setAttribute('aria-label',t('ก่อนหน้า','Previous'));
    $('next'+key).setAttribute('aria-label',t('ถัดไป','Next'));
  }
  $('featureTime').replaceChildren();
  meter($('featureTime'),paired(highlight)||highlight);
  placePoster($('wash'),highlight);
  renderRecent();
  const needle=$('find').value.trim().toLowerCase();
  const rows=library.filter(x=>{
    if(!x.name.toLowerCase().includes(needle))return false;
    if(filter==='all')return true;
    if(filter==='watched')return progress(x).status==='done';
    return (episode(x.name).kind==='ep')===(filter==='series');
  });
  $('filters').hidden=!library.length;
  for(const el of $('filters').children)el.setAttribute('aria-pressed',String(el.dataset.filter===filter));
  $('library').replaceChildren(...rows.map(x=>createRow(x)));
  $('nothing').hidden=(!needle && filter==='all') || rows.length>0;
  syncState(state);
}
$('filters').onclick=e=>{
  const button=e.target.closest('[data-filter]');
  if(button){filter=button.dataset.filter;displayShelf()}
};
function successor() {
  if(!current || !logbook)return null;
  return follow(current,queue,library,progress(current).next,logbook.idOf);
}
function nextLabel(candidate) {
  return candidate?.kind==='ep'?t('ตอนถัดไป','Next episode'):
    candidate?.kind==='part'?t('ภาคถัดไป','Next part'):t('เรื่องถัดไป','Up next');
}
function introRange() {
  const {start,end}=progress(current);
  if(end!=null && end>=0)return [start,end];
  return [0,video.duration>75?60:0];
}
function canAdvance(next){
  return !!next && !next.item.drive && next.kind!=='queue' && !advanced.has(next.item.key);
}
function playbackTools() {
  const next=successor(), drive=current?.drive;
  $('next').hidden=!next;
  $('next').textContent=next ? nextLabel(next)+'  ›' : '';
  $('next').title=next?title(next.item):'';
  $('auto').checked=!!logbook?.auto;
  $('auto').disabled=!!drive || !!next?.item.drive || next?.kind==='queue';
  $('auto').nextElementSibling.textContent=next?.item.drive?t('กดเปิดตอนถัดไปด้วยตัวเอง','Open the next player manually'):
    next?.kind==='queue'?t('เลือกตอนถัดไปเพื่อเล่นต่ออัตโนมัติ','Choose the next episode for autoplay'):
    t('เล่นต่ออัตโนมัติ','Autoplay next');
  $('auto').closest('label').hidden=!!drive;
  $('setMark').textContent=drive?t('จดเวลา / เลือกตอน','Bookmark / Next'):t('ตั้งอินโทรและตอนถัดไป','Intro & next');
  const when=positionOf(current);
  $('markNote').textContent=!current ? '' : drive && when
    ? t('เลื่อนไปที่ ','Seek to ')+clock(when)
    : next ? t('ต่อด้วย ','Up next · ')+title(next.item) : drive ? t('จดเวลาก่อนออกจากเครื่องเล่นนี้','Save your time before leaving this player'):'';
  $('dismissMark').setAttribute('aria-label',t('ปิด','Close'));
  overlays();
}
function overlays() {
  const active=!!current && !current.drive && metadataReady && Number.isFinite(video.duration);
  const [start,end]=introRange();
  const skip=active && end>start && end<video.duration && video.currentTime>=start && video.currentTime<end;
  $('skip').hidden=!skip;
  if(skip)$('skip').textContent=t('ข้ามอินโทร','Skip intro')+'  '+clock(end)+'  ›';
  const remaining=video.duration-video.currentTime;
  const next=active && !skip && remaining<=Math.min(10,video.duration*.25) && remaining>0 && !cancelAuto && $('auto').checked && successor();
  $('countdown').hidden=!canAdvance(next);
  if(!$('countdown').hidden)$('playSoon').textContent=nextLabel(next)+' · '+Math.ceil(remaining)+t(' วิ','s')+'  ›';
}
$('auto').onchange=()=>{if(logbook)logbook.auto=$('auto').checked;cancelAuto=false;overlays()};
$('skip').onclick=()=>{if(!$('skip').hidden)video.currentTime=introRange()[1]};
$('stay').onclick=()=>{cancelAuto=true;overlays()};
function advance(automatic=false) {
  const next=successor();
  if(!next || !current || dead || !owner || document.querySelector('dialog[open]'))return;
  if(automatic && (current.drive || !canAdvance(next) || cancelAuto || !$('auto').checked))return;
  if(automatic){
    advanced.add(current.key);
    if(advanced.has(next.item.key))return;
  }
  playItem(next.item,automatic);
}
$('next').onclick=$('playSoon').onclick=()=>advance();
let resumeAfterMark=null;
$('marks').onclose=()=>{
  const resume=resumeAfterMark;resumeAfterMark=null;
  if(resume && resume===current && !dead && !document.hidden)video.play().catch(()=>{});
};
$('useTime').onclick=()=>{
  if(!current || current.drive || !metadataReady)return;
  $('introEnd').value=clock(video.currentTime);
  $('markError').textContent='';
};
$('setMark').onclick=()=>{
  if(!current||!logbook||dead)return;
  const r=progress(current);
  $('markName').textContent=title(current);
  resumeAfterMark=!current.drive && !video.paused?current:null;
  if(resumeAfterMark)video.pause();
  $('useTime').disabled=!metadataReady || video.currentTime<1 || video.currentTime>=video.duration;
  $('useTime').textContent=t('ใช้เวลาปัจจุบันเป็นจุดจบอินโทร','End intro here')+' · '+clock(video.currentTime);
  $('manual').hidden=!current.drive;
  $('introTools').hidden=!!current.drive;
  $('markAt').value=clock(r.time||0);
  $('finished').checked=r.status==='done';
  $('markError').textContent='';
  const [start,end]=introRange();
  $('introStart').value=clock(start);$('introEnd').value=clock(end);
  const choice=$('followChoice');
  const auto=follow(current,queue,library);
  choice.replaceChildren(new Option(t('อัตโนมัติ','Automatic')+(auto?' · '+title(auto.item):''),''),
    new Option(t('หยุดเมื่อจบ','Stop at end'),'stop'));
  for(const x of catalog()){
    const id=logbook.idOf(x);
    if(id && x.key!==current.key && !(current.copyOf&&current.copyOf===x.id))
      choice.add(new Option(title(x),id));
  }
  if(r.next && ![...choice.options].some(x=>x.value===r.next))
    choice.add(new Option(t('ยังไม่ได้เปิดไฟล์ถัดไป','Next file unavailable'),r.next));
  choice.value=r.next||'';
  $('marks').showModal();
};
$('dismissMark').onclick=()=>$('marks').close();
$('markForm').onsubmit=e=>{
  e.preventDefault();
  if(!current || !logbook || dead)return;
  const patch={next:$('followChoice').value};
  if(current.drive){
    const time=parseMark($('markAt').value), total=Math.floor(current.seconds||0);
    const done=$('finished').checked;
    if(!done && (time<0 || (total && time>=total))){
      $('markError').textContent=t('ตรวจเวลาที่จด เช่น 08:30 และต้องสั้นกว่าความยาวหนัง','Check the time, e.g. 08:30. It must be before the end.');return;
    }
    Object.assign(patch,{time:done?0:time,total,status:done?'done':time?'seen':'open'});
  }else{
    const start=parseMark($('introStart').value),end=parseMark($('introEnd').value);
    if(start<0 || end<0 || ((start||end) && (start>=end || end>=video.duration))){
      $('markError').textContent=t('ใส่เวลาเริ่มก่อนเวลาจบ และจบก่อนหนังสิ้นสุด เช่น 00:10 ถึง 01:15','Enter a valid range within this video, e.g. 00:10 to 01:15.');return;
    }
    Object.assign(patch,{start,end});
  }
  logbook.put(current,patch,true);
  $('marks').close();render();
};

function info(item) {
  const parts = [item.drive ? webName(item) || 'Google Drive' : item.file ? t('ในเครื่อง','Device') : t('คลังออนไลน์','Online')];
  if (item.seconds) parts.push(clock(item.seconds));
  if (item.size && !webName(item)) parts.push(item.size>=1e9 ? (item.size/1e9).toFixed(2)+' GB' : Math.max(0.1,Math.round(item.size/1e5)/10)+' MB');
  const when = positionOf(item);
  if (when) parts.push(t('ดูต่อ ','Resume ')+clock(when));
  return parts.join('   ·   ');
}
function keyed(entry) { return {...entry,key:'drive:'+entry.id}; }
function listed(film) { return film && library.some(row=>row.key===film.key); }
function combine() {
  library=[...(synced?.rows() || []).map(keyed),...storageRows];
  if (incoming && listed(keyed(incoming))) incoming=null;
  const recent=recentItems(catalog()).find(x=>!x.reselect && positionOf(x));
  highlight=(incoming && keyed(incoming)) || recent || library[0] || queue[0] || null;
  if(logbook){
    const book=logbook;
    void book.register(picks()).then(()=>{if(book===logbook&&!dead)playbackTools()});
  }
}
function translate() {
  document.querySelectorAll('[data-en]').forEach(el => {
    el.dataset.th ??= el.textContent;
    el.textContent = language() ? el.dataset.th : el.dataset.en;
  });
  if(!$('suggestions').hidden)hideMatches();
  $('query').placeholder=t('ค้นหาหนังหรือซีรีส์','Search films or series');
  $('query').setAttribute('aria-label',$('query').placeholder);
  $('tabs').setAttribute('aria-label',t('เมนู taiflix','taiflix navigation'));
  for(const button of $('tabs').children){
    const label=button.querySelector('span').textContent;
    button.title=label;button.setAttribute('aria-label',label);
  }
  const settings=document.querySelector('.settings-shortcut');
  settings.title=t('ตั้งค่าเว็บไซต์','Website settings');
  settings.setAttribute('aria-label',settings.title);
  document.querySelector('.avatar').setAttribute('aria-label',t('บัญชีเจ้าของ','Owner account'));
  $('lang').setAttribute('aria-label', t('เปลี่ยนเป็นภาษาอังกฤษ','Switch to Thai'));
  $('find').placeholder = t('ค้นหาหนัง','Search films');
  $('queueFind').placeholder = t('ค้นหาในคิว','Search queue');
  $('queueFind').setAttribute('aria-label',$('queueFind').placeholder);
  $('find').setAttribute('aria-label',$('find').placeholder);
  if (!$('cloud').hidden) $('cloud').textContent = t(...messages.offline);
  $('cancel').setAttribute('aria-label',t('ปิด','Close'));
  tracks.refresh();
  if (dead) $('checking').textContent = t(...messages[message]);
  else { notice(message); render(); }
}
$('lang').onclick = event => {
  if(event.target.closest('span[lang]')?.lang===document.documentElement.lang)return;
  const motion=window.TaithaiMotion;
  motion?.finishAppearance();
  const next=language()?'en':'th';
  const apply=()=>window.TaithaiPreferences.set({language:next});
  if(motion)motion.changeLanguage(apply);else apply();
};
window.addEventListener('taithai:preferences',translate);

function save() {
  if (!logbook || !current || current.drive || !metadataReady || video.readyState<1 ||
    !Number.isFinite(video.duration) || video.duration<=0 || video.error || !stillOwner(owner?.uid))return;
  const done=video.ended || video.currentTime>=video.duration-Math.min(.25,video.duration*.01);
  const time=Math.floor(video.currentTime),total=Math.ceil(video.duration);
  if(!done && !time && (progress(current).status!=='seen' || video.seeking))return;
  saveTime(current.key,video.currentTime,video.duration,done);
  logbook.put(current,{time:done?0:time,total,status:done?'done':time?'seen':'clear'});
}
function release() {
  ++playback;
  save();
  if(current)void logbook?.flush();
  metadataReady=false;cancelAuto=false;
  $('marks').close();
  current = null;
  useBackup=false;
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
  $('files').value = $('find').value = $('queueFind').value = $('captions').value = '';
  $('auto').checked=!!logbook?.auto;
  notice('');
  render();
}
function lock(reason = 'locked') {
  if (dead) return;
  dead = true;
  advanced.clear();
  logbook?.close();logbook=null;state='';filter='all';wanted='';
  resumeAfterMark=null;$('useTime').textContent='';
  $('marks').close();$('markName').textContent='';$('followChoice').replaceChildren();
  $('markForm').reset();$('markError').textContent='';$('skip').textContent=$('playSoon').textContent='';
  generation++;
  main.hidden = true;
  owner = null;
  libraryLoaded = false;
  library = []; storageRows=[]; synced=null; incoming=highlight=null;
  $('tabs').hidden = true;
  $('quick').hidden=true;$('query').value='';hideMatches();$('choices').replaceChildren();
  $('dialog').close();
  $('confirmClose').close();
  clearFields();
  $('explain').textContent=$('modalTitle').textContent='';
  closeQueue();
  message = reason;
  $('checking').removeAttribute('data-en');
  $('checking').textContent = t(...messages[reason]);
  $('gate').hidden = false;
}

function paired(item) {
  return item?.drive && !webName(item) && queue.find(row=>row.copyOf===item.id);
}
function playItem(item,automatic=false) {
  if(!automatic)advanced.clear();
  if (!owner || dead || !item) return;
  if(item.reselect){
    sidecar=false;wanted=logbook.idOf(item);$('files').click();return;
  }
  if(item.drive && !logbook.idOf(item)){
    const stamp=playback;
    void logbook.register([item]).then(()=>{if(!dead && stamp===playback)playItem(item)});
    return;
  }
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
function createRow(item,recent=false) {
  const row = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.className='card';
  const art = document.createElement('div');
  art.className='cover';
  if(!posterURL(item.poster)){
    art.dataset.scene=String(sceneOf(item));
  }
  const source = document.createElement('small');
  source.textContent = item.drive ? (webName(item) ? 'WEB' : 'DRIVE') : (item.file||item.reselect) ? t('ในเครื่อง','LOCAL') : 'CLOUD';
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
    hint.textContent=[year?.[1],item.seconds ? clock(item.seconds) : webName(item)||'Google Drive'].filter(Boolean).join(' · ');
  }
  const pos=positionOf(item),record=progress(item);
  if(record.status==='done')hint.textContent=t('✓ ดูจบแล้ว','✓ Watched');
  else if(pos || recent)hint.textContent=[item.reselect?t('เลือกไฟล์เดิม','Reopen file'):item.drive?t('เปิดเครื่องเล่น','Open player'):t('ดูต่อ','Resume'),
    pos?clock(pos)+(record.total?' / '+clock(record.total):''):''].filter(Boolean).join(' · ');
  meter(art,item);
  if (current?.key === item.key || (item.drive && current?.copyOf===item.id)) button.setAttribute('aria-current','true');
  button.append(art,label,hint);
  button.onclick = () => playItem(item);
  row.append(button);
  if (item.drive && !recent) {
    const detail=document.createElement('button');
    detail.className='details'; detail.type='button'; detail.textContent='•••';
    detail.setAttribute('aria-label',t('รายละเอียด ','Details ')+title(item));
    detail.onclick=()=>show('details',item);
    row.append(detail);
  }
  return row;
}
function queueRow(item,index) {
  const row=document.createElement('li');
  const button=document.createElement('button');
  button.type='button';
  button.dataset.number=String(index+1).padStart(2,'0');
  const label=document.createElement('span');
  const hint=document.createElement('small');
  label.textContent=title(item);
  const playing=item===current;
  const kind=item.drive ? (webName(item) || 'Google Drive') : item.name.split('.').pop().toUpperCase();
  const when=positionOf(item);
  const state=playing ? t('เรื่องปัจจุบัน','Current') : when ? t('ดูต่อ ','Resume ')+clock(when) : item.drive ? '' : item.file ? t('ในเครื่อง','Device') : t('ออนไลน์','Online');
  const size=item.size ? (item.size>=1e9 ? (item.size/1e9).toFixed(2)+' GB' : Math.max(0.1,Math.round(item.size/104857.6)/10)+' MB') : '';
  hint.textContent=[state,kind,size].filter(Boolean).join(' · ');
  label.append(hint);
  button.append(label);
  button.onclick=()=>playItem(item);
  if (playing) button.setAttribute('aria-current','true');
  row.append(button);
  if (!playing) {
    const remove=document.createElement('button');
    remove.type='button';
    remove.className='remove';
    remove.textContent='×';
    remove.title=t('เอาออกจากคิว ','Remove from queue ')+title(item);
    remove.setAttribute('aria-label',remove.title);
    remove.onclick=()=>{
      if (dead || !owner || current===item) return;
      const slot=Array.from($('list').children).indexOf(row);
      queue=queue.filter(x=>x!==item);
      combine();
      render();
      const rows=$('list').children;
      const target=rows[Math.min(slot,rows.length-1)]?.firstElementChild;
      (target || ($('queueFind').hidden ? $('local') : $('queueFind'))).focus();
    };
    row.append(remove);
  }
  return row;
}

function timeLeft() {
  overlays();
  $('remaining').textContent=current && !current.drive && Number.isFinite(video.duration) && video.readyState
    ? t('เหลือ ','Remaining ')+clock(video.duration-video.currentTime) : '';
}
function renderQueue() {
  $('queueFind').hidden=queue.length<2;
  if ($('queueFind').hidden) $('queueFind').value='';
  const needle=$('queueFind').value.trim().toLowerCase();
  $('list').replaceChildren(...queue.flatMap((item,index)=>
    item.name.toLowerCase().includes(needle) ? [queueRow(item,index)] : []));
  $('queueEmpty').hidden=!needle || !!$('list').childElementCount;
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
  playbackTools();
  $('count').textContent = queue.length ? '('+queue.length+')' : '';
  if (!current) main.classList.remove('wide');
  $('wide').textContent=main.classList.contains('wide') ? t('แสดงคิว','Show queue') : t('ขยายจอ','Wide view');
  $('wide').setAttribute('aria-pressed',String(main.classList.contains('wide')));

  timeLeft();
  renderQueue();
  displayShelf();
  placePoster($('featurePoster'),highlight,true);
  $('featurePoster').setAttribute('aria-label',highlight ? t('เล่น ','Play ')+title(highlight) : '');
  const year=highlight && /\s+\(((?:19|20)\d\d)\)$/.exec(title(highlight));
  $('feature').textContent= highlight ? (year ? title(highlight).slice(0,year.index) : title(highlight)) : t('คืนนี้ดูอะไรดี','Movie night');
  $('pickedName').textContent=highlight?title(highlight):t('เริ่มดูหนัง','Start watching');
  $('category').textContent= highlight ? (positionOf(highlight)?t('ดูต่อ','CONTINUE WATCHING'):
    episode(highlight.name).kind==='ep'?t('ซีรีส์ของฉัน','MY SERIES'):t('หนังของฉัน','MY MOVIES')) : 'TAIFLIX  /  CINEMA';
  const copy=paired(highlight);
  $('meta').textContent= highlight ? (year?year[1]+'   ·   ':'')+info(copy || highlight) : t('เลือกได้หลายเรื่อง หรือเปิดไฟล์เดิมเพื่อดูต่อ','Queue several films or reopen a file to resume.');
  $('watch').querySelector('span').textContent=highlight ? ((copy || !highlight.drive) && positionOf(copy||highlight) ? t('ดูต่อ','Resume') : playLabel(highlight)) : t('เพิ่มลิงก์','Add link');
  const canPin=highlight?.drive && !listed(highlight);
  $('pin').hidden=!canPin;
  $('pin').disabled=!libraryLoaded;
  $('keep').disabled=!libraryLoaded;
  $('formats').hidden=!!highlight;
  $('watch').hidden=!highlight;
  $('local').classList.toggle('primary',!highlight);
  $('local').hidden=!!highlight?.drive && !highlight.linkOnly && !copy;
  $('playCopy').hidden=!highlight?.drive || !!highlight.linkOnly || !!copy;
  $('toStream').hidden=!current?.copyOf;
  $('more').hidden=!highlight || !!canPin;
  $('hint').hidden=!canPin;
  $('hint').textContent=canPin ? t('บันทึกเพื่อให้เรื่องนี้แสดงบนอุปกรณ์อื่นด้วย','Save once to see this title across devices.') : '';
  video.hidden=$('controls').hidden=$('tracks').hidden=drive;
  const provider=webName(current), external=!!provider && !useBackup;
  $('viewer').hidden=$('remote').hidden=!drive;
  streamOptions(drive,external);
  $('help').hidden=$('remoteTracks').hidden=!drive || external;
  $('playOriginal').hidden=!drive || !!current.linkOnly;
  $('playerHelp').hidden=!external;
  $('switchStream').hidden=!provider || !!current.linkOnly;
  $('switchStream').textContent=useBackup ? t('สลับไป ','Switch to ')+provider : t('สลับไป Drive','Switch to Drive');
  $('keep').hidden=!drive || listed(current);
  if (current) {
    $('title').textContent=title(current);
    $('position').textContent=(drive ? (external ? provider : 'Google Drive')+'   ·   ' : current.file ? t('ไฟล์ในเครื่อง   ·   ','On device   ·   ') : '') + t('คิวที่ ','QUEUE ') + (i+1) + ' / ' + queue.length;
  }
}
function choose(item, play, backup=false) {
  if (dead || !owner || !item) return;
  const url=playerURL(item.player);
  if (item.linkOnly && !url) return notice('badPlayer');
  const fallback=!!(backup && url && !item.linkOnly);
  if (current?.key === item.key && useBackup===fallback && !video.error) {
    if (item.drive) return;
    if (play) video.play().catch(() => {});
    return;
  }
  release();
  const epoch = playback;
  current = item;
  useBackup=fallback;
  lastSave = 0;
  notice('');
  render();
  if (item.drive) {
    if(!progress(item).status || progress(item).status==='clear')
      logbook.put(item,{status:'open',time:0,total:Math.floor(item.seconds||0)});
    const viewer=document.createElement('iframe');
    viewer.title=title(item);
    viewer.allowFullscreen=true;
    viewer.referrerPolicy='no-referrer';
    if (url && !fallback) {
      viewer.setAttribute('sandbox','allow-scripts');
      viewer.allow="fullscreen; picture-in-picture; camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'";
      viewer.src=url;
      $('openDrive').href=url;
    } else {
      viewer.allow='fullscreen; encrypted-media; picture-in-picture';
      viewer.src=driveLink(item,true);
      $('openDrive').href=driveLink(item);
    }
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
    timeLeft();
    const when = positionOf(item);
    if (when && when < video.duration) video.currentTime = when;
    metadataReady=true;overlays();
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
async function add(files,external=false,required='') {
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
  if(required && !items.some(item=>logbook.idOf(item)===required))return notice('unmatched');
  if(required)items.sort((a,b)=>Number(logbook.idOf(b)===required)-Number(logbook.idOf(a)===required));
  advanced.clear();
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
  $('find').value = $('queueFind').value = '';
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
  if (!dead && owner) { sidecar=false;wanted=''; $('files').click(); }
});
$('files').oncancel=()=>{wanted='';sidecar=false};
$('files').onchange = e => {
  const files = Array.from(e.target.files);
  e.target.value = '';
  if (files.length) void add(files,sidecar,wanted);
  wanted='';
  sidecar=false;
};
document.addEventListener('dragover',e => { e.preventDefault(); if (owner) main.classList.add('drag'); });
document.addEventListener('dragleave',e => { if (!e.relatedTarget) main.classList.remove('drag'); });
document.addEventListener('drop',e => {
  e.preventDefault();
  main.classList.remove('drag');
  if (!owner || dead || document.querySelector('dialog[open]')) return;
  const files=Array.from(e.dataTransfer.files);
  if (current && !current.drive && files.length===1 && /\.(srt|vtt)$/i.test(files[0].name)) {
    void tracks.attachSubtitles(files[0]);
  } else void add(files);
});
$('find').oninput = render;
$('queueFind').oninput=renderQueue;
$('clear').onclick=()=>{
  if (!dead && owner && queue.length) {
    $('confirmClose').returnValue='';
    $('confirmClose').showModal();
  }
};
$('confirmClose').onclose=()=>{
  if (!dead && owner && $('confirmClose').returnValue==='yes') {
    closeQueue();
    ($('watch').hidden ? $('local') : $('watch')).focus();
  }
};
$('wide').onclick=()=>{
  if (!dead && current) {
    main.classList.toggle('wide');
    render();
  }
};
let captionSession;
$('subs').onclick=()=>{
  if (current && !current.drive) {
    captionSession=playback;
    $('captions').click();
  }
};
$('captions').onchange=e=>{
  const file=e.target.files[0];
  e.target.value='';
  if (!dead && current && !current.drive && captionSession===playback && file) void tracks.attachSubtitles(file);
};
video.addEventListener('timeupdate',timeLeft);
video.addEventListener('durationchange',timeLeft);

$('speed').onchange = () => { video.playbackRate = Number($('speed').value); };
function seek(amount) {
  if (current && Number.isFinite(video.duration)) video.currentTime = Math.max(0, Math.min(video.currentTime + amount, video.duration));
}
$('back').onclick = () => seek(-10);
$('ahead').onclick = () => seek(10);
$('restart').onclick = () => { if (current) { video.currentTime = 0; save(); } };


function goHome() {
  release();
  $('find').hidden=true; $('find').value=$('queueFind').value='';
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
$('seeAll').onclick=$('browse').onclick=()=>{
  filter='all';
  $('find').hidden=true; $('find').value=''; render();
  ($('shelf').hidden ? document.querySelector('.sources') : $('shelf')).scrollIntoView({block:'start'});
};
$('search').onclick=()=>{
  if(!current){
    $('quick').classList.add('expanded');window.scrollTo({top:0});$('query').focus();return;
  }
  filter='all';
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
  const item=current, backup=useBackup;
  release();choose(item,true,backup);
};
$('switchStream').onclick=()=>{
  if (current?.drive && !current.linkOnly && webName(current)) choose(current,true,!useBackup);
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
function clearFields() {
  $('url').value=$('filmName').value=$('runtime').value=$('playerUrl').value=$('posterUrl').value='';
  $('lengthField').hidden=true;
  $('confirm').onclick=$('unlink').onclick=$('artwork').onclick=$('source').onclick=null;
  $('previewBox').replaceChildren();
}
dlg.addEventListener('close',clearFields);
async function persist(item,remove=false,artChange=false,sourceChange=false) {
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
    if (sourceChange) {
      if (current?.id===item.id || current?.copyOf===item.id) release();
      for (const row of queue) if (row.drive && row.id===item.id) row.player=item.player;
    }
    if (artChange) for (const row of queue) if ((row.drive && row.id===item.id) || row.copyOf===item.id) row.poster=item.poster;
    if (incoming?.id===item.id) incoming=null;
    $('find').value='';
    combine();render();dlg.close();
    notice(remove ? 'removed':artChange?'posterSaved':sourceChange?'sourceSaved':'saved');
    if (!remove && !current) window.scrollTo({top:0});
  } catch(err) {
    if (!dead) {
      combine();render();
      if (err.message==='RELOAD') { dlg.close();notice('reload');return; }
      $('problem').textContent=t(...messages[err.message==='FULL'?'full':'failed']);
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
$('url').oninput=()=>{ $('lengthField').hidden=!playerCode($('url').value.trim()); };
$('restoreDrive').onclick=()=>{
  $('playerUrl').value='';
  $('problem').textContent='';
  $('confirm').focus();
};
function runtimeSeconds(raw) {
  if (!raw) return 0;
  const match=/^(\d{1,2}):([0-5]\d):([0-5]\d)$/.exec(raw);
  if (!match) return -1;
  return (+match[1])*3600 + (+match[2])*60 + (+match[3]);
}
function show(mode,film) {
  if (!owner || dead || updating) return;
  const edit=mode==='poster', source=mode==='source';
  $('posterFields').hidden=!edit;
  $('playerFields').hidden=!source;
  $('confirm').disabled=false;
  const add=mode==='add', pin=mode==='save', audio=mode==='tracks', remove=mode==='remove';
  $('modalTitle').textContent=add?t('เพิ่มหนังจากลิงก์','Add a movie link'):audio?t('เสียงและคำบรรยาย','Audio & subtitles'):remove?t('นำลิงก์ออกจากคลังหรือไม่','Remove this link?'):title(film);
  const externalNote=t('เว็บภายนอกจะเห็น IP เมื่อเปิดดู และอาจแสดงโฆษณา','When you play, the external site sees your IP and may display ads.');
  $('explain').textContent=add ?
    t('รองรับ Google Drive, ดูหนังสด.com และ play.mv18k.com บันทึกเฉพาะลิงก์และข้อมูลหนังไว้ในบัญชีของคุณ ','Save a Google Drive, ดูหนังสด.com or play.mv18k.com link and movie details to your account. ')+externalNote
    : pin ?
    t('บันทึกชื่อและลิงก์ไว้กับบัญชี taithai เพื่อใช้ข้ามอุปกรณ์ ไฟล์ยังอยู่ใน Drive และสิทธิ์เดิมไม่เปลี่ยน','Save the title and link to your taithai account. The file and its permissions stay in Drive.')
    : audio ? t('ใน Drive เลือกได้เฉพาะแทร็กที่เครื่องเล่นของ Google แสดง หากต้องการเพิ่มเสียงหรือซับเอง ให้เลือกวิดีโอเดิมจากเครื่องหรือโฟลเดอร์ Drive ที่เชื่อมไว้ แล้วเพิ่มไฟล์เสียงหรือซับใน taiflix','Drive offers its own track controls. To add audio or captions, select the original video from your device or synced Drive folder, then choose the extra files in taiflix.')
    : remove ? title(film)+ t(' จะหายจากคลังทุกอุปกรณ์ ชื่อและลิงก์จะถูกนำออกเท่านั้น',' will leave your library on all devices. Only the saved entry is removed.')
    : info(film) + (webName(film) ? '  '+externalNote : film.drive ? t('  ใช้บัญชี Google ที่มีสิทธิ์เปิดไฟล์','  Requires a Google account with access.') : '');
  $('fields').hidden=!add; $('problem').textContent='';
  $('unlink').hidden=mode!=='details' || !film?.drive || !listed(film);
  $('unlink').onclick=()=>show('remove',film);
  $('confirm').textContent=add||pin?t('บันทึกเข้าคลัง','Save to library'):audio?t('เลือกไฟล์วิดีโอ','Choose video'):remove?t('นำลิงก์ออก','Remove link'):playLabel(film);
  $('artwork').hidden=$('unlink').hidden;
  $('artwork').onclick=()=>show('poster',film);
  $('source').hidden=$('unlink').hidden || !!film?.linkOnly;
  $('source').onclick=()=>show('source',film);
  if (source) {
    $('explain').textContent=t('วางลิงก์จาก ดูหนังสด.com หรือ play.mv18k.com ไฟล์เดิมยังอยู่ใน Drive เว้นว่างแล้วบันทึกเพื่อกลับไปใช้ Drive ','Paste a ดูหนังสด.com or play.mv18k.com link. Your Drive file stays intact. Save an empty field to restore Drive. ')+externalNote;
    $('confirm').textContent=t('บันทึกแหล่งเล่น','Save source');
    $('playerUrl').value=playerURL(film.player);
    $('restoreDrive').hidden=!$('playerUrl').value;
  }
  if (edit) {
    $('explain').textContent=t('ใช้ลิงก์รูปแนวตั้งจาก Warner Bros. UK หรือ TMDB บันทึกช่องว่างเพื่อกลับไปใช้ภาพพื้นหลัง','Use a portrait image link from Warner Bros. UK or TMDB. Save an empty field to restore the default cover.');
    $('confirm').textContent=t('บันทึกโปสเตอร์','Save poster');
    $('posterUrl').value=posterURL(film.poster);
    previewPoster();
  }
  $('confirm').onclick=()=>{
    if (source) {
      const raw=$('playerUrl').value.trim(),player=playerCode(raw);
      if (raw && !player) { $('problem').textContent=t(...messages.badPlayer);return; }
      void persist({...film,player},false,false,true);
      return;
    }
    if (edit) {
      const raw=$('posterUrl').value.trim(),poster=posterCode(raw);
      if (raw && !poster) return;
      void persist({...film,poster},false,true);
      return;
    }
    if (add) {
      const url=$('url').value.trim(),name=$('filmName').value;
      const seconds=playerCode(url) ? runtimeSeconds($('runtime').value.trim()) : 0;
      if (seconds<0 || seconds>86400) {
        $('problem').textContent=t('กรอกความยาวแบบ 1:30:00 สูงสุด 24 ชั่วโมง หรือเว้นว่าง','Use H:MM:SS up to 24 hours or leave blank.');
        return;
      }
      const item = newFilm(url,name) || newWebFilm(url,name,seconds);
      if (!item) { $('problem').textContent=t(...messages.badLink);return; }
      if (listed(keyed(item))) {dlg.close();playItem(library.find(x=>x.id===item.id));return;}
      void persist(item);
    } else if (pin||remove) void persist(film,remove);
    else if (audio) {dlg.close(); sidecar=true; wanted=''; $('files').click();}
    else {dlg.close();playItem(film);}
  };
  if (!dlg.open) dlg.showModal();
  (source?$('playerUrl'):edit?$('posterUrl'):add?$('url'):$('confirm')).focus();
}

video.addEventListener('timeupdate', () => {
  if (Date.now() - lastSave > 5000) { save(); lastSave = Date.now(); }
});
for (const event of ['pause','ended','seeked']) video.addEventListener(event,save);
// Embedded players do not expose an ended event. Opening another site requires a click.
video.addEventListener('ended',()=>{
  if(!video.ended || !current || current.drive)return;
  void logbook?.flush();
  advance(true);
});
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
    logbook=journal(user.uid,stillOwner,syncState);
    $('gate').hidden=true; main.hidden=false; $('tabs').hidden=false;$('quick').hidden=false;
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
    const loadHistory=async()=>{
      try {await logbook.refresh(await getBackendClient())}
      catch {if(!dead)syncState('offline')}
    };
    await Promise.all([fetchLibrary(),fetchDrive(),loadHistory()]);
    if (!dead && epoch===generation) {
      await logbook.register([...(synced?.rows()||[]).map(keyed),...picks()]);
      if(dead || epoch!==generation)return;
      libraryLoaded=true;combine();render();
    }
  } catch { lock('checkFailed'); }
  finally { pending = false; }
}
translate();
subscribeAuth(user => { void check(user); });
window.setInterval(() => { if (owner) void check(); }, 90000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {save();void logbook?.flush();}
  else if (owner) void check();
});
window.addEventListener('online',()=>{if(owner)void logbook?.flush()});
video.addEventListener('pause',()=>{
  if(current && !current.drive && !video.seeking)void logbook?.flush();
});
window.addEventListener('pagehide',() => {save();lock()});
window.addEventListener('pageshow',e => { if (e.persisted) window.location.reload(); });
