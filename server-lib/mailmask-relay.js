// Reads the relay mailbox, forwards mail for active masks, and records each result in the database.
import { splitMessage, maskRecipients, isLoop, deliveryKey, buildForward } from './mailmask-message.js';

const API = 'https://api.mail.hostinger.com/api/v1';
const MAX_BYTES = 25 * 1024 * 1024;
const BATCH = 10;

export function createMailbox({ token, address, fetchImpl = fetch }) {
  async function call(path, { method = 'GET', body, raw = false, timeout = 15000 } = {}) {
    const response = await fetchImpl(API + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(timeout),
      headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    if (!response.ok) throw Object.assign(Error('MAILBOX_UNAVAILABLE'), { status: response.status });
    if (response.status === 204) return null;
    return raw ? Buffer.from(await response.arrayBuffer()) : response.json();
  }
  let base;
  async function root() {
    if (base) return base;
    const { data } = await call('/me');
    const mailbox = data.mailboxes.find(item => item.address.toLowerCase() === address.toLowerCase());
    if (!mailbox) throw Error('MAILBOX_NOT_FOUND');
    return base = `/mailboxes/${encodeURIComponent(mailbox.resourceId)}/folders`;
  }
  const inbox = async () => await root() + '/INBOX/messages';
  let trash;
  return {
    async unread() {
      const { data } = await call(await inbox() + '?perPage=100&sort=-uid');
      return data.filter(message => message.unseen).reverse();
    },
    source: async uid => call(`${await inbox()}/${uid}/source`, { raw: true, timeout: 30000 }),
    markSeen: async uid => call(`${await inbox()}/${uid}`, { method: 'PATCH', body: { addFlags: ['\\Seen'] } }),
    async discard(uid) {
      if (trash === undefined) trash = (await call(await root())).data.find(folder => /^\\?trash$/i.test(folder.specialUse || ''))?.path || null;
      if (!trash) return this.markSeen(uid);
      return call(`${await inbox()}/${uid}/move`, { method: 'POST', body: { targetFolder: trash } });
    }
  };
}

async function forward(message, { mailbox, store, send, relayAddress }) {
  if (message.size > MAX_BYTES) return 'held';
  const parsed = splitMessage(await mailbox.source(message.uid));
  if (isLoop(parsed.headers, message.from?.address, relayAddress)) return 'none';
  const results = [];
  for (const mask of maskRecipients(parsed.headers)) {
    const key = deliveryKey(mask.name, parsed);
    const { action, destination } = await store.reserve(mask.name, key);
    if (action !== 'send') { results.push(action); continue; }
    let sent = false;
    try {
      await send({ to: destination, raw: buildForward(parsed, { sender: message.from, mask, relayAddress }) });
      sent = true;
    } catch { /* The database keeps the attempt and the message stays unread for the next run. */ }
    await store.finish(mask.name, key, sent);
    results.push(sent ? 'sent' : 'failed');
  }
  // The least finished recipient decides, so nobody loses a message to someone else's success.
  return ['failed', 'wait', 'held', 'sent', 'done', 'off'].find(result => results.includes(result)) || 'none';
}

/** Unread means "not handled yet", so a missed notification is recovered by the next one. */
export async function relayInbox(services) {
  const totals = {};
  for (const message of (await services.mailbox.unread()).slice(0, BATCH)) {
    let result;
    try {
      result = await forward(message, services);
      if (['sent', 'done', 'off'].includes(result)) await services.mailbox.discard(message.uid);
      else if (['held', 'none'].includes(result)) await services.mailbox.markSeen(message.uid);
    } catch (error) {
      // Another run may already have moved this message.
      if (error?.status === 404) result ||= 'done';
      else if (!['sent', 'done'].includes(result)) result = 'failed';
    }
    totals[result] = (totals[result] || 0) + 1;
  }
  return totals;
}
