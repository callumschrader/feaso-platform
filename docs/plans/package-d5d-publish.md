# Package D5d: publish a council draft — plan

Status: **approved, built and preview passed** (29 Dec 2026; the owner's answers are in §9). Branch `package-d5d-publish`. Follows `package-d5-council-onboarding.md` §6, §7, §10 and §16. One correction to that plan: D5d does need a migration (§7).

## 1. Before and after
Shown under "Ready to publish" once the draft is ready, and before every rollback or withdrawal. Worked out read-only from saved lookups, with the packs in force on the start date against those same packs plus this version. No NSW or Claude calls.

**Which sites:** every site of the organisation whose rules would change. Sites gaining a pack for the first time are listed first. Sites in this LEP that aren't affected are listed with the reason (townhouses, another zone), as are sites never looked up ("can't tell: look up planning first"). Not proceeding sites are folded.

| | As soon as it starts | If someone then acts |
| --- | --- | --- |
| Permissibility, planning tests, ranking and recommendation | before → after | |
| Contributions the plan charges | before → after | |
| To resolve count | before → after | |
| Verdict, margin, max offer | before → after (normally the same) | look up again, accept every difference and save the new contributions; for an adopted pathway, adopt it again |

- Both sides use the start date, so a state pack's own recheck date isn't mistaken for this draft's effect.
- Unchanged rows are folded: "12 tests unchanged".
- Publish carries a fingerprint of the draft, the packs in force and the start date. If any has moved, it refuses and asks for a fresh look. Site edits don't block it.

## 2. Publish
- **One click**, "Publish version N", with a start date (default today in Sydney, never the past), a recheck date (§9) and an optional note.
- **Refuses, saying why,** if the pack fails `packIssues` or would be ignored when read (`storedPacks`: same land as another pack, or its id or version doesn't match). Checked on the exact JSON to be stored.
- **The version and the draft are saved together or not at all.** The draft then becomes read-only, as the record of its version.
- **Numbering** carries on from the highest version, scheduled and withdrawn ones included.
- **A scheduled version:** the highest number that has started is in force. So a version published today also cancels an earlier-numbered one still waiting, and the page says so first.
- **Kept with the version:** each rule's page and quote, and the draft it came from.
- **Gaps:** an update lists the current pack's gaps, each with "Answered now", so old ones aren't carried forward silently. An update started from an older version is compared with the latest.

## 3. Versions, rollback and withdrawal
Admin → Councils gains **Rule packs in use**: council, version, start date, recheck date, anything scheduled. Each opens a history with who, when and note.
- **Go back to version N:** the same before and after, then one click. Adds a new version repeating the old one, after the same checks. The built-in version counts as an earlier one.
- **Withdraw** (a council with no built-in pack): its sites go back to having none.
- **Cancel** a scheduled version: repeats the one in force.
- **Export** downloads a version as JSON. A note appears if a release has changed a built-in pack that a published one replaces.

## 4. Contributions by area
**In the pack:** each contribution keeps its `area` (suburbs, `part`), from what the draft decided (`LoadedDraft.decided`). New `otherPlans`: a plan this pack doesn't hold, with its land, suburbs, zones and link. Each is also written into the levy's note and the pack's gaps.

**On a site:** the suburb comes from the NSW boundaries, saved with each lookup. For older lookups it's read from the official matched address, never the typed one.

| Site's suburb | What the site shows |
| --- | --- |
| In one whole-suburb area | That plan, "by suburb, unconfirmed". No To resolve item |
| Also in an "only part" area | Both plans. **To resolve:** "Check the plan's map", then choose |
| All under a plan the pack doesn't hold | That plan, by suburb. Council contribution left out, "enter it by hand" |
| May be on excluded land ("only part", or nobody said) | "Different plan — not in this pack", with its link. **To resolve** until a person says which |
| Confirmed on excluded land | Council contribution "Not known: enter it by hand"; the comparison says it's left out |
| In no area, or not known | **To resolve:** no plan covers this suburb, or look up again |

- The answer is kept on the site (`facts.contributionsArea`) and reopens if a later version drops that plan.
- The item sits in Prior to offer → Contributions. It holds only the Offer made gate.
- Used everywhere contributions are read: comparison, itemised list, levy drift, Research page, research brief.
- A pack with no areas and no `otherPlans` (all six today) gives exactly today's figures.

**Randwick:** the council's Kensington and Kingsford plan covers centre-zoned land (B2 in the 2019 plan, E2 on the council's page). Packs apply only in R2, so it's shown with its link but raises no item. Bundock Street's land isn't stated in the plan we read, so the draft asks for its suburb and link before publishing.

## 5. Sites after publishing
- **At once:** comparison, recommendation, permissibility, To resolve, contributions shown. An adopted pathway stays, flagged if its rules changed.
- **Only when someone looks up again and accepts:** controls. The verdict, margin and max offer move only through those, saved contributions or adopting again.
- **One exception:** once a check finds a newer LEP or DCP, that council's values show Unconfirmed, which can hold a verdict at Marginal. A date alone never does this for a council.
- **New To resolve item:** "The rule pack now says 500 m²; this site has 600 m²: look up again". Not shown for a value an adopted pathway or s10.7 set, or a difference already rejected.
- **`LIST_VERSION` 8 → 9**, for the new items. After the release every site shows "—" on the Sites list until it's next opened or saved. No recalculation or backfill, no `ENGINE_VERSION` change.
- **After each publish** starting that day, the app refreshes the list values of the sites it affects. Sites with no pack also go to "—" until opened. For a later start date, affected sites show "—" from that day.

## 6. Existing sites
- **On release:** request hashes, results, verdicts, margins and max offers stay as they are.
- **Checked on staging** (read only, 29 Dec 2026): none of the 7 sites would get the new "pack now says" item. The one value that differs from its pack (Tuga, 12 m against 15 m) was set by its adopted pathway.
- **Before merge:** old and new code on the same staging and production data, read only, shown to the owner.

## 7. Migration `20261229090000_d5_publish_draft`
1. `sites.facts` may hold `contributionsArea`.
2. A published draft can't be changed or deleted, in the database as well as the app.
3. `publish_council_draft`: adds the version and closes the draft in one step. Runs as the caller, so Admins with 2FA only; refuses a past start date or a draft changed since it was previewed.

No existing row changes. Tested on a throwaway local Postgres with stand-ins for the auth helpers: 15 checks, all as intended. Applied to staging and production (29 Dec 2026, both with the owner's approval).

## 8. Costs
None to build, test or preview. Once live, "Check for updates" is about A$1 a council, at most A$3, only when an Admin starts it.

## 9. The owner's answers (29 Dec 2026)
1. **Recheck date:** 12 months after the start date, changeable or clearable. When it's due nothing turns Unconfirmed; the council is flagged "Check for updates". That runs a search (cost shown first) for a newer LEP, DCP or contributions plan.
   - Newer document found: that council's values show Unconfirmed until its rules are updated, or an Admin says why they still stand.
   - Nothing newer: one click marks the pack checked and sets the next date.
   - **Built-in council packs** can be checked the same way. They have no recheck dates, so no site changes.
   - **The two State packs keep their date** (1 Feb 2027). The search can't open State policies, and their amendments are already known to start then.
2. **Two plans possible, map not yet checked:** the dearer one, labelled as such, until a person settles it.

## 10. Bayside readiness
| Needed | Where it stands (council website, 29 Dec 2026) |
| --- | --- |
| D5d live on production | This package |
| **DCP amendments** | Went to committee on 2 Dec and council on 16 Dec 2026. The page doesn't give the outcome or a start date. The general one changes parking and trees; others cover Daceyville, Port Botany and Cooks Cove. **Read the 16 Dec minutes first.** If adopted, use the amended DCP and its start date |
| **Combined contributions plan** | Our 28 Dec search found a draft to replace six of the seven plans. The council's contributions page doesn't mention it and still lists seven, so its status is unconfirmed: ask the council. If it starts soon, publish now and update later |
| **Contributions plans** | Seven in force: Botany s7.11 (2016), Botany s94A (2016), Rockdale s94 (2004), Rockdale s94A (2008), Arncliffe and Banksia (2020), Wolli Creek and Bonar Street, Ramsgate Commercial Centre (2006) |
| **Two plans on the same land** | Former Botany and former Rockdale each have a per-dwelling plan and a percentage plan. One development can't be charged both. The draft already refuses to keep both: keep the one for added dwellings and reject the other. A single-house rebuild would then show no levy |
| **Sub-areas** | Four or more: former Botany Bay and former Rockdale (whole suburbs), Arncliffe and Banksia, Wolli Creek and Bonar Street, perhaps Ramsgate ("only part"). The council's precinct map PDF settles the edges |
| **Test addresses** | At least one in each contributions area |
| **Indexed rates** | Per-dwelling rates in old plans are indexed. Enter today's rate, or it will be too low |
| **Reading cost** | On production, once, with your go-ahead for the total shown. Check the Anthropic Console limit first: it stopped a read on 28 Dec |

The staging Bayside draft can't be moved to production.

**Settled 29 Dec 2026** (branch `d5d-bayside-blockers`), from the plans themselves:
- Former Rockdale: the s94 plan 2004 applies to added dwellings, so the s94A plan 2008 doesn't. Former Botany: the s7.11 plan 2016, not the s94A plan.
- "Rockdale Contributions Plan 2016" was for the Urban Renewal Area only (Wolli Creek and Bonar Street). The Bonar Street Precincts plan 2019 supersedes it, and is a different plan for part of Wolli Creek and Arncliffe.
- Only one test address is needed, and the draft no longer waits for the plans above.

## 11. Build and tests
1. Migration to staging (on approval), types, database tests.
2. Contributions by area and the new items, with a pinned check that all six packs give the same figures as today.
3. Before and after, publish, versions and rollback.
4. Tests: publish refused for each reason; atomic publish; future start; rollback, withdraw and cancel; two organisations kept apart; Analysts and Viewers refused; a site in each row of §4's table; anchors and gate links for the new items.
5. `pack-check.ts` reads the organisation's own Inner West pack and copes without the lot pattern rules (needed for D5e).
6. Push for preview with exact steps (page → section → button → what you should see). Production dry run shown separately.
