-- Research improvements (proposed 18 Dec 2026, awaiting the owner's approval).
--
-- field_sources (part 2): where a sale's individual values came from, when
-- that differs from the sale's own source. A sale added from a research near
-- miss is a research sale (source 'claude', licensed, unconfirmed, not used in
-- the price), but its price is typed in by a person, so it carries
-- {"price": {"source": "Entered by hand", "at": <timestamptz>, "by": <user uuid>}}.
-- Changing the price of a research or paste sale by hand records the same.
-- Empty object = every value is from the sale's own source.
--
-- distance_basis (part 3): what distance_m was measured from. 'address' = the
-- sale's own address point on the NSW address register; 'parent_lot' = the
-- base address of a lettered address not yet registered (37B → 37), shown as
-- "from the parent lot"; 'lot' = the lot's point found by its Lot/DP. Null =
-- not placed (distance_m null), or a distance recorded before this column.
--
-- No new table, policy or grant: the table-level grants and RLS on
-- sales_evidence cover the new columns, and the audit triggers record them.
-- Existing rows get {} and null, and nothing that feeds the engine reads
-- either column, so request hashes and stored results don't move.

alter table public.sales_evidence
  add column field_sources jsonb not null default '{}'
    check (jsonb_typeof(field_sources) = 'object'),
  add column distance_basis text null
    check (distance_basis in ('address', 'parent_lot', 'lot')),
  add constraint sales_evidence_distance_basis_needs_distance
    check (distance_basis is null or distance_m is not null);

comment on column public.sales_evidence.field_sources is
  'Per-value sources that differ from the sale''s own, e.g. {"price": {"source": "Entered by hand", "at", "by"}} on a sale added from a research near miss.';
comment on column public.sales_evidence.distance_basis is
  'What distance_m was measured from: address (the sale''s own address point), parent_lot (the base address of an unregistered lettered address), or lot (its Lot/DP). Null when not placed.';
