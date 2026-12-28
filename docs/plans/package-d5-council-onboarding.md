# Package D5: council onboarding tool — plan

Status: **approved by the owner** (27 Dec 2026), with the answers in §15. D5a is built, tested and accepted by the owner (`docs/research/council-reader-test/README.md`); each later phase and every paid run needs its own go-ahead. D5b is live. D5c is built (28 Dec 2026), with the owner's changes of that day (§6, §16); preview passed, migrations on production.

## 1. What the code allows today
- Packs are six JSON files, loaded once as a fixed list (`PACKS`). About ten modules read that list directly, some of them in the browser. In-app packs mean passing packs in with the site instead.
- Packs fill controls only during a lookup. The pathway comparison, permissibility and To resolve read the pack live.
- Pack behaviour depends on fields a person set by hand (`measure`, `control`, `envelope`, routes, modelled months). Claude shouldn't decide those.
- `pack-check.ts` fails if the Inner West pack loses its `lot_pattern` rules, which the new DCP may well do. It must cope first.
- Two things asked for have no place in the schema yet: cl 4.6 exclusions (every LEP standard is treated as variable up to 10%) and council flood, noise and acid sulfate provisions.
- Packs are used for two-dwelling sites in R2 only.

## 2. Phases
Each phase is its own branch, preview and merge.

| Phase | Delivers | Migration | Paid |
| --- | --- | --- | --- |
| **D5a Extraction and Randwick test** | Prompt, answer format, checks, pack assembly, comparison report. Run by a script on local PDFs. No screens | none | Randwick run, on approval |
| **D5b Packs from the database** | Packs passed in with each site; version table; built-in files still the base. No visible change | 1 | none |
| **D5c Upload, read, review** | Admin → Councils: documents, page choice, cost before each read, rule-by-rule review, gaps, test addresses | 2 | made-up documents only |
| **D5d Preview, publish, roll back** | Before and after for every site, start dates, version history, rollback, export | none | none |
| **D5e First real use** | Inner West DCP 2027 through the tool | none | on approval |

D5a comes first because it decides whether the rest is worth building. If Randwick doesn't pass (§8), we stop and reconsider before any screen or table exists.

## 3. Storage: recommendation
| | A. Database versions | B. Generate a file for a Claude Code PR |
| --- | --- | --- |
| Admin can publish alone | yes | no: needs a PR, tests and a deploy |
| Rollback | in the app, at once | revert and redeploy |
| Before and after on live sites | in the app | separate script |
| Checked by the full test suite | no: the same validation runs at publish instead | yes |
| History | version rows, audited | Git |
| Work | more (D5b) | less |

**Recommend A, with the built-in files kept.**
- The two state packs stay in the repo only: the code relies on particular rules in them.
- The built-in council packs stay as the starting version. Once a council has a published version, the database one is used, numbered on from the file's.
- If a later release changes a built-in file that has been replaced, the Councils page says so.
- "Export" downloads a published pack as JSON, so it can be copied into the repo and pinned by tests.
- Packs belong to the organisation. Changes in one never reach another.

## 4. Documents and reading
- Document types: LEP, DCP chapter, contributions plan, other. Each has its title, version or in-force date, and optional web link.
- PDFs up to 20 MB, in a private Admin-only bucket. Original page numbers are kept throughout.
- **Choosing parts:** the server reads the PDF's own text (free, no Claude) and suggests page ranges: Land Use Table for R2, Part 4, cl 4.6, local provisions; DCP sections by heading. The Admin edits them. Scanned files have no text, so pages are typed in.
- **Several reads per document**, up to 40 pages each, so a read finishes inside the 5-minute server limit. A failed read affects only itself. Pages not yet read are listed.
- **Cost first:** choosing pages shows "about A$0.60, at most A$2.50", from Claude's free token count. "Read" then reserves the most it can cost and settles the actual, as now.
- Model: Opus 5.6 for this kind only (same price as 5.5, which the other readings keep). It needs a row in the price table.
- Files go inline, never through the Files API. The prompt treats document text as data.

## 5. Extraction
**Claude answers a fixed checklist; code builds the pack.** The checklist is a catalogue of rule slots taken from the CB, Inner West and Randwick packs:

| Group | Slots |
| --- | --- |
| Land use | permitted / prohibited / not listed for houses, dual occupancy (attached, detached), semi-detached, for each residential zone in the pages |
| Lot size | parent lot, resulting lot, frontage; strata and community subdivision; "land off the map has no minimum" |
| FSR and height | map or table, by site area, lot, use and map area; tables that replace the map |
| cl 4.6 | what can't be varied |
| Local provisions | flood, aircraft noise, acid sulfate, others that affect two dwellings |
| DCP | frontage, setbacks, private open space, deep soil, landscaping, site coverage, storeys, wall height, depth, parking rates, garages and driveways, battle-axe lots, major roads |
| Contributions | s7.11 rates and caps, s7.12 bands, exempt areas, HPC if mentioned |
| Areas | every sub-area named, which map or list defines it, and which rules it changes |

For each slot Claude returns: found, "the document says none", or not in these pages; the value in the pack's own format (number, bands, by height, share of depth, from map, linear, text); conditions; clause; page; quote (up to 300 characters); and whether the value was worked out (5 × 5 m → 25 m²). Anything else that matters goes in "Other rules".

**Code, not Claude, sets** what each slot is tested against, which control it fills, its route, and its kind (LEP = standard, DCP = dcp, from the document's type). Modelled months are typed by the Admin, starting at the current 6 and 7. HPC keeps the existing value.

**Checks on every rule (free):**
- The quote must appear on the cited page of the PDF's text, and the value's numbers in the quote. Otherwise: "Quote not found on page" or "Worked out – check".
- Pages without text (15 of the 22 in Randwick's s7.12 plan) show "Couldn't check the quote: scanned page".
- Bands with gaps or overlaps, and two documents giving different values, are flagged for a decision. Neither is picked automatically.
- The assembled pack goes through `packIssues`, the check the built-in packs pass.

**Schema additions,** all optional, so existing packs behave exactly as now: `page` on a rule; `noVariation` (cl 4.6 excludes it: any miss is a No-go); topic `land` for local provisions, information only; a condition by suburb list, never confirmed (§7).

## 6. Review and publish
**Admin → Councils:** each council with its version, start date, recheck date and any draft. "Add a council", or "Update": a draft that starts from the live version, showing new, changed, unchanged and "in the live pack, not found in these documents". Nothing is dropped silently.

**Review**, by group:
- Each rule shows its value, clause, page, quote, checks and the live version's value, with "Open page" (the PDF at that page).
- **Accept, Edit or Reject.** Editing keeps Claude's original beside it. A rejected rule needs a reason only if it replaces a live one.
- **Only exceptions are shown** (owner, 27 Dec 2026, replacing "accepted rules stay VERIFY until ticked"). A rule that passes every automatic check is published as Confirmed, sourced to its document, clause and page. The checks: quote on the page given; each figure in its own table row; no condition, stated or left unsaid; the quote names the use; permissibility agreeing both ways.
- **Exceptions:** a condition to edit, a scanned page, a quote or figure mismatch (including one worked out or read from a drawing), and anything expected but not found. Those a site is tested on come first, information-only ones after. **Acting on one is the check** (owner, 28 Dec 2026, replacing "accepted as it stands is published as VERIFY"): accepted, edited or dismissed as a false alarm (with a reason), it's published as Confirmed, with the reviewer and date.
- **Information only** (owner, 27 Dec 2026): a rule no site is tested on, whose only flag is its condition, is published with the condition showing. Two documents that give different figures for the same control are both exceptions, even when information only.
- The rules confirmed automatically are listed, closed, with their pages: to look at, not to tick.
- **Gaps** come from the same slots: "No dual occupancy lot size clause found (pages 29–39 read)". Each can be answered by reading more pages, typing a rule with clause and page, "The council has none", or left as a published gap.

**Before publishing:** no undecided rules or conflicts, the pack is valid, and at least one test address per sub-area picks this pack (§7).

**Preview:** every two-dwelling site under this LEP, calculated read-only with the old and new packs, in two parts:
1. **As soon as it's published:** covering pack, recommended pathway, each option's state, permissibility, To resolve count.
2. **If someone looks up again and accepts:** changed controls, verdict, margin, max offer.

**Publish** is one Admin click after the exceptions and the before and after. It saves an unchangeable version with its start date and note, then refreshes the saved Sites list values of the affected sites. A start date in the future (1 Jan 2027) takes over by itself that day.
**Roll back** publishes an earlier version again as a new one, after the same preview. For a council's first version, "Withdraw" returns its sites to the built-in pack, or to none.

## 7. Choosing the pack for a site
- By LEP name, as now. The name is taken from a test address's lookup, never typed, because it must match the Planning Portal's exactly.
- Sub-areas, three ways:
  1. **Clause Application Map area** → one pack per area (as CB Areas 1 and 2).
  2. **FSR or Lot Size Map area** → conditions on rules in one pack (as Inner West).
  3. **On no map** (such as a former council area named only in a DCP) → a suburb list. Rules chosen this way are always Unconfirmed.
- **Test addresses:** the free lookup shows the area labels the map service really returns, and the Admin matches them to the areas in the documents. Unlabelled areas are matched by clause, as with Inner West's Area 8.
- **Zones:** only R2 is used on sites. Other zones' land use answers are kept with the draft, for later.

## 8. Validation on Randwick (D5a)
Copies of all five documents are still in the owner's Downloads folder, so no re-upload is needed if they're the right ones: LEP (172 pages), C1 (65), B4 (35), B7 (37), s7.12 plan (22).

The script reads the chosen pages, builds a draft and compares it with `randwick.json` slot by slot: **match, wrong value, missed, extra**, plus wrong clause, page or kind. It reports cost per read, and saves the answers so the comparison can be repeated free.

- **Not scored:** what the hand-built pack didn't take from these documents (HPC, modelled months, FSR Map fallback for small or detached dual occupancies, the pre-Amendment 9 date). They're listed separately.
- **A difference isn't always the tool's error.** Each is settled against the quoted page. If the hand-built pack is wrong, that's reported; it isn't changed without approval.
- **Pass mark (owner):** no wrong LEP standard or permissibility answer; at least 90% of DCP and contribution rules found; every wrong value flagged (none may pass the quote check silently).
- **Fair test:** no Randwick value goes in the prompt. CB Ch 5.2 is the second test (136 pages, reading only the relevant ones).

## 9. Data model
**Migration 1 (D5b) `d5_rule_pack_versions`**
- `rule_pack_versions`: `org_id`, `pack_id`, `version`, `pack` (the pack), `evidence` (page and quote per rule), `starts_on`, `note`, `restored_from`; a withdrawal is a row with no pack (see `package-d5b-pack-versions.md`), `published_by`, `published_at`. Unique on organisation, pack and version.
- All members read (public rules, and site pages need them). Admins with 2FA insert. No one updates or deletes.

**Migration 2 (D5c) `d5_council_drafts`**
- `council_drafts`: council, LEP name, starting version, areas, test addresses, rules with decisions, status, `updated_at` as the conflict guard.
- `council_documents`: type, title, version date, link, size, pages, hash, path. No limit per site applies; at most 30 per draft.
- `council_reads`: document, pages, prompt version, status, answer. Separate from `research_runs`, which belongs to a site.
- All three: Admins with 2FA only, audited.
- Private bucket `council-documents`.
- `api_usage.kind` and `reserve_spend` gain `council`; the usage row has no site and no research run.

Each: dry run on staging → shown to the owner → staging → tests → dry run on production → shown again → production. No existing row changes.

## 10. What changes on existing sites
- **D5a to D5c:** nothing. Request hashes, benchmarks and `LIST_VERSION` stay as they are; checked by running old and new code on the same data.
- **D5d adds one To resolve item:** "The rule pack now says 500 m²; this site has 600 m²: look up again". Today only blanks and adopted pathways are flagged. This moves `LIST_VERSION` to 9, so list values show "—" until each site is next opened.
- **When a version is published,** on that council's sites only: the pathway comparison, recommendation, permissibility and To resolve update at once. **Site controls, verdict, margin and max offer don't move** until someone looks up again and accepts. An adopted pathway stays, flagged "rules have changed".
- An out-of-date pack (past its recheck date) still unticks its values, as now. That can move a verdict to Marginal, and the preview shows it.

## 11. Costs
Estimates from the real Randwick files at US$4 / US$20 per million tokens and A$1.55:

| Read | Pages | Input tokens, about |
| --- | --- | --- |
| LEP, chosen parts (2 reads) | 36 of 172 | 82,000 |
| C1 (2 reads) | 65 | 140,000 |
| B7 | 37 | 85,000 |
| B4 | 35 | 77,000 |
| s7.12 plan | 22 | 37,000 |
| Instructions (7 reads) | | 42,000 |

- **Expected per council: A$4 to A$7.** At most about A$16, if every read used its full output limit and needed its one repair. The output size is the least certain part.
- Each read reserves about A$1.50 to A$3, one at a time, so the monthly cap is never blocked by a whole council. Reads count toward the same cap as site research, and appear as "Council documents" in the usage report.
- Reading the whole LEP instead would add about A$2, mostly for irrelevant pages.
- Storage: about 8 MB per council of the shared 1 GB. Files can be deleted after publishing; quotes and pages are kept.
- **Paid runs, each needing a go-ahead:** Randwick (stops at A$16); optionally CB Ch 5.2 (about A$1 to A$2); D5c's made-up documents (under A$1); Inner West (estimated once its files are measured).

## 12. Privacy
Public instruments only, no site or client data in any request. The upload page says not to upload consents, certificates or anything about a property. Names of council officers in documents aren't extracted.

## 13. Risks
- **A confident wrong value** is the main one. The defences are the quote check, the row check, exceptions and the preview. Since rules that pass are Confirmed without a person (owner, 27 Dec 2026), a rule wrong in a way no check sees (a sentence left out of a summary) would be published as Confirmed.
- **Rules in diagrams** (setback figures) can be misread, with no text to check against. They're flagged as from a figure.
- **LEP amendments** aren't detected. Each version gets a recheck date (6 months suggested).
- **Rules that fit no format** become text: shown, not tested. The review page says so.

## 14. Inner West on 1 January 2027
The council's DCP takes effect on 1 Jan 2027, not the 4 Jan in `feedback-round-1.md`, and replaces Marrickville DCP 2011. Applications already lodged stay under the old plan. D5 won't be ready by then. Until D5e, the live Inner West pack would keep showing two Marrickville DCP street-pattern rules as Confirmed.

**Suggested stopgap, a separate small change:** mark those two rules VERIFY, with a note that the DCP was replaced. LEP rules (FSR, lot size) aren't affected. Options relying on the pattern would show Marginal at best. It touches the pathway benchmark, so the before and after would come to the owner first.

## 15. Owner's answers (27 Dec 2026)
1. Database pack versions on top of the built-in files, with the same pack checks run at publish.
2. ~~Accepted rules stay VERIFY until ticked.~~ Replaced on 27 Dec 2026 after the test run: rules that pass every automatic check are published as Confirmed; only exceptions are reviewed (§6). A right figure with a condition counts as found, and stays an exception.
3. Pass mark: as in §8.
4. CB Ch 5.2 is run as a second test. Ask before the paid Randwick and CB run; it stops at A$16 in total. The rule-by-rule comparison with the hand-built packs is shown to the owner.
5. The Inner West interim change (§14) goes on its own small branch: every rule from the old DCPs Unconfirmed, with the note "Superseded by the Inner West DCP from 1 Jan 2027; DAs lodged before then are still assessed under the old DCP". Before and after first, including the pathway benchmark.

## 16. Changes while building D5c (28 Dec 2026)
- **Owner:** acting on an exception is the check; nothing reviewed comes back Unconfirmed (§6).
- **Owner:** "Find the documents" for a new council, and pages suggested from each document's contents list.
- Searches have their own table (`council_searches`); the draft keeps decisions only, and the rules are worked out from the reads each time.
- **Owner:** council documents up to 50 MB, not 20 MB (§4): Bayside's whole DCP is one 34.9 MB PDF.
- **Contributions areas** (owner, for Bayside: former Botany Bay, former Rockdale, Arncliffe and Banksia). No map layer gives them, so each is a list of suburbs with its plan. An address's suburb comes from the NSW suburb boundaries, never from how it was typed. An area can cover part of its suburbs (a precinct), and then a person checks the plan's map.
- **For D5d, before any pack with contributions areas is published:** a site must use only its own area's contributions (`Contribution.area`) in the comparison, contributions list and Research page. Unconfirmed until a person confirms the area; where a precinct plan could apply, both are shown and neither is picked. Today those read every contribution in the pack.
- **For the Bayside pack:** one draft plan is to replace six of its seven contributions plans (announced 10 Nov 2026), and DCP amendments went to the council's December meetings. Check both before publishing.
- **For D5d:** the pack's list of gaps isn't rewritten by an update; an update started from a version that has since moved on says so, and is compared with the latest.

**After the first preview (owner, 28 Dec 2026):** "The flow should feel like giving the documents to Claude in chat: the app decides, I review exceptions." One upload box, one Read all with one approved total, areas answered by the app with evidence, sections that minimise. Bayside is read once, on production, after D5d.
- **For D5d:** publish the areas `decideAreas` gives (`LoadedDraft.decided`), not the draft's stored `areas`, which hold only what a person set.
- **For D5d:** a levy's note must keep the land its plan leaves out. In the Randwick preview the reviewed levy said only "on land the plan applies to"; the current pack names K2K and Bundock Street. Carry each `contributions.missing` plan into the pack's notes and gaps.
