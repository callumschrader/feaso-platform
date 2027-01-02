# Feasibility Platform — Requirements (v1)

Owner: Callum (personal ownership)
Status: Issued for construction (IFC) — 29 Nov 2026
Region: NSW, Australia. Currency AUD. All figures ex-GST unless stated.

## 1. Purpose

A web platform for a small team (up to 4 users) to screen and assess residential development sites in NSW. A user enters an address. The platform:

1. Looks up the planning controls.
2. Researches the site and recent comparable sales.
3. Runs a quick screen (go / review / no-go).
4. Promotes the site to a full feasibility with reports the team can share.

It replaces the current single-page tool (`/docs/reference/duplex-feasibility.html`) and must reproduce its results exactly (see `benchmarks.json`).

## 2. Scope

### In scope for v1
- Development types: **Duplex (dual occupancy)** and **Townhouses / terraces (3+ dwellings, multi dwelling housing)**.
- Quick screen and full feasibility for each type.
- One-click research: NSW Planning Portal controls, then Claude API research (web search), then sales evidence.
- Sales evidence from manual entry, pasted text, CSV, and a pluggable adapter for the Domain API (sold search only, trial).
- Lender term sheet upload and extraction.
- Scenarios per site and side-by-side comparison.
- Reports: PDF, DOCX and XLSX export; publish to the organisation; expiring read-only share link.
- Users, roles, organisations, invite-only access.
- Monthly spend cap on API usage.

### Out of scope for v1 (design must allow adding later without rework)
- Class 2 apartments, industrial, self-storage. The engine is modular per development type.
- Paid data sources other than Domain.
- Mobile app. The web app must still be usable on a phone for reading.

## 3. Users and roles

| Role | Can do |
| --- | --- |
| Admin | Everything an Analyst can do, plus invite and remove users, set roles, edit organisation defaults (rates, margins, programme, finance), view API spend and set the cap, and manage data-provider keys |
| Analyst | Create sites, run research, edit scenarios, upload documents, export, publish |
| Viewer | Read the sites shared with them, and published reports, only |

- Invite-only. No public sign-up.
- Login by email and password, plus magic link. Two-factor authentication required for Admins, optional for Analysts and Viewers.
- At launch: 1 organisation (owner Callum), 4 users.

## 4. Functional requirements

### 4.1 Dashboard
- Lists my sites and the organisation's published sites.
- Columns: name, address, development type, status, verdict, profit, margin on cost, last updated, owner.
- Filters by status and development type. Search by address.
- Pipeline statuses: Screening → Full feasibility → Offer made → Acquired → Not proceeding.

### 4.2 New site
- Address input with autocomplete (NSW addresses).
- Choose a development type (Duplex or Townhouses).
- Free planning lookup when the site is created. Research is run later, from Full feasibility (owner, 2 Jan 2027).
- Creates the site in **Quick screen** mode with organisation defaults.

### 4.3 Research (one click)
Runs in the order below. Each step's result is stored and shown with its sources. See `research-brief.md`.

1. **Geocode and planning lookup:** NSW Planning Portal map services for lot/DP, zoning, FSR, height of building, minimum lot size, heritage, and hazard layers where available. Populates the site's control fields.
2. **Claude research:** LEP clauses for the development type, DCP controls, the low and mid-rise housing area check, constraints, listing details (price guide, land area, frontage), comparable sales, and gaps.
3. **Sales evidence:** results from the Domain adapter (when enabled) plus Claude-found sales, merged and de-duplicated by address.

Requirements:
- Shows progress per step. A failure in one step doesn't lose the others.
- Every research run records who ran it, when, the model used, the number of searches, the cost, and the raw output.
- A run is refused once the monthly spend cap is reached, with a clear message.
- Planning values found by research are suggestions: the user accepts each value or edits it. Accepted values show their source.

### 4.4 Quick screen
- Inputs:
  - address
  - purchase price
  - expected sale price per dwelling (or the median of the sales on file)
  - site area
  - frontage
  - permissibility (Permitted / Prohibited / Check)
  - finish level (Standard / Premium / Luxury)
  - bedrooms per dwelling
  - programme in months, default 15, split 3 / 10 / 2
  - for townhouses only, the number of dwellings
- Outputs:
  - verdict
  - profit before tax
  - margin on cost against target
  - equity IRR
  - residual land value at target margin, and headroom or overrun against the purchase price
  - break-even sale price per dwelling
  - equity required
  - pass/fail checks
  - collapsible assumptions table
- **Move to full analysis** keeps all inputs. **Back to quick screen** is always available.
- Only one view (quick or full) is visible at a time. Another site's figures must never appear (defect found in the current tool on 29 Nov 2026).

### 4.5 Full feasibility (tabs)
1. **Research:** findings, planning notes, sales notes, gaps, sources.
2. **Site & planning:** site fields, development standards, auto standards test, constraints / DCP / due-diligence checklist (status dropdown + notes).
3. **Product:** type-specific selectors. Changing a selector updates the build rate, GFA (capped at FSR), subdivision cost and extras.
4. **Sales:** comparable sales table (address, date, price, land, GFA, beds, adjustment %, adjusted $/m²), median and $/m² statistics, paste-to-extract, CSV import, exit strategy, selling costs.
5. **Costs:** acquisition, consultants and authorities, construction, holding.
6. **Finance:** programme, debt share, rate, fees, target margin, lender-terms upload and extraction with **Apply to model**.

A persistent results panel shows:
- verdict, profit, margins, project and equity IRR, RLV, break-even
- gross revenue, TDC, equity, return on equity
- cost breakdown bar, 5×5 sensitivity grid, cost detail, items still to resolve
- the income-tax note

### 4.6 Scenarios
- A site has one or more scenarios: development type, product, exit, and its own inputs.
- Duplicate a scenario. Compare 2–4 scenarios side by side: profit, margin on cost, margin on revenue, IRR, equity, programme, flags.

### 4.7 Lender terms
- Upload a PDF, image or text file. Claude extracts the lender, facility limit, LCR, LVR, interest rate, establishment fee, line fee, term, presales, equity requirement and conditions.
- The user reviews the extracted terms, then applies them to the scenario.
- Stored on the site or organisation so they can be reused.

### 4.8 Reports and publishing
- PDF and DOCX report in this order:
  1. cover
  2. verdict
  3. site & planning
  4. product
  5. sales evidence
  6. costs and programme
  7. finance
  8. sensitivity
  9. assumptions and gaps
  10. sources and disclaimer
- XLSX export of inputs, results and a monthly cash flow.
- **Publish** makes a site visible to the organisation and saves a frozen report version.
- Read-only public link for one report version, with an expiry (default 14 days). Licensed sales data is hidden from public links unless the licence allows it.

### 4.9 Admin
- Users (invite, role, remove).
- Organisation defaults: build rates by type and finish, contingency, prelims, programme, finance, target margin, duty table version.
- API spend this month against the cap, plus a research-run log.
- Data-provider settings (Domain key on or off).

## 5. Non-functional requirements
- **Security:**
  - Row-level security on every table; users see only their organisation's data.
  - API keys are server-side only.
  - Audit log of create, edit, publish, export and delete.
- **Data residency:** Supabase in Sydney (ap-southeast-2). Hosting on Vercel, preferring the Sydney region (syd1) for server functions.
- **Accuracy:** the calculation engine is pure TypeScript with unit tests. `benchmarks.json` must pass to $1 / 0.0001.
- **Performance:** quick screen recalculates in under 100 ms on input. Research completes in under 3 minutes.
- **Cost control:**
  - Monthly budget of $300 in total across all services.
  - API spend cap set in the app (default $100 a month for Claude) and in the Anthropic Console.
  - Domain results cached per site.
- **Branding:** JAC Projects. Cream #F3EBDD background, olive #313D2A, tan #9C8462 accent, Jost font.
- **Accessibility:** keyboard navigation, visible focus, 44 px touch targets, readable on a phone.
- **Backups:** daily database backups, with one restore tested before go-live.

## 6. Disclaimers shown in the app and reports
- Results are before income tax. A build-to-sell entity usually pays income tax on trading profit, with no CGT discount. Get accounting advice.
- Not financial or legal advice. Planning information must be confirmed with a s10.7 certificate and council.
- Sales data sources and dates are listed.

## 7. Acceptance (hold points)
- ITP 3: cross-organisation isolation test; Viewer can't edit; no secrets in the browser; existing sites imported.
- ITP 4: `benchmarks.json` passes; townhouse module checked against one hand calculation (signed off 6 Dec 2026; `benchmarks-townhouses.json`).
- ITP 5: research on 5 test addresses returns the correct zoning, FSR and height, with working source links.
- ITP 6: the report format is signed off by the team.
- ITP 7: full test suite, security review, spend cap, user trial, backup restore, and the one-view-at-a-time screen test.
