# Package A3: Sites pipeline (plan, 20 Dec 2026)

Branch `package-a3-pipeline`. **Approved by the owner 20 Dec 2026, with the three recommendations.**

No engine change, `ENGINE_VERSION` bump, request-hash move or RLS change.

## 1. The list

- **Default view: active sites** (Quick screen, Full feasibility, Prior to offer, Offer made).
- **Filter chips with counts:** Active, the four active stages, then Acquired and Not proceeding, set apart. The choice is in the URL (`/?stage=full`), so Back and shared links keep it. An unknown value shows Active.
- **Columns:** Site (name, address, area) | Council / rule pack | Stage | Pathway | Verdict | Margin on cost | Max offer | To resolve | Last updated. Profit and Type leave the list; townhouse sites show "Townhouses" under Pathway.
- **Pathway** is marked "Adopted" or "Recommended", or reads "None recommended".
- **Order:** furthest stage first (Offer made → Quick screen), then last updated, newest first.
- **Sorting:** desktop headers sort (buttons, `aria-sort`), also in the URL. Blanks always go last. Phones get compact cards in the default order.
- **No totals or dashboard.** Chip counts are the only aggregate.
- **Last updated** is the later of the site's `updated_at` and the results' `computedAt`. Today it misses changes saved only to the costs or sales.

## 2. Opening a site

`openHref` (`routes.ts`, pure). The site name is the real link and covers the row or card.

| Stage | Opens |
| --- | --- |
| Quick screen | Quick screen |
| Full feasibility | The first step with open items, else Finance and review |
| Prior to offer | Prior to offer |
| Offer made, Acquired, Not proceeding | Overview (no page of their own yet) |

## 3. Not proceeding as the archive

- "Not proceeding" in Change stage asks for a reason (3 to 300 characters). It's refused over unsaved changes, like other moves.
- The site leaves the default view. Its data is kept. Admin → Sites still does permanent deletes.
- The filter's rows also show the reason and date. The site's header shows the reason, who and when.
- **Restore to <previous stage>** is one click for editors, in the header. It passes **no gate**, because the site was already at that stage. Restoring further forward passes the gates from the previous stage on. This changes A2, where reopening passed every gate again.
- A site archived before this package has no previous stage: it reopens as it does today.
- Same checks as other moves: `canEdit`, version token, guarded write, RLS.

## 4. Performance

**The problem.** Verdict, margin and max offer are already stored. The To resolve count and the recommended pathway aren't: both run the engine for each pathway option. Working them out per row would recalculate feasibilities.

**Proposal:** store a small `list` block inside `scenarios.results` (JSON, so no migration):

`list: { version, basis, toResolve, step, pathway: {key, label} | null, pack }`

- Written by `storeResults`, from the same `siteGates` the site pages use. It holds no sales, prices or RLV, because Viewers can read results.
- Planning lookups, research runs and Accept/Reject don't always store results today. They will.
- `basis` is a hash of what the count reads: the request hash, the site's values, sales, the ids and versions of the latest research runs, and the rule pack's version and recheck date.
- **The list never runs the engine or the evaluator.** It compares hashes.
- **Fewer queries.** The current out-of-date check loads each site separately (about 5 queries per site). It becomes a fixed number of batched queries, reading only the results fields it needs.
- **Out of date:** the existing pill, with the saved figures still shown. If only the list block is old, the pill sits beside the count. A site with no block shows "—", never 0.
- **Viewers** see "—" for To resolve and for a recommended pathway: they can't read research, so their overview shows fewer items. They do see adopted pathways.
- **Backfill:** `recalc:results` also fills the block, keeping `computedAt` when the figures are unchanged. Run on staging, then production with approval. After a release that changes a rule pack or the To resolve rules, it needs running again.

## 5. Migration `20261220090000_site_not_proceeding`

`sites.not_proceeding jsonb`: `{reason, from, by, at}`, or null.

- The database enforces the keys, the reason's length, a valid `from`, and that every Not proceeding site has a reason.
- Existing Not proceeding sites get "Set before reasons were recorded" and no previous stage. This moves their `updated_at` and adds an audit entry.
- **RLS and grants unchanged.**
- **Between the production migration and the deploy**, the live app can't set a site to Not proceeding (it sends no reason). Everything else works, so deploy straight after.

## 6. Tests

- **Unit:** filters, counts, sorting, blanks last, `openHref`, the list block and its basis, reason limits, gates on restore.
- **Database (staging):** archive and restore; Viewer, other Analyst and other organisation refused; the database refuses a missing or short reason; every write path leaves the block current; the list count equals the overview's.
- **Page:** default view, each filter, Viewer's view, out-of-date pill. A guard test fails if loading the list runs the engine or evaluator.
- Existing benchmarks and request-hash pins unchanged.

## 7. Order of work

1. Migration on staging, `db:types`, archive and restore.
2. List block, write paths, backfill.
3. The list: table, cards, filters, sorting.
4. Tests, docs, preview on desktop and phone.

## Decisions (owner, 20 Dec 2026)

All three approved. Added: on restore, show the To resolve items that came up while the site was archived; the backfill may only add the new values, shown before and after.

1. **Restore without gates** to the previous stage. Recommended.
2. **Store the count and recommendation** in the saved results. Recommended; the alternative is leaving both off the list.
3. **Viewers see "—"** for the count and recommendation. Recommended.
