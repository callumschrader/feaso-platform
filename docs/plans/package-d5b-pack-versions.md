# Package D5b: rule packs from the database — plan

Status: **built** (27 Dec 2026). The migration is applied to staging with the owner's approval, not to production. Production needs its own dry run and approval, and **must have the migration before this is merged**: every site page reads the new view.

**What it does:** a site uses its organisation's published version of a council's pack where there is one, and the built-in file otherwise. No screens and no visible change: nothing can be published until D5d.

## 1. Migration `20261228090000_d5_rule_pack_versions`
- **`rule_pack_versions`**: one row for each published version (organisation, pack, version, start date, pack, page and quote for each rule, note, who, when). Add-only: no one can change or delete a row, Admins included.
- **Withdrawing** is a new row with no pack: sites go back to the built-in file, or to none for a council that has no file. (The D5 plan had a status to update; a new row keeps the table add-only.)
- **Rolling back** is a new row repeating an earlier version.
- **In force:** the highest version whose start day has come, in Sydney. So a version published now, starting today, replaces an earlier one still waiting for its date. D5d must say so before publishing.
- **Access:** every member reads; Admins with 2FA add. State packs are refused.
- **`current_rule_packs`** (view): the version in force for each pack, without the quotes, so site pages load little.
- Existing rows: none touched. The audit log's delete copy leaves out the two large columns.

**Tested** on a throwaway local Postgres after all 30 earlier migrations: 16 access and constraint checks, 4 version changes and the audit entries, all as intended.

## 2. Code
| Part | Change |
| --- | --- |
| New `src/lib/rules/versions.ts` (pure, tested) | Puts the versions in force over the built-in packs. Each stored pack goes through `packIssues` again when read; one that fails isn't used, the built-in one is, and the problem is logged |
| `loadSiteBundle`, `staleness.ts`, `pipeline.ts` | Read `current_rule_packs` once for the organisation; the packs travel with the site's data |
| `resolvePack`, `jurisdictionOf`, `packVersions` and their callers | Take the packs as an input instead of the built-in list |
| `engine-request.ts`, `edit.ts` | The recheck date comes from the same packs, so a new council's values expire like the others |
| `pathway-history.ts`, `planning-view.ts` | Look up the pack in the site's own list |

- **Never a shared or cached list on the server:** packs belong to one organisation, and a shared list could show one organisation's to another. The function signatures make a missing list a type error.
- State packs, benchmarks and precedents keep reading the built-in files.

## 3. Proof that nothing changes
1. With the table empty, every staging site is worked out by the old and the new code: request hash, verdict, margin, max offer, pathway comparison, To resolve and list value must be identical.
2. The pinned request hashes and the pathway benchmark pass unchanged. `LIST_VERSION` stays 8; no recalculation.
3. A stored copy of the built-in Randwick pack gives the same results as the file.
4. New database tests: who can read and add, start dates, withdrawing, rolling back, a stored pack that fails its checks, and two organisations kept apart.

## 4. Steps
1. Owner approves → apply the migration to staging → types → database tests.
2. Build and test the code; push for preview.
3. Production dry run shown to the owner → apply only once approved.

## 5. Results (27 Dec 2026)
- **Old and new code on the same staging data** (`scripts/check-pack-versions.mts`, read only): all 7 sites identical, compared with live code (`main`, 3ab9576). Compared: request hash, results, pathway comparison, permissibility, pack values offered, gates, To resolve, list value and whether the saved values are current.
- **With a stored copy of every built-in council pack** on each site (in memory): also identical.
- **One leak the type checker didn't catch,** found by hand: permissibility during a lookup was worked out from the built-in pack. Fixed.
- **A published pack covering the same land as another pack** isn't used: which one a site got would have depended on their order.
- The packs a site uses come from `packsOf(bundle)`.
