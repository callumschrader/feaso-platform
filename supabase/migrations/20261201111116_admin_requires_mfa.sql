-- Phase 3b / 1: Admins need two-factor authentication for database access.
-- (Approved 3b decision 1.)
--
-- An Admin whose session has not passed TOTP (JWT claim aal <> 'aal2') counts
-- as having NO role: every policy built on org_role / is_member / is_admin /
-- can_author / can_read_site / can_write_site then denies them, so a stolen
-- Admin password alone gives no data access through the Data API.
-- Analysts and Viewers are unaffected. The secret key bypasses RLS as before.

create or replace function private.org_role(p_org uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when m.role = 'admin'
            and coalesce((select auth.jwt()) ->> 'aal', 'aal1') <> 'aal2'
           then null
           else m.role
         end
  from public.memberships m
  where m.org_id = p_org
    and m.user_id = (select auth.uid());
$$;

-- Everyone can always read their OWN membership row, so the app can tell an
-- Admin without 2FA that they need to complete it. It reveals nothing beyond
-- the caller's own org id and role.
drop policy memberships_select on public.memberships;

create policy memberships_select on public.memberships
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or private.is_member(org_id)
  );
