import { readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

function indexBy(users, key) {
  const index = new Map();
  for (const user of users) {
    const value = key(user);
    if (!value) continue;
    const matches = index.get(value) || [];
    matches.push(user);
    index.set(value, matches);
  }
  return index;
}
const address = value => typeof value === 'string' ? value.toLowerCase().trim() : '';
const googleSubject = user => user.identities?.find(identity => identity.provider === 'google')?.identity_data?.sub;
const oldSubject = user => user.providerUserInfo?.find(identity => identity.providerId === 'google.com')?.rawId;

// Only identifiers from authentic provider exports can nominate a pair. This function never changes accounts.
export function reconcile(original, current) {
  const bySubject = indexBy(current, googleSubject);
  const byEmail = indexBy(current, u=>address(u.email));
  const oldSubjects = indexBy(original, oldSubject);
  const pairs = [];
  const counts = {original:original.length, current:current.length, matched:0, review:0, missing:0};
  for (const prior of original) {
    const subject = oldSubject(prior);
    const candidates = bySubject.get(subject) || [];
    let state = 'missing';
    const unique = candidates.length === 1 && oldSubjects.get(subject)?.length === 1;
    if (unique && prior.emailVerified === true && candidates[0].email_confirmed_at && !candidates[0].is_anonymous) state='matched';
    else if (candidates.length || byEmail.has(address(prior.email))) state='review';
    counts[state]++;
    pairs.push({firebaseUid:prior.localId,state,...(state==='matched'?{supabaseId:candidates[0].id}:{})});
  }
  return {counts,pairs};
}

if(process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [oldFile,newFile,outFile] = process.argv.slice(2);
  if(!oldFile || !newFile || !outFile) throw Error('Usage: node reconcile-accounts.mjs firebase-users.json supabase-users.json private-result.json');
  const output=await realpath(dirname(resolve(outFile)));
  const inside=relative(fileURLToPath(new URL('../../',import.meta.url)),output);
  if(!inside || !(inside==='..'||inside.startsWith('..'+sep))) throw Error('Place the private result outside the site checkout');
  const readUsers=async file=>{const data=JSON.parse(await readFile(file,'utf8'));const users=Array.isArray(data)?data:data.users;if(!Array.isArray(users))throw Error('Expected an exported list of users');return users;};
  const [oldUsers,newUsers]=await Promise.all([readUsers(oldFile),readUsers(newFile)]);
  if(oldUsers.some(u=>!u.localId)||newUsers.some(u=>!u.id))throw Error('Missing identity in source export');
  const report=reconcile(oldUsers,newUsers);
  await writeFile(resolve(outFile),JSON.stringify(report,null,2),{flag:'wx',mode:0o600});
  console.log(JSON.stringify(report.counts));
}
