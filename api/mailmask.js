import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import nodemailer from 'nodemailer';
import { backendOrigin, publishableKey } from '../assets/taithai-backend.js';
import { createMailbox, relayInbox } from '../server-lib/mailmask-relay.js';

export function readConfig(env = process.env) {
  const config = {
    apiToken: env.MAILMASK_API_TOKEN, relayAddress: env.MAILMASK_RELAY_ADDRESS, relayPassword: env.MAILMASK_RELAY_PASSWORD,
    webhookSecret: env.MAILMASK_WEBHOOK_SECRET, relayKey: env.MAILMASK_RELAY_KEY
  };
  return Object.values(config).every(Boolean) ? config : null;
}
function createSender({ relayAddress, relayPassword }) {
  const transport = nodemailer.createTransport({
    host: 'smtp.hostinger.com', port: 465, secure: true, auth: { user: relayAddress, pass: relayPassword },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 30000, disableFileAccess: true, disableUrlAccess: true
  });
  return ({ to, raw, ...message }) => transport.sendMail(raw
    ? { envelope: { from: relayAddress, to: [to] }, raw }
    : { from: { name: 'Taithai', address: relayAddress }, to, ...message });
}
const digest = value => createHash('sha256').update(String(value)).digest();
const sameSecret = (given, expected) => timingSafeEqual(digest(given), digest(expected));

export function createHandler({ config = readConfig, fetchImpl = fetch, makeSender = createSender, makeMailbox = createMailbox, makeCode = () => String(randomInt(1000000)).padStart(6, '0') } = {}) {
  return async function handler(req, res) {
    const json = (status, data) => {
      res.statusCode = status;
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(data));
    };
    if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return json(405, { error: 'METHOD_NOT_ALLOWED' }); }
    const settings = config();
    if (!settings) return json(503, { error: 'NOT_CONFIGURED' });
    const token = /^Bearer (\S{1,8000})$/.exec(req.headers.authorization || '')?.[1];
    if (!token) return json(401, { error: 'AUTH_REQUIRED' });
    async function rpc(name, payload, authorization) {
      const response = await fetchImpl(backendOrigin + '/rest/v1/rpc/' + name, {
        method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(10000),
        headers: { apikey: publishableKey, 'Content-Type': 'application/json', ...(authorization ? { Authorization: 'Bearer ' + authorization } : {}) },
        body: JSON.stringify({ relay_key: settings.relayKey, ...payload })
      });
      const text = await response.text();
      if (response.ok) return text ? JSON.parse(text) : null;
      let code = ''; try { code = JSON.parse(text).message; } catch { /* Not a database reply. */ }
      throw Object.assign(Error('DATABASE_UNAVAILABLE'), { code });
    }
    const action = new URL(req.url, 'https://taithai.app').searchParams.get('action');

    if (action === 'code') {
      const code = makeCode();
      let to;
      try { to = await rpc('taithai_mailmask_code', { code }, token); }
      catch (error) {
        if (error.code === 'CODE_LIMIT') return json(429, { error: 'CODE_LIMIT' });
        if (error.code === 'MASK_NOT_FOUND') return json(409, { error: 'MASK_NOT_FOUND' });
        if (['EMAIL_NOT_VERIFIED', 'MAILMASK_CLOSED'].includes(error.code)) return json(403, { error: error.code });
        return json(503, { error: 'SERVICE_UNAVAILABLE' });
      }
      try {
        await makeSender(settings)({
          to, subject: `${code} คือรหัสยืนยันหน้ากากเมล Taithai`,
          text: `รหัสยืนยันของคุณคือ ${code}\nใช้ได้ภายใน 15 นาที\n\nมีผู้ขอให้ส่งต่อเมลจากหน้ากากเมล @taithai.app มาที่อยู่นี้ หากไม่ใช่คุณ ไม่ต้องทำอะไรและอย่าส่งรหัสให้ใคร\n\nYour Taithai mail mask code is ${code}. It expires in 15 minutes. If you did not request it, ignore this email.\n`
        });
      } catch { return json(502, { error: 'SEND_FAILED' }); }
      return json(200, { ok: true });
    }

    if (action === 'deliver') {
      if (!sameSecret(token, settings.webhookSecret)) return json(401, { error: 'AUTH_REQUIRED' });
      try {
        const totals = await relayInbox({
          relayAddress: settings.relayAddress, send: makeSender(settings),
          mailbox: makeMailbox({ token: settings.apiToken, address: settings.relayAddress, fetchImpl }),
          store: {
            reserve: (mask_name, delivery_key) => rpc('taithai_mailmask_reserve', { mask_name, delivery_key }),
            finish: (mask_name, delivery_key, succeeded) => rpc('taithai_mailmask_finish', { mask_name, delivery_key, succeeded })
          }
        });
        return json(totals.failed ? 503 : 200, { ok: !totals.failed });
      } catch (error) {
        console.error('Mail mask relay failed:', error?.message, error?.status || '');
        return json(503, { error: 'SERVICE_UNAVAILABLE' });
      }
    }
    return json(404, { error: 'NOT_FOUND' });
  };
}
export default createHandler();
