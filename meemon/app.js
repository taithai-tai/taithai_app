import { drawSprite } from './sprites.js';
import { isAppOwner } from '../assets/site-owner-session.js';
import { drawStage } from './stage.js';
import { calculatePayroll, payrollAllocations, targetMinutes } from './payroll.js';
import { initializeLiveClock } from './live.js';
import { createSettings } from './settings.js';
import { createMeemonRequest } from './firestore-request.js';
import { availableMonths, characters, formatTime, monthKey, monthLabel, progressFor, summarizeMonth } from './live-stats.js';

const poses = {
  waiting: ['แอบมอง', 'แอบมองหลังจอ รอตารางไลฟ์อยู่'],
  gaming: ['เล่นเกมรอคิวไลฟ์', 'เล่นเกมรอคิวไลฟ์สักตานะ'],
  live: ['คุยหน้ากล้อง', 'ไมค์พร้อม คนพร้อม แชตพร้อมหรือยัง!'],
  goal: ['ชูธง', 'เควสต์ไลฟ์สำเร็จ! ใครมีธงขอหน่อย'],
  tired: ['ฟุบโต๊ะ', 'จบเควสต์แล้ว ยังรับเควสต์เสริมอีกเหรอ'],
  ramen: ['ซดบะหมี่', 'ขอซดคำสุดท้าย เดี๋ยวกลับมา!'],
  nap: ['แอบงีบ', 'พักสายตาห้านาที… ผ่านไปครึ่งชั่วโมง'],
  coffee: ['จิบกาแฟ', 'ขอเติมคาเฟอีนก่อนลุยรอบถัดไป'],
  miccheck: ['เช็กไมค์', 'หนึ่ง สอง สาม ได้ยินเสียงบะหมี่ไหม'],
  chat: ['ตอบแชต', 'แชตมาไว มือพิมพ์ตามแทบไม่ทัน'],
  dance: ['เต้นฉลอง', 'ครบเควสต์แล้ว ขอท่าเต้นประจำทีม!'],
  fan: ['เป่าพัดลม', 'ขอพัดลมเป่าให้ฟื้นก่อนนะ'],
  stretch: ['ยืดเส้น', 'พักยืดเส้นแป๊บ หลังเริ่มเป็นตัวเอสแล้ว'],
  camera: ['จัดกล้อง', 'ขยับกล้องอีกนิด ทุกคนเห็นหน้าหรือยัง'],
};
const poseGallery = ['ramen', 'nap', 'coffee', 'miccheck', 'chat', 'dance', 'fan', 'stretch', 'camera', 'gaming', 'goal', 'tired'];
const poseGroups = {
  idle: ['gaming', 'coffee', 'nap', 'ramen', 'stretch'],
  ready: ['miccheck', 'camera', 'coffee', 'ramen', 'stretch'],
  live: ['live', 'chat', 'camera', 'miccheck'],
  goal: ['goal', 'dance', 'stretch'],
  tired: ['tired', 'fan', 'coffee'],
};
const playerStatuses = {
  idle: 'พักอยู่',
  ready: 'พักระหว่างไลฟ์',
  live: 'กำลังไลฟ์',
  goal: 'ครบเป้าหมาย',
  tired: 'ไลฟ์เกินเป้า',
};

const $ = (selector) => document.querySelector(selector);
const players = [...document.querySelectorAll('.player')];
const period = $('#period');
const progress = $('#progress');
const rewardDialog = $('#reward-dialog');
const rewardTemplate = $('#reward-template');
const teamChart = $('#team-chart');
const currency = new Intl.NumberFormat('th-TH', { style: 'currency', currency: 'THB' });
const percentage = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 2 });
const motion = window.matchMedia('(prefers-reduced-motion: reduce)');

let selected = 'taithai';
let frame = 0;
let animation;
let poseIndex = -1;
let previewPose;
let live;
let authUser;
let authApi;
let firestoreRequest;
let clock;
let payrollRecords = {};
let settingsKey = '';
let snapshotTime = 0;
let aggregates = {};
let activePeople = new Set();
let refreshChart;

function text(node, value) {
  const caption = String(value);
  if (node.textContent !== caption) node.textContent = caption;
}

function setVisible(node, visible) {
  node.hidden = !visible;
}

function activeMonth() {
  return period.options.length ? period.selectedOptions[0].textContent.trim() : '';
}

function serverTime() {
  return live ? live.serverNow + performance.now() - snapshotTime : Date.now();
}

function updatePeriods() {
  const options = availableMonths(live?.sessions ?? [], serverTime());
  if (options.join(',') === [...period.options].map((option) => option.value).join(',')) return;
  const selectedMonth = period.value;
  period.replaceChildren(...options.map((value) => new Option(monthLabel(value), value)));
  period.value = options.includes(selectedMonth) ? selectedMonth : monthKey(serverTime());
}

function poseGroup(id) {
  if (activePeople.has(id)) return 'live';
  if (!aggregates[id]) return 'idle';
  if (aggregates[id] > targetMinutes) return 'tired';
  if (aggregates[id] === targetMinutes) return 'goal';
  return 'ready';
}

function renderSprites() {
  const moment = performance.now();
  const override = previewPose && moment < previewPose.until ? previewPose : null;
  const cycle = motion.matches ? 0 : Math.floor(moment / 7600);
  for (const [index, player] of players.entries()) {
    const id = player.dataset.character;
    const state = poseGroup(id);
    const group = poseGroups[state];
    const playingPreview = override?.id === id;
    const pose = playingPreview ? override.pose : group[(cycle + index * 3) % group.length];
    const [action, quip] = poses[pose];
    drawSprite(player.querySelector('canvas'), id, pose, frame);
    text(player.querySelector('.player-status'), `${playerStatuses[state]} · ${action}`);
    if (id === selected) text($('#quip'), playingPreview ? `${action} · ${quip}` : quip);
  }
}

function showPayrollAllocations() {
  const bar = $('#payroll-formula-bar');
  const legend = $('#payroll-formula-legend');
  const liveWeight = payrollAllocations.find(({ key }) => key === 'live').weight;
  text($('#payroll-formula-live'), `ครบ ${targetMinutes / 60} ชม. ได้ค่าไลฟ์เต็ม ${liveWeight}%`);
  for (const { name, color, weight } of payrollAllocations) {
    const segment = document.createElement('span');
    segment.dataset.color = color;
    segment.style.flexGrow = weight;
    bar.append(segment);

    const item = document.createElement('li');
    item.dataset.color = color;
    const percent = document.createElement('strong');
    percent.textContent = `${weight}%`;
    item.append(percent, document.createTextNode(` ${name}`));
    legend.append(item);
  }
}

function rewardCards(container, components) {
  const cards = components.map(({ name, color, rate, amount }, index) => {
    const fragment = rewardTemplate.content.cloneNode(true);
    const card = fragment.firstElementChild;
    card.dataset.color = color;
    card.style.setProperty('--order', index);
    text(card.querySelector('h3'), name);
    text(card.querySelector('.reward-rate'), `${percentage.format(rate)}%`);
    text(card.querySelector('.reward-amount'), currency.format(amount));
    return fragment;
  });
  container.replaceChildren(...cards);
}

function initializeChart() {
  const fragment = document.createDocumentFragment();
  for (const [id, name] of Object.entries(characters)) {
    const row = document.createElement('div');
    row.className = `team-row team-${id}`;
    row.dataset.teamCharacter = id;
    const person = document.createElement('strong');
    person.className = 'team-person';
    person.textContent = name;
    const length = document.createElement('span');
    length.className = 'team-duration';
    const bar = document.createElement('div');
    bar.className = 'progress team-bar';
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', `ความคืบหน้าของ${name}`);
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    bar.append(document.createElement('span'));
    const status = document.createElement('div');
    status.className = 'team-percentages';
    status.append(document.createElement('strong'), document.createElement('span'));
    row.append(person, length, bar, status);
    fragment.append(row);
  }
  teamChart.replaceChildren(fragment);
}

function renderChart() {
  text($('#team-progress-period'), activeMonth());
  setVisible(teamChart, Boolean(live));
  setVisible($('#team-chart-empty'), !live);
  for (const row of teamChart.children) {
    const minutes = aggregates[row.dataset.teamCharacter] ?? 0;
    const { earned, remaining, bar } = progressFor(minutes);
    text(row.querySelector('.team-duration'), formatTime(minutes));
    text(row.querySelector('.team-percentages strong'), `ทำแล้ว ${percentage.format(earned)}%`);
    text(row.querySelector('.team-percentages span'), `เหลือ ${percentage.format(remaining)}%`);
    const progressBar = row.querySelector('.team-bar');
    progressBar.style.setProperty('--progress', `${bar}%`);
    progressBar.setAttribute('aria-valuenow', String(bar));
    progressBar.setAttribute('aria-valuetext', `${formatTime(minutes)} · ${percentage.format(earned)}%`);
  }
}

function activePayroll() {
  const record = payrollRecords[selected];
  return record && live ? calculatePayroll({ ...record, minutes: aggregates[selected] ?? 0 }) : null;
}

function render() {
  const time = aggregates[selected] ?? 0;
  const { earned, remaining, bar } = progressFor(time);
  const payroll = activePayroll();

  for (const player of players) {
    const id = player.dataset.character;
    player.setAttribute('aria-pressed', String(id === selected));
    player.dataset.live = String(activePeople.has(id));
  }

  $('.stats').dataset.character = selected;
  text($('#stat-name'), characters[selected]);
  text($('#stat-time'), live ? formatTime(time) : '—');
  text($('#stat-remaining'), !live
    ? 'รอข้อมูลตอกบัตร'
    : time > targetMinutes
      ? `เกินเป้า ${formatTime(time - targetMinutes)}`
      : `ทำแล้ว ${percentage.format(earned)}% · เหลือ ${percentage.format(remaining)}%`);
  progress.style.setProperty('--progress', `${bar}%`);
  progress.setAttribute('aria-valuenow', String(bar));
  progress.setAttribute('aria-valuetext', live ? formatTime(time) : 'รอข้อมูล');
  text($('#stat-pay'), payroll ? currency.format(payroll.total) : '—');
  text($('#payout-person'), `${characters[selected]} · ${activeMonth()}`);
  $('#reward-button').disabled = !payroll;
  setVisible($('#payroll-section'), Boolean(live && (live.isOwner || live.memberId === selected)));
  setVisible($('.stat-pay'), Boolean(live && (live.isOwner || live.memberId === selected)));
  setVisible($('#settings-button'), Boolean(live?.isOwner));

  if (payroll) {
    rewardCards($('#reward-grid'), payroll.components);
  } else {
    const waiting = document.createElement('p');
    waiting.className = 'payout-empty';
    waiting.textContent = live?.isOwner ? 'ตั้งค่าเงินเดือนเต็ม 100% ของงวดนี้เพื่อดูยอดเงินแต่ละส่วน' : 'รอผู้ดูแลตั้งค่าเงินเดือนงวดนี้';
    $('#reward-grid').replaceChildren(waiting);
  }
  renderChart();
  renderSprites();
}

function updateStats() {
  const next = live ? summarizeMonth(live.sessions, period.value, serverTime()) : {};
  if (Object.keys(characters).every((name) => next[name] === aggregates[name])) return;
  aggregates = next;
  render();
}

function setAnimation() {
  clearInterval(animation);
  clearInterval(refreshChart);
  frame = 0;
  renderSprites();
  if (document.hidden) return;
  if (!motion.matches) {
    animation = setInterval(() => {
      frame = (frame + 1) % 4;
      renderSprites();
    }, 245);
  }
  refreshChart = setInterval(updateStats, 5_000);
}

function accessStatus(message) {
  text($('#account-status'), message);
}

function clearSharedData() {
  if (!live) return;
  live = null;
  activePeople = new Set();
  aggregates = {};
  payrollRecords = {};
  settingsKey = '';
  settings.reset();
  if (rewardDialog.open) rewardDialog.close();
  render();
}

function releaseApp() {
  authUser = null;
  $('#meemon-app').hidden = true;
  $('#meemon-loading').hidden = false;
  clearSharedData();
  clock?.destroy();
  clock = null;
  $('#live-clock').replaceChildren();
  $('#live-history').replaceChildren();
}

async function request(path, options = {}) {
  const identity = authUser;
  if (!identity) return Response.json({ message: 'เข้าสู่ระบบด้วย Google เพื่อใช้ระบบตอกบัตร' }, { status: 401 });
  const response = await firestoreRequest(path, options);
  if (identity !== authUser) return Response.json({}, { status: 401 });
  if (response.status === 401 || response.status === 403) {
    clearSharedData();
    accessStatus(response.status === 403 ? 'บัญชีนี้ยังไม่ได้รับสิทธิ์ในทีมมีมนต์' : 'เข้าสู่ระบบอีกครั้งเพื่อใช้ระบบตอกบัตร');
  }
  return response;
}

const settings = createSettings({
  request,
  onChange(snapshot) {
    if (snapshot.month !== period.value || !live) return;
    payrollRecords = snapshot.records;
    render();
  },
});

function loadSettings() {
  if (!live) return;
  const key = `${period.value}/${live.isOwner}/${live.memberId}`;
  if (key === settingsKey) return;
  settingsKey = key;
  payrollRecords = {};
  settings.load(period.value, { isOwner: live.isOwner, memberId: live.memberId }).then((snapshot) => {
    if (!snapshot && settingsKey === key) settingsKey = '';
  });
}

function acceptSnapshot(snapshot) {
  if (!isAppOwner(authUser) || !snapshot.isOwner) return;
  live = snapshot;
  snapshotTime = performance.now();
  activePeople = new Set(snapshot.sessions.find((entry) => !entry.voided && entry.endedAt === null)?.participants);
  updatePeriods();
  aggregates = summarizeMonth(snapshot.sessions, period.value, serverTime());
  accessStatus('ผู้ดูแลทีมมีมนต์');
  loadSettings();
  render();
}

for (const player of players) {
  player.addEventListener('click', () => {
    selected = player.dataset.character;
    previewPose = null;
    render();
  });
}

period.addEventListener('change', () => {
  loadSettings();
  aggregates = live ? summarizeMonth(live.sessions, period.value, serverTime()) : {};
  render();
});

$('#pose-button').addEventListener('click', () => {
  poseIndex = (poseIndex + 1) % poseGallery.length;
  previewPose = { pose: poseGallery[poseIndex], id: selected, until: performance.now() + 9_000 };
  renderSprites();
});

$('#settings-button').addEventListener('click', () => settings.open());

$('#reward-button').addEventListener('click', () => {
  const payroll = activePayroll();
  if (!payroll) return;
  text($('#reward-context'), `${characters[selected]} · ${activeMonth()}`);
  text($('#reward-total'), currency.format(payroll.total));
  rewardCards($('#reward-list'), payroll.components);
  rewardDialog.showModal();
  document.body.classList.add('dialog-open');
});

for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => document.getElementById(button.dataset.close).close());
}
rewardDialog.addEventListener('close', () => document.body.classList.remove('dialog-open'));

async function initializeAuth() {
  try {
    const [authModule, sdk] = await Promise.all([
      import('/firebase-auth.js'),
      import('https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js'),
    ]);
    authApi = authModule;
    const db = sdk.getFirestore(authApi.auth.app, 'ai-studio-remixtaithaiapp-75e1f35e-2cc5-45a8-8a42-e4a81ea8cffb');
    firestoreRequest = createMeemonRequest({ db, sdk, getUser: () => authUser });
    authApi.subscribeAuth((user) => {
      if (!isAppOwner(user)) {
        releaseApp();
        window.location.replace('/app-access/?app=meemon&next=%2Fmeemon%2F');
        return;
      }
      if (user.uid === authUser?.uid) return;
      authUser = user;
      clearSharedData();
      $('#meemon-loading').hidden = true;
      $('#meemon-app').hidden = false;
      accessStatus('กำลังเชื่อมต่อข้อมูลทีม…');
      if (clock) clock.refresh({ clear: true });
      else clock = initializeLiveClock(acceptSnapshot, { request });
    });
  } catch {
    text($('#meemon-loading'), 'ระบบล็อกอินยังไม่พร้อม ลองโหลดหน้าใหม่');
  }
}
$('#sign-out').addEventListener('click', async () => {
  try {
    await authApi.logout();
  } catch {
    accessStatus('ออกจากระบบไม่สำเร็จ ลองอีกครั้ง');
  }
});

motion.addEventListener('change', setAnimation);
document.addEventListener('visibilitychange', setAnimation);
window.addEventListener('pagehide', releaseApp);
window.addEventListener('pageshow', event => { if (event.persisted) window.location.reload(); });
drawStage($('#stage-art'));
showPayrollAllocations();
initializeChart();
updatePeriods();
render();
setAnimation();
initializeAuth();
