/**
 * Editing a site (Phase 4b-2), pure and tested. The same code runs in the
 * browser for the live preview and on the server when saving:
 *
 *   parseEdit(tab, raw)        checks an edit against what that tab may change
 *   applyEdit(bundle, edit)    the edited bundle (for the preview) plus the
 *                              database patches the save will write
 *   versionToken(bundle)       spots a site changed by someone else meanwhile
 *
 * Nothing here reads the database or any secret.
 */
import { packsOf } from "../rules/versions.ts";
import { adoptedOf } from "./adopted.ts";
import { CHECKLIST_ITEMS, type ChecklistEntry } from "../engine/core/checklist.ts";
import { defaultPhase, ISSUE_NOTE_MIN, MAX_RISK_MONTHS, RISK_PHASES } from "../engine/core/risk.ts";
import { SALES_TIMINGS } from "../engine/core/types.ts";
import { DUPLEX_TITLES, DUPLEX_TYPES, POOLS, QUALITIES, type DuplexProduct, type ProductLines } from "../engine/duplex/product.ts";
import { MAX_TOWNHOUSES, MIN_TOWNHOUSES } from "../engine/townhouses/product.ts";
import { isPackSource, recheckedSource, sourceExpired, sydneyDay } from "../rules/label.ts";
import { APP_DEV_TYPES, configFor, devTypeOf, duplexRatesFrom, productFromJson, productIssues, type AppDevType } from "./dev-types.ts";
import { readChecks, readControls } from "./engine-request.ts";
import { AUTHORITY_TEXT, CONFIRMABLE_FACTS, LMR_TEXT, readFacts, USER_AUTHORITIES, writeFacts } from "./facts.ts";
import { BY_HAND, FIELD_META_KEYS, META_COLUMN, readFieldMeta, writeFieldMeta, type FieldMetaKey } from "./field-meta.ts";
import { hash53 } from "./results.ts";
import { ASSUMED_PREFIX } from "../pathways/price.ts";
import { permissibilityOf } from "./pathways.ts";
import { certificateAnswer } from "./permission-meta.ts";
import { choosePrice, productGfa, suggestPrice, type PriceEntry } from "./sale-price.ts";
import { NO_MINIMUM, NO_MINIMUM_KEYS, NOT_ENTERED, type ControlKey, type Json, type SaleRow, type SiteBundle } from "./types.ts";

export { duplexRatesFrom, productFromJson };

export const EDIT_TABS = ["site", "product", "sales", "costs", "finance", "quick"] as const;
export type EditTab = (typeof EDIT_TABS)[number];

export const CHECK_STATUSES = ["", "Clear / complies", "Needs review", "Issue", "N/A"] as const;
export { SITE_STATUSES, type SiteStatus } from "./stages.ts";

/** Duplex new-site and reference-tool default product (the size fields are stored as text, as imported). */
export const DEFAULT_PRODUCT = configFor("duplex").defaultProduct;
export const DEFAULT_EXIT = configFor("duplex").defaultExit;

/* ------------------------------------------------------------------ */
/* Shapes                                                               */
/* ------------------------------------------------------------------ */

export const SITE_TEXT_FIELDS = ["name", "address", "council", "lot_dp", "zone", "pathway"] as const;
export const SITE_NUMBER_FIELDS = ["site_area_m2", "frontage_m"] as const;
type SiteTextField = (typeof SITE_TEXT_FIELDS)[number];
type SiteNumberField = (typeof SITE_NUMBER_FIELDS)[number];
/** Confirmed flags and sources for site area and frontage (4b-3). */
export const SITE_FLAG_FIELDS = ["site_area_accepted", "frontage_accepted"] as const;
export const SITE_SOURCE_FIELDS = ["site_area_source", "frontage_source"] as const;
type SiteFlagField = (typeof SITE_FLAG_FIELDS)[number];
type SiteSourceField = (typeof SITE_SOURCE_FIELDS)[number];
type SiteField = SiteTextField | SiteNumberField | SiteFlagField | SiteSourceField;

/** `none`: "No minimum (council has none)"; the value is null, the source says where, and it counts as Confirmed. */
export type ControlDraft = { value: number | null; source: string | null; accepted: boolean; none?: true };

export type SaleDraft = {
  /** Present for a sale already saved; absent for a new one. */
  id?: string;
  address: string;
  sold_date: string | null;
  price: number | null;
  land_m2: number | null;
  gfa_m2: number | null;
  beds: number | null;
  baths: number | null;
  cars: number | null;
  adjustment_pct: number;
  source_url: string | null;
  licensed: boolean;
  included: boolean;
  /** Confirmed (5c-2). Only research and paste sales start unconfirmed; absent = unchanged (true for a new sale). */
  accepted?: boolean;
};

/** A checklist item as saved. An Issue also carries its choice and, when allowed for, its allowance (engine/core/risk.ts). */
export type CheckDraft = ChecklistEntry & { s: string; n: string };

export type SiteEdit = {
  site?: Partial<Record<SiteField, string | number | boolean | null>>;
  /** Replaces the named controls. */
  controls?: Partial<Record<ControlKey, ControlDraft>>;
  /** Replaces the whole checklist. */
  checks?: Record<string, CheckDraft>;
  /** Merged into scenarios.inputs; null removes the key (the default applies). */
  inputs?: Record<string, number | string | null>;
  product?: Record<string, string>;
  /** The full list of sales wanted for the site. */
  sales?: SaleDraft[];
  /** Confirmed ticks for fields and checklist items that carry a source in sites.field_meta (5a). */
  fieldMeta?: { fields?: Partial<Record<FieldMetaKey, boolean>>; checks?: Record<string, boolean> };
  /** Site facts (pathway engine P1): Confirmed ticks, the LMR viewer's answer, and where site area and frontage came from. */
  facts?: FactsEdit;
  /** The Confirmed tick on the floor area an adopted pathway set (P4). */
  adoptedGfa?: boolean;
  /** Permissibility is worked out (D3): a person may only override it, with a reason, or go back to the rules' answer. */
  permission?: PermissionEdit;
  /** The sale price's choice (D2). "assumed" takes the suggested price, worked out again here. */
  price?: PriceEdit;
};

export type PermissionEdit = { choice: "rules" } | { choice: "override"; value: "Permitted" | "Prohibited"; reason: string };

export type PriceEdit = { choice: "median" } | { choice: "assumed" } | { choice: "typed"; price: number; gfa: number | null; reason: string | null };

export type ConfirmableFact = (typeof CONFIRMABLE_FACTS)[number];
export type FactsEdit = {
  confirm?: Partial<Record<ConfirmableFact, boolean>>;
  /** The answer from the department's LMR viewer and the day it was checked (YYYY-MM-DD). */
  lmr?: { value: "outside" | "inside"; checkedOn: string };
  authority?: Partial<Record<"siteArea" | "frontage", (typeof USER_AUTHORITIES)[number]>>;
};

/** Who saves and when: stamped on facts the user records (set on the server; absent in the browser preview). */
export type EditContext = { userId: string | null; at: string | null };

export { BY_HAND };

/** A field_sources entry for a value someone typed in. */
export const handSource = (ctx: EditContext): Json => ({ source: BY_HAND, at: ctx.at, by: ctx.userId });

/* ------------------------------------------------------------------ */
/* What each tab may change                                             */
/* ------------------------------------------------------------------ */

const PCT_INPUTS = ["prelims", "hbcf", "lsl", "cont", "lvr", "rate", "estab", "agentPct"];
const MONTH_INPUTS = ["mApprove", "mBuild", "mSell"];

export const INPUT_LABELS: Record<string, string> = {
  purchase: "Purchase price",
  dutyOverride: "Transfer duty override",
  purchLegal: "Purchase legals",
  dd: "Due diligence",
  architect: "Architect & design",
  engineers: "Engineers",
  surveyor: "Survey",
  reports: "Reports",
  approval: "DA / CDC fees",
  contrib: "Contributions",
  services: "Services",
  subdiv: "Subdivision",
  demo: "Demolition",
  buildRate: "Build rate",
  external: "External works",
  extras: "Pools & extras",
  prelims: "Site preliminaries",
  hbcf: "Home warranty",
  lsl: "Long service levy",
  cont: "Contingency",
  rates: "Council & water rates",
  landTax: "Land tax",
  insur: "Insurance",
  mApprove: "Purchase → approval months",
  mBuild: "Build months",
  mSell: "Sales months",
  lvr: "Debt share of costs",
  rate: "Interest rate",
  estab: "Establishment fees",
  scenario: "Exit strategy",
  priceOverride: "Sale price per dwelling",
  agentPct: "Agent commission",
  marketing: "Marketing & styling",
  saleLegal: "Sale legals per dwelling",
  proposedHeight: "Proposed height",
  gfaEach: "GFA per dwelling",
  keep: "Dwellings kept",
  salesTiming: "Sales timing",
};

export const TAB_INPUTS: Record<EditTab, readonly string[]> = {
  site: ["proposedHeight", "gfaEach"],
  product: [],
  sales: ["scenario", "agentPct", "marketing", "saleLegal"],
  costs: [
    "purchase", "dutyOverride", "purchLegal", "dd", "architect", "engineers", "surveyor", "reports", "approval", "contrib", "services",
    "subdiv", "demo", "buildRate", "external", "extras", "prelims", "hbcf", "lsl", "cont", "rates", "landTax", "insur",
  ],
  finance: ["mApprove", "mBuild", "mSell", "lvr", "rate", "estab"],
  quick: ["purchase", "mApprove", "mBuild", "mSell"],
};

const TAB_SITE_FIELDS: Record<EditTab, readonly SiteField[]> = {
  // Lot / DP comes from the lookup or an applied document, never by hand (D1).
  site: [...SITE_TEXT_FIELDS.filter((k) => k !== "lot_dp"), ...SITE_NUMBER_FIELDS, ...SITE_FLAG_FIELDS, ...SITE_SOURCE_FIELDS],
  product: [],
  sales: [],
  costs: [],
  finance: [],
  quick: ["address", "zone", "site_area_m2", "frontage_m", ...SITE_FLAG_FIELDS],
};

const TAB_PARTS: Record<EditTab, { controls: boolean; checks: boolean; product: boolean; sales: boolean; fieldMeta: boolean; facts: boolean }> = {
  site: { controls: true, checks: true, product: false, sales: false, fieldMeta: true, facts: true },
  product: { controls: false, checks: false, product: true, sales: false, fieldMeta: false, facts: false },
  sales: { controls: false, checks: false, product: false, sales: true, fieldMeta: false, facts: false },
  costs: { controls: false, checks: false, product: false, sales: false, fieldMeta: false, facts: false },
  finance: { controls: false, checks: false, product: false, sales: false, fieldMeta: false, facts: false },
  quick: { controls: false, checks: false, product: true, sales: false, fieldMeta: true, facts: false },
};

const SITE_LABELS: Record<SiteField, string> = {
  name: "Nickname",
  address: "Address",
  council: "Council / LEP",
  lot_dp: "Lot / DP",
  zone: "Zoning",
  pathway: "Approval pathway",
  site_area_m2: "Site area",
  frontage_m: "Frontage",
  site_area_accepted: "Site area confirmed",
  frontage_accepted: "Frontage confirmed",
  site_area_source: "Site area source",
  frontage_source: "Frontage source",
};

export const MAX_SALES = 200;
const MAX_TEXT = 200;
const MAX_NOTE = 1000;
const MAX_MONEY = 1e9;

/* ------------------------------------------------------------------ */
/* Parsing                                                              */
/* ------------------------------------------------------------------ */

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export type Parsed<T> = { ok: true; value: T } | { ok: false; errors: string[] };

function text(v: unknown, label: string, errors: string[], max = MAX_TEXT): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== "string") {
    errors.push(`${label}: must be text`);
    return null;
  }
  const t = v.trim();
  if (t.length > max) errors.push(`${label}: at most ${max} characters`);
  return t === "" ? null : t;
}

function number(v: unknown, label: string, errors: string[], opts: { min?: number; max?: number; int?: boolean } = {}): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== "number" || !Number.isFinite(v)) {
    errors.push(`${label}: must be a number`);
    return null;
  }
  const min = opts.min ?? 0;
  const max = opts.max ?? MAX_MONEY;
  if (v < min) errors.push(`${label}: must be ${min} or more`);
  else if (v > max) errors.push(`${label}: must be ${max.toLocaleString("en-AU")} or less`);
  else if (opts.int && !Number.isInteger(v)) errors.push(`${label}: must be a whole number`);
  return v;
}

function parseInput(key: string, v: unknown, errors: string[], devType: AppDevType): number | string | null {
  const label = INPUT_LABELS[key] ?? key;
  if (v === null) {
    if (key === "scenario" || key === "salesTiming") errors.push(`${label}: choose one`);
    return null;
  }
  if (key === "scenario") {
    const exits = configFor(devType).exits;
    if (!(exits as readonly unknown[]).includes(v)) errors.push(`${label}: must be one of ${exits.join(", ")}`);
    return v as string;
  }
  if (key === "salesTiming") {
    if (!(SALES_TIMINGS as readonly unknown[]).includes(v)) errors.push(`${label}: must be one of ${SALES_TIMINGS.join(", ")}`);
    return v as string;
  }
  if (key === "keep") return number(v, label, errors, { min: 1, max: MAX_TOWNHOUSES - 1, int: true });
  if (MONTH_INPUTS.includes(key)) return number(v, label, errors, { min: key === "mBuild" ? 1 : 0, max: 120, int: true });
  if (PCT_INPUTS.includes(key)) return number(v, label, errors, { max: 100 });
  if (key === "proposedHeight") return number(v, label, errors, { max: 100 });
  if (key === "gfaEach") return number(v, label, errors, { max: 10000 });
  return number(v, label, errors);
}

function parseSale(x: unknown, i: number, errors: string[]): SaleDraft | null {
  const at = `Sale ${i + 1}`;
  if (!isObj(x)) {
    errors.push(`${at}: not a sale`);
    return null;
  }
  const e: string[] = [];
  const id = x.id === undefined ? undefined : typeof x.id === "string" && UUID.test(x.id) ? x.id : (e.push(`${at}: unknown sale`), undefined);
  const address = text(x.address, `${at} address`, e);
  if (!address) e.push(`${at}: enter the address`);
  let sold_date: string | null = null;
  if (x.sold_date !== null && x.sold_date !== undefined && x.sold_date !== "") {
    if (typeof x.sold_date === "string" && DATE.test(x.sold_date) && !Number.isNaN(Date.parse(`${x.sold_date}T00:00:00Z`))) sold_date = x.sold_date;
    else e.push(`${at} sold date: must be a date`);
  }
  const source_url = text(x.source_url, `${at} link`, e, 500);
  if (source_url && !/^https?:\/\//i.test(source_url)) e.push(`${at} link: must start with http:// or https://`);
  for (const k of ["licensed", "included"] as const) if (typeof x[k] !== "boolean") e.push(`${at}: ${k} must be yes or no`);
  if (x.accepted !== undefined && typeof x.accepted !== "boolean") e.push(`${at}: confirmed must be yes or no`);
  if (x.accepted === false && x.included === true) e.push(`${at}: tick Confirmed before using it in the price`);
  const sale: SaleDraft = {
    ...(id ? { id } : {}),
    address: address ?? "",
    sold_date,
    price: number(x.price, `${at} price`, e),
    land_m2: number(x.land_m2, `${at} land`, e, { max: 1e6 }),
    gfa_m2: number(x.gfa_m2, `${at} GFA`, e, { max: 1e5 }),
    beds: number(x.beds, `${at} beds`, e, { max: 20, int: true }),
    baths: number(x.baths, `${at} baths`, e, { max: 20, int: true }),
    cars: number(x.cars, `${at} cars`, e, { max: 20, int: true }),
    adjustment_pct: number(x.adjustment_pct ?? 0, `${at} adjust %`, e, { min: -100, max: 100 }) ?? 0,
    source_url,
    licensed: x.licensed === true,
    included: x.included === true,
    ...(typeof x.accepted === "boolean" ? { accepted: x.accepted } : {}),
  };
  errors.push(...e);
  return e.length ? null : sale;
}

/** The Confirmed ticks the quick screen shows: its own fields', and no checklist items. */
const QUICK_TICKS: readonly string[] = ["zone", "permissibility"];

/** The inputs `tab` may change for a development type. */
export function tabInputs(tab: EditTab, devType: AppDevType = "duplex"): readonly string[] {
  return tab === "sales" ? [...TAB_INPUTS.sales, ...configFor(devType).extraSaleInputs] : TAB_INPUTS[tab];
}

/**
 * An Issue's choice. One without a choice was marked before there were two: it
 * stays as it is (a deal-breaker) until someone changes it.
 */
function parseIssue(item: string, note: string, v: Record<string, unknown>, errors: string[]): Partial<ChecklistEntry> {
  if (v.sev === undefined || v.sev === null) return {};
  if (v.sev !== "allow" && v.sev !== "stop") {
    errors.push(`${item}: choose "Allow for it" or "Deal-breaker"`);
    return {};
  }
  if (v.sev === "stop") {
    if (note.length < ISSUE_NOTE_MIN) errors.push(`${item}: give the reason it's a deal-breaker in the note`);
    return { sev: "stop" };
  }
  const before = errors.length;
  const cost = number(v.cost, `${item} cost allowance`, errors, { int: true }) ?? 0;
  const months = number(v.months, `${item} time allowance`, errors, { max: MAX_RISK_MONTHS, int: true }) ?? 0;
  // No figures yet: it waits as "Needs review" (owner, 27 Dec 2026), never as half an allowance.
  if (errors.length === before && cost === 0 && months === 0) return { s: "Needs review" };
  if (note.length < ISSUE_NOTE_MIN) errors.push(`${item}: say what the allowance is for in the note`);
  const phase = v.phase ?? defaultPhase(item);
  if (!(RISK_PHASES as readonly unknown[]).includes(phase)) errors.push(`${item}: choose Approval or Construction`);
  return { sev: "allow", cost, months, phase: String(phase), ...(v.firm === true ? { firm: true } : {}) };
}

/**
 * Checks an edit against what `tab` may change for the site's development
 * type. Unknown or disallowed parts are refused, not ignored.
 */
export function parseEdit(tab: string, raw: unknown, devType: AppDevType = "duplex"): Parsed<SiteEdit> {
  if (!(EDIT_TABS as readonly string[]).includes(tab)) return { ok: false, errors: ["Unknown tab"] };
  const t = tab as EditTab;
  const cfg = configFor(devType);
  const allowedInputs = tabInputs(t, devType);
  if (!isObj(raw)) return { ok: false, errors: ["Nothing to save"] };
  const errors: string[] = [];
  const out: SiteEdit = {};
  const parts = TAB_PARTS[t];
  for (const k of Object.keys(raw)) {
    const allowed =
      (k === "site" && TAB_SITE_FIELDS[t].length > 0) ||
      (k === "inputs" && allowedInputs.length > 0) ||
      (k === "controls" && parts.controls) ||
      (k === "checks" && parts.checks) ||
      (k === "product" && parts.product) ||
      (k === "sales" && parts.sales) ||
      (k === "fieldMeta" && parts.fieldMeta) ||
      (k === "facts" && parts.facts) ||
      (k === "adoptedGfa" && t === "site") ||
      (k === "permission" && (t === "site" || t === "quick")) ||
      (k === "price" && (t === "sales" || t === "quick"));
    if (!allowed) errors.push(`This tab can't change "${k}"`);
  }

  if (raw.site !== undefined) {
    if (!isObj(raw.site)) errors.push("Site details: not valid");
    else {
      const site: NonNullable<SiteEdit["site"]> = {};
      for (const [k, v] of Object.entries(raw.site)) {
        const f = k as SiteField;
        if (!TAB_SITE_FIELDS[t].includes(f)) {
          errors.push(`This tab can't change "${k}"`);
          continue;
        }
        const label = SITE_LABELS[f];
        if ((SITE_NUMBER_FIELDS as readonly string[]).includes(f)) site[f] = number(v, label, errors, { max: 1e6 });
        else if ((SITE_FLAG_FIELDS as readonly string[]).includes(f)) {
          if (typeof v !== "boolean") errors.push(`${label}: must be yes or no`);
          site[f] = v === true;
        } else {
          site[f] = text(v, label, errors);
        }
      }
      out.site = site;
    }
  }

  if (raw.controls !== undefined) {
    if (!isObj(raw.controls)) errors.push("Development standards: not valid");
    else {
      const controls: NonNullable<SiteEdit["controls"]> = {};
      for (const [k, v] of Object.entries(raw.controls)) {
        if (!(cfg.controlKeys as readonly string[]).includes(k) || !isObj(v)) {
          errors.push(`Unknown development standard "${k}"`);
          continue;
        }
        const label = cfg.controlLabels[k] ?? k;
        if (v.none !== undefined && v.none !== false) {
          const source = text(v.source, `${label} source`, errors);
          if (v.none !== true || !NO_MINIMUM_KEYS.includes(k as ControlKey)) errors.push(`${label}: "no minimum" isn't available for this standard`);
          else if (v.value !== null && v.value !== undefined) errors.push(`${label}: clear the value, or untick "${NO_MINIMUM}"`);
          else if (!source || source === NOT_ENTERED || isPackSource(source)) errors.push(`${label}: say where it says there's no minimum (the LEP or DCP clause, or who at the council)`);
          controls[k as ControlKey] = { value: null, source, accepted: true, none: true };
          continue;
        }
        if (typeof v.accepted !== "boolean") errors.push(`${label}: confirmed must be yes or no`);
        controls[k as ControlKey] = {
          value: number(v.value, label, errors, { max: k === "maxFSR" ? 10 : 1e6 }),
          source: text(v.source, `${label} source`, errors),
          accepted: v.accepted === true,
        };
      }
      out.controls = controls;
    }
  }

  if (raw.checks !== undefined) {
    if (!isObj(raw.checks)) errors.push("Checklist: not valid");
    else {
      const checks: NonNullable<SiteEdit["checks"]> = {};
      for (const [item, v] of Object.entries(raw.checks)) {
        if (!CHECKLIST_ITEMS.includes(item) || !isObj(v)) {
          errors.push(`Unknown checklist item "${item}"`);
          continue;
        }
        const s = typeof v.s === "string" ? v.s : "";
        if (!(CHECK_STATUSES as readonly string[]).includes(s)) errors.push(`${item}: unknown status`);
        const n = text(v.n ?? null, `${item} note`, errors, MAX_NOTE) ?? "";
        if (s || n) checks[item] = { s, n, ...(s === "Issue" ? parseIssue(item, n, v, errors) : {}) };
      }
      out.checks = checks;
    }
  }

  if (raw.fieldMeta !== undefined) {
    out.fieldMeta = parseTicks(raw.fieldMeta, errors);
    if (t === "quick" && (out.fieldMeta.checks || Object.keys(out.fieldMeta.fields ?? {}).some((k) => !QUICK_TICKS.includes(k)))) errors.push("This tab can't change those Confirmed ticks");
  }
  if (raw.facts !== undefined && parts.facts) out.facts = parseFacts(raw.facts, errors);
  if (raw.adoptedGfa !== undefined) {
    if (typeof raw.adoptedGfa !== "boolean") errors.push("Floor area confirmed: must be yes or no");
    else out.adoptedGfa = raw.adoptedGfa;
  }

  if (raw.permission !== undefined) {
    const p = parsePermission(raw.permission, configFor(devType).useName, errors);
    if (p) out.permission = p;
  }

  if (raw.price !== undefined) {
    const p = parsePrice(raw.price, t === "sales", errors);
    if (p) out.price = p;
  }

  if (raw.inputs !== undefined) {
    if (!isObj(raw.inputs)) errors.push("Inputs: not valid");
    else {
      const inputs: NonNullable<SiteEdit["inputs"]> = {};
      for (const [k, v] of Object.entries(raw.inputs)) {
        if (!allowedInputs.includes(k)) {
          errors.push(`This tab can't change "${INPUT_LABELS[k] ?? k}"`);
          continue;
        }
        inputs[k] = parseInput(k, v, errors, devType);
      }
      out.inputs = inputs;
    }
  }

  if (raw.product !== undefined) {
    const p = productFromJson(raw.product as Json, devType);
    const bad = productIssues(p.stored, devType);
    if (bad.length) errors.push(...bad);
    else out.product = p.stored;
  }

  if (raw.sales !== undefined) {
    if (!Array.isArray(raw.sales)) errors.push("Sales: not valid");
    else if (raw.sales.length > MAX_SALES) errors.push(`Sales: at most ${MAX_SALES}`);
    else {
      const sales = raw.sales.map((s, i) => parseSale(s, i, errors)).filter((s): s is SaleDraft => s !== null);
      const ids = sales.map((s) => s.id).filter(Boolean);
      if (new Set(ids).size !== ids.length) errors.push("Sales: the same sale appears twice");
      const keys = sales.map((s) => `${s.address.toLowerCase()}|${s.sold_date ?? ""}`);
      if (new Set(keys).size !== keys.length) errors.push("Sales: two sales have the same address and date");
      out.sales = sales;
    }
  }

  return errors.length ? { ok: false, errors } : { ok: true, value: out };
}

export const PERMISSION_REASON_MIN = 3;
export const PERMISSION_REASON_MAX = 300;

function parsePermission(raw: unknown, use: string, errors: string[]): PermissionEdit | null {
  const label = `${use} permitted`;
  if (isObj(raw) && raw.choice === "rules") return { choice: "rules" };
  if (!isObj(raw) || raw.choice !== "override" || (raw.value !== "Permitted" && raw.value !== "Prohibited")) {
    errors.push(`${label}: choose Permitted or Prohibited`);
    return null;
  }
  const before = errors.length;
  const reason = text(raw.reason, `${label}, reason`, errors, PERMISSION_REASON_MAX);
  if (errors.length === before && (!reason || reason.length < PERMISSION_REASON_MIN)) errors.push(`${label}: give the reason for overriding, e.g. who confirmed it and when`);
  return errors.length > before ? null : { choice: "override", value: raw.value, reason: reason! };
}

/** The site's answer replaced by a person's, or by what the rules give now. An applied certificate's own answer is kept either way. */
function permissionAfterEdit(bundle: SiteBundle, e: PermissionEdit, ctx: EditContext): { permissibility: string; field_meta: Json } {
  const meta = readFieldMeta(bundle.site.field_meta);
  const answer = certificateAnswer(bundle.site);
  const certificate = meta.fields.permissibility?.certificate ?? (answer ? { answer, source: meta.fields.permissibility?.source ?? null, at: meta.fields.permissibility?.at ?? null } : undefined);
  const kept = certificate ? { certificate } : {};
  if (e.choice === "override") {
    meta.fields.permissibility = { source: BY_HAND, sourceUrl: null, accepted: true, runId: null, at: ctx.at, override: { reason: e.reason, by: ctx.userId, at: ctx.at }, ...kept };
    return { permissibility: e.value, field_meta: writeFieldMeta(meta) };
  }
  // Without the person's answer, so nothing of it counts towards the rules'.
  delete meta.fields.permissibility;
  if (certificate) meta.fields.permissibility = { source: null, sourceUrl: null, accepted: false, runId: null, at: null, ...kept };
  const a = permissibilityOf({ ...bundle, site: { ...bundle.site, permissibility: null, field_meta: writeFieldMeta(meta) } }, ctx.at ? sydneyDay(new Date(ctx.at)) : undefined);
  if (a && a.value !== "Check") meta.fields.permissibility = { source: a.source, sourceUrl: null, accepted: a.confirmed, runId: null, at: ctx.at, ...kept };
  return { permissibility: a?.value ?? "Check", field_meta: writeFieldMeta(meta) };
}

const PRICE_LABEL = "Sale price per dwelling";
export const PRICE_REASON_MAX = 200;

/** The sale price's choice (D2). `strict`: the Sales step wants the reason too. No floor area = the product's, not yet accepted (D3). */
function parsePrice(raw: unknown, strict: boolean, errors: string[]): PriceEdit | null {
  if (isObj(raw) && raw.choice === "median") return { choice: "median" };
  if (isObj(raw) && raw.choice === "assumed" && strict) return { choice: "assumed" };
  if (!isObj(raw) || raw.choice !== "typed") {
    errors.push(`${PRICE_LABEL}: choose how it's set`);
    return null;
  }
  const before = errors.length;
  const price = number(raw.price, PRICE_LABEL, errors);
  const gfa = number(raw.gfa, "Floor area the price is for", errors, { min: 10, max: 10000 });
  const reason = text(raw.reason, "Reason for the price", errors, PRICE_REASON_MAX);
  if (errors.length === before && !price) errors.push(`${PRICE_LABEL}: enter the price`);
  if (strict && errors.length === before) {
    if (!reason || reason.length < 3) errors.push("Reason for the price: say where it comes from");
  }
  // Those words mark a price the app worked out.
  if (reason?.startsWith(ASSUMED_PREFIX)) errors.push(`Reason for the price: don't start with "${ASSUMED_PREFIX.trim()}"`);
  return errors.length > before ? null : { choice: "typed", price: price!, gfa, reason };
}

/** Site facts (pathway engine P1). */
function parseFacts(raw: unknown, errors: string[]): FactsEdit {
  const out: FactsEdit = {};
  if (!isObj(raw)) {
    errors.push("Site facts: not valid");
    return out;
  }
  for (const k of Object.keys(raw)) if (!["confirm", "lmr", "authority"].includes(k)) errors.push(`Site facts: unknown part "${k}"`);
  if (raw.confirm !== undefined) {
    out.confirm = {};
    if (!isObj(raw.confirm)) errors.push("Site facts: not valid");
    else
      for (const [k, v] of Object.entries(raw.confirm)) {
        if (!(CONFIRMABLE_FACTS as readonly string[]).includes(k)) errors.push(`Site facts: "${k}" can't be confirmed`);
        else if (typeof v !== "boolean") errors.push(`Site facts: "${k}" must be yes or no`);
        else out.confirm[k as ConfirmableFact] = v;
      }
  }
  if (raw.lmr !== undefined) {
    const v = raw.lmr;
    if (!isObj(v) || (v.value !== "outside" && v.value !== "inside")) errors.push("Low and mid-rise housing: choose Outside or Inside");
    else if (typeof v.checkedOn !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v.checkedOn) || Number.isNaN(Date.parse(v.checkedOn))) errors.push("Low and mid-rise housing: enter the date you checked the viewer");
    else out.lmr = { value: v.value, checkedOn: v.checkedOn };
  }
  if (raw.authority !== undefined) {
    out.authority = {};
    if (!isObj(raw.authority)) errors.push("Site facts: not valid");
    else
      for (const [k, v] of Object.entries(raw.authority)) {
        if (k !== "siteArea" && k !== "frontage") errors.push(`Site facts: unknown value "${k}"`);
        else if (!(USER_AUTHORITIES as readonly unknown[]).includes(v)) errors.push(`${k === "siteArea" ? "Site area" : "Frontage"}: choose where it came from`);
        else out.authority[k] = v as (typeof USER_AUTHORITIES)[number];
      }
  }
  return out;
}

/** Confirmed ticks for researched fields and checklist items (5a). */
function parseTicks(raw: unknown, errors: string[]): NonNullable<SiteEdit["fieldMeta"]> {
  const out: NonNullable<SiteEdit["fieldMeta"]> = {};
  if (!isObj(raw)) {
    errors.push("Confirmed ticks: not valid");
    return out;
  }
  for (const k of Object.keys(raw)) if (k !== "fields" && k !== "checks") errors.push(`Confirmed ticks: unknown part "${k}"`);
  if (raw.fields !== undefined) {
    out.fields = {};
    if (!isObj(raw.fields)) errors.push("Confirmed ticks: not valid");
    else
      for (const [k, v] of Object.entries(raw.fields)) {
        if (!(FIELD_META_KEYS as readonly string[]).includes(k)) errors.push(`Confirmed ticks: unknown field "${k}"`);
        else if (typeof v !== "boolean") errors.push(`Confirmed ticks: "${k}" must be yes or no`);
        else out.fields[k as FieldMetaKey] = v;
      }
  }
  if (raw.checks !== undefined) {
    out.checks = {};
    if (!isObj(raw.checks)) errors.push("Confirmed ticks: not valid");
    else
      for (const [item, v] of Object.entries(raw.checks)) {
        if (!CHECKLIST_ITEMS.includes(item)) errors.push(`Unknown checklist item "${item}"`);
        else if (typeof v !== "boolean") errors.push(`${item}: confirmed must be yes or no`);
        else out.checks[item] = v;
      }
  }
  return out;
}

/** Duplex control labels (kept for existing callers; use configFor(devType).controlLabels). */
export const CONTROL_LABELS = configFor("duplex").controlLabels as Record<ControlKey, string>;

/* ------------------------------------------------------------------ */
/* Product                                                              */
/* ------------------------------------------------------------------ */

/**
 * The cost lines a duplex product sets. GFA is capped at the FSR share once
 * the site area and max FSR are known; until then it isn't capped.
 */
export function productLines(product: DuplexProduct, siteArea: number | null, maxFSR: number | null, rates: ReturnType<typeof duplexRatesFrom>): ProductLines {
  const lines = configFor("duplex").productLines(product as unknown as Record<string, unknown>, siteArea, maxFSR, { buildRates: { duplex: rates.buildRates }, typeAdj: rates.typeAdj } as Json);
  return lines as unknown as ProductLines;
}

/** The cost lines a product sets for the site's development type (for the Product tab and saving). */
export function productLinesFor(bundle: SiteBundle, stored: Record<string, string>, siteArea: number | null): Record<string, number> {
  const devType = devTypeOf(bundle) ?? "duplex";
  const c = readControls(bundle.site.controls, packsOf(bundle));
  return configFor(devType).productLines(productFromJson(stored, devType).typed, siteArea, c.maxFSR?.value ?? null, bundle.orgDefaults);
}

export const PRODUCT_OPTIONS = { type: DUPLEX_TYPES, title: DUPLEX_TITLES, quality: QUALITIES, pool: POOLS } as const;

/* ------------------------------------------------------------------ */
/* Applying an edit                                                     */
/* ------------------------------------------------------------------ */

export type SalesChanges = {
  insert: SaleDraft[];
  update: { id: string; seenUpdatedAt: string; patch: Partial<SaleDraft> & { field_sources?: Json } }[];
  remove: string[];
};

export type AppliedEdit = {
  /** The site as it would be after saving (for the preview). */
  bundle: SiteBundle;
  sitePatch: Record<string, unknown> | null;
  scenarioPatch: { inputs?: Record<string, unknown>; product?: Record<string, string>; sale_price?: Json } | null;
  sales: SalesChanges | null;
  /** Problems that block saving (e.g. a sale that no longer exists). */
  issues: string[];
};

const SALE_FIELDS = ["address", "sold_date", "price", "land_m2", "gfa_m2", "beds", "baths", "cars", "adjustment_pct", "source_url", "licensed", "included", "accepted"] as const;

/** True while the floor area is the one an adopted pathway set. */
export function keepsAdoptedGfa(bundle: SiteBundle): boolean {
  const g = adoptedOf(bundle)?.decision.wrote.inputs.gfaEach;
  return typeof g === "number" && isObj(bundle.scenario?.inputs) && (bundle.scenario!.inputs as Record<string, unknown>).gfaEach === g;
}

function priceEntryFor(b: SiteBundle, e: PriceEdit, ctx: EditContext): PriceEntry | null {
  const who = { by: ctx.userId, at: ctx.at };
  if (e.choice === "median") return { choice: "median", price: null, gfa: productGfa(b.scenario), reason: null, ...who };
  if (e.choice === "assumed") {
    const s = suggestPrice(b);
    return s && { choice: "typed", price: s.price, gfa: s.gfa, reason: s.text, ...who };
  }
  return { choice: "typed", price: e.price, gfa: e.gfa, reason: e.reason, ...who };
}

export function applyEdit(bundle: SiteBundle, edit: SiteEdit, ctx: EditContext = { userId: null, at: null }): AppliedEdit {
  const issues: string[] = [];
  let site = bundle.site;
  let sitePatch: Record<string, unknown> | null = null;
  const patchSite = (k: string, v: unknown) => {
    sitePatch = { ...(sitePatch ?? {}), [k]: v };
    site = { ...site, [k]: v };
  };

  for (const [k, v] of Object.entries(edit.site ?? {})) if (k !== "name") patchSite(k, v);
  if (edit.site && ("name" in edit.site || "address" in edit.site)) {
    const nickname = "name" in edit.site ? edit.site.name : nicknameOf(bundle.site);
    const name = nickname || site.address?.trim() || null;
    if (!name) issues.push("Address: enter the address, or give the site a nickname");
    else if (name !== bundle.site.name) patchSite("name", name);
  }
  if (edit.controls) {
    const current = isObj(site.controls) ? (site.controls as Record<string, Json>) : {};
    const next: Record<string, Json> = { ...current };
    const before = readControls(site.controls, packsOf(bundle));
    for (const [k, c] of Object.entries(edit.controls)) {
      if (c.none) {
        next[k] = { value: null, source: c.source, accepted: true, none: true };
        continue;
      }
      let source = c.source;
      // A pack value changed by hand no longer comes from the pack.
      if (isPackSource(source) && source === before[k]?.source && c.value !== before[k]?.value) source = BY_HAND;
      // Ticking one past the pack's recheck-by date records the new check.
      else if (c.accepted && source && sourceExpired(source, packsOf(bundle))) source = recheckedSource(source, sydneyDay(ctx.at ? new Date(ctx.at) : new Date()));
      next[k] = { value: c.value, source, accepted: c.accepted };
    }
    patchSite("controls", next);
  }
  if (edit.checks) patchSite("checks", edit.checks);
  const meta = metaAfterEdit(bundle.site, site, edit);
  if (meta) patchSite("field_meta", meta);
  if (edit.permission) for (const [k, v] of Object.entries(permissionAfterEdit({ ...bundle, site }, edit.permission, ctx))) patchSite(k, v);
  if (edit.facts) {
    const facts = factsAfterEdit(site, edit.facts, ctx, issues);
    if (facts) patchSite("facts", facts);
  }

  if (edit.adoptedGfa !== undefined) {
    const d = adoptedOf(bundle)?.decision;
    if (!d) issues.push("No pathway is adopted on this site");
    else patchSite("pathway_decision", { ...d, wrote: { ...d.wrote, gfaAccepted: edit.adoptedGfa } });
  }

  let scenario = bundle.scenario;
  let scenarioPatch: AppliedEdit["scenarioPatch"] = null;
  if ((edit.inputs || edit.product) && !scenario) issues.push("This site has no scenario to change");
  if (scenario && (edit.inputs || edit.product)) {
    const inputs: Record<string, unknown> = isObj(scenario.inputs) ? { ...(scenario.inputs as Record<string, unknown>) } : {};
    for (const [k, v] of Object.entries(edit.inputs ?? {})) {
      if (v === null) delete inputs[k];
      else inputs[k] = v;
    }
    let product = scenario.product;
    if (edit.product) {
      const devType = devTypeOf(bundle) ?? "duplex";
      const before = productFromJson(scenario.product, devType).stored;
      const changed = Object.keys(edit.product).some((k) => edit.product![k] !== before[k as keyof typeof before]);
      product = edit.product;
      // As the current tool: the product's cost lines are applied when a selector changes.
      if (changed) {
        const gfa = inputs.gfaEach;
        Object.assign(inputs, productLinesFor({ ...bundle, site }, edit.product, site.site_area_m2));
        // An adopted pathway's floor area comes from its rules, not from the bedrooms (P4): it stays, as its price does.
        if (keepsAdoptedGfa(bundle)) inputs.gfaEach = gfa;
      }
    }
    scenarioPatch = { inputs, ...(edit.product ? { product: edit.product } : {}) };
    scenario = { ...scenario, inputs: inputs as Json, product };
  }

  let sales = bundle.sales;
  let changes: SalesChanges | null = null;
  if (edit.sales) {
    const byId = new Map(bundle.sales.map((s) => [s.id, s]));
    changes = { insert: [], update: [], remove: [] };
    const wanted = new Set<string>();
    const next: SaleRow[] = [];
    edit.sales.forEach((d, i) => {
      if (d.id) {
        const old = byId.get(d.id);
        if (!old) {
          issues.push(`Sale ${i + 1} (${d.address}) was removed by someone else`);
          return;
        }
        wanted.add(d.id);
        const patch: Partial<SaleDraft> & { field_sources?: Json } = {};
        for (const f of SALE_FIELDS) if (d[f] !== undefined && !sameValue(old[f], d[f])) (patch as Record<string, unknown>)[f] = d[f];
        // A research or paste sale's price changed by hand records where the new price came from.
        if (patch.price !== undefined && old.source !== "manual") patch.field_sources = { ...(isObj(old.field_sources) ? (old.field_sources as Record<string, Json>) : {}), price: handSource(ctx) };
        if (Object.keys(patch).length) changes!.update.push({ id: d.id, seenUpdatedAt: old.updated_at, patch });
        next.push({ ...old, ...patch } as SaleRow);
      } else {
        changes!.insert.push(d);
        next.push({ ...d, id: `new-${i}`, source: "manual", updated_at: "" });
      }
    });
    changes.remove = bundle.sales.filter((s) => !wanted.has(s.id)).map((s) => s.id);
    sales = next;
  }

  // Last, so a price worked out from the sales or the product uses them as edited.
  if (edit.price && !scenario) issues.push("This site has no scenario to change");
  if (edit.price && scenario) {
    const now = { ...bundle, site, scenario, sales };
    const entry = priceEntryFor(now, edit.price, ctx);
    if (!entry) issues.push(`${PRICE_LABEL}: there's no suggested price now. Reload the page`);
    else {
      const next = choosePrice(now, entry);
      scenarioPatch = { ...(scenarioPatch ?? {}), inputs: next.inputs as Record<string, unknown>, sale_price: next.sale_price };
      scenario = { ...scenario, ...next };
    }
  }

  return { bundle: { ...bundle, site, scenario, sales }, sitePatch, scenarioPatch, sales: changes, issues };
}

/**
 * sites.field_meta after an edit (5a): a researched value changed by hand
 * gets the source "Entered by hand" and is unticked unless the edit ticks it;
 * explicit ticks apply to fields and checklist items that carry a source.
 * Null when nothing changes.
 */
/** Applies the facts part of an edit to the (already edited) site. */
function factsAfterEdit(site: SiteBundle["site"], fe: FactsEdit, ctx: EditContext, issues: string[]): Json | null {
  const facts = readFacts(site.facts);
  let changed = false;
  for (const [k, on] of Object.entries(fe.confirm ?? {}) as [ConfirmableFact, boolean][]) {
    // Site type, road frontages and width come from the same boundary: confirming one confirms them all.
    const keys = k === "siteType" ? (["siteType", "frontages", "widthAtBuildingLine"] as const) : ([k] as const);
    for (const key of keys) {
      const e = facts[key];
      if (e && e.accepted !== on) {
        facts[key] = { ...e, accepted: on };
        changed = true;
      }
    }
  }
  if (fe.lmr) {
    // Compared with today in Sydney: the form offers Sydney's date, which is a day ahead of UTC each morning.
    if (ctx.at && fe.lmr.checkedOn > sydneyDay(new Date(ctx.at))) issues.push("Low and mid-rise housing: the date checked can't be in the future");
    facts.lmr = {
      value: fe.lmr.value,
      source: `Department's low and mid-rise housing viewer: ${LMR_TEXT[fe.lmr.value]}, checked ${fe.lmr.checkedOn}`,
      sourceUrl: null,
      authority: "user",
      accepted: true,
      runId: null,
      at: fe.lmr.checkedOn,
      by: ctx.userId,
    };
    changed = true;
  }
  for (const [k, authority] of Object.entries(fe.authority ?? {}) as ["siteArea" | "frontage", "user" | "plan"][]) {
    const value = k === "siteArea" ? site.site_area_m2 : site.frontage_m;
    if (value === null) continue;
    const source = k === "siteArea" ? site.site_area_source : site.frontage_source;
    facts[k] = { value, source: source ?? AUTHORITY_TEXT[authority], sourceUrl: null, authority, accepted: k === "siteArea" ? site.site_area_accepted : site.frontage_accepted, runId: null, at: ctx.at, by: ctx.userId };
    changed = true;
  }
  return changed ? writeFacts(facts) : null;
}

function metaAfterEdit(before: SiteBundle["site"], after: SiteBundle["site"], edit: SiteEdit): Json | null {
  const meta = readFieldMeta(before.field_meta);
  let changed = false;
  const ticks = edit.fieldMeta ?? {};
  for (const k of FIELD_META_KEYS) {
    const e = meta.fields[k];
    if (!e) continue;
    const col = k === "location" ? null : META_COLUMN[k];
    const valueChanged = col !== null && (before[col] ?? null) !== (after[col] ?? null);
    const tick = ticks.fields?.[k];
    if (valueChanged) {
      meta.fields[k] = { source: BY_HAND, sourceUrl: null, accepted: tick ?? false, runId: null, at: null };
      changed = true;
    } else if (tick !== undefined && tick !== e.accepted) {
      meta.fields[k] = { ...e, accepted: tick };
      changed = true;
    }
  }
  const was = readChecks(before.checks);
  const now = readChecks(after.checks);
  for (const [item, e] of Object.entries(meta.checks)) {
    const valueChanged = (was[item]?.s ?? "") !== (now[item]?.s ?? "") || (was[item]?.n ?? "") !== (now[item]?.n ?? "");
    const tick = ticks.checks?.[item];
    if (valueChanged) {
      meta.checks[item] = { source: BY_HAND, sourceUrl: null, accepted: tick ?? false, runId: null, at: null };
      changed = true;
    } else if (tick !== undefined && tick !== e.accepted) {
      meta.checks[item] = { ...e, accepted: tick };
      changed = true;
    }
  }
  return changed ? writeFieldMeta(meta) : null;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (typeof a === "number" || typeof b === "number") return Number(a) === Number(b) && (a === null) === (b === null);
  return (a ?? null) === (b ?? null);
}

/** Changes whenever the site, its scenario or any of its sales is saved. */
/** A site is called by its address unless someone gave it a nickname (D1). */
export function nicknameOf(site: Pick<SiteBundle["site"], "name" | "address">): string | null {
  return site.name.trim() && site.name.trim() !== site.address?.trim() ? site.name : null;
}

export function versionToken(bundle: SiteBundle): string {
  const sales = bundle.sales.map((s) => `${s.id}:${s.updated_at}`).sort();
  return hash53([bundle.site.updated_at, bundle.scenario?.id ?? "", bundle.scenario?.updated_at ?? "", ...sales].join("|"));
}

/* ------------------------------------------------------------------ */
/* Variations                                                           */
/* ------------------------------------------------------------------ */

export const VARIATION_REMINDER = "Check the LEP doesn't exclude this standard from cl 4.6.";
export const DEFAULT_VARIATION_CLAUSE = "cl 4.6";

export function parseVariation(raw: unknown): Parsed<{ clause: string; note: string }> {
  const errors: string[] = [];
  if (!isObj(raw)) return { ok: false, errors: ["Variation: not valid"] };
  const clause = text(raw.clause, "Clause", errors, 100) ?? DEFAULT_VARIATION_CLAUSE;
  const note = text(raw.note, "Note", errors, MAX_NOTE);
  if (!note) errors.push("Note: say why a variation is justified");
  return errors.length ? { ok: false, errors } : { ok: true, value: { clause, note: note! } };
}

/* ------------------------------------------------------------------ */
/* New site                                                             */
/* ------------------------------------------------------------------ */

export type NewSite = {
  /** The address, unless a nickname was given (D1). */
  name: string;
  address: string | null;
  siteArea: number | null;
  frontage: number | null;
  share: boolean;
  /** Fixed once the site is created (4c, Q7). */
  devType: AppDevType;
  /** Townhouses only: 3–12. */
  dwellings: number | null;
};

export function parseNewSite(raw: unknown): Parsed<NewSite> {
  const errors: string[] = [];
  if (!isObj(raw)) return { ok: false, errors: ["Nothing to create"] };
  const address = text(raw.address, "Address", errors);
  const name = text(raw.name ?? null, "Nickname", errors) ?? address;
  if (!name && !errors.length) errors.push("Address: enter the address");
  const value: NewSite = {
    name: name ?? "",
    address,
    siteArea: number(raw.siteArea, "Site area", errors, { max: 1e6 }),
    frontage: number(raw.frontage, "Frontage", errors, { max: 1e6 }),
    share: raw.share === true,
    devType: "duplex",
    dwellings: null,
  };
  const devType = raw.devType ?? "duplex";
  if (!(APP_DEV_TYPES as readonly unknown[]).includes(devType)) errors.push("Development type: choose Duplex or Townhouses");
  else value.devType = devType as AppDevType;
  if (value.devType === "townhouses") {
    value.dwellings = number(raw.dwellings, "Dwellings", errors, { min: MIN_TOWNHOUSES, max: MAX_TOWNHOUSES, int: true });
    if (value.dwellings === null) errors.push(`Dwellings: enter ${MIN_TOWNHOUSES} to ${MAX_TOWNHOUSES}`);
  } else if (raw.dwellings !== undefined && raw.dwellings !== null) errors.push("Dwellings: only for townhouses");
  return errors.length ? { ok: false, errors } : { ok: true, value };
}

/** "" → null; "1,250" → 1250; anything else that isn't a number → NaN (refused by the parsers). */
export function numberFromField(v: string): number | null {
  const t = v.replace(/[\s,$]/g, "");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : Number.NaN;
}
