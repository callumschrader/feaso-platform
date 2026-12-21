/**
 * Contributions itemised (Package C2a). Pure, tested.
 *
 * The engine still reads one figure, `inputs.contrib`. `scenarios.contributions`
 * keeps what it's made of: each item with its basis, source and the date it was
 * checked. Saving the list writes both together, so a site that never itemises
 * sends exactly the request it did before.
 *
 *   fixed  an amount per site (s7.11, HPC)
 *   levy   a percentage of the building cost (Randwick s7.12): worked out
 *          again from the costs, and flagged when it moves by $100 or more
 *   bond   refundable (tree bond, security deposit): listed, never a cost
 *
 * Suggestions come from the rule pack and `rules/data/hpc.json`: planning
 * numbers stay in data, never here.
 */
import HPC from "../rules/data/hpc.json" with { type: "json" };
import { getModule } from "../engine/index.ts";
import { levyCost } from "../pathways/evaluate.ts";
import { levyOn } from "../rules/value.ts";
import { sydneyDay } from "../rules/label.ts";
import type { RulePack } from "../rules/types.ts";
import { adoptedOf } from "./adopted.ts";
import { devTypeOf } from "./dev-types.ts";
import { buildEngineRequest } from "./engine-request.ts";
import { coveringPackOf } from "./pathways.ts";
import type { Json, SiteBundle } from "./types.ts";

export const BASES = ["fixed", "levy", "bond"] as const;
export type Basis = (typeof BASES)[number];
export const BASIS_LABELS: Record<Basis, string> = { fixed: "Amount", levy: "% of building cost", bond: "Refundable bond (not a cost)" };

export type ContributionItem = {
  id: string;
  label: string;
  amount: number;
  basis: Basis;
  source: string;
  sourceUrl: string | null;
  /** YYYY-MM-DD. */
  checked: string;
};
export type Contributions = { items: ContributionItem[]; by: string | null; at: string | null };

/** A choice offered beside an item (the HPC's other class). */
export type Alternative = { label: string; amount: number; note: string };
export type Suggestion = ContributionItem & { status: "Confirmed" | "VERIFY"; note: string; rateLabel?: string; alternative?: Alternative };

export const MAX_ITEMS = 12;
export const MAX_AMOUNT = 5_000_000;
/** Below this, a levy that moved isn't worth a flag (A$), as for an adopted pathway's levy. */
export const LEVY_MOVE = 100;
export const HPC_SOURCE_URL = HPC.sourceUrl;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const httpsUrl = (v: unknown): string | null => {
  const s = str(v);
  return /^https:\/\/[^\s]+$/i.test(s) && s.length <= 500 ? s : null;
};
/** A real calendar day, YYYY-MM-DD. */
export function isDay(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
const cents = (n: number) => Math.round(n * 100) / 100;

export function readContributions(json: Json | undefined): Contributions | null {
  if (!isObj(json) || !Array.isArray(json.items)) return null;
  const items = json.items.flatMap((v): ContributionItem[] => {
    if (!isObj(v) || typeof v.amount !== "number" || !Number.isFinite(v.amount)) return [];
    const basis = BASES.find((b) => b === v.basis) ?? "fixed";
    return [{ id: str(v.id) || "item", label: str(v.label), amount: v.amount, basis, source: str(v.source), sourceUrl: httpsUrl(v.sourceUrl), checked: str(v.checked) }];
  });
  return { items, by: str(json.by) || null, at: str(json.at) || null };
}

/** What counts towards the feasibility: everything but bonds. */
export const totalOf = (items: readonly Pick<ContributionItem, "amount" | "basis">[]): number => cents(sum(items.filter((i) => i.basis !== "bond").map((i) => i.amount)));

const rawInputs = (b: SiteBundle): Record<string, unknown> => (isObj(b.scenario?.inputs) ? (b.scenario.inputs as Record<string, unknown>) : {});

/** The contributions figure the feasibility uses now (the default when none is entered). */
export function currentContrib(bundle: SiteBundle): number | null {
  const v = buildEngineRequest(bundle).inputs.contrib;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** New dwellings beyond the one on the site now: what the per-dwelling rates multiply. */
export function additionalDwellings(bundle: SiteBundle): number {
  const n = Number(buildEngineRequest(bundle).inputs.dwellings ?? (devTypeOf(bundle) === "townhouses" ? NaN : 2));
  return Number.isFinite(n) && n > 1 ? n - 1 : 1;
}

/** The building cost a percentage levy is worked out on (with GST), or null when the costs aren't complete. */
export function siteLevyCost(bundle: SiteBundle): number | null {
  try {
    const core = getModule(devTypeOf(bundle) ?? "duplex").toCoreInputs(buildEngineRequest(bundle).inputs);
    return levyCost(core);
  } catch {
    return null;
  }
}

const packSource = (pack: RulePack, label: string, checked: string) => `From rule pack ${pack.id}: ${label}, checked ${checked}`;

/**
 * Which HPC rate the list starts from (owner, 21 Dec 2026): the lot rate for
 * any Torrens subdivision (an adopted pathway, or a Torrens product), since the
 * 59 Neville St precedent paid it; the medium-density rate only for a dual
 * occupancy without subdivision. Strata and community title aren't named in
 * that decision: they take the lot rate too, the higher of the two, until
 * the owner says otherwise. Either way it's VERIFY, with the other rate a click away.
 */
export function hpcBasis(bundle: SiteBundle): "lot" | "mediumDensity" {
  if (adoptedOf(bundle)) return "lot";
  const title = (bundle.scenario?.product as { title?: unknown } | null)?.title ?? (bundle.site as { title?: unknown }).title;
  return typeof title === "string" && title !== "" ? "lot" : "mediumDensity";
}

/** What the council's plan and the HPC give for this site. */
export function suggestedItems(bundle: SiteBundle, today: string = sydneyDay(new Date())): Suggestion[] {
  const pack = coveringPackOf(bundle);
  const extra = additionalDwellings(bundle);
  const out: Suggestion[] = [];
  for (const c of pack?.contributions ?? []) {
    if (c.id === "hpc") continue;
    if (c.percentOfCost) {
      const cost = siteLevyCost(bundle);
      if (cost === null) continue;
      const { amount, percent } = levyOn(c.percentOfCost, cost);
      out.push({ id: c.id, label: `${c.label} (${percent}% of ${dollars(Math.round(cost))} with GST)`, amount, basis: "levy", source: packSource(pack!, c.label, c.checked), sourceUrl: null, checked: today, status: c.status, note: c.note });
    } else if (c.perAdditionalDwelling !== null) {
      out.push({ id: c.id, label: c.label, amount: c.perAdditionalDwelling * extra, basis: "fixed", source: packSource(pack!, c.label, c.checked), sourceUrl: null, checked: today, status: c.status, note: c.note });
    }
  }
  const md = HPC.rates.mediumDensityDwelling;
  const lot = HPC.rates.dwellingLot;
  const mdItem = { rateLabel: "Medium-density rate", amount: md.amount * extra, source: `HPC Order 2024 ${md.clause.split(";")[0]}: ${dollars(md.amount)} per new medium-density dwelling, rate as at ${HPC.asAt}` };
  const lotItem = { rateLabel: "Lot rate", amount: lot.amount * extra, source: `HPC Order 2024 ${lot.clause.split(";")[0]}: ${dollars(lot.amount)} per new dwelling lot, rate as at ${HPC.asAt}` };
  const [first, other] = hpcBasis(bundle) === "lot" ? [lotItem, mdItem] : [mdItem, lotItem];
  out.push({
    id: "hpc",
    label: "Housing and Productivity Contribution",
    amount: first.amount,
    basis: "fixed",
    source: first.source,
    sourceUrl: HPC.sourceUrl,
    checked: today,
    status: "VERIFY",
    rateLabel: first.rateLabel,
    note:
      hpcBasis(bundle) === "lot"
        ? "The lot rate, as the 59 Neville St precedent paid for a Torrens subdivision. The Order may allow the medium-density rate where one consent covers the dwellings and the subdivision: check the council's condition. Indexed quarterly."
        : "A dual occupancy without subdivision: the medium-density rate. Check the council's condition. Indexed quarterly.",
    alternative: { label: other.rateLabel, amount: other.amount, note: other.source },
  });
  return out;
}

const dollars = (n: number) => `$${Math.round(n).toLocaleString("en-AU")}`;

/** The list to start from: what's saved, else the suggestions; with no rule pack, today's figure as one item. */
export function startingItems(bundle: SiteBundle, today: string = sydneyDay(new Date())): ContributionItem[] {
  const saved = readContributions(bundle.scenario?.contributions);
  if (saved?.items.length) return saved.items;
  const suggested: ContributionItem[] = suggestedItems(bundle, today).map((s) => ({ id: s.id, label: s.label, amount: s.amount, basis: s.basis, source: s.source, sourceUrl: s.sourceUrl, checked: s.checked }));
  if (coveringPackOf(bundle)) return suggested;
  const now = currentContrib(bundle);
  const entered = typeof rawInputs(bundle).contrib === "number";
  return [
    { id: "council", label: "Council contributions (s7.11 or s7.12)", amount: Math.max(0, (now ?? 0) - (suggested.find((s) => s.id === "hpc")?.amount ?? 0)), basis: "fixed", source: entered ? "Entered by hand" : "Model default: check the council's contributions plan", sourceUrl: null, checked: today },
    ...suggested.filter((s) => s.id === "hpc"),
  ];
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; errors: string[] };

/** The list a person saves. Every item needs a source and the date it was checked. */
export function parseItems(raw: unknown, today: string = sydneyDay(new Date())): Parsed<ContributionItem[]> {
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, errors: ["Add at least one item."] };
  if (raw.length > MAX_ITEMS) return { ok: false, errors: [`Up to ${MAX_ITEMS} items.`] };
  const errors: string[] = [];
  const ids = new Set<string>();
  const items = raw.map((v, n): ContributionItem => {
    const o = isObj(v) ? v : {};
    const at = `Item ${n + 1}`;
    const label = str(o.label);
    if (label.length < 2 || label.length > 120) errors.push(`${at}: name it (up to 120 characters).`);
    const amount = typeof o.amount === "number" ? o.amount : Number.NaN;
    if (!Number.isFinite(amount) || amount < 0 || amount > MAX_AMOUNT) errors.push(`${at}: enter an amount from $0 to ${dollars(MAX_AMOUNT)}.`);
    const basis = BASES.find((b) => b === o.basis);
    if (!basis) errors.push(`${at}: choose what kind it is.`);
    const source = str(o.source);
    if (source.length < 3 || source.length > 300) errors.push(`${at}: say where the amount comes from.`);
    const checked = str(o.checked);
    if (!isDay(checked) || checked > today) errors.push(`${at}: enter the date it was checked (not in the future).`);
    const sourceUrl = o.sourceUrl === null || o.sourceUrl === undefined || str(o.sourceUrl) === "" ? null : httpsUrl(o.sourceUrl);
    if (sourceUrl === null && str(o.sourceUrl)) errors.push(`${at}: the link must start with https://`);
    let id = str(o.id).replace(/[^\w-]/g, "").slice(0, 40) || `item${n + 1}`;
    while (ids.has(id)) id = `${id}x`;
    ids.add(id);
    return { id, label, amount: cents(amount), basis: basis ?? "fixed", source, sourceUrl, checked };
  });
  if (!items.some((i) => i.basis !== "bond") && !errors.length) errors.push("At least one item must count as a cost (not only bonds).");
  return errors.length ? { ok: false, errors } : { ok: true, value: items };
}

/** What saving the list writes: the scenario's contributions and `inputs.contrib`. */
export function planContributions(bundle: SiteBundle, items: readonly ContributionItem[], ctx: { userId: string; at: string }): { inputs: Record<string, unknown>; contributions: Contributions; total: number } {
  const total = totalOf(items);
  return { inputs: { ...rawInputs(bundle), contrib: total }, contributions: { items: [...items], by: ctx.userId, at: ctx.at }, total };
}

export type ContributionFlag = { kind: "mismatch" | "levy"; text: string; short: string };

/**
 * Why the list needs another look: the figure no longer matches it (someone
 * adopted a pathway or edited the cost), or a levy line moved with the costs.
 */
export function contributionFlags(bundle: SiteBundle): ContributionFlag[] {
  const saved = readContributions(bundle.scenario?.contributions);
  if (!saved?.items.length) return [];
  const total = totalOf(saved.items);
  const now = currentContrib(bundle);
  if (now !== null && Math.abs(now - total) >= 1) {
    return [{ kind: "mismatch", text: `Contributions: the feasibility uses ${dollars(now)}, the itemised list adds up to ${dollars(total)}. Save the list again or change it`, short: "Contributions — figure doesn't match the list" }];
  }
  const out: ContributionFlag[] = [];
  const pack = coveringPackOf(bundle);
  const cost = siteLevyCost(bundle);
  for (const i of saved.items.filter((x) => x.basis === "levy")) {
    const bands = pack?.contributions.find((c) => c.id === i.id && c.percentOfCost)?.percentOfCost ?? pack?.contributions.find((c) => c.percentOfCost)?.percentOfCost;
    if (!bands || cost === null) continue;
    const was = i.amount;
    const fresh = levyOn(bands, cost).amount;
    if (Math.abs(fresh - was) >= LEVY_MOVE) out.push({ kind: "levy", text: `Contributions: the ${i.label.replace(/ \(.*$/, "")} follows the building cost, which now gives ${dollars(fresh)}. The list has ${dollars(was)}`, short: `Contributions — levy now ${dollars(fresh)}` });
  }
  return out;
}
