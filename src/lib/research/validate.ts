/**
 * Checking Claude's answer before anything reaches a site (Phase 5c-2).
 * Pure, tested. The answer came from the web, so nothing is trusted:
 *
 * - Every value is range-checked; anything out of range is dropped and noted.
 * - Links must be http(s) AND among the pages this run searched up or opened
 *   (seenSources); a link Claude didn't see is dropped.
 * - Planning values need a page Claude actually opened (web fetch), not just
 *   a search snippet (owner decision 5c Q4). Sales may come from search
 *   results and are tagged "search only".
 * - Text is trimmed and cut to length; descriptions are Claude's own words
 *   (owner decision 5c Q2), at most 280 characters.
 */
import { CONSTRAINT_KEYS, CONTROL_FIELDS, type ConstraintKey, type ControlField } from "./prompt.ts";
import { urlKey } from "./transcript.ts";

export type Sourced<T> = { value: T; clause: string; sourceUrl: string };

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
  description: string;
  adjustmentPct: number;
  adjReason: string;
  url: string;
  seenIn: "opened" | "search_only";
};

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
  constraints: { item: ConstraintKey; status: "found" | "not found" | "not checked"; note: string; sourceUrl: string | null }[];
  sales: ResearchSale[];
  summary: string;
  gaps: string[];
  sources: { title: string; url: string }[];
};

export type Seen = { opened: Set<string>; searched: Set<string> };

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

export function validateOutput(raw: unknown, seen: Seen, today: string): { output: ResearchOutput; issues: string[] } {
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

  // Controls: an opened source, a value in range.
  const controls: ResearchOutput["controls"] = {};
  const c = isObj(r.controls) ? r.controls : {};
  for (const f of CONTROL_FIELDS) {
    const e = c[f];
    if (!isObj(e) || e.value === null || e.value === undefined) continue;
    const url = typeof e.sourceUrl === "string" ? e.sourceUrl.trim() : "";
    const clause = text(e.clause, 80);
    if (e.placeholder === true) {
      gaps.push(`${LABEL[f]}: not confirmed by research.`);
      continue;
    }
    const h = how(url);
    if (h !== "opened") {
      issues.push(`${LABEL[f]}: dropped, ${h === "search" ? "only seen in a search result" : "its source wasn't a page the research opened"}.`);
      gaps.push(`${LABEL[f]}: not confirmed from an opened source.`);
      continue;
    }
    if (f === "zone") {
      const z = text(e.value, 100);
      if (!/^[A-Z]{1,3}\d{0,2}\b/.test(z)) {
        issues.push("Zone: not a zone code, dropped.");
        continue;
      }
      controls.zone = { value: z, clause, sourceUrl: url };
    } else if (f === "permissibility") {
      if (e.value !== "Permitted" && e.value !== "Prohibited" && e.value !== "Check") {
        issues.push("Permissibility: not Permitted, Prohibited or Check, dropped.");
        continue;
      }
      controls.permissibility = { value: e.value, clause, sourceUrl: url };
    } else {
      const [min, max] = CONTROL_RANGES[f];
      const v = numIn(e.value, min, max);
      if (v === null) {
        issues.push(`${LABEL[f]}: ${JSON.stringify(e.value)} is out of range, dropped.`);
        continue;
      }
      controls[f] = { value: v, clause, sourceUrl: url };
    }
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
    constraints.push({ item: x.item as ConstraintKey, status, note: text(x.note, 300), sourceUrl: h ? String(x.sourceUrl).trim() : null });
  }

  // Sales.
  const sales: ResearchSale[] = [];
  (Array.isArray(r.sales) ? r.sales : []).forEach((s, i) => {
    const at = `Sale ${i + 1}`;
    if (!isObj(s)) return void issues.push(`${at}: not a sale, dropped.`);
    const address = text(s.address, 200);
    const h = how(s.url);
    const date = parseSaleDate(s.date, today);
    const price = numIn(s.price, 100_000, 50_000_000);
    const why = !address ? "no address" : !h ? "its link wasn't a page the research saw" : !date ? "no valid sale date" : price === null ? "price missing or out of range" : null;
    if (why) return void issues.push(`${at}${address ? ` (${address})` : ""}: dropped, ${why}.`);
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
      description: text(s.description, 280),
      adjustmentPct: Math.round(adj * 10) / 10,
      adjReason: text(s.adjReason, 200),
      url: String(s.url).trim(),
      seenIn: h === "opened" ? "opened" : "search_only",
    });
  });
  if (sales.length > MAX_SALES) {
    issues.push(`Only the first ${MAX_SALES} sales were kept.`);
    sales.length = MAX_SALES;
  }

  const sources = (Array.isArray(r.sources) ? r.sources : []).flatMap((s) => (isObj(s) && how(s.url) ? [{ title: text(s.title, 200) || String(s.url), url: String(s.url).trim() }] : [])).slice(0, 40);
  const claudeGaps = (Array.isArray(r.gaps) ? r.gaps : []).map((g) => text(g, 300)).filter(Boolean);

  return {
    output: {
      listing,
      controls,
      lmr,
      dcp,
      constraints,
      sales,
      summary: longText(r.summary, 3000),
      gaps: [...claudeGaps, ...gaps].slice(0, 30),
      sources,
    },
    issues,
  };
}
