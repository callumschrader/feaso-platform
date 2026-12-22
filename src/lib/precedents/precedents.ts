/**
 * Precedents (Package C2b): approved (or refused) developments, kept for the
 * whole organisation. Pure, tested: the street key that links a precedent to
 * sites in the same street, and the checks on a precedent before it's saved.
 * No field for any person, on purpose.
 */
import { searchText, STREET_TYPES } from "../planning/address.ts";

export const ROUTES = ["DA", "CDC", "modification", "review"] as const;
export type PrecedentRoute = (typeof ROUTES)[number];
export const ROUTE_LABELS: Readonly<Record<PrecedentRoute, string>> = { DA: "DA", CDC: "CDC", modification: "Modification", review: "Review (s8.2)" };

export const OUTCOMES = ["approved", "refused", "withdrawn"] as const;
export type PrecedentOutcome = (typeof OUTCOMES)[number];
export const OUTCOME_LABELS: Readonly<Record<PrecedentOutcome, string>> = { approved: "Approved", refused: "Refused", withdrawn: "Withdrawn" };

export const PATHWAYS = ["kdr", "dual_occ", "dual_occ_torrens", "semi_torrens"] as const;
export type PrecedentPathway = (typeof PATHWAYS)[number];
export const PATHWAY_LABELS: Readonly<Record<PrecedentPathway, string>> = {
  kdr: "Knock-down rebuild",
  dual_occ: "Dual occupancy",
  dual_occ_torrens: "Dual occupancy + Torrens",
  semi_torrens: "Semi-detached on Torrens lots",
};

export type PrecedentLot = { label: string | null; area_m2: number | null; frontage_m: number | null; gfa_m2: number | null };

/** What a person or the seed enters (no ids, org or dates of the row). */
export type PrecedentInput = {
  address: string;
  suburb: string | null;
  council: string | null;
  lot_dp: string | null;
  da_number: string | null;
  route: PrecedentRoute;
  pathway: PrecedentPathway | null;
  outcome: PrecedentOutcome;
  lodged: string | null;
  decided: string | null;
  months_to_decide: number | null;
  site_area_m2: number | null;
  frontage_m: number | null;
  lots: PrecedentLot[];
  fsr: number | null;
  approx: boolean;
  notes: string | null;
  source: string | null;
  source_url: string | null;
};

export type Precedent = PrecedentInput & { id: string; street_key: string; created_by: string | null; created_at: string; updated_at: string };

const FULL_TYPES = new Set(Object.values(STREET_TYPES).concat(["LANE", "ALLEY", "ROW", "WALK", "GARDENS", "RISE", "MEWS", "BOULEVARDE", "HIGHWAY"]));

/**
 * "59 Neville St, Marrickville NSW 2204" → "NEVILLE STREET|MARRICKVILLE".
 * Null when no street type can be found (then the street can't be matched).
 * Numbers, unit prefixes, the state and postcode are dropped; the street type
 * is expanded the way the NSW address points spell it.
 */
export function streetKeyOf(address: string, suburb?: string | null): string | null {
  const tokens = searchText(address).split(/\s+/).filter(Boolean);
  // Drop the house number(s): "59", "12A", "19-21".
  while (tokens.length && /^\d/.test(tokens[0])) tokens.shift();
  // The first street type after at least one word of name ("THE AVENUE" aside).
  let at = -1;
  for (let i = 1; i < tokens.length; i++) if (FULL_TYPES.has(STREET_TYPES[tokens[i]] ?? tokens[i])) at = at === -1 ? i : at;
  if (at === -1) return null;
  const street = tokens
    .slice(0, at + 1)
    .map((t, i) => (i === at ? (STREET_TYPES[t] ?? t) : t))
    .join(" ");
  const sub = (suburb?.trim() ? searchText(suburb) : tokens.slice(at + 1).join(" ")).trim();
  return sub ? `${street}|${sub}` : null;
}

/** "NEVILLE STREET|MARRICKVILLE" → "Neville Street, Marrickville". */
export function streetText(key: string): string {
  const title = (s: string) => s.toLowerCase().replace(/(^|[\s-'])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase());
  const [street, suburb] = key.split("|");
  return suburb ? `${title(street)}, ${title(suburb)}` : title(street);
}

const PARTIAL_DATE = /^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Checks a precedent from a form or the seed file. Every problem is listed; nothing is filled in silently. */
export function parsePrecedent(raw: unknown): { ok: true; value: PrecedentInput; streetKey: string } | { ok: false; issues: string[] } {
  const issues: string[] = [];
  if (!isObj(raw)) return { ok: false, issues: ["Not a precedent"] };
  const str = (key: string, max: number, min = 1): string | null => {
    const v = text(raw[key]);
    if (raw[key] !== undefined && raw[key] !== null && raw[key] !== "" && typeof raw[key] !== "string") issues.push(`${key}: must be text`);
    if (v !== null && (v.length < min || v.length > max)) issues.push(`${key}: ${min} to ${max} characters`);
    return v;
  };
  const num = (key: string, ok: (n: number) => boolean, what: string, from: Record<string, unknown> = raw, label = key): number | null => {
    const v = from[key];
    if (v === undefined || v === null || v === "") return null;
    const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/,/g, "")) : NaN;
    if (!Number.isFinite(n) || !ok(n)) {
      issues.push(`${label}: ${what}`);
      return null;
    }
    return n;
  };
  const oneOf = <T extends string>(key: string, list: readonly T[], fallback: T | null): T | null => {
    const v = raw[key];
    if (v === undefined || v === null || v === "") return fallback;
    if (typeof v === "string" && (list as readonly string[]).includes(v)) return v as T;
    issues.push(`${key}: one of ${list.join(", ")}`);
    return fallback;
  };
  const date = (key: string): string | null => {
    const v = text(raw[key]);
    if (v !== null && !PARTIAL_DATE.test(v)) issues.push(`${key}: a year, year-month or full date (2025, 2025-11 or 2025-11-21)`);
    return v;
  };

  const address = str("address", 200, 3);
  if (!address) issues.push("address: required");
  const suburb = str("suburb", 80);
  const route = oneOf("route", ROUTES, null);
  if (!route) issues.push("route: required");
  const lotsRaw = raw.lots ?? [];
  const lots: PrecedentLot[] = [];
  if (!Array.isArray(lotsRaw) || lotsRaw.length > 20) issues.push("lots: a list of at most 20");
  else
    lotsRaw.forEach((l, i) => {
      if (!isObj(l)) return void issues.push(`lot ${i + 1}: not a lot`);
      const label = text(l.label);
      if (label && label.length > 40) issues.push(`lot ${i + 1}: label up to 40 characters`);
      const area_m2 = num("area_m2", (n) => n > 0 && n < 100000, "a positive area", l, `lot ${i + 1} area`);
      const frontage_m = num("frontage_m", (n) => n > 0 && n < 1000, "a positive frontage", l, `lot ${i + 1} frontage`);
      const gfa_m2 = num("gfa_m2", (n) => n > 0 && n < 100000, "a positive floor area", l, `lot ${i + 1} floor area`);
      if (area_m2 === null && frontage_m === null && gfa_m2 === null) issues.push(`lot ${i + 1}: needs an area, frontage or floor area`);
      lots.push({ label, area_m2, frontage_m, gfa_m2 });
    });
  if (raw.approx !== undefined && typeof raw.approx !== "boolean") issues.push("approx: true or false");
  const sourceUrl = str("source_url", 1000, 8);
  if (sourceUrl && !/^https:\/\//i.test(sourceUrl)) issues.push("source_url: an https link");

  const value: PrecedentInput = {
    address: address ?? "",
    suburb,
    council: str("council", 120),
    lot_dp: str("lot_dp", 120),
    da_number: str("da_number", 60),
    route: route ?? "DA",
    pathway: oneOf("pathway", PATHWAYS, null),
    outcome: oneOf("outcome", OUTCOMES, "approved") ?? "approved",
    lodged: date("lodged"),
    decided: date("decided"),
    months_to_decide: num("months_to_decide", (n) => n >= 0 && n <= 60, "0 to 60 months"),
    site_area_m2: num("site_area_m2", (n) => n > 0 && n < 1000000, "a positive area"),
    frontage_m: num("frontage_m", (n) => n > 0 && n < 1000, "a positive frontage"),
    lots,
    fsr: num("fsr", (n) => n > 0 && n < 10, "between 0 and 10"),
    approx: raw.approx === true,
    notes: str("notes", 4000),
    source: str("source", 300),
    source_url: sourceUrl,
  };
  const streetKey = address ? streetKeyOf(address, suburb) : null;
  if (address && !streetKey) issues.push("address: needs a street name with its type and a suburb, e.g. \"59 Neville St, Marrickville\"");
  return issues.length || !streetKey ? { ok: false, issues } : { ok: true, value, streetKey };
}

/** "~194 m²" when approximate. */
export const approxText = (approx: boolean, s: string): string => (approx ? `~${s}` : s);

/** A one-line summary of a precedent's lots: "278.6 m² / 5.80 m; 272.7 m² / 5.73 m". */
export function lotsText(p: Pick<PrecedentInput, "lots" | "approx">): string {
  if (!p.lots.length) return "—";
  const one = (l: PrecedentLot) =>
    [l.area_m2 !== null ? approxText(p.approx, `${l.area_m2.toLocaleString("en-AU", { maximumFractionDigits: 1 })} m²`) : null, l.frontage_m !== null ? approxText(p.approx, `${l.frontage_m.toFixed(2)} m`) : null]
      .filter(Boolean)
      .join(" / ") || (l.gfa_m2 !== null ? `${l.gfa_m2} m² floor` : "—");
  return p.lots.map(one).join("; ");
}

/** Precedents in the same street as the key, the site's own address first. */
export function inStreet<P extends Pick<Precedent, "street_key" | "address" | "decided">>(all: readonly P[], key: string | null, ownAddress?: string | null): P[] {
  if (!key) return [];
  const own = ownAddress ? searchText(ownAddress) : null;
  return all
    .filter((p) => p.street_key === key)
    .sort((a, b) => Number(own !== null && searchText(b.address).startsWith(own)) - Number(own !== null && searchText(a.address).startsWith(own)) || (b.decided ?? "").localeCompare(a.decided ?? ""));
}

/** True when the precedent is at the site's own address (its own approval). */
export function isOwnApproval(p: Pick<Precedent, "address">, siteAddress: string | null): boolean {
  if (!siteAddress) return false;
  const num = (s: string) => /^\d+[A-Z]?/.exec(searchText(s))?.[0] ?? null;
  return num(p.address) !== null && num(p.address) === num(siteAddress) && streetKeyOf(p.address) === streetKeyOf(siteAddress);
}
