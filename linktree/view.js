import { serviceFor, serviceIcon } from './services.js';
import { t } from './preferences.js';
import { normalizeLinkUrl } from './store.js';
import { updateProfileOptics } from './optical-glass.js';

export const THEMES = Object.freeze({
  monogram: { name: 'Taithai Monogram', accent: '#59524b', textTone: 'dark', overlay: 4 },
  pearl: { name: 'Pearl', accent: '#6d5d92', textTone: 'dark', overlay: 3 },
  matcha: { name: 'Matcha', accent: '#426747', textTone: 'dark', overlay: 4 },
  glacier: { name: 'Glacier', accent: '#325e7e', textTone: 'dark', overlay: 4 },
  orchid: { name: 'Orchid', accent: '#744a84', textTone: 'dark', overlay: 6 },
  dusk: { name: 'Peach Dusk', accent: '#8b4f58', textTone: 'dark', overlay: 4 },
  prism: { name: 'Prism', accent: '#4e5e92', textTone: 'dark', overlay: 8 },
  tidal: { name: 'Tidal', accent: '#bfeaf7', textTone: 'light', overlay: 28 },
  ember: { name: 'Ember', accent: '#ffdebf', textTone: 'light', overlay: 15 },
  moon: { name: 'Moon', accent: '#c9d9ff', textTone: 'light', overlay: 10 },
});

const icons = {
  palette: '<path d="M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.4-3.4 1.7 1.7 0 0 1 1.2-2.9H18a3 3 0 0 0 3-3A9 9 0 0 0 12 3Z"/><path d="M7.4 11h.2M10 7.4h.2m4.2.4h.2m2.5 3h.2" stroke-width="2.8"/>',
  sliders: '<path d="M4 7h4m5 0h7M4 17h9m5 0h2"/><circle cx="10.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  moon: '<path d="M20.7 14a8.8 8.8 0 0 1-10.8-10.7A9 9 0 1 0 20.7 14Z"/>',
  edit: '<path d="m4 20 4.5-1 12-12a2 2 0 0 0-3.5-3.5l-12 12L4 20Zm10-14 3.5 3.5"/>',
  check: '<path d="m5 12 4 4 10-10"/>',
  eyeOff: '<path d="m3 3 18 18M7 7c-3 2-5 5-5 5s4 6 10 6c1.5 0 3-.4 4.4-1M10 6c.7-.2 1.3-.2 2-.2 6 0 10 6.2 10 6.2s-.8 1.4-2.3 2.8"/>',
  reload: '<path d="M20 4v5h-5m5 0a8 8 0 1 0 .4 6"/>',
  trash: '<path d="M3.5 6.5h17M9 6V4h6v2m-9 1 1 13h10l1-13m-8 3v7m4-7v7"/>',
  link: '<path d="M10 13a4 4 0 0 0 5.7.2l4.2-4.1a4 4 0 0 0-5.6-5.7L12 5.8"/><path d="M14 11a4 4 0 0 0-5.7-.2l-4.2 4.1a4 4 0 0 0 5.6 5.7l2.3-2.4"/>',
  grid: '<rect x="4" y="4" width="6" height="6" rx="1.4"/><rect x="14" y="4" width="6" height="6" rx="1.4"/><rect x="4" y="14" width="6" height="6" rx="1.4"/><rect x="14" y="14" width="6" height="6" rx="1.4"/>',
  eye: '<path d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.5"/>',
  person: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1"/>',
  upload: '<path d="M12 15V4m-4 4 4-4 4 4M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="9" r="1.4"/><path d="m4 18 5-5 3 3 4-5 4 4"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2 2.3 3 5.4 3 9s-1 6.7-3 9m0-18c-2 2.3-3 5.4-3 9s1 6.7 3 9"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 17.5h2"/>',
  desktop: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  external: '<path d="M13 5h6v6m0-6-8 8m6 0v4a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h4"/>',
  qr: '<rect x="3" y="3" width="6" height="6" rx="1"/><rect x="15" y="3" width="6" height="6" rx="1"/><rect x="3" y="15" width="6" height="6" rx="1"/><path d="M15 15h3v3h3v3m-6 0v-3m6-3v-1"/>',
  play: '<path d="m9 5 11 7-11 7z"/>',
  music: '<path d="M9 18V6l11-2v12M9 18a3 3 0 1 1-3-2 3 3 0 0 1 3 2Zm11-2a3 3 0 1 1-3-2 3 3 0 0 1 3 2Z"/>',
  social: '<circle cx="6" cy="12" r="2.5"/><circle cx="17" cy="5" r="2.5"/><circle cx="17" cy="19" r="2.5"/><path d="m8 10 7-4m-7 8 7 4"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  flag: '<path d="M5 21V4m0 1c4-5 9 3 14-1v9c-5 4-10-4-14 1"/>',
  quote: '<path d="M10 7a5 5 0 0 0-5 5v4h5v-4H7m12-5a5 5 0 0 0-5 5v4h5v-4h-3"/>',
  up: '<path d="m7 14 5-5 5 5"/>',
  down: '<path d="m7 10 5 5 5-5"/>',
};

export function addIcon(target, key = target.dataset.icon) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = icons[key];
  target.replaceChildren(svg);
}

export function prependIcon(target, key) {
  const holder = document.createElement('span');
  addIcon(holder, key);
  target.prepend(holder);
}

export function element(tag, className, copy) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (copy !== undefined) node.textContent = copy;
  return node;
}

function embeddedRaster(value) {
  return typeof value === 'string' && /^data:image\/(?:jpeg|webp|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
}

function fallbackAvatar(container, name) {
  if (!name) {
    addIcon(container, 'person');
    return;
  }
  const first = typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter().segment(name).containing(0)?.segment
    : Array.from(name)[0];
  container.textContent = first.toLocaleUpperCase();
}

function embedSource(kind, href) {
  const url = new URL(href);
  if (kind === 'youtube') {
    const [, part, id] = url.pathname.split('/');
    let video;
    if (url.hostname === 'youtu.be') video = part;
    if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname)) {
      video = part === 'watch' ? url.searchParams.get('v') : ['shorts', 'embed', 'live'].includes(part) ? id : '';
    }
    return /^[A-Za-z0-9_-]{11}$/.test(video || '') ? 'https://www.youtube-nocookie.com/embed/' + video : '';
  }
  if (kind === 'spotify' && url.hostname === 'open.spotify.com') {
    const match = url.pathname.match(/^\/(track|album|playlist|episode|show|artist)\/([A-Za-z0-9]{22})\/?$/);
    return match ? 'https://open.spotify.com/embed/' + match[1] + '/' + match[2] : '';
  }
  return '';
}

function renderPlayer(link, preview, href, label) {
  if (!['youtube', 'spotify'].includes(link.kind)) return null;
  const source = embedSource(link.kind, href);
  if (!source) return null;
  const player = element('div', 'profile-player');
  player.dataset.media = link.kind;
  const trigger = element(preview ? 'span' : 'button', 'profile-play');
  const icon = element('span');
  addIcon(icon, link.kind === 'youtube' ? 'play' : 'music');
  trigger.append(icon, document.createTextNode(link.kind === 'youtube' ? t('เล่นวิดีโอ', "Play video") : t('เปิดเครื่องเล่น Spotify', "Open Spotify player")));
  if (!preview) {
    trigger.type = 'button';
    trigger.addEventListener('click', () => {
      const frame = element('iframe');
      frame.title = label;
      frame.allow = 'encrypted-media; fullscreen; picture-in-picture';
      frame.referrerPolicy = 'strict-origin-when-cross-origin';
      frame.src = source;
      player.replaceChildren(frame);
      frame.focus();
    }, { once: true });
  }
  player.append(trigger);
  return player;
}

function renderStory(link, preview, label) {
  const config = {
    event: { icon: 'calendar', action: t('รายละเอียดอีเวนต์', "Event details") },
    milestone: { icon: 'flag', action: t('ดูรายละเอียด', "View details") },
    quote: { icon: 'quote', action: t('ดูที่มา', "View source") },
  }[link.kind];
  const story = element('div', 'profile-story');
  const icon = element('span', 'profile-story-icon');
  addIcon(icon, config.icon);
  const copy = element('div', 'profile-story-copy');
  if (link.kind === 'quote' && link.subtitle) {
    copy.append(element('blockquote', '', link.subtitle), element('p', 'profile-story-byline', label));
  } else {
    copy.append(element(preview ? 'h4' : 'h2', '', label));
    if (link.subtitle) copy.append(element('p', '', link.subtitle));
  }
  if (embeddedRaster(link.thumbnail)) {
    const image = element('img', 'profile-story-image');
    image.alt = '';
    image.src = link.thumbnail;
    image.loading = 'lazy';
    copy.append(image);
  }
  const href = normalizeLinkUrl(link.url);
  if (href) {
    const more = element(preview ? 'span' : 'a', 'profile-story-action', config.action);
    prependIcon(more, 'external');
    if (!preview) {
      more.href = href;
      more.rel = 'noopener noreferrer ugc';
    }
    copy.append(more);
  }
  story.append(icon, copy);
  return story;
}

function socialHandle(url, override) {
  const supplied = override?.trim().replace(/^@/, '');
  if (supplied && /^[\p{L}\p{N}_.-]+$/u.test(supplied)) return '@' + supplied;
  try {
    const parts = new URL(url).pathname.split('/').filter(Boolean).map(decodeURIComponent);
    const segment = parts.find(part => part.startsWith('@')) || (parts.length === 1 ? parts[0] : '');
    const name = segment?.replace(/^@/, '');
    return name && /^[\p{L}\p{N}_.-]+$/u.test(name) ? '@' + name : '';
  } catch { return ''; }
}

function profileLink(link, preview, socialLabel) {
  const label = String(link?.label ?? '').trim();
  if (!label || link.hidden) return null;
  if (link.kind === 'heading') {
    const section = element('div', 'profile-section-label');
    section.append(element(preview ? 'h4' : 'h2', '', label));
    if (link.subtitle) section.append(element('p', '', link.subtitle));
    return section;
  }
  if (link.kind === 'text') {
    const note = element('div', 'profile-note');
    note.append(element('strong', '', label));
    if (link.subtitle) note.append(element('p', '', link.subtitle));
    return note;
  }
  if (['event', 'milestone', 'quote'].includes(link.kind)) return renderStory(link, preview, label);
  const href = normalizeLinkUrl(link?.url);
  if (!href) return null;
  const card = element(preview ? 'span' : 'a', 'profile-link profile-glass');
  if (!preview) {
    card.href = href;
    card.rel = 'noopener noreferrer ugc';
  }
  const social = link.kind === 'social';
  const service = serviceFor(href);
  const image = !(social && socialLabel === 'handle' && service) && embeddedRaster(link.thumbnail);
  if (social) card.classList.add('profile-social-link');
  if (link.featured && !social) card.classList.add('profile-featured-link');
  if (image) {
    const thumbnail = element('img', 'profile-link-thumb');
    thumbnail.src = link.thumbnail;
    thumbnail.alt = '';
    thumbnail.loading = 'lazy';
    card.append(thumbnail);
  } else {
    const icon = element('span', 'profile-link-icon');
    if (service) icon.append(serviceIcon(service));
    else addIcon(icon, { social: 'social', youtube: 'play', spotify: 'music' }[link.kind] || 'link');
    card.append(icon);
  }
  const text = element('span', 'profile-link-copy');
  const handle = social && socialLabel === 'handle' ? socialHandle(href, link.subtitle) : '';
  const displayLabel = handle || label;
  text.append(element('span', 'profile-link-name', displayLabel));
  if (handle && !preview) card.setAttribute('aria-label', (service?.[0] || label) + ' ' + handle);
  if (link.subtitle && !social) text.append(element('span', 'profile-link-subtitle', link.subtitle));
  card.append(text);
  const player = renderPlayer(link, preview, href, label);
  if (!player) return card;
  const provider = link.kind === 'youtube' ? 'YouTube' : 'Spotify';
  text.append(element('span', 'profile-link-subtitle', t('เปิดบน ', 'Open on ') + provider));
  const group = element('div', 'profile-media-link');
  group.append(card, player);
  return group;
}

export function renderProfile(target, profile, { preview = false } = {}) {
  const theme = Object.hasOwn(THEMES, profile.theme) ? profile.theme : 'monogram';
  const accent = /^#[a-f0-9]{6}$/i.test(profile.accent) ? profile.accent : THEMES[theme].accent;
  const caption = String(profile.displayName ?? '').trim();
  target.dataset.theme = theme;
  target.dataset.tone = profile.textTone === 'light' ? 'light' : 'dark';
  target.dataset.buttonStyle = profile.buttonStyle || 'glass';
  target.dataset.linkLayout = profile.linkLayout === 'grid' ? 'grid' : 'list';
  target.dataset.alignment = profile.alignment === 'left' ? 'left' : 'center';
  const hasCustomBackground = embeddedRaster(profile.background);
  target.toggleAttribute('data-custom-background', hasCustomBackground);
  target.style.setProperty('--profile-accent', accent);
  const overlay = Math.max(0, Math.min(100, profile.overlay || 0)) / 100;
  const glass = Math.max(0, Math.min(100, profile.glass ?? 55)) / 100;
  target.style.setProperty('--wall-overlay', String(overlay));
  target.style.setProperty('--glass-strength', String(.34 + .48 * glass));
  target.style.setProperty('--profile-blur', (12 + 22 * glass) + 'px');
  const rgb = [1, 3, 5].map(offset => parseInt(accent.slice(offset, offset + 2), 16) / 255)
    .map(channel => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4);
  target.style.setProperty('--solid-ink', rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722 > .179 ? '#000' : '#fff');

  const wall = element('div', 'profile-wall');
  wall.setAttribute('aria-hidden', 'true');
  if (hasCustomBackground) {
    const image = element('img');
    image.alt = '';
    image.src = profile.background;
    wall.append(image);
  }
  const content = element('div', 'profile-content');
  const identity = element('header', 'profile-identity profile-glass');
  const avatar = element('div', 'profile-avatar');
  avatar.setAttribute('aria-hidden', 'true');
  if (embeddedRaster(profile.avatar)) {
    const image = element('img');
    image.alt = '';
    image.src = profile.avatar;
    image.addEventListener('error', () => fallbackAvatar(avatar, caption), { once: true });
    avatar.append(image);
  } else {
    fallbackAvatar(avatar, caption);
  }
  const title = element(preview ? 'h3' : 'h1', 'profile-name', caption || t('ชื่อของคุณ', "Your name"));
  title.dir = 'auto';
  const details = element('div', 'profile-identity-text');
  details.append(title);
  if (profile.username) details.append(element('p', 'profile-username', '@' + profile.username));
  if (profile.bio?.trim()) {
    const bio = element('p', 'profile-bio', profile.bio.trim());
    bio.dir = 'auto';
    details.append(bio);
  }
  identity.append(avatar, details);
  content.append(identity);

  let group;
  for (const link of profile.links || []) {
    const card = profileLink(link, preview, profile.socialLabel);
    if (!card) continue;
    const social = link.kind === 'social';
    if (!group || social !== group.social) {
      const list = element('ul', social ? 'profile-socials' : 'profile-links');
      list.setAttribute('aria-label', social ? t('ช่องทางโซเชียล', "Social profiles") : t('ลิงก์ของ ', "Links for ") + (caption || t('คุณ', "you")));
      content.append(list);
      group = { list, social };
    }
    const item = element('li');
    item.append(card);
    group.list.append(item);
  }

  const footer = element(preview ? 'div' : 'nav', 'profile-footer');
  if (!preview) footer.setAttribute('aria-label', t('แอป Taithai', 'Taithai apps'));
  const actions = [
    ['/linktree/', 'link', t('สร้าง Linktree ของคุณ', 'Create your own Linktree')],
    ['/#apps', 'grid', t('สำรวจแอปอื่นของ Taithai', 'Explore other Taithai apps')],
  ];
  for (const [url, icon, label] of actions) {
    const action = element(preview ? 'span' : 'a', 'profile-brand profile-glass profile-navigation-glass');
    if (!preview) action.href = url;
    const symbol = element('span');
    addIcon(symbol, icon);
    action.append(symbol, document.createTextNode(label));
    footer.append(action);
  }
  content.append(footer);
  updateProfileOptics(target, wall, content, { theme, background: hasCustomBackground ? profile.background : '',
    accent: rgb.map((_, index) => parseInt(accent.slice(1 + index * 2, 3 + index * 2), 16) / 255),
    dark: profile.textTone === 'light', overlay, glass });
}
