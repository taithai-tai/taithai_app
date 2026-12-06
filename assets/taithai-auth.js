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

const accountReturn = 'https://taithai.app/account/';
const address = value => String(value || '').trim().toLowerCase();
export let callbackNotice = '';

function setSession(session) {
  const source = session?.user;
  let handleRequest;
  const user = source ? {
    uid: source.id, email: source.email || '', pendingEmail: source.new_email || '', emailVerified: Boolean(source.email_confirmed_at),
    displayName: String(source.user_metadata?.display_name || source.user_metadata?.full_name || ''), photoURL: '',
    providerData: [...new Set(['email', ...(source.app_metadata?.providers || [])])].map(id => ({ providerId: id === 'google' ? 'google.com' : id })), metadata: { creationTime: source.created_at, lastSignInTime: source.last_sign_in_at },
    accountHandle: null,
    getAccountHandle() {
      if (!handleRequest) handleRequest = import('../linktree/store.js').then(m => m.ensureAccountUsername(user)).then(profile => {
        if (auth.currentUser !== user) throw Error('ACCOUNT_CHANGED');
        const handle = profile.accountHandle || profile.username;
        if (handle !== user.accountHandle) {
          user.accountHandle = handle;
          window.dispatchEvent(new CustomEvent('taithai:account-handle', { detail: { uid: user.uid, handle } }));
        }
        return user.accountHandle;
      }).finally(() => { handleRequest = null; });
      return handleRequest;
    },
    async getIdToken() {
      const { data, error } = await (await getBackendClient()).auth.getSession();
      if (error || data.session?.user.id !== source.id) throw Error('ACCOUNT_CHANGED');
      return data.session.access_token;
    },
    async getIdTokenResult() { return { token: await this.getIdToken(), signInProvider: source.app_metadata?.provider || 'email' }; }
  } : null;
  auth.currentUser = user;
  for (const notify of listeners) notify(user);
  // Leave the SDK callback before using its session lock again.
  if (user) setTimeout(() => {
    if (auth.currentUser === user) {
      void ownerSession.refresh(user).catch(() => {});
      if (user.emailVerified) void user.getAccountHandle().catch(() => {});
    }
  }, 0);
}
let startup;
function ready() {
  if (!startup) startup = getBackendClient().then(async c => {
    const url = new URL(window.location.href);
    if (/^\/account\/?$/.test(url.pathname)) {
      const code = url.searchParams.get('code');
      const hash = new URLSearchParams(url.hash.slice(1));
      const error = url.searchParams.has('error') || hash.has('error');
      const partial = hash.has('message') || url.searchParams.has('message');
      if (code || error || partial) {
        const flowId = url.searchParams.get('sb_flow_id');
        for (const key of ['code','sb_flow_id','error','error_code','error_description','message']) url.searchParams.delete(key);
        url.hash = '';
        window.history.replaceState(window.history.state, '', url.pathname + url.search);
        if (code && !error) {
          const response = await c.auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined);
          callbackNotice = response.error ? 'callbackFailed' : 'callbackDone';
        } else callbackNotice = partial && !error ? 'confirmBoth' : 'callbackFailed';
      }
    }
    return new Promise(resolve => {
      c.auth.onAuthStateChange((_event, session) => { setSession(session); resolve(); });
    });
  }).catch(error => { startup = null; throw error; });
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
function checked(result) {
  if (result.error) throw result.error;
  return result.data;
}
async function signedIn(result) {
  const { session } = checked(result);
  if (!session?.user.email_confirmed_at) throw Error('UNVERIFIED');
  await ready();
  if (auth.currentUser?.uid !== session.user.id) throw Error('ACCOUNT_CHANGED');
  return auth.currentUser;
}
export async function sendEmailCode(email, shouldCreateUser = true) {
  checked(await (await getBackendClient()).auth.signInWithOtp({ email: address(email), options: {
    shouldCreateUser, emailRedirectTo: accountReturn
  } }));
}
export async function verifyEmailCode(email, token) {
  return signedIn(await (await getBackendClient()).auth.verifyOtp({ type: 'email', email: address(email), token }));
}
export async function register({ email, password, name }) {
  const response = await (await getBackendClient()).auth.signUp({
    email: address(email), password, options: { data: { display_name: name }, emailRedirectTo: accountReturn }
  });
  if (['user_already_exists', 'email_exists'].includes(response.error?.code)) return null;
  const { session } = checked(response);
  return session ? signedIn(response) : null;
}
export async function resendRegistration(email) {
  checked(await (await getBackendClient()).auth.resend({ type: 'signup', email: address(email), options: { emailRedirectTo: accountReturn } }));
}
export async function passwordLogin(email, password) {
  return signedIn(await (await getBackendClient()).auth.signInWithPassword({ email: address(email), password }));
}
let googleSettings;
export async function googleAvailable() {
  if (!googleSettings) googleSettings = fetch(backendOrigin + '/auth/v1/settings', {
    headers: { apikey: publishableKey }, credentials: 'omit', signal: AbortSignal.timeout(8000)
  }).then(async response => response.ok && (await response.json()).external?.google === true)
    .catch(() => { googleSettings = null; return false; });
  return googleSettings;
}
export async function googleLogin() {
  checked(await (await getBackendClient()).auth.signInWithOAuth({ provider: 'google', options: { redirectTo: accountReturn } }));
}
export async function openSignIn(mode = 'code') {
  await ready();
  const { openSignInDialog } = await import('./taithai-sign-in.js');
  return openSignInDialog({ sendEmailCode, verifyEmailCode, register, resendRegistration, passwordLogin,
    googleLogin, googleAvailable, channels: () => callBackend('taithai_auth_channels', {}) }, mode);
}
async function currentClient(user) {
  const c = await getBackendClient();
  const { session } = checked(await c.auth.getSession());
  if (!user?.uid || session?.user.id !== user.uid || address(session.user.email) !== address(user.email)
      || auth.currentUser?.uid !== user.uid) throw Error('ACCOUNT_CHANGED');
  return c;
}
export async function changeEmail(user, email) {
  const c = await currentClient(user);
  if (address(email) === address(user.email)) throw Error('SAME_EMAIL');
  checked(await c.auth.updateUser({ email: address(email) }, { emailRedirectTo: accountReturn }));
}
export async function sendPasswordCode(user) {
  await currentClient(user);
  await sendEmailCode(user.email, false);
}
export async function changePassword(user, token, password) {
  const c = await currentClient(user);
  // Verify in a temporary in-memory session so a tab switching accounts cannot redirect the update.
  const isolated = window.supabase.createClient(backendOrigin, publishableKey, { auth: {
    storageKey: 'taithai.verify.' + crypto.randomUUID(), persistSession: false, autoRefreshToken: false, detectSessionInUrl: false
  } });
  try {
    const { session } = checked(await isolated.auth.verifyOtp({ email: address(user.email), token, type: 'email' }));
    if (session?.user.id !== user.uid || !session.user.email_confirmed_at) throw Error('ACCOUNT_CHANGED');
    await currentClient(user);
    checked(await isolated.auth.updateUser({ password }));
    if (auth.currentUser?.uid === user.uid) checked(await c.auth.setSession({
      access_token: session.access_token, refresh_token: session.refresh_token
    }));
  } finally {
    await isolated.auth.dispose();
  }
}
export async function openCredentialSettings(user, mode) {
  await currentClient(user);
  const { openCredentialsDialog } = await import('./taithai-sign-in.js');
  return openCredentialsDialog({ changeEmail, sendPasswordCode, changePassword }, user, mode);
}

export async function refreshAccount(user) {
  const c = await currentClient(user);
  const { user: latest } = checked(await c.auth.getUser());
  if (latest.id === user.uid && auth.currentUser?.uid === user.uid && (user.email !== latest.email || user.pendingEmail !== (latest.new_email || ''))) {
    checked(await c.auth.refreshSession());
  }
}
