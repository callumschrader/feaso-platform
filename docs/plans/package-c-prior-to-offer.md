# Package C: Prior to offer (plan, 20 Dec 2026)

**Phases and the C1 build approved by the owner 20 Dec 2026**, with the decisions below. Follows `docs/decisions/ux-principles-and-stages.md` and `docs/design/mockups/PriorToOffer.dc.html`.

## Phases

Each has its own branch, preview and approval.

| Phase | Delivers |
| --- | --- |
| **C1** | Stale-list refresh; document upload, reading, review and apply; the s10.7 and contract rows on Prior to offer |
| **C2a: money** | Contributions from the council plan, quotes, lender terms; a quote or report firms up an allowance. New `quotes` table |
| **C2b: site evidence** | Street lot survey, precedents, flood and overland flow. New `precedents` table; `sites.facts` gains `streetLots`, `proposedLots` |
| **C3** | Gate into Offer made; offer pack: max offer, walk-away price, conditions (unfirmed allowances and open due diligence), risk register, PDF. `reports` gains a kind and a private bucket |

## Owner's decisions

1. **Files** open only for the site's owner and Admins. Analysts on a shared site see the findings and applied values, not the files. Viewers see neither.
2. **Opus 5.5 at medium effort.** One live check (about A$5, both models) once C1 is built, only with the owner's go-ahead.
3. **Retention:** files on sites Not proceeding for 90 days are listed in Admin → Sites for manual removal. Nothing is deleted automatically.
4. **Storage usage line** on the Admin page: MB used of the 1 GB plan, with a warning at 80%. Checked 20 Dec 2026: the 1 GB is for the whole Supabase organisation (production, staging and any other project together), so the line counts this project only and says so.
5. **Anthropic's retention of API requests:** confirmed by the owner, 20 Dec 2026. Standard commercial API policy: inputs and outputs deleted within 30 days, not used for training. The Files API isn't used.
6. **Walk-away price (C3, to confirm then):** likely the land price at the minimum acceptable margin (e.g. 15%), beside the max offer at the target margin (20%).

## C1

### 1. Stale list values
- A stale count or recommendation shows "—" ("Open the site to refresh"), replacing "Count out of date". The list never runs the engine.
- Opening a site as someone who can edit it saves a fresh list block; saving already does. The verdict, margin and max offer are never touched by opening.
- The refresh must finish before the page's version token is made, or the next save is refused as a conflict. It must not run on a link prefetch.
- `recalc:results -- --list-only` becomes optional.

### 2. Storage and access
Migration `20261220100000_site_documents`: see `docs/data-model.md`. The browser uploads straight to Supabase through a one-time link (Vercel limits requests to 4.5 MB). Files open through a 60-second link, and each opening is audited.

Limits: PDF to 20 MB, PNG/JPG to 7 MB, 100 pages per read, 20 files per site, no password-protected PDFs. The server checks the file's contents. Deleting a site deletes its files first; if that fails the site stays.

### 3. Reading
- One upload can hold several documents. **Authority follows the part read, not the upload:** s10.7 → `s10.7`; deposited plan, survey, title and 88B → `plan`; sewer diagram → a finding only, never a measurement.
- Every fact has a page and a short quote. What isn't mentioned is "Not stated", never clear. Old units are converted in code.
- A Lot/DP or address that doesn't match the site blocks Apply until a person confirms the property.
- No tools in the call. Files go inline, never through the Files API. A free token count sizes the reservation (about A$2 to A$5), settled at actual cost under the existing cap.
- **Personal details:** no fields for names, contacts, solicitors, price or deposit; emails, phone numbers and ABNs are stripped from quotes; the original file name isn't kept; the user can choose which pages to read.

### 4. Review and apply
- **Reading never changes the site.** The review shows Same / Differs / New / Checklist, with the verdict, margin, max offer and recommended pathway before and after. Nothing is written until Apply.
- Same → Confirmed, with the document as its source. A plan's area within 1%, or frontage within 0.1 m, counts as Same, and the plan's figure is used.
- Applied values keep their authority, so later lookups can't override them. Applied s10.7 findings feed the pathway tests.
- **Checklist:** the default severity is offered with cost and months to fill in. An "allow for it" left blank is saved as "Needs review", because an incomplete allowance counts as a deal-breaker. A person's existing Issue keeps its choice and figures; the finding is added to the note.

### 5. Prior to offer page
The s10.7 and contract rows go live. Other rows stay "To do", and there's no gate until C3. Unreviewed findings are To resolve items.

### Existing sites
No verdict, margin, max offer, request hash, engine version or To resolve count changes. A site changes only when someone applies a document.
