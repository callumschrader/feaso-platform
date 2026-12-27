# JACulator: feedback round 1 (Callum's end-to-end test, 26–27 Dec 2026) — plan

Test site: 10 Cary Street, Marrickville (production).

## D1 – Flow and confirmations (first)
1. Add property: no separate name. Name = address; optional nickname later (e.g. "Tuga").
2. Lookup values auto-Confirmed: zone, Lot/DP, council, Lot Size Map, height, FSR map from the NSW Planning Portal / cadastre, Confirmed with a dated source. Attention only when sources differ (lookup vs s10.7 / DP / user). Source chips open the real source page.
   - Lot/DP is the legal parcel: used to order the title search, s10.7 and DP plan, to match uploaded documents to the site, and for the cadastre boundary. Read-only, no tick.
3. "Accept and check later" status: clears the current gate; listed in a Check later panel; reopens if the value changes; verdict Marginal at best while any remain; becomes an offer-pack condition automatically. Not for deal-breakers, failed tests, blanks, undecided differences or duplicates.
4. Sales: near misses at the bottom, collapsed, compact, with Add as sale / Ignore / Restore.
5. s10.7 review: per-row Accept saves immediately with before/after and Undo beside it; Accept all skips differences and items needing a cost.
6. Certificate bug (found in investigation, fix first): a "no council policy restriction" answer must not clear acid sulfate soils or aircraft noise when the map says otherwise.

## D2 – Sale price
Findings (10 Cary): adopting a pathway rescales the price by (new floor area ÷ old)^0.75 against the default 156 m² product size → $4,214,664 (37% above the highest adjusted sale). Later adoption silently replaced a typed price ($3,100,000 → $3,049,318). Sales never set the price; typed/adopted prices override them. Undo restored an older price. Recommendation flips were price-driven ties (0.1–0.2% RLV gaps).
1. Adopting never overwrites a typed price; a typed price records the floor area it's for; Undo restores the latest price.
2. Scaling only from real floor areas within 25% of the product; otherwise the plain median, labelled.
3. Price breakdown always shown: sales used, adjustments, median, scaling, history.
4. Choices: use median-adjusted price; enter my own (reason); accept and check later.
5. Sales evidence closes on the Sales step: 3 confirmed similar-size sales, an appraisal/valuation read by Claude, or check later.
6. Close calls: options within 2% show "Too close to call"; no "recommendation changed" flag.

## D3 – Planning outputs, not inputs
7. "Dual occupancy permitted" becomes an output: rule pack land use table + Housing SEPP (dual occupancy permitted in R2 statewide under the LMR reforms) + s10.7. User overrides only with a reason. No pack → research reads the LEP land use table.
8. Minimum lot size closed out by the software: Lot Size Map (lookup), pack clause minimums (CB cl 4.1A, Randwick cl 4.1C), s10.7, "No minimum", or check later. New council → D5.
9. Pathway changes explained: "Recommendation changed because …" with a short history; adopted pathway never changes by itself.

## D4 – Easements and Sydney Water (BYDA)
10. Link to byda.com.au; upload the BYDA response / Sydney Water plans, read by Claude for assets in or near the site. Close-out: Clear / complies; Asset present – allow for it (cost/time); Asset present – deal-breaker; check later. No quote needed at this stage.

## D5 – Council onboarding tool
11. Admin uploads a council's LEP and DCP chapters (e.g. Bayside); Claude extracts controls into a draft rule pack, every rule quoted and paged, marked VERIFY; Admin reviews row by row and publishes (versioned). Map values still from the lookup. First real use: the new Inner West DCP (4 Jan 2027).

## Order
Investigation (done 27 Dec) → D1 → D2 → D3 → D4 → D5. Later: feedback tab; HPC rate; floodway CDC exclusion; semi-detached extras.

## Status and owner's answers (27 Dec 2026)
- D1 merged and live (PR #36).
- D2 built on `package-d2-sale-price` (see the changelog), migration on staging and production, merged and live (PR #37).
- D3 built on `package-d3-planning-outputs` (see the changelog), preview checked, migration on staging and production, merged and live (PR #38).
- D4 built on `package-d4-services` (plan and answers in `docs/plans/package-d4-services.md`), preview checked, migration on staging and production; ready to merge. D5 next.
- D2, option A (owner, 27 Dec 2026): scaling for ranking only, labelled "assumed, for comparison only", from the floor area the price really refers to and never the default product size; on adopting, the scaled price is only offered (Use / Keep my price); where they differ, both RLVs are shown. `benchmarks-pathways.json` unchanged.
- At the Offer made gate a check-later item clears if it's a ticked offer condition; it stays on the list after Offer made.
- FSR stays Unconfirmed when the map flags another clause that may change it.
- D2: appraisals flag as stale after 3 months, blocking nothing.
