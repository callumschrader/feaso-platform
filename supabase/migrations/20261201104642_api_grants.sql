-- Phase 3a / 7: explicit Data API grants.
--
-- This Supabase project does not auto-grant new tables to the API roles
-- (default privileges give authenticated/service_role only TRUNCATE,
-- REFERENCES, TRIGGER, MAINTAIN). Grants are the first gate; RLS is the second.
-- Grant only what each role needs. anon gets nothing.

-- No TRUNCATE / REFERENCES / TRIGGER / MAINTAIN through the API.
revoke truncate, references, trigger, maintain on all tables in schema public
  from anon, authenticated, service_role;

-- authenticated (signed-in users; RLS decides which rows)
grant select, update                 on public.organisations  to authenticated;
grant select, insert, update, delete on public.memberships    to authenticated;
grant select, insert, update, delete on public.sites          to authenticated;
grant select, insert, update, delete on public.scenarios      to authenticated;
grant select, insert, update, delete on public.research_runs  to authenticated;
grant select, insert, update, delete on public.sales_evidence to authenticated;
grant select, insert, update, delete on public.lender_terms   to authenticated;
grant select, insert, update, delete on public.reports        to authenticated;
grant select                         on public.audit_log      to authenticated;
grant select                         on public.api_spend      to authenticated;

-- service_role (secret key, server only; bypasses RLS)
grant select, insert, update, delete on
  public.organisations, public.memberships, public.sites, public.scenarios,
  public.research_runs, public.sales_evidence, public.lender_terms,
  public.reports
  to service_role;
-- Audit rows are written only by triggers / log_event() (as owner), and removed
-- only by the organisation cascade, so even server code cannot rewrite history.
grant select on public.audit_log, public.api_spend to service_role;

-- Functions. Already granted in the rls / audit_log migrations; restated here
-- so the full permission model is in one place. Idempotent.
-- RLS helpers (called by policies) and log_event(): authenticated + service_role, never anon.
revoke usage on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

revoke execute on function
  private.org_role(uuid), private.is_member(uuid), private.is_admin(uuid),
  private.can_author(uuid), private.can_read_site(uuid), private.can_write_site(uuid),
  public.log_event(uuid, text, text, uuid, jsonb)
  from public, anon;
grant execute on function
  private.org_role(uuid), private.is_member(uuid), private.is_admin(uuid),
  private.can_author(uuid), private.can_read_site(uuid), private.can_write_site(uuid),
  public.log_event(uuid, text, text, uuid, jsonb)
  to authenticated, service_role;
