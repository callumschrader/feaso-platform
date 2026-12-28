/**
 * Turns the rules read from a council's documents into a draft rule pack
 * (Package D5a). Pure, tested. A rule that passes every free check is
 * Confirmed (review.ts); anything flagged is VERIFY. A rule with a
 * condition the packs can't express is kept for information and never tested,
 * so it can't decide a site it may not apply to. The draft goes through the
 * same packIssues as the built-in files.
 */
import type { Contribution, PathwayId, Permission, Rule, RulePack } from "../rules/types.ts";
import { passes } from "./review.ts";
import { SLOTS, slotOf, USE_LABELS, USES, type Use } from "./slots.ts";
import type { Candidate, combine } from "./validate.ts";

export type DraftInfo = { id: string; name: string; lep: string; zone: string; today: string; /** State-wide, so carried over from the packs, never read from a council's plan. */ hpc: Contribution | null };
export type DraftRule = Rule & { uses: Use[]; from: Candidate };
export type Draft = { pack: RulePack; rules: DraftRule[]; /** Slots nothing was found for. */ gaps: { slot: string; label: string; uses: Use[] }[] };

const DUAL: readonly Use[] = ["dual_attached", "dual_detached"];
/** The months every built-in council pack models until a council has precedents of its own. */
const PROGRAMME = { approve: 6, approveWithVariation: 7, note: "No precedents entered for this council yet: the same modelled months as the other councils." };

/** One rule for each group of uses that needs its own conditions: a form (attached or detached) only means something for a dual occupancy. */
function split(uses: readonly Use[]): Use[][] {
  const dual = uses.filter((u) => DUAL.includes(u));
  const rest = uses.filter((u) => !DUAL.includes(u));
  return dual.length === 1 && rest.length ? [dual, rest] : [[...uses]];
}

const cap = (s: string) => `${s[0].toUpperCase()}${s.slice(1)}`;
const has = (uses: readonly Use[], ...of: Use[]) => of.some((u) => uses.includes(u));

function toRules(c: Candidate, today: string): Omit<DraftRule, "id">[] {
  const slot = slotOf(c.slot)!;
  return split(c.uses).map((uses) => {
    const form = has(uses, "dual_attached") !== has(uses, "dual_detached") ? (has(uses, "dual_attached") ? ("attached" as const) : ("detached" as const)) : undefined;
    const area = c.areas?.map === "fsr" ? { fsrMapArea: c.areas.names } : c.areas?.map === "lot_size" ? { lotSizeMapArea: c.areas.names } : undefined;
    const elsewhere = c.areas && !area ? `Only in ${c.areas.names.join(", ")}` : null;
    // In words, or limited in a way a pack can't express: information only.
    const tested = !c.condition && !elsewhere && c.value.type !== "text";
    const when = form || area ? { ...(form ? { form } : {}), ...area } : undefined;
    const page = c.quotes[0]?.page;
    const note = [c.condition ? `Only where: ${c.condition}` : null, elsewhere, c.note].filter(Boolean).join(". ");
    const own = uses.length < USES.length ? `, ${uses.length === 2 && uses.every((u) => DUAL.includes(u)) ? "dual occupancy" : uses.map((u) => USE_LABELS[u]).join(", ")}` : "";
    return {
      label: `${slot.label}${own}`,
      value: c.value,
      unit: slot.unit,
      kind: c.doc === "lep" ? "standard" : "dcp",
      clause: c.clause,
      instrument: c.instrument,
      source: `${c.instrument}${page ? `, page ${page}` : ""}${c.reviewed ? `, ${c.reviewed}` : ""}`,
      ...(page ? { page } : {}),
      checked: today,
      status: passes(c) ? "Confirmed" : "VERIFY",
      ...(c.noVariation ? { noVariation: true as const } : {}),
      ...(when ? { when } : {}),
      ...(tested && slot.control && (c.value.type !== "from" || slot.key === "lot_result") && has(uses, ...DUAL) ? { control: slot.control } : {}),
      ...(tested && slot.measure ? { measure: slot.measure } : {}),
      ...(tested && slot.envelope ? { envelope: slot.envelope } : {}),
      ...(slot.topic ? { topic: slot.topic } : {}),
      ...(note ? { note } : {}),
      uses,
      from: c,
    };
  });
}

export function assembleDraft(found: ReturnType<typeof combine>, info: DraftInfo): Draft {
  const rules: DraftRule[] = [];
  // A clause's own table comes before the map it replaces: the evaluator takes the first that gives a figure.
  const ordered = [...found.rules].sort((a, b) => SLOTS.findIndex((s) => s.key === a.slot) - SLOTS.findIndex((s) => s.key === b.slot) || Number(a.value.type === "from") - Number(b.value.type === "from"));
  for (const c of ordered)
    for (const r of toRules(c, info.today)) {
      const same = rules.filter((x) => x.from.slot === c.slot).length;
      rules.push({ ...r, id: `${c.slot}${same ? `_${same + 1}` : ""}` });
    }
  const ids = (skip: readonly string[], ...uses: Use[]) => rules.filter((r) => has(r.uses, ...uses) && !skip.includes(r.from.slot)).map((r) => r.id);
  const permission = (use: Use): Permission => {
    const p = found.permissions.find((x) => x.use === use);
    return p
      ? { value: p.value, clause: p.clause, status: passes(p) ? "Confirmed" : "VERIFY", ...(p.flags.length || p.reviewed ? { note: [...p.flags, ...(p.reviewed ? [cap(p.reviewed)] : [])].join(". ") } : {}) }
      : { value: "Check", clause: `Land Use Table, Zone ${info.zone}`, status: "VERIFY", note: "The Land Use Table hasn't been read." };
  };
  const [attached, detached] = [permission("dual_attached"), permission("dual_detached")];
  const dual = {
    permission: attached,
    ...(attached.value !== detached.value ? { detachedPermission: { ...detached, ...(detached.value === "Prohibited" ? { unconfirmed: true as const, note: "Prohibited by the LEP. Possible only under Housing SEPP s 166, subject to its exclusions." } : {}) } } : {}),
  };
  const da = (rulesFor: string[]) => ({ rules: rulesFor, programme: PROGRAMME });
  const LOTS = ["lot_result", "lot_strata"];
  const pathways: Partial<Record<PathwayId, NonNullable<RulePack["pathways"][PathwayId]>>> = {
    kdr: { permission: permission("house"), routes: { DA: da(ids([...LOTS, "lot_parent", "frontage_each"], "house")) } },
    dual_occ: { ...dual, routes: { DA: da(ids(["lot_result"], ...DUAL)), CDC: { ref: "STATE-LRHDC" }, LMR: { ref: "STATE-LMR" } } },
    dual_occ_torrens: { ...dual, routes: { DA: da(ids(["lot_strata"], ...DUAL)), CDC: { ref: "STATE-LRHDC", twoStep: true }, LMR: { ref: "STATE-LMR" } } },
    semi_torrens: { permission: permission("semi"), routes: { DA: da(ids(["lot_strata"], "semi")) } },
  };
  const used = new Set(Object.values(pathways).flatMap((p) => p.routes.DA?.rules ?? []));
  const kept = rules.filter((r) => used.has(r.id));
  const contributions: Contribution[] = found.levies.map((l, i) => ({
    id: i ? `levy_${i + 1}` : "levy",
    ...(l.area ? { area: l.area } : {}),
    label: `${l.bands ? "s7.12 levy" : "Contribution"}${l.area ? `, ${l.area.name}` : ""}`,
    perAdditionalDwelling: l.bands ? null : l.amount,
    ...(l.bands ? { percentOfCost: l.bands } : {}),
    status: passes(l) ? "Confirmed" : "VERIFY",
    checked: info.today,
    note: [[`${l.instrument} ${l.clause}`.trim(), l.applies].filter(Boolean).join(": "), l.reviewed ? cap(l.reviewed) : null].filter(Boolean).join(". "),
  }));
  const gaps = SLOTS.flatMap((s) => {
    const uses = USES.filter((u) => !found.rules.some((r) => r.slot === s.key && r.uses.includes(u)) && !found.none.some((n) => n.slot === s.key && n.uses.includes(u)));
    return uses.length ? [{ slot: s.key, label: s.label, uses }] : [];
  });
  const roads = found.majorRoads;
  const pack: RulePack = {
    id: info.id,
    version: 1,
    kind: "council",
    name: info.name,
    checked: info.today,
    recheckBy: null,
    applies: { lep: info.lep, zones: [info.zone] },
    gaps: gaps.map((g) => `${g.label}${g.uses.length < USES.length ? ` (${g.uses.map((u) => USE_LABELS[u]).join(", ")})` : ""}`),
    rules: kept.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "uses" && k !== "from")) as Rule),
    pathways,
    contributions: [...contributions, ...(info.hpc ? [info.hpc] : [])],
    ...(roads ? { majorRoads: { setback: roads.setback, clause: roads.clause || roads.instrument, roads: roads.roads } } : {}),
    covered: [...new Set(found.rules.map((r) => r.instrument))],
    precedents: [],
  };
  return { pack, rules: kept, gaps };
}
