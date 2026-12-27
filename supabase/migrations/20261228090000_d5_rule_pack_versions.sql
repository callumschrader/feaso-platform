-- Package D5b: council rule packs stored in the database, on top of the
-- built-in files (staging dry run shown to the owner first).
--
--   rule_pack_versions   one row for each published version of a council's
--                        pack, and one for each withdrawal. Never edited or
--                        deleted: rolling back publishes an old version again.
--   current_rule_packs   the version in force today for each pack.
--
-- Who may do what: every member reads (public planning rules, and site pages
-- need them); Admins with 2FA add; nobody changes or deletes a row.
--
-- The app checks a pack with the same rules as the built-in files, when it's
-- published and again when it's read. State packs stay in the code only.
--
-- No existing row is touched. While the table is empty every site keeps using
-- the built-in files, so no request hash, stored result or list value moves.

create table public.rule_pack_versions (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  org_id        uuid not null references public.organisations (id) on delete cascade,
  published_by  uuid default auth.uid() references auth.users (id) on delete set null,
  -- As in the pack, e.g. "RANDWICK". Numbers carry on from the built-in file's.
  pack_id       text not null check (pack_id ~ '^[A-Za-z0-9-]{2,40}$' and pack_id not ilike 'STATE%'),
  version       integer not null check (version >= 1),
  -- In force from the start of this day in Sydney, until a later version starts.
  starts_on     date not null,
  -- The rule pack, as in src/lib/rules/types.ts. Null: withdrawn, so the
  -- built-in pack is used again, or none.
  pack          jsonb,
  -- Page and quote for each rule, from the council's public documents.
  evidence      jsonb not null default '{}'::jsonb,
  note          text check (char_length(note) <= 500),
  -- The earlier version this one repeats.
  restored_from integer check (restored_from >= 1 and restored_from < version),
  constraint rule_pack_versions_version unique (org_id, pack_id, version),
  constraint rule_pack_versions_pack check (
    pack is null
    or coalesce(
      jsonb_typeof(pack) = 'object'
      and pack ->> 'kind' = 'council'
      and pack ->> 'id' = pack_id
      and pack -> 'version' = to_jsonb(version)
      and jsonb_typeof(pack -> 'rules') = 'array'
      and pg_column_size(pack) <= 524288,
      false
    )
  ),
  constraint rule_pack_versions_evidence check (jsonb_typeof(evidence) = 'object' and pg_column_size(evidence) <= 1048576),
  constraint rule_pack_versions_withdrawn check (pack is not null or (evidence = '{}'::jsonb and restored_from is null))
);

-- The highest version that has started is the one in force, so a number can't
-- be slipped in behind a later one.
create function private.rule_pack_version_order()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.rule_pack_versions v
    where v.org_id = new.org_id and v.pack_id = new.pack_id and v.version >= new.version
  ) then
    raise exception 'A later version of this rule pack is already published'
      using errcode = '23505';
  end if;
  return new;
end;
$$;

create trigger rule_pack_versions_order
  before insert on public.rule_pack_versions
  for each row execute function private.rule_pack_version_order();

create trigger rule_pack_versions_audit
  after insert or update or delete on public.rule_pack_versions
  for each row execute function private.audit_row_change();

comment on table public.rule_pack_versions is
  'Published council rule packs (Package D5b): add-only, readable by every member. Public documents only, no personal details. See docs/data-model.md.';

alter table public.rule_pack_versions enable row level security;

create policy rule_pack_versions_select on public.rule_pack_versions
  for select to authenticated
  using (private.is_member(org_id));

create policy rule_pack_versions_insert on public.rule_pack_versions
  for insert to authenticated
  with check (private.is_admin(org_id) and published_by = (select auth.uid()));

revoke all on public.rule_pack_versions from public, anon, authenticated, service_role;
grant select, insert on public.rule_pack_versions to authenticated, service_role;

-- What site pages read: one row for each pack, without the evidence. Reads as
-- the caller, so the policy above still decides.
create view public.current_rule_packs
with (security_invoker = true)
as
  select distinct on (v.org_id, v.pack_id)
         v.org_id, v.pack_id, v.version, v.starts_on, v.pack
  from public.rule_pack_versions v
  where v.starts_on <= (now() at time zone 'Australia/Sydney')::date
  order by v.org_id, v.pack_id, v.version desc;

revoke all on public.current_rule_packs from public, anon, authenticated, service_role;
grant select on public.current_rule_packs to authenticated, service_role;

comment on view public.current_rule_packs is
  'The rule pack version in force today in Sydney, for each organisation and pack (Package D5b). A null pack was withdrawn.';

-- Audit log: a deleted row's copy leaves these out. As in d3_pathway_history,
-- with the last two added.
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
                       'pack', 'evidence'];
$$;
