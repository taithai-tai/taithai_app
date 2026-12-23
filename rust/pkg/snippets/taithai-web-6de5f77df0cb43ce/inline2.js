
const load = () => import('/firebase-auth.js?v=20260731-1');
async function me(uid) {
  const api = await load(), user = api.auth.currentUser;
  if (!user || user.uid !== uid) throw Error('ACCOUNT_CHANGED');
  return [api, user];
}
export async function mine(uid) {
  const [api, user] = await me(uid), found = await api.getMyMovieCollection(user);
  return found.exists ? JSON.stringify(found.movies) : null;
}
export async function store(uid, movies) {
  const [api, user] = await me(uid);
  return JSON.stringify((await api.saveMyMovieCollection(user, JSON.parse(movies))).movies);
}
export async function follow(uid, changed) {
  const [api, user] = await me(uid);
  return api.subscribeMyMovieCollection(user, movies => changed(JSON.stringify(movies)));
}
export async function my_profile(uid) { const [api, user] = await me(uid); return JSON.stringify(await api.getMyPublicProfile(user)); }
export async function open_profile(uid) { const [api, user] = await me(uid); return String(await api.enableMyMovieProfile(user) || ''); }
export async function search_people(text) { return JSON.stringify(await (await load()).searchPublicProfiles(text)); }
export async function public_profile(uid, name) {
  const api = await load();
  return JSON.stringify(await (uid ? api.getPublicProfile(uid) : api.getPublicProfileByUsername(name)));
}
