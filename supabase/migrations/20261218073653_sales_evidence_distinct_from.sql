-- Package A2b (proposed 18 Dec 2026, awaiting the owner's approval): remember
-- "Not a duplicate – keep both" on a Possible duplicate pair of sales.
--
-- distinct_from lists the other sales on the same site that a person decided
-- are a different sale. The flag is never raised for a pair either side lists
-- (src/lib/research/dedupe.ts duplicatePairs). Both rows of a pair are written,
-- so the audit triggers record the decision on each, with who made it.
--
-- Research runs and planning lookups never touch this column: they merge into
-- rows on file by id, so the decision holds for that pair. Deleting a sale
-- leaves its id behind in the other row's list, which is harmless (no row
-- matches it).
--
-- No new table, policy or grant: the table-level grants and RLS on
-- sales_evidence cover the new column. Existing rows get an empty list, and
-- nothing that feeds the engine reads it, so request hashes and stored
-- results don't move.

alter table public.sales_evidence
  add column distinct_from uuid[] not null default '{}'
    check (cardinality(distinct_from) <= 50 and not (id = any (distinct_from)));

comment on column public.sales_evidence.distinct_from is
  'Other sales on this site a person decided are not the same sale ("Not a duplicate – keep both"); never flagged as a possible duplicate with them again.';
