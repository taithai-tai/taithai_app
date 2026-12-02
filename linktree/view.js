import { normalizeLinkUrl } from './store.js';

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

export function element(tag, className, copy) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (copy !== undefined) node.textContent = copy;
  return node;
}

function embeddedRaster(value) {
  return typeof value === 'string' && /^data:image\/(?:jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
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

function profileLink(link, preview) {
  const label = String(link?.label ?? '').trim();
  const href = normalizeLinkUrl(link?.url);
  if (!label || !href) return null;
  const card = element(preview ? 'span' : 'a', 'profile-link profile-glass');
  if (!preview) {
    card.href = href;
    card.rel = 'noopener noreferrer ugc';
  }
  const icon = element('span', 'profile-link-icon');
  addIcon(icon, 'link');
  card.append(icon, element('span', 'profile-link-name', label));
  return card;
}

export function renderProfile(target, profile, { preview = false } = {}) {
  const theme = Object.hasOwn(THEMES, profile.theme) ? profile.theme : 'monogram';
  const accent = /^#[a-f0-9]{6}$/i.test(profile.accent) ? profile.accent : THEMES[theme].accent;
  const caption = String(profile.displayName ?? '').trim();
  target.dataset.theme = theme;
  target.dataset.tone = profile.textTone === 'light' ? 'light' : 'dark';
  target.dataset.buttonStyle = profile.buttonStyle || 'glass';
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
  const title = element(preview ? 'h3' : 'h1', 'profile-name', caption || 'ชื่อของคุณ');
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

  const cards = (profile.links || []).map(link => profileLink(link, preview)).filter(Boolean);
  if (cards.length) {
    const list = element('ul', 'profile-links');
    list.setAttribute('aria-label', 'ลิงก์ของ ' + (caption || 'คุณ'));
    for (const card of cards) {
      const item = element('li');
      item.append(card);
      list.append(item);
    }
    content.append(list);
  }

  const footer = element(preview ? 'span' : 'a', 'profile-brand');
  if (!preview) footer.href = '/linktree/';
  const brandIcon = element('span');
  addIcon(brandIcon, 'link');
  footer.append(brandIcon, document.createTextNode('Taithai Linktree'));
  content.append(footer);
  target.replaceChildren(wall, content);
}

export function enableGlassLighting(target) {
  const feedback = matchMedia('(pointer: fine) and (prefers-reduced-motion: no-preference)');
  let previous;
  target.addEventListener('pointermove', event => {
    if (!feedback.matches) return;
    const card = event.target.closest('.profile-glass');
    if (card !== previous) previous?.style.removeProperty('--reflection');
    previous = card;
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const x = Math.max(0, Math.min(100, Math.round((event.clientX - rect.left) / rect.width * 100)));
    card.style.setProperty('--reflection', x + '%');
  }, { passive: true });
  target.addEventListener('pointerleave', () => previous?.style.removeProperty('--reflection'), { passive: true });
}
