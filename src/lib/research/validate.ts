/**
 * Checking Claude's answer before anything reaches a site (Phase 5c-2).
 * Pure, tested. The answer came from the web, so nothing is trusted:
 *
 * - Every value is range-checked; anything out of range is dropped and noted.
 * - Links must be http(s) AND among the pages this run searched up or opened
 *   (seenSources); a link Claude didn't see is dropped.
 * - A sale's, context sale's or near miss's link must be about that address
 *   (link-match.ts): otherwise the link is dropped and flagged, the sale kept.
 * - Planning values need a page Claude actually opened (web fetch), not just
 *   a search snippet (owner decision 5c Q4). Sales may come from search
 *   results and are tagged "search only".
 * - Text is trimmed and cut to length; descriptions are Claude's own words
 *   (owner decision 5c Q2), at most 280 characters.
 */
import { CONSTRAINT_KEYS, WEB_CONSTRAINTS, CONTROL_FIELDS, type ConstraintKey, type ControlField } from "./prompt.ts";
import { LINK_MISMATCH, linkMatches, type SeenPage } from "./link-match.ts";
import { urlKey } from "./transcript.ts";

/** A planning value. `matchesPortal`: the same as the Planning Portal's, so kept whatever its source (sourceUrl may then be ""). */
export type Sourced<T> = { value: T; clause: string; sourceUrl: string; matchesPortal?: boolean };

/** What a comparable is (5c-2.3). Houses, apartments and "other" are never comparables. */
export const COMP_PRODUCTS = ["duplex half", "semi-detached", "townhouse", "terrace", "villa"] as const;
export const NOT_COMP_PRODUCTS = ["house", "apartment", "other"] as const;
export type CompProduct = (typeof COMP_PRODUCTS)[number];
export const TITLES = ["Torrens", "strata", "community"] as const;
/** Built within roughly the last 5 years counts as new or near-new (6 allows for the year boundary). */
export const NEW_BUILD_YEARS = 6;
export const MIN_COMPS = 5;

/** An established or older sale, kept as labelled context in the Research panel only: never a comparable, never added to Sales. */
export type ContextSale = { address: string; soldDate: string; precision: "day" | "month"; price: number; buildYear: number | null; description: string; url: string | null; linkDropped?: boolean; why: string };

export type ResearchSale = {
  address: string;
  /** YYYY-MM-DD; the 1st of the month when only the month is known. */
  soldDate: string;
  precision: "day" | "month";
  price: number;
  land: number | null;
  gfa: number | null;
  beds: number | null;
  baths: number | null;
  cars: number | null;
  newBuild: boolean | null;
  /** 5c-2.3: what it is, its title and build year, where shown. */
  product: CompProduct | null;
  title: (typeof TITLES)[number] | null;
  buildYear: number | null;
  description: string;
  adjustmentPct: number;
  adjReason: string;
  /** Null when the link given wasn't about this address (linkDropped). */
  url: string | null;
  linkDropped?: boolean;
  seenIn: "opened" | "search_only";
  /** "Lot 15 DP 13843" where the listing shows it (5c-2.5): places a new lettered address not yet on the register. Optional so older fixtures still type-check. */
  lotDp?: string | null;
};

/** Why a sale found isn't a comparable but may be worth adding by hand (research improvements part 2). */
export const NEAR_MISS_REASONS = [
  "price not published",
  "outside distance",
  "outside date range",
  "unclear type",
  "bedrooms differ",
  "floor area differs",
  "address not on register",
] as const;
export type NearMissReason = (typeof NEAR_MISS_REASONS)[number];
export const MAX_NEAR_MISSES = 15;

/** A sale just outside what a comparable needs: listed for a person to add (never added automatically). */
export type NearMiss = {
  address: string;
  reason: NearMissReason;
  /** One line: what's missing or different, in the researcher's words or the checks'. */
  note: string;
  soldDate: string | null;
  precision: "day" | "month" | null;
  price: number | null;
  beds: number | null;
  gfa: number | null;
  land: number | null;
  product: string | null;
  description: string;
  /** Null when the link given wasn't about this address (linkDropped). */
  url: string | null;
  linkDropped?: boolean;
  seenIn: "opened" | "search_only";
  lotDp?: string | null;
};

/** A Lot/DP as the listing gives it ("Lot 15 DP 13843"), or null. */
export const lotDpOf = (v: unknown): string | null => {
  const t = typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, 60) : "";
  return /^lot\s*[0-9a-z]+\s*(?:,?\s*sec(?:tion)?\s*[0-9a-z]+)?\s*,?\s*(?:dp|sp)\s*\d+$/i.test(t) ? t : null;
};

/** The product being modelled (bedrooms, bathrooms, floor area per dwelling), as the research is told it. */
export type ProductSpec = { beds: number | null; baths: number | null; gfaEach: number | null };
/**
 * The bedroom window: a sale more than one bedroom from the product is a near
 * miss. Floor area (about ±25%) is only asked of the research, never enforced
 * here: listing floor areas are unreliable and the product's is often capped
 * by the FSR.
 */
export const BED_WINDOW = 1;

/** Why a sale is outside the bedroom window, or null when it's inside (or unknown). */
export function outsideProduct(sale: { beds: number | null }, product: ProductSpec | null | undefined): { reason: "bedrooms differ"; note: string } | null {
  if (!product || sale.beds === null || product.beds === null || Math.abs(sale.beds - product.beds) <= BED_WINDOW) return null;
  return { reason: "bedrooms differ", note: `${sale.beds} bedrooms against your ${product.beds}` };
}

export type ResearchOutput = {
  listing: {
    status: string;
    priceGuide: string | null;
    salePrice: number | null;
    saleDate: string | null;
    landArea: number | null;
    frontage: number | null;
    lotDp: string | null;
    description: string;
    sourceUrls: string[];
    /** True when one of the listing's links was opened (not just a search result). */
    opened: boolean;
  } | null;
  controls: Partial<{ zone: Sourced<string>; permissibility: Sourced<"Permitted" | "Prohibited" | "Check"> } & Record<Exclude<ControlField, "zone" | "permissibility">, Sourced<number>>>;
  lmr: { likelyInside: boolean | null; confidence: "low" | "medium" | "high"; note: string };
  dcp: { control: string; value: string; sourceUrl: string }[];
  constraints: { item: ConstraintKey; status: "found" | "not found" | "not checked"; note: string; sourceUrl: string | null; /** Settled by the planning lookup, not the web (lookup-constraints.ts). */ from?: "lookup" }[];
  sales: ResearchSale[];
  /** Established or older sales: context only (5c-2.3). */
  context: ContextSale[];
  /** Sales just outside what a comparable needs (part 2); older runs have none. */
  nearMisses: NearMiss[];
  summary: string;
  gaps: string[];
  sources: { title: string; url: string }[];
  /** Every sale's link was checked against its address with what the run saw; absent on older runs, which are checked when read. */
  linksChecked?: boolean;
};

export type Seen = { opened: Set<string>; searched: Set<string>; pages?: Map<string, SeenPage> };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const longText = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[ \t]+/g, " ").trim().slice(0, max) : "");

/** Ranges for planning values (anything outside is refused, never clamped). */
export const CONTROL_RANGES: Record<Exclude<ControlField, "zone" | "permissibility">, [number, number]> = {
  minLot: [50, 100_000],
  minFront: [1, 200],
  sitePerDwelling: [20, 10_000],
  maxFSR: [0.05, 10],
  maxHt: [2, 100],
  minSub: [50, 100_000],
};

const LABEL: Record<ControlField, string> = {
  zone: "Zone",
  permissibility: "Permissibility",
  minLot: "Minimum lot size",
  minFront: "Minimum frontage",
  sitePerDwelling: "Site area per dwelling",
  maxFSR: "FSR",
  maxHt: "Height",
  minSub: "Minimum subdivision lot size",
};

export const MAX_SALES = 12;
export const ADJ_LIMIT = 30;

function numIn(v: unknown, min: number, max: number): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null;
}
function intIn(v: unknown, min: number, max: number): number | null {
  const x = numIn(v, min, max);
  return x !== null && Number.isInteger(x) ? x : null;
}

/** "2026-04-07" → day; "2026-04" → the 1st, month. Not in the future, not before 2000. */
export function parseSaleDate(v: unknown, today: string): { date: string; precision: "day" | "month" } | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  let date: string;
  let precision: "day" | "month";
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    date = s;
    precision = "day";
  } else if (/^\d{4}-\d{2}$/.test(s)) {
    date = `${s}-01`;
    precision = "month";
  } else return null;
  const t = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== date) return null;
  if (date < "2000-01-01") return null;
  if ((precision === "day" ? date : date.slice(0, 7)) > (precision === "day" ? today : today.slice(0, 7))) return null;
  return { date, precision };
}

/** The Planning Portal's values for the site (the authority for these four). */
export type PortalFacts = { zone?: string | null; maxFSR?: number | null; maxHt?: number | null; minSub?: number | null } | null;

const zoneCode = (z: string) => z.trim().split(/\s+/)[0]?.toUpperCase() ?? "";

/** True when research found the same value as the Portal (zones compared by code, e.g. "R2"). */
export function matchesPortal(f: ControlField, value: string | number, portal: PortalFacts | undefined): boolean {
  if (!portal) return false;
  if (f === "zone") return typeof value === "string" && !!portal.zone && zoneCode(portal.zone) === zoneCode(value);
  if (f === "maxFSR" || f === "maxHt" || f === "minSub") {
    const p = portal[f];
    return typeof p === "number" && typeof value === "number" && Math.abs(p - value) < 1e-9;
  }
  return false;
}

export function validateOutput(raw: unknown, seen: Seen, today: string, portal?: PortalFacts, spec?: ProductSpec | null, packCovers = false): { output: ResearchOutput; issues: string[] } {
  const issues: string[] = [];
  const r = isObj(raw) ? raw : {};
  if (!isObj(raw)) issues.push("The answer wasn't a JSON object.");
  const gaps: string[] = [];

  const how = (url: unknown): "opened" | "search" | null => {
    if (typeof url !== "string") return null;
    const k = urlKey(url);
    if (!k) return null;
    return seen.opened.has(k) ? "opened" : seen.searched.has(k) ? "search" : null;
  };

  // Controls: a value in range, from an opened source, unless it matches the
  // Planning Portal (the authority), which needs no other source: "Matches Portal".
  const controls: ResearchOutput["controls"] = {};
  const c = isObj(r.controls) ? r.controls : {};
  for (const f of CONTROL_FIELDS) {
    const e = c[f];
    if (!isObj(e) || e.value === null || e.value === undefined) continue;
    if (packCovers) {
      issues.push(`${LABEL[f]}: dropped, the rule pack and the Planning Portal set the LEP standards here.`);
      continue;
    }
    const url = typeof e.sourceUrl === "string" ? e.sourceUrl.trim() : "";
    const clause = text(e.clause, 80);
    let value: string | number;
    if (f === "zone") {
      value = text(e.value, 100);
      if (!/^[A-Z]{1,3}\d{0,2}\b/.test(value)) {
        issues.push("Zone: not a zone code, dropped.");
        continue;
      }
    } else if (f === "permissibility") {
      if (e.value !== "Permitted" && e.value !== "Prohibited" && e.value !== "Check") {
        issues.push("Permissibility: not Permitted, Prohibited or Check, dropped.");
        continue;
      }
      value = e.value;
    } else {
      const [min, max] = CONTROL_RANGES[f];
      const v = numIn(e.value, min, max);
      if (v === null) {
        issues.push(`${LABEL[f]}: ${JSON.stringify(e.value)} is out of range, dropped.`);
        continue;
      }
      value = v;
    }
    const h = how(url);
    if (matchesPortal(f, value, portal)) {
      (controls as Record<string, Sourced<unknown>>)[f] = { value, clause, sourceUrl: h ? url : "", matchesPortal: true };
      continue;
    }
    if (e.placeholder === true) {
      gaps.push(`${LABEL[f]}: not confirmed by research.`);
      continue;
    }
    if (h !== "opened") {
      issues.push(`${LABEL[f]}: dropped, ${h === "search" ? "only seen in a search result" : "its source wasn't a page the research opened"}.`);
      gaps.push(`${LABEL[f]}: not confirmed from an opened source.`);
      continue;
    }
    (controls as Record<string, Sourced<unknown>>)[f] = { value, clause, sourceUrl: url };
  }

  // Listing: for the Research panel (and site area, frontage and lot/DP proposals when opened).
  let listing: ResearchOutput["listing"] = null;
  if (isObj(r.listing)) {
    const l = r.listing;
    const urls = (Array.isArray(l.sourceUrls) ? l.sourceUrls : []).filter((u): u is string => typeof u === "string" && how(u) !== null).slice(0, 5);
    if (urls.length) {
      const sale = parseSaleDate(l.saleDate, today);
      listing = {
        status: ["for sale", "sold", "off market"].includes(String(l.status)) ? String(l.status) : "unknown",
        priceGuide: text(l.priceGuide, 80) || null,
        salePrice: numIn(l.salePrice, 50_000, 100_000_000),
        saleDate: sale ? (sale.precision === "day" ? sale.date : sale.date.slice(0, 7)) : null,
        landArea: numIn(l.landArea, 50, 100_000),
        frontage: numIn(l.frontage, 1, 500),
        lotDp: /^Lot\s+\w+/i.test(text(l.lotDp, 60)) ? text(l.lotDp, 60) : null,
        description: text(l.description, 280),
        sourceUrls: urls,
        opened: urls.some((u) => how(u) === "opened"),
      };
    } else if (Object.keys(l).length) issues.push("Listing: no link the research saw, dropped.");
  }

  const lmrRaw = isObj(r.lmr) ? r.lmr : {};
  const lmr: ResearchOutput["lmr"] = {
    likelyInside: typeof lmrRaw.likelyInside === "boolean" ? lmrRaw.likelyInside : null,
    confidence: lmrRaw.confidence === "high" || lmrRaw.confidence === "medium" ? lmrRaw.confidence : "low",
    note: text(lmrRaw.note, 500),
  };

  const dcp = (Array.isArray(r.dcp) ? r.dcp : []).flatMap((d) => {
    if (!isObj(d) || !how(d.sourceUrl)) return [];
    const control = text(d.control, 100);
    const value = text(d.value, 300);
    return control && value ? [{ control, value, sourceUrl: String(d.sourceUrl).trim() }] : [];
  }).slice(0, 20);

  // Constraints: "found" needs a link the research saw; "not found" needs an opened page, else it's "not checked".
  const constraints: ResearchOutput["constraints"] = [];
  const done = new Set<string>();
  for (const x of Array.isArray(r.constraints) ? r.constraints : []) {
    if (!isObj(x) || !CONSTRAINT_KEYS.includes(x.item as ConstraintKey) || done.has(String(x.item))) continue;
    done.add(String(x.item));
    const h = how(x.sourceUrl);
    let status: "found" | "not found" | "not checked" = x.status === "found" || x.status === "not found" ? x.status : "not checked";
    if (status === "found" && !h) status = "not checked";
    if (status === "not found" && h !== "opened") status = "not checked";
    // Easements, trees and roads aren't researched (5c-2.9): kept only if a page showed one.
    if (status !== "found" && !WEB_CONSTRAINTS.includes(x.item as ConstraintKey)) continue;
    constraints.push({ item: x.item as ConstraintKey, status, note: text(x.note, 300), sourceUrl: h ? String(x.sourceUrl).trim() : null });
  }

  // Sales: comparables (new or near-new duplex halves, semis, townhouses…) and
  // labelled context (established or older stock). Houses, apartments and
  // other products are never comparables.
  const sales: ResearchSale[] = [];
  const context: ContextSale[] = [];
  const nearMisses: NearMiss[] = [];
  /** The sale's link when it's about the address; else none, flagged. */
  const linkOf = (at: string, address: string, raw: unknown): { url: string | null; linkDropped?: boolean } => {
    const url = String(raw).trim();
    if (linkMatches(url, address, seen.pages?.get(urlKey(url) ?? ""))) return { url };
    issues.push(`${at} (${address}): ${LINK_MISMATCH}, link dropped.`);
    return { url: null, linkDropped: true };
  };
  const nearMiss = (at: string, s: Obj, address: string, reason: NearMissReason, note: string, h: "opened" | "search"): void => {
    const date = parseSaleDate(s.date ?? s.soldDate, today);
    nearMisses.push({
      address,
      reason,
      note: text(note, 200),
      soldDate: date?.date ?? null,
      precision: date?.precision ?? null,
      price: numIn(s.price, 100_000, 50_000_000),
      beds: intIn(s.beds, 0, 20),
      gfa: numIn(s.gfa, 20, 2_000),
      land: numIn(s.land, 20, 100_000),
      product: text(s.product, 40) || null,
      description: text(s.description, 280),
      ...linkOf(at, address, s.url),
      seenIn: h === "opened" ? "opened" : "search_only",
      lotDp: lotDpOf(s.lotDp),
    });
  };
  const thisYear = Number(today.slice(0, 4));
  const rawSales = [
    ...(Array.isArray(r.sales) ? r.sales.map((s) => ({ s, ctx: false })) : []),
    ...(Array.isArray(r.context) ? r.context.map((s) => ({ s, ctx: true })) : []),
  ];
  rawSales.forEach(({ s, ctx }, i) => {
    const at = `${ctx ? "Context sale" : "Sale"} ${i + 1}`;
    if (!isObj(s)) return void issues.push(`${at}: not a sale, dropped.`);
    const address = text(s.address, 200);
    const h = how(s.url);
    const date = parseSaleDate(s.date, today);
    const price = numIn(s.price, 100_000, 50_000_000);
    // Moves to near misses aren't issues (they don't make the run partial): they're listed for a person.
    // A comparable without a published price is a near miss for a person to complete (part 2), not dropped.
    if (!ctx && address && h && price === null && s.price === null) {
      return void nearMiss(at, s, address, "price not published", text(s.note, 200) || "Price not published", h);
    }
    const why = !address ? "no address" : !h ? "its link wasn't a page the research saw" : !date ? "no valid sale date" : price === null ? "price missing or out of range" : null;
    if (why) return void issues.push(`${at}${address ? ` (${address})` : ""}: dropped, ${why}.`);
    const buildYear = intIn(s.buildYear, 1800, thisYear);
    const productRaw = typeof s.product === "string" ? s.product.trim().toLowerCase() : "";
    const product = (COMP_PRODUCTS as readonly string[]).includes(productRaw) ? (productRaw as CompProduct) : null;
    const notComp = (NOT_COMP_PRODUCTS as readonly string[]).includes(productRaw);
    const old = buildYear !== null && thisYear - buildYear > NEW_BUILD_YEARS;
    const established = s.newBuild === false || old;
    // Context: asked for as context, established/older, or an unknown product.
    if (ctx || established || !product) {
      if (notComp && productRaw !== "house") return void issues.push(`${at} (${address}): dropped, a different product (${productRaw}).`);
      const label = ctx ? "context" : notComp ? "an established house" : !product ? "product not shown as a duplex, semi or townhouse" : old ? `built ${buildYear}` : "established, not new";
      if (!ctx) issues.push(`${at} (${address}): moved to context, ${label}.`);
      context.push({ address, soldDate: date!.date, precision: date!.precision, price: price!, buildYear, description: text(s.description, 280), ...linkOf(at, address, s.url), why: ctx ? text(s.why ?? s.adjReason, 120) || "context" : label });
      return;
    }
    // More than one bedroom from the product: a near miss (part 2).
    const off = outsideProduct({ beds: intIn(s.beds, 0, 20) }, spec);
    if (off) {
      return void nearMiss(at, s, address, off.reason, off.note, h!);
    }
    let adj = typeof s.suggestedAdjPct === "number" && Number.isFinite(s.suggestedAdjPct) ? s.suggestedAdjPct : 0;
    if (Math.abs(adj) > ADJ_LIMIT) {
      issues.push(`${at} (${address}): suggested adjustment ${adj}% is outside ±${ADJ_LIMIT}%, set to 0.`);
      adj = 0;
    }
    sales.push({
      address,
      soldDate: date!.date,
      precision: date!.precision,
      price: price!,
      land: numIn(s.land, 20, 100_000),
      gfa: numIn(s.gfa, 20, 2_000),
      beds: intIn(s.beds, 0, 20),
      baths: intIn(s.baths, 0, 20),
      cars: intIn(s.cars, 0, 20),
      newBuild: typeof s.newBuild === "boolean" ? s.newBuild : null,
      product,
      title: (TITLES as readonly string[]).includes(String(s.title)) ? (s.title as (typeof TITLES)[number]) : null,
      buildYear,
      description: text(s.description, 280),
      adjustmentPct: Math.round(adj * 10) / 10,
      adjReason: text(s.adjReason, 200),
      ...linkOf(at, address, s.url),
      seenIn: h === "opened" ? "opened" : "search_only",
      lotDp: lotDpOf(s.lotDp),
    });
  });
  // Prefer sales whose page was opened (stable: newest-first order kept within each group).
  sales.sort((a, b) => (a.seenIn === b.seenIn ? 0 : a.seenIn === "opened" ? -1 : 1));
  if (sales.length > MAX_SALES) {
    issues.push(`Only the first ${MAX_SALES} sales were kept.`);
    sales.length = MAX_SALES;
  }
  if (sales.length < MIN_COMPS) gaps.push(`Only ${sales.length} comparable sale${sales.length === 1 ? "" : "s"} of new or near-new product found (aim: ${MIN_COMPS}–8). Ask a local agent or check recent sold listings.`);

  // The researcher's own near misses: a link it saw and a known reason, else left out.
  (Array.isArray(r.nearMisses) ? r.nearMisses : []).forEach((m, i) => {
    const at = `Near miss ${i + 1}`;
    if (!isObj(m)) return void issues.push(`${at}: not a sale, dropped.`);
    const address = text(m.address, 200);
    const h = how(m.url);
    const reason = (NEAR_MISS_REASONS as readonly string[]).includes(String(m.reason)) ? (m.reason as NearMissReason) : null;
    const why = !address ? "no address" : !h ? "its link wasn't a page the research saw" : !reason ? "no known reason" : null;
    if (why) return void issues.push(`${at}${address ? ` (${address})` : ""}: dropped, ${why}.`);
    if (nearMisses.some((n) => n.address.toLowerCase() === address.toLowerCase()) || sales.some((x) => x.address.toLowerCase() === address.toLowerCase())) return;
    nearMiss(at, m, address, reason!, text(m.note, 200), h!);
  });
  if (nearMisses.length > MAX_NEAR_MISSES) {
    issues.push(`Only the first ${MAX_NEAR_MISSES} near misses were kept.`);
    nearMisses.length = MAX_NEAR_MISSES;
  }

  const sources = (Array.isArray(r.sources) ? r.sources : []).flatMap((s) => (isObj(s) && how(s.url) ? [{ title: text(s.title, 200) || String(s.url), url: String(s.url).trim() }] : [])).slice(0, 40);
  const claudeGaps = (Array.isArray(r.gaps) ? r.gaps : []).map((g) => text(g, 300)).filter(Boolean);

  return {
    output: {
      context: context.slice(0, MAX_SALES),
      nearMisses,
      listing,
      controls,
      lmr,
      dcp,
      constraints,
      sales,
      summary: longText(r.summary, 3000),
      gaps: [...claudeGaps, ...gaps].slice(0, 30),
      sources,
      linksChecked: true,
    },
    issues,
  };
}

/**
 * Whether an answer has the answer format's shape (ANSWER_FORMAT): the
 * top-level keys with the right kinds of value. Problems here trigger the
 * one repair attempt; individual bad values are left to validateOutput,
 * which drops them. Returns the problems, empty when the shape is right.
 */
export function shapeProblems(raw: unknown, call: "planning" | "sales" | "merged" = "merged"): string[] {
  if (!isObj(raw)) return ["the answer isn't a JSON object"];
  const p: string[] = [];
  const kind = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);
  const want = (key: string, ok: string[]) => {
    if (!(key in raw)) p.push(`"${key}" is missing`);
    else if (!ok.includes(kind(raw[key]))) p.push(`"${key}" should be ${ok.join(" or ")}, not ${kind(raw[key])}`);
  };
  if (call !== "sales") {
    want("listing", ["object", "null"]);
    want("controls", ["object"]);
    want("lmr", ["object"]);
    want("dcp", ["array"]);
    want("constraints", ["array"]);
  }
  if (call !== "planning") want("sales", ["array"]);
  want("summary", ["string"]);
  want("gaps", ["array"]);
  want("sources", ["array"]);
  if (call !== "sales" && isObj(raw.controls)) {
    for (const f of CONTROL_FIELDS) {
      const e = raw.controls[f];
      if (e !== undefined && e !== null && !(isObj(e) && "value" in e && "sourceUrl" in e)) p.push(`controls.${f} should be {value, clause, sourceUrl, placeholder} or null`);
    }
  }
  if (call !== "planning" && Array.isArray(raw.sales) && raw.sales.some((s) => !isObj(s))) p.push("every sale should be an object");
  return p;
}
