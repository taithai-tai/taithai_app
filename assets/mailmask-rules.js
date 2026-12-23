/* Mail mask names. The page and the forwarding service share these rules; the database repeats them. */
export const MASK_DOMAIN = 'taithai.app';
export const RESERVED_NAMES = Object.freeze([
  'abuse','account','accounts','admin','administrator','alert','alerts','api','app','billing','bounce','bounces',
  'contact','daemon','dmarc','dns','ftp','hello','help','helpdesk','hostmaster','imap','info','legal','login','mail',
  'mailer','mailer-daemon','mask','mask-relay','me','moderator','news','newsletter','no-reply','noc','noreply','notification',
  'notifications','official','owner','password','payment','payments','pop','postmaster','privacy','relay','root','sales',
  'security','service','smtp','spam','ssl','staff','status','support','system','taithai','team','test','verify','webmaster','www'
]);
const NAME = /^[a-z0-9](?:[a-z0-9-]{1,28})[a-z0-9]$/;
const TAG = /^[a-z0-9_+-]+(?:\.[a-z0-9_+-]+)*$/;

export const cleanName = value => String(value ?? '').trim().toLowerCase();
/** Returns '' when usable, otherwise a stable code. */
export function nameProblem(value) {
  const name = cleanName(value);
  if (!NAME.test(name) || name.includes('--')) return 'INVALID_MASK';
  return RESERVED_NAMES.includes(name) ? 'MASK_TAKEN' : '';
}
export function cleanDestination(value) {
  const email = String(value ?? '').trim().toLowerCase();
  return /^[a-z0-9](?:[a-z0-9.]*[a-z0-9])?(?:\+[a-z0-9._+-]*)?@(?:gmail|googlemail)\.com$/.test(email) && email.length <= 100 ? email : '';
}
/** `name.anything@taithai.app` belongs to `name`: everything before the first dot. Other addresses return null. */
export function parseMaskAddress(value) {
  const address = String(value ?? '').trim().toLowerCase();
  const at = address.lastIndexOf('@');
  if (at < 1 || at > 64 || address.slice(at + 1) !== MASK_DOMAIN) return null;
  const local = address.slice(0, at), dot = local.indexOf('.');
  if (dot < 0) return null;
  const name = local.slice(0, dot), tag = local.slice(dot + 1);
  return !nameProblem(name) && TAG.test(tag) ? { name, tag, address } : null;
}
