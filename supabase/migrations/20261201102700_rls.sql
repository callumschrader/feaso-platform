-- Phase 3a / 4: row-level security.
--
-- Read
--   Admin    every site in the org
--   Analyst  own sites + sites with visibility = 'organisation'
--   Viewer   sites with visibility = 'organisation' and their scenarios;
--            published reports only; no research runs, no lender terms,
--            no licensed sales evidence
-- Write
--   Admin    any site in the org (and its children); org-wide lender terms;
--            memberships; organisation settings
--   Analyst  own sites and their children
--   Viewer   nothing
-- Public share links are served by a server route using the secret key and
-- are never reachable through RLS.

-- ---------------------------------------------------------------------------
-- Site access helpers
-- ---------------------------------------------------------------------------

create function private.can_read_site(p_site uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case private.org_role(s.org_id)
             when 'admin'   then true
             when 'analyst' then s.visibility = 'organisation'
                                 or s.created_by = (select auth.uid())
             when 'viewer'  then s.visibility = 'organisation'
             else false
           end
    from public.sites s
    where s.id = p_site
  ), false);
$$;

create function private.can_write_site(p_site uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case private.org_role(s.org_id)
             when 'admin'   then true
             when 'analyst' then s.created_by = (select auth.uid())
             else false
           end
    from public.sites s
    where s.id = p_site
  ), false);
$$;

revoke execute on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Grants: no anonymous access to any table; nobody truncates from the API.
-- ---------------------------------------------------------------------------

revoke all on all tables in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;
-- Audit rows are written only by triggers and log_event().
revoke insert, update, delete on public.audit_log from authenticated;

alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke execute on functions from anon;

-- ---------------------------------------------------------------------------
-- Enable RLS everywhere
-- ---------------------------------------------------------------------------

alter table public.organisations  enable row level security;
alter table public.memberships    enable row level security;
alter table public.sites          enable row level security;
alter table public.scenarios      enable row level security;
alter table public.research_runs  enable row level security;
alter table public.sales_evidence enable row level security;
alter table public.lender_terms   enable row level security;
alter table public.reports        enable row level security;
alter table public.audit_log      enable row level security;

-- ---------------------------------------------------------------------------
-- organisations: members read; admins update. Created only with the secret key.
-- ---------------------------------------------------------------------------

create policy organisations_select on public.organisations
  for select to authenticated
  using (private.is_member(id));

create policy organisations_update on public.organisations
  for update to authenticated
  using (private.is_admin(id))
  with check (private.is_admin(id));

-- ---------------------------------------------------------------------------
-- memberships: members read their org's list; admins manage it.
-- ---------------------------------------------------------------------------

create policy memberships_select on public.memberships
  for select to authenticated
  using (private.is_member(org_id));

create policy memberships_insert on public.memberships
  for insert to authenticated
  with check (private.is_admin(org_id));

create policy memberships_update on public.memberships
  for update to authenticated
  using (private.is_admin(org_id))
  with check (private.is_admin(org_id));

create policy memberships_delete on public.memberships
  for delete to authenticated
  using (private.is_admin(org_id));

-- ---------------------------------------------------------------------------
-- sites
-- ---------------------------------------------------------------------------

create policy sites_select on public.sites
  for select to authenticated
  using (
    case private.org_role(org_id)
      when 'admin'   then true
      when 'analyst' then visibility = 'organisation' or created_by = (select auth.uid())
      when 'viewer'  then visibility = 'organisation'
      else false
    end
  );

create policy sites_insert on public.sites
  for insert to authenticated
  with check (
    private.can_author(org_id)
    and created_by = (select auth.uid())
  );

create policy sites_update on public.sites
  for update to authenticated
  using (
    private.is_admin(org_id)
    or (private.can_author(org_id) and created_by = (select auth.uid()))
  )
  with check (
    private.is_admin(org_id)
    or (private.can_author(org_id) and created_by = (select auth.uid()))
  );

create policy sites_delete on public.sites
  for delete to authenticated
  using (
    private.is_admin(org_id)
    or (private.can_author(org_id) and created_by = (select auth.uid()))
  );

-- ---------------------------------------------------------------------------
-- scenarios: follow the site
-- ---------------------------------------------------------------------------

create policy scenarios_select on public.scenarios
  for select to authenticated
  using (private.can_read_site(site_id));

create policy scenarios_insert on public.scenarios
  for insert to authenticated
  with check (private.can_write_site(site_id));

create policy scenarios_update on public.scenarios
  for update to authenticated
  using (private.can_write_site(site_id))
  with check (private.can_write_site(site_id));

create policy scenarios_delete on public.scenarios
  for delete to authenticated
  using (private.can_write_site(site_id));

-- ---------------------------------------------------------------------------
-- research_runs: follow the site; hidden from Viewers
-- ---------------------------------------------------------------------------

create policy research_runs_select on public.research_runs
  for select to authenticated
  using (private.can_author(org_id) and private.can_read_site(site_id));

create policy research_runs_insert on public.research_runs
  for insert to authenticated
  with check (private.can_write_site(site_id) and run_by = (select auth.uid()));

create policy research_runs_update on public.research_runs
  for update to authenticated
  using (private.can_write_site(site_id))
  with check (private.can_write_site(site_id));

create policy research_runs_delete on public.research_runs
  for delete to authenticated
  using (private.can_write_site(site_id));

-- ---------------------------------------------------------------------------
-- sales_evidence: follow the site; Viewers see unlicensed rows only
-- ---------------------------------------------------------------------------

create policy sales_evidence_select on public.sales_evidence
  for select to authenticated
  using (
    private.can_read_site(site_id)
    and (private.can_author(org_id) or not licensed)
  );

create policy sales_evidence_insert on public.sales_evidence
  for insert to authenticated
  with check (private.can_write_site(site_id));

create policy sales_evidence_update on public.sales_evidence
  for update to authenticated
  using (private.can_write_site(site_id))
  with check (private.can_write_site(site_id));

create policy sales_evidence_delete on public.sales_evidence
  for delete to authenticated
  using (private.can_write_site(site_id));

-- ---------------------------------------------------------------------------
-- lender_terms: org-wide rows (site_id null) readable by Admins and Analysts,
-- written by Admins; site rows follow the site. Hidden from Viewers.
-- ---------------------------------------------------------------------------

create policy lender_terms_select on public.lender_terms
  for select to authenticated
  using (
    private.can_author(org_id)
    and (site_id is null or private.can_read_site(site_id))
  );

create policy lender_terms_insert on public.lender_terms
  for insert to authenticated
  with check (
    case when site_id is null then private.is_admin(org_id)
         else private.can_write_site(site_id) end
  );

create policy lender_terms_update on public.lender_terms
  for update to authenticated
  using (
    case when site_id is null then private.is_admin(org_id)
         else private.can_write_site(site_id) end
  )
  with check (
    case when site_id is null then private.is_admin(org_id)
         else private.can_write_site(site_id) end
  );

create policy lender_terms_delete on public.lender_terms
  for delete to authenticated
  using (
    case when site_id is null then private.is_admin(org_id)
         else private.can_write_site(site_id) end
  );

-- ---------------------------------------------------------------------------
-- reports: follow the site; Viewers see published reports only
-- ---------------------------------------------------------------------------

create policy reports_select on public.reports
  for select to authenticated
  using (
    private.can_read_site(site_id)
    and (private.can_author(org_id) or published)
  );

create policy reports_insert on public.reports
  for insert to authenticated
  with check (private.can_write_site(site_id));

create policy reports_update on public.reports
  for update to authenticated
  using (private.can_write_site(site_id))
  with check (private.can_write_site(site_id));

create policy reports_delete on public.reports
  for delete to authenticated
  using (private.can_write_site(site_id));

-- ---------------------------------------------------------------------------
-- audit_log: Admins read their org's log. No write policies at all.
-- ---------------------------------------------------------------------------

create policy audit_log_select on public.audit_log
  for select to authenticated
  using (private.is_admin(org_id));
