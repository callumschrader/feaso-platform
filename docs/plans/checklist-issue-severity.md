# Checklist issue severity (plan, 20 Dec 2026)

Branch `checklist-issue-severity`. **Approved by the owner 20 Dec 2026.** No migration, `ENGINE_VERSION` bump or request-hash move for sites without an allowance.

- **Issue becomes two choices:** "allow for it" (note, plus a cost, months or both) and "deal-breaker" (reason; forces No-go). An Issue marked before this has no choice stored and reads as a deal-breaker, so no verdict changes by itself.
- **Defaults** (a starting choice, editable on each site): heritage, and title search and deposited plan, are deal-breakers. The other 23 are allow for it.
- **Before release:** production had no Issue items. Staging had one (acid sulfate soils, Class 5), which stays No-go.
- Planning exclusions (acid sulfate Class 1–2 and CDC) stay rules in the packs.

## Owner's decisions

1. **Time allowances add up.** Each allowance has a phase, Approval or Construction, and lengthens that phase. Default Approval; acid sulfate, contamination and geotech default to Construction.
2. **An allowance not yet firmed up doesn't block Prior to offer.** Package C: the offer pack lists each one as a due-diligence condition.
3. **Defaults as above.** Flood hint: "Floodway or high hazard → choose deal-breaker."

## Backfill

`LIST_VERSION` 1 → 2, so `recalc:results -- --list-only` runs on staging, then on production after the deploy. Dry run shown first each time.
