# Package C3: the offer pack (24 Dec 2026)

**Approved by the owner 24 Dec 2026, with one change (§11).** Last phase of `package-c-prior-to-offer.md`. Branch `package-c3`.

## 1. Gate: Prior to offer → Offer made

Every item can be resolved on Prior to offer or earlier (gate rule, 24 Dec 2026).

| Item | Done when | Waivable |
| --- | --- | --- |
| `offer.result` | the max offer and walk-away price calculate | **No** |
| `offer.verdict` | the full verdict isn't No-go and nothing is a deal-breaker. A ticked condition never counts | Yes, with a reason; the waiver covers only what was open when it was given |
| `offer.certificate` | an s10.7 has been read and applied | Yes |
| `offer.contract` | the vendor's contract has been read and applied | Yes |
| `offer.readings` | no document reading waits for review | Yes |
| `offer.contributions` | itemised, and equal to the feasibility's figure | Yes |
| `offer.terms` | lender terms applied, in date, within the term and limits | Yes |
| `offer.demolition` | a demolition quote applied and in date; done when there's no demolition cost | Yes |
| `offer.build` | a build quote applied and in date | Yes |
| `offer.streetLots` | survey saved. Only where the adopted pathway has lot-pattern tests | Yes |
| `offer.flood` | the council's flood mapping is answered (`floodLines`) | Yes |
| `offer.openItems` | every other open item is resolved, or is a saved, ticked condition (never a deal-breaker) | Yes |
| `offer.pack` | a pack is saved and still matches the site | Yes |

- Unfirmed allowances never block (owner, 20 Dec 2026). They become conditions.
- Precedents, pre-DA notes and DA reports don't block. The untracked "To do" lists on Prior to offer become suggested conditions.
- No new To resolve items, so counts don't move and `LIST_VERSION` stays 3.
- A move from an earlier stage straight to Offer made passes this gate too. Offer made → Acquired has none.

## 2. Max offer and walk-away price

- Max offer = land price at the target margin. Walk-away = land price at the minimum margin. Both use the engine's existing `residualLandValue` with `target` swapped; duty is recalculated at each price. No engine change.
- Both margins are editable per site, in 0.5 steps; the minimum can't exceed the target. Shown side by side with the price entered: **price, margin, profit, equity, total cost, equity IRR**.
- **These margins affect the offer pack only.** The verdict, the header's max offer and the Sites list keep the organisation's target. When the two targets differ, the page says so.
- **Equity against a lender's limit:** the model keeps the debt share fixed, so at a higher price the loan can pass the lender's limit and equity reads too low. The page then shows the extra equity needed.
- If no price reaches the margin, it says so instead of showing $0.

Staging today, read-only (organisation target there is **18%**, not 20%):

| Site | Price entered | Max offer now (18%) | At 20%: price / profit / equity | At 15%: price / profit / equity |
| --- | --- | --- | --- | --- |
| 10 Cary Street | $2,400,000 | $3,048,270 | $2,957,840 / $1,153,621 / $1,725,447 | $3,190,243 / $905,589 / $1,803,906 |
| 4 Morrow Street | $2,750,000 | $2,878,657 | $2,796,616 / $1,029,858 / $1,455,654 | $3,007,468 / $808,476 / $1,522,389 |
| 43 Prince Edward Avenue | $2,100,000 | $2,202,519 | $2,137,800 / $812,421 / $1,148,760 | $2,304,133 / $637,780 / $1,201,405 |
| Neville | $2,150,000 | $2,819,813 | $2,729,669 / $1,148,260 / $1,621,186 | $2,961,338 / $901,385 / $1,694,510 |
| Tuga | $5,617,000 | $6,962,565 | $6,803,740 / $2,024,117 / $2,840,083 | $7,211,920 / $1,588,932 / $2,971,108 |

"Home" has no purchase price, so nothing calculates. Production wasn't read.

## 3. Recommended conditions

Generated on read from the site, each with a stable key, a source line and an "Include in offer" tick:

| From | Condition |
| --- | --- |
| Unfirmed allowance | Due diligence: a quote or report for the item |
| Checklist item at Needs review, or not looked at | Due diligence: satisfactory result |
| Expired quote or term sheet | Finance or due diligence: renewed before exchange |
| Term sheet pre-sale, equity and other conditions | Subject to finance on those terms |
| Unread or unreviewed document, or no certificate or contract | Purchaser's review of the document |
| Unconfirmed site area, frontage or proposed lots | Survey confirming the figure |
| s10.7 and title findings (easements, covenants, restrictions, sewer) | Advice on the named restriction |
| Council flood mapping not answered | Council flood certificate |
| Pathway and council checks, variations sought | Planning advice, pre-DA meeting |

- Edits, ticks and conditions you add are kept. A generated condition disappears when its source is resolved; one you edited stays, marked "Source resolved".
- Ticked by default: everything above except "not looked at" checklist items.
- These are commercial prompts, not contract drafting. The PDF says to have a solicitor word them.

## 4. Risk register

One line each: severity, risk, what it does to the figures, mitigation (suggested, editable). Ranked HIGH, MEDIUM, LOW, then by dollar effect.

- **Deal-breakers** HIGH. **Allowances** MEDIUM until firm, with cost and months.
- **Flood** by hazard: floodway or H5–H6 HIGH, H3–H4 MEDIUM, H1–H2 LOW, council mapping unanswered MEDIUM.
- **Title:** each applied finding on title, MEDIUM.
- **Approval time:** the pathway's modelled months against the site's; MEDIUM when the site allows less or a variation is sought. Shows the effect of 3 more months.
- **Price evidence:** confirmed sales in the price, any override, and the margin if prices fall 5%. HIGH with none, MEDIUM under 3.
- The overview's top 3 risks stay as they are.

## 5. PDF

- "Save offer pack" freezes a version: page 1 summary (prices, verdict, pathway, key figures), then conditions, risk register, key assumptions and sources. Older versions stay openable. A pack shows "Out of date" once the site changes.
- Made on the server with `pdf-lib` (already installed) in Helvetica. Matching the app's Jost font needs another package. ≥, →, ≈ and − aren't in Helvetica's set, so they're replaced.
- Marked **"Internal: contains the walk-away price"** on every page. "Copy conditions" gives the ticked conditions as text for an agent, with no figures.
- **Access:** PDFs open for Admins (2FA) and the site's owner, through a 60-second link, audited first. Analysts on a shared site see the page, not the PDF. Viewers see neither.
- **Personal details:** no user names, sale addresses (count, dates and median only), document quotes or file names. Emails, phones and titled names are stripped from typed notes. A plain typed name can't be detected reliably, so all typed text is shown for checking before saving.

## 6. Data model

Migration `20261224100000_c3_offer_pack` (applied to staging and production 24 Dec 2026, production with the owner's approval).

| Change | Detail |
| --- | --- |
| New `site_offers` | one row per site once edited: `target_margin_pct`, `min_margin_pct` (null = default), `conditions`, `risks`. Admins and Analysts who can read the site read it; Admins and the owner write; Viewers get nothing. Audited |
| `reports` | gains `kind` (`report`, `offer_pack`) and `created_by`. Packs are never published or linked, and their snapshot is locked |
| New private bucket `site-reports` | PDF only, 5 MB, no overwriting |
| `sites.gate_waivers` | accepts the 12 waivable `offer.*` keys |
| `audit_trim` | also leaves out `risks` |

A separate table, not `sites` columns: Viewers can read `sites`, and a new column there would make every saved list value stale.

Deleting a site removes its packs' PDFs first, as with documents.

## 7. Existing sites

- No verdict, margin, max offer, request hash, benchmark, `ENGINE_VERSION`, `LIST_VERSION` or To resolve count changes. No recalculation or backfill. `reports` is empty on staging.
- **What does change:** sites at Prior to offer (Neville, on staging) now meet a gate before Offer made. Sites already at Offer made or Acquired stay there.

## 8. Paid calls

None. Everything is worked out from saved data; no Claude call and no live check.

## 9. Build order and tests

1. Migration on staging, types, RLS tests (Viewer, shared Analyst, forged role, cross-organisation, storage).
2. Pure and tested: offer prices, conditions, risk register. Prices checked against an independent worked example.
3. The gate, with cases in `test-gate-links.ts` and `anchors.test.tsx` for each pack, no pack and townhouses.
4. Offer pack section on Prior to offer; PDF, storage, delete.
5. Before and after on staging, docs, preview. Then production with your approval.

## 10. Decisions for the owner

1. **Which target?** Default to the organisation's target (18% on staging) or a fixed 20%? Recommended: the organisation's, so the pack and the site header agree; set it to 20% in Admin → Settings if that's your target, which recalculates every site.
2. **Per-site margins affect the offer pack only**, not the verdict (today's rule is that the target is never per site). Recommended: yes.
3. **Open items carried as ticked conditions count as done** at the gate. Recommended: yes. (Changed by the owner: not deal-breakers, §11.)
4. **Sale addresses left out of the PDF.** Recommended: yes.
5. **Helvetica, not Jost.** Recommended: Helvetica, no new package.

## 11. Approved (24 Dec 2026)

Decisions 1, 2, 4 and 5 as recommended. **Decision 3, changed by the owner:** a ticked condition counts as done at the gate **except for deal-breakers**. Those still need an explicit waiver with a reason, even when a matching condition is ticked, so a No-go is never cleared silently.

Production's organisation target is already 20%; the owner sets staging to 20% in Admin → Settings.

## 12. As built

- **Rows with their own gate item** (certificate, contract, readings, contributions, terms, quotes, street lots, flood) need doing or waiving, as in the table in §1. A ticked condition doesn't clear them; it clears items under "Other open items" only.
- **A `offer.verdict` waiver records what it covers** (`covers`: the deal-breakers, a prohibited use, or the margin). Any new one reopens the item.
- Ticks count once saved, so the gate never reads an unsaved page.
- Condition wording never states our allowances or the lender's figures, because it's copied to agents. Those show beside it as the source.
- A Viewer's page gets nothing of the pack, including the gate's items.
- Worked example: `docs/worked-examples/offer-prices.mjs` (signed off by the owner 24 Dec 2026; `offer.test.ts` checks against it).
- Before and after on staging (24 Dec 2026, read-only): the figures in §2 are unchanged; all verdicts and stored max offers identical.
