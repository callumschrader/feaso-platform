-- Package D5c: adding or updating a council's rule pack in the app (plan
-- approved 27 Dec 2026; staging dry run shown to the owner first).
--
--   council_drafts      one row for each council being added or updated: what
--                       it's for, its test addresses, and a person's decisions
--                       on the exceptions
--   council_documents   the council's public PDFs (metadata only)
--   council_searches    one row for each web search for a council's documents
--   council_reads       one row for each read of some pages by Claude
--   council-documents   private bucket for the PDFs
--
-- Admins with 2FA only, for all of it: rows, files, searches and reads.
-- Nothing here publishes a pack, and no existing row is touched, so no site,
-- stored result, request hash or list value moves.

-- ---------------------------------------------------------------------------
-- 1. council_drafts
-- ---------------------------------------------------------------------------

create table public.council_drafts (
  id                uuid primary key default gen_random_uuid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  org_id            uuid not null references public.organisations (id) on delete cascade,
  created_by        uuid default auth.uid() references auth.users (id) on delete set null,
  council           text not null check (char_length(btrim(council)) between 2 and 80),
  -- Exactly as the planning lookup gives it: it's how a site finds its pack.
  -- Null until an address in the council has been looked up.
  lep               text check (char_length(btrim(lep)) between 3 and 160),
  zone              text not null default 'R2' check (zone ~ '^[A-Z]{1,3}[0-9]{0,2}$'),
  -- The pack being updated, and the version the draft started from. Null: a new council.
  base_pack_id      text check (base_pack_id ~ '^[A-Za-z0-9-]{2,40}$' and base_pack_id not ilike 'STATE%'),
  base_version      integer check (base_version >= 1),
  -- none:       one set of rules
  -- clause_map: a Clause Application Map area has its own pack; `areas` holds that one area
  -- lep_maps:   rules differ by FSR Map or Lot Size Map area
  -- suburbs:    areas on no map, each with its suburbs; never confirmed
  area_method       text not null default 'none' check (area_method in ('none', 'clause_map', 'lep_maps', 'suburbs')),
  areas             jsonb not null default '[]'::jsonb,
  -- What the free planning lookup returned for each address tried.
  test_addresses    jsonb not null default '[]'::jsonb,
  -- Keyed by exception: accept, edit, reject or dismiss, with who and when.
  decisions         jsonb not null default '{}'::jsonb,
  status            text not null default 'open' check (status in ('open', 'published')),
  -- Set when it's published (D5d).
  published_version integer check (published_version >= 1),
  unique (id, org_id),
  constraint council_drafts_base check ((base_pack_id is null) = (base_version is null)),
  constraint council_drafts_areas check (jsonb_typeof(areas) = 'array' and pg_column_size(areas) <= 32768),
  constraint council_drafts_addresses check (jsonb_typeof(test_addresses) = 'array' and pg_column_size(test_addresses) <= 65536),
  constraint council_drafts_decisions check (jsonb_typeof(decisions) = 'object' and pg_column_size(decisions) <= 1048576),
  constraint council_drafts_published check ((status = 'published') = (published_version is not null)),
  constraint council_drafts_lep_known check (lep is not null or (status = 'open' and base_pack_id is null))
);

create index council_drafts_org_id_idx on public.council_drafts (org_id, updated_at desc);

create trigger council_drafts_updated_at
  before update on public.council_drafts
  for each row execute function private.set_updated_at();

-- created_by isn't locked: removing a user clears it.
create trigger council_drafts_lock_columns
  before update on public.council_drafts
  for each row execute function private.lock_columns('org_id', 'zone', 'base_pack_id', 'base_version', 'created_at');

create trigger council_drafts_audit
  after insert or update or delete on public.council_drafts
  for each row execute function private.audit_row_change();

comment on table public.council_drafts is
  'A council being added or updated (Package D5c). Admins with 2FA only. Public planning rules, no personal details. See docs/data-model.md.';

alter table public.council_drafts enable row level security;

create policy council_drafts_select on public.council_drafts
  for select to authenticated
  using (private.is_admin(org_id));

create policy council_drafts_insert on public.council_drafts
  for insert to authenticated
  with check (private.is_admin(org_id) and created_by = (select auth.uid()) and status = 'open');

create policy council_drafts_update on public.council_drafts
  for update to authenticated
  using (private.is_admin(org_id))
  with check (private.is_admin(org_id));

create policy council_drafts_delete on public.council_drafts
  for delete to authenticated
  using (private.is_admin(org_id));

revoke all on public.council_drafts from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.council_drafts to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. council_documents
-- ---------------------------------------------------------------------------

create table public.council_documents (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  org_id          uuid not null,
  draft_id        uuid not null,
  uploaded_by     uuid default auth.uid() references auth.users (id) on delete set null,
  type            text not null check (type in ('lep', 'dcp', 'contributions')),
  -- As typed by the Admin, and shown as the source of every rule read from it.
  title           text not null check (char_length(btrim(title)) between 2 and 160),
  version_label   text check (char_length(version_label) <= 100),
  url             text check (char_length(url) <= 500 and url ~* '^https?://'),
  size_bytes      bigint not null check (size_bytes > 0 and size_bytes <= 20971520),
  page_count      integer check (page_count between 1 and 5000),
  -- Page ranges suggested from the PDF's own text, and which pages have none.
  parts           jsonb not null default '[]'::jsonb,
  scanned_pages   integer[] not null default '{}',
  sha256          text check (sha256 ~ '^[0-9a-f]{64}$'),
  storage_path    text not null unique,
  -- uploading: waiting for the file; stored: received and checked by the
  -- server; deleted: the file is gone, what was read from it is kept.
  status          text not null default 'uploading' check (status in ('uploading', 'stored', 'deleted')),
  file_deleted_at timestamptz,
  unique (id, draft_id),
  foreign key (draft_id, org_id) references public.council_drafts (id, org_id) on delete cascade,
  constraint council_documents_parts check (jsonb_typeof(parts) = 'array' and pg_column_size(parts) <= 65536),
  -- The path is fixed by the row's own ids, so a row can never point at another file.
  constraint council_documents_path check (storage_path = org_id::text || '/' || draft_id::text || '/' || id::text || '.pdf'),
  constraint council_documents_deleted check ((status = 'deleted') = (file_deleted_at is not null))
);

create index council_documents_org_id_idx on public.council_documents (org_id);
-- Two documents with one title couldn't be told apart, and a difference between them wouldn't show.
create unique index council_documents_title_idx on public.council_documents (draft_id, lower(btrim(title)));

create trigger council_documents_updated_at
  before update on public.council_documents
  for each row execute function private.set_updated_at();

create trigger council_documents_lock_columns
  before update on public.council_documents
  for each row execute function private.lock_columns('org_id', 'draft_id', 'type', 'title', 'storage_path', 'created_at');

create trigger council_documents_audit
  after insert or update or delete on public.council_documents
  for each row execute function private.audit_row_change();

comment on table public.council_documents is
  'A council''s public planning documents (Package D5c), in the private bucket council-documents. Metadata only. Admins with 2FA only. See docs/data-model.md.';

-- At most 30 for each draft.
create function private.council_documents_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- One upload at a time per draft, so two can't both be the 30th.
  perform pg_advisory_xact_lock(hashtextextended(new.draft_id::text, 0));
  if (select count(*) from public.council_documents d
      where d.draft_id = new.draft_id and d.status <> 'deleted') >= 30 then
    raise exception 'This draft already has 30 documents' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke execute on function private.council_documents_limit() from public, anon, authenticated;

create trigger council_documents_limit
  before insert on public.council_documents
  for each row execute function private.council_documents_limit();

alter table public.council_documents enable row level security;

create policy council_documents_select on public.council_documents
  for select to authenticated
  using (private.is_admin(org_id));

create policy council_documents_insert on public.council_documents
  for insert to authenticated
  with check (private.is_admin(org_id) and uploaded_by = (select auth.uid()) and status = 'uploading');

create policy council_documents_update on public.council_documents
  for update to authenticated
  using (private.is_admin(org_id))
  with check (private.is_admin(org_id));

create policy council_documents_delete on public.council_documents
  for delete to authenticated
  using (private.is_admin(org_id));

revoke all on public.council_documents from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.council_documents to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. The private bucket
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('council-documents', 'council-documents', false, 20971520, array['application/pdf']);

-- Whether the caller may open, upload or delete the file at this path. A path
-- without a row is refused.
create function private.can_use_council_file(p_path text, p_uploading boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.council_documents d
    where d.storage_path = p_path
      and (not p_uploading or d.status = 'uploading')
      and private.is_admin(d.org_id)
  );
$$;

revoke execute on function private.can_use_council_file(text, boolean) from public, anon;
grant execute on function private.can_use_council_file(text, boolean) to authenticated, service_role;

create policy council_documents_files_select on storage.objects
  for select to authenticated
  using (bucket_id = 'council-documents' and private.can_use_council_file(name, false));

create policy council_documents_files_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'council-documents' and private.can_use_council_file(name, true));

create policy council_documents_files_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'council-documents' and private.can_use_council_file(name, false));

-- No update policy: a stored file can't be replaced, only deleted.

-- ---------------------------------------------------------------------------
-- 4. council_reads
-- ---------------------------------------------------------------------------

create table public.council_reads (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  org_id         uuid not null,
  draft_id       uuid not null,
  document_id    uuid not null,
  created_by     uuid default auth.uid() references auth.users (id) on delete set null,
  -- The PDF's own page numbers, in order; at most 40 in one read.
  pages          integer[] not null check (cardinality(pages) between 1 and 40),
  status         text not null default 'running' check (status in ('running', 'ok', 'partial', 'failed')),
  prompt_version text not null check (char_length(prompt_version) <= 40),
  model          text check (char_length(model) <= 80),
  error          text check (char_length(error) <= 500),
  finished_at    timestamptz,
  -- What was read, after every check: rules with value, clause, page and quote.
  output         jsonb,
  issues         jsonb not null default '[]'::jsonb check (jsonb_typeof(issues) = 'array'),
  -- The cost is in api_usage only.
  usage_id       uuid references public.api_usage (id) on delete set null,
  foreign key (draft_id, org_id) references public.council_drafts (id, org_id) on delete cascade,
  foreign key (document_id, draft_id) references public.council_documents (id, draft_id) on delete cascade,
  constraint council_reads_output check (output is null or (jsonb_typeof(output) = 'object' and pg_column_size(output) <= 2097152))
);

create index council_reads_draft_id_idx on public.council_reads (draft_id, created_at);
create index council_reads_org_id_idx on public.council_reads (org_id);
create index council_reads_document_id_idx on public.council_reads (document_id);
create index council_reads_usage_id_idx on public.council_reads (usage_id);
-- One read at a time for each draft: each reserves its worst case against the month's budget.
create unique index council_reads_one_running on public.council_reads (draft_id) where (status = 'running');

create trigger council_reads_updated_at
  before update on public.council_reads
  for each row execute function private.set_updated_at();

create trigger council_reads_lock_columns
  before update on public.council_reads
  for each row execute function private.lock_columns('org_id', 'draft_id', 'document_id', 'pages', 'created_at');

create trigger council_reads_audit
  after insert or update or delete on public.council_reads
  for each row execute function private.audit_row_change();

comment on table public.council_reads is
  'One read of a council document''s pages by Claude (Package D5c). Admins with 2FA only. Costs are in api_usage. See docs/data-model.md.';

alter table public.council_reads enable row level security;

create policy council_reads_select on public.council_reads
  for select to authenticated
  using (private.is_admin(org_id));

create policy council_reads_insert on public.council_reads
  for insert to authenticated
  with check (private.is_admin(org_id) and created_by = (select auth.uid()) and status = 'running');

create policy council_reads_update on public.council_reads
  for update to authenticated
  using (private.is_admin(org_id))
  with check (private.is_admin(org_id));

create policy council_reads_delete on public.council_reads
  for delete to authenticated
  using (private.is_admin(org_id));

revoke all on public.council_reads from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.council_reads to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. council_searches: "Find the documents"
-- ---------------------------------------------------------------------------

create table public.council_searches (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  org_id         uuid not null,
  draft_id       uuid not null,
  created_by     uuid default auth.uid() references auth.users (id) on delete set null,
  status         text not null default 'running' check (status in ('running', 'ok', 'partial', 'failed')),
  prompt_version text not null check (char_length(prompt_version) <= 40),
  model          text check (char_length(model) <= 80),
  error          text check (char_length(error) <= 500),
  finished_at    timestamptz,
  -- The download checklist: each document with its link, date and the topics it
  -- covers. Only links the search itself saw. It never sets a rule or the LEP.
  result         jsonb,
  issues         jsonb not null default '[]'::jsonb check (jsonb_typeof(issues) = 'array'),
  -- The cost is in api_usage only.
  usage_id       uuid references public.api_usage (id) on delete set null,
  foreign key (draft_id, org_id) references public.council_drafts (id, org_id) on delete cascade,
  constraint council_searches_result check (result is null or (jsonb_typeof(result) = 'object' and pg_column_size(result) <= 262144))
);

create index council_searches_draft_id_idx on public.council_searches (draft_id, created_at desc);
create index council_searches_org_id_idx on public.council_searches (org_id);
create index council_searches_usage_id_idx on public.council_searches (usage_id);
create unique index council_searches_one_running on public.council_searches (draft_id) where (status = 'running');

create trigger council_searches_updated_at
  before update on public.council_searches
  for each row execute function private.set_updated_at();

create trigger council_searches_lock_columns
  before update on public.council_searches
  for each row execute function private.lock_columns('org_id', 'draft_id', 'created_at');

create trigger council_searches_audit
  after insert or update or delete on public.council_searches
  for each row execute function private.audit_row_change();

comment on table public.council_searches is
  'A Claude web search for a council''s planning documents (Package D5c): the download checklist. Admins with 2FA only. Costs are in api_usage. See docs/data-model.md.';

alter table public.council_searches enable row level security;

create policy council_searches_select on public.council_searches
  for select to authenticated
  using (private.is_admin(org_id));

create policy council_searches_insert on public.council_searches
  for insert to authenticated
  with check (private.is_admin(org_id) and created_by = (select auth.uid()) and status = 'running');

create policy council_searches_update on public.council_searches
  for update to authenticated
  using (private.is_admin(org_id))
  with check (private.is_admin(org_id));

create policy council_searches_delete on public.council_searches
  for delete to authenticated
  using (private.is_admin(org_id));

revoke all on public.council_searches from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.council_searches to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Spend cap: council searches and document reads
-- ---------------------------------------------------------------------------

alter table public.api_usage
  drop constraint api_usage_kind_check,
  add constraint api_usage_kind_check check (kind in ('research', 'paste_sales', 'document', 'council'));

-- As in site_documents, with 'council' added: Admins only, and for no site or
-- run. Nothing else changes (create or replace keeps its grants).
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
  if p_kind is null or p_kind not in ('research', 'paste_sales', 'document', 'council') then
    raise exception 'reserve_spend: unknown kind' using errcode = '22023';
  end if;
  if p_kind = 'council' and (p_site is not null or p_run is not null) then
    raise exception 'reserve_spend: a council search or read has no site or run' using errcode = '22023';
  end if;
  if p_amount_aud is null or p_amount_aud <= 0 or p_amount_aud > 1000 then
    raise exception 'reserve_spend: amount out of range' using errcode = '22023';
  end if;
  if not exists (select 1 from public.memberships m
                 where m.org_id = p_org and m.user_id = p_user
                   and (m.role = 'admin' or (m.role = 'analyst' and p_kind <> 'council'))) then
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
-- 7. Audit log: a deleted row's copy leaves these out
-- ---------------------------------------------------------------------------

-- As in d5_rule_pack_versions, with the last six added.
create or replace function private.audit_trim(p_row jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select p_row - array['controls', 'checks', 'product', 'inputs', 'results',
                       'snapshot', 'step_planning', 'step_claude', 'step_sales',
                       'defaults', 'conditions',
                       'step_document', 'proposals', 'facts',
                       'lines', 'inclusions', 'exclusions', 'fees', 'applied',
                       'risks',
                       'sale_price', 'appraisal',
                       'basis', 'detail',
                       'pack', 'evidence',
                       'decisions', 'test_addresses', 'parts', 'output', 'issues', 'result'];
$$;
