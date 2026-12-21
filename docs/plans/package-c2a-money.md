# Package C2a: money (plan approved by the owner 21 Dec 2026)

Branch `package-c2a`. Part of `package-c-prior-to-offer.md`.

Adds four things to Prior to offer: itemised contributions, quotes, lender terms, and firming up an allowance. They work like C1: upload, read, review, see the feasibility before and after, then Apply. **The engine doesn't change**: everything lands in inputs it already has.

## 1. Data model

Migration `20261221090000_prior_to_offer_money`:

| Change | Holds |
| --- | --- |
| `site_documents.kind` | Adds `quote`, `term_sheet`, `report` |
| **New `quotes`** | Scope (demolition, build, allowance), amount as stated, GST basis, amount ex GST, floor area, lines, inclusions, exclusions, issue and expiry dates, the checklist item it supports, status, and what applying replaced (for Undo) |
| `lender_terms` (exists, unused by the app) | Adds the document, fees, dates, what each limit is a percentage of, and the Undo record. `scenarios.lender_terms_id` (exists) says which one is in use |
| `scenarios.contributions` | The items behind the one contributions figure, each with source and date |
| Audit log | Quote and term sheet contents are left out of a deleted row's copy |

The database allows one applied demolition quote, one applied build quote, and one applied quote or report per allowance.

| Who | Files | Quotes, terms | Contributions |
| --- | --- | --- | --- |
| Admin (2FA), site's owner | Open, upload, delete | Read and change | Read and change |
| Analyst on a shared site | No | Read | Read |
| Viewer | No | No | Read |

Viewers already see a site's cost inputs, so they see an applied quote's resulting cost, but not the quote.

## 2. What Apply changes

Example for every case: a duplex bought at $1.65m, 2 × 180 m² at $3,400/m², selling at $2.4m each, 15 months, target 20%. The figures come from the real engine.

| Applied alone | Total cost | Margin | Max offer |
| --- | --- | --- | --- |
| **Before** | $3,735,803 | 17.39% | $1,573,851 |
| Contributions $33,000 → $30,833 | $3,733,482 | 17.47% | $1,576,030 |
| Demolition $45,000 → $38,500, plus a $15,000 hazmat allowance | $3,743,916 | 17.14% | $1,566,233 |
| Build quote $1,595,000 inc GST | $3,811,451 | 15.06% | $1,502,826 |
| Term sheet | $3,777,624 | 16.10% | $1,536,173 |
| **All four** | $3,859,782 | 13.62% (No-go) | $1,460,098 |

The last row shows why the before and after matters: each item alone leaves the quick verdict at Marginal, but together they make it No-go.

### Contributions
- "Use council items" fills the list from the rule pack: s7.11 and HPC for Canterbury-Bankstown and Inner West; the s7.12 levy on building cost and HPC for Randwick. Each line can be edited and has a source and a date checked. The total goes into the existing contributions input.
- Costs change the Randwick levy. If it moves by $100 or more after the list is saved, To resolve says so; it never rewrites itself.
- Adopting a pathway still writes the pack's figure. If that replaces an itemised list, the preview shows it and the list can be put back.
- Refundable bonds (tree, security) are a note, not a cost.
- **HPC finding:** the [HPC Order 2024](https://planning.nsw.gov.au/sites/default/files/2026-09/epaa-housing-and-productivity-contribution-order-2024.pdf) (cl 12–13, Sch 1 definitions) has two Greater Sydney rates. A duplex or semi pair replacing one house, where one consent covers the building and the subdivision, counts as **one** new medium-density dwelling. Published rates: $10,812 at [1 January 2026](https://www.planningportal.nsw.gov.au/development-and-assessment/contributions/housing-and-productivity-contribution), and $10,833 from 1 July 2026 (search extract of the department's FAQ, to be read in full before use). Land subdivided without that building pays the lot rate, about $13,000. Our packs use $13,000, so they look about $2,200 high for the usual case.

### Quotes
- **GST:** costs are ex GST. A quote that says "inc GST" is divided by 1.1. If it doesn't say, a person must choose before Apply.
- **Demolition:** replaces the demolition input. The $45,000 default includes asbestos, so if the quote excludes it the review asks for a hazmat allowance. That becomes an "allow for it" on "Building, pest and asbestos inspection", in Construction, with its own "firm up" item. If hazmat is included, no allowance is added.
- **Build:** there is no lump-sum build input, so the rate is set to make the build lines equal the quote. A person ticks what it includes (external works, extras, preliminaries, home warranty); those inputs go to zero. In the example, entering only the rate would count external works and preliminaries twice: cost $191,800 too high and margin 9.55% instead of 15.06%.
- Contingency is never removed. Home warranty and long service levy stay unless ticked as included.
- **If the model moves later** (floor area, product or rate changes), To resolve says the model no longer matches the quote, with both figures.
- **Expiry:** an expired quote stays in the figures and gets a To resolve item. The same goes for a term sheet.
- Exclusions are listed in the review, so a person can check that each is covered elsewhere.

### Lender terms
The engine's debt share is a percentage of costs before finance. A lender's limits are not: LVR is on end value, LCR usually includes interest and fees, and the facility has a dollar limit. The review works out the largest share whose loan, with interest and fees, fits **every** limit, and says which one binds.

Example: LCR 75%, LVR 65%, limit $2.5m, 9.25%, 1.5% establishment, 1% a year line fee, $8,000 other fees.

| | Before | After |
| --- | --- | --- |
| Debt share of costs | 70% | 63.8% (facility limit binds) |
| Rate | 8.5% | 9.25% |
| Interest and fees | $197,162 | $238,984 |
| **Your equity** | $1,061,592 | **$1,280,988** |

- Equity is shown beside the usual figures, as it's often the largest change. Copying 75% straight across would overstate the loan by about $396,000.
- All fees become one dollar amount, written to the existing fee input as a percentage of the debt.
- A rate quoted as a margin over a benchmark can't be applied until a person enters the all-in rate.
- To resolve flags a programme longer than the loan term, and costs that later push the loan over a limit. Pre-sales and other conditions are listed for the offer pack (C3).
- The share is worked out at today's price, so max offer assumes the same share at other prices.

### Firming up an allowance
Any quote or report can be linked to one open allowance. The review offers four choices:
1. **Use this figure:** replaces the cost and months.
2. **The estimate stands:** the report supports it.
3. **No longer needed:** marks the item Clear.
4. **Deal-breaker:** with a reason.

The first two tick "Quote or report received", which clears the To resolve item through the existing rule. Example: hazmat $15,000 → $22,000 takes the margin from 17.14% to 16.92%. A line in a demolition quote can firm the hazmat allowance, but the same dollars can't be counted in both places.

### Undo
Each Apply keeps what it replaced. Undo puts it back, except anything edited since. Applying a second quote of the same kind replaces the first, and Undo returns to the original values.

## 3. Personal details
- The format has no field for a name, business, ABN, licence, contact, address of the business or bank detail, and Claude is told to leave them out. Code then strips ABNs, ACNs, emails, phones, titled names, "… Pty Ltd" names, and BSB and account numbers.
- A business name with no "Pty Ltd" can't be caught for certain by code. The review shows all kept text, and it can be edited before Apply.
- **The lender's name is kept** on a term sheet (a business; owner's decision 3). Individuals (broker, bank officer) are stripped: names, emails, phone numbers.
- The original file still holds everything: owner and Admins only, as in C1, deletable with the figures kept.

## 4. Costs per read
Same model and cap as C1 (Opus 5.5, medium effort). The first two rows are scaled from C1's live check; the report row is an estimate.

| Document | Likely cost | Reserved first |
| --- | --- | --- |
| Quote, 3–5 pages | A$0.08–0.10 | A$1.20–1.30 |
| Term sheet, 5–10 pages | A$0.10–0.20 | A$1.30–1.40 |
| Report, about 40 pages | about A$0.45 | about A$1.90 |

Contributions, figures entered by hand, previews, Apply and Undo cost nothing. One paid check on made-up documents would come after the build, only with the owner's go-ahead.

## 5. Existing sites
- **Nothing moves** until someone applies something: verdicts, margins, max offers, To resolve counts and request hashes stay the same. No recalculation or backfill.
- No `ENGINE_VERSION` or `LIST_VERSION` change. The new To resolve rules need data no site has yet. Benchmarks and pinned hashes must pass unchanged.
- Sites still on defaults show "To do" on Prior to offer, not new To resolve items. No gate changes (C3).
- The migration changes no existing row. It goes to production before the code is merged.

## 6. Build order and tests
1. Migration to staging, types, access tests.
2. Contributions.
3. Quotes and firm-up, by hand first, then reading.
4. Lender terms, by hand first, then reading.
5. Prior to offer rows, To resolve items, docs, page tests, preview.

Tests: every calculation; GST and double-counting cases; each lender limit binding in turn; Undo alone and with an adopted pathway; replayed Claude answers with made-up names that must not come back; access for each role; an untouched site's request byte for byte the same. The examples above become a worked example for the owner's sign-off.

To keep a failed save safe, the quote or term sheet is marked applied first, then the inputs are written. If the second step fails, the page shows the mismatch and offers Apply again, and Undo still works.

## 7. Owner's decisions (21 Dec 2026)
1. **Hazmat** is a checklist allowance (no contingency), firmed up by a hazmat survey or removal quote.
2. **HPC (revised 21 Dec 2026):** the list's default follows the pathway: the lot rate ($13,000) for any Torrens subdivision, the medium-density rate ($10,833) only for a dual occupancy without subdivision; the other rate is one click away, VERIFY. (First decision: the lower medium-density rate for every site.) Originally: the itemised contributions list offers the lower medium-density rate now. The packs change separately, once the figure is confirmed against the department's document. That check also covers whether a CDC with a later Torrens subdivision (two consents) pays the per-lot subdivision rate instead, so the HPC may differ by pathway.
3. **The lender's name is kept** on term sheets, and (21 Dec 2026) **the contractor's business name on quotes** (builder, demolisher). Individuals' names, emails and phone numbers (broker, bank officer, estimator), ABNs, licence and bank numbers are still stripped.
4. **An expired quote stays in the figures with a flag.** C3: the offer pack lists expired quotes to refresh.

## 8. Built (21 Dec 2026)
- Pure and unit-tested: `src/lib/sites/contributions.ts`, `quotes.ts`, `lender.ts` (`money.test.ts`, against §2's worked example), `src/lib/documents/money.ts` (`money.test.ts`, made-up answers in `test-documents.ts`).
- Saves: `src/lib/sites/money-run.ts` (tested against staging in `tests/db/money.test.ts`). Screens: `prior/money.tsx`, `prior/money-sections.tsx`, `prior/[runId]/money-review.tsx`; page tests in `tests/db/pages.test.ts`.
- **For C3:** the offer pack lists expired quotes and term sheets to refresh (`quoteFlags` / `termsFlags` kind `expired`), and the term sheet's pre-sale, equity and other conditions.
