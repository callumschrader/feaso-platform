# State rules recheck: plan

**Status: approved and built, 2 Jan 2027 (the five recommendations in §9, with the changes in §0). No paid runs.** Branch `package-state-rules-recheck`.

## 0. What the legislation changed in this plan
The owner supplied the four PDFs on 2 January 2027. Clause by clause: `docs/research/state-rules-2027-02-01.md`. Where the sections below differ, this one is right.

- **"No State figure changes" was wrong.** No 691 item [17] changes each dwelling's minimum width, item [16] the gap between detached dwellings, and [19] and [35] add two conditions for detached ones.
- **Dwelling width needs no hold.** From 1 February, 6.5 m applies only on a lot 15 m or wider with parking from the front street; otherwise 5 m. The old rule (6.5 m with any front parking) stays for earlier lodgements.
- **The 12 to 15 m variation** has more conditions than the table in §2: one car space for each dwelling, driveway no wider than 3 m at the boundary, garage openings no wider than 3 m, no more than two storeys, compatible with the dwelling and streetscape. An upper side setback can't be varied for side-by-side dual occupancies.
- **The maximum of 3, the fees and the time limits are in the Department's guideline,** not in No 691.
- **Flood:** all five categories in cl 3B.5(1), not only floodway and high hazard.
- **No 692 changes no standard the app uses.** An LMR miss stays a No-go.
- **Stations:** Schedule 11 has 59. The other 40 the app had are measured from the Town Centres Map instead. Schedule 12 has three, now tested.
- **Nothing waits for the 1 February versions** (§7 item 5): the rules are confirmed from the amending instruments. Both State packs are due for a recheck on 2 July 2027.
- **Dated rules sit inside each pack** (`lodged`), rather than in separate dated versions of it.
- **Inner West lots** (owner, 2 Jan 2027, second round): the LEP's minimum comes first, and semi-detached isn't ranked while its new lots aren't settled. See `docs/research/inner-west-dcp-2026.md`.
- **Added:** "Application lodged on" also takes a *planned* day, so a CDC can be tested on February's rules in January.

## 1. Sources, and what I couldn't read
**Read in full or in the relevant parts (NSW Department of Planning, Dec 2026 unless noted):**
- [Guidelines for complying development variations](https://www.planning.nsw.gov.au/sites/default/files/2026-12/guidelines-for-complying-development-variations.pdf) ("Guidelines")
- [Complying development standards and variations for housing](https://www.planning.nsw.gov.au/sites/default/files/2026-12/complying-development-standards-and-variations-for-housing-in-codes-sepp.pdf) ("Tables")
- [Complying development variations page and FAQ](https://www.planning.nsw.gov.au/the-planning-system/development-assessment/planning-approval-pathways/complying-development/complying-development-variations)
- [Planning reforms page](https://www.planning.nsw.gov.au/the-planning-system/planning-reforms), [reforms FAQ](https://www.planning.nsw.gov.au/sites/default/files/2026-12/planning-system-reforms-frequently-asked-questions.pdf), [non-discretionary standards practice note](https://www.planning.nsw.gov.au/sites/default/files/2026-12/non-discretionary-development-standards-practice-note.pdf)
- [Planning Circular PS 26-001, flooding](https://www.planning.nsw.gov.au/sites/default/files/2026-02/planning-circular-ps-26-001-flooding-and-land-use-planning.pdf) (Feb 2026)
- The May 2026 explanation of intended effect, used only to see what was proposed and then dropped

**Not read: the legislation itself.** legislation.nsw.gov.au refuses automated access and I didn't work around it. No rule is marked Confirmed until it's checked against the PDFs in §7.

## 2. What changes on 1 February 2027
**Codes SEPP Amendment (Planning System Reforms) 2026, No 691.** The council can approve a **variation certificate** for listed standards, as part of a CDC application.
- At most **3 standards** per development, each within its own limit.
- The council may approve, approve with conditions, or refuse. It must find no significant adverse impact on adjoining land or the streetscape. **No review or appeal.**
- 14 calendar days if a private certifier has the CDC, 20 if the council does. 20 Dec to 10 Jan isn't counted. The period starts the day after the fee is paid.
- Undecided in time means the variation is taken to be approved, unless the standard can't be varied, a limit or the maximum of 3 is exceeded, or the development isn't otherwise eligible. That covers the variation only, not the CDC.
- Fee, 2026/27: $533, $711 or $889 for 1, 2 or 3.
- **CDC applications lodged but not decided before 1 February can't use it.**

**What may be varied for a side-by-side dual occupancy (Tables, Table 4):**

| Standard | Now | With a certificate |
|---|---|---|
| Lot 12 to 15 m wide, parking from the front street | Not allowed | Attached, two storeys, garage doors up to 3 m each. **Uses 2 of the 3** |
| Height | 8.5 m | Up to 9 m, if the LEP height allows it |
| Upper-storey rear setback (lot 400–900 m²) | 8 m | Average of the two nearest dwellings, or at least 6 m |
| Front setback, side setbacks, articulation, privacy screens, parking behind the building line, protected trees | As now | Each to its own limit |

**Not in the tables, so a miss stays a No-go:** lot size, floor area (10% more was proposed and isn't in the final tables), landscaped area, number of car spaces, Torrens lot size and width, excluded land.

**Housing SEPP Amendment 2026, No 692** clarifies the car parking and minimum lot width wording. Separately, a DA lodged from 1 February that misses an LMR standard is assessed on merit rather than needing a clause 4.6 request in most cases. Earlier DAs stay under the old framework.

## 3. What changes in the app
**Superseded by §0:** two figures change as well as what a miss means.

| Rule | Now | Proposed |
|---|---|---|
| CDC lot width 15 m (`width_min`) | Miss: No-go | 12 to under 15 m, attached, from 1 Feb: "May qualify". Under 12 m: No-go |
| CDC width 12 m with rear or side access | Miss: No-go | No change |
| CDC height 8.5 m | Miss: No-go | Up to 9 m and within the LEP height: "May qualify" |
| CDC setbacks | Only cap the floor area | Same. The larger area a certificate could allow is a note, never used in the figures |
| CDC lot size, floor area, landscaping, Torrens lot | Miss: No-go | No change |
| **CDC width of each dwelling, cl 3B.13(4): missing from the pack** | Not tested | Add: 6.5 m with parking from the front street, otherwise 5 m. Whether a certificate can lower it needs No 691 |
| CDC flood land, cl 3B.5 | A note to check | See §5 |
| LMR lot width and parking | Tested | Reword from No 692 |
| LMR miss (lot, width, FSR, height) | No-go | No change until the amended text is read, then your decision (§9) |
| Station lists | Unconfirmed | Confirm from Schedules 11 and 12 |
| Housing and Productivity Contribution | Unconfirmed, $13,000 | **Left as it is** |

**If nothing is built by 1 February:** the app is safe but less useful. Every value from both State packs turns Unconfirmed that day, and a narrow lot still shows No-go for CDC.

## 4. Before and after 1 February
- Each State pack gets **dated versions**: today's rules to 31 January, the new rules from 1 February. They stay in the app's files. The old version is kept for good.
- The date that matters is **when the application is lodged**, not today's date. Each site gets one optional field, "Application lodged on".

| Site | Rules used |
|---|---|
| Nothing lodged, before 1 February | Current rules, with a note: "From 1 February a variation certificate may be possible" |
| Nothing lodged, from 1 February | New rules |
| Lodged before 1 February | Old rules, for good |
| Lodged on or after 1 February | New rules |

- The same field picks the **council** rules in force on that day. That is how a DA lodged before 1 January 2027 keeps Marrickville DCP 2011.
- Values ticked as Confirmed from a pack whose figure didn't change stay Confirmed, so results don't move for no reason.
- **One small migration:** `sites.facts` accepts only listed keys, so it must be allowed to hold the lodgement date, the certificate answer (§6) and the flood certification (§5). No existing row changes. Dry run on staging first, as usual.

## 5. Floodway rule
The circular says complying development can't be carried out on a flood control lot unless the council or a hydraulic engineer certifies that **the part of the lot being used** isn't a flood storage area, floodway, flow path, high hazard area or high-risk area.

| Flood answer on the site | CDC |
|---|---|
| Floodway or high hazard | **No-go**, until a certification for the building area is recorded |
| Other flood land: medium or low hazard, overland flow, or hazard not known | **Unconfirmed:** "Needs certification from the council or a hydraulic engineer" |
| Certification recorded (who, date, reference) | Passes, with the floor level and other cl 3B.5 standards listed to check |
| The council's mapping says not affected | Passes |
| Not checked | Unconfirmed, never shown as clear |

It can't be varied, so it never shows "May qualify". It affects CDC only: the DA and LMR options and the checklist's flood choice stay as they are.

## 6. A site that narrowly misses CDC
**New result: "May qualify: needs a variation certificate".** It's separate from a pass, from a clause 4.6 variation and from a No-go. It shows only if every miss is on the list, each is within its limit, they add up to 3 or fewer, and nothing else fails.

Example of the wording:
> **CDC: may qualify.** Lot is 14.5 m wide; CDC needs 15 m. The council can approve 12 to 15 m for an attached, two-storey design with garage doors up to 3 m each. Uses 2 of 3 variations. Council fee $711, 14 to 20 days. **The council can refuse, with no appeal. You would then change the design or lodge a DA.**

- **Never counted as approved.** At best Marginal, never ranked and never recommended. It's listed below the ranking with what it could add.
- **Adopting it** needs a tick: "I understand the council may refuse this". The verdict can't be better than Marginal, and the Offer pack gets a condition to obtain the certificate.
- **Only a recorded certificate turns it into a pass:** date, standards covered and any conditions. A deemed approval is recorded as that, never assumed from the calendar.
- **Programme:** 1 extra month on the CDC approval (my assumption for 14 to 20 days plus preparation).
- **An unconfirmed width still says so.** Needing a survey and needing a certificate are shown as two separate things.

## 7. What I need from you
Open each in your browser and save a **text PDF of the whole document** (the site's own PDF or print option). Not screenshots, scans or copied text. Put them in one folder outside the repo and tell me the path.

| # | Instrument | Version | Used for |
|---|---|---|---|
| 1 | **SEPP (Housing) 2021** (`epi-2021-0714`) | In force now, whole document | **Schedule 11** (LMR stations), **Schedule 12** (excluded stations, s 164(k)), Chapter 6 |
| 2 | Housing SEPP Amendment (Planning System Reforms) 2026, **No 692** (`epi-2026-692`) | As made | Lot width and parking wording; whether it touches Schedules 11 or 12 |
| 3 | Codes SEPP Amendment (Planning System Reforms) 2026, **No 691** (`epi-2026-691`) | As made | The list of variations, limits and transitional rules |
| 4 | **SEPP (Exempt and Complying Development Codes) 2008** (`epi-2008-0572`) | In force now, whole document | cl 3B.5, 3B.8, 3B.13, 3B.18, Part 6 |
| 5 | 1 and 4 again | In force from 1 Feb 2027, once published | Final check before the rules are Confirmed |

**Two different Schedule 12s:** the stations are in the *Housing* SEPP. The one No 691 adds to the *Codes* SEPP is the list of variations. Both schedules you asked about are in item 1.

## 8. Sites whose results could change
**Staging, read on 2 Jan 2027, nothing changed:**

| Site | What could change |
|---|---|
| Tuga | Adopted a CDC and uses State values. They turn Unconfirmed on 1 February if this isn't built, and a Go could become Marginal |
| 43 Prince Edward Avenue | About 14.5 m wide at the building line, 619 m²: CDC goes from No-go to "May qualify". Each dwelling may be under 6.5 m wide, which has to be settled first. Its adopted DA stays |
| 9 Sully Street | No change: also misses the CDC lot size (494 m² against 550 m²) |
| Neville | No change: 11.4 m is under the 12 m limit |
| 10 Cary Street | No change expected |

No staging site has a flood answer recorded, so §5 changes none of them today.

**Production: not read.** Paste this into the Supabase SQL editor (production project). It only reads. A blank flood column means nobody recorded an answer, not that the land is clear.

```sql
with s as (
  select st.id, st.name, st.status, st.council,
    st.site_area_m2::numeric as area,
    st.frontage_m::numeric as frontage,
    coalesce((jsonb_path_query_first(st.facts, '$.widthAtBuildingLine.value[*] ? (@.setbackM == 4.5).widthM'))::text::numeric, st.frontage_m::numeric) as width,
    st.pathway_decision->>'pathway' as adopted,
    st.pathway_decision->>'route' as route,
    (coalesce(st.controls::text, '') || coalesce(st.field_meta::text, '')) like '%From rule pack STATE-%' as uses_state_values,
    st.facts->'flood' is not null as flood_recorded,
    coalesce(st.council, '') ilike '%inner west%' as inner_west
  from public.sites st
  where exists (select 1 from public.scenarios c where c.site_id = st.id and c.dev_type = 'duplex')
)
select name, status, council, area, frontage, width, adopted, route,
  concat_ws('; ',
    case when uses_state_values then 'A: uses State rule values' end,
    case when route in ('CDC', 'LMR') then 'B: CDC or LMR route adopted' end,
    case when area >= 400 and width >= 12 and width < 15 then 'C: possible variation' end,
    case when flood_recorded then 'D: flood answer recorded' end,
    case when inner_west and adopted = 'semi_torrens' then 'E: Inner West, semi-detached adopted'
         when inner_west then 'E: Inner West' end
  ) as why
from s
where uses_state_values or route in ('CDC', 'LMR') or flood_recorded or inner_west
   or (area >= 400 and width >= 12 and width < 15)
order by status = 'not_proceeding', name;
```

**Groups:** A and B could move on 1 February. C may become "May qualify" (each still has to pass every other CDC test). D could change under §5. E is for the Inner West update.

**Benchmarks:** the first case in `benchmarks-pathways.json` pins CDC as No-go on lot width. It would change, so the before and after comes to you first.

## 9. Decisions for you
1. **"Application lodged on" for each site, with its small migration.** Recommended.
2. **"May qualify" is never ranked, and can be adopted only with the tick.** Recommended.
3. **Floodway or high hazard is a CDC No-go until certified.** Recommended.
4. **An LMR miss from 1 February:** stay No-go, or become Marginal ("assessed on merit"). I recommend No-go until I've read the amended text, then I'll bring you a proposal.
5. **Inner West lot pattern** (§10).

## 10. Inner West DCP: a problem to settle before publishing
The council's [Inner West DCP](https://www.developmentcontrols.innerwest.nsw.gov.au/part-1/using-the-dcp) started on 1 January 2027. Section 1.2 keeps the old DCPs for applications lodged before then. It calls itself both "2026" and "2027"; it's one plan.

- **Private open space** for each dwelling goes from 45 m² to 16 m² (lot up to 10 m wide) or 24 m² (wider).
- **It has no figure for lot pattern.** Section 2.2 asks for lots that respect the neighbourhood's character, on merit. The pack's 193 m² and 5.73 m came from approvals under the old DCP.
- **Removing those two rules goes too far.** In a simulation on staging, semi-detached became a Go and the top option on a 188 m² site and a 334 m² site that are No-go today.
- **Keeping them in the update screen goes too far the other way:** "Keep" publishes a rule as Confirmed, and these are superseded.
- **Recommended:** leave both as they are now, Unconfirmed. In this package, replace them with a check against the street's own lots that can show Marginal but never Go or No-go by itself, citing section 2.2.

## 11. Build order, after approval
1. Migration, dated State packs and the lodgement field.
2. Rules checked against your PDFs: dwelling width, LMR wording, both station lists.
3. "May qualify", certificate record, Offer pack condition.
4. Floodway rule.
5. Inner West lot pattern check.
6. Before and after for every staging site and the benchmarks, then the full suite once, then a preview.

**Costs:** no paid runs. No change to the engine, so no recalculation. `LIST_VERSION` goes up by one, so the Sites list shows "—" until a site is next opened.

**Must be live before 1 February.** Steps 2 and 3 can't be finished without items 1 to 4 in §7.
