# Package D4: easements and services (BYDA) — plan

Status: **approved by the owner and built** (27 Dec 2026), with the two answers in §11. Branch `package-d4-services`. Preview checked; migration on staging and production.

## 1. What is wrong now
- The item "Easements / Sydney Water sewer or stormwater assets" can already be marked Clear, or allowed for without a quote. But an allowance then stays in To resolve as "firm up the allowance (quote/report)", and only a quote or report closes it. 10 Cary Street (production: 2 months, Approval) is in that state. It blocks no gate.
- "Accept, check later" isn't offered on checklist items.
- "Needs review" counts as reviewed in the verdict, so it can't stand in for check later.

## 2. The item
On Site and planning, and in a new section on Prior to offer, "Services and easements" (`#services`):
- **Lodge a BYDA enquiry** (https://www.byda.com.au, `SourceLink`, new tab). Hint: "Use the site's address and Lot/DP, and choose the planning/design enquiry, not excavation. Upload every file you get back."
- Four choices, no quote needed:

| Choice | Stored as | Effect |
| --- | --- | --- |
| Clear / complies | `Clear / complies` | closed |
| Asset present – allow for it | Issue, `allow`: note, cost and/or months, phase | in the figures, closed; "Firm up later" shown on the row |
| Asset present – deal-breaker | Issue, `stop` | No-go, as now |
| Accept, check later | no status, plus a `check_later` entry | in the Check later panel; Marginal at best; a ticked offer condition |

- An unfirmed allowance on **any** checklist item (§11) leaves To resolve for the Check later list. It stays an automatic offer-pack condition, and a quote or report can still firm it up.
- Check later is stored with no status because the engine then counts the item as not reviewed, which gives Marginal with no engine change.
- One cost, one time and one phase for the item, as now. Several assets share it; the note lists them.

## 3. Upload and reading
- New document kind `byda`. Choose or drop several files; each is checked as now, and one bad file doesn't stop the rest. File limit per site 20 → 40.
- "Read all" reads each file whole as its own run, two at a time (to pick pages, read a file by itself), each with its own reservation and settlement. A failure affects only that file. Closing the page leaves files not yet started as "Not read yet".
- **Higher resolution:** Claude sees a PDF page at 1,568 visual tokens at most; an image can have 4,784 (long edge 2,576 px). Pages with little text (the plans) are also rendered to PNG on the server and sent as images. Needs one new dependency, `@hyzyla/pdfium` 3.0.1 (PDFium as WebAssembly, MIT). At most 20 rendered pages per read.
- Own prompt (`d4.1`), own format, Opus 5.5 as for other documents, output limit 6,000 tokens.
- Each asset: owner, type, position (in the site / along a boundary / in the street / nearby), which boundary, size or class as printed, whether labelled trunk or major, page, short quote (at most 200 characters). Each file also gives the plan date, the property, and whether the owner says it has no assets there.
- **Never a measured distance.** Claude's positions on a plan are approximate. A distance is kept only when it is printed on the page and in the quote.
- **Privacy:** the format has no field for people. Lines naming an enquirer, contact or caller, phones, emails, and enquiry, job, sequence and customer numbers are stripped on the server too. Asset owners' business names are kept. The upload hint says to leave out the cover page. File names are never kept.
- A file for another property, or none named, must be confirmed before anything is applied, as in C1.

## 4. What findings pre-fill
| Finding | Starts as |
| --- | --- |
| Sewer, water or stormwater main in the site or along a boundary | Allow for it, Approval (Sydney Water Tap in / building over or next to assets). Switch to Construction for an adjustment |
| Trunk or major main, transmission cable or high-pressure gas main in the site | Needs review, until a cost is given or deal-breaker is chosen |
| Other gas, power or telecom asset in the site | Allow for it, Construction |
| Asset in the street or nearby only | Information |
| Owner says no assets, or none shown | Information; never clears the item by itself |

- Costs and months come from **Default allowances** in Admin → Settings (§11), else start blank; never for a trunk or major asset. An allowance with no figures stays "Needs review", as in C1.
- "Trunk or major" only when the plan's own label or legend says so. No pipe-size threshold without the owner's figure.
- An existing Issue keeps its choice and the finding is added to its note. A finding against an item already marked Clear must be decided.
- Accept and Undo per row, with before and after figures, as in D1.

## 5. One place for services and easements
"Services and easements" lists, with page and quote: BYDA assets by owner, the contract's sewer diagram, and easements and restrictions from the title, deposited plan and 88B. Each says where it came from and whether it's been reviewed. Uploading the contract stays in Documents. Once every BYDA file is reviewed, "Dial Before You Dig" (shown as "Before You Dig (BYDA)", key unchanged) is offered as done. Viewers see the item, not the readings.

## 6. Council checks
- `priorChecks` in a rule pack may carry `byda: "pole"`. Randwick's Ausgrid pole check gets it; its wording doesn't change, so saved offer conditions keep their keys. Of the packs' current checks it's the only one a BYDA plan can help with.
- The reading suggests: "Pole shown on the same side, 11 m printed" (Yes), "Pole shown, no distance printed" (a person decides) or "No pole shown", which never means there is none.
- A person answers Yes, No or Not known, with source and date. No closes the check and its condition. Yes offers an allowance for undergrounding the feed.

## 7. Migration `20261227220000_d4_services`
- `site_documents.kind` gains `byda`; the file limit goes to 40.
- `sites.facts` gains `services` (the council pole answer only: the assets stay in the readings, which Viewers can't read).
- No row changes. Staging dry run (27 Dec 2026): this migration only.

## 8. Existing sites
Read on 27 Dec 2026, read-only: 7 staging and 4 production sites. **Calculated** with the old and new code on the same data after the build:
- No verdict, margin, max offer, RLV or request hash moves. No `ENGINE_VERSION` bump, recalculation or backfill.
- 10 Cary Street (production): To resolve 5 → 3; its easements and acid sulfate soils allowances move to Check later (0 → 2). Still No-go at a 1.7% margin.
- 10 Cary Street (staging): 3 → 2; acid sulfate soils moves (Check later 2 → 3).
- No other site's count moves, and no gate's open items change on any site. 4 Morrow Street and 43 Prince Edward Avenue (both projects) stay "Needs review". The rest stay not checked.
- Tuga (Randwick, both): the pole check becomes answerable.
- `LIST_VERSION` 8: list values show "—" until a site is next opened or saved.

## 9. Costs (estimates at US$1 = A$1.55; the free token count sets the real reserve)
| Read | Expected | Reserved |
| --- | --- | --- |
| 3 plan pages | A$0.20 | A$0.70 |
| 10 pages, 2 of them plans | A$0.31 | A$1.00 |
| Whole enquiry, 6 files | A$1.20–1.90 | about A$2 at once (two files) |

Paid live check (`live:document -- --confirm-spend --byda`): three made-up files (Sydney Water, Ausgrid, gas) with a made-up enquirer. Expected A$0.50–0.60, hard stop A$3. Run only after a separate go-ahead.

## 10. Tests and order
1. Item choices, check later and To resolve. 2. Migration, multi-upload, reading. 3. Findings, Undo, the combined section. 4. Council check. 5. Before and after on every site, live check (on approval), docs, preview.

Unit tests for each rule and default; replayed answers only; personal-detail tests; anchors and gate links for the new states; staging tests for upload, reading and roles.

## 11. The owner's answers (27 Dec 2026)
1. "Allowed for = closed" applies to **every** checklist allowance, not only services. Firming it up moves to the Check later list and the offer pack's conditions.
2. No hard-coded figures. "Default allowances" in Admin → Settings (organisation-wide, editable: item type, description, cost, months, phase) pre-fill an "allow for it" choice. With no default, the item stays Needs review until figures are entered.
3. The PDF-to-image package is approved. The migration goes to staging only until the preview passes.
