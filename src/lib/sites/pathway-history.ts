/**
 * Why the recommended pathway changed (Package D3). Each time the
 * recommendation changes, a row in pathway_history keeps what moved it and
 * the inputs it was worked out from. Pure, tested; site-data.ts writes the
 * rows when someone who can edit the site opens it.
 *
 * - The first row is the starting point, with nothing to explain.
 * - Compared with the last recorded recommendation and its inputs, not the
 *   last page view, so slow drift is caught and explained too.
 * - Two options within 2% are too close to call: neither replaces the other.
 * - Nothing on the site changes: the adopted pathway stays until a person acts.
 */
import { compStats } from "../engine/core/comps.ts";
import { evaluatePathways } from "../pathways/evaluate.ts";
import type { PathwayEvaluation, PathwayMoney, PathwayOption, PathwaySite } from "../pathways/types.ts";
import { sydneyDay } from "../rules/label.ts";
import type { RulePack } from "../rules/types.ts";
import { packsOf } from "../rules/versions.ts";
import { moneyShort } from "./format.ts";
import { pathwayInputs } from "./pathways.ts";
import { HISTORY_LIMIT, type PathwayHistoryRow, type SiteBundle } from "./types.ts";

type Rec = Record<string, unknown>;
const isObj = (v: unknown): v is Rec => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** The evaluator's inputs as plain JSON: the pack by id, and no sales (only the price worked out from them). */
export type HistoryBasis = { site: Rec; money: Rec; rlv: Record<string, number> };
/** One input that moved the recommendation. `alone`: changing it by itself is enough. */
export type Cause = { field: string; label: string; from: string | null; to: string | null; alone: boolean };
export type HistoryDetail = { causes: Cause[]; labels: Record<string, string>; rlv: Record<string, { before: number | null; after: number | null }> };
export type HistoryPlan = { seq: number; previous: string | null; recommended: string; detail: HistoryDetail; basis: HistoryBasis };

/** Keys sorted, so inputs compare the same after a trip through the database. */
function sorted(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sorted);
  if (!isObj(v)) return v ?? null;
  return Object.fromEntries(
    Object.keys(v)
      .filter((k) => v[k] !== undefined)
      .sort()
      .map((k) => [k, sorted(v[k])]),
  );
}
const key = (v: unknown) => JSON.stringify(sorted(v));

const optionsOf = (ev: PathwayEvaluation | null): PathwayOption[] => (ev?.state === "evaluated" ? ev.options : []);
const rlvs = (ev: PathwayEvaluation | null): Record<string, number> => Object.fromEntries(optionsOf(ev).flatMap((o) => (o.money ? [[o.key, Math.round(o.money.rlv)]] : [])));

export function basisOf(x: { site: PathwaySite; money: PathwayMoney }, ev: PathwayEvaluation | null): HistoryBasis {
  const { core } = x.money;
  const own = core ? (core.priceOverride > 0 ? core.priceOverride : compStats(core.comps).med) : 0;
  return JSON.parse(
    JSON.stringify({
      site: { ...x.site, jurisdiction: { ...x.site.jurisdiction, pack: x.site.jurisdiction.pack?.id ?? null } },
      money: { ...x.money, core: core && { ...core, comps: [], priceOverride: own } },
      rlv: rlvs(ev),
    }),
  ) as HistoryBasis;
}

/** Evaluates recorded inputs with today's rules; null when they can't be (an old shape, or a pack that has gone). */
function evaluateBasis(b: Pick<HistoryBasis, "site" | "money">, packs: readonly RulePack[], today: string): PathwayEvaluation | null {
  const j = isObj(b.site.jurisdiction) ? b.site.jurisdiction : {};
  const pack = packs.find((p) => p.id === j.pack) ?? null;
  if (!pack) return null;
  try {
    return evaluatePathways({ ...b.site, jurisdiction: { ...j, pack } } as unknown as PathwaySite, b.money as unknown as PathwayMoney, today);
  } catch {
    return null;
  }
}

const topOf = (ev: PathwayEvaluation | null): string | null => (ev?.state === "evaluated" ? (ev.ranking[0] ?? null) : null);
/** Whether the evaluation moves the recommendation away from `was`: another option leads by more than 2%, or `was` no longer ranks. */
const moves = (ev: PathwayEvaluation | null, was: string): boolean => ev?.state === "evaluated" && ev.ranking.length > 0 && ev.ranking[0] !== was && !ev.close.includes(was);

/* ---------------- Naming what changed ---------------- */

const SITE_LABEL: Record<string, [label: string, unit?: string]> = {
  jurisdiction: ["Rule pack area"],
  zone: ["Zone"],
  area: ["Site area", "m²"],
  frontage: ["Frontage", "m"],
  lots: ["Proposed lots"],
  lotFrontages: ["Proposed lot frontages"],
  lotsConfirmed: ["Proposed lots confirmed"],
  widths: ["Width at the building line"],
  widthConfirmed: ["Width at the building line confirmed"],
  siteType: ["Site type"],
  lotSizeMap: ["Lot Size Map", "m²"],
  lotSizeMapState: ["Lot Size Map reading"],
  fsrMap: ["FSR Map"],
  heightMap: ["Height Map", "m"],
  proposedHeight: ["Proposed height", "m"],
  lmr: ["Low and mid-rise housing area"],
  lmrConfirmed: ["Low and mid-rise housing area confirmed"],
  form: ["Attached or detached"],
  cars: ["Car spaces each"],
  lga: ["Council area"],
  permission: ["Permissibility"],
  roads: ["Roads"],
  streetLots: ["Street lot survey"],
  streetSurvey: ["Street lot survey"],
  charged: ["Contributions plan"],
  lodgement: ["Application lodged on"],
  variationCertificate: ["Variation certificate"],
  floodCertification: ["Flood certification"],
};
const LAND_LABEL: Record<string, string> = { heritage: "Heritage", flood: "Flood", bushfire: "Bush fire", landslide: "Landslip", acidSulfate: "Acid sulfate soils", airportNoise: "Aircraft noise", schedule12: "Station exclusion" };
const CONTROL_LABEL: Record<string, string> = { minLot: "Min lot size", minFront: "Min frontage", maxFSR: "Max FSR", maxHt: "Max height", minSub: "Min subdivision lot" };
const CORE_LABEL: Record<string, string> = {
  buildRate: "Build rate", demo: "Demolition", external: "External works", extras: "Extras", prelims: "Preliminaries", cont: "Contingency", subdiv: "Subdivision cost", contrib: "Contributions",
  lvr: "Loan to value ratio", rate: "Interest rate", estab: "Establishment fee", target: "Target margin", mApprove: "Approval months", mBuild: "Build months", mSell: "Selling months",
  risk: "Checklist allowances", agentPct: "Agent's commission", marketing: "Marketing", sold: "Dwellings sold", gfaEach: "Floor area each",
};
const CORE_MONEY = ["buildRate", "demo", "external", "extras", "subdiv", "contrib", "marketing"];

const LMR_TEXT: Record<string, string> = { inside: "inside", outside: "outside", check: "walking distance needed", unread: "not read" };

function show(path: readonly string[], v: unknown): string | null {
  const [root, k] = path;
  if (v === undefined || v === null) return "not set";
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (root === "site") {
    if (k === "lmr") return LMR_TEXT[String(v)] ?? String(v);
    const unit = SITE_LABEL[k]?.[1];
    if (isObj(v) && "confirmed" in v && "value" in v) return `${v.value === null ? "not set" : `${v.value}${unit ? ` ${unit}` : ""}`} (${v.confirmed ? "confirmed" : "unconfirmed"})`;
    if (k === "controls" && isObj(v)) return v.none ? "no minimum" : `${v.value ?? "not set"} (${v.accepted === false ? "unconfirmed" : "confirmed"})`;
    if (k === "charged" && isObj(v)) return v.elsewhere ? "a plan these rules don't hold" : Array.isArray(v.areas) && v.areas.length ? v.areas.join(" or ") : "the council's plan";
    if (k === "land" && isObj(v)) return v.status === "found" ? ["affected", ...(Array.isArray(v.classes) ? v.classes.filter(Boolean) : [])].join(" ") : v.status === "not found" ? "not affected" : "couldn't be read";
    if (typeof v === "number" || typeof v === "string") return `${v}${unit ? ` ${unit}` : ""}`;
    return null;
  }
  if (path[1] === "base" && isObj(v)) return `${moneyShort(num(v.price))} at ${Math.round(num(v.gfa) ?? 0)} m²`;
  if (path[1] === "core" && typeof v === "number") return CORE_MONEY.includes(path[2]) ? `$${v.toLocaleString("en-AU")}` : String(v);
  return typeof v === "number" ? String(v) : null;
}

type Change = { path: string[]; label: string; value: unknown; was: unknown };
const words = (k: string) => k.replace(/([A-Z])/g, " $1").toLowerCase().replace(/^./, (c) => c.toUpperCase());

/** Every input that differs, one entry per value a person would recognise. */
function changes(a: HistoryBasis, b: HistoryBasis): Change[] {
  const out: Change[] = [];
  const diff = (path: string[], x: unknown, y: unknown, label: (k: string) => string) => {
    const [p, q] = [isObj(x) ? x : {}, isObj(y) ? y : {}];
    for (const k of [...new Set([...Object.keys(p), ...Object.keys(q)])]) if (key(p[k]) !== key(q[k])) out.push({ path: [...path, k], label: label(k), was: p[k], value: q[k] });
  };
  const NESTED = ["land", "controls"];
  const flat = (s: Rec) => Object.fromEntries(Object.entries(s).filter(([k]) => !NESTED.includes(k)));
  diff(["site"], flat(a.site), flat(b.site), (k) => SITE_LABEL[k]?.[0] ?? words(k));
  diff(["site", "land"], a.site.land, b.site.land, (k) => LAND_LABEL[k] ?? words(k));
  diff(["site", "controls"], a.site.controls, b.site.controls, (k) => CONTROL_LABEL[k] ?? words(k));
  if (key(a.money.base) !== key(b.money.base)) out.push({ path: ["money", "base"], label: "Sale price", was: a.money.base, value: b.money.base });
  if (key(a.money.elasticity) !== key(b.money.elasticity)) out.push({ path: ["money", "elasticity"], label: "Price scaling", was: a.money.elasticity, value: b.money.elasticity });
  if (isObj(a.money.core) && isObj(b.money.core)) diff(["money", "core"], a.money.core, b.money.core, (k) => CORE_LABEL[k] ?? "Costs and finance");
  else if (key(a.money.core) !== key(b.money.core)) out.push({ path: ["money", "core"], label: "Costs and finance", was: a.money.core, value: b.money.core });
  return out;
}

function apply(b: HistoryBasis, cs: readonly Change[]): HistoryBasis {
  const out = structuredClone(b);
  for (const c of cs) {
    let at = out as unknown as Rec;
    for (const k of c.path.slice(0, -1)) at = (isObj(at[k]) ? at[k] : (at[k] = {})) as Rec;
    const last = c.path.at(-1)!;
    if (c.value === undefined) delete at[last];
    else at[last] = c.value;
  }
  return out;
}

const causeOf = (c: Change, alone: boolean): Cause => ({ field: c.path.slice(1).join("."), label: c.label, from: show(c.path, c.was), to: show(c.path, c.value), alone });
export const RULES_CAUSE: Cause = { field: "rules", label: "The planning rules or the app's calculations were updated", from: null, to: null, alone: true };

/**
 * What moved the recommendation away from `was`, by calculation: each changed
 * input is tried alone on the recorded inputs; if none is enough, the smallest
 * set found that together is. If the recorded inputs no longer give the
 * recorded answer, the rules moved it.
 */
export function causesOf(before: HistoryBasis, after: HistoryBasis, was: string, packs: readonly RulePack[], today: string): Cause[] {
  const old = evaluateBasis(before, packs, today);
  if (!old || moves(old, was) || topOf(old) === null) return [RULES_CAUSE];
  const all = changes(before, after);
  const enough = (cs: readonly Change[]) => moves(evaluateBasis(apply(before, cs), packs, today), was);
  const alone = all.filter((c) => enough([c]));
  if (alone.length) return alone.map((c) => causeOf(c, true));
  if (!enough(all)) return [RULES_CAUSE];
  let left = all;
  for (const c of all) {
    const without = left.filter((x) => x !== c);
    if (enough(without)) left = without;
  }
  return left.map((c) => causeOf(c, false));
}

/* ---------------- Reading and planning ---------------- */

export function readBasis(json: unknown): HistoryBasis | null {
  if (!isObj(json) || !isObj(json.site) || !isObj(json.money)) return null;
  const rlv = Object.fromEntries(Object.entries(isObj(json.rlv) ? json.rlv : {}).filter(([, v]) => num(v) !== null)) as Record<string, number>;
  return { site: json.site, money: json.money, rlv };
}

/** The row to add now, or null: nothing ranked, no change, or too close to call. `rows` newest first. */
export function planHistory(bundle: SiteBundle, ev: PathwayEvaluation | null, today: string = sydneyDay(new Date())): HistoryPlan | null {
  const top = topOf(ev);
  if (!top || bundle.limited || bundle.pathwayHistory === undefined) return null;
  const last = bundle.pathwayHistory[0];
  if (last && !moves(ev, last.recommended)) return null;
  const x = pathwayInputs(bundle);
  if (!x) return null;
  const basis = basisOf(x, ev);
  if (!last) return { seq: 1, previous: null, recommended: top, detail: { causes: [], labels: labelsOf(ev, [top]), rlv: {} }, basis };
  const was = readBasis(last.basis);
  const keys = [last.recommended, top];
  return {
    seq: last.seq + 1,
    previous: last.recommended,
    recommended: top,
    detail: {
      causes: (was ? causesOf(was, basis, last.recommended, packsOf(bundle), today) : [RULES_CAUSE]).slice(0, 12),
      labels: labelsOf(ev, keys),
      rlv: Object.fromEntries(keys.map((k) => [k, { before: was?.rlv[k] ?? null, after: basis.rlv[k] ?? null }])),
    },
    basis,
  };
}

const labelsOf = (ev: PathwayEvaluation | null, keys: readonly string[]) => Object.fromEntries(optionsOf(ev).flatMap((o) => (keys.includes(o.key) ? [[o.key, o.label]] : [])));

/* ---------------- Showing ---------------- */

export type HistoryLine = { id: string; at: string; first: boolean; recommended: string; to: string; from: string | null; because: string; rlv: string | null };

/** "Lot Size Map 200 m² → 400 m²". */
const causeText = (c: Cause): string => (c.from !== null && c.to !== null ? `${c.label} ${c.from} → ${c.to}` : c.field === "rules" ? "the planning rules or the app's calculations were updated" : `${c.label} changed`);

function because(causes: readonly Cause[]): string {
  if (!causes.length) return "";
  const list = [...new Set(causes.map(causeText))];
  if (list.length === 1) return list[0];
  const joined = `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`;
  return causes.every((c) => c.alone) ? `${joined} (each enough on its own)` : `${joined} (together)`;
}

function readDetail(json: unknown): HistoryDetail {
  const d = isObj(json) ? json : {};
  const causes = (Array.isArray(d.causes) ? d.causes : []).flatMap((c): Cause[] => (isObj(c) && str(c.label) ? [{ field: str(c.field) ?? "", label: str(c.label)!, from: str(c.from), to: str(c.to), alone: c.alone === true }] : []));
  const labels = Object.fromEntries(Object.entries(isObj(d.labels) ? d.labels : {}).filter(([, v]) => str(v))) as Record<string, string>;
  const rlv = Object.fromEntries(Object.entries(isObj(d.rlv) ? d.rlv : {}).flatMap(([k, v]) => (isObj(v) ? [[k, { before: num(v.before), after: num(v.after) }]] : [])));
  return { causes, labels, rlv };
}

function lineOf(r: PathwayHistoryRow): HistoryLine {
  const d = readDetail(r.detail);
  const name = (k: string) => d.labels[k] ?? k;
  const rlvLine = (k: string) => {
    const v = d.rlv[k];
    return v ? `${name(k)} ${v.before === null ? "no RLV" : `~${moneyShort(v.before)}`} → ${v.after === null ? "no RLV" : `~${moneyShort(v.after)}`}` : null;
  };
  const [a, b] = r.previous ? [d.rlv[r.recommended]?.after ?? null, d.rlv[r.previous]?.after ?? null] : [null, null];
  const lead = a !== null && b !== null ? (a >= b ? `${name(r.recommended)} is now ahead by ~${moneyShort(a - b)}` : `${name(r.previous!)} still has the higher RLV, by ~${moneyShort(b - a)}, but no longer comes first`) : null;
  const parts = r.previous ? [rlvLine(r.recommended), rlvLine(r.previous)].filter((x): x is string => !!x) : [];
  return {
    id: r.id,
    at: r.created_at,
    first: r.previous === null,
    recommended: r.recommended,
    to: name(r.recommended),
    from: r.previous ? name(r.previous) : null,
    because: because(d.causes),
    rlv: parts.length ? `RLV at assumed prices, unconfirmed: ${parts.join("; ")}${lead ? `. ${lead}` : ""}` : null,
  };
}

/** The last 10 entries, newest first. */
export const historyLines = (bundle: Pick<SiteBundle, "pathwayHistory">): HistoryLine[] => (bundle.pathwayHistory ?? []).slice(0, HISTORY_LIMIT).map(lineOf);

/** "Recommendation changed because …" for the recommendation as it is now; null when nothing recorded explains it. */
export function changedBecause(bundle: Pick<SiteBundle, "pathwayHistory">, recommended: string | null): (HistoryLine & { text: string }) | null {
  const line = historyLines(bundle)[0];
  if (!line || line.first || line.recommended !== recommended) return null;
  return { ...line, text: `Recommendation changed from ${line.from} to ${line.to} because ${lowerFirst(line.because)}` };
}

const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
