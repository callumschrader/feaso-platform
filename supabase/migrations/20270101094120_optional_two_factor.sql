-- Optional two-factor (docs/plans/package-optional-2fa.md, approved 1 Jan 2027).
--
-- 1. private.org_role, which every access rule goes through:
--    - someone with a verified authenticator has a role only in a session that
--      used a code (JWT claim aal = 'aal2'), whatever their role;
--    - someone without one: Analysts and Viewers as before, an Admin no role.
--    So a stolen password alone gives no data access through the Data API, and
--    an Admin whose authenticator is reset loses data at once, even in a
--    session that is still open.
--    Everyone can still read their own membership row (memberships_select), so
--    the app can ask for the code. The secret key bypasses RLS as before.

create or replace function private.org_role(p_org uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when exists (
             select 1
             from auth.mfa_factors f
             where f.user_id = m.user_id
               and f.status = 'verified'
           )
           then case
                  when coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2' then m.role
                end
           when m.role = 'admin' then null
           else m.role
         end
  from public.memberships m
  where m.org_id = p_org
    and m.user_id = (select auth.uid());
$$;

-- 2. Signs one person out everywhere, for "Reset 2FA". Supabase has no Admin
--    call for this, and removing an authenticator leaves a lost phone signed
--    in. Deleting a session deletes its refresh tokens (cascade). Secret key
--    only: the app checks the Admin and their code first. Returns how many
--    sessions ended.

create function public.end_sessions(p_user uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from auth.sessions where user_id = p_user;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.end_sessions(uuid) from public, anon, authenticated;
grant execute on function public.end_sessions(uuid) to service_role;
