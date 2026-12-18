# Package A2b: one row per value on the Full feasibility steps (plan, approved 18 Dec 2026)

Branch `package-a2b-rows`. Follows `docs/decisions/ux-principles-and-stages.md` and the StepView mock-up (`docs/design/mockups/StepView.dc.html`).

**No change to what's saved or calculated.** Each form keeps its state and `build()` logic and saves through the same `saveTabAction` / `SiteEdit`. No engine change, no migration, no `ENGINE_VERSION` bump, no recalculation; the duplex request-hash pins don't move. Summary bar, rail, "To close out", save bar, stage tracker and gates are unchanged. Quick screen, Pathway step and Research page are out of scope.

## The row
- `ValueRow` (`src/app/(app)/sites/[id]/value-row.tsx`, next to `live-stage.tsx` because it reads the live To resolve items): label, value, status word, chevron, in a 44 px line that wraps on a phone. Opening it shows sources, reasoning, edit controls and the Confirmed box. Viewers get the same row without controls.
- **Status word:** one word, from the live `toResolve` items for the row's fields only (`src/lib/sites/rows.ts`: `rowItems`, `rowStatus`), in the order Flag › Differs › Couldn't check › Gap › Duplicate? › Unconfirmed; else Confirmed on a ticked confirmable row; else none. A standards test shows its own result (`testWord`: Complies, Fails, Check, Unconfirmed, Fails: variation sought). A "changed" tag shows while an edit is unsaved; the collapsed value shows the draft.
- **Reasoning:** existing text only (hints, FSR options and pathway line, site-fact details, variation notes).
- **Anchors:** rows carry `data-row` and the existing ids, so "Go to it" and `#field-…` open the row (`reveal()` opens `<details>` parents and now focuses the first field). Rows carry `data-own-status`, so `RowFlags` adds no pill on top. Items whose place is another page (a difference on the Research page) show inside the row with "Go to it".

## Owner decisions (18 Dec 2026)
1. Native `<details>` rows (an inline disclosure, not a `Menu` dropdown).
2. No status word on plain assumptions (costs, finance, product) unless To resolve has an item for it.
3. All rows start closed; "Go to it" opens them.
4. Site and planning first, pushed for preview; the owner reviews desktop and phone before Product, Sales, Costs, Finance and review.

## Order (one commit per step)
1. **Site and planning** (done, for preview): Site (name, address, council, Lot/DP, zone, approval pathway, permissibility, site area, frontage), Site facts, Development standards (+ proposed GFA and height), Standards test (Seek / Clear variation inside the row), the three checklist groups.
2. Product: selectors as rows; "What the product sets" read-only rows.
3. Sales: one row per sale (address, price, word), every field inside; stats and exit rows; Viewers get rows instead of the table and cards.
4. Costs: four groups of rows; the duty note in the duty row.
5. Finance and review: programme rows with Total holding "Use the standard split"; finance rows; target margin read-only. Results unchanged.

## Tests
`rows.test.ts`; page tests check the frontage row by `</details>` (word in the line, source inside, no checkbox for the Viewer), `data-own-status` and `#field-minFront` on a `<details>` row. Phone check at 375 px by the owner.
