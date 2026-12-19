# Research improvements: comparables (prompts 5c-2.4 to 5c-2.7)

Branch `research-comps`. Approved 18 Dec 2026 after the investigation of why the research on 43 Prince Edward Avenue, Earlwood didn't suggest 37B Earlwood Avenue (sold $2,582,500, 25 Sep 2026): Claude found it but the price wasn't published, so the sale was dropped; the run used most of its searches and fetches with only 4 pages opening; and no research sale had a distance (a bug).

## Owner decisions
1. Branch from an up-to-date `main` (A2b merged).
2. Add `sales_evidence.distance_basis`; staging dry run shown and approved before the push.
3. A sale added from a near miss is a research sale (source `claude`, licensed, unconfirmed, not used in the price), with its price recorded as "Entered by hand" in `field_sources`; the link stays the research source. (19 Dec 2026) Also record "Entered by hand" whenever someone changes a research or paste sale's price in the Sales editor.
4. About A$5 on the staging key for before/after live checks; "before" first, on unchanged code.
5. (19 Dec 2026) A backfill script for research sales with no distance: dry run by default, writes only `distance_m`, `distance_basis` and the address key; run on staging; production dry run shown separately and writes only with approval.

## Parts (one commit each)
1. **A + 7:** record searches and failed fetches; `seen` de-duplicated, sales pages first, 400 kept; distance bug fixed; placement retries once, accepts a single near match, logs why.
2. **B + C + E:** near misses (Research panel and Sales step, "Add as sale…"); ±1 bedroom and ±25% floor area with a suggested adjustment; broader product wording; the product (bedrooms already a selector) in the prompt. Built: only bedrooms are enforced by the checks (floor areas in listings are unreliable and the product's is often FSR-capped); older sales stay sales with their existing flag.
3. **D:** lettered addresses fall back to the parent lot, then Lot/DP; the de-duplication key keeps the letter; "from the parent lot".
4. **F:** a separate sales call with its own budget (planning 15 searches / 10 fetches, sales 20 / 15; half the limit each); recent months by name; adjoining suburbs nearest first (NSW suburb boundaries); agents before portals.

## After the preview (owner, 19 Dec 2026)
Near misses on file agree on both pages and can't be added twice; links are checked against the address; context sales on file aren't repeated; clearer "save first" message. Details in the changelog. No schema change.

## Schema
Migration `20261218115022_sales_evidence_research_fields`: `field_sources jsonb not null default '{}'` (an object) and `distance_basis text null` ('address', 'parent_lot', 'lot'; only with a distance). No new grants or policies; the audit triggers cover them; the engine reads neither. Staging 19 Dec 2026; production 19 Dec 2026, with the backfill (5 sales).

## Cost per run
Each run still reserves A$12. Before: about A$1.70 (one call). After: two calls; see the live check in the hand-over for the measured figure.
