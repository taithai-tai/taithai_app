import { callBackend } from '../assets/taithai-backend.js';
const FIRESTORE_DATABASE = 'ai-studio-remixtaithaiapp-75e1f35e-2cc5-45a8-8a42-e4a81ea8cffb';
const PUBLIC_DOCUMENTS = 'projects/gen-lang-client-0141234491/databases/' + FIRESTORE_DATABASE + '/documents';

export const PROFILE_LIMITS = Object.freeze({
  avatar: 64000, background: 420000, displayName: 80, bio: 360,
  links: 12, label: 80, url: 1024, subtitle: 220, thumbnail: 20000,
});
export const PROFILE_THEMES = Object.freeze(['monogram', 'tidal', 'glacier', 'dusk', 'prism', 'ember', 'matcha', 'moon', 'pearl', 'orchid']);
export const PROFILE_LINK_KINDS = Object.freeze([
  'link', 'heading', 'text', 'social', 'youtube', 'spotify', 'event', 'milestone', 'quote',
]);

const usernamePattern = /^[a-z0-9][a-z0-9_-]{1,28}[a-z0-9](?![\s\S])/;
const controlCharacters = /[\x00-\x1f\x7f]/;
const bioControlCharacters = /[\x00-\x08\x0b-\x1f\x7f]/;
const embeddedImage = /^data:image\/(?:(?:jpeg|webp);base64,[A-Za-z0-9+/]+|png;base64,iVBORw0KGgo[A-Za-z0-9+/]+)={0,2}(?![\s\S])/;

function profileError(code) {
  return Object.assign(new Error(code), { code });
}

export function normalizeUsername(value) {
  return String(value ?? '').trim().replace(/[A-Z]/g, letter => letter.toLowerCase());
}

export function isValidUsername(value) {
  return typeof value === 'string' && (usernamePattern.test(value) || /^t\.[a-z0-9][a-z0-9_-]{0,25}[a-z0-9](?![\s\S])/.test(value));
}

export function isInitialAccountProfile(profile) {
  return profile?.initialAccount === true;
}

function googleDisplayName(user) {
  const name = String(user.displayName ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim();
  if (name.includes('@')) return '';
  return [...name].slice(0, PROFILE_LIMITS.displayName).join('').trim();
}

function usernameStem(user) {
  return normalizeUsername(googleDisplayName(user).normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-$/, ''));
}

function suffixedUsername(stem) {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(4));
  const suffix = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  const prefix = stem.slice(0, 30 - suffix.length - 1).replace(/-$/, '');
  return prefix + '-' + suffix;
}

function initialAccountProfile(user, username) {
  return {
    ...normalizeProfile({ username, displayName: googleDisplayName(user) || username }),
    initialAccount: true,
    revision: 1,
  };
}

export function normalizeLinkUrl(value) {
  let input = String(value ?? '').trim();
  if (/^[\w-]+(?:\.[\w-]+)+(?:[/:?#]|$)/u.test(input)) {
    input = `https://${input}`;
  }
  if (input.length > PROFILE_LIMITS.url || !/^https?:\/\//i.test(input) || /\s/u.test(input) || controlCharacters.test(input)) return '';
  try {
    const url = new URL(input);
    if (url.username || url.password || !url.hostname || url.href.length > PROFILE_LIMITS.url) return '';
    return url.href;
  } catch {
    return '';
  }
}

function profileText(value, limit, controlPattern, code, required = false) {
  if (typeof value !== 'string') throw profileError(code);
  const text = value.trim();
  if ((required && !text) || [...text].length > limit || controlPattern.test(text)) throw profileError(code);
  return text;
}

function profileImage(value, limit) {
  if (value === '') return value;
  if (typeof value !== 'string' || value.length > limit || !embeddedImage.test(value)) throw profileError('INVALID_IMAGE');
  return value;
}

function validateLinks(links) {
  if (!Array.isArray(links) || links.length > PROFILE_LIMITS.links) throw profileError('INVALID_LINKS');
  return Array.from(links, link => {
    const label = profileText(link?.label, PROFILE_LIMITS.label, controlCharacters, 'INVALID_LINK', true);
    const kind = link.kind === undefined ? 'link' : link.kind;
    if (!PROFILE_LINK_KINDS.includes(kind)) throw profileError('INVALID_LINK');
    const noDestination = kind === 'heading' || kind === 'text';
    const optionalDestination = kind === 'event' || kind === 'milestone' || kind === 'quote';
    if (link.url !== undefined && typeof link.url !== 'string') throw profileError('INVALID_LINK');
    const input = link.url ?? '';
    const url = normalizeLinkUrl(input);
    if (noDestination ? input !== '' : (!optionalDestination || input !== '') && !url) {
      throw profileError('INVALID_LINK');
    }
    const saved = { label, url };
    if (link.kind !== undefined) saved.kind = kind;
    if (link.subtitle !== undefined) {
      if (typeof link.subtitle !== 'string') throw profileError('INVALID_LINK');
      saved.subtitle = profileText(
        link.subtitle.replace(/\r\n?/g, '\n'), PROFILE_LIMITS.subtitle, bioControlCharacters, 'INVALID_LINK'
      );
    }
    if (link.thumbnail !== undefined) saved.thumbnail = profileImage(link.thumbnail, PROFILE_LIMITS.thumbnail);
    for (const option of ['featured', 'hidden']) {
      if (link[option] === undefined) continue;
      if (typeof link[option] !== 'boolean') throw profileError('INVALID_LINK');
      saved[option] = link[option];
    }
    return saved;
  });
}

function splitProfileLinks(profile) {
  const links = [];
  const hiddenLinks = [];
  profile.links.forEach((block, position) => {
    if (block.hidden === true) hiddenLinks.push({ ...block, position });
    else links.push(block);
  });
  const publicProfile = { ...profile, links };
  const ownerProfile = hiddenLinks.length ? { ...publicProfile, hiddenLinks } : publicProfile;
  return { ownerProfile, publicProfile };
}

function unpackProfile(data) {
  if (!data?.hiddenLinks?.length) return data ?? null;
  const { hiddenLinks, ...profile } = data;
  const links = [...profile.links];
  const ordered = [...hiddenLinks].sort((left, right) => (left.position ?? 0) - (right.position ?? 0));
  for (const { position, ...block } of ordered) {
    links.splice(Number.isInteger(position) && position >= 0 ? position : links.length, 0, block);
  }
  return { ...profile, links };
}

/** Validate editable fields without including identity or account metadata. */
export function normalizeProfile(profile) {
  const username = normalizeUsername(profile?.username);
  if (!isValidUsername(username)) throw profileError('INVALID_USERNAME');
  const displayName = profileText(profile.displayName, PROFILE_LIMITS.displayName, controlCharacters, 'INVALID_NAME', true);
  const bio = profileText(String(profile.bio ?? '').replace(/\r\n?/g, '\n'), PROFILE_LIMITS.bio, bioControlCharacters, 'INVALID_BIO');
  const avatar = profileImage(profile.avatar ?? '', PROFILE_LIMITS.avatar);
  const background = profileImage(profile.background ?? '', PROFILE_LIMITS.background);
  const {
    theme = 'monogram', accent = '#59524b', textTone = 'dark', buttonStyle = 'glass',
    glass = 55, overlay = 4, alignment = 'center', linkLayout, socialLabel, published = false,
  } = profile;
  const validPercent = number => Number.isInteger(number) && number >= 0 && number <= 100;
  if (!PROFILE_THEMES.includes(theme) || typeof accent !== 'string' || accent.length !== 7 || !/^#[a-f0-9]{6}$/i.test(accent)
    || !['light', 'dark'].includes(textTone) || !['glass', 'solid', 'outline'].includes(buttonStyle)
    || !validPercent(glass) || !validPercent(overlay) || !['center', 'left'].includes(alignment)
    || (linkLayout !== undefined && !['list', 'grid'].includes(linkLayout))
    || (socialLabel !== undefined && !['name', 'handle'].includes(socialLabel))
    || typeof published !== 'boolean') throw profileError('INVALID_APPEARANCE');
  const links = validateLinks(profile.links ?? []);
  return { username, displayName, bio, avatar, background, theme, accent, textTone, buttonStyle, glass, overlay, alignment, published, links,
    ...(linkLayout === undefined ? {} : { linkLayout }),
    ...(socialLabel === undefined ? {} : { socialLabel }) };
}

export function createProfileStore(db, { doc, getDocFromServer, runTransaction }, currentUser) {
  const ownerRef = uid => doc(db, 'linktreeAccounts', uid);
  const nameRef = username => doc(db, 'linktreeNames', username);
  const publicRef = username => doc(db, 'linktreeProfiles', username);

  function requireOwner(user) {
    if (!user?.uid || currentUser()?.uid !== user.uid) throw profileError('SIGN_IN_REQUIRED');
    if (!user.email || !user.emailVerified) throw profileError('EMAIL_NOT_VERIFIED');
  }

  async function requireAvailableUsername(transaction, username) {
    const reservation = await transaction.get(nameRef(username)).catch(error => {
      if (error?.code === 'permission-denied') throw profileError('USERNAME_TAKEN');
      throw error;
    });
    if (reservation.exists()) throw profileError('USERNAME_TAKEN');
  }

  function writeProfile(transaction, user, previous, saved) {
    requireOwner(user);
    const changingName = previous?.username !== saved.username;
    if (changingName) {
      transaction.set(nameRef(saved.username), { uid: user.uid });
      if (previous) transaction.delete(nameRef(previous.username));
    }
    if (previous?.published && (changingName || !saved.published)) {
      transaction.delete(publicRef(previous.username));
    }
    const { ownerProfile, publicProfile } = splitProfileLinks(saved);
    transaction.set(ownerRef(user.uid), ownerProfile);
    if (saved.published) transaction.set(publicRef(saved.username), publicProfile);
    return saved;
  }

  async function assignUsername(user, username, keepExisting) {
    return runTransaction(db, async transaction => {
      const previous = unpackProfile((await transaction.get(ownerRef(user.uid))).data());
      requireOwner(user);
      if (previous && (keepExisting || previous.username === username)) return previous;
      await requireAvailableUsername(transaction, username);
      const saved = previous
        ? { ...previous, username, revision: previous.revision + 1 }
        : initialAccountProfile(user, username);
      return writeProfile(transaction, user, previous, saved);
    });
  }

  return {
    async loadOwnProfile(user) {
      requireOwner(user);
      const snapshot = await getDocFromServer(ownerRef(user.uid));
      requireOwner(user);
      return snapshot.exists() ? unpackProfile(snapshot.data()) : null;
    },

    async loadPublicProfile(username) {
      if (!isValidUsername(username)) return null;
      const snapshot = await getDocFromServer(publicRef(username));
      return snapshot.data()?.published === true ? snapshot.data() : null;
    },

    async ensureAccountUsername(user) {
      requireOwner(user);
      const stem = usernameStem(user);
      const useStem = isValidUsername(stem);
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const username = attempt === 0 && useStem ? stem : suffixedUsername(useStem ? stem : 'member');
        try {
          return await assignUsername(user, username, true);
        } catch (error) {
          if (error?.code !== 'USERNAME_TAKEN' || attempt === 5) throw error;
        }
      }
    },

    async renameAccountUsername(user, value) {
      requireOwner(user);
      const username = normalizeUsername(value);
      if (!isValidUsername(username)) throw profileError('INVALID_USERNAME');
      return assignUsername(user, username, false);
    },

    async saveProfile(user, profile, previousUsername = '') {
      requireOwner(user);
      const next = normalizeProfile(profile);
      const account = ownerRef(user.uid);

      return runTransaction(db, async transaction => {
        const previous = (await transaction.get(account)).data();
        if ((previous?.username || '') !== previousUsername || (previous?.revision || 0) !== (profile.revision || 0)) {
          throw profileError('PROFILE_CHANGED');
        }

        if (previous?.username !== next.username) await requireAvailableUsername(transaction, next.username);
        const saved = { ...next, revision: (previous?.revision || 0) + 1 };
        return writeProfile(transaction, user, previous, saved);
      });
    },
  };
}

async function ownerCall(user, method, body = {}) {
  const { auth } = await import('../assets/taithai-auth.js');
  if (!user?.uid || auth.currentUser?.uid !== user.uid) throw profileError('SIGN_IN_REQUIRED');
  const result = await callBackend(method, body, await user.getIdToken());
  if (auth.currentUser?.uid !== user.uid) throw profileError('SIGN_IN_REQUIRED');
  return result;
}
export function loadOwnProfile(user) {
  return ownerCall(user, 'taithai_my_linktree');
}

function publicField(value) {
  if ('mapValue' in value) {
    return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([key, field]) => [key, publicField(field)]));
  }
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(publicField);
  if ('integerValue' in value) return Number(value.integerValue);
  return value.stringValue ?? value.booleanValue ?? value.doubleValue ?? null;
}

export async function loadPublicProfile(username) {
  if (!isValidUsername(username)) return null;
  try {
    return await callBackend('taithai_public_linktree', { handle: username });
  } catch (error) {
    if (error.code !== 'LEGACY_LOOKUP_PENDING') throw error;
  }
  const name = PUBLIC_DOCUMENTS + '/linktreeProfiles/' + username;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    // A single anonymous read follows the same document rules without opening a realtime listener.
    const response = await fetch('https://firestore.googleapis.com/v1/' + PUBLIC_DOCUMENTS + ':batchGet', {
      method: 'POST', credentials: 'omit', cache: 'no-store', signal: controller.signal,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ documents: [name] }),
    });
    if (!response.ok) throw profileError('PROFILE_SERVICE_UNAVAILABLE');
    const [result] = await response.json();
    if (result?.missing === name) return null;
    if (result?.found?.name !== name || !result.found.fields) throw profileError('PROFILE_SERVICE_UNAVAILABLE');
    if (result.found.fields.published?.booleanValue !== true) return null;
    return publicField({ mapValue: result.found });
  } finally {
    clearTimeout(timeout);
  }
}

export async function saveProfile(user, profile) {
  return ownerCall(user, 'taithai_save_linktree', {
    candidate: normalizeProfile(profile), expected_revision: profile.revision || 0, provision: false
  });
}

export async function ensureAccountUsername(user) {
  const previous = await ownerCall(user, 'taithai_my_account_profile');
  if (previous) return previous;
  const chosenStem = usernameStem(user);
  const stem = chosenStem || 'member';
  for (let attempt = 0; attempt < 6; attempt++) {
    const suffix = suffixedUsername(stem.slice(0,18));
    const name = 't.' + (attempt === 0 && chosenStem.length >= 2 ? stem.slice(0,27).replace(/-$/, '') : suffix);
    const candidate = initialAccountProfile(user, name);
    delete candidate.revision;
    try {
      return await ownerCall(user, 'taithai_save_linktree', { candidate, expected_revision: 0, provision: true });
    } catch (error) {
      if (error.code !== 'USERNAME_TAKEN' || attempt === 5) throw error;
    }
  }
}

export async function renameAccountUsername(user, value) {
  const previous = await ensureAccountUsername(user);
  let username = normalizeUsername(value);
  if (username === previous.accountHandle) return previous;
  if (previous.username.startsWith('t.') && !username.startsWith('t.')) username = 't.' + username;
  if (!isValidUsername(username)) throw profileError('INVALID_USERNAME');
  if (previous.username === username) return previous;
  const { revision, accountHandle, ...candidate } = previous;
  return ownerCall(user, 'taithai_save_linktree', {candidate:{...candidate,username}, expected_revision:revision, provision:false});
}
