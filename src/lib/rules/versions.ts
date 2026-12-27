/**
 * An organisation's published rule packs over the built-in files (Package
 * D5b). Pure, tested. Packs belong to one organisation, so they travel with
 * the site's data: never keep them in a module variable or a shared cache.
 */
import { PACKS } from "./packs.ts";
import type { RulePack } from "./types.ts";
import { packIssues } from "./validate.ts";

/** What current_rule_packs gives: the version in force for each pack; a null pack was withdrawn. */
export const PACK_VERSION_COLUMNS = "org_id, pack_id, version, pack";
export type PackVersionRow = { org_id: string; pack_id: string; version: number; pack: unknown };

const councils = PACKS.filter((p) => p.kind === "council");

/** Two packs would both cover a site: which one it got would depend on their order. */
const clash = (a: RulePack, b: RulePack) => a.id !== b.id && a.applies?.lep === b.applies?.lep && (!a.applies?.localProvisions || !b.applies?.localProvisions || a.applies.localProvisions === b.applies.localProvisions);

/**
 * The stored packs that may be used. Checked again on every read, as a row
 * can be added without the app: one that fails is left out, so the built-in
 * pack stays, and `problems` says why.
 */
export function storedPacks(rows: readonly PackVersionRow[]): { packs: RulePack[]; problems: string[] } {
  const packs: RulePack[] = [];
  const problems: string[] = [];
  for (const row of rows) {
    // Withdrawn: back to the built-in pack, or none.
    if (row.pack === null) continue;
    const pack = row.pack as RulePack;
    const issues = ((): string[] => {
      try {
        if (pack.kind !== "council" || pack.id !== row.pack_id || pack.version !== row.version) return ["its kind, id or version doesn't match its row"];
        const others = [...councils.filter((p) => p.id !== pack.id), ...packs];
        const other = others.find((p) => clash(p, pack));
        return [...packIssues(pack, PACKS.map((p) => p.id)), ...(other ? [`covers the same land as ${other.id}`] : [])];
      } catch {
        return ["its shape can't be read"];
      }
    })();
    if (issues.length) problems.push(`${row.pack_id} v${row.version} isn't used: ${issues.slice(0, 3).join("; ")}`);
    else packs.push(pack);
  }
  return { packs, problems };
}

const merged = new WeakMap<readonly RulePack[], readonly RulePack[]>();

/** The packs a site uses: the built-in ones, each replaced by its published version, then councils that have no file. */
export function packsOf(from: { rulePacks?: readonly RulePack[] }): readonly RulePack[] {
  const stored = from.rulePacks;
  if (!stored?.length) return PACKS;
  let all = merged.get(stored);
  if (!all) {
    all = [...PACKS.map((p) => stored.find((s) => s.id === p.id) ?? p), ...stored.filter((s) => !PACKS.some((p) => p.id === s.id))];
    // Keyed by this site's own list, so it can't reach another organisation.
    merged.set(stored, all);
  }
  return all;
}
