# Decision: UX principles and site stages (12 Dec 2026)

Mock-ups: Callum's "JACulator UX mock-ups" design canvas, with 4 screens: site page, Sites pipeline, prior to offer, and the step view.

## UX principles (Callum's preference)
1. **Easy to step forward and back:** you always know which step you're on, what's done and what's next.
   - A stage tracker on every site.
   - A step rail inside each stage.
   - Back / "Save and next" buttons.
2. **Clean and concise:** one line per item, showing the value plus a status word (Confirmed, Unconfirmed, Differs, Gap, Couldn't check, Flag). Explanations go in ⓘ tooltips or expanded rows, not paragraphs.
3. **Expand only when needed:** sources, notes and editing open in the row.
- **No portfolio dashboards:** the focus is the individual project.

## Site page (overview)
- **Summary card first:** verdict, profit, margin on cost, max offer (RLV at target), equity IRR.
- **Pathway switch** (Semi-detached (Torrens) / Dual occupancy), with a side-by-side comparison table (floor area, title outcome, verdict).
- **Top 3 risks** with severity words (HIGH / MEDIUM / LOW), and the **next 3 actions** as buttons.
- **Detail sections collapsed** to one-line summaries: Planning and controls, Product, Sales, Costs, Finance and programme, Research.
- **"To resolve" inbox**, grouped:
  - differences (research changes to review);
  - unconfirmed values;
  - flags;
  - not on the map / couldn't check;
  - possible duplicates.

  Each item has a one-line reason and a button to it. It ends with what's needed to unlock the next stage. Its count shows on the Sites list.

## Step view (working a stage)
- Breadcrumb: Sites › site › stage.
- A slim summary bar (verdict, profit, margin, max offer) stays visible and updates live as inputs change.
- A left step rail. Full feasibility = Pathway → Site and planning → Product → Sales → Costs → Finance and review. It shows ticks for done steps and open counts; every step is clickable.
- Each step lists one row per value: label, value, status word, chevron. Expanding a row shows the source chip(s), the reasoning, edit controls and the Confirmed checkbox.
- Back / "Save and next" at the bottom. On a phone, the rail collapses to a "Step 2 of 6" selector.

## Stages and gates
Each stage has a gate: the required items must be done, or waived with a reason, to move on. The user can always go back.
1. **Quick screen**
2. **Full feasibility** (the steps above)
3. **Prior to offer (due diligence):** a checklist with status (Done / To review / Flag / To do / Waived + reason) and "what it gave the feaso":
   - s10.7 upload, read as the authority;
   - the vendor's contract (title, DP, 88B instrument, sewer diagram);
   - contributions (council plan or Inner West defaults);
   - street lot survey;
   - precedents in the street;
   - lender terms;
   - quotes (demolition with a hazmat allowance, build);
   - pre-DA notes;
   - the DA reports likely needed.
   - **Output: an offer pack** with max offer, walk-away price, recommended conditions and a risk register.
4. **Offer**, then Acquired / Not proceeding.

## Sites list
A pipeline: stage filter chips with counts; a table with site (name, suburb, area), pathway, stage, verdict, margin, max offer and To resolve count; "+ New site". Wide table scrolls on a phone.

## Look
Keep the current JAC colours: cream ground, dark olive header, Jost type. Verdict pills: GO (green), MARGINAL (amber), NO-GO (red), NO VERDICT (outline). Touch targets ≥ 44 px.

## As built (Package A2, 15 Dec 2026)
- Stages and gates as above. The gate items are in `docs/plans/package-a2-stages.md`; the pathway engine added "Pathway assessed" to the Full feasibility gate.
- The price override in place of 3 confirmed sales is recorded as that item's waiver, with a reason.
- Prior to offer has no gate yet: Package C adds it, with the checklist and the offer pack.
- The step view is built: rail, summary bar, Back / "Save and next", and a "Step n of 6" selector on a phone. The rows inside each step are still the existing forms. The one-row-per-value restyle (expandable source, reasoning and Confirmed) is still to do.
- After preview: one navigation. The stage tracker in the site header replaces the A1 site menu (Overview and Research are small header links), and inside a stage only its own navigation shows. A move with nothing open takes one click; the gate opens only to show what blocks it.

## As built (Package A2b, 18 Dec 2026)
- Site and planning is one row per value: label, value, status word, chevron; the row opens (native `<details>`) for the source, reasoning, edit controls and Confirmed. Rows start closed; "Go to it" opens them.
- The status word comes only from To resolve, so the row, the rail, the step list and the gate agree. Plain assumptions show no word unless something is open.
- Product, Sales, Costs and Finance and review followed the same pattern after the owner's preview of Site and planning.
- Possible duplicate sales show side by side on the Sales step with "Same sale – merge" and "Not a duplicate – keep both" (remembered for the pair).

## As built (Package A3, 20 Dec 2026)
- The Sites list is the pipeline above, with two additions: the council or rule pack, and last updated. Phones and tablets get cards instead of a scrolling table.
- Not proceeding is the archive: a reason is required, and one click restores the site to the stage it came from with no gate, listing what came up meanwhile.
- Viewers see "—" for the To resolve count and for a recommended pathway, because they can't read research (owner's decision).
