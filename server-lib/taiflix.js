import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { backendOrigin, publishableKey } from '../assets/taithai-backend.js';
import { taiflixSession, NO_STORE_HEADERS } from './site-app-gate.js';

const headers = {
  ...NO_STORE_HEADERS, 'X-Robots-Tag': 'noindex, nofollow, noarchive', Vary: 'Cookie',
  'Cross-Origin-Resource-Policy': 'same-origin', 'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
};
const idPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const types = new Map([['mp4','video/mp4'],['m4v','video/mp4'],['webm','video/webm'],['mov','video/quicktime']]);
function typeOf(name) {
  if (typeof name !== 'string' || name.length > 255 || /[\\/%?#\x00-\x1f\x7f]/.test(name) || !name.includes('.')) return null;
  return types.get(name.split('.').pop().toLowerCase());
}
function reply(status, data, extra = {}) {
  return new Response(data ? JSON.stringify(data) : null, {
    status, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8', ...extra }
  });
}

// Bound each open-ended request from the player. A later seek rechecks the account.
export function mediaRange(value, size) {
  if (value == null) return { start: 0, end: size - 1 };
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value);
  if (!match || (!match[1] && !match[2])) return null;
  const a = Number(match[1]), b = Number(match[2]);
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) return null;
  const start = match[1] ? a : Math.max(size - b, 0);
  const end = !match[1] ? size - 1 : Math.min(size - 1, match[2] ? b : start + 3 * 1024 * 1024 - 1);
  return start <= end ? { start, end } : null;
}

// No service-role key, public bucket links or signed URLs. Forward only the verified
// same-project session to fixed endpoints. The storage policy checks ownership too.
export async function taiflixResponse(request, {
  fetchImpl = fetch, cloud = process.env.TAITHAI_TAIFLIX_CLOUD === '1', signal
} = {}) {
  try {
    const url = new URL(request.url);
    if (!['GET', 'HEAD'].includes(request.method)) return reply(405, null, { Allow: 'GET, HEAD' });
    if (request.headers.get('sec-fetch-site') === 'cross-site') return reply(403);
    const session = await taiflixSession(request, { fetchImpl });
    if (!session) return reply(403);
    const files = url.searchParams.getAll('file');
    const file = files[0];
    if (files.length > 1 || (files.length && !idPattern.test(file))) return reply(400);
    if (!file && request.method === 'HEAD') return reply(204);
    if (!cloud) return file ? reply(404) : reply(200, { active: false, items: [] });

    const auth = { apikey: publishableKey, Authorization: 'Bearer ' + session.token };
    const common = { cache: 'no-store', redirect: 'error' };
    const response = await fetchImpl(backendOrigin + '/rest/v1/rpc/taithai_taiflix_items', {
      ...common, method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ wanted: file || null }), signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return reply(response.status === 401 || response.status === 403 ? 403 : 503);
    const data = await response.json();
    if (!Array.isArray(data)) return reply(503);
    const items = data.filter(row => row && idPattern.test(row.id) && typeOf(row.name)
      && Number.isSafeInteger(row.size) && row.size > 0);
    if (!file) return reply(200, { active: true, items: items.map(({id, name, size}) => ({id, name, size})) });
    const item = items.find(row => row.id === file);
    if (!item) return reply(404);
    const range = request.headers.get('range');
    const bytes = mediaRange(range, item.size);
    if (!bytes) return reply(416, null, { 'Content-Range': 'bytes */' + item.size });
    const span = bytes.start + '-' + bytes.end;
    const out = { ...headers, 'Accept-Ranges': 'bytes', 'Content-Type': typeOf(item.name),
      'Content-Length': String(bytes.end - bytes.start + 1) };
    if (range) out['Content-Range'] = 'bytes ' + span + '/' + item.size;
    const status = range ? 206 : 200;
    if (request.method === 'HEAD') return new Response(null, { status, headers: out });
    const endpoint = backendOrigin + '/storage/v1/object/authenticated/taithai-taiflix/' + encodeURIComponent(item.name);
    const source = await fetchImpl(endpoint, {
      ...common, headers: { ...auth, 'Accept-Encoding': 'identity', ...(range ? { Range: 'bytes=' + span } : {}) },
      signal: signal || request.signal
    });
    const length = source.headers.get('content-length');
    if (source.status !== status || !source.body || (range && source.headers.get('content-range') !== out['Content-Range'])
        || (length !== null && length !== out['Content-Length'])) {
      await source.body?.cancel();
      return reply([401,403,404].includes(source.status) ? 404 : 502);
    }
    return new Response(source.body, { status, headers: out });
  } catch { return reply(503); }
}

export async function serveTaiflix(request, res) {
  const controller = new AbortController();
  res.once('close', () => controller.abort());
  const response = await taiflixResponse(request, { signal: controller.signal });
  if (res.destroyed) return;
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (request.method === 'HEAD' || !response.body) return res.end();
  try { await pipeline(Readable.fromWeb(response.body), res); }
  catch { res.destroy(); }
}
