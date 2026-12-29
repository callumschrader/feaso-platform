-- In-app feedback (docs/plans/package-feedback.md, approved 30 Dec 2026;
-- staging dry run shown to the owner first).
--
-- Who may do what:
--   sender (any role)   adds as themselves; reads their own; deletes while New
--   Admins (2FA)        read all in the organisation; set status and reply;
--                       remove a screenshot
--   everyone else       nothing
-- Adding feedback is the first thing a Viewer can write. It touches no site.
--
-- No stored result or request hash reads anything here.

-- ---------------------------------------------------------------------------
-- 1. feedback
-- ---------------------------------------------------------------------------

create table public.feedback (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  -- Moves only when the status, reply or screenshot does (not when a reply is
  -- read), so an Admin's open form isn't refused because the sender looked.
  updated_at       timestamptz not null default now(),
  org_id           uuid not null references public.organisations (id) on delete cascade,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  type             text not null check (type in ('bug', 'idea', 'question')),
  importance       text not null check (importance in ('blocks', 'annoying', 'nice')),
  description      text not null check (btrim(description) <> '' and char_length(description) <= 4000),
  -- The path and field anchor only. Never a query string: it can hold what someone typed.
  page             text not null check (page ~ '^/[^?]*$' and char_length(page) <= 300),
  site_id          uuid,
  -- Filled in from the site by the trigger below; the name outlives the site.
  site_name        text,
  stage            text,
  step             text check (char_length(step) <= 60),
  app_version      text check (char_length(app_version) <= 80),
  browser          text check (char_length(browser) <= 120),
  screen           text check (char_length(screen) <= 80),
  status           text not null default 'new' check (status in ('new', 'accepted', 'declined', 'done')),
  status_at        timestamptz,
  status_by        uuid references auth.users (id) on delete set null,
  reply            text check (btrim(reply) <> '' and char_length(reply) <= 4000),
  reply_at         timestamptz,
  reply_by         uuid references auth.users (id) on delete set null,
  reply_seen_at    timestamptz,
  screenshot_path  text unique,
  screenshot_mime  text check (screenshot_mime in ('image/png', 'image/jpeg')),
  screenshot_size  bigint check (screenshot_size > 0 and screenshot_size <= 5242880),
  -- uploading: waiting for the file; stored: received and checked by the
  -- server; removed: the file is gone, the feedback is kept.
  screenshot_state text check (screenshot_state in ('uploading', 'stored', 'removed')),
  foreign key (site_id, org_id) references public.sites (id, org_id) on delete set null (site_id),
  constraint feedback_reply_shape check ((reply is null) = (reply_at is null)),
  constraint feedback_screenshot_shape check (
    case when screenshot_state in ('uploading', 'stored')
         then screenshot_path is not null and screenshot_mime is not null and screenshot_size is not null
         else screenshot_path is null and screenshot_mime is null and screenshot_size is null end
  ),
  -- The path is fixed by the row's own ids, so a row can never open another's file.
  constraint feedback_screenshot_path check (
    screenshot_path = org_id::text || '/' || id::text || case screenshot_mime when 'image/png' then '.png' else '.jpg' end
  )
);

create index feedback_org_created_idx on public.feedback (org_id, created_at desc);
create index feedback_created_by_idx on public.feedback (created_by, created_at desc);
create index feedback_site_id_idx on public.feedback (site_id);
create index feedback_new_idx on public.feedback (org_id) where (status = 'new');

comment on table public.feedback is
  'Bugs, ideas and questions sent from the app, with the Admin''s status and reply. Read by the sender and Admins only. Screenshots are in the private bucket feedback-screenshots. See docs/data-model.md.';

-- The site's name and stage come from the site, never from the browser, and
-- one person can send 30 items in 24 hours.
create function private.feedback_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.site_id is not null then
    select s.name, s.status into new.site_name, new.stage
    from public.sites s
    where s.id = new.site_id and s.org_id = new.org_id;
  end if;
  if new.created_by is not null then
    perform pg_advisory_xact_lock(hashtextextended('feedback:' || new.created_by::text, 0));
    if (select count(*) from public.feedback f
        where f.created_by = new.created_by and f.created_at > now() - interval '24 hours') >= 30 then
      raise exception 'Too much feedback in one day' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

-- Who and when are worked out here, never sent. An edited reply is unread again.
create function private.feedback_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    new.status_at := now();
    new.status_by := (select auth.uid());
  end if;
  if new.reply is distinct from old.reply then
    new.reply_at := case when new.reply is null then null else now() end;
    new.reply_by := case when new.reply is null then null else (select auth.uid()) end;
    new.reply_seen_at := null;
  end if;
  if (new.status, new.reply, new.screenshot_state) is distinct from (old.status, old.reply, old.screenshot_state) then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

revoke execute on function private.feedback_before_insert(), private.feedback_before_update() from public, anon, authenticated;

create trigger feedback_before_insert
  before insert on public.feedback
  for each row execute function private.feedback_before_insert();

create trigger feedback_before_update
  before update on public.feedback
  for each row execute function private.feedback_before_update();

create trigger feedback_audit
  after insert or update or delete on public.feedback
  for each row execute function private.audit_row_change();

alter table public.feedback enable row level security;

create policy feedback_select on public.feedback
  for select to authenticated
  using (
    private.is_admin(org_id)
    or (created_by = (select auth.uid()) and private.is_member(org_id))
  );

create policy feedback_insert on public.feedback
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and private.is_member(org_id)
    and (site_id is null or private.can_read_site(site_id))
  );

create policy feedback_update on public.feedback
  for update to authenticated
  using (private.is_admin(org_id))
  with check (private.is_admin(org_id));

create policy feedback_delete on public.feedback
  for delete to authenticated
  using (created_by = (select auth.uid()) and private.is_member(org_id) and status = 'new');

-- Column grants: a sender can't set a status, reply, sender or date, and an
-- Admin can't rewrite what someone said.
revoke all on public.feedback from public, anon, authenticated, service_role;
grant select, delete on public.feedback to authenticated;
grant insert (id, org_id, type, importance, description, page, site_id, step, app_version, browser, screen) on public.feedback to authenticated;
grant update (status, reply) on public.feedback to authenticated;
grant select, insert, update, delete on public.feedback to service_role;

-- ---------------------------------------------------------------------------
-- 2. What a sender may change on their own item
-- ---------------------------------------------------------------------------

-- Marks the caller's replies read, up to the moment their page was loaded.
create function public.mark_feedback_seen(p_org uuid, p_before timestamptz)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  if not private.is_member(p_org) then
    raise exception 'Not a member of this organisation' using errcode = '42501';
  end if;
  update public.feedback f
     set reply_seen_at = now()
   where f.org_id = p_org
     and f.created_by = (select auth.uid())
     and f.reply_at <= p_before
     and f.reply_seen_at is null;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- The caller's own New item expects a screenshot; returns where it goes.
create function public.start_feedback_screenshot(p_id uuid, p_mime text, p_size bigint)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_path text;
begin
  update public.feedback f
     set screenshot_state = 'uploading',
         screenshot_mime  = p_mime,
         screenshot_size  = p_size,
         screenshot_path  = f.org_id::text || '/' || f.id::text || case p_mime when 'image/png' then '.png' else '.jpg' end
   where f.id = p_id
     and f.created_by = (select auth.uid())
     and private.is_member(f.org_id)
     and f.status = 'new'
     and f.screenshot_state is null
  returning f.screenshot_path into v_path;
  if v_path is null then
    raise exception 'No item waiting for a screenshot' using errcode = '42501';
  end if;
  return v_path;
end;
$$;

create function public.finish_feedback_screenshot(p_id uuid, p_size bigint)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.feedback f
     set screenshot_state = 'stored', screenshot_size = p_size
   where f.id = p_id
     and f.created_by = (select auth.uid())
     and private.is_member(f.org_id)
     and f.screenshot_state = 'uploading';
  if not found then
    raise exception 'No screenshot is being uploaded' using errcode = '42501';
  end if;
end;
$$;

-- Once the file is gone: an upload that failed can be tried again; one that
-- had been stored is recorded as removed.
create function public.clear_feedback_screenshot(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.feedback f
     set screenshot_state = case f.screenshot_state when 'stored' then 'removed' end,
         screenshot_path  = null,
         screenshot_mime  = null,
         screenshot_size  = null
   where f.id = p_id
     and f.screenshot_state in ('uploading', 'stored')
     and (private.is_admin(f.org_id)
          or (f.created_by = (select auth.uid()) and private.is_member(f.org_id)
              and (f.screenshot_state = 'uploading' or f.status = 'new')));
  if not found then
    raise exception 'No screenshot to clear' using errcode = '42501';
  end if;
end;
$$;

revoke execute on function
  public.mark_feedback_seen(uuid, timestamptz),
  public.start_feedback_screenshot(uuid, text, bigint),
  public.finish_feedback_screenshot(uuid, bigint),
  public.clear_feedback_screenshot(uuid)
  from public, anon;
grant execute on function
  public.mark_feedback_seen(uuid, timestamptz),
  public.start_feedback_screenshot(uuid, text, bigint),
  public.finish_feedback_screenshot(uuid, bigint),
  public.clear_feedback_screenshot(uuid)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. The private bucket: the sender and Admins only
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('feedback-screenshots', 'feedback-screenshots', false, 5242880, array['image/png', 'image/jpeg']);

-- p_use: 'open', 'upload' or 'delete'. A path without a row is refused.
create function private.can_use_feedback_file(p_path text, p_use text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.feedback f
    where f.screenshot_path = p_path
      and case p_use
            when 'open'   then private.is_admin(f.org_id)
                               or (f.created_by = (select auth.uid()) and private.is_member(f.org_id))
            when 'upload' then f.screenshot_state = 'uploading'
                               and f.created_by = (select auth.uid()) and private.is_member(f.org_id)
            when 'delete' then private.is_admin(f.org_id)
                               or (f.created_by = (select auth.uid()) and private.is_member(f.org_id)
                                   and (f.screenshot_state = 'uploading' or f.status = 'new'))
            else false
          end
  );
$$;

revoke execute on function private.can_use_feedback_file(text, text) from public, anon;
grant execute on function private.can_use_feedback_file(text, text) to authenticated, service_role;

create policy feedback_files_select on storage.objects
  for select to authenticated
  using (bucket_id = 'feedback-screenshots' and private.can_use_feedback_file(name, 'open'));

create policy feedback_files_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'feedback-screenshots' and private.can_use_feedback_file(name, 'upload'));

create policy feedback_files_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'feedback-screenshots' and private.can_use_feedback_file(name, 'delete'));

-- No update policy: a stored file can't be replaced, only deleted.

-- ---------------------------------------------------------------------------
-- 4. Audit log: a deleted item's copy leaves out what was written
-- ---------------------------------------------------------------------------

-- As in d5_council_drafts, with description and reply added.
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
                       'decisions', 'test_addresses', 'parts', 'output', 'issues', 'result',
                       'description', 'reply'];
$$;

-- ---------------------------------------------------------------------------
-- 5. "Trouble signing in?": shown where the Feedback button can't work
-- ---------------------------------------------------------------------------

-- Shown to anyone who opens the sign-in page, so never put a private address
-- here. Null hides the line. Set on Admin → Settings.
alter table public.organisations
  add column support_email text
    constraint organisations_support_email_shape check (
      char_length(support_email) <= 254 and support_email ~ '^[^[:space:]@<>"?&]+@[^[:space:]@<>"?&]+\.[^[:space:]@<>"?&]+$'
    );

comment on column public.organisations.support_email is
  'Contact address on the sign-in, invite, two-factor and no-access pages. Public. Null hides the line.';
