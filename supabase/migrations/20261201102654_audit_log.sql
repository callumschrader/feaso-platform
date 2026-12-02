-- Phase 3a / 3: audit log.
--
-- create / update / delete are recorded automatically by triggers, so they
-- cannot be skipped or forged by app code. A report moving from unpublished
-- to published is recorded as 'publish'.
-- Actions the database cannot see (export, share, research, publish of a
-- non-report entity) are recorded by the app through public.log_event().
-- Clients can never update or delete audit rows.

create table public.audit_log (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  org_id     uuid not null references public.organisations (id) on delete cascade,
  user_id    uuid, -- auth.uid(); null for server (secret-key) work. No FK so history survives user removal.
  action     text not null
               check (action in ('create', 'update', 'publish', 'export', 'delete', 'research', 'share')),
  entity     text not null,
  entity_id  uuid,
  detail     jsonb not null default '{}'::jsonb
);

create index audit_log_org_created_idx on public.audit_log (org_id, created_at desc);
create index audit_log_entity_idx on public.audit_log (entity, entity_id);

-- Columns too large or noisy to copy into the log when a row is deleted.
create function private.audit_trim(p_row jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select p_row - array['controls', 'checks', 'product', 'inputs', 'results',
                       'snapshot', 'step_planning', 'step_claude', 'step_sales',
                       'defaults', 'conditions'];
$$;

create function private.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new     jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_old     jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_row     jsonb := coalesce(v_new, v_old);
  v_org     uuid;
  v_action  text;
  v_detail  jsonb := '{}'::jsonb;
  v_changed text[];
begin
  v_org := case when tg_table_name = 'organisations'
                then (v_row ->> 'id')::uuid
                else (v_row ->> 'org_id')::uuid end;

  -- Organisation is being deleted (cascade): nothing to attach the entry to.
  if not exists (select 1 from public.organisations o where o.id = v_org) then
    return null;
  end if;

  if tg_op = 'INSERT' then
    v_action := 'create';
  elsif tg_op = 'DELETE' then
    v_action := 'delete';
    v_detail := jsonb_build_object('row', private.audit_trim(v_old));
  else
    select coalesce(array_agg(n.key order by n.key), '{}')
      into v_changed
      from jsonb_each(v_new) n
     where n.key <> 'updated_at'
       and n.value is distinct from (v_old -> n.key);

    if cardinality(v_changed) = 0 then
      return null; -- no real change
    end if;

    v_action := case
      when tg_table_name = 'reports'
       and (v_new ->> 'published')::boolean
       and not coalesce((v_old ->> 'published')::boolean, false)
      then 'publish'
      else 'update'
    end;
    v_detail := jsonb_build_object('changed', to_jsonb(v_changed));
  end if;

  insert into public.audit_log (org_id, user_id, action, entity, entity_id, detail)
  values (v_org, (select auth.uid()), v_action, tg_table_name, (v_row ->> 'id')::uuid, v_detail);

  return null;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['organisations', 'memberships', 'sites', 'scenarios',
                           'research_runs', 'sales_evidence', 'lender_terms', 'reports'] loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I
         for each row execute function private.audit_row_change()',
      t || '_audit', t);
  end loop;
end;
$$;

-- App-level events. Records the caller as user_id; refuses non-members.
-- create/update/delete are deliberately not accepted here (triggers own them).
create function public.log_event(
  p_org_id    uuid,
  p_action    text,
  p_entity    text,
  p_entity_id uuid default null,
  p_detail    jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if (select auth.uid()) is null or not private.is_member(p_org_id) then
    raise exception 'Not a member of this organisation' using errcode = '42501';
  end if;
  if p_action not in ('publish', 'export', 'research', 'share') then
    raise exception 'log_event does not accept action %', p_action using errcode = '22023';
  end if;

  insert into public.audit_log (org_id, user_id, action, entity, entity_id, detail)
  values (p_org_id, (select auth.uid()), p_action, p_entity, p_entity_id,
          coalesce(p_detail, '{}'::jsonb))
  returning id into v_id;

  return v_id;
end;
$$;

revoke execute on function public.log_event(uuid, text, text, uuid, jsonb) from public, anon;
grant execute on function public.log_event(uuid, text, text, uuid, jsonb) to authenticated, service_role;
