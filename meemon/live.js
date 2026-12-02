const names = { nay: 'เน', taithai: 'ไทยไทย', phone: 'โฟน' };
const actions = { start: 'เริ่มไลฟ์', stop: 'หยุดไลฟ์', edit: 'แก้ไขไลฟ์', void: 'ยกเลิกรายการ' };
const displayDate = new Intl.DateTimeFormat('th-TH', {
  timeZone: 'Asia/Bangkok',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
const pageSize = 8;
const bangkokOffset = 7 * 60 * 60 * 1000;

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function dateText(value) {
  return value === null ? 'ยังไม่หยุด' : displayDate.format(new Date(value));
}

function personText(participants) {
  return participants.map((id) => names[id]).filter(Boolean).join(', ');
}

function elapsedText(duration) {
  const seconds = Math.max(0, Math.floor(duration / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((piece) => String(piece).padStart(2, '0'))
    .join(':');
}

function dateInputValue(value) {
  return value === null ? '' : new Date(value + bangkokOffset).toISOString().slice(0, 19);
}

function parseDateInput(value, original) {
  if (!value) return null;
  // Keep the original milliseconds when the visible date and time were left untouched.
  if (value === dateInputValue(original) || `${value}:00` === dateInputValue(original)) return original;
  return Date.parse(`${value}+07:00`);
}

function picker(fieldset, initial = []) {
  const row = element('div', 'live-people');
  for (const [id, name] of Object.entries(names)) {
    const label = element('label', 'live-person');
    label.dataset.person = id;
    const input = element('input');
    input.type = 'checkbox';
    input.name = 'participant';
    input.value = id;
    input.checked = initial.includes(id);
    label.append(input, element('span', 'live-person-label', name));
    row.append(label);
  }
  fieldset.append(row);
  return row;
}

function picked(container) {
  return [...container.querySelectorAll('input:checked')].map(({ value }) => value);
}

function changedFields(before, after) {
  const changes = [];
  if (before?.startedAt !== after.startedAt) {
    changes.push(['เวลาเริ่ม', before ? dateText(before.startedAt) : '—', dateText(after.startedAt)]);
  }
  if ((before?.endedAt ?? null) !== after.endedAt) {
    changes.push(['เวลาหยุด', before ? dateText(before.endedAt) : '—', dateText(after.endedAt)]);
  }
  const previousPeople = before ? personText(before.participants) : '—';
  const people = personText(after.participants);
  if (previousPeople !== people) changes.push(['คนที่ไลฟ์', previousPeople, people]);
  if (before && before.voided !== after.voided) {
    changes.push(['สถานะ', before.voided ? 'ยกเลิกแล้ว' : 'นับชั่วโมง', after.voided ? 'ยกเลิกแล้ว' : 'นับชั่วโมง']);
  }
  return changes;
}

async function fetchLive(send, path, { method = 'GET', body } = {}) {
  const response = await send(`/api/live${path}`, {
    method,
    cache: 'no-store',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    const accessMessage = response.status === 401 || response.status === 403
      ? 'เข้าสู่ระบบด้วยบัญชีที่ได้รับสิทธิ์ แล้วลองใหม่อีกครั้ง'
      : 'เชื่อมต่อสมุดไลฟ์ไม่สำเร็จ ลองใหม่อีกครั้ง';
    throw Object.assign(new Error(result?.message || accessMessage), { status: response.status });
  }
  return result;
}

export function initializeLiveClock(onChange = () => {}, { request = (path, options) => window.fetch(path, options) } = {}) {
  const clock = document.querySelector('#live-clock');
  if (!clock) return;
  let history = document.querySelector('#live-history');
  if (!history) {
    history = element('section');
    history.id = 'live-history';
    clock.after(history);
  }

  clock.classList.add('live-clock');
  clock.setAttribute('aria-labelledby', 'live-clock-title');
  clock.innerHTML = `
    <div class="live-head">
      <div class="live-heading">
        <span class="live-glyph" aria-hidden="true"><i></i></span>
        <div><h2 id="live-clock-title">ตอกบัตรไลฟ์</h2><p id="live-note">กำลังเชื่อมต่อสมุดไลฟ์…</p></div>
      </div>
      <div class="live-active" id="live-active" hidden>
        <strong id="live-timer" aria-label="เวลาไลฟ์ที่ผ่านไป">00:00:00</strong>
        <span id="live-participants"></span>
      </div>
      <div class="live-controls">
        <button class="button button-quiet" id="live-retry" type="button" hidden>ลองใหม่</button>
        <button class="button button-main" id="live-prepare" type="button" aria-expanded="false" aria-controls="live-picker" hidden>เลือกคนไลฟ์</button>
        <button class="button button-quiet" id="live-adjust" type="button" hidden>แก้เวลา</button>
        <button class="button live-stop" id="live-stop" type="button" hidden>หยุดไลฟ์</button>
      </div>
    </div>
    <form id="live-picker" class="live-picker" hidden>
      <fieldset id="live-picker-people"><legend>ใครขึ้นไลฟ์บ้าง?</legend></fieldset>
      <div class="live-controls">
        <button class="button button-quiet" id="live-picker-cancel" type="button">ยกเลิก</button>
        <button class="button button-main" id="live-start" type="submit" disabled>เริ่มไลฟ์</button>
      </div>
    </form>
    <p class="live-message" role="status" id="live-message"></p>
  `;

  history.classList.add('live-history');
  history.setAttribute('aria-labelledby', 'live-history-title');
  history.innerHTML = `
    <div class="live-history-head">
      <div><h2 id="live-history-title">สมุดไลฟ์</h2><p>รายการไลฟ์และประวัติการแก้ไขของทีม</p></div>
      <div class="live-tabs" aria-label="มุมมองสมุดไลฟ์" role="group">
        <button class="button button-quiet" type="button" aria-pressed="true" data-view="sessions">รอบไลฟ์</button>
        <button class="button button-quiet" type="button" aria-pressed="false" data-view="events">ประวัติการแก้ไข</button>
      </div>
    </div>
    <div class="live-history-content" id="live-history-content"></div>
    <button class="button button-quiet live-more" id="live-more" type="button" hidden>ดูเพิ่ม</button>
    <dialog id="live-edit" class="game-dialog live-edit-dialog" aria-labelledby="live-edit-title">
      <form id="live-edit-form">
        <div class="dialog-header">
          <div><h2 id="live-edit-title">แก้ไขรอบไลฟ์</h2><p>เวลาประเทศไทย (UTC+7)</p></div>
          <button class="close-button" id="live-edit-close" type="button" aria-label="ปิด">×</button>
        </div>
        <fieldset id="live-edit-people"><legend>คนที่ไลฟ์</legend></fieldset>
        <div class="live-edit-times">
          <label>เวลาเริ่ม<input id="live-edit-started" type="datetime-local" step="1" required></label>
          <label>เวลาหยุด<input id="live-edit-ended" type="datetime-local" step="1"></label>
        </div>
        <label class="live-reason">เหตุผลที่แก้ไข<textarea id="live-edit-reason" rows="2" maxlength="500" required placeholder="เช่น ลืมกดหยุดไลฟ์"></textarea></label>
        <label class="live-void"><input id="live-edit-void" type="checkbox"> ยกเลิกรอบนี้และไม่นับชั่วโมง</label>
        <p class="live-message" id="live-edit-message" role="status"></p>
        <div class="dialog-actions">
          <button class="button button-quiet" id="live-edit-cancel" type="button">กลับ</button>
          <button class="button button-main" id="live-edit-submit" type="submit">บันทึกการแก้ไข</button>
        </div>
      </form>
    </dialog>
  `;

  const get = (id) => document.getElementById(id);
  const startForm = get('live-picker');
  const choosePeople = picker(get('live-picker-people'));
  const startButton = get('live-start');
  const adjustButton = get('live-adjust');
  const stopButton = get('live-stop');
  const prepareButton = get('live-prepare');
  const retryButton = get('live-retry');
  const activeBlock = get('live-active');
  const timer = get('live-timer');
  const note = get('live-note');
  const message = get('live-message');
  const historyContent = get('live-history-content');
  const tabs = [...history.querySelectorAll('[data-view]')];
  const more = get('live-more');
  const editDialog = get('live-edit');
  const editForm = get('live-edit-form');
  const editPeople = get('live-edit-people');
  const editStarted = get('live-edit-started');
  const editEnded = get('live-edit-ended');
  const editReason = get('live-edit-reason');
  const editVoid = get('live-edit-void');
  const editSave = get('live-edit-submit');
  const editMessage = get('live-edit-message');

  let snapshot;
  let editing;
  let loading = true;
  let connecting = false;
  let loadProblem = '';
  let snapshotTime = 0;
  let requestVersion = 0;
  let destroyed = false;
  let busy = false;
  let view = 'sessions';
  let visibleCount = pageSize;
  let cancelFocus;

  function activeSession() {
    return snapshot?.sessions.find(({ endedAt, voided }) => endedAt === null && !voided);
  }

  function setNotice(node, value, error = false) {
    node.textContent = value;
    node.classList.toggle('live-error', error);
  }

  function expandPicker(expanded) {
    startForm.hidden = !expanded;
    prepareButton.setAttribute('aria-expanded', String(expanded));
  }

  function updateTimer() {
    const active = activeSession();
    if (!active) return;
    timer.textContent = elapsedText(snapshot.serverNow + performance.now() - snapshotTime - active.startedAt);
  }

  function renderClock() {
    const active = activeSession();
    activeBlock.hidden = !active;
    clock.dataset.active = String(Boolean(active));
    stopButton.hidden = !active;
    adjustButton.hidden = !active;
    prepareButton.hidden = !snapshot || Boolean(active);
    retryButton.hidden = !loadProblem;
    retryButton.disabled = connecting;
    stopButton.disabled = busy || Boolean(loadProblem);
    adjustButton.disabled = busy || Boolean(loadProblem);
    prepareButton.disabled = busy || Boolean(loadProblem);
    startButton.disabled = busy || Boolean(loadProblem) || picked(choosePeople).length === 0;
    if (active) {
      expandPicker(false);
      get('live-participants').textContent = personText(active.participants);
      updateTimer();
    }
    note.textContent = loadProblem || (active ? 'กำลังไลฟ์' : 'ยังไม่มีไลฟ์ที่กำลังดำเนินอยู่');
    if (loading && !snapshot) note.textContent = 'กำลังเชื่อมต่อสมุดไลฟ์…';
  }

  function sessionRow(session) {
    const row = element('li', 'live-session-row');
    const main = element('div', 'live-row-main');
    const title = element('div', 'live-row-title');
    const state = session.voided ? 'ยกเลิกแล้ว' : session.endedAt === null ? 'กำลังไลฟ์' : 'จบไลฟ์';
    title.append(element('strong', '', personText(session.participants)), element('span', 'live-status-tag', state));
    if (!session.voided && session.endedAt !== null) {
      title.append(element('span', 'live-session-duration', elapsedText(session.endedAt - session.startedAt)));
    }
    const times = `เริ่ม ${dateText(session.startedAt)} · ${session.endedAt === null ? 'ยังไม่หยุด' : `หยุด ${dateText(session.endedAt)}`}`;
    main.append(title, element('p', '', times));
    row.append(main);
    const edit = element('button', 'button button-quiet', session.voided ? 'คืนรายการ' : 'แก้ไข');
    edit.type = 'button';
    const action = session.voided ? 'คืนรายการไลฟ์ของ' : 'แก้ไขรอบไลฟ์ของ';
    edit.setAttribute('aria-label', `${action} ${personText(session.participants)} เริ่ม ${dateText(session.startedAt)}`);
    edit.addEventListener('click', () => openEdit(session, edit));
    row.append(edit);
    return row;
  }

  function eventRow(event) {
    const row = element('li', 'live-event-row');
    row.dataset.event = event.type;
    const heading = element('div', 'live-event-heading');
    const time = element('time', '', dateText(event.at));
    time.dateTime = new Date(event.at).toISOString();
    heading.append(element('strong', '', actions[event.type] || 'อัปเดตไลฟ์'), time);
    row.append(heading, element('p', '', `${event.actor || 'สมาชิกทีม'} · ${personText(event.after.participants)}`));
    if (event.reason) row.append(element('p', 'live-event-reason', `เหตุผล ${event.reason}`));
    const changes = changedFields(event.before, event.after);
    if (changes.length) {
      const fields = element('dl', 'live-changes');
      for (const [label, before, after] of changes) {
        const values = element('dd');
        values.append(element('span', 'live-previous', before), element('span', 'live-direction', '→'), element('strong', '', after));
        fields.append(element('dt', '', label), values);
      }
      row.append(fields);
    }
    return row;
  }

  function renderHistory() {
    const data = snapshot?.[view] || [];
    more.hidden = data.length <= visibleCount;
    if (!data.length) {
      const empty = loadProblem || (loading ? 'กำลังโหลด…' : view === 'sessions' ? 'ยังไม่มีรอบไลฟ์ที่บันทึกไว้' : 'ยังไม่มีประวัติการเปลี่ยนแปลง');
      historyContent.replaceChildren(element('p', 'live-empty', empty));
      return;
    }
    const rows = element('ol', 'live-records');
    rows.append(...data.slice(0, visibleCount).map(view === 'sessions' ? sessionRow : eventRow));
    historyContent.replaceChildren(rows);
  }

  async function refresh({ clear = false } = {}) {
    if (destroyed) return;
    const version = ++requestVersion;
    connecting = true;
    if (clear) {
      snapshot = undefined;
      loadProblem = '';
      loading = true;
      expandPicker(false);
      startForm.reset();
      setNotice(message, '');
      if (editDialog.open) editDialog.close();
      renderClock();
      renderHistory();
    }
    try {
      const result = await fetchLive(request, '');
      if (version !== requestVersion) return;
      if (!Number.isFinite(result.serverNow) || !Array.isArray(result.sessions) || !Array.isArray(result.events)) throw new Error('อ่านข้อมูลสมุดไลฟ์ไม่สำเร็จ');
      const changed = !snapshot || snapshot.sessions.length !== result.sessions.length || snapshot.events.length !== result.events.length
        || snapshot.events[0]?.id !== result.events[0]?.id;
      snapshot = result;
      snapshotTime = performance.now();
      loadProblem = '';
      loading = false;
      renderClock();
      if (changed) renderHistory();
      onChange(result);
    } catch (error) {
      if (version !== requestVersion) return;
      loadProblem = error instanceof TypeError ? 'ยังติดต่อสมุดไลฟ์ไม่ได้ ตรวจการเชื่อมต่อแล้วลองใหม่' : error.message;
      if (error.status === 401 || error.status === 403) {
        snapshot = undefined;
        expandPicker(false);
      }
      loading = false;
      renderClock();
      if (!snapshot) renderHistory();
    } finally {
      if (version === requestVersion) {
        connecting = false;
        retryButton.disabled = false;
      }
    }
  }

  function openEdit(session, trigger) {
    if (busy || loadProblem) return;
    editing = session;
    cancelFocus = trigger;
    editPeople.querySelector('.live-people')?.remove();
    picker(editPeople, session.participants);
    editStarted.value = dateInputValue(session.startedAt);
    editEnded.value = dateInputValue(session.endedAt);
    editEnded.required = session.endedAt !== null;
    editReason.value = '';
    editVoid.checked = false;
    editSave.textContent = session.voided ? 'คืนรายการและนับชั่วโมง' : 'บันทึกการแก้ไข';
    setNotice(editMessage, '');
    editDialog.showModal();
  }

  async function mutate(path, method, payload, success, notice = message) {
    if (busy || loadProblem) return false;
    busy = true;
    editSave.disabled = true;
    setNotice(notice, '');
    renderClock();
    try {
      await fetchLive(request, path, { method, body: payload });
      setNotice(message, success);
      await refresh();
      return true;
    } catch (error) {
      const feedback = error instanceof TypeError ? 'ยังยืนยันผลการบันทึกไม่ได้ กรุณาตรวจรายการก่อนกดซ้ำ' : error.message;
      setNotice(notice, feedback, true);
      await refresh();
      return false;
    } finally {
      busy = false;
      editSave.disabled = false;
      renderClock();
    }
  }

  prepareButton.addEventListener('click', () => {
    expandPicker(startForm.hidden);
    if (!startForm.hidden) choosePeople.querySelector('input').focus();
    setNotice(message, '');
  });

  get('live-picker-cancel').addEventListener('click', () => {
    expandPicker(false);
    prepareButton.focus();
  });

  choosePeople.addEventListener('change', renderClock);
  startForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const participants = picked(choosePeople);
    if (!participants.length) return;
    if (await mutate('/start', 'POST', { participants }, 'เริ่มจับเวลาไลฟ์แล้ว')) {
      startForm.reset();
      expandPicker(false);
      if (!stopButton.hidden) stopButton.focus();
    }
  });

  stopButton.addEventListener('click', async () => {
    const active = activeSession();
    if (!active) return;
    if (await mutate('/stop', 'POST', { id: active.id, revision: active.revision }, 'หยุดไลฟ์และบันทึกเวลาแล้ว')) {
      if (!prepareButton.hidden) prepareButton.focus();
    }
  });

  adjustButton.addEventListener('click', () => {
    const active = activeSession();
    if (active) openEdit(active, adjustButton);
  });

  editVoid.addEventListener('change', () => {
    editPeople.disabled = editVoid.checked;
    editStarted.disabled = editVoid.checked;
    editEnded.disabled = editVoid.checked;
    editSave.textContent = editVoid.checked
      ? 'ยกเลิกรอบไลฟ์นี้'
      : editing.voided
        ? 'คืนรายการและนับชั่วโมง'
        : 'บันทึกการแก้ไข';
  });

  function closeEdit() {
    if (!busy) editDialog.close();
  }

  get('live-edit-close').addEventListener('click', closeEdit);
  get('live-edit-cancel').addEventListener('click', closeEdit);
  editDialog.addEventListener('cancel', (event) => {
    if (busy) event.preventDefault();
  });

  editDialog.addEventListener('close', () => {
    editPeople.disabled = false;
    editStarted.disabled = false;
    editEnded.disabled = false;
    if (cancelFocus?.isConnected && !cancelFocus.hidden) cancelFocus.focus();
    else tabs.find((tab) => tab.dataset.view === view)?.focus();
  });

  editForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const { id, revision } = editing;
    const voided = editVoid.checked;
    const startedAt = voided ? editing.startedAt : parseDateInput(editStarted.value, editing.startedAt);
    const endedAt = voided ? editing.endedAt : parseDateInput(editEnded.value, editing.endedAt);
    const participants = voided ? editing.participants : picked(editPeople);
    const reason = editReason.value.trim();
    if (!participants.length || !reason) {
      setNotice(editMessage, 'เลือกคนที่ไลฟ์อย่างน้อยหนึ่งคนและระบุเหตุผล', true);
      return;
    }
    if (!Number.isFinite(startedAt) || (endedAt !== null && (!Number.isFinite(endedAt) || endedAt < startedAt))) {
      setNotice(editMessage, 'เวลาหยุดต้องเป็นเวลาเดียวกันหรือหลังเวลาเริ่ม', true);
      return;
    }
    if (await mutate(`/${encodeURIComponent(id)}`, 'PATCH', { revision, startedAt, endedAt, participants, reason, voided },
      voided ? 'ยกเลิกรอบไลฟ์และบันทึกประวัติแล้ว' : editing.voided ? 'คืนรายการไลฟ์และบันทึกประวัติแล้ว' : 'บันทึกการแก้ไขและอัปเดตประวัติแล้ว',
      editMessage)) {
      editDialog.close();
    }
  });

  for (const tab of tabs) {
    tab.addEventListener('click', () => {
      view = tab.dataset.view;
      visibleCount = pageSize;
      for (const item of tabs) item.setAttribute('aria-pressed', String(item === tab));
      renderHistory();
    });
  }

  more.addEventListener('click', () => {
    visibleCount += pageSize;
    renderHistory();
  });

  retryButton.addEventListener('click', refresh);
  const now = setInterval(updateTimer, 1000);
  const poll = () => {
    if (!document.hidden && !connecting && !busy) refresh();
  };
  const polling = setInterval(poll, 20000);
  document.addEventListener('visibilitychange', poll);
  renderHistory();
  refresh();

  return {
    refresh,
    destroy() {
      destroyed = true;
      requestVersion += 1;
      snapshot = undefined;
      if (editDialog.open) editDialog.close();
      clearInterval(now);
      clearInterval(polling);
      document.removeEventListener('visibilitychange', poll);
    },
  };
}
