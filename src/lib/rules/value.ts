/** Works out a rule's number for a site, and how the rule reads in words. Pure, tested. */
import type { Band, BandBasis, HeightBand, LevyBand, PackControl, Rule } from "./types.ts";

export type RuleContext = {
  siteArea?: number | null;
  /** The lot one dwelling stands on (semi-detached: each Torrens lot). */
  lotArea?: number | null;
  /** The site's frontage, each dwelling's share of it, and the site's depth (m). */
  frontage?: number | null;
  lotWidth?: number | null;
  depth?: number | null;
  /** Bedrooms in each dwelling. */
  bedrooms?: number | null;
  lotSizeMap?: number | null;
  fsrMap?: number | null;
  heightMap?: number | null;
  /** The lot's width at the building line, and whether parking is reached from the front street. */
  width?: number | null;
  frontParking?: boolean;
  /** The council pack's values, for state rules that point back to them. */
  council?: Partial<Record<PackControl, number | null>>;
};

export function bandValue(bands: readonly Band[], area: number): number | null {
  for (const b of bands) {
    if (b.upTo !== undefined ? area <= b.upTo : b.under !== undefined ? area < b.under : true) return b.value;
  }
  return null;
}

/** A side setback for a wall `height` m high on a site with this frontage; null where it's decided on merit. */
export function setbackAt(bands: readonly HeightBand[], frontage: number, height: number): number | null {
  const band = bands.find((b) => b.under === undefined || frontage < b.under);
  const s = band?.steps.find((x) => x.upTo === undefined || height <= x.upTo);
  return s ? s.value + (s.per ?? 0) * Math.max(0, height - (s.above ?? 0)) : null;
}

/** A percentage levy: the band's rate on the whole cost, to the dollar. */
export function levyOn(bands: readonly LevyBand[], cost: number): { percent: number; amount: number } {
  const percent = bands.find((b) => b.upTo === undefined || cost <= b.upTo)?.percent ?? 0;
  return { percent, amount: Math.round((cost * percent) / 100) };
}

const dollars = (n: number) => `$${n.toLocaleString("en-AU")}`;
/** "Nil up to $100,000; 0.5% up to $200,000; 1% above that". */
export const levyText = (bands: readonly LevyBand[]): string => bands.map((b) => `${b.percent ? `${b.percent}%` : "Nil"} ${b.upTo !== undefined ? `up to ${dollars(b.upTo)}` : "above that"}`).join("; ") + ", on the whole building cost with GST";

/** The rule's number, or null when it has none or something it needs isn't known. */
export function valueOf(rule: Rule, ctx: RuleContext): number | null {
  const v = rule.value;
  if (v.type === "number") return v.value;
  if (v.type === "text") return null;
  if (v.type === "dwelling_width") {
    if (ctx.frontParking === false) return v.other;
    if (v.lotFrom === undefined) return v.frontParking;
    return typeof ctx.width === "number" ? (ctx.width >= v.lotFrom ? v.frontParking : v.other) : null;
  }
  if (v.type === "bands") {
    const by = { per_lot: ctx.lotArea, bedrooms: ctx.bedrooms, whole_site: ctx.siteArea, lot_width: ctx.lotWidth, height_map: ctx.heightMap }[v.basis];
    return typeof by === "number" && by > 0 && by >= (v.from ?? 0) ? bandValue(v.bands, by) : null;
  }
  if (v.type === "by_height") return typeof ctx.frontage === "number" && ctx.frontage > 0 ? setbackAt(v.bands, ctx.frontage, v.height) : null;
  if (v.type === "depth_share") return typeof ctx.depth === "number" && ctx.depth > 0 ? Math.min(v.max, v.share * ctx.depth) : null;
  if (v.type === "linear") {
    const a = ctx.siteArea;
    if (typeof a !== "number" || (v.minLot !== undefined && a < v.minLot)) return null;
    if (v.maxLot !== undefined && a > v.maxLot) return v.above ?? null;
    return v.perM2 * a + v.plus;
  }
  const base =
    v.from === "lot_size_map"
      ? ctx.lotSizeMap
      : v.from === "fsr_map"
        ? ctx.fsrMap
        : v.from === "height_map"
          ? ctx.heightMap
          : ctx.council?.[v.from.slice("council:".length) as PackControl];
  const found = typeof base === "number" ? base : (v.fallback ?? null);
  if (found === null) return null;
  return v.atLeast !== undefined ? Math.max(v.atLeast, found) : found;
}

const show = (n: number, unit: string) => (unit === ":1" ? `${n}:1` : unit === "%" ? `${n}%` : unit === "spaces" && n === 1 ? "1 space" : `${n.toLocaleString("en-AU")}${unit ? ` ${unit}` : ""}`);

const MAP_TEXT: Record<string, string> = {
  lot_size_map: "As the Lot Size Map",
  fsr_map: "As the Floor Space Ratio Map",
  height_map: "As the Height of Buildings Map",
};

const BAND_WORDS: Record<Exclude<BandBasis, "bedrooms">, { unit: string; rest: string }> = {
  whole_site: { unit: "m²", rest: "Larger" },
  per_lot: { unit: "m²", rest: "Larger" },
  lot_width: { unit: "m wide (each lot)", rest: "Wider" },
  height_map: { unit: "m height limit", rest: "Higher" },
};

/** The rule in words, e.g. "600 m²" or "Up to 150 m²: 1.1:1; …". */
export function ruleText(rule: Pick<Rule, "value" | "unit">): string {
  const v = rule.value;
  const u = rule.unit;
  if (v.type === "number") return show(v.value, u);
  if (v.type === "text") return v.text;
  if (v.type === "bands" && v.basis === "bedrooms") return v.bands.map((b, i) => `${b.upTo !== undefined ? `Up to ${b.upTo}` : `${(v.bands[i - 1]?.upTo ?? 0) + 1} or more`} bedrooms: ${show(b.value, u)}`).join("; ");
  if (v.type === "bands") {
    const w = BAND_WORDS[v.basis as Exclude<BandBasis, "bedrooms">];
    const lead = (i: number, word: string) => (i === 0 && v.from !== undefined ? `${v.from} to ${word === "Under" ? "under " : ""}` : `${word} `);
    return v.bands.map((b, i) => `${b.upTo !== undefined ? `${lead(i, "Up to")}${b.upTo} ${w.unit}` : b.under !== undefined ? `${lead(i, "Under")}${b.under} ${w.unit}` : w.rest}: ${show(b.value, u)}`).join("; ");
  }
  if (v.type === "by_height") return v.text;
  if (v.type === "dwelling_width") return `${show(v.frontParking, u)} with parking from the front street${v.lotFrom ? ` on a lot at least ${show(v.lotFrom, u)} wide` : ""}, otherwise ${show(v.other, u)}`;
  if (v.type === "depth_share") return `${v.share * 100}% of the lot's depth, at most ${show(v.max, u)}`;
  if (v.type === "linear") {
    const tail = v.maxLot !== undefined && v.above !== undefined ? `; over ${v.maxLot.toLocaleString("en-AU")} m², ${show(v.above, u)}` : "";
    return `${v.perM2 * 100}% of the lot ${v.plus < 0 ? "less" : "plus"} ${show(Math.abs(v.plus), u)}${tail}`;
  }
  const atLeast = v.atLeast !== undefined ? `, at least ${show(v.atLeast, u)}` : "";
  const fallback = v.fallback !== undefined ? `, or ${show(v.fallback, u)} if none` : "";
  return `${MAP_TEXT[v.from] ?? "As the council's dual occupancy minimum"}${atLeast}${fallback}`;
}
