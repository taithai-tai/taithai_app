// Turns a received message into the forwarded copy without re-encoding its body or attachments.
import { createHash } from 'node:crypto';
import { parseMaskAddress } from '../assets/mailmask-rules.js';

export const LOOP_HEADER = 'X-Taithai-Mask';
const MAX_HOPS = 25;
const MAX_NAMES = 5;
const KEEP = /^(?:content-.*|mime-version|subject|date|to|cc|message-id|in-reply-to|references|list-(?:id|unsubscribe|unsubscribe-post)|auto-submitted|importance|x-priority)$/;

export function splitMessage(raw) {
  // latin1 maps every byte to one character, so the original bytes survive a round trip.
  const text = raw.toString('latin1');
  const gap = /\r?\n\r?\n/.exec(text);
  const head = gap ? text.slice(0, gap.index) : text;
  const headers = [];
  for (const line of head.split(/\r?\n/)) {
    if (/^[ \t]/.test(line)) { if (headers.length) headers.at(-1).value += ' ' + line.trim(); continue; }
    const match = /^([!-9;-~]+):(.*)$/.exec(line);
    if (match) headers.push({ name: match[1].toLowerCase(), label: match[1], value: match[2].trim() });
  }
  return { headers, body: gap ? raw.subarray(gap.index + gap[0].length) : Buffer.alloc(0) };
}
const values = (headers, ...names) => headers.filter(header => names.includes(header.name)).map(header => header.value);
const addresses = value => value.match(/[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+/g) || [];

/** Prefer the address the server delivered to: To may be a list address, and Bcc is not in it at all. */
export function maskRecipients(headers) {
  const delivered = [
    ...values(headers, 'delivered-to', 'x-original-to', 'envelope-to', 'x-envelope-to').flatMap(addresses),
    ...values(headers, 'received').flatMap(value => [...value.matchAll(/\bfor\s+<?([^\s<>;]+@[^\s<>;]+)>?/gi)].map(match => match[1]))
  ];
  for (const list of [delivered, values(headers, 'to', 'cc').flatMap(addresses)]) {
    const found = new Map();
    for (const address of list) {
      const mask = parseMaskAddress(address);
      if (mask && !found.has(mask.name)) found.set(mask.name, mask);
    }
    if (found.size) return [...found.values()].slice(0, MAX_NAMES);
  }
  return [];
}
export function isLoop(headers, sender, relayAddress) {
  return headers.some(header => header.name === LOOP_HEADER.toLowerCase())
    || headers.filter(header => header.name === 'received').length > MAX_HOPS
    || String(sender || '').toLowerCase() === relayAddress.toLowerCase();
}
/** The newest Authentication-Results is ours. Forwarding re-signs mail, so a failed sender must stay visible. */
export function senderFailed(headers) {
  return /\bdmarc=fail\b/i.test(values(headers, 'authentication-results')[0] || '');
}
export function deliveryKey(name, { headers, body }) {
  return createHash('sha256').update([name, values(headers, 'message-id')[0] || '', values(headers, 'from')[0] || '', ''].join('\n'))
    .update(body).digest('hex');
}
export function encodeWords(value) {
  const clean = String(value).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim();
  if (/^[\x20-\x7e]*$/.test(clean)) return '"' + clean.replace(/["\\]/g, '\\$&') + '"';
  const parts = []; let part = '';
  for (const char of clean) {
    if (Buffer.byteLength(part + char) > 42) { parts.push(part); part = ''; }
    part += char;
  }
  return [...parts, part].map(text => `=?UTF-8?B?${Buffer.from(text).toString('base64')}?=`).join('\r\n ');
}
const plainAddress = value => /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+$/.test(value || '') ? value : '';
/** Unfolded recipient lists and references can pass the 998 character SMTP line limit. */
function fold(value) {
  const lines = [''];
  for (const word of value.split(/\s+/)) {
    if (lines.at(-1) && lines.at(-1).length + word.length > 200) lines.push(word);
    else lines.push((lines.pop() + ' ' + word).trim());
  }
  return lines.join('\r\n ');
}

export function buildForward({ headers, body }, { sender, mask, relayAddress }) {
  const from = plainAddress(sender?.address);
  const name = String(sender?.name || '').slice(0, 100);
  const who = name && name !== from ? `${name} (${from || 'ไม่ทราบที่อยู่'})` : from || 'ไม่ทราบผู้ส่ง';
  const label = `${senderFailed(headers) ? '⚠ ยืนยันผู้ส่งไม่ได้: ' : ''}${who} ผ่าน Taithai`;
  const reply = values(headers, 'reply-to')[0] || from;
  const lines = [`From: ${encodeWords(label)} <${relayAddress}>`];
  if (reply) lines.push('Reply-To: ' + fold(reply));
  lines.push(`${LOOP_HEADER}: ${mask.address}`);
  for (const header of headers) if (KEEP.test(header.name)) lines.push(`${header.label}: ${fold(header.value)}`);
  return Buffer.concat([Buffer.from(lines.join('\r\n') + '\r\n\r\n', 'latin1'), body]);
}
