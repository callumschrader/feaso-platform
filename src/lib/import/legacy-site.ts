/**
 * One-off import of sites exported from the current single-page tool
 * (docs/reference/duplex-feasibility.html). Pure: no database, no file system.
 * Mapping rules: docs/data-model.md, "Migration from the current tool".
 *
 * Real site data never lives in code or Git: the exports and the owner's
 * corrections are read from the git-ignored docs/import/ folder.
 */
import { createHash } from "node:crypto";

// ---------------------------------------------------------------------------
// Source format
// ---------------------------------------------------------------------------

export const CONTROL_KEYS = ["minLot", "minFront", "maxFSR", "maxHt", "minSub"] as const;
export type ControlKey = (typeof CONTROL_KEYS)[number];

/** Checklist statuses in the current tool. "" is shown there as "Not checked". */
export const CHECK_STATUSES = ["", "Clear / complies", "Needs review", "Issue", "N/A"] as const;

const PERMISSIBILITY = ["Permitted", "Prohibited", "Check"] as const;

/** Numbers stored on the site itself rather than in scenario inputs. */
const SITE_NUMBERS = ["siteArea", "frontage", ...CONTROL_KEYS] as const;

const TEXT_KEYS = ["id", "name", "mode", "status", "zone", "permit", "pathway", "scenario", "address", "council", "lotDP"] as const;
const OTHER_KEYS = ["updated", "checks", "product", "research", "lender", "comps"] as const;

export type LegacyComp = { a: string; adj: number; b: number; d: string; g: number; l: number; p: number };
export type LegacyCheck = { s: string; n: string };
export type LegacyResearch = {
  date: string;
  summary: string;
  planning: string;
  sales: string;
  gaps: string;
  sources: { title: string; url: string }[];
};

export type LegacySite = {
  id: string;
  name: string;
  mode: "quick" | "full";
  status: string;
  updated: number;
  zone: string;
  permit: string;
  pathway: string;
  scenario: string;
  address: string;
  council: string;
  lotDP: string;
  siteArea: number;
  frontage: number;
  checks: Record<string, LegacyCheck>;
  product: Record<string, string>;
  research: LegacyResearch | null;
  lender: null;
  comps: LegacyComp[];
  /** Every other numeric field: engine inputs. */
  numbers: Record<string, number>;
} & Record<ControlKey, number>;

// ---------------------------------------------------------------------------
// Owner corrections (docs/import/corrections.json, git-ignored)
// ---------------------------------------------------------------------------

export type Correction = {
  /** Field overrides in the source format, applied before validation. */
  set?: Record<string, unknown>;
  /** Checklist overrides; a missing `n` keeps the existing note. */
  checks?: Record<string, { s?: string; n?: string }>;
  /** Controls that are placeholders or assumptions: imported with accepted: false. */
  unaccepted?: string[];
  /** Questions still open. While any remain, the import refuses to write. */
  pending?: string[];
};
export type Corrections = Record<string, Correction>;

export function parseCorrections(raw: unknown): Corrections {
  if (raw == null) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) throw new Error("corrections: expected an object keyed by site id");
  const out: Corrections = {};
  for (const [id, c] of Object.entries(raw as Record<string, unknown>)) {
    if (!c || typeof c !== "object" || Array.isArray(c)) throw new Error(`corrections.${id}: expected an object`);
    const known = ["set", "checks", "unaccepted", "pending"];
    const extra = Object.keys(c).filter((k) => !known.includes(k));
    if (extra.length) throw new Error(`corrections.${id}: unknown keys ${extra.join(", ")}`);
    const corr = c as Correction;
    for (const k of corr.unaccepted ?? []) {
      if (!(CONTROL_KEYS as readonly string[]).includes(k)) throw new Error(`corrections.${id}.unaccepted: ${k} is not a control`);
    }
    out[id] = corr;
  }
  return out;
}

/** Applies one site's corrections to the raw export. Returns a new object. */
export function applyCorrection(raw: Record<string, unknown>, c: Correction | undefined): Record<string, unknown> {
  if (!c) return raw;
  const next: Record<string, unknown> = { ...raw, ...(c.set ?? {}) };
  if (c.checks) {
    const checks = { ...((raw.checks as Record<string, LegacyCheck>) ?? {}) };
    for (const [item, v] of Object.entries(c.checks)) {
      if (!checks[item] && v.s === undefined) throw new Error(`correction for unknown check item: ${item}`);
      const old = checks[item] ?? { s: "", n: "" };
      checks[item] = { s: v.s ?? old.s, n: v.n ?? old.n };
    }
    next.checks = checks;
  }
  return next;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === "string";

/** Validates one export. Collects every problem rather than stopping at the first. */
export function validateLegacySite(raw: unknown): { ok: true; site: LegacySite } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, errors: ["not a JSON object"] };
  const r = raw as Record<string, unknown>;

  for (const k of TEXT_KEYS) if (!isStr(r[k])) errors.push(`${k}: expected text`);
  for (const k of ["id", "name", "address"] as const) if (isStr(r[k]) && !r[k].trim()) errors.push(`${k}: empty`);
  if (r.mode !== "quick" && r.mode !== "full") errors.push("mode: expected quick or full");
  if (isStr(r.permit) && !(PERMISSIBILITY as readonly string[]).includes(r.permit)) errors.push(`permit: "${r.permit}" not allowed`);
  if (!isNum(r.updated)) errors.push("updated: expected a timestamp");
  if (r.lender !== null && r.lender !== undefined) errors.push("lender: import of lender terms isn't supported");

  const numbers: Record<string, number> = {};
  for (const [k, v] of Object.entries(r)) {
    if ((TEXT_KEYS as readonly string[]).includes(k) || (OTHER_KEYS as readonly string[]).includes(k)) continue;
    if (!isNum(v)) errors.push(`${k}: unknown field or not a number`);
    else if (v < 0 && k !== "adj") errors.push(`${k}: negative`);
    else if (!(SITE_NUMBERS as readonly string[]).includes(k)) numbers[k] = v;
  }
  for (const k of SITE_NUMBERS) if (!isNum(r[k])) errors.push(`${k}: expected a number`);

  const checks = r.checks;
  if (!checks || typeof checks !== "object" || Array.isArray(checks)) errors.push("checks: expected an object");
  else {
    for (const [item, v] of Object.entries(checks as Record<string, unknown>)) {
      const c = v as Partial<LegacyCheck> | null;
      if (!c || !isStr(c.s) || !isStr(c.n)) errors.push(`checks.${item}: expected {s, n}`);
      else if (!(CHECK_STATUSES as readonly string[]).includes(c.s)) errors.push(`checks.${item}: status "${c.s}" not allowed`);
    }
  }

  const product = r.product;
  if (!product || typeof product !== "object" || Array.isArray(product)) errors.push("product: expected an object");
  else for (const [k, v] of Object.entries(product)) if (!isStr(v)) errors.push(`product.${k}: expected text`);

  if (!Array.isArray(r.comps)) errors.push("comps: expected a list");
  else {
    const seen = new Set<string>();
    r.comps.forEach((c: Partial<LegacyComp>, i) => {
      if (!c || !isStr(c.a) || !c.a.trim()) errors.push(`comps[${i}].a: expected an address`);
      for (const k of ["adj", "b", "g", "l", "p"] as const) if (!isNum(c?.[k])) errors.push(`comps[${i}].${k}: expected a number`);
      if (!isStr(c?.d) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(c.d)) errors.push(`comps[${i}].d: expected YYYY-MM`);
      const key = `${c?.a}|${c?.d}`;
      if (seen.has(key)) errors.push(`comps[${i}]: duplicate address and month`);
      seen.add(key);
    });
  }

  if (r.research != null) {
    const res = r.research as Partial<LegacyResearch>;
    for (const k of ["date", "summary", "planning", "sales", "gaps"] as const) if (!isStr(res[k])) errors.push(`research.${k}: expected text`);
    if (isStr(res.date) && !researchDate(res.date)) errors.push(`research.date: "${res.date}" isn't a date like 29 Nov 2026`);
    if (!Array.isArray(res.sources)) errors.push("research.sources: expected a list");
    else res.sources.forEach((s, i) => {
      if (!s || !isStr(s.title) || !isStr(s.url) || !/^https?:\/\//.test(s.url)) errors.push(`research.sources[${i}]: expected {title, url}`);
    });
  }

  if (errors.length) return { ok: false, errors };
  return { ok: true, site: { ...(r as unknown as LegacySite), numbers } };
}

// ---------------------------------------------------------------------------
// Mapping
// ---------------------------------------------------------------------------

/** Fixed namespace for the import's name-based (v5) UUIDs. Never change it. */
const NAMESPACE = "6f1d3c52-8a4e-4b0f-9f6a-2c1e7d9b4a10";

/** RFC 4122 version 5 UUID: the same name always gives the same id. */
export function uuidV5(name: string, namespace = NAMESPACE): string {
  const ns = Buffer.from(namespace.replace(/-/g, ""), "hex");
  const hash = createHash("sha1").update(Buffer.concat([ns, Buffer.from(name, "utf8")])).digest();
  const b = hash.subarray(0, 16);
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "29 Nov 2026" → midnight in Sydney as an ISO string, or null. */
export function researchDate(text: string): string | null {
  const m = /^(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4})$/.exec(text.trim());
  if (!m) return null;
  const month = MONTHS.indexOf(m[2].toLowerCase());
  const day = Number(m[1]);
  if (month < 0 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(Number(m[3]), month, day));
  if (date.getUTCDate() !== day) return null;
  // Midnight on that day in Sydney (AEST +10 or AEDT +11).
  const iso = date.toISOString().slice(0, 10);
  const offset = sydneyOffset(iso);
  return `${iso}T00:00:00${offset}`;
}

/** "+10:00" or "+11:00" for a Sydney calendar date. */
function sydneyOffset(isoDate: string): string {
  const midday = new Date(`${isoDate}T02:00:00Z`); // 12:00 or 13:00 the same day in Sydney
  const part = new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Sydney", timeZoneName: "shortOffset" })
    .formatToParts(midday)
    .find((p) => p.type === "timeZoneName")?.value; // e.g. "GMT+11"
  const hours = Number(/GMT\+(\d+)/.exec(part ?? "")?.[1] ?? 10);
  return `+${String(hours).padStart(2, "0")}:00`;
}

export type ImportPlan = {
  legacyId: string;
  label: string;
  siteId: string;
  scenarioId: string;
  site: Record<string, unknown>;
  scenario: Record<string, unknown>;
  research: Record<string, unknown> | null;
  sales: Record<string, unknown>[];
  /** Human-readable list of corrections applied (no figures). */
  corrected: string[];
  pending: string[];
};

export type ImportTarget = { orgId: string; ownerId: string };

/** Approved Phase 3c decisions for every imported site. */
export const IMPORT_DEFAULTS = { status: "full", research_status: "done", visibility: "organisation" } as const;

const nullIfZero = (v: number) => (v > 0 ? v : null);

/** Validates, corrects and maps one export into rows. Throws with every problem listed. */
export function planImport(raw: unknown, target: ImportTarget, corrections: Corrections = {}): ImportPlan {
  const id = raw && typeof raw === "object" ? (raw as { id?: unknown }).id : undefined;
  const correction = typeof id === "string" ? corrections[id] : undefined;
  const corrected = applyCorrection(raw as Record<string, unknown>, correction);
  const v = validateLegacySite(corrected);
  if (!v.ok) throw new Error(v.errors.join("\n"));
  const s = v.site;

  const key = (part: string) => uuidV5(`${target.orgId}:${s.id}:${part}`);
  const siteId = key("site");
  const scenarioId = key("scenario");
  const unaccepted = new Set(correction?.unaccepted ?? []);

  const controls = Object.fromEntries(
    CONTROL_KEYS.map((k) => [k, { value: s[k], source: "imported", accepted: !unaccepted.has(k) }]),
  );

  const site = {
    id: siteId,
    org_id: target.orgId,
    created_by: target.ownerId,
    name: s.name.trim(),
    address: s.address.trim(),
    lot_dp: s.lotDP.trim() || null,
    council: s.council.trim() || null,
    site_area_m2: s.siteArea,
    frontage_m: s.frontage,
    zone: s.zone.trim() || null,
    permissibility: s.permit,
    pathway: s.pathway.trim() || null,
    controls,
    checks: s.checks,
    ...IMPORT_DEFAULTS,
  };

  const exit = s.scenario.trim();
  const scenario = {
    id: scenarioId,
    org_id: target.orgId,
    site_id: siteId,
    name: `Duplex – ${exit.charAt(0).toLowerCase()}${exit.slice(1)}`,
    dev_type: "duplex",
    mode: s.mode,
    product: s.product,
    inputs: { ...s.numbers, scenario: exit },
  };

  const research = s.research
    ? {
        id: key("research"),
        org_id: target.orgId,
        site_id: siteId,
        run_by: target.ownerId,
        started_at: researchDate(s.research.date),
        finished_at: researchDate(s.research.date),
        step_claude: s.research,
        status: "ok",
        searches: 0,
        cost_aud: 0,
        model: null,
      }
    : null;

  const sales = s.comps.map((c, i) => ({
    id: key(`sale:${i}`),
    org_id: target.orgId,
    site_id: siteId,
    address: c.a.trim(),
    sold_date: `${c.d}-01`,
    price: c.p,
    land_m2: nullIfZero(c.l),
    gfa_m2: nullIfZero(c.g),
    beds: c.b > 0 ? Math.round(c.b) : null,
    adjustment_pct: c.adj,
    source: "manual",
    licensed: false,
    included: true,
  }));

  return {
    legacyId: s.id,
    label: s.name.trim(),
    siteId,
    scenarioId,
    site,
    scenario,
    research,
    sales,
    corrected: describeCorrection(correction),
    pending: correction?.pending ?? [],
  };
}

function describeCorrection(c: Correction | undefined): string[] {
  if (!c) return [];
  const out: string[] = [];
  for (const k of Object.keys(c.set ?? {})) out.push(`set ${k}`);
  for (const [item, v] of Object.entries(c.checks ?? {})) {
    const status = v.s === undefined ? "" : ` → ${v.s === "" ? "Not checked" : v.s}`;
    out.push(`check "${item}"${status}${v.n !== undefined ? " (note changed)" : ""}`);
  }
  if (c.unaccepted?.length) out.push(`not accepted: ${c.unaccepted.join(", ")}`);
  return out;
}
