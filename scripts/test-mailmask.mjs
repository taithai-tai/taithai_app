import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import nodemailer from 'nodemailer';
import { parseMaskAddress, nameProblem, cleanDestination, RESERVED_NAMES } from '../assets/mailmask-rules.js';
import { splitMessage, maskRecipients, isLoop, deliveryKey, buildForward, encodeWords } from '../server-lib/mailmask-message.js';
import { createMailbox, relayInbox } from '../server-lib/mailmask-relay.js';
import { createHandler, readConfig } from '../api/mailmask.js';
import { createAppGate } from '../server-lib/site-app-gate.js';
import { normalizeAppSettings, getDiscoverableApps } from '../assets/site-app-catalog.js';

const RELAY = 'mask-relay@taithai.app';
const mail = (headers, body = 'Hello\r\n') => Buffer.concat([Buffer.from(headers.join('\r\n') + '\r\n\r\n'), Buffer.from(body)]);

test('everything before the first dot selects the mask', () => {
  for (const [address, name, tag] of [
    ['mali.shop@taithai.app', 'mali', 'shop'], ['Mali.SHOP@Taithai.App', 'mali', 'shop'],
    ['mali.shop.2026@taithai.app', 'mali', 'shop.2026'], ['mali-b.a+b_c@taithai.app', 'mali-b', 'a+b_c']
  ]) { const mask = parseMaskAddress(address); assert.equal(mask?.name, name, address); assert.equal(mask.tag, tag); }
  for (const address of ['mali@taithai.app', 'mali.@taithai.app', '.shop@taithai.app', 'mali..shop@taithai.app', 'mali.shop@gmail.com',
    'mali.shop@taithai.app.evil.com', 'mali.shop@mail.taithai.app', 'admin.shop@taithai.app', 'postmaster.x@taithai.app', 'ab.shop@taithai.app',
    'mali.ร้าน@taithai.app', `mali.${'x'.repeat(70)}@taithai.app`, '', null]) assert.equal(parseMaskAddress(address), null, String(address));
});

test('names and destinations are restricted, and the database reserves the same words', () => {
  for (const name of ['abc', 'mali-2', ' MALI ', 'x'.repeat(30)]) assert.equal(nameProblem(name), '', name);
  for (const name of ['ab', 'a.b', '-abc', 'abc-', 'a--b', 'มะลิ', 'x'.repeat(31), '']) assert.equal(nameProblem(name), 'INVALID_MASK', name);
  for (const name of ['admin', 'support', 'postmaster', 'official', 'Mask-Relay']) assert.equal(nameProblem(name), 'MASK_TAKEN', name);
  assert.equal(cleanDestination(' You.Name+x@Gmail.com '), 'you.name+x@gmail.com');
  for (const email of ['you@taithai.app', 'you@gmail.com.evil.com', 'a@b@gmail.com', 'you@gmail.com,b@gmail.com', 'you@gmail.com\r\nBcc: b@gmail.com']) assert.equal(cleanDestination(email), '', email);
  const sql = readFileSync(new URL('./supabase/015-mailmask.sql', import.meta.url), 'utf8');
  const reserved = [...sql.match(/wanted=any\(array\[([\s\S]*?)\]\)/)[1].matchAll(/'([^']+)'/g)].map(match => match[1]);
  assert.deepEqual(reserved.sort(), [...RESERVED_NAMES].sort());
});

test('the delivered address wins over a visible To address, and folded headers are read', () => {
  const names = headers => maskRecipients(splitMessage(mail(headers)).headers).map(mask => mask.name);
  assert.deepEqual(names(['Received: from a by b with ESMTPS', '\tfor <mali.shop@taithai.app>; Thu, 1 Jan 2026', 'To: other.list@taithai.app']), ['mali']);
  assert.deepEqual(names([`Delivered-To: ${RELAY}`, 'X-Original-To: mali.shop@taithai.app', 'To: list@example.com']), ['mali']);
  assert.deepEqual(names([`Delivered-To: ${RELAY}`, 'To: "Mali" <mali.shop@taithai.app>,', ' somsak.bank@taithai.app', 'Cc: mali.two@taithai.app']), ['mali', 'somsak']);
  assert.deepEqual(names(['To: official@taithai.app', 'Subject: for <mali.shop@taithai.app>']), []);
  assert.equal(names(['To: ' + Array.from({ length: 20 }, (_, i) => `name${i}.x@taithai.app`).join(', ')]).length, 5);
});

test('a forwarded copy keeps its content, replies to the sender and is sent as Taithai', async () => {
  const body = Buffer.from('--b\r\nContent-Type: application/octet-stream\r\n\r\n\x00\xff\xfe raw \r\n.\r\n--b--\r\n', 'latin1');
  const parsed = splitMessage(Buffer.concat([Buffer.from([
    'DKIM-Signature: v=1; d=shop.example', 'Return-Path: <bounce@shop.example>', 'From: Shop <news@shop.example>', 'Sender: evil@shop.example',
    'To: mali.shop@taithai.app', 'Bcc: secret@example.com', 'Subject: =?UTF-8?B?4Liq4Lin4Lix4Liq4LiU4Li1?=', 'Disposition-Notification-To: track@shop.example',
    'MIME-Version: 1.0', 'Content-Type: multipart/mixed;', '\tboundary="b"', 'References: ' + '<reference@shop.example> '.repeat(80), 'Message-ID: <1@shop.example>', '', ''
  ].join('\r\n')), body]));
  const mask = parseMaskAddress('mali.shop@taithai.app');
  const raw = buildForward(parsed, { sender: { name: 'ร้านค้า', address: 'news@shop.example' }, mask, relayAddress: RELAY });
  const copy = splitMessage(raw), get = name => copy.headers.filter(header => header.name === name).map(header => header.value);
  assert.deepEqual(copy.body, body);
  assert.equal(get('from').length, 1); assert.ok(get('from')[0].endsWith(`<${RELAY}>`));
  assert.deepEqual(get('reply-to'), ['news@shop.example']);
  assert.deepEqual(get('to'), ['mali.shop@taithai.app']);
  assert.match(get('content-type')[0], /boundary="b"/);
  for (const name of ['dkim-signature', 'return-path', 'sender', 'bcc', 'disposition-notification-to']) assert.deepEqual(get(name), [], name);
  assert.ok(raw.toString('latin1').split('\r\n').every(line => line.length < 998));
  assert.equal(isLoop(copy.headers, 'news@shop.example', RELAY), true);
  const { message, envelope } = await nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' })
    .sendMail({ envelope: { from: RELAY, to: ['you@gmail.com'] }, raw });
  assert.deepEqual(message, raw); assert.deepEqual(envelope, { from: RELAY, to: ['you@gmail.com'] });
});

test('sender names cannot add headers and failed senders are marked', () => {
  const decode = value => value.split(/\r\n /).map(word => Buffer.from(word.slice(10, -2), 'base64').toString()).join('');
  assert.equal(decode(encodeWords('ทดสอบ'.repeat(12))), 'ทดสอบ'.repeat(12));
  const mask = parseMaskAddress('mali.shop@taithai.app');
  const parsed = splitMessage(mail(['Authentication-Results: mx.hostinger.com; dkim=none; dmarc=fail', 'Authentication-Results: fake; dmarc=pass', 'From: x']));
  const raw = buildForward(parsed, { sender: { name: 'Bank"\r\nBcc: all@example.com', address: 'a@bank.example' }, mask, relayAddress: RELAY });
  const { headers } = splitMessage(raw);
  assert.equal(headers.some(header => header.name === 'bcc'), false);
  assert.match(decode(raw.toString().match(/^From: ([\s\S]*?) <mask/)[1]), /^⚠ ยืนยันผู้ส่งไม่ได้/);
});

function fixture(messages, { reserve = () => ({ action: 'send', destination: 'you@gmail.com' }), send = async () => {}, moved = null } = {}) {
  const log = { sent: [], seen: [], trash: [], finished: [] };
  const services = {
    relayAddress: RELAY,
    mailbox: {
      unread: async () => messages.map(({ uid, from, size = 10 }) => ({ uid, size, from: { name: '', address: from || 'news@shop.example' } })),
      source: async uid => messages.find(message => message.uid === uid).raw,
      markSeen: async uid => { log.seen.push(uid); }, discard: async uid => { if (moved) throw moved; log.trash.push(uid); }
    },
    store: { reserve: async (...args) => reserve(...args), finish: async (name, key, ok) => { log.finished.push([name, ok]); } },
    send: async message => { await send(message); log.sent.push(message.to); }
  };
  return { log, run: () => relayInbox(services) };
}
const toMask = mail(['From: news@shop.example', 'To: mali.shop@taithai.app', 'Message-ID: <1@shop.example>']);

test('the relay forwards active masks and leaves other mail in place', async () => {
  const ordinary = mail(['To: wrong-address@taithai.app']), loop = mail(['X-Taithai-Mask: mali.shop@taithai.app', 'To: mali.shop@taithai.app']);
  const box = fixture([{ uid: 1, raw: toMask }, { uid: 2, raw: ordinary }, { uid: 3, raw: loop }, { uid: 4, raw: toMask, from: RELAY }, { uid: 5, raw: toMask, size: 26 * 1024 * 1024 }]);
  assert.deepEqual(await box.run(), { sent: 1, none: 3, held: 1 });
  assert.deepEqual(box.log.sent, ['you@gmail.com']); assert.deepEqual(box.log.trash, [1]); assert.deepEqual(box.log.seen, [2, 3, 4, 5]);
});

test('failures stay unread for a retry; finished, paused and limited mail is not sent', async () => {
  const failed = fixture([{ uid: 1, raw: toMask }], { send: async () => { throw Error('SMTP'); } });
  assert.deepEqual(await failed.run(), { failed: 1 });
  assert.deepEqual([failed.log.finished, failed.log.trash, failed.log.seen], [[['mali', false]], [], []]);
  for (const [action, place] of [['done', 'trash'], ['off', 'trash'], ['held', 'seen'], ['none', 'seen'], ['wait', null]]) {
    const box = fixture([{ uid: 1, raw: toMask }], { reserve: () => ({ action }) }); await box.run();
    assert.deepEqual(box.log.sent, [], action);
    assert.deepEqual([box.log.trash.length, box.log.seen.length], [Number(place === 'trash'), Number(place === 'seen')], action);
  }
  const both = fixture([{ uid: 1, raw: mail(['To: mali.a@taithai.app, somsak.b@taithai.app']) }], { reserve: name => ({ action: name === 'mali' ? 'send' : 'wait', destination: 'you@gmail.com' }) });
  await both.run(); assert.deepEqual([both.log.sent.length, both.log.trash.length], [1, 0]);
  const race = fixture([{ uid: 1, raw: toMask }], { moved: Object.assign(Error('gone'), { status: 404 }) });
  assert.deepEqual(await race.run(), { sent: 1 });
});

test('one message keeps one delivery key per mask across redelivery', () => {
  const again = splitMessage(Buffer.concat([Buffer.from('Received: by second\r\n'), toMask])), first = splitMessage(toMask);
  assert.equal(deliveryKey('mali', first), deliveryKey('mali', again));
  assert.notEqual(deliveryKey('mali', first), deliveryKey('somsak', first));
});

test('the mailbox client reads only the configured mailbox and moves mail to its trash', async () => {
  const calls = [];
  const mailbox = createMailbox({ token: 'token', address: RELAY, fetchImpl: async (url, init) => {
    calls.push([init.method, new URL(url).pathname]); assert.equal(init.headers.Authorization, 'Bearer token');
    if (url.endsWith('/me')) return Response.json({ data: { mailboxes: [{ resourceId: 'AC1', address: 'official@taithai.app' }, { resourceId: 'AC2', address: RELAY }] } });
    if (url.endsWith('/folders')) return Response.json({ data: [{ path: 'INBOX', specialUse: null }, { path: 'INBOX.Trash', specialUse: '\\Trash' }] });
    if (url.includes('?')) return Response.json({ data: [{ uid: 3, unseen: true }, { uid: 2, unseen: false }, { uid: 1, unseen: true }] });
    assert.deepEqual(JSON.parse(init.body), { targetFolder: 'INBOX.Trash' }); return new Response(null, { status: 204 });
  } });
  assert.deepEqual((await mailbox.unread()).map(message => message.uid), [1, 3]);
  await mailbox.discard(1);
  assert.deepEqual(calls.at(-1), ['POST', '/api/v1/mailboxes/AC2/folders/INBOX/messages/1/move']);
});

const settings = { apiToken: 'a', relayAddress: RELAY, relayPassword: 'p', webhookSecret: 'hook-secret', relayKey: 'k'.repeat(40) };
async function call(options, { method = 'POST', url = '/api/mailmask/?action=code', token = 'user.jwt.token' } = {}) {
  const req = Object.assign(new EventEmitter(), { method, url, headers: token ? { authorization: 'Bearer ' + token } : {} });
  const res = { setHeader() {}, end(body) { this.body = JSON.parse(body); } };
  await createHandler({ config: () => settings, makeCode: () => '012345', ...options })(req, res);
  return res;
}
test('verification codes go only to the address stored for the signed-in account', async () => {
  const sent = [], makeSender = () => async message => { sent.push(message); };
  const ok = await call({ makeSender, fetchImpl: async (url, init) => {
    assert.ok(url.endsWith('/taithai_mailmask_code')); assert.equal(init.headers.Authorization, 'Bearer user.jwt.token');
    assert.deepEqual(JSON.parse(init.body), { relay_key: settings.relayKey, code: '012345' }); return Response.json('you@gmail.com');
  } });
  assert.equal(ok.statusCode, 200); assert.equal(sent[0].to, 'you@gmail.com'); assert.match(sent[0].text, /012345/);
  assert.equal(JSON.stringify(ok.body).includes('012345'), false);
  const limited = await call({ makeSender, fetchImpl: async () => Response.json({ message: 'CODE_LIMIT' }, { status: 400 }) });
  assert.equal(limited.statusCode, 429); assert.equal(sent.length, 1);
  assert.equal((await call({}, { token: '' })).statusCode, 401);
  assert.equal((await call({}, { method: 'GET' })).statusCode, 405);
  assert.equal((await call({ config: () => null })).statusCode, 503);
  assert.equal(readConfig({ MAILMASK_API_TOKEN: 'only one' }), null);
});
test('only the mailbox notification secret can start forwarding', async () => {
  let opened = 0;
  const options = { makeSender: () => async () => {}, makeMailbox: () => { opened++; return { unread: async () => [] }; } };
  const url = '/api/mailmask/?action=deliver';
  assert.equal((await call(options, { url })).statusCode, 401); assert.equal(opened, 0);
  assert.equal((await call(options, { url, token: 'hook-secret' })).statusCode, 200); assert.equal(opened, 1);
});
test('the page is private during testing, while the notification address stays reachable', async () => {
  const gate = createAppGate({ verifyOwner: async () => null });
  assert.equal((await gate(new Request('https://taithai.app/mailmask/', { headers: { 'sec-fetch-mode': 'navigate' } }))).response.status, 303);
  assert.equal((await gate(new Request('https://taithai.app/api/mailmask/?action=deliver', { method: 'POST' }))).response, null);
  const defaults = normalizeAppSettings(null);
  assert.equal(getDiscoverableApps(defaults).some(app => app.id === 'mailmask'), false);
  assert.equal(getDiscoverableApps(defaults, { isOwner: true }).some(app => app.id === 'mailmask'), true);
});
