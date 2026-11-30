import { targetMinutes } from './payroll.js';

const timezoneOffset = 7 * 60 * 60 * 1000;
const millisecondsPerMinute = 60_000;
const names = Object.freeze({ nay: 'เน', taithai: 'ไทยไทย', phone: 'โฟน' });
const monthFormatter = new Intl.DateTimeFormat('th-TH', {
  timeZone: 'Asia/Bangkok', year: 'numeric', month: 'long',
});

export const characters = names;

export function monthKey(timestamp) {
  return new Date(timestamp + timezoneOffset).toISOString().slice(0, 7);
}

export function monthStart(key, offset = 0) {
  const [year, month] = key.split('-').map(Number);
  return Date.UTC(year, month - 1 + offset, 1) - timezoneOffset;
}

export function monthLabel(key) {
  return monthFormatter.format(monthStart(key));
}

export function availableMonths(sessions, now) {
  const current = monthKey(now);
  const keys = new Set([current, monthKey(monthStart(current, -1)), monthKey(monthStart(current, -2))]);

  for (const session of sessions) {
    if (session.voided) continue;
    const lastMonth = monthKey(Math.max(session.startedAt, (session.endedAt ?? now) - 1));
    let key = monthKey(session.startedAt);
    while (key <= lastMonth) {
      keys.add(key);
      key = monthKey(monthStart(key, 1));
    }
  }

  return [...keys].sort().reverse();
}

function uniqueDuration(intervals) {
  let cursor = -Infinity;
  let total = 0;
  for (const [start, end] of intervals.sort(([a], [b]) => a - b)) {
    total += Math.max(0, end - Math.max(start, cursor));
    cursor = Math.max(cursor, end);
  }
  return total;
}

export function summarizeMonth(sessions, key, now) {
  const start = monthStart(key);
  const end = monthStart(key, 1);
  const intervals = Object.fromEntries(Object.keys(names).map((id) => [id, []]));

  for (const session of sessions) {
    if (session.voided) continue;
    const from = Math.max(start, session.startedAt);
    const to = Math.min(end, session.endedAt ?? now);
    if (to <= from) continue;
    for (const participant of session.participants) intervals[participant]?.push([from, to]);
  }

  return Object.fromEntries(Object.entries(intervals).map(([id, spans]) => [
    id, Math.floor(uniqueDuration(spans) / millisecondsPerMinute),
  ]));
}

export function progressFor(minutes) {
  const earned = (minutes / targetMinutes) * 100;
  return { earned, remaining: Math.max(0, 100 - earned), bar: Math.min(earned, 100) };
}

export function formatTime(minutes) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return [hours && `${hours} ชม.`, remainder && `${remainder} นาที`].filter(Boolean).join(' ') || '0 ชม.';
}
