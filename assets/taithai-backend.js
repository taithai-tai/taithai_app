export const backendOrigin = 'https://bilfowwbdpvjvoipftms.supabase.co';
export const publishableKey = 'sb_publishable_GDvSjpkZ-_NRf5bc67DQmQ_4QHLkTTb';

export async function callBackend(name, payload, token) {
  const headers = { apikey: publishableKey, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const response = await fetch(backendOrigin + '/rest/v1/rpc/' + name, {
    method: 'POST', credentials: 'omit', cache: 'no-store', headers,
    body: JSON.stringify(payload), signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    const known = ['EMAIL_NOT_VERIFIED','USERNAME_TAKEN','INVALID_USERNAME','PROFILE_CHANGED','LEGACY_LOOKUP_PENDING','LEGACY_NAME_RESERVED','OWNER_REQUIRED','MEEMON_CHANGED','MEEMON_ACTIVE','MEEMON_NOT_FOUND','INVALID_MEEMON',
      'MAILMASK_CLOSED','INVALID_MASK','MASK_TAKEN','MASK_LIMIT','MASK_NOT_FOUND','INVALID_DESTINATION'];
    const code = known.includes(detail.message) ? detail.message : 'PROFILE_SERVICE_UNAVAILABLE';
    throw Object.assign(new Error(code), { code });
  }
  return response.json();
}
