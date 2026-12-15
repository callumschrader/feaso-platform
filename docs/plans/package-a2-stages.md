# Package A2: stage tracker, gates and step view (plan, updated 15 Dec 2026)

Branch `package-a2-stages`. Part 2 of Package A (approved 12 Dec 2026; decisions in `docs/decisions/ux-principles-and-stages.md`), updated for what P1–P3 delivered. Order: P1 → P2 → P3 → **A2** → P4 → A3.

**Unchanged from the approved plan:** no engine change, no `ENGINE_VERSION` bump, no request hash moves (neither new column is read by the engine request), and no stored result changes. The pathway evaluator stays information only until P4.

## What P1–P3 changed in this plan

1. **The Pathway step** shows the evaluator's options, ranked (`pathwayEvaluation` + `pathwayLines`), instead of a bare switch. P4 adds "Adopt".
2. **A new gate item, `full.pathway`**, fed through To resolve (the handover says: no parallel gate).
3. **Site facts (P1) and rule-pack values (P2)** reach the gates through the To resolve items that already include them: unconfirmed facts, VERIFY values, and the LMR "walking distance needed". No new code paths.
4. **Prior to offer** lists the best option's `checks` (unmapped CDC exclusions, s10.7, rear parking) as read-only items to do. Package C makes them a checklist.
5. **Step rail counts** use `ResolveItem.field`, which A1 added for this purpose. New fields from P1 (`lmr`, `siteType`, `localProvisions`, …) map to Site and planning.

## Migration `20261215104308_site_stages` (approved in principle)

- `sites.status` gains `prior_to_offer`, between `full` and `offer`. The constraint `sites_status_check` is dropped and re-added; existing values are untouched.
- `sites.gate_waivers jsonb not null default '{}'`, keyed by gate item id: `{reason, by, at}`.
  - The shape check allows only waivable keys, so "the result calculates" can't be waived even through the API.
  - The price override instead of 3 sales is recorded as the `full.sales` waiver.
- No new policies or grants. `sites_update` governs who can write, and the audit triggers record status and waiver changes.
- Staging first (dry run below), then `db:types` and `test:db`. Production only on approval, before merge.

## Stages

| DB value | Label | Mode |
| --- | --- | --- |
| `screening` | Quick screen | quick |
| `full` | Full feasibility | full |
| `prior_to_offer` | Prior to offer | full |
| `offer` | Offer made | full |
| `acquired` / `not_proceeding` | Acquired / Not proceeding | full |

- **Tracker** in the site header on every site page: Quick screen › Full feasibility › Prior to offer › Offer, then Acquired / Not proceeding. It shows the current stage, the done stages ticked, and "N to unlock the next stage".
- **Moving forward** opens the gate panel. Every item shows Done, Open (with a one-line reason and a link to the exact field) or Waived (with its reason). "Move to …" is enabled only when every item is Done or Waived.
- **Moving back** is always allowed, with no gate. "Not proceeding" is available from any stage, and a site is reopened by moving its stage back (owner's decision for A3).
- **Mode follows stage.** Quick screen ↔ the quick page; every later stage → the full page. Moving forward to Full sets mode `full`; moving back to Quick sets mode `quick`. The quick and full mode buttons become the stage move. Mode isn't in the request hash.
- **Who can move or waive:** editors only (Admins; Analysts on their own sites). Viewers see the tracker and the gate read-only. The check runs in `save.ts` (`moveStage`, `setWaiver`), behind the version token and `guardedUpdate`, with RLS as the final gate.
- **Waiving** needs a short reason (required, 3–300 characters), recorded with who and when, and audited. A waiver can be withdrawn. It stays when the site moves back.
- Imported and existing sites keep their status. Gates apply only from the next forward move.

## Gate items (`src/lib/sites/gates.ts`, pure, tested)

Built from `toResolve(bundle, results)` plus the bundle, so the overview, the gate and (A3) the Sites list always agree.

**Quick screen → Full feasibility**

| Id | Done when | Waivable |
| --- | --- | --- |
| `quick.lookup` | address entered and a planning lookup run | yes |
| `quick.areaFrontage` | site area and frontage entered and Confirmed | yes |
| `quick.zone` | zone set; permissibility Permitted (Check or Prohibited stays open) | yes |
| `quick.price` | purchase price entered | yes |
| `quick.result` | the quick result calculates (`status ok`) | **no** |

**Full feasibility → Prior to offer**

| Id | Done when | Waivable |
| --- | --- | --- |
| `full.differences` | no pending differences (lookup, research, rule pack, facts) | yes |
| `full.unconfirmed` | no unconfirmed value a standards test relies on (incl. P1 facts and P2 VERIFY values) | yes |
| `full.research` | a Claude research run is done (`research_status done`) | yes |
| `full.sales` | ≥ 3 confirmed sales used in the price, **or** a price override with a reason (the waiver) | yes (reason = override reason) |
| `full.duplicates` | no possible duplicates among the sales used in the price | yes |
| `full.couldntCheck` | no "Couldn't check" items (incl. LMR walking distance) | yes |
| `full.pathway` | **new:** the evaluator ranked an option that isn't No-go (see below) | yes |
| `full.result` | the full result calculates | **no** |

**`full.pathway`** (two-dwelling sites; townhouses: Done, "No pathway rules for townhouses yet"):
- No rule pack for the council or zone → **Gap**: "Pathway not assessed, research needed: …"
- Nothing ranked (e.g. LMR not checked) → **Couldn't check**: the evaluator's `unranked` reason.
- Best ranked option No-go → **Flag**.
- Best option Go or Marginal → Done, showing the `pathwayLines` best line. Marginal reasons already appear as unconfirmed items under `full.unconfirmed`.
- **New To resolve item** `pathway:assessment` for the three open cases, so the inbox and gate agree. This is the only change to the To resolve count: some sites gain one item.

The overview's "To resolve" box ends with "To unlock Prior to offer: N items" (from the gate), as the decision asks.

## Step view (`/sites/[id]/full/[step]`)

- **Steps:** `pathway` → `site` → `product` → `sales` → `costs` → `finance` (Finance and review). The existing `?tab=` links redirect to `/full/<step>` (`legacyTabHref` extended), and `fullHref` builds the new paths.
- **Breadcrumb:** Sites › site › Full feasibility › step.
- **Summary bar** (sticky): verdict, profit, margin, max offer. It updates live from the in-browser preview the workspace already runs (`edit.ts`).
- **Left rail:** a tick when the step has no open items, else the open count (To resolve items grouped by `field` → step). Every step is clickable. On a phone it becomes a "Step 2 of 6" selector.
- **Back / "Save and next"** at the bottom. "Save and next" saves the tab through the existing actions, then goes to the next step. The last step shows "Review gate".
- **Pathway step:**
  - the pathway switch (Dual occupancy; "Semi-detached (Torrens) · coming soon" until P4; Townhouses for townhouse sites);
  - the evaluator's options in ranked order, one row each: label, state word, RLV (unconfirmed), and binding tests as one line. Expanding a row shows the tests table (reusing `pathways-panel.tsx` from the Research page), unlocks and assumptions;
  - nothing is adopted or stored (P4).
- **Rows:** the A2 step pages keep today's form rows (`id="field-…"` kept) inside the new frame. The one-row-per-value restyle with expandable source and Confirmed rows goes step by step, starting with Site and planning. Product, Costs and Finance keep their forms if time runs short; I'll say which at review.
- **Quick screen** gets the same summary bar and "Move to Full feasibility" (gate), but no rail.

## Prior to offer (placeholder until Package C)

`/sites/[id]/prior` shows:
- the stage, and a note that the checklist comes in Package C;
- the decision doc's checklist as To do rows (read-only);
- the best option's `checks` from the evaluator as "To check before an offer";
- "Move to Offer made" with no gate yet (Package C adds it).

## Tests

- **Unit:** `gates.ts` (every item each way, waivers, not-waivable items, townhouses, each pathway case), routes and redirects, step mapping of To resolve fields, stage ↔ mode, the new To resolve item, and the waiver parse (reason length, unknown key).
- **Staging (`test:db`):**
  - forward move refused with an open item and allowed with a waiver;
  - `full.result` can't be waived (by the app, and by the DB constraint through the API);
  - moving back always works; Viewers and other Analysts can't move or waive (also with a forged role);
  - audit entries for status and waivers; the version-token conflict.
- **Page tests:** tracker per role, gate panel, step routes and old links, Pathway step with ranked options, Prior to offer page. `test:e2e`: 0 skipped.
- **Unchanged:** benchmarks, the reference comparison, the pinned duplex hashes and the pathway benchmarks all pass unchanged.
- **Phone check at 375 px with screenshots:** tracker, gate panel, step selector, Pathway step, Prior to offer.

## Docs at the end

`data-model.md` (status, `gate_waivers`), `changelog.md`, `CLAUDE.md` (routes, gates, migration status), and the decision doc's "As built" note.

## Not in A2

- Adopting a pathway and writing variations (P4).
- The Sites pipeline (A3).
- The Prior to offer checklist, the s10.7 upload and its gate (Package C).
- Storing `lots` and `streetLots` (P4, schema approval needed).
