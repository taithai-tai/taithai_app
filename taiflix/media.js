export function clock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const pad = n => String(n).padStart(2,'0');
  return (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60);
}

export function subtitleText(text) {
  const raw = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (raw.includes('\uFFFD') || raw.includes('\0')) throw Error('INVALID_SUBTITLE');
  const lines = raw.split(/\n[ \t]*\n/);
  const cues = [];
  for (const block of lines) {
    const parts = block.split('\n');
    if (/^(WEBVTT|NOTE|STYLE|REGION)(?:\s|$)/.test(parts[0])) continue;
    const i = parts[0].includes('-->') ? 0 : 1;
    const match = /^((?:\d{2,}:)?[0-5]\d:[0-5]\d)[.,](\d{3})\s+-->\s+((?:\d{2,}:)?[0-5]\d:[0-5]\d)[.,](\d{3})(?:\s.*)?$/.exec((parts[i] || '').trim());
    if (!match || parts.length < i + 2) continue;
    const caption = parts.slice(i+1).join('\n').replace(/<[^>]*>/g,'').replaceAll('-->', '→');
    if (caption.trim()) cues.push(match[1]+'.'+match[2]+' --> '+match[3]+'.'+match[4]+'\n'+caption);
  }
  if (!cues.length) throw Error('INVALID_SUBTITLE');
  return 'WEBVTT\n\n' + cues.join('\n\n') + '\n';
}

// Keep an opaque lookup key and a time only. Never save names, file handles or pixels.
export async function resumeKey(uid, item) {
  // Some pickers deliver a new copy with a different modification date on every selection.
  // Sample a bounded prefix locally so two films with the same name and size can be distinguished.
  const identity = new TextEncoder().encode(JSON.stringify([uid, item.id || '', item.name, item.size]));
  let sample = new Uint8Array();
  if (item.file) {
    try { sample = new Uint8Array(await item.file.slice(0, 32768).arrayBuffer()); }
    catch { /* Defer read errors to the video element. */ }
  }
  const bytes = new Uint8Array(identity.length + sample.length);
  bytes.set(identity);
  bytes.set(sample, identity.length);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return 'taithai.taiflix.1.' + Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2,'0')).join('');
}
export function savedTime(key) {
  try {
    const t = Number(localStorage.getItem(key));
    if (Number.isFinite(t) && t > 0) return t;
  } catch { /* Session-only playback is still available. */ }
  return 0;
}
export function saveTime(key, position, duration, ended) {
  if (!Number.isFinite(position) || !Number.isFinite(duration) || duration <= 0) return;
  try {
    if (ended || position < 1 || position >= duration - Math.min(8,duration * .04)) localStorage.removeItem(key);
    else localStorage.setItem(key,String(Math.floor(position)));
  } catch { /* Users may disable device storage. */ }
}
