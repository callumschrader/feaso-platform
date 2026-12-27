# Council document reader: test run, 27 December 2026

**Accepted by the owner, 27 Dec 2026:** a right figure with a condition counts as found. The levy is confirmed against the owner's own extract (nil to $100,000; 0.5% to $200,000; 1% above; all of Randwick except K2K 2019 and Bundock Street; the middle band starts at $100,000).

The first section is the run as it was reviewed. The others are the same saved answers under the checks and rules added afterwards.

## As reviewed

Claude Opus 5.6, prompt `d5a.1`, 8 reads (7 Randwick, 1 Canterbury-Bankstown Ch 5.2), no repairs. Cost A$3.93 (US$2.54).

| | Randwick | Canterbury-Bankstown |
|---|---|---|
| LEP standards wrong | 0 of 5 | not in this test |
| Permissibility wrong | 0 of 4 | not in this test |
| DCP and contribution rules found, script's count | 25 of 25 | 21 of 23 (91%) |
| … without those read with a condition | 18 (72%) | 17 (74%) |
| Wrong values | none | none |

- **The scoring changed after the run.** The first count was 21 of 25 (84%) and 18 of 23 (78%): a right figure carrying a condition was marked missed. It now has its own mark, "figures, with a condition". The reading and its answers didn't change.
- **The two still missed** (Canterbury-Bankstown semi-detached front and side setbacks) were read correctly, as two rules for each table instead of one rule with a step at 12.5 m.
- **A condition matters:** the draft pack shows such a rule but doesn't test a site on it until a person edits it.
- **Read by hand, two rules are incomplete:** Randwick's note that basements are "generally not encouraged" (C1 p 38), and Canterbury-Bankstown's geotechnical report for basements (Ch 5.2 p 43).
- **Quote check:** all 342 rule quotes were found on their pages. With 252 figures changed on purpose, 246 were flagged. The other 6 swapped in a figure from another row of the same quoted table.
- **Scanned:** only the Randwick levy (plan pages 4 and 5). Looked at by eye by Claude Code: the rates match. The owner's check is still to come.

## After the two fixes (free, same answers)

1. Each figure is checked against its own table row.
2. A table split in two becomes one stepped rule (Canterbury-Bankstown's semi-detached setbacks at 12.5 m).

| | Randwick | Canterbury-Bankstown |
|---|---|---|
| DCP and contribution rules found | 25 of 25 | 23 of 23 |
| Published as Confirmed | 53 | 19 |
| Exceptions a site is tested on or charged by | 14 | 10 |
| Exceptions, information only | 51 | 9 |

- **Planted errors:** the same 252 changed figures as before: 252 flagged (246 before). A wider set, with every edge and step too: 351 of 351 flagged.
- **Harder: each figure swapped for another one from the same quote:** 672 of 697 flagged by name. The other 25 are in rules that were already exceptions. None would have been published.
- **Compared with our own packs:** every rule a site is tested on that the hand-built pack holds as Unconfirmed is also an exception here. One information-only rule isn't: Randwick's tree distance, where two chapters differ (2.5 m and 3.5 m) and both are published.
- **Not checkable:** a sentence left out of a summary. Both basement omissions above would still need a person; Canterbury-Bankstown's would be published as Confirmed, with the geotechnical report in its note.

## After the owner's second change (free, same answers)

1. An information-only rule whose only flag is its condition is published, with the condition showing.
2. Two documents that give different figures for the same control are both exceptions, information only or not.

| | Randwick | Canterbury-Bankstown |
|---|---|---|
| Published as Confirmed | 99 | 27 |
| Exceptions a site is tested on or charged by | 14 | 10 |
| Exceptions, information only | 5 | 1 |

- **Conflicts found:** Randwick's tree distance (2.5 m in C1, 3.5 m in B4), and its basements (C1 "max 3 m deep", B7 "1.2 m above ground"). The basement figures measure different things, so that one is a false alarm.
- **Planted errors:** 252 of 252 flagged; none would have been published.
- **Not covered:** two figures for one control inside the same document, when both are in words. Those clauses usually cover different things (a garage's door width and its length). A document read in two parts counts as two documents only if its title differs.

`*-comparison.md` is the rule-by-rule comparison. The JSON files are Claude's answers: copy them to a folder outside the repo and run `npm run live:council -- --docs <PDF folder> --out <that folder> --compare` to compare again for free.
