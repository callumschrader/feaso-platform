# Package: site page tabs and research

Status: **plan, waiting for the owner's approval** (2 Jan 2027, branch `package-site-tabs-research`). Nothing is built. No migration, recalculation, backfill or `LIST_VERSION` change expected.

## 1. How it works today (for the help guide)

### Overview tab

Read-only. It brings together what's entered on the other pages, and each item links to where it's fixed.

| Part | What it shows | Who |
| --- | --- | --- |
| Summary | Verdict and the reason for it, profit, margin on cost, max offer at the target margin, equity IRR, recommended or adopted pathway | Everyone; only editors can adopt |
| To resolve | Every open item (differences, unconfirmed values, gaps, flags, possible duplicates), and for editors how many block the next stage | Everyone; a Viewer's list can be shorter, since research and licensed sales are hidden from them |
| Top risks | The most serious items, high to low | Everyone |
| Next actions | Up to three buttons to the most useful next steps | Everyone |
| Details | Folded sections: planning, product, sales, costs, finance, research | Everyone; research details not for Viewers |

**When it changes:** whenever anyone saves, looks up planning, decides a difference, adopts a pathway, applies a document or a research run finishes. It's worked out when the page opens, so a page left open needs a refresh. A Viewer sees the last saved results, marked "Results out of date" if the inputs have moved since.

### Research tab

Analysts and Admins only. A view-only Analyst can read it but has no buttons.

1. **Planning lookup** (free, about 20 seconds): what the NSW Planning Portal and cadastre say, differences to accept or reject, and the council's rules. Changes only when someone presses "Look up planning again", or when a research run refreshes it. During the Quick screen the lookup is also on the Quick screen page.
2. **Pathways:** every pathway and approval route tested against the rules. Changes with the site's figures and the council's rules.
3. **Research** (paid, a few minutes): Claude's web search for the listing, planning controls, constraints and comparable sales, with sources, near misses and what it couldn't confirm. Changes only when someone runs it. It fills empty values as Unconfirmed, never replaces a value, and adds sales that aren't used in the price until confirmed.
4. **Earlier research (imported):** only on sites brought over from the old tool.

### Where research can be run today

- **New site:** the "Run research now" tickbox, unticked. It runs after the site is created.
- **Research tab:** "Run research", then "Run research again", at any stage before the site is archived.

Nowhere else. These only link to the Research tab: "Research the address" in Next actions, "Address not yet researched" in To resolve, and "Research done" in the gate into Prior to offer (done or waived with a reason).

### What's confusing about it

- The Sites list opens a site at its current stage, so people may never see the Overview.
- The two tabs are small text links at the right of the site's name. The stage line below is far more prominent.
- Both screens say "up to about A$12". That's what is held during the run. Measured runs cost A$1.24 to A$3.40.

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

- **A site opens on Overview** from the Sites list, at every stage. This replaces the A3 rule (current stage and first open step), so the working page is one click further: Next actions and the stage line both go there. Links to one particular item, and bookmarks, still go where they say.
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
6. `CLAUDE.md`, the changelog and section 1 (rewritten for the new layout, for the help guide) are updated on this branch before the merge.
