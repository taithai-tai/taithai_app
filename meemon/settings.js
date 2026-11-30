import { characters, monthLabel } from './live-stats.js';
import { payrollAllocations } from './payroll.js';

const dateTime = new Intl.DateTimeFormat('th-TH', {
  timeZone: 'Asia/Bangkok',
  dateStyle: 'medium',
  timeStyle: 'short',
});
const currency = new Intl.NumberFormat('th-TH', { style: 'currency', currency: 'THB' });
const number = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 2 });
const payrollFields = [
  { key: 'base', label: 'ฐานเงินเดือนเต็ม 100% (บาท)', name: 'ฐานเงินเดือนเต็ม', max: 100_000_000, format: (value) => currency.format(value) },
  ...payrollAllocations.filter(({ key }) => key === 'work' || key === 'spirit').map(({ key, name, weight }) => ({
    key,
    label: `${name}ที่ให้จริง (0–${weight}%)`,
    name,
    max: weight,
    format: (value) => `${number.format(value)}%`,
  })),
];
const teamFields = [
  { key: 'nay', label: 'อีเมล Google ของเน', name: 'เน' },
  { key: 'phone', label: 'อีเมล Google ของโฟน', name: 'โฟน' },
];

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label, className, type = 'button') {
  const node = element('button', `button ${className}`, label);
  node.type = type;
  return node;
}

async function send(request, path, body) {
  const response = await request(path, {
    method: body ? 'PATCH' : 'GET',
    cache: 'no-store',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const access = response.status === 401 || response.status === 403;
    const message = data?.message || (access ? 'เข้าสู่ระบบด้วยบัญชีที่ได้รับสิทธิ์เพื่อเปิดการตั้งค่า' : 'เชื่อมต่อการตั้งค่าไม่สำเร็จ');
    throw Object.assign(new Error(message), { status: response.status });
  }
  return data;
}

function renderAudit(audits, fields) {
  const details = element('details', 'settings-audit');
  details.append(element('summary', '', `ประวัติการเปลี่ยนแปลง (${audits.length})`));
  if (!audits.length) {
    details.append(element('p', 'settings-hint', 'ยังไม่มีประวัติการเปลี่ยนแปลง'));
    return details;
  }

  const list = element('ol', 'settings-audit-list');
  for (const audit of audits) {
    const item = element('li');
    const header = element('div', 'settings-audit-head');
    const time = element('time', '', dateTime.format(audit.at));
    time.dateTime = new Date(audit.at).toISOString();
    header.append(element('strong', '', audit.actor || 'ผู้ดูแล'), time);
    item.append(header);
    if (audit.reason) item.append(element('p', 'settings-reason', audit.reason));
    const changes = element('dl', 'settings-changes');
    for (const field of fields) {
      const before = audit.before?.[field.key] ?? null;
      const after = audit.after?.[field.key] ?? null;
      if (before === after) continue;
      const format = field.format ?? ((value) => value);
      const values = element('dd');
      values.append(
        element('span', 'settings-before', before === null ? '—' : format(before)),
        element('span', 'settings-arrow', '→'),
        element('strong', '', after === null ? '—' : format(after)),
      );
      changes.append(element('dt', '', field.name), values);
    }
    if (changes.childElementCount) item.append(changes);
    list.append(item);
  }
  details.append(list);
  return details;
}

function labeledField(name, control) {
  const label = element('label', 'settings-field');
  label.append(element('span', '', name), control);
  return label;
}

function reasonField() {
  const reason = element('textarea');
  reason.name = 'reason';
  reason.required = true;
  reason.maxLength = 500;
  reason.rows = 2;
  return labeledField('เหตุผลที่แก้ไข', reason);
}

export function createSettings({ request = (path, options) => window.fetch(path, options), onChange = () => {} } = {}) {
  const dialog = element('dialog', 'game-dialog settings-dialog');
  dialog.setAttribute('aria-labelledby', 'settings-title');
  dialog.innerHTML = `
    <div class="dialog-header">
      <div><h2 id="settings-title">ตั้งค่าทีมและเงินเดือน</h2><p id="settings-period"></p></div>
      <button class="close-button" id="settings-close" type="button" aria-label="ปิด">×</button>
    </div>
    <div class="settings-tabs" id="settings-tabs" role="group" aria-label="หมวดการตั้งค่า">
      <button class="button button-quiet" type="button" data-settings-view="payroll" aria-pressed="true">เงินเดือน</button>
      <button class="button button-quiet" type="button" data-settings-view="team" aria-pressed="false">บัญชีทีม</button>
    </div>
    <div class="settings-content" id="settings-content"></div>
    <p id="settings-notice" class="settings-notice" role="status"></p>
  `;
  document.body.append(dialog);

  const content = dialog.querySelector('#settings-content');
  const tabs = dialog.querySelector('#settings-tabs');
  const period = dialog.querySelector('#settings-period');
  const notice = dialog.querySelector('#settings-notice');
  const views = [...tabs.querySelectorAll('button')];

  let scope;
  let snapshot;
  let team;
  let payrollLoading;
  let teamLoading;
  let payrollError = '';
  let teamError = '';
  let accessVersion = 0;
  let payrollVersion = 0;
  let teamVersion = 0;
  let busy = false;
  let view = 'payroll';
  let selected = 'taithai';

  function setNotice(message = '', error = false) {
    notice.textContent = message;
    notice.classList.toggle('settings-error', error);
  }

  function showRetry(message, retry) {
    const frame = element('div', 'settings-retry');
    const action = button('ลองโหลดใหม่', 'button-quiet');
    action.addEventListener('click', retry);
    frame.append(element('p', 'settings-hint', message), action);
    return frame;
  }

  function footer(label) {
    const frame = element('div', 'settings-actions');
    frame.append(reasonField(), button(label, 'button-main', 'submit'));
    return frame;
  }

  function readOnly(record) {
    if (!record) return element('p', 'settings-hint', 'ยังไม่มีฐานเงินเดือนสำหรับเดือนนี้');
    const details = element('dl', 'settings-readonly');
    for (const field of payrollFields) {
      details.append(element('dt', '', field.name), element('dd', '', field.format(record[field.key])));
    }
    return details;
  }

  function makeForm() {
    const form = element('form', 'settings-form');
    form.addEventListener('input', () => setNotice());
    return form;
  }

  function payrollPanel() {
    if (payrollError) return showRetry(payrollError, () => load(scope.month, scope, { force: true }));
    if (!snapshot) return element('p', 'settings-hint', 'กำลังโหลดข้อมูลเงินเดือน…');

    if (!scope.isOwner) {
      const panel = element('div', 'settings-person-panel');
      panel.append(element('h3', '', characters[scope.memberId]), readOnly(snapshot.records[scope.memberId]));
      if (snapshot.audits?.length) panel.append(renderAudit(snapshot.audits.filter((item) => item.memberId === scope.memberId), payrollFields));
      return panel;
    }

    const panel = element('div', 'settings-person-panel');
    const menu = element('select');
    menu.setAttribute('aria-label', 'สมาชิกที่ตั้งค่าเงินเดือน');
    for (const [id, name] of Object.entries(characters)) {
      const option = element('option', '', name);
      option.value = id;
      option.selected = id === selected;
      menu.append(option);
    }
    menu.addEventListener('change', () => {
      selected = menu.value;
      setNotice();
      render();
      content.querySelector('select')?.focus();
    });
    panel.append(labeledField('สมาชิก', menu));

    const form = makeForm();
    const person = selected;
    const month = scope.month;
    const record = snapshot.records[person];
    const fields = element('div', 'settings-pay-fields');
    for (const field of payrollFields) {
      const input = element('input');
      input.name = field.key;
      input.type = 'number';
      input.min = '0';
      input.max = String(field.max);
      input.step = '0.01';
      input.required = true;
      input.setAttribute('inputmode', 'decimal');
      input.value = record?.[field.key] ?? (field.key === 'base' ? '' : 0);
      fields.append(labeledField(field.label, input));
    }
    form.append(fields, footer('บันทึกเงินเดือน'));
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const { elements } = form;
      const reason = elements.namedItem('reason').value.trim();
      if (!reason) {
        setNotice('ระบุเหตุผลก่อนบันทึก', true);
        return;
      }
      const values = Object.fromEntries(payrollFields.map(({ key }) => [key, elements.namedItem(key).valueAsNumber]));
      await save(form, '/api/live/settings', { month, person, ...values, revision: record?.revision ?? 0, reason },
        async ({ record: saved }) => {
          if (scope.month !== month || !saved) return;
          snapshot = { ...snapshot, records: { ...snapshot.records, [person]: saved } };
          onChange(snapshot);
          await load(month, scope, { force: true });
        }, 'บันทึกข้อมูลเงินเดือนแล้ว');
    });
    panel.append(form, renderAudit((snapshot.audits ?? []).filter((item) => item.memberId === selected), payrollFields));
    return panel;
  }

  function teamPanel() {
    if (teamError) return showRetry(teamError, () => loadTeam({ force: true }));
    if (!team) return element('p', 'settings-hint', 'กำลังโหลดข้อมูลบัญชีทีม…');

    const panel = element('div', 'settings-team-panel');
    panel.append(element('p', 'settings-hint', 'ใช้อีเมลบัญชี Google ที่สมาชิกใช้เข้าสู่ระบบ เว้นว่างเพื่อถอนสิทธิ์'));
    const form = makeForm();
    for (const field of teamFields) {
      const input = element('input');
      input.name = field.key;
      input.type = 'email';
      input.maxLength = 254;
      input.autocomplete = 'off';
      input.value = team.members[field.key] ?? '';
      form.append(labeledField(field.label, input));
    }
    form.append(footer('บันทึกบัญชีทีม'));
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const { elements } = form;
      const reason = elements.namedItem('reason').value.trim();
      if (!reason) {
        setNotice('ระบุเหตุผลก่อนบันทึก', true);
        return;
      }
      const members = Object.fromEntries(teamFields.map(({ key }) => [key, elements.namedItem(key).value.trim() || null]));
      await save(form, '/api/live/team', { members, revision: team.revision, reason },
        async () => loadTeam({ force: true }), 'บันทึกสิทธิ์บัญชีทีมแล้ว');
    });
    panel.append(form, renderAudit(team.audits ?? [], teamFields));
    return panel;
  }

  function render() {
    tabs.hidden = !scope?.isOwner;
    for (const tab of views) {
      tab.setAttribute('aria-pressed', String(tab.dataset.settingsView === view));
      tab.disabled = busy;
    }
    if (!scope) {
      period.textContent = '';
      content.replaceChildren(element('p', 'settings-hint', 'เข้าสู่ระบบเพื่อเปิดการตั้งค่า'));
      return;
    }
    period.textContent = view === 'team' ? '' : monthLabel(scope.month);
    content.replaceChildren(view === 'team' && scope.isOwner ? teamPanel() : payrollPanel());
  }

  function changeScope(next) {
    if (scope?.memberId !== next.memberId || scope?.isOwner !== next.isOwner) {
      accessVersion += 1;
      team = undefined;
      teamError = '';
      teamLoading = undefined;
      busy = false;
      setNotice();
      view = 'payroll';
      selected = 'taithai';
    }
    if (scope?.month !== next.month) {
      snapshot = undefined;
      payrollError = '';
    }
    scope = next;
  }

  function load(month, { isOwner = false, memberId } = {}, { force = false } = {}) {
    if (!month || (!isOwner && !characters[memberId])) {
      reset();
      return Promise.resolve(null);
    }

    const same = scope?.month === month && scope?.isOwner === isOwner && scope?.memberId === memberId;
    if (same && !force) {
      if (payrollLoading) return payrollLoading;
      if (snapshot && !payrollError) return Promise.resolve(snapshot);
    }

    if (!same && (scope?.isOwner !== isOwner || scope?.memberId !== memberId)) snapshot = undefined;
    changeScope({ month, isOwner, memberId });
    const access = accessVersion;
    const version = ++payrollVersion;
    payrollError = '';
    if (dialog.open) render();

    payrollLoading = (async () => {
      try {
        const data = await send(request, `/api/live/settings?month=${encodeURIComponent(month)}`);
        if (access !== accessVersion || version !== payrollVersion) return null;
        if (!data.records || !Array.isArray(data.audits)) throw new Error('อ่านข้อมูลเงินเดือนจากระบบไม่ได้');
        snapshot = { month, ...data };
        if (dialog.open) render();
        onChange(snapshot);
        return snapshot;
      } catch (error) {
        if (access !== accessVersion || version !== payrollVersion) return null;
        if (error.status === 401 || error.status === 403) snapshot = undefined;
        payrollError = error instanceof TypeError ? 'เชื่อมต่อข้อมูลเงินเดือนไม่สำเร็จ' : error.message;
        if (dialog.open) render();
        return null;
      } finally {
        if (access === accessVersion && version === payrollVersion) payrollLoading = undefined;
      }
    })();
    return payrollLoading;
  }

  function loadTeam({ force = false } = {}) {
    if (!scope?.isOwner) return Promise.resolve(null);
    if (!force && teamLoading) return teamLoading;
    if (!force && team && !teamError) return Promise.resolve(team);
    const access = accessVersion;
    const version = ++teamVersion;
    teamError = '';
    if (dialog.open && view === 'team') render();
    teamLoading = (async () => {
      try {
        const data = await send(request, '/api/live/team');
        if (access !== accessVersion || version !== teamVersion) return null;
        if (!data.members || !Array.isArray(data.audits)) throw new Error('อ่านข้อมูลบัญชีทีมจากระบบไม่ได้');
        team = data;
        if (dialog.open && view === 'team') render();
        return team;
      } catch (error) {
        if (access !== accessVersion || version !== teamVersion) return null;
        if (error.status === 401 || error.status === 403) team = undefined;
        teamError = error instanceof TypeError ? 'เชื่อมต่อข้อมูลบัญชีทีมไม่สำเร็จ' : error.message;
        if (dialog.open && view === 'team') render();
        return null;
      } finally {
        if (access === accessVersion && version === teamVersion) teamLoading = undefined;
      }
    })();
    return teamLoading;
  }

  async function save(form, path, payload, reload, success) {
    if (busy) return;
    const access = accessVersion;
    busy = true;
    setNotice('กำลังบันทึก…');
    for (const control of [...form.elements, ...views]) control.disabled = true;
    const member = content.querySelector('select');
    if (member) member.disabled = true;
    try {
      const data = await send(request, path, payload);
      if (access !== accessVersion) return;
      await reload(data);
      if (access === accessVersion) setNotice(success);
    } catch (error) {
      if (access !== accessVersion) return;
      setNotice(error instanceof TypeError ? 'ยังยืนยันผลการบันทึกไม่ได้ กรุณาตรวจข้อมูลล่าสุดก่อนลองใหม่' : error.message, true);
      if ([401, 403, 409].includes(error.status) && !form.querySelector('[data-settings-retry]')) {
        const refresh = button('โหลดข้อมูลล่าสุด', 'button-quiet');
        refresh.dataset.settingsRetry = '';
        refresh.addEventListener('click', async () => {
          setNotice();
          if (view === 'team') await loadTeam({ force: true });
          else if (scope) await load(scope.month, scope, { force: true });
        });
        form.append(refresh);
      }
    } finally {
      if (access === accessVersion) {
        busy = false;
        for (const control of [...form.elements, ...views]) control.disabled = false;
        if (member) member.disabled = false;
      }
    }
  }

  function reset() {
    accessVersion += 1;
    payrollVersion += 1;
    teamVersion += 1;
    scope = undefined;
    snapshot = undefined;
    team = undefined;
    payrollLoading = undefined;
    teamLoading = undefined;
    payrollError = '';
    teamError = '';
    busy = false;
    view = 'payroll';
    selected = 'taithai';
    setNotice();
    if (dialog.open) dialog.close();
    render();
  }

  dialog.querySelector('#settings-close').addEventListener('click', () => {
    if (!busy) dialog.close();
  });
  dialog.addEventListener('cancel', (event) => {
    if (busy) event.preventDefault();
  });
  for (const tab of views) {
    tab.addEventListener('click', () => {
      view = tab.dataset.settingsView;
      setNotice();
      render();
      if (view === 'team') loadTeam();
    });
  }

  return {
    load,
    open() {
      setNotice();
      render();
      if (!dialog.open) dialog.showModal();
      if (view === 'team') loadTeam();
    },
    reset,
  };
}
