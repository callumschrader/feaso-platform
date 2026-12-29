/**
 * Which of a council's contributions plans a site is under (Package D5d).
 * Pure, tested. No map layer gives a plan's land, so it goes by suburb:
 *
 *   one plan covers the whole suburb      that one
 *   two plans may apply, or a plan covers  a person checks the plan's map. Until
 *   only part of the suburb                then the dearer one is used, so land
 *                                         isn't overvalued (owner, 29 Dec 2026)
 *   a plan the pack doesn't hold covers    "Different plan": its amount isn't
 *   the whole suburb, or a person says    known, so a person enters it
 *   so
 *   one covers part of the suburb, or     a person checks its map. Until then
 *   nobody said how much                  the pack's own plan is used
 *
 * A pack with one set of contributions and no `otherPlans` gives `null` here
 * and is read exactly as before.
 */
import type { Contribution, OtherPlan, RulePack } from "./types.ts";
import { levyOn } from "./value.ts";

/** What the evaluator is told, on the site: only for a pack whose contributions differ by land. */
export type Charged = {
  /** Areas of the pack that may apply; empty when the pack has one plan. */
  areas: string[];
  /** On land under a plan the pack doesn't hold. */
  elsewhere: boolean;
};
export type PlanOption = { key: string; label: string };
/** The person's answer, and the suburb it was given for. */
export type PlanAnswer = { plan: string; suburb: string | null };
export type PlanView = {
  suburb: string | null;
  charged: Charged;
  /** What a person can choose between. */
  options: PlanOption[];
  /** The option in use, when one is settled. */
  chosen: PlanOption | null;
  by: "suburb" | "person" | null;
  /** Plans the pack doesn't hold that may be this site's, or were ruled out by its zone. */
  others: (OtherPlan & { ruledOut: boolean })[];
  /** Why a person has to look; null when it's settled. */
  open: string | null;
};

/** The pack's own plan, where it isn't split by area. */
export const PACK_PLAN = "pack";
const areaKey = (name: string) => `area:${name}`;
const otherKey = (title: string) => `other:${title}`;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const inList = (list: readonly string[], suburb: string) => list.some((s) => same(s, suburb));
const and = (l: readonly string[]) => (l.length > 1 ? `${l.slice(0, -1).join(", ")} and ${l.at(-1)}` : (l[0] ?? ""));
/** State-wide, so charged whatever the council's plan. */
const isState = (c: Contribution) => c.id === "hpc";

export function planView(pack: Pick<RulePack, "name" | "contributions" | "otherPlans">, at: { suburb: string | null; zone: string }, answer: PlanAnswer | null): PlanView | null {
  const areas = [...new Map(pack.contributions.flatMap((c) => (c.area ? [[c.area.name, c.area] as const] : []))).values()];
  const plans = pack.otherPlans ?? [];
  if (!areas.length && !plans.length) return null;
  const { suburb } = at;
  const others = plans.filter((o) => suburb === null || inList(o.suburbs, suburb)).map((o) => ({ ...o, ruledOut: !!o.zones && !o.zones.includes(at.zone) }));
  const near = others.filter((o) => !o.ruledOut);
  const here = suburb === null ? areas : areas.filter((a) => inList(a.suburbs, suburb));
  const usable = here.length ? here : areas;
  const options: PlanOption[] = [...(areas.length ? areas.map((a) => ({ key: areaKey(a.name), label: a.name })) : [{ key: PACK_PLAN, label: `${pack.name}'s plan in these rules` }]), ...plans.map((o) => ({ key: otherKey(o.title), label: `${o.title} (not in these rules)` }))];
  const base = { suburb, options, others };

  // An answer for another suburb, or a plan these rules no longer have, is asked again.
  const said = answer && (answer.suburb ?? "").toLowerCase() === (suburb ?? "").toLowerCase() ? (options.find((o) => o.key === answer.plan) ?? null) : null;
  if (said) {
    const area = areas.find((a) => areaKey(a.name) === said.key);
    return { ...base, charged: { areas: area ? [area.name] : [], elsewhere: said.key.startsWith("other:") }, chosen: said, by: "person", open: null };
  }
  // Nothing else claims the suburb, and that plan was said to cover all of it.
  if (suburb !== null && !here.length && near.length === 1 && near[0].part === false) {
    return { ...base, charged: { areas: [], elsewhere: true }, chosen: options.find((o) => o.key === otherKey(near[0].title))!, by: "suburb", open: null };
  }
  const charged = { areas: usable.map((a) => a.name), elsewhere: false };
  const names = [...usable.map((a) => a.name), ...near.map((o) => o.title)];
  const open =
    suburb === null
      ? areas.length || near.length
        ? "the site's suburb isn't known, so its contributions plan isn't either. Look up planning again, or choose the plan"
        : null
      : areas.length && !here.length
        ? `none of the plans in these rules lists ${suburb}. Ask the council which applies, then choose it`
        : names.length > 1
          ? `${and(names)} may each apply in ${suburb}. Check the plan's map, then choose`
          : here.length === 1 && here[0].part
            ? `${here[0].name} covers only part of ${suburb}. Check the plan's map, then choose`
            : near.length
              ? `${near[0].title}, which these rules don't hold, ${near[0].part ? `covers only part of ${suburb}` : `applies to some land in ${suburb}`}. Check the plan's map, then choose`
              : null;
  const only = options.find((o) => (usable.length === 1 ? o.key === areaKey(usable[0].name) : o.key === PACK_PLAN)) ?? null;
  return { ...base, charged, chosen: open ? null : only, by: open ? null : "suburb", open };
}

/** The pack with only the contributions that may apply to the site. */
export function chargedPack(pack: RulePack, charged: Charged | null | undefined): RulePack {
  if (!charged) return pack;
  const contributions = pack.contributions.filter((c) => isState(c) || (!charged.elsewhere && (!c.area || charged.areas.includes(c.area.name))));
  return { ...pack, contributions };
}

export type Levied = {
  rows: Contribution[];
  /** The area whose plan is used; null when the pack has one plan. */
  plan: string | null;
  /** The dearer of these, until a person says which applies. */
  dearerOf: string[];
  fixed: number;
  levy: { percent: number; amount: number; cost: number } | null;
  total: number;
};

/** What the pack charges for `extra` more dwellings at this cost. Where several areas may apply, the dearest one's rows. */
export function leviedOn(pack: Pick<RulePack, "contributions">, cost: number | null, extra = 1): Levied {
  const names = [...new Set(pack.contributions.flatMap((c) => (c.area ? [c.area.name] : [])))];
  const price = (rows: Contribution[], plan: string | null): Levied => {
    const bands = rows.find((c) => c.percentOfCost)?.percentOfCost;
    const levy = bands && cost !== null ? { ...levyOn(bands, cost), cost } : null;
    const fixed = rows.reduce((n, c) => n + (c.perAdditionalDwelling ?? 0), 0) * extra;
    return { rows, plan, dearerOf: names.length > 1 ? names : [], fixed, levy, total: fixed + (levy?.amount ?? 0) };
  };
  if (names.length < 2) return price([...pack.contributions], names[0] ?? null);
  return names.map((n) => price(pack.contributions.filter((c) => !c.area || c.area.name === n), n)).reduce((a, b) => (b.total > a.total ? b : a));
}
