# Changelog

## State rules from 1 February 2027 (2 Jan 2027, branch `package-state-rules-recheck`)

Plan in `docs/plans/package-state-rules-recheck.md`; the clauses in `docs/research/state-rules-2027-02-01.md` and `docs/research/inner-west-dcp-2026.md`. Migration `20270102083703_application_lodgement_and_certificates` (allows three more site facts, and one more key on the adoption record). Applied to staging (2 Jan 2027, with the owner's approval); not yet to production. No engine change, recalculation or backfill.
- **Rules by lodgement date.** An application keeps the rules of the day it was lodged. "Application lodged on" (Pathway step) also takes a planned day, to test a CDC on February's rules now.
- **"May qualify: needs a variation certificate"** for a CDC on a 12 to 15 m lot, or up to 9 m high. Never ranked or recommended; adopting needs a tick that the council may refuse; Marginal at best until the council's answer is recorded. A deemed approval is recorded by a person, never assumed.
- **Flood control lots:** a CDC is a No-go where the land is in one of cl 3B.5's five categories, and Unconfirmed on other flood land, until certified.
- **Each dwelling's width** (cl 3B.13(4)) is now tested, with the rule from before and after 1 February.
- **Housing SEPP:** the full list of councils whose flood planning land is excluded (23, was 8; only that land, not the whole council area), Schedule 12's three stations, and Schedule 11's own 59 stations (the other 40 are measured from the Town Centres Map).
- **Inner West:** private open space and lot pattern from the DCP in force since 1 January 2027. The street's own lots replace the precedent sizes, and can only hold an option at Marginal. A DA lodged earlier keeps the old rules.
- **Inner West lot sizes:** the LEP comes first. Any miss of a mapped minimum is a No-go for it, with the Area 1 exception (200 m² and 7 m) tested.
- **New Torrens lots that aren't settled:** no option that makes them is ranked where no rule gives the lots a figure, or the Lot Size Map couldn't be read. It can still be adopted with a reason, and its verdict is then Marginal at best. Dual occupancy on one title isn't held; it's shown for information and has never been ranked.
- **"No recommendation yet",** with the reason and what would resolve it, while the option worth the most is held. The next one isn't promoted; those that pass are still listed.
- **Evidence for the new lots** (Pathway step): pre-DA advice, a planner's advice or comparable approved lots, with a day and a note. The option can then be ranked and stays Marginal. It's for those lots only. Kept in `sites.field_meta.checks`, so no migration.
- **A width that looks wrong** is flagged: a depth under 20 m or over 80 m (150 m for townhouses), or a frontage more than 20% from the map's. Nothing side by side is ranked until it's corrected, or confirmed from a deposited plan or survey.
- **Private open space:** a new lot under 8 m wide shows a merit assessment (s 2.4 C6), never a pass.
- **Practical width for each new lot** (the app's own rule, not a planning control; owner, 2 Jan 2027): under 4 m is a No-go, "Too narrow to build", and recorded evidence can't clear it; 4 m to under 5 m is Marginal with a warning. It adds to every stricter planning rule. Unconfirmed while the width is unconfirmed or flagged. Thresholds: `src/lib/pathways/build-width.ts`.
- `LIST_VERSION` 13. Request hashes, saved results and the pathway benchmark are unchanged.

## Site tabs, Continue and the research banner (2 Jan 2027, PR #51)

Merged and live. All 12 preview checks (one a real research run) and the production checks passed.

Plan, and the help guide's text for both tabs, in `docs/plans/package-site-tabs-research.md`. No migration, recalculation, backfill or `LIST_VERSION` change; the engine, verdicts and gates are unchanged.
- **Overview and Research are proper tabs,** with the active one filled, a badge each (items to resolve; Not run, Running, Done or Re-run suggested) and a line on what each is for.
- **Sites open on Overview,** with "Continue: <stage → step>" to where the site is up to.
- **Run research** is off New site. From Full feasibility a banner offers it, with about what it costs and a note near or at the person's limit; then one line with the date and "Re-run". The Research tab has an early button before that.
- **A re-run is suggested,** with its reason, when the address or product has changed, it's over 3 months old, or half of it failed. Each run now records the product it searched for.
- **Fixed:** a failed or refused re-run hid the last good research and its differences, and put "Research done" back to open. The good run now stays. A site this already happened to shows its research again, but "Research done" stays open until it's run again or waived. Checked on production after the merge: there were none.
- **Fixed:** unsaved changes. Research won't start over them, a page never reloads itself when a run finishes, and the tabs and stage links ask before leaving them.
- **Tests:** 3,197 unit tests. The full staging suite ran once: 506 of 507. The failure was a test that found a site by its old stage link; fixed, and its group passed on the same build. Checked in a real browser at 360, 390 and 1280 px as the owner, a view-only Analyst and a Viewer, which found "Re-run" landing in the middle of the results instead of at the button (fixed).

## Optional two-factor (1 Jan 2027, branch `package-optional-2fa`)

Plan, preview steps and the last-resort recovery in `docs/plans/package-optional-2fa.md`. Migration `20270101094120_optional_two_factor`: staging and production (1 Jan 2027, both with the owner's approval; production types and both functions identical to staging's). No recalculation or backfill.
- **Analysts and Viewers can turn 2FA on and off** in Account settings (`/account`, which replaces "Password" in the header). Admins still must have it. Once on, each new sign-in asks for a code, and the database gives nothing without it.
- **A banner on Sites** suggests it until it's on or "Not now" is pressed.
- **Admin → Users:** everyone's 2FA status, and "Reset 2FA" for a lost phone. It asks for the Admin's own code, signs the person out everywhere, removes their authenticator and is audited.
- **An email** when 2FA is turned on, turned off or reset (production only).
- **Signing in from a link** lands on that page after the code, not on Sites.
- **Signed out elsewhere:** a browser whose session has ended goes to sign-in at its next page. Every page now checks the session with Supabase, which the plan had only for sessions without a code: one given a code before a reset would otherwise have stayed in for up to an hour.
- New authenticator entries are called "JACulator".
- **Tests:** 3,166 unit tests, and 505 of 505 on staging in one run.

## Email delivery (merged and live 1 Jan 2027)

Plan and the owner's set-up steps in `docs/plans/package-email-delivery.md`. No migration, recalculation or backfill. Staging stays on Supabase's built-in email.
- **Invites and sign-in links by email,** switched on with `NEXT_PUBLIC_EMAIL_LINKS`. A sign-in link opens in any browser, as resets do. The form's answer no longer hints whether an account exists: a second request within a minute used to be refused, but only for real accounts.
- **"Your sign-in email has changed"** goes to the old address by itself, from the server through Resend, and is recorded. If it can't be sent, the Admin gets the ready-to-send email as before. Someone who never signed in isn't emailed: their old address may be a typo.
- **An Admin with no name** is "An Admin" in that notice, not their email address.
- **Tests can't email anyone.**
- **Set up on production** (owner, 1 Jan 2027): ImprovMX forwarding, Resend with its new CNAME records, and Supabase's custom SMTP. The first test was delivered but went to Outlook's Junk, though every sign-in check passed: most likely the new domain. The templates and the notice were reworded, with a footer saying what JACulator is (plan §7). Emails now come from `support@jaculator.au`, so replies arrive.
- **A test sale dated 1 January 2027,** there to check that future sales are refused, stopped being in the future. It's now 2099. Test data only.
- **Tests:** 3,146 unit tests. Staging: 497 of 497, in parts. The PC slept during the full run (464 passed), so the two interrupted files were run again on the same build.

## Custom domain: jaculator.au (31 Dec 2026, branch `package-custom-domain`)

Switch-over list, tests and undo in `docs/plans/package-custom-domain.md`. No migration, recalculation or backfill. The app already took its address from `NEXT_PUBLIC_SITE_URL`, so the move is settings in Vercel and Supabase; staging, previews and localhost are unchanged.
- **Live** (owner, 31 Dec 2026): all 9 live tests passed. `feaso-platform.vercel.app` redirects to the new address (307), so links already sent still work. On 7 Jan 2027 it becomes a 308 and the two old Redirect URLs come off Supabase.
- **Found in testing, not fixed:** an Admin who signs in from a link to a page lands on Sites after 2FA, not on that page. In `CLAUDE.md` → Open items.
- **Search engines** are asked not to list any page of the app.
- Example addresses in tests and docs are the new one.
- **Tests:** 3,137 unit tests and 496 of 496 on staging, in one run.

## Reset links that open in any browser (30 Dec 2026, branch `package-feedback`)

No migration. "Forgot password?" links opened only in the browser that asked. Both kinds of reset email now go through one sender whose link isn't tied to a browser, and `/auth/reset` also takes a token-hash link (`docs/email-templates.md`), used only when the person presses Continue. The template is in staging and production (owner, 30 Dec 2026). Invite links already worked in any browser.

## Editing members and Admin-sent resets (30 Dec 2026, branch `package-feedback`)

No migration.
- **Admin → Users → Edit:** a member's name and email. An email change asks for the Admin's 2FA code again; the member's password, 2FA and open sessions stay. Not your own email, and not one already in use. The Admin gets a ready-to-send notice for the old address.
- **Send password reset** for each member who has signed in, with a confirm step and a one-minute wait between emails. "Sent", or "Couldn't send — see Logs → Auth in Supabase."
- **Audit:** every name, email and role change, old to new, and every reset sent or failed.

## Sharing, view-only sites and password reset (30 Dec 2026, branch `package-feedback`)

Migration `20261230120000_site_shares`: staging and production (30 Dec 2026, both with the owner's approval; production types identical to staging's). No recalculation or backfill.
- **Who sees a site:** Analysts see their own and those shared with them; Viewers only those shared with them; Admins all. Sites shared with the whole organisation start unshared. New site no longer asks.
- **Share** in the site header, for Admins and the site's creator: a named person, Can view or Can edit.
- **View only:** a line at the top of every page of a site someone can't change, naming its creator. Archived sites are view only for everyone until restored; their files and offer packs still open.
- **"Created by"** in the site header and the Sites list.
- **Forgot password?** on the sign-in page. The answer never says whether the account exists or the email went; a failed send shows to Admins on Users. Admins still need their 2FA code. Other devices are signed out.

## In-app feedback, and a spending limit per person (30 Dec 2026, branch `package-feedback`)

Plan in `docs/plans/package-feedback.md`. Migrations `20261230090000_feedback` and `20261230100000_user_spend_limits`: staging and production (30 Dec 2026, both with the owner's approval; production types identical to staging's). No `ENGINE_VERSION` or `LIST_VERSION` change, no recalculation or backfill.
- **Feedback button** in the header of every signed-in page and on the Password page. The form opens over the page, so unsaved changes stay. It shows what's captured (page, site, stage, step, version, browser, screen) before sending. Anything after `?` in the address is dropped.
- **Screenshots** are redrawn in the browser, which removes hidden data such as a photo's location, and checked again on the server. The text is saved first.
- **My feedback:** status and replies, with a badge for a reply not yet read. An item can be deleted while it's New.
- **Admin → Feedback:** filters, status, one reply, a link back to the page, and a count of New in the Admin menu.
- **Monthly limit per person:** A$20 for each Analyst, changed for everyone on Settings or for one person on Users. Anyone under their limit can start a paid call, so the last one can go over; the organisation's budget stays strict. Admins have no limit unless one is set. Analysts see "near" or "reached", never figures.
- **"Trouble signing in? Email …"** on the sign-in, invite, two-factor and no-access pages. Set on Admin → Settings; hidden while blank.
- **Fixed in testing:** a second try at a screenshot could be checked against the first file, from storage's cache.
- **Tests:** 3,120 unit tests. The full staging suite ran once: 474 of 476. The two failures (the form's file picker in every page's HTML; a wrong expectation in a new test) were fixed, and the feedback, page and browser tests passed on the rebuilt app. The browser check also found the reply badge not always clearing: a read reply is now marked by its own time, never the server's clock.

## A draft held up by its contributions plans (29 Dec 2026, branch `d5d-bayside-blockers`)

The first real council draft (Bayside) couldn't be published. No migration, `ENGINE_VERSION` change, recalculation or backfill; request hashes and benchmarks unchanged. `LIST_VERSION` 10: sites show "—" on the Sites list until next opened or saved.
- **Only real failures hold a draft:** the rules failing their checks, an open exception a site is tested on, permissibility open, or no test address at all. The rest is listed under "For information".
- **The app decides what each contributions plan is,** and shows why with the plan's own words. A s7.12 (s94A) plan is set aside where a s7.11 (s94) plan covers the same land; so are a superseded plan and a register uploaded by mistake. A precinct plan becomes a different plan for part of its suburbs. Each can be changed.
- **One test address per council.** Map areas without one are listed as optional.
- **A plan expected but not uploaded** is judged the same way, so deleting one no longer changes the answer. Where it may apply, its sites show their contributions as unconfirmed: Marginal at best, can be checked later, and only the Offer made gate waits.
- **Fixed:** a plan's table of rates (by bedrooms, by precinct) would have been added up, about $600,000 for one dwelling. The dearest rate that applies is used, held to the plan's cap.

## Package D5d: publish a council's rules (29 Dec 2026, branch `package-d5d-publish`)

Plan in `docs/plans/package-d5d-publish.md`. Migration `20261229090000_d5_publish_draft`: staging and production (29 Dec 2026, both with the owner's approval; production types identical to staging's). `LIST_VERSION` 9: sites show "—" on the Sites list until next opened or saved. No `ENGINE_VERSION` change, recalculation or backfill.
- **Before and after:** a ready draft shows what changes on each site: at once, and only if someone looks up again and accepts everything. Sites gaining rules for the first time come first.
- **Publish:** one click, from today or a later day. Refused, with reasons, if the rules fail the built-in packs' checks or anything shown has moved. The version keeps each rule's page and quote, and the draft becomes its read-only record.
- **Rule packs in use** (Admin → Councils): each council's versions, with go back, cancel a scheduled one, withdraw and download. Each shows the before and after first and adds a new version; none is edited or deleted.
- **Contributions by area:** a site takes its plan from its suburb. Where the plan's map decides, To resolve asks a person, the dearer plan is used until then and says so, and only the Offer made gate waits.
- **A plan the rules don't hold** (such as Randwick's K2K) shows as "different plan, not in this pack" with its link. A draft can't be published until each such plan has its land or a reason it has no bearing.
- **After the first preview** (owner, 29 Dec 2026):
  - A plan the rules don't hold can cover "only part of these suburbs" (ticked to begin with): a site there is asked to check the plan's map. Unticked, every site there is taken to be under it. A version saved before the question was added is asked about, never assumed.
  - Its suburbs are checked against the State's list, so a misspelling is refused.
  - An update can correct a plan's land without reading any document.
  - Drafts lists only drafts someone is working on: not published ones, nor one that only holds a check for updates.
  - **Preview passed** (owner, 29 Dec 2026, `b83aa7e`).
- **Slow suburb service** (found in testing after the preview): each lookup also asks the State which suburb a site is in, and kept retrying for up to a minute if it didn't answer. Now two short tries, then the lookup carries on without it.
- **Staging tests** get 90 seconds each instead of 30: some make 400 requests, and the connection has slow patches. What they check is unchanged. 453 of 453 in one clean run.
- **The pack now says something else:** To resolve names a control that differs from the rules in force. Not for a value set by an adopted pathway or an s10.7, or a difference already rejected.
- **Check for updates:** due 12 months after the start date. Values turn Unconfirmed only if a newer LEP or DCP is found. Works for the built-in council packs too. The State packs still turn Unconfirmed on 1 Feb 2027.
- **An update** lists the current pack's known gaps, each with "Answered now".
- **Old and new code compared** (read only): all 7 staging and 5 production sites identical apart from the list version, also with stored copies of the built-in packs.
- **Not tested live:** the new "Check for updates" prompt (d5d.1). Its first real use will be the test.

## Package D5c: add or update a council (28 Dec 2026, branch `package-d5c-council-drafts`)

Plan in `docs/plans/package-d5-council-onboarding.md`. Admin → Councils, for Admins with 2FA. Nothing can be published yet (D5d), and no site, verdict or saved result changes. Migration `20261228120000_d5_council_drafts`: staging and production (28 Dec 2026, both with the owner's approval; production types identical to staging's, as for the two later migrations below). No `ENGINE_VERSION` or `LIST_VERSION` change, no recalculation.
- **Drafts:** a new council, or an update of a council that has a pack. Saved as they go, and several can be open. The LEP's name and the map area labels come from the free planning lookup at a test address, never typed.
- **Find the documents** (new council): one Claude web search returns a checklist of what to download (LEP, DCP and its chapters, contributions plan), with links, dates, and a warning if a plan is being replaced. A link the search never saw is left out. No rule comes from it. The most it should cost is shown first and held against the month's budget.
- **Upload:** several PDFs at once, to a private bucket. The document's own text (free) suggests the pages to read; the Admin confirms or changes them, sees the page count and cost, then reads. One read at a time for each draft.
- **Review, exceptions only.** Acting on one is the check (owner, 28 Dec 2026): Accept, Edit and Dismiss as a false alarm (with a reason) all make the rule Confirmed, with the reviewer's name and date in its source. Reject leaves it out, and needs a reason only if it replaces a rule in the current pack. Each can be undone. Something new about a rule opens it again.
- **An accepted condition stays with its rule:** Confirmed, but shown for information. Clearing the condition with Edit makes sites tested on it.
- **Updates** show what's changed, added, removed, and in the current pack but not found (keep or remove). A rule nobody looked for is carried over unchanged.
- **Ready to publish:** counts of confirmed rules and open exceptions, and what's still to do.
- **Spend:** a new kind, "Council documents", under the same monthly cap and in the usage report.
- **Paid check** (28 Dec 2026, with the owner's go-ahead): A$1.26. A made-up LEP, DCP and contributions plan: A$0.30, 11 of 11 facts right, two correct tables flagged for a person by the row check. One search, for Bayside: A$0.96, all six kinds of document found and two replacements flagged. It showed long section lists being cut short: fixed.
- **After the paid check** (owner, 28 Dec 2026):
  - Council documents can be up to 50 MB (`20261228160000_d5_council_file_size`, staging and production, 28 Dec 2026); files on a site stay at 20 MB. Bayside's 605-page, 34.9 MB DCP opens and suggests its pages.
  - The row check reads "1 or 2 bedrooms" and "Up to and including $100,000". Planted errors: none of the 1,102 on the Randwick and Canterbury readings would be published, the same as before; levies are now planted too, and all are flagged.
  - **Contributions areas:** a council with several contributions plans lists each one's suburbs and plan. The draft isn't ready while a plan has no area, an area has no plan or test address, or two plans are kept for the same land.
  - A plan the search found being replaced shows at Ready to publish and is kept with the rules as a gap.
- **Simpler flow after the first preview** (owner, 28 Dec 2026: "the app decides, I review exceptions"). Migration `20261228200000_d5_council_read_all`, staging and production, 28 Dec 2026:
  - **One upload box:** drop every file at once. The app works out each one's type (now also Technical specification), name and version from its text, or from the file's name when the cover is a picture, and says which. A person can correct it.
  - **Read all:** one button and one total, likely and at most, for every document. Up to three batches run at once, and never past the approved maximum. If the page is closed, batches under way finish and "Continue reading" does the rest with no new approval. "Read every page" has its own cost.
  - **The pages chosen, and why,** are in a closed panel, "What the app decided", where they can be changed.
  - **Areas are answered by the app,** with the clause and page: whether the rules differ by area, and which contributions plan covers which suburbs (checked against the State's suburb list). Doubts are asked about; a plan that's needed but not uploaded is flagged, with its link when the search found one.
  - **Every section can be minimised,** remembered for each draft in the browser.
  - **Errors name the cause:** the failure in the preview was the Anthropic Console's spending limit, not the PDF. The app now tells a limit, a busy service and a bad file apart.
  - **Preview passed** (owner, 28 Dec 2026) with Randwick's DCP C1 and B7 and its s7.12 plan: A$2.53 for 101 pages (estimate A$3.00, at most A$9.70). It quoted the K2K and Bundock Street exclusions and listed both plans as needed but not uploaded.

## Inner West: old Marrickville DCP rules unconfirmed (27 Dec 2026, branch `iw-dcp-superseded`)

Approved by the owner 27 Dec 2026 as an interim change. The new Inner West DCP takes effect on 1 Jan 2027; applications lodged before then stay under the old one. No migration, no `ENGINE_VERSION` or `LIST_VERSION` bump, no recalculation.
- **Three rules** in the Inner West pack (version 3) come from Marrickville DCP 2011: the street lot pattern for area and for frontage (both were Confirmed) and private open space (already Unconfirmed). All are now Unconfirmed, with the note "Superseded by the Inner West DCP from 1 Jan 2027; DAs lodged before then are still assessed under the old DCP." The pack has no Leichhardt or Ashfield DCP rules.
- **Before and after** (read-only, 7 staging and 5 production sites): no verdict, margin, max offer, RLV, ranking or To resolve count moves. A semi-detached DA there was already Marginal at best. Some of its lot tests read "unconfirmed" where they passed.
- `docs/benchmarks-pathways.json` is unchanged and passes. Inner West sites show "—" on the Sites list until next opened or saved.

## Package D5b: rule packs from the database (27 Dec 2026, branch `package-d5b-pack-versions`)

Plan in `docs/plans/package-d5b-pack-versions.md`. No screens and no visible change: nothing can be published in the app until D5d. No `ENGINE_VERSION` or `LIST_VERSION` change, no recalculation; request hashes and all benchmarks unchanged.
- **A site uses its organisation's published version** of a council's pack where there is one, and the built-in file otherwise. Two organisations never see each other's packs.
- **Checked again on every read:** a stored pack that fails the pack checks, or covers the same land as another, isn't used and is logged. The built-in one stays.
- **Add-only:** withdrawing and rolling back are new versions. A version waits for its start day, in Sydney.
- **The Sites list** shows "—" for a site whose council has a newly published version, until it's next opened.
- **Migration** `20261228090000_d5_rule_pack_versions`: applied to staging and production (27 Dec 2026, both with the owner's approval; production types identical to staging's).
- **Before and after** (live and new code on the same data, read only): all 7 staging sites identical, also with stored copies of the built-in packs.
- **Council reader:** an information-only rule is published with its condition showing; two documents that disagree on a figure are both exceptions. Randwick has 99 Confirmed and 19 exceptions, Canterbury-Bankstown 27 and 11 (free re-check of the saved answers).

## Package D5a: reading a council's documents (27 Dec 2026, branch `package-d5-council-onboarding`)

Plan approved 27 Dec 2026 (`docs/plans/package-d5-council-onboarding.md` §15). Extraction and its test only: no screens, no migration, no change to any site. The paid Randwick and Canterbury-Bankstown test ran on 27 Dec 2026 with the owner's go-ahead: A$3.93, no wrong values, results in `docs/research/council-reader-test/README.md`, accepted by the owner. Two checks were added after it: each figure must be in its own table row, and a table split in two becomes one stepped rule. Rules that pass every check will be published as Confirmed; a person sees only the exceptions.
- **Reading** (`src/lib/councils/`): Claude fills a fixed list of slots (lot sizes, FSR, setbacks, parking and so on) with a value, clause, page and word-for-word quotes. Code decides how each rule is tested, and every rule arrives VERIFY.
- **Free checks on every rule:** the quote is on the page, the value's numbers are in the quote, the figure is in a sensible range, and two answers for the same thing are both kept and flagged. A scanned page can't be checked and says so.
- **Permissibility is worked out twice:** by Claude, and by code from the Land Use Table's own text. If they differ, the answer is "Check".
- **Draft pack:** goes through the same checks as the built-in packs. A rule that applies only under some condition is shown but never tested.
- **Comparison** with the hand-built Randwick and Canterbury-Bankstown Area 2 packs, rule by rule, against the owner's pass mark.
- **Script** `live:council`: free by default (checks files and pages, estimates cost, sends nothing). Saved answers can be compared again for free.
- **Rule packs** can also hold a page number, a standard cl 4.6 can't vary (any miss is No-go) and information-only land provisions. No existing pack uses them.
- Opus 5.6 is priced (same rates as 5.5) and used for council documents only.

## Package D4: easements and services (27 Dec 2026, branch `package-d4-services`)

Plan approved 27 Dec 2026 with two answers from the owner (`docs/plans/package-d4-services.md` §11). No `ENGINE_VERSION` bump, no recalculation or backfill; request hashes and all benchmarks unchanged. `LIST_VERSION` 8: a site's list values show "—" until it's next opened or saved.
- **An allowance closes its checklist item**, on every item. Firming it up (quote or report) moves from To resolve to the Check later list, and stays a condition in the offer pack. It's still a MEDIUM top risk.
- **Allow for it with no figures** is saved as "Needs review", where it was refused before.
- **"Accept, check later" on checklist items** that are blank or need review. The item stays blank, so the verdict is Marginal at best.
- **Default allowances** in Admin → Settings: type, description, cost, months and phase, one per checklist item or kind of service. They pre-fill an "allow for it" choice on the checklist, in document review, on the flood form and for a pole. None are set to begin with, and changing the list never changes a site.
- **Services and easements** on Prior to offer: a link to lodge a BYDA enquiry with a hint, upload of several files at once, "Read all", what the files show beside the contract's sewer diagram, easements and restrictions, and the checklist item they bear on.
- **BYDA readings** (kind `byda`, prompt `d4.1`): each asset's owner, type, position, size as printed, page and quote. Plan pages are also drawn as sharper images (`@hyzyla/pdfium`). A distance is kept only if it's printed. Enquirers, contacts, phones, emails and reference numbers are removed; asset owners' business names stay. A BYDA response never fills the Lot/DP.
- **What they suggest:** a pipe in the site or on its boundary → allow for it, Approval; a cable, gas or telecom asset there → allow for it, Construction; a trunk or major asset in the site → Needs review until a cost or deal-breaker is chosen; anything else is information. Nothing found never clears the item.
- **Before You Dig (BYDA)** is the checklist's new label for "Dial Before You Dig", ticked off once every file is reviewed.
- **Randwick's power pole check** can be answered Yes, No or Not known. The plans suggest; a person answers. No, or Yes with an allowance, settles the check and its offer condition.
- **Before and after** (old and new code on the same data, read-only; 7 staging and 4 production sites): no verdict, margin, max offer, request hash, ranking or gate moves. To resolve falls at 10 Cary Street only: 5 → 3 on production, 3 → 2 on staging.
- **Migration** `20261227220000_d4_services` (document kind `byda`, 40 files per site, `sites.facts` key `services`): applied to staging and production (27 Dec 2026, both with the owner's approval; production types identical to staging's).
- **Live check** `live:document -- --confirm-spend --byda` (three made-up files, stops at A$3) ran on 27 Dec 2026 with the owner's go-ahead: A$0.29 (US$0.184), Opus 5.5, no repair, 14 of 14 facts right, no personal details or reference numbers back. The plans were simple drawings; no real BYDA plan has been read yet. Running it again needs the owner's go-ahead.

## Package D3: planning outputs (27 Dec 2026, branch `package-d3-planning-outputs`)

Plan approved 27 Dec 2026 with the owner's corrections from the Housing SEPP Chapter 6 text (`docs/plans/package-d3-planning-outputs.md` §9). No `ENGINE_VERSION` bump, no recalculation or backfill; pinned request hashes and all benchmark files unchanged. No paid calls. `LIST_VERSION` 7: a site's list values show "—" until it's next opened or saved.
- **Permissibility is worked out, not chosen.** The LEP's Land Use Table from the rule pack, then Housing SEPP s 166 in R2, then an applied s10.7. The row shows the answer, its status, clause and source. The dropdown is gone from the Quick screen and Site and planning; "Override…" needs a reason and shows beside the rules' answer.
- **Excluded land (s 164) is checked first,** from the lookup's maps (six added) and council area. If any applies, only the LEP counts. If some can't be checked, it reads "Permitted via Housing SEPP s 166 – Unconfirmed (exclusions not all checked: …)". Pipelines and Schedule 12 stations have no map we read, so s 166 answers and low and mid-rise options stay Unconfirmed until a person ticks them or an s10.7 says permitted.
- **R2 with no rule pack:** the same answer, Unconfirmed.
- **An s10.7 saying "prohibited"** repeats the LEP, so it doesn't defeat s 166 or make the site a No-go.
- **Unconfirmed permissibility** now holds the verdict at Marginal; it didn't before. No existing site was in that state.
- **Lot sizes:** where the Inner West pack says land off the Lot Size Map has no minimum, the lookup records "No minimum", Confirmed. A blank minimum can be accepted to check later: "Not known – check later", never a number, Marginal at best, and a condition in the offer pack.
- **Low and mid-rise subdivision (s 169):** a battle-axe lot now fails. ss 168 and 169 were already limited to dual occupancies.
- **"Recommendation changed because …"** names the inputs that moved it, found by trying each change alone, with both options' RLVs before and after. The last 10 are on the Pathway step. Options within 2% aren't a change, and slow drift is measured from the last recorded recommendation. An adopted pathway never changes by itself. Viewers don't see it. Existing sites start with a first entry and no reason.
- **Before and after** (calculated, read-only, 6 staging and 4 production sites): no verdict, margin, RLV, ranking or To resolve count moves. 10 Cary Street's low and mid-rise dual occupancy goes from Go to Marginal (both projects).
- **Preview feedback (27 Dec 2026):**
  - **Dead link:** "Go to it" on the pathway item landed nowhere once the options had been evaluated, ranked or not. The id was only in the "not assessed" branch, and `anchors.test.tsx` read the step's source text instead of rendering it. It now renders the real Pathway step and Research page. Prior to offer is still checked by source text.
  - **A missing floor area never blocks ranking.** The price input asks "for a home of about ___ m²", starting at the product's floor area, Unconfirmed until changed or accepted. With no typed price, the sales' floor areas are used.
  - **Step order:** Site and planning → Pathway → Product → Sales → Costs → Finance and review. The ranking reads "Provisional – until sales evidence" until 3 confirmed sales or an appraisal.
  - **Options table:** total and per-dwelling floor area beside each RLV, the largest marked. Still ranked by RLV.
  - **Saved permissibility answers** from before D3, and overrides, show the app's own beside them: "App: Permitted via s 166, unconfirmed – agrees". Nothing is overwritten.
  - **On existing sites** (old and new code on the same data, read-only): no verdict, margin or To resolve count moves. 6 Brook Street (both), 59 Neville and 107 Malakoff Streets (staging) are now ranked. 10 Cary Street (production): its two closest options swap places, still too close to call; the comparison now scales from its own price.
- **Migration** `20261227180000_d3_pathway_history` (`pathway_history`): applied to staging and production (27 Dec 2026, both with the owner's approval; production types identical to staging's).

## Package D2: sale price (27 Dec 2026, branch `package-d2-sale-price`)

Owner's option A (27 Dec 2026): scale for ranking only. No `ENGINE_VERSION` bump, no recalculation or backfill; request hashes and all benchmarks unchanged. `LIST_VERSION` 5: a site's list values show "—" until it's next opened or saved.
- **Adopting never changes the price.** The scaled price is offered as "Assumed, from $X at Y m²" with Use or Keep my price (Keep is the default). Undo keeps the latest typed price. Sites adopted before D2 keep the price written then, and Undo still takes it off.
- **A typed price records** the floor area it's for, the reason, who and when, with up to 10 earlier prices. On the Sales step the floor area and reason are required; the Quick screen asks only for the price.
- **Median-adjusted price:** scaled only from 3 or more sales within 25% of the product's floor area; otherwise the plain median, and it says so. A site uses it only once someone chooses it.
- **Price breakdown**, always shown on the Sales step: price in use, sales and adjustments, median, scaling, floor area, who changed it and earlier prices.
- **Comparing pathways** scales from the typed price at its recorded floor area, else from sales within 25% of the product's floor area, never the default product size. With neither, it shows "Pathway not ranked – enter the floor area your price is for". The table shows the RLV at the assumed price and at the current price where they differ.
- **Sales evidence** closes with 3 confirmed similar-size sales, an appraisal or valuation, or "Accept, check later".
- **Appraisals:** upload on the Sales step, read by Claude under the spend cap (prompt `d2.1`), applied by a person as evidence only. Names, businesses and contacts aren't kept. A total for both dwellings is never divided. Over 3 months old it's flagged, blocking nothing. It must be for a similar size, and the price can't be above it.
- **Too close to call:** options within 2% of the best say so, need no reason to adopt, and raise no "recommendation changed" flag.
- **Before and after** (read-only, 27 Dec 2026; 6 staging and 4 production sites): every request, verdict, margin and RLV identical. What moves is the pathway comparison:
  - Not ranked until the price has a floor area: Tuga (both projects), and 10 Cary Street and Neville on staging, and 43 Prince Edward Avenue (both; its two sales with a floor area, 255 and 235 m², are too far from its 154 m² product to scale from). Adopted pathways stay adopted.
  - 10 Cary Street (production): "Too close to call", so its "recommendation has changed" flag goes.
- **Migration** `20261227140000_d2_sale_price` (`scenarios.sale_price`, `scenarios.appraisal`, document kind `appraisal`): applied to staging and production (27 Dec 2026, both with the owner's approval; production types identical to staging's).
- **Live check:** `live:document -- --confirm-spend --appraisal` ran on 27 Dec 2026 with the owner's go-ahead: A$0.06 (US$0.041), Opus 5.5, no repair, 12 of 13 facts right, all 5 cited figures on their page, no personal details back. The miss was ours: Claude gave "valuer" with its page and quote, and the check dropped it. Fixed, and the saved answer now gives 13 of 13 (not run again). Running it again needs the owner's go-ahead.

## Package D1: flow and confirmations (27 Dec 2026, branch `package-d1-flow`)

From the owner's end-to-end test (`docs/plans/feedback-round-1.md`; plan approved 27 Dec 2026, D1 then D2). No `ENGINE_VERSION` bump, no recalculation or backfill; request hashes and benchmarks unchanged. No paid calls. `LIST_VERSION` 4: a site's list values show "—" until it's next opened or saved.
- **Certificate bug (fixed first):** an s10.7's "no council policy restriction" answer (its question 10) cleared Acid sulfate soils and Aircraft noise even where the Planning Portal maps the land. It now never clears either when the map says otherwise or couldn't be read, in the review, the checklist, the pathway tests and To resolve. A site already cleared that way shows it as Unconfirmed until someone looks. Affected: 10 Cary Street on production (acid sulfate soils); none on staging.
- **Add property:** no separate name. The site is called by its address, and follows a corrected address; an optional nickname can be added on Site and planning.
- **Confirmed on arrival:** the zone, LEP, Lot/DP, Lot Size Map, height and FSR the lookup reads from the Planning Portal and cadastre arrive Confirmed with a dated source. A value already there that agrees is confirmed too; one that differs still waits for a decision. A number stays Unconfirmed where the map flags another clause that may change it (owner, 27 Dec 2026). Site area, frontage, location, site type and hazards stay Unconfirmed, as does anything research proposes.
- **Lot/DP** is read-only with no tick, and says what it's for. It comes from the lookup or an applied document.
- **Source chips** from the lookup open the Planning Portal's or SIX Maps' own viewer, not the raw data. Neither viewer has a link to one property, so the address is searched there.
- **"Accept, check later"** beside every unconfirmed value (To resolve, step lists, the gate, the row): it stops holding the current gate and moves to a Check later panel on every page of the site. The value stays Unconfirmed, so the verdict is Marginal at best. It opens again if the value changes, and becomes a ticked condition in the offer pack. At the Offer made gate it clears like any other item, once its condition is saved ticked; otherwise it needs confirming or waiving. It stays on the list after Offer made. Not for deal-breakers, failed tests, blanks, undecided differences, duplicates, or sales and the price.
- **Near misses** are last on the Sales step, closed and compact, with Add as sale…, Ignore and Restore. An ignored one stays ignored when a later run finds it again.
- **Document review:** Accept or leave out on each row saves at once, with the before and after figures and Undo beside it. Undo puts back what was there, unless the value has been edited since. "Accept all" skips differences and anything needing a cost.
- **Migration** `20261227100000_d1_check_later` (`sites.check_later`, `sites.ignored_near_misses`): applied to staging and production (27 Dec 2026, both with the owner's approval; production types identical to staging's).
- **Tests:** the slow Inner West gate-link test reads each recorded lookup once and renders each site's pages once (about 2 s under load, was 9 s), with a 30 s limit.

## Package C3: the offer pack (24 Dec 2026, branch `package-c3`)

Plan approved 24 Dec 2026 with one change (`docs/plans/package-c3-offer-pack.md` §11). No `ENGINE_VERSION` or `LIST_VERSION` bump, no recalculation or backfill; request hashes, benchmarks, verdicts and To resolve counts unchanged. No paid calls.
- **Offer pack** on Prior to offer: the max offer (land price at the target margin, by default the organisation's) and the walk-away price (at the minimum margin, 15% by default) beside the price entered, each with margin, profit, equity, total cost and equity IRR. Both margins are editable per site and affect the pack only. Where the loan would pass the lender's limit, the extra equity is shown.
- **Recommended conditions** worked out from what's open (allowances not firmed up, reviews, expired quotes and terms, documents, unconfirmed measurements, title findings, flood, planning). Each can be edited and has an "Include in offer" tick; you can add your own. "Copy conditions" gives the ticked ones without any figures.
- **Risk register:** ranked HIGH, MEDIUM, LOW, with the effect on the figures and an editable mitigation.
- **PDF:** "Save offer pack" freezes a version (summary, conditions, risks, assumptions and sources) in the private bucket `site-reports`. Only Admins and the site's owner open it, through a 60-second link, audited. Every page says it's internal. No sale addresses or user names; contact details are stripped from typed text, which is shown for checking first.
- **Gate Prior to offer → Offer made:** 13 items. A saved, ticked condition clears an ordinary open item, never a deal-breaker (owner, 24 Dec 2026): a No-go needs a waiver with a reason, and a new deal-breaker reopens it. The prices calculating can't be waived. Sites already at Offer made or Acquired stay there.
- **Deleting a site** removes its packs' PDFs too.
- **Migration** `20261224100000_c3_offer_pack` (`site_offers`; `reports.kind`, `created_by`; bucket `site-reports`; 12 waiver keys): applied to staging and production (24 Dec 2026, production with the owner's approval; production types identical to staging's).
- **Worked example** (`docs/worked-examples/offer-prices.mjs`): signed off by the owner 24 Dec 2026. `offer.test.ts` holds the prices to it within $1.

## Fix: gate items that couldn't be resolved, and dead links (24 Dec 2026, branch `fix-gate-targets`)

No migration, no `ENGINE_VERSION` bump, no recalculation; request hashes and benchmarks unchanged. `LIST_VERSION` 3: a site's list values show "—" until it's next opened or saved.
- **The bugs:** a site looked up before its council's rule pack existed had a blank minimum lot size. The Quick gate was held by it although the Quick screen has no field for it, and "Go to it" went to the page already open, so nothing happened.
- **Gate rule** (owner, 24 Dec 2026): an item may only block a gate if it can be resolved at that stage or an earlier one. Quick now edits the address and zone too (same save and Confirmed rules as Site and planning); its result item needs only the money figures. Blank planning controls are listed there as "Needed before Prior to offer", for information, and hold the full gate, which still can't be waived. An unconfirmed zone is held by the full gate only. Where no rule pack covers the site, the pathway is information and doesn't block.
- **"No minimum (council has none)"**: an explicit choice for minimum lot size, frontage, subdivision lot and site area per dwelling, with a required note of where it says so. Stored as such, not as 0, shown as Confirmed; the test is left out. A blank stays blank. The townhouse engine takes the optional `omit` the duplex engine already had.
- **Links:** each missing value is listed by itself and opens its own field. What the map didn't give opens the field, not the findings. In quick mode the planning links open the panel on the Quick screen.
- **Older lookups:** when today's rule pack answers a blank, To resolve says "the … rule pack has 550 m²: look up planning again". Nothing fills by itself.
- **False differences:** looking up again on another day no longer offers the same hazard finding (only its date had changed) or the same facts (only the stored key order had).
- **Tests:** every gate link and To resolve link is checked for each council pack, no pack and townhouses, at both stages, with controls blank, filled and after adopting. A new pack or a new kind of item without a case fails.

## Package C2b: site evidence on Prior to offer (22 Dec 2026, branch `package-c2b`)

Plan approved 22 Dec 2026 with the owner's changes (`docs/plans/package-c2b-site-evidence.md` §9). No `ENGINE_VERSION` or `LIST_VERSION` bump; request hashes and benchmarks unchanged. Existing sites change only when someone saves a survey, proposed lots or a flood record, after seeing the before and after.
- **Precedents** (`/precedents`, was a placeholder): the organisation's log of approvals (address, DA number, route, pathway, outcome, dates, site and lot areas and frontages, FSR, notes, source link), grouped by street with links to the organisation's sites in the same street. Every member reads it; Admins and Analysts add; Admins and whoever entered a row change it; Admins delete. No names or contact details. Admins see a prompt when the log has an approved Inner West semi-detached lot smaller than the pack's 193 m² / 5.73 m; the pack doesn't change by itself. Prior to offer lists the precedents in the site's street (its own approval marked).
- **Street lot survey** (Prior to offer, free): reads the NSW cadastre for properties on both sides of the site's own street within 250 m (at most 80), with each lot's area and frontage. Strata and community parent lots, common property, unrated land, battle-axe lots and corner lots addressed on another street are listed but don't count; the person can leave any lot out with a reason, change a figure, add a lot, or add a precedent's approved lots. The limit for the semi-detached lot pattern tests is the smallest counted lot; under each test the street's median and lower quartile are shown, and a lot that only 1 or 2 surveyed lots are as small as is **Unconfirmed** ("relies on outliers"). Without a survey the tests use the precedents' figures, as before.
- **Proposed lots:** the two Torrens lots' areas and frontages (by hand or from a subdivision plan, with Confirmed). The tests use the smaller lot instead of half the site; unticked, the lot tests are Unconfirmed.
- **Flood and overland flow** (Prior to offer): the LEP flood map, the applied s10.7 and the council's own mapping side by side. Upload a **council flood certificate** (read like an s10.7, prompt `c2b.1`: mainstream flooding, overland flow, hazard, flood planning level and 1% AEP level in m AHD) or record what the council's map shows. A certificate outranks the s10.7 for flood (owner, 22 Dec 2026). Applying sets the checklist item Flood planning area: floodway or H5–H6 → deal-breaker; H3–H4 (unsafe for people and vehicles) → "Needs review" until a cost is given or deal-breaker is chosen; H1–H2 or overland flow with no category → allow for it ("Needs review" until figures are given); not affected → Clear. A person's existing Issue keeps its choice. The CDC flood land check reads "Per the council flood certificate". The row stays To do until the council's mapping is answered.
- **Before and after on staging** (read-only, 22 Dec 2026): all 6 sites' pathway states, RLVs, rankings, verdicts, margins, max offers and recommended pathways identical.
- **Migration** `20261222105404_c2b_site_evidence` (`precedents`; `sites.facts` keys `streetLots`, `proposedLots`, `flood`; document kind `flood_certificate`): applied to staging and production 22 Dec 2026 (production with the owner's approval; types identical). The seed (9 precedents) is applied to staging (22 Dec 2026, with the owner's approval) after two changes: the FSR column is the control applied (achieved figures in the notes: Neville 0.79/0.80, Livingstone 0.67/0.73), and 36 Undercliffe is noted as a subdivision of an existing dual occupancy, not a new build. It was applied to production the same day (22 Dec 2026, with the owner's approval; 9 rows).
- **Paid calls:** none in the survey, precedents or map records. Reading a flood certificate uses the document reader under the spend cap. The live check (`live:document -- --confirm-spend --flood`) ran on 22 Dec 2026 with the owner's go-ahead: A$0.05 (US$0.034), Opus 5.5, no repair, 8 of 8 facts right (mainstream not affected, overland flow affected H5, both levels in m AHD on page 2), no personal details back. Running it again needs the owner's go-ahead.

## Fix: "Location – Unconfirmed" couldn't be resolved (22 Dec 2026, branch `fix-location-row`)

No migration, no `ENGINE_VERSION` or `LIST_VERSION` bump; request hashes unchanged.
- **The bug:** every planning lookup saves the NSW address point as the site's location, unconfirmed (`field_meta.location`). No page showed it and its "Go to it" had no anchor, so it couldn't be confirmed and held the "Values confirmed" gate shut. On production all 4 sites had it; two had waived the gate to get past it.
- **Location row** on Site and planning (`#field-location`): coordinates, the address the point was matched to (flagged "Differs from the site's address" when the site's address has changed or never matched), Lot/DP, council, source and "Confirmed (I've checked the point is on this site)". To correct it, fix the address and look up planning again. The read-only view shows the same row. "View on map" opens Google Maps at the point in a new tab, only on click (owner, 22 Dec 2026: SIX Maps now redirects to the Spatial Digital Twin Explorer, which has no documented link to a point). No embedded map.
- **Every "Go to it" lands:** a new test (`anchors.test.tsx`) renders each step, editor and read-only, and fails if any To resolve item's anchor is missing. It found more: the read-only Site panel had no ids for council, Lot/DP, zone, approval pathway, permissibility, address or the site facts (now shown there), nor Costs for purchase price; and four links had no anchor (not yet researched → `#research`, retained dwelling → `#exit-scenario`, can't calculate → `#results`, pathway → `#pathway-assessment`). All fixed.

## Package C2a: money on Prior to offer (21 Dec 2026, branch `package-c2a`)

Plan approved 21 Dec 2026 (`docs/plans/package-c2a-money.md`, owner's decisions in §7). No `ENGINE_VERSION` or `LIST_VERSION` bump; request hashes, benchmarks and existing sites unchanged until someone applies something.
- **Contributions, itemised:** suggested from the council's rule pack and the Housing and Productivity Contribution, each item with a source and the date checked; editable by the site's owner and Admins, read by everyone. Saving writes the total to the feasibility; a refundable bond isn't a cost. The HPC follows the pathway (owner, 21 Dec 2026): the lot rate ($13,000) for any Torrens subdivision (an adopted dual occupancy or semi-detached pathway, or a Torrens product; 59 Neville St paid it), the medium-density rate ($10,833 as at 1 July 2026) only for a dual occupancy without subdivision. Strata and community title take the lot rate too until the owner decides. The other rate is one click away, and it's marked VERIFY (`docs/research/hpc-order-2024.md`). The packs still say $13,000.
- **Quotes:** demolition (asbestos included, a hazmat allowance with no contingency, or a hazmat line that firms the allowance up), build (the rate is solved so the build lines equal the quote, and what it includes goes to zero) and a quote or report for an allowance (use its figure, estimate stands, clear it, or make it a deal-breaker). One applied quote per kind; a new one replaces it. Undo puts back what was replaced.
- **Lender terms:** rate, limit, loan to cost, loan to value, fees and term. The largest debt share that fits every limit is written to the feasibility's debt share, rate and fees; the binding limit is shown. Undo restores the defaults.
- **Before and after** (verdict, margin, max offer, total cost, equity, pathway) are shown above Apply, as in C1.
- **Amend** (preview feedback): every applied quote, the lender terms and the contributions list have Amend, which opens the same form with the current values and shows the before and after against them. Undo steps back one change, not to the estimate. Each keeps a short history (who, when, what changed). An amend of anything read from a document is marked "Edited after reading". Same permissions as Apply. Migration `20261221130000_money_versions` relaxes three shape checks (no new columns); applied to staging 21 Dec 2026 with the owner's approval.
- **Deploy (21 Dec 2026):** both migrations applied to staging and production (production with the owner's approval; types identical). Live check of prompt c2a.2: 25 of 25 facts, contractor and lender names kept, no personal details, A$0.12. No recalculation or backfill.
- **Linked allowances** (preview feedback): under a demolition quote, its asbestos allowance as the checklist has it now, with Amend (amount, phase, time), a link to the checklist item and "Firm up" (a hazmat survey or removal quote). The quote's summary line adds it up ("Demolition $38,500 + $15,000 asbestos allowance = $53,500 ex GST"). An allowance quote shows the item it firms up. Each quote's first History entry says what it put in. Amending a demolition quote now opens with its hazmat amount filled in (it opened empty).
- **One section each** for Lender terms, Build quote, Demolition quote, and Quotes and reports for allowances: what's applied now (or "None yet") with Amend and Undo, then "Upload document" or "Enter manually" to add or replace it. An upload applied over a manual entry replaces it, and Undo steps back to the manual version. The separate upload and hand-entry areas are gone; the Documents section keeps the certificate and contract. A quote not yet read shows under each kind of quote until its reading says which it is.
- **Reading quotes, term sheets and reports** (Opus 5.5, prompt `c2a.2`): figures must be quoted from the page. People's names, phones, emails, ABNs, licence and bank numbers are stripped. Business names are kept (owner, 21 Dec 2026): the lender's on a term sheet, and the contractor's on a quote, shown on the reading and beside the applied quote; a report's consultant isn't kept. The reading prefills a form a person checks and applies, or sets aside.
- **To resolve:** an expired quote or term sheet, a quote the model no longer matches, a programme past the loan term, a loan over a limit, and a contributions total that differs from the feasibility. None blocks a gate.
- **Migration** `20261221090000_prior_to_offer_money`: applied to staging and production (21 Dec 2026, production with the owner's approval).
- **Live check** (`npm run live:document -- --money`, 21 Dec 2026, with the owner's go-ahead, on prompt `c2a.1`, before the contractor's name was kept): a made-up 2-page demolition quote and 2-page term sheet. US$0.073 (A$0.11) in all, no repair. 24 of 24 facts right; all 11 figures quoted word for word from the page given. The made-up people, phones, emails, ABNs, licence number and builder's name didn't come back; the lender's business name was kept.

## Package C1: documents on Prior to offer (20 Dec 2026, branch `package-c1-documents`)

Phases and the C1 build approved 20 Dec 2026 (`docs/plans/package-c-prior-to-offer.md`).
No `ENGINE_VERSION` or `LIST_VERSION` bump; request hashes and benchmarks unchanged. Existing sites keep their verdicts.
- **An old count on the Sites list shows "—"** with "Open the site to refresh" (or "Refreshes when its owner opens it"). Opening the site as someone who can edit it saves a fresh list block and nothing else. Prefetches don't trigger it, and the list still never runs the engine. The `--list-only` backfill is now optional.
- **Documents on Prior to offer:** upload an s10.7 certificate, the vendor's contract, a deposited plan or a sewer diagram. PDF up to 20 MB, PNG or JPG up to 7 MB, 20 files per site. The server checks the real contents; the file name is never kept. Files open through a 60-second link, recorded in the audit log.
- **Who:** files are for the site's owner and Admins. Analysts on a shared site see the findings. Viewers see neither.
- **Reading** (Opus 5.5, medium effort, no tools): a free token count, then the worst case is reserved and the actual cost settled. Only the chosen pages are sent. Names, prices and contact details aren't asked for, and phone numbers and emails are stripped. Spend shows as "Document".
- **Review before anything changes:** each finding is Same, Differs (a person must decide), New, a constraint, or information only. The verdict, margin, max offer and recommended pathway are shown before and after, above Apply. A document for another or an unknown property is blocked until someone confirms it.
- **Constraints:** an allowance with no figures yet is saved as "Needs review". A person's existing Issue keeps its choice and figures. One document showing no easement never clears the easement item.
- **Authority:** what a certificate or plan gave is confirmed, and later lookups and research can't replace it. Applied certificate findings feed the pathway land tests.
- **To resolve** lists findings waiting for review. They block no gate (the gate into Offer made is C3).
- **Removing files:** "Delete file, keep findings"; deleting a site deletes its files first, and the site stays if they can't be deleted. Admin → Sites lists files on sites Not proceeding for 90 days for one-click removal; nothing goes by itself.
- **Storage line** on Admin → Sites, with a warning at 80% of 1 GB. Supabase's 1 GB is shared across the whole Supabase organisation (production `feaso-platform`, `feaso-platform-staging` and `reo-portal-dev`), so the line counts this project only and says so.
- **Migration** `20261220100000_site_documents`: applied to staging and production (20 Dec 2026, both with the owner's approval; production types identical to staging's).
- **Live check** (`npm run live:document`, 20 Dec 2026, with the owner's go-ahead): a made-up 3-page certificate and 5-page contract, typed text rather than scans. US$0.12 (A$0.18) in all. All 19 facts right, each quote word for word on the page given; no repair needed. The made-up names, price, phone number and email didn't come back. The owner then tested a real s10.7 on the preview: the findings matched the certificate, and Apply and "Delete file, keep findings" worked.
- **Anthropic's retention** (confirmed by the owner, 20 Dec 2026): standard commercial API policy, inputs and outputs deleted within 30 days and not used for training. The Files API isn't used.
- **Process (owner):** docs go on the feature branch before merging; list backfills are optional.

## Checklist issue severity (20 Dec 2026, branch `checklist-issue-severity`)

Plan approved 20 Dec 2026 (`docs/plans/checklist-issue-severity.md`). No migration, `ENGINE_VERSION` bump or change to the benchmarks or pinned request hashes.
- **An Issue is now "allow for it" or "deal-breaker".** Each item starts at its usual choice (heritage and title: deal-breaker; the rest: allow for it) and can be changed. The flood item says "Floodway or high hazard → choose deal-breaker."
- **Allow for it** needs a note and a cost (ex GST), whole months (up to 24) or both, in a phase: Approval, or Construction (the default for acid sulfate, contamination and geotech). The verdict follows the numbers.
- **In the feasibility:** "Risk allowances" is its own cost line, paid with its phase and financed, with no contingency, preliminaries or levy on top. Months lengthen their phase and add up; the programme a person entered isn't changed. It counts in the quick and full figures, the max offer, the sensitivity grid and every pathway's residual land value. Costs and Finance list each allowance with a link to its checklist item.
- **Deal-breaker** needs a reason, shown in the verdict. No-go on the full verdict only, as before. A HIGH risk on the overview.
- **Existing Issue items** are unchanged and read as deal-breakers (none on production, one on staging). An allowance that's incomplete or invalid also counts as a deal-breaker.
- **To resolve:** "Firm up the allowance (quote/report)" until "Quote or report received" is ticked. It blocks no gate.
- **Accepting a lookup or research difference** on an Issue now adds the finding to its note. It used to replace the whole item.
- **`LIST_VERSION` 2.** The snapshot of an archived site is now read whatever the version, so "what came up since archiving" survives.
- **Worked example** (`docs/worked-examples/risk-allowances.md`): signed off by the owner 20 Dec 2026, now the benchmark `docs/benchmarks-risk-allowances.json`.
- **Backfill** (`recalc:results -- --list-only`): staging, 20 Dec 2026, 6 sites written; every verdict, margin, max offer and other saved value identical before and after. Production, 20 Dec 2026, with the owner's approval: 4 sites written, identical in the same way. The Sites list's own loader then read every saved count and recommendation as current.

## Package A3: Sites pipeline (20 Dec 2026, branch `package-a3-pipeline`)

Plan approved 20 Dec 2026 (`docs/plans/package-a3-pipeline.md`). No engine change, `ENGINE_VERSION` bump, request-hash move or RLS change.
- **The list** shows active sites by default (Quick screen to Offer made). Filter chips with counts; Acquired and Not proceeding have their own. One row per site: council or rule pack, stage, pathway marked Adopted or Recommended, verdict, margin, max offer, To resolve count, last updated. Furthest stage first, then newest. Column headings sort on wide screens; cards below 1024 px. The filter and sort are in the address. No totals.
- **Opening a site** goes to its current stage, and in Full feasibility to the first step with something open.
- **Not proceeding is the archive.** It needs a reason (3 to 300 characters) and records the stage, person and time. Restoring to that stage passes no gate; going further passes the gates from there. Sites archived before A3 have no earlier stage on record and pass every gate, as before.
- **After restoring** (and on the archived site, for editors), the header lists what came up meanwhile: new To resolve items, and changes to the verdict, margin, max offer and recommended pathway.
- **Saved with the results:** the To resolve count, the recommendation, the rule pack and the first open step (`results.list`). The list reads only saved values and compares hashes; it never runs the engine or the pathway evaluator (tested). Old figures show "Results out of date", an old count "Count out of date".
- **Planning lookups, research runs and Reject now save results too**, because the count reads them.
- **Viewers** see "—" for the count and for a recommended pathway. Adopted pathways show to everyone.
- **Last updated** is now the later of the site's own change and its results', so cost and sales edits count.
- **The out-of-date check** reads sites in batches of 50 instead of about 5 queries per site.
- **Migration** `20261220090000_site_not_proceeding`: applied to staging and production (20 Dec 2026, production with the owner's approval).
- **Backfill:** `npm run recalc:results -- … --list-only` writes only the list block and compares every other saved value before and after. Staging (20 Dec 2026): 6 sites written; every verdict, margin, max offer and other saved value identical before and after. Production (20 Dec 2026, with the owner's approval): 3 sites written, 1 already current; all 4 identical before and after.

## Council packs: Canterbury-Bankstown Ch 5.2 and Randwick (20 Dec 2026, branch `council-packs-cb52-randwick`)

Plan approved 20 Dec 2026. No schema change, migration, `ENGINE_VERSION` bump or recalculation; request hashes and the existing benchmarks unchanged.
- **CB-Area2 (version 4)**, from `docs/research/cbdcp-2023-ch5-2-dual-occupancy-extract.md`. The Ch 5.2 gap is closed: no percentage for a dual occupancy or semi, deep soil is the front and rear setbacks, private open space 50 m² (40 m² for a semi lot under 7.5 m). Semis use Table 7 (5.5 m front, 0.9 m side) where each lot is under 12.5 m wide, VERIFY. The other Section 3 controls are information rows ("Building form"). The house tables (site coverage, deep soil) are left out.
- **Major roads:** 36 streets, 7 in part. A match on the primary frontage uses a 9 m front setback and asks for the street section to be confirmed; a side or rear street is only noted.
- **RANDWICK (version 1)**, from `docs/research/randwick-rule-pack-extract.md`: R2 only, chosen by the LEP's name.
  - cl 4.1C's 550 m² is tested whatever FSR applies (cl 4.6 within 10%, else No-go). Under 550 m² the FSR Map stands in, unconfirmed.
  - A detached dual occupancy is "Prohibited by the LEP, possible under Housing SEPP s 166", never confirmed.
  - Site coverage, deep soil, canopy, floor heights and B7 parking are information only.
  - "Measure the neighbours' front setbacks" stays in To resolve until "Front, side and rear setbacks" is marked Clear or N/A in the checklist. It counts towards "Values confirmed" at the Prior to offer gate.
  - Five council checks on Prior to offer and the Research page.
- **Contributions as a percentage of cost:** Randwick pays 1% (over $200,000) of each option's building cost with GST, plus the $13,000 Housing and Productivity Contribution (VERIFY). Contingency and consultants are left out of the cost (VERIFY). Adopting saves the dollars; if the costs later change them by $100 or more, To resolve says so.
- **Research (prompt 5c-2.11):** the pack names the chapters and plans it already holds ("covered"), and the planning call doesn't look for them. Not checked live.
- **Before/after (read-only, staging and production):** every stored result is still current. Pathway results change on one site only, Randwick's, from "no rule pack" to assessed. 44 Bayview Ave and 24C Wardell Rd (live lookups, benchmark costs): no change, because the FSR limits the floor area before a 9 m setback does.
- **Fixture:** `maroubra.json`, a recorded lookup of a public Randwick address.
- **Benchmark (owner's approval, 20 Dec 2026):** a Randwick case in `docs/benchmarks-pathways.json`, on that fixture's maps with a 600 m² test lot. It pins each option's state, tests, floor areas and contributions; no RLV, price or ranking. The five existing cases are unchanged.

## Pathway engine P4: recommendation and adopt (19 Dec 2026, branch `pathway-4-recommendation`)

Plan approved 19 Dec 2026. Nothing changes on a site until someone adopts: no `ENGINE_VERSION` bump, request-hash pins and benchmarks unchanged, no recalculation.
- **Recommendation line** ("Recommended: Dual occupancy + Torrens (DA), Marginal. Needs a variation: …") in the Max FSR row, on the Pathway step and on the overview, from one evaluation. No rule pack: "research needed" and nothing to adopt.
- **Adopt** (one click; Admins and the site's Analyst owner): writes `scenarios.dev_pathway`, the route, the pathway's controls, two equal lots, approval and selling months, contributions, the largest floor area, the price scaled to it, and a pre-filled variation note for each test it misses (merit for a DCP control, cl 4.6 for a standard; existing notes kept; complying development allows none, so recorded ones are set aside). Beside the button: floor area, price, profit, margin and verdict **now, at the scaled price and at today's price**.
- **Both the floor area and the price are unconfirmed** (owner's decision), so the verdict is Marginal at best. The old price override reason is withdrawn. "Price for the adopted product (≈225 m²) needs sales evidence" stays in To resolve until 3 confirmed sales in the price have a floor area within 25% of the product's, and blocks the move to Prior to offer unless waived with a reason.
- **Semi-detached** drops the dual occupancy lot size and frontage tests and uses its own (each lot's size and frontage, FSR per lot). **Permissibility** (owner, after the preview) is filled from the rule pack, confirmed and with its clause, where the pack confirms the pathway is permitted; where it doesn't, semi-detached is asked again ("Check"). A person's own answer on dual occupancy stands. An Inner West dual occupancy is prohibited by the LEP and relies on Housing SEPP s 166, so nothing is filled for it.
- **Override:** any other option that passes, with a reason (3 to 300 characters). Options that fail or weren't checked can't be adopted.
- **Undo** restores what was replaced, except values edited since. The floor area and price go back together or not at all.
- **Later changes:** lookups no longer offer controls the adopted pathway set. If the recommendation, or the adopted pathway's rules, change, a To resolve flag says so; nothing switches by itself.
- **Gate:** Full feasibility → Prior to offer needs an adopted pathway where a rule pack covers the site (waivable with a reason). Sites already past that gate aren't moved back.
- **Migration** `20261219083847_pathway_decision` (`scenarios.dev_pathway`, `scenarios.pathway_eval`, `sites.pathway_decision`): applied to **staging** and **production** (19 Dec 2026, production with the owner's approval after the preview passed on desktop and phone; production types identical to staging's). No recalculation; every stored result on production is still current.

## Canterbury-Bankstown parking and landscaping in the rule packs (19 Dec 2026, branch `cb-dcp-parking-landscape`)

No schema change, migration, engine change or recalculation; no verdict changes. Packs CB-Area1 and CB-Area2 are now version 3.
- **Rules** from the owner's extract (`docs/research/cbdcp-2023-parking-landscape-extract.md`, DCP Ch 3.2 and 3.7): car spaces by bedrooms, spaces for a house, how parking is counted, excess parking as GFA, driveway widths and canopy trees in both packs; tandem parking in Area 2 only (former Canterbury, confirm near the old boundary; owner's decision). Area 2 also gets the Ch 5.2 deep soil setbacks from the council notes.
- **Information only** (owner's decision): one open list on the Research page, with the spaces for the product's bedrooms. The validator refuses a `measure` or `control` on these rules.
- **Research (prompt 5c-2.10):** where the pack has parking, driveway or landscaping rules, the planning call doesn't look for those chapters. Not checked live.
- **Prior to offer:** council flood and overland flow mapping (s10.7 or a council flood certificate), and bushland next to the site. Both also show on the Research page.
- **Left out:** landscape cost line, excess-parking flag, bushland flag, townhouse rates. Ch 5.2 landscaped area, deep soil and private open space figures are listed as a pack gap.
- **Correction:** the plan said the duplex product had no car space count. It does ("Car spaces (each)", default 1). A 4-bedroom duplex on the default is under the DCP's 2 spaces; nothing tests this yet (open item).

## Planning research call: no LEP research where a rule pack covers the site (19 Dec 2026, branch `research-planning-efficiency`)

Prompt 5c-2.8. No schema change, migration, engine change or recalculation.
- **Rule pack sites** (a duplex in R2, Canterbury-Bankstown or Inner West): the planning call does no LEP research. It's told the pack's rules and spends 10 searches and 8 fetches (was 15 and 10) on DCP topics the pack lacks, contributions, constraints and the listing. LEP values it returns anyway are dropped. Permissibility, and controls neither the pack nor the map gives, are listed as gaps to confirm (owner's decision).
- **No pack** (townhouses, other zones, other councils; owner's decision): council and Planning Portal pages first; LEP values from opened pages still count.
- **legislation.nsw.gov.au and AustLII** are blocked on the search and fetch tools of both calls. A try is recorded and shown as "Skipped".
- The planning call is told which hazard maps the Portal lookup already read, so it doesn't look for them again.
- The live check script passes the Portal's values and the rule pack, as the app does, and has `--limit-usd` and `--out`. Without the Portal's values, the 19 Dec check on 5c-2.6 wrongly reported that no planning values were kept: the app would have kept zone, height and subdivision lot size as "Matches Portal".
- **Live check** (43 Prince Edward Avenue, Opus 5.5, staging key, once): US$1.56 / A$2.42, against US$1.45 / A$2.26 on 5c-2.6. Planning US$0.71 (was 0.64), sales US$0.86 (was 0.81). No legislation or AustLII page tried; 5 planning pages opened (was 4); new DCP topics: OSD, stormwater disposal, footway crossings, driveways, basements, cut and fill. One constraint checked (contamination, against the EPA list); roads, easements and trees not.
- In that check, with 2 fetches left, Claude asked for 4 pages in one batch (parking, landscaping, trees, contributions) and the API refused the whole batch. Fixed next.
- **Prompt 5c-2.9 (owner, same day):**
  - **Budget:** each call is told its searches and fetches, asked to keep count, and told that a batch over what's left opens nothing. The API has no way to report what's left during a response. Rule pack limit raised from 8 to 12 fetches.
  - **Constraints:** research covers only what's online (flood, contamination, heritage, bushfire, aircraft noise, acid sulfate soils, slope). The Portal's maps fill in what the web leaves open, labelled as coming from the maps. Classified roads come from the lookup's road network class; a road that may be classified, or wasn't read, is never shown as clear.
  - **Easements and trees** are listed under "To check before an offer" on the Research page and on Prior to offer, with the document that answers them.
  - **Live check** (same site, Opus 5.5, staging key, once): US$1.92 / A$2.98. Planning US$0.87, sales US$1.05 (all 20 searches used; it varies between runs). 9 planning pages opened; no batch refused. Tree rules found (DCP Ch 2.3). **Parking rates (Ch 3.2) and the landscape chapter (Ch 3.7) still missing:** the fetch tool refused the council's `cb.city` short links, the only links the DCP index page gives for them. Constraints: 7 of 8 settled (contamination from the web; flood, heritage, bushfire, aircraft noise, acid sulfate and roads from the lookup); slope open.

## Research improvements: comparables (18–19 Dec 2026, branch `research-comps`)

Plan: `docs/plans/research-improvements.md` (approved 18 Dec 2026, from the investigation of why 37B Earlwood Avenue wasn't suggested for 43 Prince Edward Avenue). No engine change, no `ENGINE_VERSION` bump, request hashes unchanged (the engine reads neither new column). One commit per part:
- **Part 1, record and distances:** each search query and each page that wouldn't open is stored (`step_claude.queries`, `failedFetches`) and shown under "How the research searched"; `seen` keeps sales pages first, up to 400. **Bug fixed:** `planSales` asked the distance and register lookups about a copy of each sale, so every research sale was stored with no distance (on production too) and the register address never reached the de-duplication key. Placement retries once, accepts a single near match and records why a sale wasn't placed (`step_sales.located`).
- **Part 2, near misses (prompt 5c-2.4):** the product in the prompt; ±1 bedroom (enforced) and about ±25% floor area (asked); broader product wording; near misses in the Research panel and on the Sales step with "Add as sale…" (`addNearMissSale`, editors only, refused if already on file). Changing a research or paste sale's price in the Sales editor records "Entered by hand" in `field_sources`. Sale rows show the distance, the bedroom difference and "Price entered by hand".
- **Part 3, lettered addresses (prompt 5c-2.5):** parent lot, then Lot/DP placement; the key keeps the letter; "from the parent lot" on the row.
- **Part 4, separate sales call (prompt 5c-2.6):** planning and sales calls side by side with their own budgets; recent months by name; adjoining suburbs nearest first; agents before portals; `steps.sales_research`.
- **After the owner's preview (19 Dec 2026, prompt 5c-2.7):**
  - The Research page shows a near miss on file as "Added as sale" (or "Already in Sales") with a link to the sale. The Sales step, the Research page and the server use one rule, so a near miss can't be added twice, even at another price or date or by two people at once.
  - **Wrong link:** staging run `8ae78d26` (18 Dec, prompt 5c-2.3) listed 44 Bayview Avenue with Domain's Earlwood duplex results page, where 37B Earlwood Avenue comes first. Claude gave that URL and the checks only asked whether the run had seen it; merging wasn't involved. Every sale, context sale and near miss link is now checked against its address (`link-match.ts`), and older runs are checked when shown.
  - Context sales already on file (including after "keep both") aren't listed again.
  - "Save or discard your changes before adding a sale."
- **Backfill:** `npm run backfill:distances` (dry run unless `--apply`) places research sales with no distance and writes only `distance_m`, `distance_basis` and the address key. Staging: 1 sale written (19 Dec 2026). Production: 5 sales written (19 Dec 2026, with the owner's approval after the dry run); none left to place.
- **Migration** `20261218115022_sales_evidence_research_fields` (`field_sources`, `distance_basis`; owner approval 18–19 Dec 2026): applied to **staging** (19 Dec 2026) and **production** (19 Dec 2026, with the owner's approval after the preview passed; production types identical to staging's). No recalculation (the engine reads neither column).

## Package A2b: one row per value on every Full feasibility step (18 Dec 2026, branch `package-a2b-rows`)

Plan: `docs/plans/package-a2b-rows.md` (approved 18 Dec 2026 with its four decisions). No change to what's saved or calculated: no engine change, no migration, no `ENGINE_VERSION` bump, request-hash pins unchanged.

- **Rows** (`value-row.tsx`): label, value, status word and chevron; opening a row (native `<details>`) shows the source, the reasoning, the edit controls and the Confirmed box. Viewers get the same rows without controls.
- **Status word** from the live To resolve items only (`src/lib/sites/rows.ts`, tested), so it agrees with the rail, the step list and the gate; Confirmed only on a ticked confirmable row; standards tests show their result. "changed" while unsaved, and the collapsed value follows the draft.
- **Site and planning** restyled for editors (`SiteForm`, the Standards test with Seek / Clear variation in the row) and Viewers (`SitePanel`): Site, Site facts, Development standards, Standards test, Site constraints, DCP controls, Due diligence. The Max FSR row holds the FSR options and pathway line.
- `RowFlags` skips rows with their own word (`data-own-status`); "Go to it" opens the row and focuses its first field.
- **Owner's preview of Site and planning (18 Dec 2026): good** (desktop and phone). Then, one commit each:
  - **Product:** choices and what the product sets as rows; the front-and-back note in the dwelling type row, the FSR note in the GFA row.
  - **Costs:** four groups of rows; an empty value reads Default; the duty override row explains the duty used (live with the preview).
  - **Finance and review:** programme periods with a Total row holding "Use the standard split"; finance rows; the target margin read-only. Results unchanged.
  - **Sales:** one row per sale (address, price and month; Unconfirmed, Duplicate?, else Used / Not used), every field inside; the stats and exit as rows; Viewers get rows instead of the table and cards.
- **Possible duplicates** (owner request, 18 Dec 2026): each flagged pair side by side (address, date, price, sources).
  - **"Same sale – merge"** (`src/lib/sites/merge-sales.ts`, `mergeSales` in `save.ts`, tested on staging): the row used in the price is kept and its values stand (else the person chooses); a different price or date is offered for Accept or Reject. The kept row gains every source link (at most 20 further) and fills its empty details, and becomes licensed if either was. Editors only, version token and `updated_at` guards; the audit triggers record the update and the delete with who did it. The page refreshes, so the row word, the step list, the rail, the overview and the gate follow at once.
  - **"Not a duplicate – keep both"** (`planKeepBoth`, `keepBothSales`, tested on staging): each row lists the other in `sales_evidence.distinct_from`, so `duplicatePairs` never flags the pair again; research runs and lookups patch only the fields they found and never touch the column. A merge carries the duplicate's decisions to the kept row. Editors only, guarded, audited by the triggers.
- **Migration** `20261218073653_sales_evidence_distinct_from` (owner approval 18 Dec 2026): applied to **staging** and **production** (18 Dec 2026, production with the owner's approval after the preview passed on desktop and phone; production types identical to staging's). No recalculation (the engine doesn't read it).

## Package A2: stage tracker, gates and step view (15 Dec 2026, branch `package-a2-stages`)

Fourth of P1 → P2 → P3 → **A2** → P4 → A3. Plan: `docs/plans/package-a2-stages.md` (approved 15 Dec 2026 with its five decisions). No engine change: no `ENGINE_VERSION` bump; benchmarks, the reference comparison, the pathway benchmarks and the pinned duplex hashes pass, and no stored result changes (neither new column, nor the mode, is in the request hash).

- **Migration** `20261215104308_site_stages.sql` (staging and production 15 Dec 2026, production with the owner's approval; production types identical to staging's):
  - `sites.status` gains `prior_to_offer`, between `full` and `offer` (`sites_status_check` dropped and re-added).
  - `sites.gate_waivers` (`{reason, by, at}` per item); its shape check allows only the waivable items, so "the result calculates" can't be waived even through the API.
- **Stages** (`src/lib/sites/stages.ts`): Quick screen › Full feasibility › Prior to offer › Offer made › Acquired, and Not proceeding. A forward move passes every gate on the way (`gatesCrossed`); moving back, or to Not proceeding, never does; reopening a site that isn't proceeding passes the gates again. The mode follows the stage (Quick screen → quick, later → full). "Screening" now reads "Quick screen" everywhere, the Sites list included.
- **Gates** (`src/lib/sites/gates.ts`, from `toResolve` and the bundle, so the overview and the gate agree):
  - Quick screen → Full feasibility: address and planning lookup, site area and frontage confirmed, zone and permissibility (Permitted), purchase price, the quick result calculates (never waivable).
  - Full feasibility → Prior to offer: no differences waiting, values confirmed (including P1 facts and P2 VERIFY values), research done, 3 confirmed sales in the price or a price override (its reason is the `full.sales` waiver, refused without an override), no possible duplicates among sales in the price, nothing left as couldn't check, **pathway assessed** (new), the full result calculates (never waivable).
  - Prior to offer → Offer made: no gate yet (Package C).
- **Pathway assessment** (`pathwayAssessment`, `src/lib/sites/pathways.ts`): done when an option is ranked (Go or Marginal); Gap without a rule pack, a found site or an input the ranking needs; Couldn't check when only an unchecked option (the LMR answer) remains; Flag when every two-dwelling option fails. Townhouses: done. **To resolve** gains one item for the open cases (`pathway:assessment`, field `pathwayOptions`, linking to the Pathway step), only when a lookup has run and can be read.
- **Saving** (`save.ts`): `moveStage` (gate check on a fresh calculation, the mode then the status, each guarded by its `updated_at`) and `setWaiver` (reason 3–300 characters; `by`/`at` set on the server; withdrawing deletes the entry). `setMode` and `setStatus` are gone, with the status select and the quick/full buttons.
- **Stage tracker** on every site page (`stage-tracker.tsx`): the stage line with ticks; for editors, "N to unlock …", "Move to …" opening the gate (each item Done / Open with "Go to it" / Waived with its reason; "Waive…" and "Withdraw waiver"; the move button enabled only when nothing is open), and "Change stage" (back, Not proceeding, or reopen). Viewers see the line only. Unsaved changes in the editor are asked about before a move.
- **Step view** (`/sites/[id]/full/[step]`): Pathway → Site and planning → Product → Sales → Costs → Finance and review. Breadcrumb Sites › site › Full feasibility › step; a sticky summary bar (verdict, profit, margin, max offer; live with the preview); a step rail with a tick or the open count per step (`stepCounts`), a "Step n of 6" selector on a phone; Back, Save, Discard and "Save and next" (Next when nothing is unsaved; "Review the gate" on the last step). The full results moved to Finance and review. `/sites/[id]/full` and A1's `?tab=` links redirect to a step.
- **Pathway step:** the pathway switch (Dual occupancy; Semi-detached coming soon) and the evaluator's options, ranked first (`PathwaysPanel options="ranked"`). Nothing is adopted or stored (P4).
- **Rows:** every form step (Site and planning, Product, Sales, Costs, Finance) still uses its existing form inside the new frame. The one-row-per-value restyle is not done yet.
- **Prior to offer** (`/sites/[id]/prior`, opened from the stage tracker): a placeholder listing the due diligence items (`src/lib/sites/prior.ts`) and the best option's checks.
- **Overview:** To resolve ends with "To unlock <next stage>: N items" (editors).
- **After the owner's preview (15 Dec 2026):**
  - **One navigation.** The A1 site menu row (Overview · Quick screen · Full analysis · Prior to offer · Research) is gone. The header holds the site name with two small links (Overview; Research for Analysts and Admins), the key facts, and the stage tracker as the only navigation between stages. Stages already reached open their page (`stageHref`: Quick screen, Full feasibility's first step, Prior to offer). The next stage is the move forward, and later stages wait. Inside a stage, only its own navigation shows (the step rail). The separate stage pill is gone (the tracker shows it). Old URLs still redirect.
  - **Smoother moves.** "Move to …" (or clicking the next stage) moves in one click when nothing is open. The gate opens only when something blocks, listing just the blocking items in plain words with "Go to it" (and "Waive…" where allowed); done and waived items fold underneath. A refusal because something changed meanwhile reopens the gate with the current blockers. Permission, version-conflict (with Reload) and server errors show a message, and an unreachable server says nothing changed. The new stage shows at once while the page reloads. From a stage's page, a move opens the new stage's page.
  - **Prior to offer** says plainly what's coming: "Coming in Package C: s10.7 and contract uploads, contributions, street lot survey, lender terms, quotes, and the offer pack".
  - **Tests:** after a move every page shows the new stage straight away; later saves (costs, site, quick) keep it; a save from a page loaded before the move is refused (version token), not undone; the header's links and tracker per role.
- **After the owner's second preview (15 Dec 2026):**
  - **The gate after edits.** Confirmed ticks are part of the unsaved changes, and "Move to …" used to ask "leave without saving?" and then move on the saved, all-clear data. Now a move never goes ahead over unsaved changes ("Save or discard your changes first"), the server judges the gate again from freshly loaded data at the moment of the move (as before), and the page navigates only when the move succeeded. While editing, the gate count, the rail counts, the step lists and the row flags follow the unsaved changes at once ("(with your unsaved changes)"), worked out in the browser from the preview with the same `siteGates`. A stage never reached never opens (Not proceeding opens only the quick screen).
  - **LMR answer wouldn't save.** The "date checked" offered today's Sydney date, and the check compared it with the UTC date, so every Sydney morning it counted as "in the future"; the save then said "Someone else changed this site". The check now uses the Sydney date, and a save refused for its values says "Some values need fixing." with the reason.
  - **To close out.** Each step opens with "To close out (N)": one plain line per open item ("Frontage — unconfirmed", "Max height — differs from the rule pack"), each with "Go to it", which scrolls to the row, opens any folded section around it, outlines it and focuses its first field. Open rows carry a status pill and a tan edge (never colour alone). The quick screen lists what blocks Full feasibility. Every item has a short line (`ResolveItem.short`); gate items carry the To resolve items behind them (`GateItem.items`), so the rail, the list, the overview and the gate show the same items, and links from the overview or the gate land on the same opened, outlined row (the `#field-…` in the address).
  - **Dropdowns.** One `Menu` (`src/components/menu.tsx`) for "Change stage" and the phone Account menu: it closes on a click or tap outside, on Escape (focus back on its button), when focus leaves it, after choosing an item, and on re-clicking its button. The gate panel closes on Escape; the Delete site dialog on Escape and on a click outside its box.
  - **Tests:** staging: confirm everything, untick Max FSR and save, then move → refused with "Values confirmed: Max FSR …", the gate lists that row and its link, the stage stays Full feasibility, the page from before the untick is refused, ticking it again lets the move through; the LMR answer saves with today's Sydney date at 07:30 Sydney time and adds the LMR option to the ranking. Unit: the Sydney-morning date, Earlwood's ranking with Inside/Outside, short lines, gate items' rows. Page tests: the list's count equals the rail's, its lines and links, "Nothing to close out", the Viewer's list.
- **Tests:** unit: stages, gates (each item each way, waivers, the pathway cases), routes and step counts, prior to offer (1,663 unit tests in all). Staging: a refused forward move lists what's open; waivers let it through and are audited; the sales waiver needs an override; result and unknown waivers refused by the app and by the database; moving back and Not proceeding; reopening passes the gate; stale pages; other Analysts, Viewers, another org and forged roles change nothing. Page tests: steps, rail counts, redirects, the Viewer's read-only steps, the tracker per role, the overview's unlock line, the Pathway step ranked, Prior to offer.

## Pathway engine P3: evaluator (14 Dec 2026, branch `pathway-3-evaluator`)

Third of P1 → P2 → P3 → A2 → P4 → A3. No schema change, no `ENGINE_VERSION` bump, nothing stored: request hashes and verdicts are unchanged.

- **Evaluator** (`src/lib/pathways/`): dual occupancy + Torrens, semi-detached, dual occupancy on one title, and a single house (baseline), by DA, CDC and LMR DA. Each option gets its tests, verdict, binding constraint, floor area, modelled months, contributions, price and residual land value.
- **Replaces the "higher yield" flag:** the Max FSR row and the overview now say which option is best on the planning tests and RLV, the next best, and what could unlock a better one. Without a price, or without a rule pack, they say what's missing. The Research page has the full table.
- **Owner's decisions (14 Dec 2026):** price scales from the site's own price when fewer than 3 comparables have a floor area; an unchecked LMR area is shown but not ranked; DA 6 months (7 with a variation), CDC 2 plus 3 to subdivide, contributions $33k; unequal lots as an input; Inner West lots more than 10% below the smallest approved precedent are No-go unless a street survey says otherwise.
- **Rule packs, version 2:** what each rule is measured against, excluded land by map layer, modelled months, CDC setbacks (for the envelope cap) and hazard standards, Housing SEPP s 164 exclusions, Canterbury-Bankstown permissibility, and the missing Inner West dual occupancy minimum as a VERIFY rule. No control a pack fills changed.
- **Bushfire prone land** is outside Housing SEPP Chapter 6, so 76 Minnamorra and 44 Bayview have no LMR route.
- **Benchmarks:** `docs/benchmarks-pathways.json` pins the planning results for the four acceptance sites and 10 Cary St, not the RLVs.
- **Not yet:** screens to enter lot areas or a street lot survey, To resolve items, and adopting a pathway (P4).

## Pathway engine P2: council and state rule packs (14 Dec 2026, branch `pathway-2-rule-packs`)

Second of P1 → P2 → P3 → A2 → P4 → A3. No schema change, no engine change: no `ENGINE_VERSION` bump, request hashes unchanged, and nothing stored changes by itself.

- **Rule packs** (`src/lib/rules/packs/*.json`, checked by `validate.ts`): `CB-Area2`, `CB-Area1` (LEP only), `IW`, `STATE-LRHDC`, `STATE-LMR`. Each rule has a value, unit, kind (standard, DCP, non-refusal, code), clause, source, date checked and status (Confirmed or VERIFY). Both state packs have `recheckBy` 2027-02-01 (Codes SEPP Amendment No 691, Housing SEPP Amendment No 692).
- **Inner West from the LEP** (`docs/research/iwlep-2022-extract.md`, committed as received): semi-detached FSR cl 4.4(2C) by lot (FSR Map Area 8), dual occupancy FSR cl 4.4(2B) by site (Areas 2 to 7), otherwise the mapped FSR; Lot Size Map Area 1 gives 200 m² and 7 m. One pack for the LEP, with rules chosen by map area. This replaces the FSR scale and the `IW-Marrickville` pack in the 12 Dec spec.
- **Map areas:** the lookup reads the area labels on the FSR and Lot Size maps (findings "FSR Map area", "Lot Size Map area"). The map service gives Area 8 no label, only "Clause 4.4 2C", so the pack names it by clause (`mapAreaByClause`). The suburb is used only when the FSR Map couldn't be read, and never confirms anything.
- **Controls from packs** (`src/lib/sites/pack-proposals.ts`): two-dwelling sites in R2; minSub only for Torrens title. A pack value replaces the map's proposal for the same control (the Lot Size Map stays `facts.lotSizeMap`). Values already on the site still wait for Accept or Reject.
- **Confirmed on arrival** (owner's decision, 14 Dec 2026): a Confirmed rule arrives ticked, labelled "From rule pack CB-Area2: … cl 4.1A(5), checked 12 Dec 2026", when its sub-area was read from the LEP's map. VERIFY, out-of-date, suburb-suggested, and area-banded values on an unconfirmed site area arrive unticked. Users can untick. Changing the value by hand drops the label.
- **Recheck-by:** from that day, pack values read as Unconfirmed until the pack is checked again (edit its dates) or the value is ticked again (its source gains "rechecked …").
- **Claude research:** agreeing with the pack, or repeating the map value it overrides, proposes nothing; a different value is held ("Differs from the rule pack"). The prompt is unchanged.
- **Research page:** "Council rules" lists the rules by pathway with clause and date, VERIFY marked Unconfirmed, and what isn't covered. Councils without a pack say so. Permissibility is shown, never filled.
- **FSR: whole site or per lot** (after the owner's review, 59 Neville St). The duplex control is labelled "Max FSR (dual occupancy, whole site)". The FSR row itself and the overview's planning line show both results, whole site and per lot, with the higher one flagged "higher yield, pending pathway check (P3)". The control and the feasibility don't change. Council rules works each FSR out for the site: per lot for semi-detached (two equal lots until lots can be entered), whole site for a dual occupancy. The mapped FSR drops out where an FSR Map area's table applies (`unless`). The map finding is now "Mapped FSR".
- The low and mid-rise numbers on Site & planning now come from `STATE-LMR`.
- Lookup `schema` is 3, so research doesn't reuse a lookup from before the packs.

## Pathway engine P1: site facts from the lookup (12 Dec 2026, branch `pathway-1-lookup`)

First of P1 → P2 → P3 → A2 → P4 → A3 (decisions in `docs/pathway-engine-and-council-rule-packs.md` and the owner's approvals of 12 Dec 2026). No engine change: no `ENGINE_VERSION` bump, request hashes unchanged.

- **Migration** `20261212110901_sites_facts.sql`: `sites.facts` (jsonb, checked keys). Applied to staging and production 12 Dec 2026 (production with the owner's approval; production types identical to staging's).
- **Lot geometry in MGA zone 56** (`src/lib/planning/plane.ts`): area from the property polygon on the plane (43 Prince Edward Ave 624 m²; the layer's Web Mercator `Shape__Area` is ~45% high and is never used). `geometry.ts` (WGS84 area) removed.
- **Boundaries** (`boundaries.ts`): each boundary segment is classified by a point 1.5 m outside it: neighbour lot, named road corridor, or other. Frontages ≥ 3 m get a role (primary from the address; a second road is corner or rear by angle; lanes from the road hierarchy or name). Site type: mid-block, corner, street plus rear lane, street plus rear road, no road. Width at 3, 4.5, 5.5, 6, 7.5 and 9 m back from the primary frontage. Cadastre values are indicative: a deposited plan or survey outranks them.
- **LMR screen** (`lmr.ts`, `data/lmr-stations.json`): straight-line distance to the 99 LMR stations on the department's list (retrieved 12 Dec 2026, status VERIFY against Schedule 11) and to the Town Centres Map layer. No station within 1,100 m (800 m walk plus a 300 m entrance allowance) and no centre within 800 m → "Outside" (arrives confirmed: a straight line can't be longer than the walk). Otherwise "Couldn't check: walking distance needed", resolved by recording the department's viewer answer and date on Site & planning.
- **New lookup layers:** Clause Application map (local provisions, e.g. CB "Area 2"), lots, road corridors, road lines, railway stations, Town Centres. Fixed a 5a bug: the property layer can return the same property twice, which made some addresses "not found".
- **Findings:** Clause Application area, street frontage, site type, width at the building line, low and mid-rise housing.
- **Proposals:** frontage (from the cadastre) and `fact:*` proposals; new outcome `outranked`. Lot Size Map stays a fact (`lotSizeMap`) alongside `minSub`.
- **Site & planning:** a Site facts section (Confirmed ticks; the LMR viewer's answer and date), and "Measured from" for site area and frontage (Entered by hand / Deposited plan or survey).
- **To resolve:** unconfirmed facts; the LMR "walking distance needed" item until the viewer answer is recorded. A missing Clause Application map isn't an item (most LEPs have none).
- **Fixtures:** re-recorded Earlwood, Marrickville, Gerringong; new Minnamorra, Bayview, 59 Neville (cadastre 540 m²; the DP's 551.3 m² outranks it in the tests).
- **Docs:** `docs/research/lmr-nominated-stations-and-centres.md` committed as received.

## Package A1: App shell, site overview, deleting sites (12 Dec 2026, branch `package-a1-layout`)

Plan approved 12 Dec 2026 (Package A in three parts: A1 shell + overview + delete, A2 stages + step view, A3 pipeline). Decisions: `docs/decisions/ux-principles-and-stages.md`. No engine change: no `ENGINE_VERSION` bump; benchmarks, the reference comparison and the pinned duplex hashes pass, and no stored result changes.

- **Docs committed as received:** `docs/HANDOVER.md`, `decisions/`, `research/`, `design/mockups/`. Reference material for Package B, also as received: `council-canterbury-bankstown.md`, `handover-pathway-engine-build.md`, `pathway-engine-and-council-rule-packs.md`, `precedents/earlwood-cb-area2.md`, `state-rules-cdc-and-lmr.md`.
- **Migration** `20261212064007_sites_delete_admin_only.sql` (staging and production 12 Dec 2026, production with the owner's approval; production types identical to staging's):
  - `sites_delete`: Admins only (with 2FA, through `private.is_admin`). Analysts could delete their own sites before. Child delete policies unchanged.
  - `api_usage.site_name`: the site's name, set on insert by a trigger, backfilled, locked; kept after the site is deleted.
- **App shell:** olive header, "JACulator" (organisation "JAC Projects" beneath), nav Sites · Precedents · Admin (Admins only). On a phone, name, Password and Sign out fold into an Account menu. Page titles say JACulator (the authenticator app label is unchanged, so existing 2FA entries still match). Content width up to 72 rem.
- **Precedents:** a placeholder page until Package B.
- **Site pages:** `/sites/[id]` is now the overview; the editor moved to `/sites/[id]/quick` and `/sites/[id]/full?tab=…`; Research has its own page, `/sites/[id]/research` (planning lookup, Claude research, differences, earlier research; Viewers get a note). A site menu (Overview · Quick screen · Full analysis · Research) sits under the site header. Old `/sites/[id]?tab=x` links redirect. "Move to full analysis" / "Back to quick screen" follow the saved mode and go to the matching page.
- **Overview** (Main mock-up):
  - summary card: verdict pill (uppercase; "No verdict" in outline), why it's held ("Held at Marginal by 1 unconfirmed value"), profit, margin on cost, max offer at the target (residual land value), equity IRR, out-of-date marker;
  - pathway: Dual occupancy for two-dwelling sites, "Semi-detached (Torrens) · coming soon" disabled; Townhouses for townhouse sites. "Duplex" no longer shows on site pages (the Sites list follows in A3);
  - top 3 risks (HIGH / MEDIUM / LOW) and next 3 actions as buttons;
  - detail sections collapsed to one line each (Planning and controls, Product, Sales, Costs, Finance and programme, Research), each opening to the read-only panel and an Edit/Open link;
  - **To resolve** box (`src/lib/sites/to-resolve.ts`): differences (lookup and research, waiting for Accept or Reject), unconfirmed values (site area, frontage, controls, researched fields and checklist items, research sales), flags (failed standards, variations sought, checklist issues, prohibited, the existing "still to resolve" flags), gaps and couldn't check (missing values, the map's "not on the map" / "couldn't check", engine reasons not already explained), possible duplicate sales. A control with a confirmed value drops its "not on the map" or "couldn't check" item (owner's change after review; the Research page still shows what the map said; hazards always stay). One line each, linking to the exact field (`#field-…`, `?tab=`), the Research page or Sales. Sources show their name only. Viewers get only what they can read.
- **Admin → Sites** (`/admin/sites`, Admins with 2FA): every site with what it holds; "Delete…" opens a dialog that names the site, lists what goes with counts (scenarios, sales, research runs; lender terms and reports when there are any), says it can't be undone and what's kept, with a red "Delete permanently" and "Cancel". No typed name (owner's change after review). The server action checks the role and org again (`src/lib/sites/delete.ts`), RLS checks a final time, and the audit trigger records the delete against the Admin with the site's name. Permanent (owner's decision; no bin).
- **Spend:** a deleted site's spend shows "[name] (deleted)" on the Spend page and in the CSV (`siteLabel`).
- **Tests:**
  - unit: to-resolve, risks and next actions, section summaries, the verdict line, routes and old links, delete helpers, spend site labels (1,480 unit tests in all);
  - staging: only an Admin with 2FA can delete (not the Analyst owner, a Viewer, a forged role, an Admin without 2FA, another org's Admin); cascade; spend kept with its name and locked; the audit entry names the Admin and the site; Analysts still remove sales; New site's clean-up with the secret key (and that the Analyst's own login can't);
  - page tests: overview per role, To resolve links, old links, Research page, app shell, Precedents, Admin → Sites per role. `test:e2e`: 253 passed, 0 skipped.
- **Phone check (375 px):** screenshots of the Sites list, overview (with and without data, a section open), quick screen, full analysis, Research, the Viewer's overview, the Account menu, Precedents, Admin → Sites and the delete dialog. Fixes made from them: shorter source text in To resolve, one item per field, and a fade with an arrow (tap to scroll) at the edge of the site menu and the Full analysis tabs when there's more (`src/components/scroll-row.tsx`).

## Phase 5c-2: Claude research (9 Dec 2026, branch `phase-5c-research`)

**After the owner's preview run (9 Dec 2026):**
- **Source chips (preview feedback):** each source is now a single chip: the website's name and a new-tab icon, with the full URL only as the tooltip. A sale's several sources form a row of chips. Chips are 44 px tall on a phone and keyboard-focusable with the focus ring. No raw URL is shown anywhere. In the Sales editor, the URL is edited only under "Edit link" / "Add a link". Source descriptions are shown without the host (`sourceText`).
- **Clickable sources:** one `SourceLink` everywhere a source is shown: the Research panel, the planning lookup, field sources, earlier research and the Sales tab (read-only table and editor). Links are http/https only, open in a new tab with `noopener noreferrer`, and are labelled with the website's name.
- **Duplicate sales:** the same property appeared 3 times (a hand-entered row with a description in its address, and two research rows). New matching rules are in research-brief "As built". Possible duplicates are flagged on the Sales tab, and merged rows keep every link.
- **Migration** `20261209091436_sales_evidence_source_urls.sql` (`source_urls text[]`, at most 20). Applied to staging and production (9 Dec 2026).
- **Staging clean-up:** `scripts/merge-duplicate-sales.mts` (staging only, dry run unless `--apply`) merged the research copy of 44A Bayview into the hand-entered row that's used in the price. That row only gained the link. 44 Bayview is kept and flagged.
- **Tests:**
  - Unit: link labels; matching, including 12A/12B, units and 44/44A; merging; the clean-up plan.
  - Staging: a sale on file that's used in the price is unchanged, gains the link, and leaves the engine's comparables as they were; one not used in the price has its gaps filled; 12A/12B stay separate; the 20-link limit.
  - Page tests: links and the possible-duplicate flag.

**Live check (9 Dec 2026, staging key, JAC Projects staging ledger):**
- **First attempt:** both requests were refused (400 "The compiled grammar is too large"), at no cost, and both reservations were released.
- **Fix, prompt version 5c-2.2:** plain JSON with the format in the cached instructions, one repair attempt, and a retry without an enforced format; the app and the script share this path.
- **Rerun:**

  | Model | Time | Cost | Searches | Fetches |
  | --- | --- | --- | --- | --- |
  | Opus 5.5 | 228 s | US$1.0867 | 12 | 15 |
  | Sonnet 5.5 | 127 s | US$0.4256 | 9 | 14 |

  Total US$1.5123 (A$2.34). The Console showed US$1.51, so cost tracking is verified; code execution isn't charged separately. Recordings: `fixtures/earlwood-live-opus.json` and `earlwood-live-sonnet.json`.
- **Owner decisions:**
  - Keep Opus 5.5 at medium; keep the A$12 reservation until after ITP 5.
  - Values that match the Portal show as "Matches Portal".
  - Tighter comparables, prompt version 5c-2.3: see research-brief "As built".

Migrations M5c-2 (`claude_research`) and `sales_evidence_source_urls` are applied to staging and production (9 Dec 2026, production with the owner's approval, after the preview check). Production's generated types are identical to staging's. No recalculation is needed: no request hash reads the new columns, and existing sales count as confirmed.
- **Migration** `20261209073321_claude_research.sql`:
  - `research_runs.kind` (backfilled) and a unique key (id, site_id)
  - `sales_evidence`: accepted, new_build, description, adj_reason, distance_m, sold_date_precision, address_key, seen_in and run_id (FK to a run of the same site)
  - one sale per address and month on a site
  - checks: research and paste sales must be confirmed before they're used in the price, and Claude sales are licensed
  - the first push failed, because the composite FK needed the unique key, and rolled back in full; the corrected file was approved and pushed
- **Research** (`src/lib/research/`, method in research-brief "As built (Phase 5c-2)"):
  - Opus 5.5 at medium effort, with web search and web fetch, a plain JSON answer (format in the cached instructions, one repair attempt), the refusal fallback and resumed paused turns
  - every answer is checked: ranges, links the run actually saw, planning values only from opened pages, sales tagged "seen in search only"
  - usage is priced per model from `usage.iterations`
- **The run** (`src/lib/sites/research-run.ts`):
  - **Before the call:** the A$12 reservation, then the planning lookup (one under 7 days old is reused, unless refreshed).
  - **The call:** Claude, then settlement at the actual usage, or release if no call was made.
  - **After the call:** sales are de-duplicated by normalised address and month and added unconfirmed, "Use in price" off, licensed, with distance and flags. Values go into the site under the 5a rules, with the Planning Portal as the authority for zone, FSR, height and subdivision lot size: a different research value is held as "Differs from the Planning Portal", with both values shown.
  - **Recording:** the run is audited (`research`, `{step: "claude", status, model, salesAdded}`) and the site's research status becomes done.
  - **Running:** the run continues after the response (`after()`, `maxDuration` 300 s) while the page polls step states every 3 seconds. A run silent for 6 minutes is marked failed and its reservation released.
- **Screens:**
  - **Research panel** (Analysts and Admins): Run research ("up to about A$12"), with an optional "Refresh the planning lookup first", the budget notice and live step states. It shows the summary, the differences to Accept or Reject (a sale difference updates that sale's price and date), what was filled, the listing (context only, never the purchase price), planning values with clauses and links, LMR, DCP, constraints, gaps, what the checks left out and the sources. No costs or prompts.
  - **Earlier research:** the old tool's research still shows, as "Earlier research (imported)".
  - **Sales tab:** research sales show "from research" and "Unconfirmed", their description and adjustment reason, new or established, month-only dates, "seen in search only", and far/old/not-located flags. They have a Confirmed box, and "Use in the price" stays off until it's ticked; the database refuses it too.
  - **New site:** "Run research now" (unticked).
  - **Viewers:** see no runs, costs or research sales.
- **Tests:**
  - **Unit:** reading responses, usage and fallback pricing, the checks, the call loop (resume, cost stop, refusal, cut-off), comparables (keys, de-duplication, distance, flags), research proposals (Portal authority, held differences, constraints), the panel view, and sale Confirmed parsing.
  - **Staging:** reserve → settle, the reused lookup, results into the site, sales and repeats, audit, Viewers, Confirmed before use (app and database), the sale difference, who may run it (including a forged role), the budget refusal (no figures for Analysts), a failed call released, a refusal settled, the stale run, and the M5c-2 constraints.
  - **Page tests:** the panel per role, the Sales tab, New site.
  - **Guards:** a test setup (`tests/no-paid-api.ts`) removes the key and makes any Anthropic request throw. The app under `test:e2e` has no key.
- **Live check** (run 9 Dec 2026, above): `npm run live:claude -- --confirm-spend [--record] [--org <uuid>] [--opus-only]`. It needs the flag, uses the staging key and project only, runs Earlwood on Opus 5.5 and then Sonnet 5.5 side by side, and stops before Sonnet if Opus cost over US$5.

## Phase 5c-1: Spend cap (8 Dec 2026, branch `phase-5c-research`)

Delivered (staging: migration applied 8 Dec 2026; production: applied 9 Dec 2026 with the owner's approval, after the preview check, and its generated types match staging's; no recalculation needed, since no request hash reads the new columns). No paid API call exists yet: the cap is built first.
- **Migration** `20261208102218_spend_cap.sql`:
  - `organisations.usd_aud_rate` (default 1.55, 1.0–2.5), and the cap limited to whole dollars from A$0 to A$1,000
  - `api_usage`, the spend record, which Admins can read and nobody can write directly
  - `reserve_spend`, `settle_spend`, `release_spend` (secret key only) and `spend_band` (Admins and Analysts: a band, never a figure)
  - `api_spend` rebuilt on `api_usage`
- **Cap design:** a paid call first reserves its worst case (A$12 research, A$1 paste; owner decision). The organisation row is locked while the month's settled costs plus open reservations are added up (Sydney time), so concurrent runs can't pass the cap together. The reservation is then replaced by the actual cost, or released if no call was made. A reservation that never settles keeps counting in full.
- **Pricing** (`src/lib/spend/pricing.ts`): Opus 5.5 and Sonnet 5.5 rates and web search (US$10 per 1,000) from the pricing page on 8 Dec 2026, priced model by model so a refusal fallback is charged at its own rates. An unknown model is charged at the dearest known rates and flagged.
- **Admin → Spend** (`/admin/spend`): this month against the budget, a meter, the 80% warning, settled and reserved amounts, runs left unsettled, and the run log: who, when, site, model, tokens, searches, fetches, US$ and A$ costs, and runs over the estimate.
- **Usage report by financial year** (added before the production dry run; no schema change):
  - **Financial year selector** on Spend (1 July to 30 June, Sydney time), defaulting to the current year. Shows totals by month and for the year in US$ and A$ (settled costs, each at its stored rate), reservations not yet settled, and that year's run log.
  - **Export CSV** (`/admin/spend/export?fy=2026`, Admins with 2FA): one row per paid call (date/time in Sydney, run kind, site, model, tokens, searches, fetches, US$ cost, rate, A$ cost, status, who ran it), then the monthly summary and total. Every export is recorded in the audit log (`export` on `api_usage`, with the year and row count) before the file is sent; if that fails, no file. Text that could run as a spreadsheet formula is defused.
  - The page and the file are labelled "Usage report: costs calculated from usage at the stored exchange rate. Not a tax invoice; use your Anthropic invoices for tax records."
- **Admin → Settings:** monthly research budget (A$) and exchange rate, saved together; audited by the trigger; conflict guard; nothing to recalculate.
- **Analysts** see "Near this month's research budget…" or "This month's research budget is used…" on the Sites list and New site (no figures). Viewers see nothing.
- **Tests:** unit tests for prices, costs, fallback pricing, the Sydney month, bands and the settings limits. Staging tests:
  - reserve, settle and release; 10 reservations at once against room for 2
  - a cap of A$0; each organisation has its own cap
  - bad requests refused; spend kept when a site is deleted
  - no user's own login (Admin included) can call the functions or write `api_usage`, and neither can the secret key directly
  - only Admins read the record and the view; `spend_band` per role
  - settings ranges in the app and in the database, the audit entry, forged roles, another org's Admin, the conflict guard
  - financial-year reads per role, newest first, with another year empty
  - page tests: the Spend page and the budget form per role, and the notice for Analysts and Admins but not Viewers
  - page tests: the FY report and the CSV export's content, headers and audit entry; Analysts, Viewers, an Admin without 2FA and signed-out visitors are redirected, and none of them is audited
  - unit tests for financial years (the Sydney midnight boundary), monthly totals, CSV quoting and formula defusing

  Totals: 1,363 unit tests; 212 database and page tests, 0 skipped.
- **Not covered by a test:** the month boundary inside the database (the clock can't be set from a test; the same Sydney-month rule is unit-tested in TypeScript).

## Phase 5a: Planning lookup (7 Dec 2026, branch `phase-5a-planning`)

Delivered (staging and production: migration applied 7 Dec 2026, production with the owner's approval after the preview check; no recalculation needed, since no stored result changes):
- **Migration** `20261207094850_research_provenance.sql`: `sites.field_meta` (source and Confirmed flag for researched zone, council, lot/DP, permissibility, pathway, location and checklist items; no entry means confirmed, so no request hash moves) and `research_runs.inputs`, `steps`, `proposals`. Shape checks; no new policies or grants.
- **Planning lookup** (`src/lib/planning/`): NSW address point, lot/DP and site area from the cadastre, zoning, LEP, FSR, height, minimum subdivision lot size, heritage, flood, bushfire, acid sulfate, landslide, aircraft noise, coastal and an indicative low and mid-rise note, each with its source link and the date. Retries the Portal's intermittent errors; a layer that still fails makes the run "partial". Free, no API key.
- **What the map says:** every value and hazard is shown as "Found on map", "Not affected per map (confirm via s10.7)" (a hazard layer read with nothing mapped) "Not on the map — check the LEP/DCP or council" (no value, several values, set by clause) or "Couldn't check — the map didn't load. Look up again." (shown solid, distinct from the rest), with what happened on the site. A missing or unread value never reads as clear.
- **Never overwrites:** empty values are filled, unconfirmed; any value already on the site (confirmed or not) is kept, and the lookup's value waits as a difference to Accept (written unconfirmed) or Reject. Each run is stored in `research_runs` and audited.
- **Screens:** a Planning lookup panel on the quick screen and the Research tab (button, filled values, differences, gaps, layers checked, attribution); Analysts see someone else's shared site's lookup read-only, Viewers don't see runs. Site & planning shows each researched value's source with a Confirmed box (changing the value unticks it); the read-only panels show the source and the Unconfirmed pill. New site suggests NSW addresses as you type and can run the lookup when the site is created (ticked by default).
- **No `ENGINE_VERSION` bump:** results don't change; benchmarks and the pinned duplex hashes pass.
- **Tests:** unit tests on recorded fixtures for the address, geometry, ArcGIS client, lookup, interpretation, proposals, field meta and edits; database tests on staging (fill, differences, partial and failed runs, each role, a forged role, Viewers can't read runs, Accept/Reject and conflicts, Confirmed ticks, the shape check); page tests for the panel, the Confirmed boxes, the Viewer's Unconfirmed values and New site. `npm run live:planning` is the manual live check (`--record` refreshes the fixtures).

## Phase 4c-2: Townhouses in the app (6 Dec 2026, branch `phase-4c-townhouses`)

Delivered (staging and production: migration applied 6 Dec 2026, production with the owner's approval; no recalculation needed, since no stored result changes):
- **Migration** `20261206061708_sites_variations_site_per_dwelling.sql`: widens the `sites_variations_shape` check to allow `sitePerDwelling`. No new columns, policies or grants.
- **Development types in the app** (`src/lib/sites/dev-types.ts`): one config per type holds the exits, controls and their labels, variable tests, product fields and lines, defaults and wording. The duplex config reproduces the pre-4c behaviour exactly (the pinned duplex request hashes still pass).
- **New site:** choose Duplex or Townhouses (fixed from then on) and, for townhouses, 3 to 12 dwellings. The townhouse scenario starts as "Townhouses – sell all", Strata terraces, Premium, with the product lines set from the dwelling count.
- **Townhouse screens:** Product (dwellings, layout, title, quality, beds, baths, cars), Sales (exit "Sell all" / "Sell all but N, keep N", dwellings kept, sales timing at the end or staged), Site & planning (adds min site area per dwelling, "Multi dwelling housing" wording), Costs (notes on contributions and land tax), quick screen (dwellings). The results show the interest saved when sales are staged. Variation sought works on site area per dwelling.
- **Sites list** has a Type column; the site page shows the type.
- **Settings:** a townhouse target margin next to the duplex one. Saving it changes only `targetMarginByType.townhouses` and recalculates the results it put out of date; duplex results don't move.
- **No `ENGINE_VERSION` bump:** no stored duplex result changes, and there were no townhouse sites before.
- **Townhouse benchmark:** the owner signed off the worked example (6 Dec 2026). `docs/benchmarks-townhouses.json` holds its figures, generated from the script's printed output (not from the engine), for sales at the end and staged; `src/lib/engine/benchmarks-townhouses.test.ts` checks every value to $1 / 0.0001, the staged settlements, that the product rules and townhouse defaults give exactly the benchmark's inputs, and that the standards pass.
- **Tests:** unit tests for the type configs, townhouse rows through request, results and editing (the worked example reproduced from database rows); database tests on staging for creating and editing townhouse sites under each role, refusing values of the other type, a variation on site area per dwelling, and the townhouse target; page tests for New site, the Sites list type, the townhouse screens for the owner and a Viewer, and the Settings form.

Open items:
- End-unit premium for terraces (deferred), and contributions as a per-site check against the council's plan (both carried from 4c-1).

## Phase 4c-1: Townhouse engine and staged sales (6 Dec 2026, branch `phase-4c-townhouses`)

Delivered (engine only: no database, schema or Vercel changes; the app still treats townhouses as "not available yet" until 4c-2):
- **Townhouse module** (`src/lib/engine/townhouses/`), registered in `MODULES`, with the owner's approved placeholder rates (calc-spec §10, §12 T-1 to T-7):
  - product: 3–12 dwellings, three layouts, Strata / Community / Torrens, quality, beds, baths, cars. `applyTownhouseProduct` sets build rate, GFA (capped at FSR), title creation, common works, contributions, and architect and services (base + per dwelling)
  - exits "Sell all" and "Sell all but N, keep N"
  - standards: permissibility, site area, site area per dwelling (new, where the control is set), frontage, FSR, height, and Torrens lots (Torrens title only). Unconfirmed values and variations work as for duplex, including on site area per dwelling
  - defaults: townhouse programme 4/12/3 and costs take precedence over the org's duplex-sized settings. The target is `targetMarginByType.townhouses`, falling back to `targetMarginPct`
- **Staged sales** (`core/sales-timing.ts`, calc-spec §9): `salesTiming: "end" | "staged"`. Townhouses default to "end"; staged is an option per scenario. Whole dwellings settle evenly over the selling months; proceeds repay principal first, which saves interest; both IRRs use the settlement months. Works with both draw methods. Duplex refuses staged sales and never passes the key.
- **Shared rules moved to core:** the unconfirmed and variation marking and the sale price evidence check (`core/standards-marks.ts`). Duplex results unchanged.
- **Worked example** (`docs/worked-examples/townhouses-4.*`): 4 strata terraces, step by step, with monthly cash flows (CSV) and an independent script written from calc-spec. The engine agrees with it to the cent. (Signed off in 4c-2.)
- **No `ENGINE_VERSION` bump.** No stored result could change. New pinned tests (`src/lib/sites/request-hash-pins.test.ts`) hold the duplex request hashes at their pre-4c values, which were checked against `main`.
- **Tests:** 1,184 unit tests (86 new): townhouse product, standards, module, defaults and verdicts; staged-sales arithmetic; staged sales in calc (average and S-curve, kept dwellings, no selling period); property tests with staged sales (price, build rate, and never less profit than at end); duplex refusing staged sales; pinned duplex hashes. Benchmarks and the reference comparison unchanged.

Open items:
- End-unit premium for terraces (deferred).
- Contributions ($20,000 per additional dwelling) are a per-site check against the council's contributions plan.

## Phase 4b-3: Target margin setting, site area and frontage flags, phone layout (6 Dec 2026, branch `phase-4b3-settings`)

Delivered (staging and production: migration applied, 6 Dec 2026; saved results still current on both, so no recalculation needed):
- **Migration** `20261206031519_sites_area_frontage_flags.sql`: `sites.site_area_accepted` and `sites.frontage_accepted` (boolean, default true) and `site_area_source` / `frontage_source` (text). Existing rows count as confirmed, so request hashes and saved results don't change. No new policies or grants.
- **Settings** (`/admin/settings`, Admins with 2FA; Admin menu: Users | Settings): the target margin on cost only, 5% to 50% in steps of 0.5%.
  - Saving changes only `organisations.defaults.targetMarginPct` and is audited.
  - Then every site in the organisation is recalculated with the Admin's own client, and the page reports how many.
  - Refused with "Someone else changed the settings. Reload to see their changes." if they changed since the page loaded.
- **Site area and frontage Confirmed flags:** a source and a Confirmed checkbox on the Site & planning tab; a Confirmed checkbox on the quick screen; an **Unconfirmed** pill (and the source) on the read-only pages, Viewers included. An unconfirmed value makes the tests that use it unresolved (verdict Marginal at best).
  - New sites start with both unconfirmed, source "Entered on New site".
  - **Changed from 4b-2:** changing a value (site area, frontage or a planning control) now unticks its Confirmed box; the user re-ticks it before saving once checked. Changing only the source leaves it ticked.
- **Phone layout:** verdict, profit and margin at the top of the site page, linking to the results; comparable sales as cards; standards test rows stacked; the tab bar fades at the edge and scrolls the current tab into view; a smaller sensitivity grid; full-width Save and Discard.
- **Tests:** 1,098 unit tests; 159 database and page tests on staging, 0 skipped. New tests cover the setting under each role (forged roles and another org's Admin write nothing), other defaults kept, every site recalculated and current, the audit entry, the conflict guard, the flags through each tab, New site starting unconfirmed, the Settings page's access, the Unconfirmed pill for the Viewer and the sales cards without licensed sales.

Open items:
- After deploy the owner unticks the two placeholder imported frontages in the app.
- The phone layout and the unticking rule are checked on the preview by the owner; no test drives a browser.

## Phase 4b-2: Editing, New site, variation sought (6 Dec 2026, branch `phase-4b2-editing`)

Delivered (staging and production: migration applied and results recalculated with engine 1.2.0, figures unchanged):
- **Migration** `20261206012051_sites_variations.sql`: `sites.variations jsonb not null default '{}'`, with a check on shape and keys. No new policies or grants (the `sites` policies and table grants cover it; the audit trigger records it).
- **Engine 1.2.0:** variation sought on a failed standard (calc-spec §12, V-4b). Benchmarks and the reference comparison unchanged.
- **Editing** (Admins; Analysts on sites they created): Site & planning, Product, Sales, Costs, Finance and the quick screen, each with Save per tab, a live preview calculated in the browser, an "Unsaved changes" marker, Discard, and a warning before leaving with unsaved changes.
  - Development standards have value, source and an explicit **Confirmed** checkbox that the user ticks (it doesn't tick itself).
  - Sales: add, edit and remove, with Use in the price and Licensed flags.
  - A changed product applies its cost lines (build rate, GFA, subdivision, extras) from the organisation's build rates.
  - Refused with "Someone else changed this site. Reload to see their changes." if the site changed since the page loaded.
- **Variation sought:** "Seek variation" on a failed standard (clause defaulting to cl 4.6, required note, the reminder "Check the LEP doesn't exclude this standard from cl 4.6."), "Clear variation", and "Fails: variation sought" with the note for everyone, Viewers included.
- **Status select** and **Move to full analysis** (sets a Screening site to Full feasibility) / **Back to quick screen** (mode only).
- **New site** (`/sites/new`, Analysts and Admins): name, address, site area, frontage; private unless "Share with the organisation" is ticked; quick duplex scenario from the defaults; planning controls empty and unconfirmed; permissibility "Check". A failed step deletes the site again.
- **Results out of date** wherever saved results show: the site page (Viewers included) and the Sites list. For Viewers the check runs server-side and returns only a yes/no, after their own RLS client confirms they can read the site.
- **Tests:** 1,090 unit tests; 148 database and page tests on staging, 0 skipped. New database tests cover each tab's save under RLS, a forged role writing nothing, the conflict guard, audit entries (create/update/delete), variations (including the database check), mode and status, New site (rollback, no forged owner) and the out-of-date check returning booleans only.

Open items:
- The live preview and the save flow are covered by unit, database and page-render tests, not by tests that drive a browser.

## Phase 4b-1: Site page and results, read-only (6 Dec 2026, branch `phase-4b1-site-view`)

Delivered (no schema or Vercel changes; stored results written on staging only):
- **Site page** `/sites/[id]`: the quick screen or the full analysis, one at a time, following the scenario's mode, as the current tool did.
  - Full analysis tabs: Research, Site & planning, Product, Sales, Costs, Finance (`?tab=`), plus results (KPIs, cost bar, 5×5 sensitivity grid, cost detail).
  - Read-only for now (editing is 4b-2). Unconfirmed values carry an **Unconfirmed** pill. The target margin shows as an organisation setting.
  - Access: `requireUser()` plus RLS. A site someone can't read shows "Site not found", the same as a missing one. Viewers don't see research or licensed sales, and always see the saved results.
- **Sites list:** names link to the site page; verdict, profit and margin on cost from each site's saved results ("Not calculated" when none).
- **Engine 1.1.0:** unconfirmed values make the tests that use them unresolved (calc-spec §12, Q3-4b). Relative imports now carry `.ts` extensions so scripts can load the engine. Benchmarks and the reference comparison unchanged.
- **Stored results** (`scenarios.results`, data-model "Stored results") with an engine version and request hash for staleness.
- **`npm run recalc:results`:** backfill, dry run by default. Run on staging (3 sites written, all current afterwards); production not yet run.
- **`npm run test:e2e`:** builds against staging, starts the app and runs the database and page tests; the page tests fail rather than skip.
- **Fixes found on the way:** session reads now call `connection()` first (Supabase read the clock inside the runtime App Shell prerender); page tests sign in once per user (Auth rate limit) and restore the membership the removal test deletes.
- **Tests:** 1,053 unit tests, including both `benchmarks.json` sites checked value by value (and every grid cell) after the store-and-read round trip; 124 database and page tests on staging, 0 skipped.

Open items:
- Results backfill on production, on separate approval.
- Consider a target margin per development type when townhouses are built.

## Phase 4: Calculation engine, duplex (6 Dec 2026, branch `phase-4-engine`)

Delivered (code only: no database, schema or Vercel changes):
- **Engine** in `src/lib/engine/`. It is pure TypeScript, with no React, Supabase or I/O.
  - **Core:** NSW transfer duty with tables by financial year (`NSW-2026-27`, data in `core/duty-tables.ts`), sales evidence statistics, development costs, finance (average draw: equity first, simple interest, capitalised), monthly project and equity cash flows, IRR, GST margin scheme, profit and margins, residual land value, break-even price, and the 5×5 sale-price × build-cost grid.
  - **Verdicts:** quick and full, Go / Marginal / No-go.
  - **Inputs:** strict checks and `withDefaults` (scenario → org settings → spec defaults).
  - **Any dwelling count:** core takes `dwellings` and `sold` as numbers, so townhouses can reuse it.
- **S-curve option** (`drawMethod: "sCurve"`, off by default): a sine-squared construction draw with interest compounding monthly on the drawn balance. The full definition is in calc-spec §9. On the two benchmark sites it raises interest by about 1%.
- **Duplex module:** exits 'Sell both' / 'Sell one, keep one' (any other label is refused), product rules (`applyDuplexProduct`) and the six standards tests.
- **Townhouses:** a registered slot (`DevTypeModule` contract). It reports "not available yet" until a later package builds it.
- **Entry point:** `runFeasibility(devType, { inputs, site, checks }, options)`.
- **Approved decisions** (calc-spec §12):
  - duty on a threshold uses the lower bracket, as the current tool does
  - the height test now uses a `proposedHeight` input (default 8.5 m), so it can fail
  - "Review" is renamed **Marginal**
  - `mBuild` must be at least 1 month
  - the "Sample comp" rule is dropped
  - unknown exit labels are refused
- **Tests:** 848 new unit tests (994 total):
  - **Benchmarks:** `docs/benchmarks.json` reproduced for both sites, every value and grid cell. Worst gaps are $0.48 and 0.00005, the same as the current tool's (rounding in the file).
  - **Reference comparison:** `reference-engine.js`, loaded unchanged, gives identical results over 500 seeded random scenarios. The comparison covers RLV, break-even, sensitivity and the standards tests.
  - **Unit tests** for every module, including those listed in calc-spec §11.
  - **Property tests:** a higher price never lowers profit, and a higher build rate never raises it, under both draw methods.

Open items:
- **GST modes** (`gstMode`: full GST / none) are deferred. They're needed before any deal that doesn't use the margin scheme. Also deferred: `timeAdjustComps`, and `stagedSales` for townhouses.
- The engine isn't wired into the app yet. The Sites list still shows "Not calculated".

## Phase 3c: Site import and Sites list (5 Dec 2026, branch `phase-3-auth`)

Delivered (staging and production):
- **Import script:** `scripts/import-sites.mts` (`npm run import:sites`), with the mapping in `src/lib/import/`.
  - Reads the current tool's exports and the owner's corrections from `docs/import/`, which is git-ignored and never committed. No site details are in code or tests.
  - Dry run by default; writes only with `--apply`.
  - Refuses on a project mismatch, an owner who isn't a JAC Projects Admin, any validation error, or an open "pending" correction.
  - Fixed (name-based) ids, so a re-run skips sites already imported and never overwrites. Refuses a different site at an existing address.
  - A site that fails partway is deleted again, along with its child rows.
- **Approved import decisions:** status Full feasibility, research done, visibility organisation, owner the importing Admin. Sale months are stored as the 1st of the month. Comparable land or floor areas of 0 become null.
- **Owner corrections applied in the import** (recorded in the git-ignored corrections file; figures not repeated here):
  - one site: permissibility imported as "Check" (zoning not confirmed)
  - one site: heritage check imported as "Not checked"
  - one site: frontage corrected to the researched figure (the export held a test value), and its setbacks check set to "Needs review" (needs a cl 4.6 variation; explained in the existing note)
  - two sites: placeholder or assumed controls imported with `accepted: false`
  - purchase prices and price overrides kept as exported (the owner's latest edits)
- **Sites page (`/`):** name, address, status, verdict ("Not calculated" until the engine exists) and last updated (Sydney time), newest first. Table on wider screens, cards on a phone. Empty and error states. RLS decides who sees which sites.
- **Tests:**
  - 42 new unit tests (146 total): validation, mapping, corrections, name-based ids, dates, status labels
  - 11 new staging tests (106 total): import, no re-import or overwrite, address conflict, cleanup after a failure, who can see imported sites, and the Sites list per role
- **Staging import (5 Dec 2026, after approval):** 3 sites, 3 scenarios, 3 research runs, 13 sales. Checked read-only; a repeat dry run skips all three. The owner checked the Sites page, including the phone layout.

- **Production release (5 Dec 2026):** PR #4 merged to `main` (`424b4b8`) and deployed; the owner saw "No sites yet" before the import.
- **Production import (5 Dec 2026, after separate approval):** the dry run matched staging. Then 3 sites, 3 scenarios, 3 research runs and 13 sales were imported. Checked read-only, including that the corrections were applied; a repeat dry run skips all three. The owner confirmed the live Sites page shows all 3.

**ITP 3 (Phase 3 hold point), 5 Dec 2026:**
- **Cross-organisation isolation** and **Viewer can't edit:** covered by the staging tests (`npm run test:db`).
- **Existing sites imported:** done on production (above).
- **No secrets in the browser:** passed. Searched for the production and staging secret keys, the `sb_secret_` prefix and the name `SUPABASE_SECRET_KEY`. Results reported as found / not found only; no key material was printed.
  - local production build, browser bundles (`.next/static`, 22 files): none found
  - local production build, prerendered HTML and RSC payloads (50 files): none found
  - local production build, server code (211 files): neither key value found (server code may name the variable; it doesn't hold the value)
  - live site (https://feaso-platform.vercel.app): 7 pages and every static file they load, including chunks loaded from other chunks (18 files): none found
  - controls: text from a client component was found both locally and live, so the searches did read the bundle contents
  - limit: signed-out pages redirect, so the live scan didn't reach chunks used only by signed-in pages (e.g. Admin → Users). Those are covered by the local build, which used the same production settings.
- **Phase 3 approved by the owner** on the strength of this check.

Open items (carried forward):
- **Email delivery** and **forgotten password** (see Phase 3b).
- **Move `docs/import/` out of the project folder.** The data now lives in the platform; keep the files somewhere private outside the repo.
- **Frontage "accepted" flag** for the site edit screen (two imported frontages are placeholders). No schema change yet.

## Phase 3b: Authentication (1–2 Dec 2026, branch `phase-3-auth`)

Delivered (staging and production):
- **Sign-in:**
  - email + password with one generic error message
  - "email me a sign-in link" (`shouldCreateUser: false`, so it can never create an account)
  - sign out (this device only)
  - invite-only; there's no sign-up page
- **Protection, in three layers:**
  - `src/proxy.ts` (Next 16 proxy) refreshes the session and sends signed-out visitors to `/login?next=…`
  - `src/lib/auth/session.ts` (`requireUser`, `requireAdmin`) does the real check in every page and action
  - RLS is the final gate
- **Two-factor (TOTP) for Admins:** `/auth/mfa` handles both set-up (QR code + key) and the code prompt. Supabase's own QR image is used, re-encoded, so no `qrcode` package was needed. Migration `…_admin_requires_mfa` also enforces it in the database: an Admin who hasn't passed 2FA has no data access.
- **Email links:** `/auth/confirm` verifies links (`token_hash` or `code`) when the user presses **Continue**, so email scanners can't use up one-time links.
- **Email-dependent options are hidden** behind `NEXT_PUBLIC_EMAIL_LINKS` (off): "Email me a sign-in link" on `/login` and "Send invite email" on the Admin page. Their server actions refuse while it's off. Reason: the free plan can't edit email templates (see Open items).
- **Passwords:** `/auth/set-password` handles new and changed passwords (12–72 characters).
- **No membership:** signed-in users without one see `/no-access`.
- **Admin → Users page:**
  - member list with email, last sign-in and 2FA status
  - invite by **copy link** (sending invite emails is hidden until email delivery exists)
  - set role
  - remove (delete membership + ban sign-in)
  - new link for invitees who haven't signed in yet (enforced on the server: `newLink` refuses anyone who has already signed in, so it can't be used to sign in as them)
  - re-inviting someone who has signed in before restores them without a link; they use their existing password
  - every link generated there is recorded in the audit log, and withheld if it can't be
  - links expire after 24 hours (OTP expiry 86400 s, set by the owner)
  - the Supabase status badge moved here from the old home page
- **First Admin:** `scripts/bootstrap-admin.mts` (`npm run bootstrap:admin`) works only while the org has no Admin. It prints a one-time link and never handles a password.
- **Staging runner:** `npm run dev:staging` (`scripts/dev-staging.mts`) runs the app against staging and refuses to start on production. `build` / `start` modes are available.
- **Tests:**
  - 95 new unit tests (104 total): route rules, safe redirects, 2FA steps, invite validation, link building, site URL, TOTP against the RFC test values
  - 20 new staging tests (95 total in `npm run test:db`, including the TOTP checks): 2FA enforcement, Supabase link behaviour, and page access per role against a running staging app (`E2E_BASE_URL`)

Open items (carried forward):
- **Email delivery** — decide between a **Send Email Hook + Resend** and **Supabase Pro** (custom SMTP plus template editing). Supabase's free plan can't edit email templates, so the template step was skipped. Not built yet. Until then: passwords only, and invites by copied link.
- **Forgotten password** — needs email delivery. Until then a stuck user is handled by an admin reset script, to be written when needed.

Done by the owner (2 Dec 2026): staging rehearsal and walkthrough (all passed), production dashboard settings, `NEXT_PUBLIC_SITE_URL` on Vercel (Production), and staging values for Vercel Preview.

Migration `20261201111116_admin_requires_mfa` applied to production on 2 Dec 2026 after approval; checked read-only.

Released to production on 2 Dec 2026: PR #3 merged to `main` (`6cd00b2`) and deployed, then the owner ran the first-Admin bootstrap. Owner confirmed sign-in, 2FA set-up, and the code prompt after signing out and in. Read-only checks: 1 user, 1 JAC Projects Admin, 1 verified TOTP factor, the membership creation audited, and RLS on every public table.

## Phase 3a: Database (1 Dec 2026, branch `phase-3-auth`)

Delivered:
- **Supabase CLI** (`supabase` dev dependency, v3) and the `supabase/` folder. Migrations target a project explicitly with `--remote=<ref>`, so no `link` step is needed.
- **7 migrations**, applied to staging, tested, then applied to production:
  1. `organisations_memberships`: tables, role helpers in the `private` schema, the last-Admin trigger
  2. `site_tables`: sites, scenarios, research_runs, sales_evidence, lender_terms, reports, with same-org foreign keys and locked key columns
  3. `audit_log`: table, automatic create/update/delete/publish triggers, `log_event()` for export/share/research
  4. `rls`: RLS on every table, policies per `data-model.md`, no anonymous access
  5. `api_spend_view`: monthly research spend per org
  6. `seed_jac_projects`: "JAC Projects" with the default rates and settings
  7. `api_grants`: explicit Data API grants (see Notes)
- **Database tests** (`npm run test:db`, 67 tests) run against the staging project only:
  - users in a second org can't read or write our rows
  - Viewers can't write anything
  - Analysts are kept apart from each other's private sites; Admins can read and edit everything
  - the last Admin can't be removed
  - the audit log records changes and can't be tampered with
  - anonymous callers read nothing
- **Production guard** (`src/lib/supabase/project-ref.ts`, unit-tested): the database tests refuse to run unless `.env.test.local` points at the declared staging project and not production.
- **Generated types:** `src/lib/supabase/database.types.ts`.
- **`.gitignore`:** now covers `docs/import/` (real site exports, read locally by the 3c import script only) and the CLI's local state.

Notes:
- **Missing grants:** these Supabase projects grant no table access to `anon`, `authenticated` or `service_role` by default. The first staging test run failed with "permission denied" until migration 7 added explicit, least-privilege grants. New tables always need grants as well as RLS.
- **Approved additions** beyond the tables in `data-model.md`: same-org foreign keys, the `research_runs.status` check, the last-Admin trigger, `api_spend` as a view. Also added: a unique `reports.public_token` and locked key columns. All are documented in `data-model.md` → "Implementation notes".
- **Production check:** verified read-only after the push. 7 migrations recorded; RLS on all 9 tables; policies, grants and function permissions as designed; the seed row present. The production types are identical to staging's.

## Phase 2: Site establishment (30 Nov 2026, branch `phase-2-setup`)

Delivered:
- Next.js 16.4 app (TypeScript, App Router, `src/`), Tailwind CSS v4, ESLint.
- JAC Projects theme: cream #F3EBDD background, olive #313D2A, tan #9C8462 accent, Jost font. Visible keyboard focus.
- Supabase wiring:
  - `.env.local` placeholders (git-ignored) and a matching `.env.example`
  - a server-side status check on the home page, using the Auth health endpoint (no tables needed)
  - client helpers: an RLS server client, plus a secret-key admin client guarded by `server-only`
- Home page: "Initial Feaso" with a Supabase status badge (connected / not connected / not configured).
- Vercel: `vercel.json` pins functions to `syd1`.
- Vitest, with one smoke test (`src/lib/supabase/config.test.ts`) and `npm test`.
- `CLAUDE.md`: stack, structure, how to run, standing rules.

Notes:
- `@types/node` is pinned to v24 to match Vercel's Node 24 LTS (Vitest 5 requires ≥ 22).
- No database schema or migrations yet. Schema work needs approval per `data-model.md`.

Still to do in this phase:
- Owner fills in `.env.local` and confirms that the badge shows "connected".
- Connect Vercel to the repo and add the 3 environment variables.
