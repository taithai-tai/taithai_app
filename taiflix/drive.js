// The owner account holds a small private list of references, never a video
// or a Google access grant. Google enforces access independently on every play.
const field = 'taiflix_drive_v1';
const playerField = 'taiflix_player_v1';
const webField = 'taiflix_web_v1';
const playerBase = 'https://xn--72czbs0gd7b9c.com/play.php?vid=';
const playerBaseThai = 'https://ดูหนังสด.com/play.php?vid=';
const webBase = 'https://play.mv18k.com/play/';
const controls = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;
export function playerURL(code) {
  if (typeof code !== 'string') return '';
  if (/^M[0-9]{5}$/.test(code)) return playerBase + code;
  return /^v:[A-Za-z0-9_-]{16}$/.test(code) ? webBase + code.slice(2) : '';
}
export function playerCode(url) {
  if (typeof url !== 'string' || url.length > 4096) return '';
  if (url.startsWith(webBase)) {
    const match = /^([A-Za-z0-9_-]{16})(?:\?title=([^&?#]+))?$/.exec(url.slice(webBase.length));
    if (!match) return '';
    // A display title may be in Thai or URL-encoded. Never forward or save it.
    if (match[2]) {
      let title;
      try { title = decodeURIComponent(match[2].replace(/\+/g,' ')); } catch { return ''; }
      if (!title.trim() || title.length > 512 || controls.test(title) ||
          /[<>&#?=%\\]|\/\/|^\s*(?:javascript|data|vbscript):/iu.test(title)) return '';
    }
    return 'v:' + match[1];
  }
  const code = url.slice(-6);
  return playerURL(code) && (url === playerBase + code || url === playerBaseThai + code) ? code : '';
}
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
const wb='https://d5d5yejrba9lo.cloudfront.net/keyart-jpeg/movies/media/browser/';
const tmdb='https://image.tmdb.org/t/p/w500/';
export function posterURL(code) {
  if (typeof code!=='string') return '';
  if (/^w:[\w-]{4,128}\.jpe?g$/i.test(code)) return wb+code.slice(2);
  if (/^t:[a-zA-Z0-9]{10,42}\.jpg$/.test(code)) return tmdb+code.slice(2);
  return '';
}
export function posterCode(url) {
  if (typeof url!=='string') return '';
  const value=url.trim().replace(/^https:\/\/image\.tmdb\.org\/t\/p\/(?:original|w\d{2,4})\//,tmdb);
  const code=value.startsWith(wb)?'w:'+value.slice(wb.length):value.startsWith(tmdb)?'t:'+value.slice(tmdb.length):'';
  return posterURL(code) && posterURL(code)===value ? code : '';
}
function item(id, title, seconds, bytes, poster='') {
  if (!valid(id) || typeof title !== 'string') return null;
  const name = title.trim().replace(/\.(mp4|m4v|webm|mov)$/i, '');
  if (!name || name.length > 100 || /[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/u.test(name)) return null;
  const bounded = (n,max) => Number.isSafeInteger(+n) && +n>0 && +n<=max ? +n : 0;
  return {drive:true, id, name, seconds:bounded(seconds,86400), size:bounded(bytes,5e12), ...(posterURL(poster)?{poster}:{})};
}
export function incomingFilm(hash) {
  if (!hash.startsWith('#drive=') || hash.length > 1100) return null;
  const q = new URLSearchParams(hash.slice(1));
  if (q.getAll('drive').length !== 1) return null;
  return item(q.get('drive'),q.get('title') || 'Google Drive',q.get('seconds'),q.get('bytes'));
}
export function driveLink(film, embed = false) {
  if (!film?.drive || film.linkOnly || !valid(film.id)) throw Error('INVALID_FILE');
  return 'https://drive.google.com/file/d/' + film.id + (embed ? '/preview' : '/view');
}
export function newFilm(url,name) { return item(driveId(url),name); }
function webItem(player, title, seconds=0, poster='') {
  if (!playerURL(player) || typeof title !== 'string' || controls.test(title)) return null;
  const name = title.trim();
  if (!name || name.length > 100 || !Number.isSafeInteger(seconds) || seconds < 0 || seconds > 86400) return null;
  if (poster !== '' && !posterURL(poster)) return null;
  return {drive:true,linkOnly:true,player,id:'web:'+player,name,seconds,size:0,...(poster?{poster}:{})};
}
export function newWebFilm(url,name,seconds=0) { return webItem(playerCode(url),name,seconds); }
const compactWeb = rows => rows.map(({player,name,seconds,poster})=>[player,name,seconds,...(poster?[poster]:[])]);
function webList(value) {
  if (value == null) return [];
  if (!Array.isArray(value) || tooLarge(value)) throw Error('INVALID_LIBRARY');
  const parsed = value.map(row=>Array.isArray(row) && (row.length===3 || row.length===4) ? webItem(...row) : null);
  if (parsed.some(x=>!x) || new Set(parsed.map(x=>x.id)).size !== parsed.length) throw Error('INVALID_LIBRARY');
  return parsed;
}
function tooLarge(rows) {
  return rows.length > 8 || new TextEncoder().encode(JSON.stringify(rows)).length > 720;
}
const compact = rows => rows.map(({id,name,seconds,size,poster})=>[id,name,seconds || 0,size || 0,...(posterURL(poster)?[poster]:[])]);
function safeList(value) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 8) throw Error('INVALID_LIBRARY');
  const parsed = value.map(row=>Array.isArray(row) && (row.length===4 || row.length===5) ? item(...row) : null);
  if (parsed.some(x=>!x) || new Set(parsed.map(x=>x.id)).size !== parsed.length) throw Error('INVALID_LIBRARY');
  return parsed;
}
// Keep the original Drive rows readable by clients that only accept 4 or 5 columns.
// Player IDs are preferences, never trusted URLs or new library entries.
function withPlayers(rows, map) {
  if (!map || typeof map !== 'object' || Array.isArray(map) || Object.keys(map).length > 8) return rows;
  for (const row of rows) {
    if (Object.hasOwn(map,row.id) && playerURL(map[row.id])) row.player = map[row.id];
  }
  return rows;
}
const players = rows => Object.fromEntries(rows.filter(row=>row.player).map(row=>[row.id,row.player]));
const sameDrive = (a,b) => JSON.stringify(compact(a)) === JSON.stringify(compact(b));
function same(a,b) { return sameDrive(a,b) && JSON.stringify(players(a)) === JSON.stringify(players(b)); }
function changeWeb(web, film, remove) {
  const entry = webItem(film.player,film.name,film.seconds,film.poster);
  if (!entry || entry.id !== film.id) throw Error('INVALID_PLAYER');
  const index = web.findIndex(row=>row.id===film.id);
  if (remove) {
    if (index >= 0) web.splice(index,1);
  } else if (index < 0) web.unshift(entry);
  else web[index] = entry;
  const rows = compactWeb(web);
  if (tooLarge(rows)) throw Error('FULL');
  return {[webField]:rows};
}
function changeDrive(drive, film, remove) {
  const index = drive.findIndex(entry=>entry.id === film.id);
  const previous = drive[index];
  if (index >= 0) drive.splice(index,1);
  if (!remove) {
    const code = Object.hasOwn(film,'player') ? film.player : previous?.player ?? '';
    if (code !== '' && !playerURL(code)) throw Error('INVALID_PLAYER');
    const updated = {...film,player:code};
    if (previous && sameDrive([previous],[updated])) drive.splice(index,0,updated);
    else drive.unshift(updated);
  }
  const rows = compact(drive);
  if (tooLarge(rows)) throw Error('FULL');
  safeList(rows);
  // Refresh the mapping on add/remove as well, so orphaned IDs never reappear.
  const patch = {[playerField]:players(drive)};
  if (remove || !previous || !sameDrive([previous],[film])) patch[field] = rows;
  return patch;
}
export async function driveShelf(client,uid,stillOwner) {
  const ensure = () => { if (!uid || !stillOwner(uid)) throw Error('ACCOUNT_CHANGED'); };
  async function read() {
    ensure();
    const {data,error} = await client.auth.getUser();
    ensure();
    if (error || data?.user?.id !== uid || !data.user.email_confirmed_at) throw Error('ACCOUNT_CHANGED');
    const metadata = data.user.user_metadata;
    const drive = withPlayers(safeList(metadata?.[field]), metadata?.[playerField]);
    return [...webList(metadata?.[webField]),...drive];
  }
  let known = await read();
  return {
    rows: () => known.map(r=>({...r})),
    async change(film,remove=false) {
      const latest = await read();
      if (!same(latest,known)) { known=latest; throw Error('RELOAD'); }
      const web = latest.filter(row=>row.linkOnly), drive = latest.filter(row=>!row.linkOnly);
      const patch = film.linkOnly ? changeWeb(web,film,remove) : changeDrive(drive,film,remove);
      const next = [...web,...drive];
      if (same(next,latest)) return;
      ensure();
      const {error} = await client.auth.updateUser({data:patch});
      if (error) throw Error('SAVE_FAILED');
      const verified = await read();
      known=verified;
      if (!same(known,next)) throw Error('RELOAD');
    }
  };
}

// Pair only the user's own selection, and only for the life of the open queue.
// No filename, handle or video data is sent to the library or saved on disk.
export function matchCopy(file, rows) {
  if (!file?.size || typeof file.name !== 'string') return null;
  const stem = text => text.normalize('NFC').replace(/\.(mp4|m4v|webm|mov)$/i,'').trim().toLowerCase();
  const hits=rows.filter(x=>x.drive && !x.linkOnly && x.size===file.size && stem(x.name)===stem(file.name));
  return hits.length===1 ? hits[0] : null;
}
export function sameRuntime(film,seconds) {
  return Number.isFinite(seconds) && seconds>0 && (!film.seconds || Math.abs(seconds-film.seconds)<2);
}
