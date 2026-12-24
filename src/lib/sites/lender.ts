/**
 * A lender's term sheet in the finance model (Package C2a). Pure, tested.
 *
 * The engine's debt is a share of the costs before finance (`lvr`), with one
 * fee input (`estab`, % of the debt). A lender's limits are on other bases:
 *   LCR  a % of total costs, usually with interest and fees (`lcr_basis`)
 *   LVR  a % of the end value, the gross realisation (`lvr_basis`)
 *   limit  the facility's dollar limit
 * and the loan they cap includes the interest and fees added to it. So the
 * share written is the largest (to 0.1%) whose loan, with interest and fees,
 * fits every limit given; the review names the one that binds.
 *
 * Fees become dollars (establishment and line fees on the facility limit,
 * the line fee per year of the programme, plus fixed fees), written as one
 * % of the debt. Nothing about the engine changes.
 */
import { calc } from "../engine/core/calc.ts";
import { withRisk } from "../engine/core/risk.ts";
import { getModule } from "../engine/index.ts";
import { sydneyDay } from "../rules/label.ts";
import { isDay } from "./contributions.ts";
import { devTypeOf } from "./dev-types.ts";
import { buildEngineRequest } from "./engine-request.ts";
import { readApplied, type AppliedRecord } from "./quotes.ts";
import type { Json, SiteBundle, TermsRow } from "./types.ts";

export const LCR_BASES = ["incl_finance", "excl_finance"] as const;
export const LVR_BASES = ["grv_inc_gst", "grv_ex_gst"] as const;
export type LcrBasis = (typeof LCR_BASES)[number];
export type LvrBasis = (typeof LVR_BASES)[number];
export const LCR_LABELS: Record<LcrBasis, string> = { incl_finance: "of total costs including interest and fees", excl_finance: "of costs before interest and fees" };
export const LVR_LABELS: Record<LvrBasis, string> = { grv_inc_gst: "of the end value (sales with GST)", grv_ex_gst: "of the end value less GST" };

export type Fee = { label: string; amount: number | null; percent: number | null };
export type TermsDraft = {
  lender: string | null;
  limit: number | null;
  lcr: number | null;
  lcrBasis: LcrBasis | null;
  lvr: number | null;
  lvrBasis: LvrBasis | null;
  rate: number | null;
  estabPct: number | null;
  linePct: number | null;
  fees: Fee[];
  term: number | null;
  presales: string | null;
  equity: string | null;
  conditions: string[];
  issued: string | null;
  expires: string | null;
};

export type Binding = "lcr" | "lvr" | "limit";
export const BINDING_TEXT: Record<Binding, string> = { lcr: "the loan-to-cost ratio", lvr: "the loan-to-value ratio", limit: "the facility limit" };

export type Solved = {
  /** Debt share of the costs before finance (%), to 0.1. */
  share: number;
  /** All fees as a % of the debt. */
  estab: number;
  rate: number;
  fees: number;
  binding: Binding;
  loan: number;
  caps: Partial<Record<Binding, number>>;
  equity: number;
  months: number;
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const dollars = (n: number) => `$${Math.round(n).toLocaleString("en-AU")}`;
const rawInputs = (b: SiteBundle): Record<string, unknown> => (isObj(b.scenario?.inputs) ? (b.scenario.inputs as Record<string, unknown>) : {});

/** Strips an individual's contact details from free text; a business name stays (owner's decision 3). */
export function noContacts(v: unknown, max: number): string {
  return str(v)
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[removed]")
    .replace(/(?:\+61[\s-]?|\(0\d\)[\s-]?|\b0)\d(?:[\s-]?\d){7,8}\b/g, "[removed]")
    .replace(/\b(?:Mr|Mrs|Ms|Miss|Dr)\.?\s+[A-Z][\w'-]*(?:\s+[A-Z][\w'-]*){0,3}/g, "[removed]")
    .replace(/\b(?:BSB|account(?: number| no\.?)?)\b[\s:#]*[\d\s-]{6,}/gi, "[removed]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; errors: string[] };

export function parseTerms(raw: unknown, today: string = sydneyDay(new Date())): Parsed<TermsDraft> {
  const o = isObj(raw) ? raw : {};
  const errors: string[] = [];
  const opt = (v: unknown, label: string, max: number, min = 0): number | null => {
    if (v === null || v === undefined || v === "") return null;
    const n = num(v);
    if (n === null || n < min || n > max) {
      errors.push(`${label}: enter a number from ${min} to ${max.toLocaleString("en-AU")}, or leave it blank.`);
      return null;
    }
    return n;
  };
  const limit = opt(o.limit, "Facility limit", 500_000_000);
  const lcr = opt(o.lcr, "Loan to cost", 100);
  const lvr = opt(o.lvr, "Loan to value", 100);
  const rate = opt(o.rate, "Interest rate", 30);
  const estabPct = opt(o.estabPct, "Establishment fee", 10);
  const linePct = opt(o.linePct, "Line fee", 10);
  const term = opt(o.term, "Term", 120, 1);
  if (term !== null && !Number.isInteger(term)) errors.push("Term: whole months.");
  const lcrBasis = LCR_BASES.find((b) => b === o.lcrBasis) ?? null;
  const lvrBasis = LVR_BASES.find((b) => b === o.lvrBasis) ?? null;
  if (lcr !== null && !lcrBasis) errors.push("Loan to cost: say whether it includes interest and fees.");
  if (lvr !== null && !lvrBasis) errors.push("Loan to value: say whether the end value includes GST.");
  if (rate === null) errors.push("Interest rate: enter the all-in rate. A margin over a benchmark (e.g. BBSY + 4%) needs the benchmark added.");
  if (limit === null && lcr === null && lvr === null) errors.push("Enter at least one limit: facility limit, loan to cost or loan to value.");
  const fees: Fee[] = [];
  for (const [n, f] of (Array.isArray(o.fees) ? o.fees : []).slice(0, 10).entries()) {
    const label = noContacts(isObj(f) ? f.label : "", 80);
    const amount = isObj(f) ? opt(f.amount, `Fee ${n + 1} amount`, 5_000_000) : null;
    const percent = isObj(f) ? opt(f.percent, `Fee ${n + 1} %`, 10) : null;
    if (!label || (amount === null) === (percent === null)) errors.push(`Fee ${n + 1}: a name, and either an amount or a % of the facility.`);
    else fees.push({ label, amount, percent });
  }
  const day = (v: unknown, label: string) => {
    const s = str(v);
    if (s && !isDay(s)) errors.push(`${label}: enter a date.`);
    return isDay(s) ? s : null;
  };
  const issued = day(o.issued, "Date");
  const expires = day(o.expires, "Valid until");
  if (issued && issued > today) errors.push("Date: can't be in the future.");
  const conditions = (Array.isArray(o.conditions) ? o.conditions : []).map((c) => noContacts(c, 300)).filter(Boolean).slice(0, 20);
  const text = (v: unknown) => noContacts(v, 300) || null;
  return errors.length
    ? { ok: false, errors }
    : { ok: true, value: { lender: noContacts(o.lender, 120) || null, limit, lcr, lcrBasis, lvr, lvrBasis, rate, estabPct, linePct, fees, term, presales: text(o.presales), equity: text(o.equity), conditions, issued, expires } };
}

export function draftOf(t: TermsRow): TermsDraft {
  const fees = Array.isArray(t.fees) ? (t.fees as unknown[]).flatMap((f) => (isObj(f) && typeof f.label === "string" ? [{ label: f.label, amount: num(f.amount), percent: num(f.percent) }] : [])) : [];
  return {
    lender: t.lender, limit: t.facility_limit, lcr: t.lcr_pct, lcrBasis: t.lcr_basis, lvr: t.lvr_pct, lvrBasis: t.lvr_basis, rate: t.interest_rate_pct, estabPct: t.establishment_fee_pct, linePct: t.line_fee_pct,
    fees, term: t.term_months, presales: t.presales_required, equity: t.equity_required, conditions: Array.isArray(t.conditions) ? (t.conditions as unknown[]).filter((c): c is string => typeof c === "string") : [], issued: t.issued_on, expires: t.expires_on,
  };
}

/** The columns a draft is stored in. */
export function termsColumns(d: TermsDraft): Record<string, unknown> {
  return {
    lender: d.lender, facility_limit: d.limit, lcr_pct: d.lcr, lcr_basis: d.lcrBasis, lvr_pct: d.lvr, lvr_basis: d.lvrBasis, interest_rate_pct: d.rate, establishment_fee_pct: d.estabPct, line_fee_pct: d.linePct,
    fees: d.fees, term_months: d.term, presales_required: d.presales, equity_required: d.equity, conditions: d.conditions, issued_on: d.issued, expires_on: d.expires,
  };
}

/** The lender's fees in dollars, for a debt and a programme. */
export function feesDollars(d: TermsDraft, debt: number, months: number): number {
  const base = d.limit ?? debt;
  const pct = (d.estabPct ?? 0) + ((d.linePct ?? 0) * months) / 12 + d.fees.reduce((t, f) => t + (f.percent ?? 0), 0);
  return (base * pct) / 100 + d.fees.reduce((t, f) => t + (f.amount ?? 0), 0);
}

type Run = { debt: number; loan: number; caps: Partial<Record<Binding, number>>; fees: number; estab: number; equity: number; months: number };

/** The core inputs as the feasibility uses them, or null when they're incomplete. */
export function coreOf(bundle: SiteBundle) {
  try {
    const req = buildEngineRequest(bundle);
    return withRisk(getModule(devTypeOf(bundle) ?? "duplex").toCoreInputs(req.inputs), req.checks);
  } catch {
    return null;
  }
}

function runAt(core: NonNullable<ReturnType<typeof coreOf>>, d: TermsDraft, share: number): Run {
  const probe = calc({ ...core, lvr: share, rate: d.rate!, estab: 0 });
  const debt = probe.debt;
  const fees = feesDollars(d, debt, probe.months);
  const estab = debt > 0 ? (fees / debt) * 100 : 0;
  const r = calc({ ...core, lvr: share, rate: d.rate!, estab });
  const loan = r.debt + r.interest + r.fees;
  const caps: Run["caps"] = {};
  if (d.limit !== null) caps.limit = d.limit;
  if (d.lcr !== null) caps.lcr = (d.lcr / 100) * (d.lcrBasis === "excl_finance" ? r.preFinanceCost : r.totalDevelopmentCost);
  if (d.lvr !== null) caps.lvr = (d.lvr / 100) * (d.lvrBasis === "grv_ex_gst" ? r.grossRevenue - r.gstMarginScheme : r.grossRevenue);
  return { debt, loan, caps, fees: r.fees, estab, equity: r.equity, months: r.months };
}

const fits = (r: Run) => Object.values(r.caps).every((c) => r.loan <= c! + 0.005);

/** The largest debt share whose loan fits every limit. Null when the feasibility isn't complete, or nothing fits. */
export function solveTerms(bundle: SiteBundle, d: TermsDraft): { ok: true; solved: Solved } | { ok: false; error: string } {
  const core = coreOf(bundle);
  if (!core) return { ok: false, error: "The feasibility isn't complete yet, so the loan can't be worked out." };
  if (d.rate === null) return { ok: false, error: "Enter the interest rate." };
  let lo = 1; // tenths of a percent
  let hi = 1000;
  if (!fits(runAt(core, d, 0.1))) return { ok: false, error: "The fees alone use up the limit: check the figures." };
  if (fits(runAt(core, d, 100))) lo = hi;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (fits(runAt(core, d, mid / 10))) lo = mid;
    else hi = mid;
  }
  const share = lo / 10;
  const r = runAt(core, d, share);
  const above = lo < 1000 ? runAt(core, d, (lo + 1) / 10) : null;
  const binding = (Object.entries(above?.caps ?? r.caps) as [Binding, number][])
    .map(([k, c]) => [k, (above ?? r).loan - c] as const)
    .sort((a, b) => b[1] - a[1])[0][0];
  return { ok: true, solved: { share, estab: Math.round(r.estab * 10_000) / 10_000, rate: d.rate, fees: r.fees, binding, loan: r.loan, caps: r.caps, equity: r.equity, months: r.months } };
}

/** What applying writes to the inputs, and the record for Undo. */
export function planTerms(bundle: SiteBundle, solved: Solved, ctx: { userId: string; at: string }): { inputs: Record<string, unknown>; record: AppliedRecord } {
  const raw = rawInputs(bundle);
  const current = (bundle.lenderTerms ?? []).find((t) => t.id === bundle.scenario?.lender_terms_id);
  const old = current ? readApplied(current.applied) : null;
  const wrote = { lvr: solved.share, rate: solved.rate, estab: solved.estab };
  const before: Record<string, Json | null> = {};
  for (const k of Object.keys(wrote)) {
    const untouched = old && k in old.wrote.inputs && raw[k] === old.wrote.inputs[k];
    before[k] = untouched ? (old.before.inputs[k] ?? null) : ((raw[k] as Json | undefined) ?? null);
  }
  return { inputs: { ...raw, ...wrote }, record: { before: { inputs: before, checks: {} }, wrote: { inputs: wrote, checks: {} }, by: ctx.userId, at: ctx.at, previous: current && old ? current.id : null } };
}

/**
 * Undo steps back one change: to the terms these replaced, if still on file,
 * else to the finance defaults. Inputs changed since stay (`kept`).
 */
export function planUndoTerms(bundle: SiteBundle, terms: TermsRow): { inputs: Record<string, unknown>; kept: string[]; restores: TermsRow | null } | null {
  const rec = readApplied(terms.applied);
  if (!rec || bundle.scenario?.lender_terms_id !== terms.id) return null;
  const restores = (rec.previous && (bundle.lenderTerms ?? []).find((t) => t.id === rec.previous && readApplied(t.applied))) || null;
  const prev = restores ? readApplied(restores.applied) : null;
  const raw = { ...rawInputs(bundle) };
  const kept: string[] = [];
  for (const [k, w] of Object.entries(rec.wrote.inputs)) {
    if (raw[k] !== w) {
      kept.push(k);
      continue;
    }
    const b = prev && k in prev.wrote.inputs ? prev.wrote.inputs[k] : rec.before.inputs[k];
    if (b === null || b === undefined) delete raw[k];
    else raw[k] = b;
  }
  return { inputs: raw, kept, restores };
}

const pctText = (v: number | null) => (v === null ? "none" : `${v}%`);
const moneyText = (v: number | null) => (v === null ? "none" : dollars(v));

/** What an amend changed, against the terms it replaces. */
export function termsChanges(prev: TermsDraft, next: TermsDraft): string[] {
  const out: string[] = [];
  const row = (label: string, a: string, b: string) => a !== b && out.push(`${label} ${a} → ${b}`);
  row("Lender", prev.lender ?? "none", next.lender ?? "none");
  row("Limit", moneyText(prev.limit), moneyText(next.limit));
  row("Loan to cost", `${pctText(prev.lcr)}${prev.lcrBasis ? ` (${LCR_LABELS[prev.lcrBasis]})` : ""}`, `${pctText(next.lcr)}${next.lcrBasis ? ` (${LCR_LABELS[next.lcrBasis]})` : ""}`);
  row("Loan to value", `${pctText(prev.lvr)}${prev.lvrBasis ? ` (${LVR_LABELS[prev.lvrBasis]})` : ""}`, `${pctText(next.lvr)}${next.lvrBasis ? ` (${LVR_LABELS[next.lvrBasis]})` : ""}`);
  row("Rate", pctText(prev.rate), pctText(next.rate));
  row("Establishment fee", pctText(prev.estabPct), pctText(next.estabPct));
  row("Line fee", pctText(prev.linePct), pctText(next.linePct));
  row("Term", prev.term === null ? "none" : `${prev.term} months`, next.term === null ? "none" : `${next.term} months`);
  if (JSON.stringify(prev.fees) !== JSON.stringify(next.fees)) out.push("Other fees changed");
  row("Valid until", prev.expires ?? "none", next.expires ?? "none");
  row("Dated", prev.issued ?? "none", next.issued ?? "none");
  return out.length ? out : ["No change to the figures"];
}

export const appliedTerms = (bundle: SiteBundle): TermsRow | null => (bundle.lenderTerms ?? []).find((t) => t.id === bundle.scenario?.lender_terms_id && readApplied(t.applied)) ?? null;

/** How far the loan at a purchase price is over the lender's tightest limit (0 when it fits, or no terms are applied): the extra equity needed there (C3). */
export function overLimitAt(bundle: SiteBundle, core: NonNullable<ReturnType<typeof coreOf>>, purchase: number): number {
  const t = appliedTerms(bundle);
  if (!t) return 0;
  const at = purchase === core.purchase ? core : { ...core, purchase, dutyOverride: 0 };
  const r = calc(at);
  const { caps } = runAt(at, { ...draftOf(t), rate: core.rate }, core.lvr);
  const over = Math.max(0, ...Object.values(caps).map((c) => r.debt + r.interest + r.fees - c!));
  return over >= OVER_LIMIT ? over : 0;
}

export type TermsFlag = { kind: "expired" | "term" | "limit"; text: string; short: string };
/** A loan this far over a limit is flagged (A$). */
export const OVER_LIMIT = 1000;

const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** The applied term sheet's problems now: expired, a programme past its term, or a loan over a limit after costs moved. */
export function termsFlags(bundle: SiteBundle, today: string = sydneyDay(new Date())): TermsFlag[] {
  const t = appliedTerms(bundle);
  if (!t) return [];
  const out: TermsFlag[] = [];
  if (t.expires_on && t.expires_on < today) out.push({ kind: "expired", text: `Lender terms: expired on ${dayLabel(t.expires_on)}. Still used: get them renewed`, short: "Lender terms — expired" });
  const core = coreOf(bundle);
  if (!core) return out;
  const d = draftOf(t);
  const raw = rawInputs(bundle);
  const share = num(raw.lvr) ?? core.lvr;
  const r = calc(core);
  if (t.term_months !== null && r.months > t.term_months) out.push({ kind: "term", text: `Lender terms: the programme is ${r.months} months, past the loan's ${t.term_months}-month term`, short: "Lender terms — programme longer than the term" });
  const now = { loan: r.debt + r.interest + r.fees, caps: runAt(core, { ...d, rate: core.rate }, share).caps };
  const over = (Object.entries(now.caps) as [Binding, number][]).find(([, c]) => now.loan - c >= OVER_LIMIT);
  if (over) out.push({ kind: "limit", text: `Lender terms: the loan is now ${dollars(now.loan)}, over ${BINDING_TEXT[over[0]]} (${dollars(over[1])}). Apply the terms again`, short: "Lender terms — loan over a limit" });
  return out;
}
