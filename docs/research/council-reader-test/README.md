# Council document reader: test run, 27 December 2026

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

`*-comparison.md` is the rule-by-rule comparison. The JSON files are Claude's answers: copy them to a folder outside the repo and run `npm run live:council -- --docs <PDF folder> --out <that folder> --compare` to compare again for free.
