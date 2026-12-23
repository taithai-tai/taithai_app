
const load = () => import('/assets/taithai-auth.js');
export async function subscribe(notify) {
  (await load()).subscribeAuth(user => notify(user ? JSON.stringify({
    uid: user.uid, email: user.email || '', verified: user.emailVerified === true,
    name: user.displayName || '', photo: user.photoURL || ''
  }) : undefined));
}
export async function session() {
  const { auth } = await load();
  await auth.authStateReady();
  const user = auth.currentUser;
  return user ? [user.uid, await user.getIdToken()] : null;
}
export async function sign_in() { return Boolean(await (await load()).openSignIn()); }
export async function sign_out() { await (await load()).logout(); }
export async function rpc(name, payload, token) {
  const { callBackend } = await import('/assets/taithai-backend.js');
  return JSON.stringify(await callBackend(name, JSON.parse(payload), token));
}
