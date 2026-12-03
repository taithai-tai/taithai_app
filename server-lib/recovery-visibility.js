const endpoint = 'https://bilfowwbdpvjvoipftms.supabase.co/rest/v1/rpc/taithai_app_visibility';
const publishableKey = 'sb_publishable_GDvSjpkZ-_NRf5bc67DQmQ_4QHLkTTb';

export async function readRecoveryVisibility(fetchImpl) {
  const response = await fetchImpl(endpoint, {
    method: 'POST', headers: { apikey: publishableKey, 'Content-Type': 'application/json' },
    body: '{}', cache: 'no-store', signal: AbortSignal.timeout(6000)
  });
  if (!response.ok) throw Error('SETTINGS_UNAVAILABLE');
  const data = await response.json();
  if (!data?.apps || !data.revision) throw Error('SETTINGS_INVALID');
  return data;
}
