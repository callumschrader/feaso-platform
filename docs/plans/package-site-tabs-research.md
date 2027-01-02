# Package: site page tabs and research

Status: **merged and live** (2 Jan 2027, PR #51), with the Continue button (§3) added. The preview and production checks passed. No migration, recalculation, backfill or `LIST_VERSION` change.

## 1. The Overview and Research tabs (for the help guide)

Every site has two tabs under its name: **Overview** and **Research**. The one you're on is filled in. Below them, the **Stage** line (Quick screen › Full feasibility › Prior to offer › Offer made › Acquired) opens the pages where the work is done; on those pages neither tab is filled in.

Opening a site from the Sites list always takes you to Overview.

### Overview

*Where this site stands: the verdict, what's still to resolve and what to do next.* Everyone who can see the site gets this tab. You don't enter site details here: each item links to where it's fixed.

- **The number on the tab** is how many items are still to resolve. A tick means none.
- **Continue** takes you to where the site is up to: its current stage, and the first step there with something open, for example "Continue: Full feasibility → Sales". It isn't shown once a site is Acquired or Not proceeding.
- **Summary:** the verdict and why, profit, margin on cost, max offer, equity IRR, and the recommended or adopted pathway.
- **To resolve:** everything still open. Each item opens the exact spot to fix it. If you can edit the site, it also says how many items hold up the next stage.
- **Top risks** and **Next actions:** the most serious items, and up to three useful things to do next.
- **Details:** planning, product, sales, costs, finance and research. Click one to open it.

**When it changes:** after anyone saves a change, looks up planning, accepts or rejects a difference, adopts a pathway or applies a document, and when research finishes. If the page has been open a while, refresh it.

**Viewers** see the last saved results, marked "Results out of date" if something has changed since. Their To resolve list can be shorter, because research and some sales are hidden from them.

### Research

*What the planning maps, council rules and web research found, with sources. Accept or reject differences here.* Analysts and Admins only. If a site is shared with you as view only, you can read it but not run anything.

| Part | What it is | When it changes |
| --- | --- | --- |
| Planning lookup | What the NSW Planning Portal and land records say, and the council's rules. Free, about 20 seconds | When someone presses "Look up planning again", or research refreshes it |
| Pathways | Each way to develop the site, tested against the rules | When the site's figures or the council's rules change |
| Research | Claude searches the web for comparable sales, the listing, and planning controls and constraints. A few minutes, usually about A$3 | Only when someone runs it |
| Earlier research (imported) | Only on sites brought over from the old tool | Never |

**The label on the tab**

| Label | Meaning |
| --- | --- |
| Not run | No research yet |
| Running | In progress. You can leave the page and come back |
| Done | The results are on the tab |
| Re-run suggested | The results may no longer fit the site. The reason is shown |

### Running research

1. Move the site to **Full feasibility**. A **Run research** banner appears at the top of the site's pages.
2. Save any changes, then press **Run research**. You're taken to the Research tab, where you can watch its progress.
3. When it finishes, check what it found. Empty values are filled in as Unconfirmed, differences wait for you to accept or reject, and new sales aren't used in the price until you confirm them. It never replaces a value already on the site.

Afterwards the banner becomes one small line: "Research run on 2 Jan 2027 · Re-run". **Re-run** takes you to the button on the Research tab, where you can also choose to refresh the planning lookup first.

- **To run it earlier,** open the Research tab during the Quick screen and press "Run research early".
- **A re-run is suggested when** the address has changed, the research is over 3 months old, the product has changed by more than one bedroom or 25% in floor area, or part of the last run didn't finish. It's only a suggestion and never holds up a stage.
- **If a re-run fails,** the earlier results stay, with a note saying when the last try failed. "Research done" stays done, so it doesn't hold up the move to Prior to offer.
- **If the first run fails,** there are no results yet and "Research done" stays open. Run it again, or waive it with a reason, before moving the site to Prior to offer.
- **If you're near your monthly limit,** the banner says so. Once you've reached it, the button is greyed out until next month or until an Admin raises it.
- **While research is running,** save your changes on other pages before it finishes. It updates the site, so unsaved changes may have to be entered again.

**Who can run it:** Admins, the site's creator, and Analysts it's shared with to edit. Not Viewers, not view only, and not on a site that isn't proceeding.

### What was confusing before (2 Jan 2027)

- New site had a "Run research now" tickbox, and the Research tab had the button at any stage. Both said "up to about A$12", which is what's held during a run; measured runs cost A$1.24 to A$3.40.
- The Sites list opened a site at its current stage, so people might never see the Overview.
- The tabs were small text links beside the site's name.

## 2. Running research

**New site:** the tickbox and the budget notice go. The free planning lookup stays, ticked.

**Banner,** under the site's name and tabs, on every page of the site except Research (where the same block is the top of the Research section):

> **Run research**
> Claude searches the web for comparable sales, the listing, and planning controls and constraints. Takes a few minutes; usually costs about A$3.
> [Run research]

| Situation | What shows |
| --- | --- |
| Quick screen stage | No banner. The Research tab has a plain "Run research early" button, and the same cost line |
| Full feasibility, not run | The banner |
| Running | "Research is running: it takes a few minutes." It updates itself |
| Run | "Research run on 2 Jan 2027 · Re-run" |
| The run failed, and there's no earlier one | The banner, with "The last try on <date> didn't finish" |
| "Research done" waived at the gate | "Research waived · Run it", no banner |
| Imported from the old tool | "Researched <date> (old tool) · Re-run" |
| Analyst with view only | The date line without "Re-run"; never a button |
| Viewer | Nothing |
| Archived | The date line, no button |

- **Re-run opens the Research tab at its button,** not a run straight away: it costs money, and that's where the "Refresh the planning lookup first" choice is.
- **Monthly limit note,** in the banner and on the Research tab, in the wording used now: "You're near your monthly research limit." or "You've reached your monthly research limit…". The organisation's budget is covered the same way. At either limit the button is greyed out. No limit figures for anyone; Admins get a "See Spend" link. "About A$3" is shown to Analysts too, since it's the price of a run, not their limit.
- **The A$12 hold doesn't change.** A run can still be refused when the organisation has less than A$12 left, and an Admin's refusal message says so.

**Two problems this would expose, so I'd fix them too:**

1. **Unsaved changes could be lost.** Starting or finishing a run changes the site, and the page then reloads its form. With the button only on Research that didn't matter; on a Full feasibility step it does. So:
   - the banner won't start with unsaved changes ("Save or discard your changes first", as stage moves do);
   - starting takes you to the Research tab, where the progress shows;
   - on the other pages, the running line says to save before it finishes, and never reloads the page by itself. When it's done it says "Research finished · See what it found".
2. **A failed or refused re-run hides the last good research,** including its differences waiting for a decision. The page reads only the latest run. It will keep showing the last good one, with "The last try on <date> didn't finish". No stored data changes. A site already in this state shows "—" on the Sites list until it's next opened.

## 3. Tabs

- **A site opens on Overview** from the Sites list, at every stage. This replaces the A3 rule (current stage and first open step), so the top of Overview has a **Continue** button (owner, 2 Jan 2027) to the current stage and its first open step, for example "Continue: Full feasibility → Sales". At the Quick screen it goes to the first open item; at Prior to offer, to the first section its gate waits for; at Offer made, to the offer pack. Links to one particular item, and bookmarks, still go where they say.
- **Look:** two proper tabs under the site's name. The active one is filled, with a bar underneath, and announced to screen readers. On a stage page (Quick screen, Full feasibility, Prior to offer) neither tab is active: the stage line, now labelled "Stage", marks where you are.
- **Overview badge:** the number in the To resolve box, or a tick for none. It follows unsaved changes as the stage line does.
- **Research badge:** Not run, Running, Done, or Re-run suggested.
- **One line at the top of each tab:**
  - Overview: "Where this site stands: the verdict, what's still to resolve and what to do next."
  - Research: "What the planning maps, council rules and web research found, with sources. Accept or reject differences here."
- **Next actions** stops offering "Research the address" during the Quick screen. To resolve still lists it, so no counts change.

### When I'd suggest a re-run

Only for people who can run it, from Full feasibility to Offer made. The reason shows beside "Re-run". It blocks nothing and isn't a To resolve item.

| Reason | Rule |
| --- | --- |
| The address changed | The run was for a different property (spelling and "St"/"Street" don't count) |
| It's getting old | Over 3 months, the same as for appraisals: the sales will have moved on |
| The product changed | More than one bedroom, or over 25% in floor area, from what the run searched for: the comparables rule already in use. Only for runs from now on, since older ones didn't record it |
| Part of it didn't finish | The planning or the sales half failed |

**Not** reasons: an ordinary run with gaps (most have some), a newer version of our research, or new council rules. Those would push people to spend for little gain.

## 4. Phone

- The tabs are two equal halves, with the badge under the word, so "Re-run suggested" fits at 360 px.
- The banner stacks, with a full-width button. It scrolls with the page, clear of the save bar fixed at the bottom.
- Everything you tap is at least 44 px, and nothing scrolls sideways.
- I check each state at 360, 390 and 1280 px in a real browser against staging before pushing, as Admin, Analyst (edit and view only) and Viewer.

## 5. What gets built

| Part | Where |
| --- | --- |
| Research state, reasons and wording, in one place | new `src/lib/sites/research-state.ts`, pure and tested |
| Banner and date line | new `research-banner.tsx`, shown by `SiteFrame` |
| Tabs, badges, descriptions | `site-chrome.tsx`, `overview.tsx`, `research/page.tsx` |
| Research tab's button and cost wording | `research-panel.tsx` |
| Sites list opens Overview | `openHref` in `routes.ts` |
| New site without research | `new-site-form.tsx`, `new/actions.ts`, `new/page.tsx` |
| Keep the last good run | `load.ts`, and the same rule in `staleness.ts`, so the list agrees |
| The product recorded with each run | `research-run.ts`, in the existing `inputs` column |
| Time for a run started from any page | `maxDuration = 300` on the Overview and Quick screen pages |

**Migration: none.** Everything needed is already stored or fits an existing column. If that turns out wrong I'll stop and show you the staging dry run first.

**Unchanged:** the engine, verdicts, request hashes, gates, spend rules, the research prompt, and who may run research (still checked on the server).

**Tests:** each state, reason and role above; no button for Viewers, view-only or archived; the badge equals the To resolve box; a refused re-run keeps the earlier findings; New site can't start a run. No test calls Claude.

## 6. Order

1. Build, with unit tests, lint and a production build.
2. Browser check, phone and computer.
3. Full staging suite once (about 30 minutes), then push.
4. Preview steps for you: branch, commit, site, path, what to expect, what to try. I'd set up staging sites in each state using saved research, so the preview costs nothing. Pressing "Run research" for real is optional, about A$3.
5. You merge. Nothing to run on production.
6. `CLAUDE.md`, the changelog and section 1 (the help guide text for the new layout) are updated on this branch before the merge.
