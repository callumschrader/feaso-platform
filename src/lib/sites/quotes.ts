/**
 * Quotes and reports (Package C2a). Pure, tested. What applying one writes,
 * what Undo puts back, and what To resolve says about it later.
 *
 *   demolition  replaces `demo`. The $45,000 default includes asbestos, so a
 *               quote that leaves hazmat out adds an "allow for it" on the
 *               asbestos inspection item instead (owner's decision 1): no
 *               contingency or levies on it, and flagged until it's firmed up.
 *   build       there's no lump-sum input: the rate is set so the build lines
 *               give the quote. What the quote includes (external works,
 *               extras, preliminaries, home warranty) goes to zero, so
 *               nothing is counted twice. Contingency always stays.
 *   allowance   a quote or report for one checklist item: use its figure,
 *               confirm the estimate, clear the item or make it a deal-breaker.
 *
 * Costs are ex GST. `applied` keeps what was replaced: Undo puts back each
 * value that hasn't been changed since, so an untouched site's engine request
 * is byte for byte what it was.
 */
import { CHECKLIST_ITEMS, type ChecklistEntry } from "../engine/core/checklist.ts";
import { allowanceOf, defaultPhase, ISSUE_NOTE_MIN, MAX_RISK_MONTHS, RISK_PHASES } from "../engine/core/risk.ts";
import { getModule } from "../engine/index.ts";
import { sydneyDay } from "../rules/label.ts";
import { isDay } from "./contributions.ts";
import { devTypeOf } from "./dev-types.ts";
import { buildEngineRequest, readChecks } from "./engine-request.ts";
import type { Json, QuoteRow, SiteBundle } from "./types.ts";

export const SCOPES = ["demolition", "build", "allowance"] as const;
export type Scope = (typeof SCOPES)[number];
export const SCOPE_LABELS: Record<Scope, string> = { demolition: "Demolition quote", build: "Build quote", allowance: "Quote or report for an allowance" };

/** Where a hazmat allowance lives (owner's decision 1, 21 Dec 2026). */
export const HAZMAT_ITEM = "Building, pest and asbestos inspection";
/** Build lines a quote may include. */
export const INCLUDES = ["external", "extras", "prelims", "hbcf"] as const;
export type Include = (typeof INCLUDES)[number];
export const INCLUDE_LABELS: Record<Include, string> = {
  external: "External works, driveways, fences, landscape",
  extras: "Pools and extras",
  prelims: "Site preliminaries",
  hbcf: "Home warranty insurance (HBCF)",
};
export const CHOICES = ["use", "stands", "clear", "stop"] as const;
export type Choice = (typeof CHOICES)[number];
export const CHOICE_LABELS: Record<Choice, string> = {
  use: "Use this figure instead of the estimate",
  stands: "The estimate stands: this supports it",
  clear: "No longer needed: mark the item clear",
  stop: "Deal-breaker",
};
/** A build quote for a floor area this far from the model's is flagged. */
export const AREA_TOLERANCE = 0.02;
/** Below this, a build quote and the model's build lines agree (A$). */
export const DRIFT = 100;
export const GST = 0.1;
const MAX_AMOUNT = 50_000_000;

export type Hazmat = { mode: "included" } | { mode: "allowance"; cost: number } | { mode: "line"; amount: number };
export type AllowanceDecision = { item: string; choice: Choice; months: number; phase: string; note: string };

/** What a person applies: from a reading or entered by hand. */
export type QuoteDraft = {
  scope: Scope;
  /** As written on the quote; a report may have none. */
  amount: number | null;
  gst: "ex" | "inc" | null;
  floorArea: number | null;
  issued: string | null;
  expires: string | null;
  includes: Include[];
  hazmat: Hazmat | null;
  allowance: AllowanceDecision | null;
};

export type AppliedRecord = {
  before: { inputs: Record<string, Json | null>; checks: Record<string, ChecklistEntry | null> };
  wrote: { inputs: Record<string, number>; checks: Record<string, ChecklistEntry> };
  by: string;
  at: string;
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const cents = (n: number) => Math.round(n * 100) / 100;
const dollars = (n: number) => `$${Math.round(n).toLocaleString("en-AU")}`;
const rawInputs = (b: SiteBundle): Record<string, unknown> => (isObj(b.scenario?.inputs) ? (b.scenario.inputs as Record<string, unknown>) : {});
const rawChecks = (b: SiteBundle): Record<string, unknown> => (isObj(b.site.checks) ? (b.site.checks as Record<string, unknown>) : {});

/** The amount the feasibility uses: ex GST, to the cent. */
export const exGst = (amount: number, gst: "ex" | "inc"): number => cents(gst === "inc" ? amount / (1 + GST) : amount);

export type Parsed<T> = { ok: true; value: T } | { ok: false; errors: string[] };

export function parseDraft(raw: unknown, today: string = sydneyDay(new Date())): Parsed<QuoteDraft> {
  const o = isObj(raw) ? raw : {};
  const errors: string[] = [];
  const scope = SCOPES.find((s) => s === o.scope);
  if (!scope) return { ok: false, errors: ["Choose what the quote is for."] };
  const amount = o.amount === null || o.amount === undefined ? null : num(o.amount);
  if (amount === null && (o.amount ?? null) !== null) errors.push("Amount: enter a number.");
  if (amount !== null && (amount < 0 || amount > MAX_AMOUNT)) errors.push(`Amount: up to ${dollars(MAX_AMOUNT)}.`);
  const gst = o.gst === "ex" || o.gst === "inc" ? o.gst : null;
  if (amount !== null && !gst) errors.push("GST: say whether the amount includes GST. The quote doesn't say, so check with whoever gave it.");
  const floorArea = o.floorArea === null || o.floorArea === undefined || o.floorArea === "" ? null : num(o.floorArea);
  if (floorArea !== null && (floorArea <= 0 || floorArea > 100_000)) errors.push("Floor area: enter m², or leave it blank.");
  const day = (v: unknown, label: string) => {
    const s = str(v);
    if (!s) return null;
    if (!isDay(s)) errors.push(`${label}: enter a date.`);
    return isDay(s) ? s : null;
  };
  const issued = day(o.issued, "Quote date");
  const expires = day(o.expires, "Valid until");
  if (issued && issued > today) errors.push("Quote date: can't be in the future.");
  if (issued && expires && expires < issued) errors.push("Valid until: can't be before the quote date.");
  const includes = Array.isArray(o.includes) ? INCLUDES.filter((k) => (o.includes as unknown[]).includes(k)) : [];

  let hazmat: Hazmat | null = null;
  if (scope === "demolition") {
    const h = isObj(o.hazmat) ? o.hazmat : {};
    if (h.mode === "included") hazmat = { mode: "included" };
    else if (h.mode === "allowance" || h.mode === "line") {
      const v = num(h.mode === "allowance" ? h.cost : h.amount);
      if (v === null || v <= 0 || v > MAX_AMOUNT) errors.push(h.mode === "allowance" ? "Hazmat allowance: enter its cost, ex GST." : "Hazmat line: enter its amount as written on the quote.");
      else hazmat = h.mode === "allowance" ? { mode: "allowance", cost: cents(v) } : { mode: "line", amount: cents(v) };
    } else errors.push("Hazmat: say whether the quote includes asbestos and hazardous materials.");
    if (amount === null) errors.push("Amount: a demolition quote needs its total.");
  }
  if (scope === "build" && amount === null) errors.push("Amount: a build quote needs its total.");

  let allowance: AllowanceDecision | null = null;
  if (scope === "allowance") {
    const a = isObj(o.allowance) ? o.allowance : {};
    const item = str(a.item);
    const choice = CHOICES.find((c) => c === a.choice);
    if (!CHECKLIST_ITEMS.includes(item)) errors.push("Allowance: choose the checklist item it's for.");
    if (!choice) errors.push("Allowance: choose what it does to the estimate.");
    const months = a.months === undefined || a.months === null || a.months === "" ? 0 : num(a.months);
    if (months === null || !Number.isInteger(months) || months < 0 || months > MAX_RISK_MONTHS) errors.push(`Months: whole months, 0 to ${MAX_RISK_MONTHS}.`);
    const phase = str(a.phase) || defaultPhase(item);
    if (!(RISK_PHASES as readonly string[]).includes(phase)) errors.push("Phase: Approval or Construction.");
    const note = str(a.note);
    if (note.length < ISSUE_NOTE_MIN || note.length > 500) errors.push("Note: say what the quote or report found (3 to 500 characters).");
    if (choice === "use" && amount === null) errors.push("Amount: to use its figure, enter the quote's amount.");
    if (choice === "use" && amount === 0 && !months) errors.push("Amount: an allowance needs a cost, months or both. Choose 'No longer needed' if nothing is.");
    allowance = { item, choice: choice ?? "stands", months: months ?? 0, phase, note };
  }
  return errors.length ? { ok: false, errors } : { ok: true, value: { scope, amount, gst, floorArea, issued, expires, includes, hazmat, allowance } };
}

/** The model's numbers the build lines use, resolved with defaults. */
export function buildBasis(bundle: SiteBundle): { gfa: number; buildRate: number; external: number; extras: number; prelims: number; hbcf: number; demo: number } | null {
  try {
    const c = getModule(devTypeOf(bundle) ?? "duplex").toCoreInputs(buildEngineRequest(bundle).inputs);
    return { gfa: c.dwellings * c.gfaEach, buildRate: c.buildRate, external: c.external, extras: c.extras, prelims: c.prelims, hbcf: c.hbcf, demo: c.demo };
  } catch {
    return null;
  }
}

/** What the model's build lines come to before demolition (ex GST): the figure a build quote replaces. */
export const buildLines = (b: { gfa: number; buildRate: number; external: number; extras: number; prelims: number }): number => (b.gfa * b.buildRate + b.external + b.extras) * (1 + b.prelims / 100);

const sameEntry = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function readApplied(json: Json | undefined): AppliedRecord | null {
  if (!isObj(json) || !isObj(json.before) || !isObj(json.wrote)) return null;
  const b = json.before as Record<string, unknown>;
  const w = json.wrote as Record<string, unknown>;
  return {
    before: { inputs: (isObj(b.inputs) ? b.inputs : {}) as AppliedRecord["before"]["inputs"], checks: (isObj(b.checks) ? b.checks : {}) as AppliedRecord["before"]["checks"] },
    wrote: { inputs: (isObj(w.inputs) ? w.inputs : {}) as AppliedRecord["wrote"]["inputs"], checks: (isObj(w.checks) ? w.checks : {}) as AppliedRecord["wrote"]["checks"] },
    by: str(json.by),
    at: str(json.at),
  };
}

export const appliedQuotes = (bundle: SiteBundle): QuoteRow[] => (bundle.quotes ?? []).filter((q) => q.status === "applied");

/** The applied quote this one would replace: the same scope, or the same allowance. */
export function replaces(bundle: SiteBundle, draft: Pick<QuoteDraft, "scope" | "allowance">): QuoteRow | null {
  return appliedQuotes(bundle).find((q) => (draft.scope === "allowance" ? q.allowance_item === draft.allowance?.item : q.scope === draft.scope)) ?? null;
}

export type QuotePlan = {
  inputs: Record<string, unknown>;
  checks: Record<string, unknown> | null;
  record: AppliedRecord;
  amountExGst: number | null;
  supersedes: QuoteRow | null;
  /** Shown beside the before and after; never block Apply. */
  notes: string[];
};

/**
 * Everything applying the quote writes. `before` starts from the values the
 * replaced quote found (when they haven't been changed since), so one Undo
 * always goes back to the site before any quote of this kind.
 */
export function planQuote(bundle: SiteBundle, draft: QuoteDraft, ctx: { userId: string; at: string }): { ok: true; plan: QuotePlan } | { ok: false; error: string } {
  const inputs: Record<string, number> = {};
  const checks: Record<string, ChecklistEntry> = {};
  const notes: string[] = [];
  const ex = draft.amount !== null && draft.gst ? exGst(draft.amount, draft.gst) : null;
  const current = readChecks(bundle.site.checks);

  if (draft.scope === "demolition") {
    const h = draft.hazmat!;
    const line = h.mode === "line" ? exGst(h.amount, draft.gst!) : 0;
    if (line > ex!) return { ok: false, error: "The hazmat line is more than the whole quote." };
    inputs.demo = cents(ex! - line);
    const was = current[HAZMAT_ITEM];
    const has = allowanceOf(HAZMAT_ITEM, was);
    if (h.mode === "allowance") {
      if (has) return { ok: false, error: `"${HAZMAT_ITEM}" already has an allowance. Change it on the checklist, or choose "included".` };
      checks[HAZMAT_ITEM] = { s: "Issue", sev: "allow", n: `Hazmat: not in the demolition quote. Allowed for until a hazmat survey or removal quote.${was?.n?.trim() ? ` ${was.n.trim()}` : ""}`, cost: h.cost, months: 0, phase: "construction" };
    } else if (h.mode === "line") {
      checks[HAZMAT_ITEM] = { s: "Issue", sev: "allow", n: `Hazmat: in the demolition quote (${dollars(line)} ex GST).${has ? ` Was ${dollars(has.cost)}.` : ""}`, cost: line, months: has?.months ?? 0, phase: has?.phase ?? "construction", firm: true };
    }
  } else if (draft.scope === "build") {
    const basis = buildBasis(bundle);
    if (!basis || basis.gfa <= 0) return { ok: false, error: "The floor area isn't set, so a rate can't be worked out. Set it on Product first." };
    const kept = { external: draft.includes.includes("external") ? 0 : basis.external, extras: draft.includes.includes("extras") ? 0 : basis.extras, prelims: draft.includes.includes("prelims") ? 0 : basis.prelims };
    const rate = (ex! / (1 + kept.prelims / 100) - kept.external - kept.extras) / basis.gfa;
    if (!(rate > 0)) return { ok: false, error: "The quote is less than the external works and extras left in the model. Tick what the quote includes." };
    inputs.buildRate = Math.round(rate * 10_000) / 10_000;
    for (const k of draft.includes) inputs[k] = 0;
    if (draft.floorArea && Math.abs(draft.floorArea - basis.gfa) / basis.gfa > AREA_TOLERANCE) {
      notes.push(`The quote is for ${draft.floorArea.toLocaleString("en-AU")} m²; the model has ${basis.gfa.toLocaleString("en-AU")} m². The total is used as quoted.`);
    }
    if (draft.includes.includes("hbcf")) notes.push("Home warranty goes to 0%, on the demolition too.");
  } else {
    const a = draft.allowance!;
    const was = current[a.item];
    const has = allowanceOf(a.item, was);
    if (a.choice === "use") checks[a.item] = { s: "Issue", sev: "allow", n: a.note, cost: ex!, months: a.months, phase: a.phase, firm: true };
    else if (a.choice === "stands") {
      if (!has) return { ok: false, error: `"${a.item}" has no complete allowance to confirm. Choose "Use this figure".` };
      checks[a.item] = { ...was!, n: `${has.note} ${a.note}`.trim(), firm: true };
    } else if (a.choice === "clear") checks[a.item] = { s: "Clear / complies", n: a.note };
    else checks[a.item] = { s: "Issue", sev: "stop", n: a.note };
  }

  const supersedes = replaces(bundle, draft);
  const old = supersedes ? readApplied(supersedes.applied) : null;
  const raw = rawInputs(bundle);
  const rawCheck = rawChecks(bundle);
  const before: AppliedRecord["before"] = { inputs: {}, checks: {} };
  for (const k of Object.keys(inputs)) {
    const untouched = old && k in old.wrote.inputs && raw[k] === old.wrote.inputs[k];
    before.inputs[k] = untouched ? (old.before.inputs[k] ?? null) : ((raw[k] as Json | undefined) ?? null);
  }
  for (const k of Object.keys(checks)) {
    const untouched = old && k in old.wrote.checks && sameEntry(rawCheck[k], old.wrote.checks[k]);
    before.checks[k] = untouched ? (old.before.checks[k] ?? null) : ((rawCheck[k] as ChecklistEntry | undefined) ?? null);
  }
  // Values the old quote wrote that this one doesn't: they go back too, unless changed since.
  const backIn: Record<string, unknown> = {};
  const backCheck: Record<string, unknown> = {};
  if (old) {
    for (const [k, w] of Object.entries(old.wrote.inputs)) if (!(k in inputs) && raw[k] === w) backIn[k] = old.before.inputs[k] ?? null;
    for (const [k, w] of Object.entries(old.wrote.checks)) if (!(k in checks) && sameEntry(rawCheck[k], w)) backCheck[k] = old.before.checks[k] ?? null;
  }
  const nextInputs = restore({ ...raw }, backIn);
  Object.assign(nextInputs, inputs);
  const changesChecks = Object.keys(checks).length || Object.keys(backCheck).length;
  const nextChecks = changesChecks ? Object.assign(restore({ ...rawCheck }, backCheck), checks) : null;
  return { ok: true, plan: { inputs: nextInputs, checks: nextChecks, record: { before, wrote: { inputs, checks }, by: ctx.userId, at: ctx.at }, amountExGst: ex, supersedes, notes } };
}

/** Puts values back; null means the key wasn't there. */
function restore(into: Record<string, unknown>, values: Record<string, unknown>): Record<string, unknown> {
  for (const [k, v] of Object.entries(values)) {
    if (v === null || v === undefined) delete into[k];
    else into[k] = v;
  }
  return into;
}

/** Undo: every value the quote wrote goes back, except those changed since (listed in `kept`). */
export function planUndoQuote(bundle: SiteBundle, quote: QuoteRow): { inputs: Record<string, unknown> | null; checks: Record<string, unknown> | null; kept: string[] } | null {
  const rec = readApplied(quote.applied);
  if (quote.status !== "applied" || !rec) return null;
  const raw = rawInputs(bundle);
  const rawCheck = rawChecks(bundle);
  const kept: string[] = [];
  const inBack: Record<string, unknown> = {};
  const checkBack: Record<string, unknown> = {};
  for (const [k, w] of Object.entries(rec.wrote.inputs)) {
    if (raw[k] === w) inBack[k] = rec.before.inputs[k] ?? null;
    else kept.push(k);
  }
  for (const [k, w] of Object.entries(rec.wrote.checks)) {
    if (sameEntry(rawCheck[k], w)) checkBack[k] = rec.before.checks[k] ?? null;
    else kept.push(k);
  }
  return {
    inputs: Object.keys(inBack).length ? restore({ ...raw }, inBack) : null,
    checks: Object.keys(checkBack).length ? restore({ ...rawCheck }, checkBack) : null,
    kept,
  };
}

export type QuoteFlag = { quoteId: string; kind: "expired" | "drift"; text: string; short: string };

const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export const quoteName = (q: Pick<QuoteRow, "scope" | "allowance_item">): string => (q.scope === "allowance" ? `Quote or report for "${q.allowance_item}"` : SCOPE_LABELS[q.scope]);

/**
 * Applied quotes that need another look: expired (still used, flagged: owner's
 * decision 4), or no longer matching the model because the floor area,
 * product or rate changed since.
 */
export function quoteFlags(bundle: SiteBundle, today: string = sydneyDay(new Date())): QuoteFlag[] {
  const out: QuoteFlag[] = [];
  const raw = rawInputs(bundle);
  const basis = buildBasis(bundle);
  for (const q of appliedQuotes(bundle)) {
    const name = quoteName(q);
    if (q.expires_on && q.expires_on < today) out.push({ quoteId: q.id, kind: "expired", text: `${name}: expired on ${dayLabel(q.expires_on)}. It's still used: get it renewed`, short: `${name} — expired` });
    const rec = readApplied(q.applied);
    if (!rec || q.amount_ex_gst === null) continue;
    if (q.scope === "build" && basis) {
      const now = buildLines(basis);
      if (Math.abs(now - q.amount_ex_gst) >= DRIFT) out.push({ quoteId: q.id, kind: "drift", text: `Build quote: ${dollars(q.amount_ex_gst)} ex GST, but the model's build lines now give ${dollars(now)} (floor area, product or rates changed since)`, short: "Build quote — model no longer matches" });
    }
    if (q.scope === "demolition" && typeof rec.wrote.inputs.demo === "number" && raw.demo !== rec.wrote.inputs.demo) {
      out.push({ quoteId: q.id, kind: "drift", text: `Demolition quote: the model now has ${dollars(Number(buildBasis(bundle)?.demo ?? raw.demo))}, not the quote's ${dollars(rec.wrote.inputs.demo)}`, short: "Demolition quote — model no longer matches" });
    }
  }
  return out;
}

/** One line for a quote in a list. */
export function quoteLine(q: QuoteRow): string {
  const amount = q.amount_ex_gst !== null ? `${dollars(q.amount_ex_gst)} ex GST` : "no amount";
  const when = q.issued_on ? `, dated ${dayLabel(q.issued_on)}` : "";
  const until = q.expires_on ? `, valid until ${dayLabel(q.expires_on)}` : "";
  return `${quoteName(q)}: ${amount}${when}${until}`;
}

/** Text lists stored with a quote (lines, inclusions, exclusions). */
export function textList(json: Json | undefined): string[] {
  return Array.isArray(json) ? json.flatMap((v) => (typeof v === "string" ? [v] : isObj(v) && typeof v.label === "string" ? [`${v.label}${typeof v.amount === "number" ? `: ${dollars(v.amount)}` : ""}`] : [])) : [];
}
