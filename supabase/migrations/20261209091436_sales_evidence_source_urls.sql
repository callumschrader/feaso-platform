-- Phase 5c-2 follow-up (owner approval 9 Dec 2026): when duplicate sales are
-- merged, every source link is kept on the merged row.
--
-- source_url stays the main link; source_urls holds the others (at most 20).
-- No new table, policy or grant: the table-level grants on sales_evidence
-- cover the new column. Existing rows get an empty list, and nothing that
-- feeds the engine reads it, so request hashes and stored results don't move.

alter table public.sales_evidence
  add column source_urls text[] not null default '{}'
    check (cardinality(source_urls) <= 20);

comment on column public.sales_evidence.source_urls is
  'Further source links for the same sale (merged duplicates); source_url stays the main one.';
