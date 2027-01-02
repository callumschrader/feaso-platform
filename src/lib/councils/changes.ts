/**
 * A council draft against the pack it updates (Package D5c). Pure, tested.
 * Each rule of the current pack is matched to what was read: the same,
 * changed, not found (a person keeps or removes it), or carried over because
 * nothing on its topic was read. Nothing is dropped silently, and nothing is
 * published here.
 */
import type { Contribution, PathwayId, Rule, RulePack } from "../rules/types.ts";
import { levyText, ruleText } from "../rules/value.ts";
import { compareValues } from "./compare.ts";
import type { Draft } from "./assemble.ts";
import { slotOf, USES, type DocType, type SlotGroup, type Use } from "./slots.ts";
import type { Candidate } from "./validate.ts";

/** Which thing asked for each hand-built rule answers. Packs read from documents name their rules after the slot. */
const SLOT_OF_ID: readonly [RegExp, string][] = [
  [/^parent_lot_min|^dual_occ_lot_min/, "lot_parent"],
  [/^subdiv_lot_min|^lot_min/, "lot_result"],
  [/^frontage_per_dwelling|^lot_frontage/, "frontage_each"],
  [/^frontage_(min|semi)/, "frontage_site"],
  [/^fsr_/, "fsr"],
  [/^height_max/, "height"],
  [/^wall_height_max/, "wall_height"],
  [/^storeys_max/, "storeys"],
  [/^pos_min/, "open_space"],
  [/^setback_front/, "setback_front"],
  [/^setback_side/, "setback_side"],
  [/^setback_rear/, "setback_rear"],
  [/^depth_max/, "depth"],
  [/^ground_floor_max/, "ground_floor"],
  [/^separation/, "separation"],
  [/^(room_widths|bedroom_sizes)/, "room_sizes"],
  [/^light_well/, "light_well"],
  [/^parking_spaces/, "parking_rate"],
  [/^driveway_/, "driveway_width"],
  [/^canopy_trees/, "tree_count"],
  [/^deep_soil/, "deep_soil"],
];

const GROUPS: Partial<Record<NonNullable<Rule["topic"]>, SlotGroup>> = { parking: "Parking and access", landscaping: "Open space and landscaping", building: "Building form", land: "Land" };

export type BaseRule = { rule: Rule; slot: string | null; group: SlotGroup; uses: Use[] };

const PATH_USES: Record<PathwayId, readonly Use[]> = { kdr: ["house"], dual_occ: ["dual_attached", "dual_detached"], dual_occ_torrens: ["dual_attached", "dual_detached"], semi_torrens: ["semi"] };

/** A rule only for applications lodged before a day is history: it's carried over as it is, and never offered for a new reading. */
export function baseRules(pack: RulePack): BaseRule[] {
  return pack.rules.filter((r) => !r.lodged?.before).map((rule) => {
    const own = slotOf(rule.id.replace(/_\d+$/, ""))?.key ?? null;
    // The street's lot pattern isn't one of the things asked for, so it's always a person's to keep or remove.
    const slot = own ?? SLOT_OF_ID.find(([re]) => re.test(rule.id))?.[1] ?? null;
    const group = slot ? slotOf(slot)!.group : rule.topic ? GROUPS[rule.topic]! : "Lot size and frontage";
    const paths = (Object.keys(PATH_USES) as PathwayId[]).filter((p) => pack.pathways[p]?.routes.DA?.rules?.includes(rule.id));
    const uses = USES.filter((u) => paths.some((p) => PATH_USES[p].includes(u)) && !(rule.when?.form === "attached" && u === "dual_detached") && !(rule.when?.form === "detached" && u === "dual_attached"));
    return { rule, slot, group, uses };
  });
}

const areasOf = (r: Rule): string => JSON.stringify([[...(r.when?.fsrMapArea ?? [])].sort(), [...(r.when?.lotSizeMapArea ?? [])].sort()]);
const areasRead = (c: Candidate): string => JSON.stringify([c.areas?.map === "fsr" ? [...c.areas.names].sort() : [], c.areas?.map === "lot_size" ? [...c.areas.names].sort() : []]);
const tests = (r: Rule) => !!(r.control || r.measure || r.envelope);

export type Pair = { base: BaseRule; candidate: Candidate; same: boolean; remark: string | null };

/** The best reading of each rule of the pack. A rule read for only part of what the pack's covers never replaces it with another figure. */
export function pairUp(base: readonly BaseRule[], rules: readonly Candidate[]): Map<string, Pair> {
  const out = new Map<string, Pair>();
  for (const b of base) {
    if (!b.slot) continue;
    const key = b.uses.filter((u) => u !== "house" && u !== "dual_detached");
    const must = key.length ? key : b.uses;
    const tries = rules
      .filter((c) => c.slot === b.slot && c.uses.some((u) => b.uses.includes(u)) && areasRead(c) === areasOf(b.rule) && !(c.areas && !["fsr", "lot_size"].includes(c.areas.map)) && !(c.condition && tests(b.rule)))
      .flatMap((c) => {
        const v = compareValues(b.rule.value, c.value, [c.value.type === "text" ? c.value.text : ruleText({ value: c.value, unit: "" }), ...c.quotes.map((q) => q.quote)].join(" "), b.rule.kind === "standard");
        const same = v.mark === "match" || (v.mark === "words" && c.value.type === "text" && b.rule.value.type === "text" && c.value.text.trim().toLowerCase() === b.rule.value.text.trim().toLowerCase());
        if (!v.mark || (!same && !must.every((u) => c.uses.includes(u)))) return [];
        // A figure in place of words, or words in place of a figure a site is tested on: for a person to see as a change.
        return [{ base: b, candidate: c, same, remark: v.remark }];
      })
      .sort((x, y) => Number(y.same) - Number(x.same) || x.candidate.flags.length - y.candidate.flags.length);
    if (tries.length) out.set(b.rule.id, tries[0]);
  }
  return out;
}

/** Whether what was read should have had this rule: any LEP pages for an LEP rule; for a DCP rule, something on the same topic. */
export function lookedFor(b: BaseRule, rules: readonly Candidate[], read: readonly DocType[]): boolean {
  const doc: DocType = b.rule.kind === "standard" ? "lep" : "dcp";
  return (read.includes(doc) || (doc === "dcp" && read.includes("spec"))) && (doc === "lep" || rules.some((c) => c.doc !== "lep" && slotOf(c.slot)!.group === b.group));
}

export type ChangeLine = { what: string; was: string; now: string; remark: string | null };

const isHpc = (c: Contribution) => c.id === "hpc";
const levyWords = (c: Contribution) => (c.area ? `${c.area.name}: ` : "") + (c.percentOfCost ? levyText(c.percentOfCost) : c.perAdditionalDwelling !== null ? `$${c.perAdditionalDwelling.toLocaleString("en-AU")} for each additional dwelling` : "No amount");

export type UpdateInput = {
  base: RulePack;
  today: string;
  pairs: ReadonlyMap<string, Pair>;
  /** The draft assembled from the readings: those standing in for a pack rule, then the rest. */
  draft: Draft;
  /** The reading that stands in for each pack rule, as it is in `draft`. */
  standIn: ReadonlyMap<string, Candidate>;
  removed: ReadonlySet<string>;
  kept: ReadonlyMap<string, string>;
  permissionsRead: boolean;
  leviesRead: boolean;
  roadsRead: boolean;
};

/** The current pack with the readings put into it. Its own wiring (what a rule is tested against, map areas, routes) stays. */
export function updatedPack(i: UpdateInput): { pack: RulePack; lines: ChangeLine[] } {
  const pack = structuredClone(i.base);
  const lines: ChangeLine[] = [];
  pack.version = i.base.version + 1;
  pack.checked = i.today;
  const used = new Set(i.standIn.values());
  pack.rules = pack.rules.flatMap((old) => {
    if (i.removed.has(old.id)) return [];
    const reviewed = i.kept.get(old.id);
    if (reviewed) return [{ ...old, status: "Confirmed" as const, checked: i.today, source: `${old.source}, kept, ${reviewed}` }];
    const from = i.standIn.get(old.id);
    const now = from && i.draft.rules.find((r) => r.from === from);
    if (!now) return [old];
    const { value, clause, instrument, source, status, kind, note } = now;
    const next: Rule = { ...old, value, clause, instrument, source, status, kind, checked: i.today, ...(now.page ? { page: now.page } : {}), ...(now.noVariation ? { noVariation: true as const } : {}), ...(note ? { note } : {}) };
    if (!now.page) delete next.page;
    if (!now.noVariation) delete next.noVariation;
    // Words can't be tested.
    if (value.type === "text" && old.value.type !== "text") for (const k of ["control", "measure", "envelope"] as const) delete next[k];
    return [next];
  });
  const newIds = new Map<string, string>();
  for (const r of i.draft.rules.filter((r) => !used.has(r.from))) {
    let id = r.id;
    for (let n = 2; pack.rules.some((x) => x.id === id); n++) id = `${r.from.slot}_${n}`;
    newIds.set(r.id, id);
    pack.rules.push({ ...(Object.fromEntries(Object.entries(r).filter(([k]) => k !== "uses" && k !== "from")) as Rule), id });
  }
  const ids = new Set(pack.rules.map((r) => r.id));
  for (const r of pack.rules) if (r.unless) r.unless = r.unless.filter((id) => ids.has(id));
  for (const [id, p] of Object.entries(pack.pathways)) {
    const read = i.draft.pack.pathways[id as PathwayId];
    const da = p.routes.DA;
    if (da?.rules) da.rules = [...da.rules.filter((x) => ids.has(x)), ...(read?.routes.DA?.rules ?? []).flatMap((x) => newIds.get(x) ?? [])];
    if (!i.permissionsRead || !read) continue;
    for (const k of ["permission", "detachedPermission"] as const) {
      const [was, now] = [p[k]?.value, read[k]?.value];
      if (was !== now && (id === "dual_occ" || id === "semi_torrens" || id === "kdr")) lines.push({ what: `Permissibility, ${id === "kdr" ? "dwelling house" : id === "semi_torrens" ? "semi-detached" : k === "permission" ? "dual occupancy" : "dual occupancy (detached)"}`, was: was ?? "Not given apart", now: now ?? "Not given apart", remark: null });
      if (read[k]) p[k] = read[k];
      else delete p[k];
    }
  }
  if (i.leviesRead) {
    const now = i.draft.pack.contributions.filter((c) => !isHpc(c));
    const was = i.base.contributions.filter((c) => !isHpc(c));
    pack.contributions = [...now, ...i.base.contributions.filter(isHpc)];
    const [a, b] = [was, now].map((l) => l.map(levyWords).join("; "));
    if (a !== b) lines.push({ what: "Contributions", was: a || "None", now: b || "None", remark: null });
  }
  if (i.roadsRead && i.draft.pack.majorRoads) {
    const [was, now] = [i.base.majorRoads, i.draft.pack.majorRoads];
    pack.majorRoads = now;
    const said = (m: typeof was) => (m ? `${m.setback} m, ${m.roads.length} roads` : "None");
    if (JSON.stringify(was?.roads.map((r) => r.name)) !== JSON.stringify(now.roads.map((r) => r.name)) || was?.setback !== now.setback) lines.push({ what: "Major roads", was: said(was), now: said(now), remark: null });
  }
  pack.covered = [...new Set([...(i.base.covered ?? []), ...(i.draft.pack.covered ?? [])])];
  return { pack, lines };
}
