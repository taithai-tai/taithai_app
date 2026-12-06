begin;
-- A new guest receipt ID is the hash of a randomly generated bookmark secret.
-- Reports made before bookmarks existed retain their original access rules.
create or replace function public.taithai_guest_receipt(receipt_key text)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('status', r.payload->>'status',
    'reply', r.payload->>'publicReply', 'updatedAt', r.updated_at)
  from taithai_private.site_reports as r
  where length(receipt_key) = 36 and receipt_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    and r.owner_id is null
    and r.id = 'r2_' || encode(sha256(convert_to(receipt_key, 'UTF8')), 'hex');
$$;
revoke all on function public.taithai_guest_receipt(text) from public;
grant execute on function public.taithai_guest_receipt(text) to anon, authenticated;
commit;
