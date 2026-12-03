import { backendOrigin, publishableKey, callBackend } from './taithai-backend.js';
import { getOwnerSessionManager } from './site-owner-session.js';

function loadSdk() {
  if (window.supabase?.createClient) return Promise.resolve(window.supabase);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/assets/supabase-sdk.js';
    script.onload = () => window.supabase?.createClient ? resolve(window.supabase) : reject(Error('AUTH_UNAVAILABLE'));
    script.onerror = () => { script.remove(); reject(Error('AUTH_UNAVAILABLE')); };
    document.head.append(script);
  });
}
let clientPromise;
export function getBackendClient() {
  if (!clientPromise) clientPromise = loadSdk().then(({ createClient }) =>
    createClient(backendOrigin, publishableKey, { auth: {
      storageKey: 'taithai.account.v2', flowType: 'pkce', detectSessionInUrl: false
    } })
  ).catch(error => { clientPromise = null; throw error; });
  return clientPromise;
}
const listeners = new Set();
export const auth = { currentUser: null, authStateReady: () => ready() };
const ownerSession = getOwnerSessionManager(auth);
export const refreshOwnerAppSession = user => ownerSession.refresh(user);

function setSession(session) {
  const source = session?.user;
  const user = source ? {
    uid: source.id, email: source.email || '', emailVerified: Boolean(source.email_confirmed_at),
    displayName: String(source.user_metadata?.display_name || ''), photoURL: '',
    providerData: [{ providerId: 'email' }], metadata: { creationTime: source.created_at, lastSignInTime: source.last_sign_in_at },
    async getIdToken() {
      const { data, error } = await (await getBackendClient()).auth.getSession();
      if (error || data.session?.user.id !== source.id) throw Error('ACCOUNT_CHANGED');
      return data.session.access_token;
    },
    async getIdTokenResult() { return { token: await this.getIdToken(), signInProvider: 'email' }; }
  } : null;
  auth.currentUser = user;
  for (const notify of listeners) notify(user);
  // Leave the SDK callback before using its session lock again.
  if (user) setTimeout(() => {
    if (auth.currentUser === user) {
      void ownerSession.refresh(user).catch(() => {});
      if (user.emailVerified) void import('../linktree/store.js').then(m => m.ensureAccountUsername(user)).catch(() => {});
    }
  }, 0);
}
let startup;
function ready() {
  if (!startup) startup = getBackendClient().then(c => new Promise(resolve => {
    c.auth.onAuthStateChange((_event, session) => { setSession(session); resolve(); });
  })).catch(error => { startup = null; throw error; });
  return startup;
}
export function subscribeAuth(callback) {
  let active = true;
  const notify = user => { if (active) callback(user); };
  ready().then(() => { if (active) { listeners.add(notify); notify(auth.currentUser); } }).catch(() => notify(null));
  return () => { active = false; listeners.delete(notify); };
}
export async function logout() {
  const c = await getBackendClient();
  try { await ownerSession.clear(); } finally {
    const { error } = await c.auth.signOut({ scope: 'local' });
    if (error) throw error;
  }
}
export async function updateProfile(user, { displayName }) {
  if (auth.currentUser?.uid !== user.uid) throw Error('ACCOUNT_CHANGED');
  const { error } = await (await getBackendClient()).auth.updateUser({ data: { display_name: displayName } });
  if (error) throw error;
}
export async function sendEmailCode(email) {
  const { error } = await (await getBackendClient()).auth.signInWithOtp({ email, options: {
    shouldCreateUser: true, emailRedirectTo: 'https://taithai.app/account/'
  } });
  if (error) throw error;
}
export async function verifyEmailCode(email, token) {
  const { data, error } = await (await getBackendClient()).auth.verifyOtp({ type: 'email', email, token });
  if (error || !data.session) throw error || Error('INVALID_CODE');
  return auth.currentUser;
}
export async function openSignIn() {
  const { openSignInDialog } = await import('./taithai-sign-in.js');
  return openSignInDialog({ sendEmailCode, verifyEmailCode, channels: () => callBackend('taithai_auth_channels',{}) });
}
