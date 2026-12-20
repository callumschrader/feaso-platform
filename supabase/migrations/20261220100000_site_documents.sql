-- Package C1: site documents (s10.7 certificate, vendor's contract, plans and
-- sewer diagrams), read by Claude and compared with the site (phases and
-- decisions approved 20 Dec 2026; staging dry run shown to the owner first).
--
-- Who may do what:
--   files                 Admins (2FA) and the site's owner only (can_write_site):
--                         open, upload, delete
--   site_documents rows,  Admins, and Analysts who can read the site (shared
--   findings              sites included)
--   Viewers               neither files, rows nor findings
-- Findings live in research_runs (kind 'document'), already hidden from Viewers.
--
-- Nothing here changes a stored result or request hash: no existing row is
-- touched, and the engine request reads none of the new columns.

-- ---------------------------------------------------------------------------
-- 1. site_documents: one row per uploaded file (metadata only)
-- ---------------------------------------------------------------------------

-- The uploader's file name is deliberately not kept: it often holds a
-- vendor's name. Nothing read from the document is kept here either.
create table public.site_documents (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  org_id          uuid not null,
  site_id         uuid not null,
  uploaded_by     uuid default auth.uid() references auth.users (id) on delete set null,
  -- What it was uploaded as. The authority of a finding follows the part of
  -- the document it was read from, not this.
  kind            text not null check (kind in ('certificate', 'contract', 'plan', 'sewer_diagram')),
  mime_type       text not null check (mime_type in ('application/pdf', 'image/png', 'image/jpeg')),
  size_bytes      bigint not null,
  page_count      int check (page_count between 1 and 5000),
  sha256          text check (sha256 ~ '^[0-9a-f]{64}$'),
  storage_path    text not null unique,
  -- uploading: waiting for the file; stored: received and checked by the
  -- server; deleted: the file is gone, its findings are kept.
  status          text not null default 'uploading' check (status in ('uploading', 'stored', 'deleted')),
  file_deleted_at timestamptz,
  file_deleted_by uuid references auth.users (id) on delete set null,
  unique (id, site_id),
  foreign key (site_id, org_id) references public.sites (id, org_id) on delete cascade,
  -- PDF up to 20 MB, images up to 7 MB.
  constraint site_documents_size check (
    size_bytes > 0
    and size_bytes <= case when mime_type = 'application/pdf' then 20971520 else 7340032 end
  ),
  -- The path is fixed by the row's own ids, so a row can never point at (and
  -- so open) another site's file.
  constraint site_documents_path check (
    storage_path = org_id::text || '/' || site_id::text || '/' || id::text
      || case mime_type when 'application/pdf' then '.pdf' when 'image/png' then '.png' else '.jpg' end
  ),
  constraint site_documents_deleted check ((status = 'deleted') = (file_deleted_at is not null))
);

create index site_documents_site_id_idx on public.site_documents (site_id, created_at desc);
create index site_documents_org_id_idx on public.site_documents (org_id);

create trigger site_documents_updated_at
  before update on public.site_documents
  for each row execute function private.set_updated_at();

-- uploaded_by isn't locked: removing a user clears it.
create trigger site_documents_lock_columns
  before update on public.site_documents
  for each row execute function private.lock_columns('org_id', 'site_id', 'kind', 'mime_type', 'storage_path', 'created_at');

create trigger site_documents_audit
  after insert or update or delete on public.site_documents
  for each row execute function private.audit_row_change();

comment on table public.site_documents is
  'Files uploaded to a site (Package C1), in the private bucket site-documents. Metadata only: no file name, no contents. Findings are in research_runs (kind document). See docs/data-model.md.';

-- At most 20 files per site (deleted files don't count).
create function private.site_documents_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- One upload at a time per site, so two can't both be the 20th.
  perform pg_advisory_xact_lock(hashtextextended(new.site_id::text, 0));
  if (select count(*) from public.site_documents d
      where d.site_id = new.site_id and d.status <> 'deleted') >= 20 then
    raise exception 'This site already has 20 files' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke execute on function private.site_documents_limit() from public, anon, authenticated;

create trigger site_documents_limit
  before insert on public.site_documents
  for each row execute function private.site_documents_limit();

alter table public.site_documents enable row level security;

-- Rows: anyone who may see the findings. The path alone opens nothing.
create policy site_documents_select on public.site_documents
  for select to authenticated
  using (private.can_author(org_id) and private.can_read_site(site_id));

create policy site_documents_insert on public.site_documents
  for insert to authenticated
  with check (
    private.can_write_site(site_id)
    and uploaded_by = (select auth.uid())
    and status = 'uploading'
  );

create policy site_documents_update on public.site_documents
  for update to authenticated
  using (private.can_write_site(site_id))
  with check (private.can_write_site(site_id));

create policy site_documents_delete on public.site_documents
  for delete to authenticated
  using (private.can_write_site(site_id));

revoke all on public.site_documents from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.site_documents to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. The private bucket and who may touch its files
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-documents', 'site-documents', false, 20971520,
        array['application/pdf', 'image/png', 'image/jpeg']);

-- Whether the caller may open, upload or delete the file at this path: Admins
-- and the site's owner. A path without a row is refused.
create function private.can_use_document_file(p_path text, p_uploading boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.site_documents d
    where d.storage_path = p_path
      and (not p_uploading or d.status = 'uploading')
      and private.can_write_site(d.site_id)
  );
$$;

revoke execute on function private.can_use_document_file(text, boolean) from public, anon;
grant execute on function private.can_use_document_file(text, boolean) to authenticated, service_role;

create policy site_documents_files_select on storage.objects
  for select to authenticated
  using (bucket_id = 'site-documents' and private.can_use_document_file(name, false));

create policy site_documents_files_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'site-documents' and private.can_use_document_file(name, true));

create policy site_documents_files_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'site-documents' and private.can_use_document_file(name, false));

-- No update policy: a stored file can't be replaced, only deleted.

-- Bytes stored in this project, for the Admin page's usage line. Server only.
create function public.storage_usage_bytes()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint from storage.objects o;
$$;

revoke execute on function public.storage_usage_bytes() from public, anon, authenticated;
grant execute on function public.storage_usage_bytes() to service_role;

-- ---------------------------------------------------------------------------
-- 3. research_runs: a read of one document
-- ---------------------------------------------------------------------------

alter table public.research_runs
  add column document_id   uuid,
  add column step_document jsonb;

alter table public.research_runs
  drop constraint research_runs_kind_check,
  add constraint research_runs_kind_check check (kind in ('planning', 'research', 'paste_sales', 'imported', 'document')),
  add constraint research_runs_document_only check (
    kind = 'document' or (document_id is null and step_document is null)
  ),
  -- The document must be on the same site. Removing its row keeps the findings.
  add constraint research_runs_document_fk
    foreign key (document_id, site_id) references public.site_documents (id, site_id)
    on delete set null (document_id);

create index research_runs_document_id_idx on public.research_runs (document_id);

comment on column public.research_runs.kind is
  'planning (5a lookup), research (Claude web research), paste_sales (Sales tab extraction), imported (old tool), document (a read of an uploaded document, C1). Costs are in api_usage.run_id, not here.';
comment on column public.research_runs.step_document is
  'Kind document only: what was read, each fact with its page and a short quote. No personal details. See docs/data-model.md.';

-- ---------------------------------------------------------------------------
-- 4. sites.facts: what the s10.7 certificate and the title documents say
-- ---------------------------------------------------------------------------

alter table public.sites
  drop constraint sites_facts_shape,
  add constraint sites_facts_shape check (
    jsonb_typeof(facts) = 'object'
    and facts - array['localProvisions', 'lotSizeMap', 'frontages', 'siteType', 'widthAtBuildingLine', 'lmr', 'siteArea', 'frontage', 'certificate', 'title'] = '{}'::jsonb
  );

comment on column public.sites.facts is
  'Site facts from the planning lookup, documents and the user: {localProvisions, lotSizeMap, frontages, siteType, widthAtBuildingLine, lmr, siteArea, frontage, certificate, title}, each {value, source, sourceUrl, authority, accepted, runId, at, by}. Viewers can read it: never a quote from a document. See docs/data-model.md.';

-- ---------------------------------------------------------------------------
-- 5. Spend cap: document reads
-- ---------------------------------------------------------------------------

alter table public.api_usage
  drop constraint api_usage_kind_check,
  add constraint api_usage_kind_check check (kind in ('research', 'paste_sales', 'document'));

-- As in spend_cap, with 'document' added to the kinds; nothing else changes
-- (create or replace keeps its grants: service_role only).
create or replace function public.reserve_spend(
  p_org        uuid,
  p_site       uuid,
  p_run        uuid,
  p_user       uuid,
  p_kind       text,
  p_amount_aud numeric
)
returns table (usage_id uuid, ok boolean, spent_aud numeric, cap_aud numeric)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cap   numeric;
  v_spent numeric;
  v_id    uuid;
begin
  if p_kind is null or p_kind not in ('research', 'paste_sales', 'document') then
    raise exception 'reserve_spend: unknown kind' using errcode = '22023';
  end if;
  if p_amount_aud is null or p_amount_aud <= 0 or p_amount_aud > 1000 then
    raise exception 'reserve_spend: amount out of range' using errcode = '22023';
  end if;
  if not exists (select 1 from public.memberships m
                 where m.org_id = p_org and m.user_id = p_user and m.role in ('admin', 'analyst')) then
    raise exception 'reserve_spend: user may not run paid calls in this organisation' using errcode = '42501';
  end if;
  if p_site is not null and not exists (select 1 from public.sites s where s.id = p_site and s.org_id = p_org) then
    raise exception 'reserve_spend: site not in organisation' using errcode = '22023';
  end if;
  if p_run is not null and not exists (select 1 from public.research_runs r
                                       where r.id = p_run and r.org_id = p_org
                                         and r.site_id is not distinct from coalesce(p_site, r.site_id)) then
    raise exception 'reserve_spend: run not in organisation' using errcode = '22023';
  end if;

  -- One reservation at a time per organisation (also waits for a cap change).
  select o.monthly_spend_cap_aud into v_cap
  from public.organisations o
  where o.id = p_org
  for update;
  if not found then
    raise exception 'reserve_spend: organisation not found' using errcode = '22023';
  end if;

  v_spent := private.month_spend_aud(p_org, now());

  if v_spent + p_amount_aud > v_cap then
    return query select null::uuid, false, v_spent, v_cap;
    return;
  end if;

  insert into public.api_usage (org_id, site_id, run_id, created_by, kind, status, reserved_aud)
  values (p_org, p_site, p_run, p_user, p_kind, 'reserved', p_amount_aud)
  returning id into v_id;

  return query select v_id, true, v_spent + p_amount_aud, v_cap;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Audit log: don't copy document findings when a row is deleted
-- ---------------------------------------------------------------------------

-- Adds step_document, proposals (a document's findings) and facts (title and
-- certificate facts) to the columns left out of a deleted row's copy.
create or replace function private.audit_trim(p_row jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select p_row - array['controls', 'checks', 'product', 'inputs', 'results',
                       'snapshot', 'step_planning', 'step_claude', 'step_sales',
                       'defaults', 'conditions',
                       'step_document', 'proposals', 'facts'];
$$;
