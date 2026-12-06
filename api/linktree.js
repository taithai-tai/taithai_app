import { readFile } from 'node:fs/promises';
import { isValidUsername, loadPublicProfile, normalizeProfile } from '../linktree/store.js';

const template = readFile(new URL('../linktree/_profile.html', import.meta.url), 'utf8');
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = value => String(value).replace(/[&<>"']/g, letter => entities[letter]);
const actions = '<nav class="profile-footer" aria-label="แอป Taithai"><a class="profile-brand profile-glass" href="/linktree/">สร้าง Linktree ของคุณ</a><a class="profile-brand profile-glass" href="/#apps">สำรวจแอปอื่นของ Taithai</a></nav>';

export async function profilePage(username, lookup = loadPublicProfile) {
  let profile;
  let status = 404;
  try {
    const raw = isValidUsername(username) ? await lookup(username) : null;
    if (raw?.published === true && raw.redirectedFrom === username && raw.username !== username && isValidUsername(raw.username)) {
      return { status: 307, redirect: raw.username };
    }
    if (raw?.published === true && raw.username === username) {
      profile = normalizeProfile({ ...raw, links: (raw.links || []).filter(block => !block?.hidden) });
      status = 200;
    }
  } catch { status = 503; }
  const title = profile ? profile.displayName + ' · Taithai Linktree' : status === 404 ? 'ไม่พบโปรไฟล์ · Taithai' : 'เปิดโปรไฟล์ไม่ได้ชั่วคราว · Taithai';
  let head = '<title>' + escape(title) + '</title>';
  let content;
  if (profile) {
    const url = 'https://taithai.app/linktree/' + encodeURIComponent(username);
    const description = escape(profile.bio || 'ลิงก์ของ ' + profile.displayName);
    head += '<link rel="canonical" href="' + url + '"><meta name="description" content="' + description + '"><meta property="og:type" content="profile"><meta property="og:url" content="' + url + '"><meta property="og:title" content="' + escape(title) + '"><meta property="og:description" content="' + description + '"><meta name="twitter:card" content="summary">';
    const shareImage = profile.avatar ? 'https://taithai.app/api/linktree/?image=1&amp;handle=' + encodeURIComponent(username) : 'https://taithai.app/linktree/pearl.webp';
    head += '<meta property="og:image" content="' + shareImage + '"><meta name="twitter:image" content="' + shareImage + '">';
    const blocks = profile.links.map(block => {
      const label = escape(block.label);
      const note = block.subtitle ? '<p>' + escape(block.subtitle) + '</p>' : '';
      const card = block.url ? '<a class="profile-link profile-glass" rel="ugc noopener noreferrer" href="' + escape(block.url) + '">' + label + '</a>' : '<strong>' + label + '</strong>';
      return '<li>' + card + note + '</li>';
    }).join('');
    content = '<div class="profile-content"><header class="profile-identity profile-glass"><div><h1 class="profile-name" dir="auto">' + escape(profile.displayName) + '</h1><p class="profile-username">@' + escape(username) + '</p><p class="profile-bio" dir="auto">' + escape(profile.bio) + '</p></div></header><ul class="profile-links">' + blocks + '</ul>' + actions + '</div>';
    content += '<script id="published-profile-data" type="application/json">' + JSON.stringify(profile).replace(/</g,'\\u003c') + '</script>';
  } else {
    head += '<meta name="robots" content="noindex">';
    content = '<div class="public-state"><h1>' + escape(title.split(' · ')[0]) + '</h1><p>' + (status === 404 ? 'ตรวจสอบชื่อผู้ใช้ในลิงก์อีกครั้ง' : 'ยังยืนยันข้อมูลโปรไฟล์ไม่ได้ กรุณาลองเปิดลิงก์นี้อีกครั้ง') + '</p>' + actions + '</div>';
  }
  const html = (await template).replace(/<title>.*?<\/title>/, () => head)
    .replace(/(<main\b[^>]*>)[\s\S]*?(<\/main>)/, (_, start, end) => start + content + end)
    .replace(/\s*<noscript>[\s\S]*?<\/noscript>/, '');
  return { status, html, avatar: profile?.avatar || '' };
}
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!['GET','HEAD'].includes(req.method)) {
    res.setHeader('Allow', 'GET, HEAD');
    res.writeHead(405); res.end(); return;
  }
  const {status, html, avatar, redirect} = await profilePage(req.query?.handle || '');
  if (redirect) {
    const path = req.query?.image === '1' ? '/api/linktree/?image=1&handle=' : '/linktree/';
    res.setHeader('Location', path + encodeURIComponent(redirect) + (req.query?.image === '1' ? '' : '/'));
    res.writeHead(status); res.end(); return;
  }
  if (req.query?.image === '1') {
    const image = avatar.match(/^data:image\/(png|jpeg|webp);base64,(.+)$/);
    res.setHeader('X-Content-Type-Options','nosniff');
    if (!image) { res.writeHead(status===200 ? 404 : status); res.end(); return; }
    res.setHeader('Content-Type','image/'+image[1]); res.writeHead(200);
    res.end(req.method==='HEAD' ? undefined : Buffer.from(image[2],'base64')); return;
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (status === 503) res.setHeader('Retry-After','30');
  res.writeHead(status);
  res.end(req.method === 'HEAD' ? undefined : html);
}
