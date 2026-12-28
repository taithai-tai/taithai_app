// Home-only progressive enhancement. site-home-apps remains the single authority
// for discovery. Without this module, each permitted shortcut is still a link.
const toolkit = document.querySelector('.toolkit');
const directory = document.getElementById('appDirectory');
const list = toolkit.querySelector('.show-list');
const links = [...list.querySelectorAll('[data-scene]')];
const stage = toolkit.querySelector('.show-demo');
const canvas = document.getElementById('showCanvas');
const launch = document.getElementById('showOpen');
const counter = document.getElementById('showPosition');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const quiet = () => reduced.matches || document.documentElement.dataset.motion === 'reduce';
const say = (th, en) => document.documentElement.lang === 'th' ? th : en;
const note = (s) => '<span>' + s + '</span>';
const scene = {
  movie: () => `
    <div class="film-art"></div>
    <div class="film-heading"><small>TAITHAI &nbsp; / &nbsp; CINEMA</small><b>Afterglow</b></div>
    <div class="ticket demo-layer">
      <div><small>${say('วันที่ชม','DATE')}</small><b>${say('24 ธ.ค.','24 DEC')}</b></div>
      <div><small>${say('โรง','SCREEN')}</small><b>08</b></div>
      <div><small>${say('ที่นั่ง','SEAT')}</small><b>F 08</b></div>
      <div><small>${say('คะแนนของฉัน','MY RATING')}</small><b class="film-stars">★★★★★</b></div>
      <svg viewBox="0 0 84 40" preserveAspectRatio="none"><path stroke="currentColor" stroke-width="40" stroke-dasharray="2 3 4 3 2 2 5 1 1 3 6 3 2 2 3 2 1 2 4 2 1 3 3 1 1 2 4 3 2 1 5 3" d="M0 20H84"/></svg>
    </div>`,
  qr: () => `
    <div class="qr-paper demo-layer">
      <div><small>${say('ลิงก์เว็บไซต์','Website link')}</small><strong>taithai.app</strong><span>${say('สแกนเพื่อเปิดเว็บไซต์','Scan to visit')}</span></div>
      <img src="/assets/showcase-qr.svg" alt="">
    </div>`,
  keys: () => `
    <div class="key-paper demo-layer">
      <div class="record"><i></i></div>
      <div class="chart"><small>${say('ตัวอย่างคอร์ด','Chord example')}</small>
        <b>C major</b><div class="strings">${[0,3,2,0,1,0].map((n,i)=>'<span style="--fret:'+n+'">'+(n?'<i></i>':i?'○':'×')+'</span>').join('')}</div>
      </div>
    </div>`
};

const summaries = {
  movie: ['เก็บตั๋ว ที่นั่ง และคะแนนของหนังแต่ละเรื่อง','Keep tickets, seats and your ratings in one place.'],
  qr: ['สร้าง QR จากข้อความหรือลิงก์เพื่อส่งต่อ','Create a shareable QR code from text or a link.'],
  keys: ['ดูคอร์ดกีตาร์และปรับคีย์ให้เข้ากับเสียงร้อง','Find guitar chords and transpose them to suit your voice.']
};
let current = null;
let lastPaint = '';
const items = () => directory.dataset.catalogPending === 'false' && !toolkit.hidden
  ? links.filter(link => !link.hidden) : [];

function paint(link, focus = false) {
  const allowed = items();
  current = allowed.includes(link) ? link : allowed[0];
  for (const item of links) item.setAttribute('aria-pressed', String(item === current));
  stage.hidden = !current;
  if (!current) {
    canvas.replaceChildren();
    launch.removeAttribute('href');
    lastPaint = '';
    return;
  }
  const id = current.dataset.scene;
  const name = current.querySelector('strong').textContent;
  const title = id === 'qr' ? say('สร้างคิวอาร์โค้ด', 'QR Code Generator') : name;
  const paintKey = id + document.documentElement.lang;
  counter.textContent = (allowed.indexOf(current) + 1) + ' / ' + allowed.length;
  if (paintKey !== lastPaint) {
    // Translating a caption should not replay the scene entrance.
    canvas.classList.toggle('scene-translation', Boolean(lastPaint && toolkit.dataset.preview === id));
    lastPaint = paintKey;
    toolkit.dataset.preview = id;
    // Markup is limited to fixed, local demo content; no account or app data.
    canvas.innerHTML = '<div class="demo-caption"><b>' + name + '</b>' + note(say('ตัวอย่าง','Preview')) + '</div>' + scene[id]();
    document.getElementById('showName').textContent = title;
    document.getElementById('showSummary').textContent = say(...summaries[id]);
    launch.setAttribute('href', current.getAttribute('href'));
    launch.setAttribute('aria-label', say('เปิดแอป ', 'Open app ') + title);
  }
  if (focus) current.focus({preventScroll:true});
  if (list.scrollWidth > list.clientWidth) {
    const delta = current.getBoundingClientRect().left - list.getBoundingClientRect().left;
    list.scrollBy({left:delta - (list.clientWidth - current.offsetWidth)/2,behavior:quiet()?'instant':'smooth'});
  }
}

function move(from, step) {
  const allowed = items();
  return allowed[(allowed.indexOf(from) + step + allowed.length) % allowed.length];
}
for (const link of links) {
  link.setAttribute('role','button');
  link.setAttribute('aria-controls','showCanvas');
  link.addEventListener('click', e => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    paint(link);
  });
  link.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const allowed = items();
    const next = {ArrowDown:move(link,1), ArrowRight:move(link,1),
      ArrowUp:move(link,-1), ArrowLeft:move(link,-1),
      Home:allowed[0], End:allowed.at(-1), ' ':link}[e.key];
    if (next) { e.preventDefault(); paint(next,true); }
  });
}
let start;
const device = stage.querySelector('.show-device');
device.addEventListener('pointerdown', e => {
  if (e.isPrimary && !e.button) {
    device.setPointerCapture(e.pointerId);
    start = {x:e.clientX, y:e.clientY, id:e.pointerId};
  }
});
device.addEventListener('pointercancel', () => { start = null; });
device.addEventListener('pointerup', e => {
  if (start?.id !== e.pointerId) return;
  const dx = e.clientX - start.x, dy = e.clientY - start.y;
  start = null;
  if (Math.abs(dx) > Math.max(42, Math.abs(dy)*1.5)) paint(move(current, dx<0 ? 1 : -1));
});
const refresh = () => paint(current);
window.addEventListener('taithai:app-visibility',refresh);
window.addEventListener('taithai:preferences',refresh);
window.addEventListener('pageshow',refresh);
refresh();
