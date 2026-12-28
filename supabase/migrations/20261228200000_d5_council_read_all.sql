-- Package D5c, preview feedback (28 Dec 2026): drop the documents in, press
-- "Read all", review exceptions. No table is added, and nothing on a site
-- reads any of this.

-- 1. Documents: technical specifications, and the type and title the app
--    worked out can be corrected by a person.
alter table public.council_documents drop constraint council_documents_type_check;
alter table public.council_documents add constraint council_documents_type_check check (type in ('lep', 'dcp', 'contributions', 'spec'));

drop trigger council_documents_lock_columns on public.council_documents;
create trigger council_documents_lock_columns
  before update on public.council_documents
  for each row execute function private.lock_columns('org_id', 'draft_id', 'storage_path', 'created_at');

-- What the app found in the PDF's own text: its type, title and version with
-- the page each came from, and the land it says it applies to.
alter table public.council_documents add column found jsonb not null default '{}'::jsonb
  constraint council_documents_found check (jsonb_typeof(found) = 'object' and pg_column_size(found) <= 32768);

-- 2. Drafts: the batches and the most a person agreed to spend for "Read all",
--    and what the app decided about areas, with its evidence.
alter table public.council_drafts add column read_plan jsonb
  constraint council_drafts_read_plan check (read_plan is null or (jsonb_typeof(read_plan) = 'object' and pg_column_size(read_plan) <= 65536));
alter table public.council_drafts add column decided jsonb not null default '{}'::jsonb
  constraint council_drafts_decided check (jsonb_typeof(decided) = 'object' and pg_column_size(decided) <= 131072);

-- 3. Reads: up to three batches at once for a draft, one in each lane. Each
--    still reserves its own worst case first.
alter table public.council_reads add column lane smallint not null default 1
  constraint council_reads_lane check (lane between 1 and 3);
drop index public.council_reads_one_running;
create unique index council_reads_lane_running on public.council_reads (draft_id, lane) where (status = 'running');
