// The owner account holds a small private list of references, never a video
// or a Google access grant. Google enforces access independently on every play.
const field = 'taiflix_drive_v1';
const valid = id => typeof id === 'string' && /^[A-Za-z0-9_-]{10,120}$/.test(id);
export function driveId(value) {
  try {
    const u = new URL(value);
    if (u.origin !== 'https://drive.google.com' || u.username || u.password) return null;
    const file = /^\/file\/d\/([^/]+)\/(?:view|preview|edit)?\/?$/.exec(u.pathname)?.[1];
    const id = file || (u.pathname === '/open' && u.searchParams.get('id'));
    return valid(id) ? id : null;
  } catch { return null; }
}
function item(id, title, seconds, bytes) {
  if (!valid(id) || typeof title !== 'string') return null;
  const name = title.trim().replace(/\.(mp4|m4v|webm|mov)$/i, '');
  if (!name || name.length > 100 || /[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/u.test(name)) return null;
  const bounded = (n,max) => Number.isSafeInteger(+n) && +n>0 && +n<=max ? +n : 0;
  return {drive:true, id, name, seconds:bounded(seconds,86400), size:bounded(bytes,5e12)};
}
export function incomingFilm(hash) {
  if (!hash.startsWith('#drive=') || hash.length > 1100) return null;
  const q = new URLSearchParams(hash.slice(1));
  if (q.getAll('drive').length !== 1) return null;
  return item(q.get('drive'),q.get('title') || 'Google Drive',q.get('seconds'),q.get('bytes'));
}
export function driveLink(film, embed = false) {
  if (!film?.drive || !valid(film.id)) throw Error('INVALID_FILE');
  return 'https://drive.google.com/file/d/' + film.id + (embed ? '/preview' : '/view');
}
export function newFilm(url,name) { return item(driveId(url),name); }
const compact = rows => rows.map(({id,name,seconds,size})=>[id,name,seconds || 0,size || 0]);
function safeList(value) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 8) throw Error('INVALID_LIBRARY');
  const parsed = value.map(row=>Array.isArray(row) && row.length===4 ? item(...row) : null);
  if (parsed.some(x=>!x) || new Set(parsed.map(x=>x.id)).size !== parsed.length) throw Error('INVALID_LIBRARY');
  return parsed;
}
function same(a,b) { return JSON.stringify(compact(a)) === JSON.stringify(compact(b)); }
export async function driveShelf(client,uid,stillOwner) {
  const ensure = () => { if (!uid || !stillOwner(uid)) throw Error('ACCOUNT_CHANGED'); };
  async function read() {
    ensure();
    const {data,error} = await client.auth.getUser();
    ensure();
    if (error || data?.user?.id !== uid || !data.user.email_confirmed_at) throw Error('ACCOUNT_CHANGED');
    return safeList(data.user.user_metadata?.[field]);
  }
  let known = await read();
  return {
    rows: () => known.map(r=>({...r})),
    async change(film,remove=false) {
      const latest = await read();
      if (!same(latest,known)) { known=latest; throw Error('RELOAD'); }
      const next = latest.filter(entry=>entry.id !== film.id);
      if (!remove) next.unshift(film);
      // This preference also travels in the account session. Keep it bounded.
      const rows = compact(next);
      if (rows.length > 8 || new TextEncoder().encode(JSON.stringify(rows)).length > 720) throw Error('FULL');
      safeList(rows);
      if (same(next,latest)) return;
      ensure();
      const {error} = await client.auth.updateUser({data:{[field]:rows}});
      if (error) throw Error('SAVE_FAILED');
      const verified = await read();
      known=verified;
      if (!same(known,next)) throw Error('RELOAD');
    }
  };
}
