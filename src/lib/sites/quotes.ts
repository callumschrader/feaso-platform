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
import {
  CHECKLIST_ITEMS,
  type ChecklistEntry,
} from "../engine/core/checklist.ts";
import {
  allowanceOf,
  defaultPhase,
  ISSUE_NOTE_MIN,
  MAX_RISK_MONTHS,
  PHASE_LABELS,
  RISK_PHASES,
  type RiskPhase,
} from "../engine/core/risk.ts";
import { getModule } from "../engine/index.ts";
import { sydneyDay } from "../rules/label.ts";
import { isDay } from "./contributions.ts";
import { devTypeOf } from "./dev-types.ts";
import { buildEngineRequest, readChecks } from "./engine-request.ts";
import type { Json, QuoteRow, SiteBundle } from "./types.ts";

export const SCOPES = ["demolition", "build", "allowance"] as const;
export type Scope = (typeof SCOPES)[number];
export const SCOPE_LABELS: Record<Scope, string> = {
  demolition: "Demolition quote",
  build: "Build quote",
  allowance: "Quote or report for an allowance",
};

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

/** An allowance's phase and time default to construction and none. */
export type Hazmat =
  | { mode: "included" }
  | { mode: "allowance"; cost: number; phase?: RiskPhase; months?: number }
  | { mode: "line"; amount: number };
export type AllowanceDecision = {
  item: string;
  choice: Choice;
  months: number;
  phase: string;
  note: string;
};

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
  before: {
    inputs: Record<string, Json | null>;
    checks: Record<string, ChecklistEntry | null>;
  };
  wrote: {
    inputs: Record<string, number>;
    checks: Record<string, ChecklistEntry>;
  };
  by: string;
  at: string;
  /** The version this one replaced (an amend, or a new quote of the same kind): Undo steps back to it. */
  previous?: string | null;
  /** Changed by hand after a document was read: the figures no longer match it exactly. */
  edited?: boolean;
  /** What this version changed, in a few words each. */
  changes?: string[];
};

/** One version in an item's history, newest first. */
export type Version = {
  id: string;
  by: string;
  at: string;
  changes: string[];
  edited: boolean;
};

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const cents = (n: number) => Math.round(n * 100) / 100;
const dollars = (n: number) => `$${Math.round(n).toLocaleString("en-AU")}`;
const rawInputs = (b: SiteBundle): Record<string, unknown> =>
  isObj(b.scenario?.inputs)
    ? (b.scenario.inputs as Record<string, unknown>)
    : {};
const rawChecks = (b: SiteBundle): Record<string, unknown> =>
  isObj(b.site.checks) ? (b.site.checks as Record<string, unknown>) : {};

/** The amount the feasibility uses: ex GST, to the cent. */
export const exGst = (amount: number, gst: "ex" | "inc"): number =>
  cents(gst === "inc" ? amount / (1 + GST) : amount);

export type Parsed<T> =
  { ok: true; value: T } | { ok: false; errors: string[] };

export function parseDraft(
  raw: unknown,
  today: string = sydneyDay(new Date()),
): Parsed<QuoteDraft> {
  const o = isObj(raw) ? raw : {};
  const errors: string[] = [];
  const scope = SCOPES.find((s) => s === o.scope);
  if (!scope) return { ok: false, errors: ["Choose what the quote is for."] };
  const amount =
    o.amount === null || o.amount === undefined ? null : num(o.amount);
  if (amount === null && (o.amount ?? null) !== null)
    errors.push("Amount: enter a number.");
  if (amount !== null && (amount < 0 || amount > MAX_AMOUNT))
    errors.push(`Amount: up to ${dollars(MAX_AMOUNT)}.`);
  const gst = o.gst === "ex" || o.gst === "inc" ? o.gst : null;
  if (amount !== null && !gst)
    errors.push(
      "GST: say whether the amount includes GST. The quote doesn't say, so check with whoever gave it.",
    );
  const floorArea =
    o.floorArea === null || o.floorArea === undefined || o.floorArea === ""
      ? null
      : num(o.floorArea);
  if (floorArea !== null && (floorArea <= 0 || floorArea > 100_000))
    errors.push("Floor area: enter m², or leave it blank.");
  const day = (v: unknown, label: string) => {
    const s = str(v);
    if (!s) return null;
    if (!isDay(s)) errors.push(`${label}: enter a date.`);
    return isDay(s) ? s : null;
  };
  const issued = day(o.issued, "Quote date");
  const expires = day(o.expires, "Valid until");
  if (issued && issued > today)
    errors.push("Quote date: can't be in the future.");
  if (issued && expires && expires < issued)
    errors.push("Valid until: can't be before the quote date.");
  const includes = Array.isArray(o.includes)
    ? INCLUDES.filter((k) => (o.includes as unknown[]).includes(k))
    : [];

  let hazmat: Hazmat | null = null;
  if (scope === "demolition") {
    const h = isObj(o.hazmat) ? o.hazmat : {};
    if (h.mode === "included") hazmat = { mode: "included" };
    else if (h.mode === "allowance" || h.mode === "line") {
      const v = num(h.mode === "allowance" ? h.cost : h.amount);
      if (v === null || v <= 0 || v > MAX_AMOUNT)
        errors.push(
          h.mode === "allowance"
            ? "Hazmat allowance: enter its cost, ex GST."
            : "Hazmat line: enter its amount as written on the quote.",
        );
      else if (h.mode === "line") hazmat = { mode: "line", amount: cents(v) };
      else {
        const phase =
          h.phase === undefined || h.phase === null || h.phase === ""
            ? "construction"
            : RISK_PHASES.find((x) => x === h.phase);
        const m =
          h.months === undefined || h.months === null || h.months === ""
            ? 0
            : num(h.months);
        if (!phase) errors.push("Hazmat allowance: choose its phase.");
        else if (
          m === null ||
          !Number.isInteger(m) ||
          m < 0 ||
          m > MAX_RISK_MONTHS
        )
          errors.push(
            `Hazmat allowance: time is whole months, 0 to ${MAX_RISK_MONTHS}.`,
          );
        else hazmat = { mode: "allowance", cost: cents(v), phase, months: m };
      }
    } else
      errors.push(
        "Hazmat: say whether the quote includes asbestos and hazardous materials.",
      );
    if (amount === null)
      errors.push("Amount: a demolition quote needs its total.");
  }
  if (scope === "build" && amount === null)
    errors.push("Amount: a build quote needs its total.");

  let allowance: AllowanceDecision | null = null;
  if (scope === "allowance") {
    const a = isObj(o.allowance) ? o.allowance : {};
    const item = str(a.item);
    const choice = CHOICES.find((c) => c === a.choice);
    if (!CHECKLIST_ITEMS.includes(item))
      errors.push("Allowance: choose the checklist item it's for.");
    if (!choice) errors.push("Allowance: choose what it does to the estimate.");
    const months =
      a.months === undefined || a.months === null || a.months === ""
        ? 0
        : num(a.months);
    if (
      months === null ||
      !Number.isInteger(months) ||
      months < 0 ||
      months > MAX_RISK_MONTHS
    )
      errors.push(`Months: whole months, 0 to ${MAX_RISK_MONTHS}.`);
    const phase = str(a.phase) || defaultPhase(item);
    if (!(RISK_PHASES as readonly string[]).includes(phase))
      errors.push("Phase: Approval or Construction.");
    const note = str(a.note);
    if (note.length < ISSUE_NOTE_MIN || note.length > 500)
      errors.push(
        "Note: say what the quote or report found (3 to 500 characters).",
      );
    if (choice === "use" && amount === null)
      errors.push("Amount: to use its figure, enter the quote's amount.");
    if (choice === "use" && amount === 0 && !months)
      errors.push(
        "Amount: an allowance needs a cost, months or both. Choose 'No longer needed' if nothing is.",
      );
    allowance = {
      item,
      choice: choice ?? "stands",
      months: months ?? 0,
      phase,
      note,
    };
  }
  return errors.length
    ? { ok: false, errors }
    : {
        ok: true,
        value: {
          scope,
          amount,
          gst,
          floorArea,
          issued,
          expires,
          includes,
          hazmat,
          allowance,
        },
      };
}

/** The model's numbers the build lines use, resolved with defaults. */
export function buildBasis(bundle: SiteBundle): {
  gfa: number;
  buildRate: number;
  external: number;
  extras: number;
  prelims: number;
  hbcf: number;
  demo: number;
} | null {
  try {
    const c = getModule(devTypeOf(bundle) ?? "duplex").toCoreInputs(
      buildEngineRequest(bundle).inputs,
    );
    return {
      gfa: c.dwellings * c.gfaEach,
      buildRate: c.buildRate,
      external: c.external,
      extras: c.extras,
      prelims: c.prelims,
      hbcf: c.hbcf,
      demo: c.demo,
    };
  } catch {
    return null;
  }
}

/** What the model's build lines come to before demolition (ex GST): the figure a build quote replaces. */
export const buildLines = (b: {
  gfa: number;
  buildRate: number;
  external: number;
  extras: number;
  prelims: number;
}): number =>
  (b.gfa * b.buildRate + b.external + b.extras) * (1 + b.prelims / 100);

const sameEntry = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function readApplied(json: Json | undefined): AppliedRecord | null {
  if (!isObj(json) || !isObj(json.before) || !isObj(json.wrote)) return null;
  const b = json.before as Record<string, unknown>;
  const w = json.wrote as Record<string, unknown>;
  return {
    before: {
      inputs: (isObj(b.inputs)
        ? b.inputs
        : {}) as AppliedRecord["before"]["inputs"],
      checks: (isObj(b.checks)
        ? b.checks
        : {}) as AppliedRecord["before"]["checks"],
    },
    wrote: {
      inputs: (isObj(w.inputs)
        ? w.inputs
        : {}) as AppliedRecord["wrote"]["inputs"],
      checks: (isObj(w.checks)
        ? w.checks
        : {}) as AppliedRecord["wrote"]["checks"],
    },
    by: str(json.by),
    at: str(json.at),
    previous: typeof json.previous === "string" ? json.previous : null,
    edited: json.edited === true,
    changes: Array.isArray(json.changes)
      ? json.changes.filter((c): c is string => typeof c === "string")
      : [],
  };
}

/** The record as stored: optional keys only when set, so a first apply reads as before. */
export function recordJson(r: AppliedRecord): AppliedRecord {
  const { previous, edited, changes, ...rest } = r;
  return {
    ...rest,
    ...(previous ? { previous } : {}),
    ...(edited ? { edited } : {}),
    ...(changes?.length ? { changes } : {}),
  };
}

/** An item's versions, newest first, by following `previous` (at most 20). */
export function versionsOf<T extends { id: string; applied: Json | null }>(
  rows: readonly T[],
  from: T,
): Version[] {
  const out: Version[] = [];
  const seen = new Set<string>();
  for (
    let row: T | undefined = from;
    row && !seen.has(row.id) && out.length < 20;
  ) {
    seen.add(row.id);
    const rec = readApplied(row.applied ?? undefined);
    if (!rec) break;
    out.push({
      id: row.id,
      by: rec.by,
      at: rec.at,
      changes: rec.changes ?? [],
      edited: !!rec.edited,
    });
    row = rec.previous ? rows.find((r) => r.id === rec.previous) : undefined;
  }
  return out;
}

export const appliedQuotes = (bundle: SiteBundle): QuoteRow[] =>
  (bundle.quotes ?? []).filter((q) => q.status === "applied");

/** The applied quote this one would replace: the same scope, or the same allowance. */
export function replaces(
  bundle: SiteBundle,
  draft: Pick<QuoteDraft, "scope" | "allowance">,
): QuoteRow | null {
  return (
    appliedQuotes(bundle).find((q) =>
      draft.scope === "allowance"
        ? q.allowance_item === draft.allowance?.item
        : q.scope === draft.scope,
    ) ?? null
  );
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
export function planQuote(
  bundle: SiteBundle,
  draft: QuoteDraft,
  ctx: { userId: string; at: string },
): { ok: true; plan: QuotePlan } | { ok: false; error: string } {
  const inputs: Record<string, number> = {};
  const checks: Record<string, ChecklistEntry> = {};
  const notes: string[] = [];
  const ex =
    draft.amount !== null && draft.gst ? exGst(draft.amount, draft.gst) : null;
  const current = readChecks(bundle.site.checks);
  const supersedes = replaces(bundle, draft);
  const old = supersedes ? readApplied(supersedes.applied) : null;
  /** An entry the replaced quote wrote and nobody has changed since. */
  const ours = (item: string) =>
    !!old &&
    item in old.wrote.checks &&
    sameEntry(rawChecks(bundle)[item], old.wrote.checks[item]);

  if (draft.scope === "demolition") {
    const h = draft.hazmat!;
    const line = h.mode === "line" ? exGst(h.amount, draft.gst!) : 0;
    if (line > ex!)
      return {
        ok: false,
        error: "The hazmat line is more than the whole quote.",
      };
    inputs.demo = cents(ex! - line);
    const was = current[HAZMAT_ITEM];
    const has = allowanceOf(HAZMAT_ITEM, was);
    if (h.mode === "allowance") {
      if (has && !ours(HAZMAT_ITEM))
        return {
          ok: false,
          error: `"${HAZMAT_ITEM}" already has an allowance. Change it on the checklist, or choose "included".`,
        };
      // On an amend the note is the one this quote wrote, not wrapped again.
      const note = ours(HAZMAT_ITEM)
        ? (old!.wrote.checks[HAZMAT_ITEM]?.n ?? "")
        : `Hazmat: not in the demolition quote. Allowed for until a hazmat survey or removal quote.${was?.n?.trim() ? ` ${was.n.trim()}` : ""}`;
      checks[HAZMAT_ITEM] = {
        s: "Issue",
        sev: "allow",
        n: note,
        cost: h.cost,
        months: h.months ?? 0,
        phase: h.phase ?? "construction",
      };
    } else if (h.mode === "line") {
      checks[HAZMAT_ITEM] = {
        s: "Issue",
        sev: "allow",
        n: `Hazmat: in the demolition quote (${dollars(line)} ex GST).${has ? ` Was ${dollars(has.cost)}.` : ""}`,
        cost: line,
        months: has?.months ?? 0,
        phase: has?.phase ?? "construction",
        firm: true,
      };
    }
  } else if (draft.scope === "build") {
    const basis = buildBasis(bundle);
    if (!basis || basis.gfa <= 0)
      return {
        ok: false,
        error:
          "The floor area isn't set, so a rate can't be worked out. Set it on Product first.",
      };
    const kept = {
      external: draft.includes.includes("external") ? 0 : basis.external,
      extras: draft.includes.includes("extras") ? 0 : basis.extras,
      prelims: draft.includes.includes("prelims") ? 0 : basis.prelims,
    };
    const rate =
      (ex! / (1 + kept.prelims / 100) - kept.external - kept.extras) /
      basis.gfa;
    if (!(rate > 0))
      return {
        ok: false,
        error:
          "The quote is less than the external works and extras left in the model. Tick what the quote includes.",
      };
    inputs.buildRate = Math.round(rate * 10_000) / 10_000;
    for (const k of draft.includes) inputs[k] = 0;
    if (
      draft.floorArea &&
      Math.abs(draft.floorArea - basis.gfa) / basis.gfa > AREA_TOLERANCE
    ) {
      notes.push(
        `The quote is for ${draft.floorArea.toLocaleString("en-AU")} m²; the model has ${basis.gfa.toLocaleString("en-AU")} m². The total is used as quoted.`,
      );
    }
    if (draft.includes.includes("hbcf"))
      notes.push("Home warranty goes to 0%, on the demolition too.");
  } else {
    const a = draft.allowance!;
    const was = current[a.item];
    const has = allowanceOf(a.item, was);
    if (a.choice === "use")
      checks[a.item] = {
        s: "Issue",
        sev: "allow",
        n: a.note,
        cost: ex!,
        months: a.months,
        phase: a.phase,
        firm: true,
      };
    else if (a.choice === "stands") {
      if (!has)
        return {
          ok: false,
          error: `"${a.item}" has no complete allowance to confirm. Choose "Use this figure".`,
        };
      checks[a.item] = {
        ...was!,
        n: `${has.note} ${a.note}`.trim(),
        firm: true,
      };
    } else if (a.choice === "clear")
      checks[a.item] = { s: "Clear / complies", n: a.note };
    else checks[a.item] = { s: "Issue", sev: "stop", n: a.note };
  }

  const raw = rawInputs(bundle);
  const rawCheck = rawChecks(bundle);
  const before: AppliedRecord["before"] = { inputs: {}, checks: {} };
  for (const k of Object.keys(inputs)) {
    const untouched =
      old && k in old.wrote.inputs && raw[k] === old.wrote.inputs[k];
    before.inputs[k] = untouched
      ? (old.before.inputs[k] ?? null)
      : ((raw[k] as Json | undefined) ?? null);
  }
  for (const k of Object.keys(checks)) {
    const untouched =
      old &&
      k in old.wrote.checks &&
      sameEntry(rawCheck[k], old.wrote.checks[k]);
    before.checks[k] = untouched
      ? (old.before.checks[k] ?? null)
      : ((rawCheck[k] as ChecklistEntry | undefined) ?? null);
  }
  // Values the old quote wrote that this one doesn't: they go back too, unless changed since.
  const backIn: Record<string, unknown> = {};
  const backCheck: Record<string, unknown> = {};
  if (old) {
    for (const [k, w] of Object.entries(old.wrote.inputs))
      if (!(k in inputs) && raw[k] === w)
        backIn[k] = old.before.inputs[k] ?? null;
    for (const [k, w] of Object.entries(old.wrote.checks))
      if (!(k in checks) && sameEntry(rawCheck[k], w))
        backCheck[k] = old.before.checks[k] ?? null;
  }
  const nextInputs = restore({ ...raw }, backIn);
  Object.assign(nextInputs, inputs);
  const changesChecks =
    Object.keys(checks).length || Object.keys(backCheck).length;
  const nextChecks = changesChecks
    ? Object.assign(restore({ ...rawCheck }, backCheck), checks)
    : null;
  return {
    ok: true,
    plan: {
      inputs: nextInputs,
      checks: nextChecks,
      record: {
        before,
        wrote: { inputs, checks },
        by: ctx.userId,
        at: ctx.at,
        previous: supersedes?.id ?? null,
      },
      amountExGst: ex,
      supersedes,
      notes,
    },
  };
}

/** Puts values back; null means the key wasn't there. */
function restore(
  into: Record<string, unknown>,
  values: Record<string, unknown>,
): Record<string, unknown> {
  for (const [k, v] of Object.entries(values)) {
    if (v === null || v === undefined) delete into[k];
    else into[k] = v;
  }
  return into;
}

/** The version Undo would go back to: the one this replaced, if it's still on file. */
export function previousOf(
  bundle: SiteBundle,
  quote: QuoteRow,
): QuoteRow | null {
  const id = readApplied(quote.applied)?.previous;
  const prev = id
    ? (bundle.quotes ?? []).find(
        (q) => q.id === id && q.status === "superseded",
      )
    : null;
  return prev && readApplied(prev.applied) ? prev : null;
}

/**
 * Undo steps back one change: to the version this replaced, if any, else to
 * the estimate. Values changed since stay (listed in `kept`).
 */
export function planUndoQuote(
  bundle: SiteBundle,
  quote: QuoteRow,
): {
  inputs: Record<string, unknown> | null;
  checks: Record<string, unknown> | null;
  kept: string[];
  restores: QuoteRow | null;
} | null {
  const rec = readApplied(quote.applied);
  if (quote.status !== "applied" || !rec) return null;
  const restores = previousOf(bundle, quote);
  const prev = restores ? readApplied(restores.applied) : null;
  const raw = rawInputs(bundle);
  const rawCheck = rawChecks(bundle);
  const kept: string[] = [];
  const inBack: Record<string, unknown> = {};
  const checkBack: Record<string, unknown> = {};
  for (const [k, w] of Object.entries(rec.wrote.inputs)) {
    if (raw[k] === w)
      inBack[k] =
        prev && k in prev.wrote.inputs
          ? prev.wrote.inputs[k]
          : (rec.before.inputs[k] ?? null);
    else kept.push(k);
  }
  for (const [k, w] of Object.entries(rec.wrote.checks)) {
    if (sameEntry(rawCheck[k], w))
      checkBack[k] =
        prev && k in prev.wrote.checks
          ? prev.wrote.checks[k]
          : (rec.before.checks[k] ?? null);
    else kept.push(k);
  }
  // What the earlier version wrote and this one put back: it returns, unless changed since.
  if (prev) {
    for (const [k, w] of Object.entries(prev.wrote.inputs))
      if (
        !(k in rec.wrote.inputs) &&
        (raw[k] ?? null) === (prev.before.inputs[k] ?? null)
      )
        inBack[k] = w;
    for (const [k, w] of Object.entries(prev.wrote.checks))
      if (
        !(k in rec.wrote.checks) &&
        sameEntry(rawCheck[k], prev.before.checks[k])
      )
        checkBack[k] = w;
  }
  return {
    inputs: Object.keys(inBack).length ? restore({ ...raw }, inBack) : null,
    checks: Object.keys(checkBack).length
      ? restore({ ...rawCheck }, checkBack)
      : null,
    kept,
    restores,
  };
}

/** The form for Amend: the applied version's own values. */
export function draftOfQuote(
  q: QuoteRow,
): QuoteDraft & { inclusions: string[]; exclusions: string[] } {
  const rec = readApplied(q.applied);
  const w = rec?.wrote ?? { inputs: {}, checks: {} };
  const asStated = (exAmount: number) =>
    q.gst_basis === "inc" ? cents(exAmount * (1 + GST)) : exAmount;
  let hazmat: Hazmat | null = null;
  if (q.scope === "demolition") {
    const h = w.checks[HAZMAT_ITEM];
    const cost = typeof h?.cost === "number" ? h.cost : 0;
    const phase = RISK_PHASES.find((x) => x === h?.phase) ?? "construction";
    hazmat = !h
      ? { mode: "included" }
      : h.firm
        ? { mode: "line", amount: asStated(cost) }
        : {
            mode: "allowance",
            cost,
            phase,
            months: typeof h.months === "number" ? h.months : 0,
          };
  }
  let allowance: AllowanceDecision | null = null;
  if (q.scope === "allowance" && q.allowance_item) {
    const e = w.checks[q.allowance_item];
    const choice: Choice = !e
      ? "stands"
      : e.s === "Clear / complies"
        ? "clear"
        : e.sev === "stop"
          ? "stop"
          : typeof e.cost === "number" && e.cost === q.amount_ex_gst
            ? "use"
            : "stands";
    allowance = {
      item: q.allowance_item,
      choice,
      months: typeof e?.months === "number" ? e.months : 0,
      phase: typeof e?.phase === "string" ? e.phase : "construction",
      note: typeof e?.n === "string" ? e.n : "",
    };
  }
  return {
    scope: q.scope,
    amount: q.amount_stated,
    gst: q.gst_basis,
    floorArea: q.floor_area_m2,
    issued: q.issued_on,
    expires: q.expires_on,
    includes:
      q.scope === "build" ? INCLUDES.filter((k) => w.inputs[k] === 0) : [],
    hazmat,
    allowance,
    inclusions: textList(q.inclusions),
    exclusions: textList(q.exclusions),
  };
}

const fmtDay = (d: string | null) =>
  d
    ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-AU", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : "none";
const fmtAmount = (a: number | null, g: string | null) =>
  a === null
    ? "no amount"
    : `${dollars(a)}${g === "inc" ? " inc GST" : g === "ex" ? " ex GST" : ""}`;

/** What an amend changed, against the version it replaces. */
export function quoteChanges(
  prev: QuoteRow,
  next: {
    draft: QuoteDraft;
    inclusions: string[];
    exclusions: string[];
    record: AppliedRecord;
  },
): string[] {
  const out: string[] = [];
  const was = draftOfQuote(prev);
  const d = next.draft;
  if (was.amount !== d.amount || was.gst !== d.gst)
    out.push(
      `Amount ${fmtAmount(was.amount, was.gst)} → ${fmtAmount(d.amount, d.gst)}`,
    );
  if (was.issued !== d.issued)
    out.push(`Dated ${fmtDay(was.issued)} → ${fmtDay(d.issued)}`);
  if (was.expires !== d.expires)
    out.push(`Valid until ${fmtDay(was.expires)} → ${fmtDay(d.expires)}`);
  if ((was.floorArea ?? null) !== (d.floorArea ?? null))
    out.push(
      `Floor area ${was.floorArea ?? "none"} → ${d.floorArea ?? "none"} m²`,
    );
  if ([...was.includes].sort().join() !== [...d.includes].sort().join())
    out.push(
      `Includes: ${d.includes.length ? d.includes.map((k) => INCLUDE_LABELS[k].toLowerCase()).join(", ") : "none of the extras"}`,
    );
  if (hazmatText(was.hazmat) !== hazmatText(d.hazmat))
    out.push(
      `Asbestos / hazmat: ${hazmatText(was.hazmat)} → ${hazmatText(d.hazmat)}`,
    );
  if (
    was.allowance &&
    d.allowance &&
    (was.allowance.choice !== d.allowance.choice ||
      was.allowance.months !== d.allowance.months ||
      was.allowance.phase !== d.allowance.phase)
  )
    out.push(`Allowance: ${CHOICE_LABELS[d.allowance.choice].toLowerCase()}`);
  if (
    was.allowance &&
    d.allowance &&
    was.allowance.note !== d.allowance.note &&
    !out.some((c) => c.startsWith("Allowance"))
  )
    out.push("Note changed");
  if (was.inclusions.join("\n") !== next.inclusions.join("\n"))
    out.push("Inclusions changed");
  if (was.exclusions.join("\n") !== next.exclusions.join("\n"))
    out.push("Exclusions changed");
  return out.length ? out : ["No change to the figures"];
}

export type QuoteFlag = {
  quoteId: string;
  kind: "expired" | "drift";
  text: string;
  short: string;
};

const dayLabel = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

export const quoteName = (
  q: Pick<QuoteRow, "scope" | "allowance_item">,
): string =>
  q.scope === "allowance"
    ? `Quote or report for "${q.allowance_item}"`
    : SCOPE_LABELS[q.scope];

/**
 * Applied quotes that need another look: expired (still used, flagged: owner's
 * decision 4), or no longer matching the model because the floor area,
 * product or rate changed since.
 */
export function quoteFlags(
  bundle: SiteBundle,
  today: string = sydneyDay(new Date()),
): QuoteFlag[] {
  const out: QuoteFlag[] = [];
  const raw = rawInputs(bundle);
  const basis = buildBasis(bundle);
  for (const q of appliedQuotes(bundle)) {
    const name = quoteName(q);
    if (q.expires_on && q.expires_on < today)
      out.push({
        quoteId: q.id,
        kind: "expired",
        text: `${name}: expired on ${dayLabel(q.expires_on)}. It's still used: get it renewed`,
        short: `${name} — expired`,
      });
    const rec = readApplied(q.applied);
    if (!rec || q.amount_ex_gst === null) continue;
    if (q.scope === "build" && basis) {
      const now = buildLines(basis);
      if (Math.abs(now - q.amount_ex_gst) >= DRIFT)
        out.push({
          quoteId: q.id,
          kind: "drift",
          text: `Build quote: ${dollars(q.amount_ex_gst)} ex GST, but the model's build lines now give ${dollars(now)} (floor area, product or rates changed since)`,
          short: "Build quote — model no longer matches",
        });
    }
    if (
      q.scope === "demolition" &&
      typeof rec.wrote.inputs.demo === "number" &&
      raw.demo !== rec.wrote.inputs.demo
    ) {
      out.push({
        quoteId: q.id,
        kind: "drift",
        text: `Demolition quote: the model now has ${dollars(Number(buildBasis(bundle)?.demo ?? raw.demo))}, not the quote's ${dollars(rec.wrote.inputs.demo)}`,
        short: "Demolition quote — model no longer matches",
      });
    }
  }
  return out;
}

/** One line for a quote in a list. */
export function quoteLine(q: QuoteRow): string {
  const amount =
    q.amount_ex_gst !== null
      ? `${dollars(q.amount_ex_gst)} ex GST`
      : "no amount";
  const when = q.issued_on ? `, dated ${dayLabel(q.issued_on)}` : "";
  const until = q.expires_on ? `, valid until ${dayLabel(q.expires_on)}` : "";
  return `${quoteName(q)}: ${amount}${when}${until}`;
}

/** Text lists stored with a quote (lines, inclusions, exclusions). */
export function textList(json: Json | undefined): string[] {
  return Array.isArray(json)
    ? json.flatMap((v) =>
        typeof v === "string"
          ? [v]
          : isObj(v) && typeof v.label === "string"
            ? [
                `${v.label}${typeof v.amount === "number" ? `: ${dollars(v.amount)}` : ""}`,
              ]
            : [],
      )
    : [];
}

/** "Asbestos / hazmat" on Prior to offer: the checklist item a demolition quote's allowance lives on. */
export const HAZMAT_LABEL = "Asbestos / hazmat";

const months = (m: number) => (m ? ` · ${m} month${m === 1 ? "" : "s"}` : "");

/** A demolition quote's hazmat, in words. */
export function hazmatText(h: Hazmat | null): string {
  if (!h || h.mode === "included") return "in the demolition price";
  if (h.mode === "line") return `${dollars(h.amount)} line in the quote`;
  return `${dollars(h.cost)} allowance · ${PHASE_LABELS[h.phase ?? "construction"]}${months(h.months ?? 0)}`;
}

/** The first History entry of a quote: what it put in. */
export function appliedText(
  draft: QuoteDraft,
  plan: Pick<QuotePlan, "inputs" | "record" | "amountExGst">,
): string[] {
  if (draft.scope === "demolition") {
    const demo = plan.record.wrote.inputs.demo;
    const out = [
      `Demolition ${typeof demo === "number" ? dollars(demo) : "—"} ex GST`,
    ];
    out.push(`${HAZMAT_LABEL}: ${hazmatText(draft.hazmat)}`);
    return out;
  }
  if (draft.scope === "build")
    return [
      `Build ${plan.amountExGst === null ? "—" : dollars(plan.amountExGst)} ex GST`,
    ];
  const a = draft.allowance;
  return a
    ? [
        `${a.item}: ${CHOICE_LABELS[a.choice].toLowerCase()}${plan.amountExGst !== null && a.choice === "use" ? ` (${dollars(plan.amountExGst)} ex GST)` : ""}`,
      ]
    : [];
}

export type LinkedState =
  "allowance" | "firm" | "clear" | "stop" | "included" | "none";

/** The checklist allowance a quote creates or firms up, as it stands now. */
export type LinkedAllowance = {
  item: string;
  label: string;
  state: LinkedState;
  cost: number;
  months: number;
  phase: RiskPhase;
  /** One line, e.g. "Asbestos / hazmat: $15,000 allowance · Construction · Not yet firmed up". */
  text: string;
  /** The checklist still has what this quote wrote: Amend can change it. */
  fromQuote: boolean;
  /** Another applied quote that firms it up. */
  firmedBy: QuoteRow | null;
  /** Changed on the checklist (or by another quote) since this quote wrote it. */
  changedSince: boolean;
};

/**
 * The allowance a quote links to (Prior to offer, preview feedback): a
 * demolition quote's hazmat item, or the item an allowance quote firms up.
 * Read from the checklist now, so what it shows is what the feasibility uses.
 */
export function linkedAllowance(
  bundle: SiteBundle,
  q: QuoteRow,
): LinkedAllowance | null {
  const item =
    q.scope === "demolition"
      ? HAZMAT_ITEM
      : q.scope === "allowance"
        ? q.allowance_item
        : null;
  if (!item) return null;
  const label = item === HAZMAT_ITEM ? HAZMAT_LABEL : item;
  const rec = readApplied(q.applied);
  const raw = rawChecks(bundle)[item];
  const wrote = rec?.wrote.checks[item];
  const fromQuote = !!wrote && sameEntry(raw, wrote);
  const firmedBy =
    q.scope === "demolition"
      ? (appliedQuotes(bundle).find(
          (o) => o.scope === "allowance" && o.allowance_item === item,
        ) ?? null)
      : null;
  const e = readChecks(bundle.site.checks)[item];
  const a = allowanceOf(item, e);
  const phase = a?.phase ?? defaultPhase(item);
  const base = {
    item,
    label,
    months: a?.months ?? 0,
    phase,
    fromQuote,
    firmedBy,
    changedSince: !!wrote && !fromQuote,
  };
  if (a) {
    const by = a.firm
      ? firmedBy
        ? "Firmed up by a quote"
        : fromQuote && q.scope === "demolition"
          ? "Firmed up: a line of this quote"
          : "Firmed up"
      : "Not yet firmed up";
    const what =
      fromQuote && q.scope === "demolition" && a.firm
        ? `${dollars(a.cost)} in the quote`
        : `${dollars(a.cost)} allowance`;
    return {
      ...base,
      state: a.firm ? "firm" : "allowance",
      cost: a.cost,
      text: `${label}: ${what} · ${PHASE_LABELS[phase]}${months(a.months)} · ${by}`,
    };
  }
  if (e?.s === "Clear / complies")
    return {
      ...base,
      state: "clear",
      cost: 0,
      text: `${label}: cleared, no allowance`,
    };
  if (e?.s === "Issue" && e.sev !== "allow")
    return { ...base, state: "stop", cost: 0, text: `${label}: deal-breaker` };
  if (q.scope === "demolition" && !wrote)
    return {
      ...base,
      state: "included",
      cost: 0,
      text: `${label}: in the demolition price`,
    };
  return {
    ...base,
    state: "none",
    cost: 0,
    text: `${label}: no allowance on the checklist`,
  };
}

/**
 * A demolition quote's line with its asbestos: "Demolition $38,500 + $15,000
 * asbestos allowance = $53,500 ex GST". Null for other quotes.
 */
export function quoteSummary(bundle: SiteBundle, q: QuoteRow): string | null {
  if (q.scope !== "demolition") return null;
  const demo = readApplied(q.applied)?.wrote.inputs.demo;
  if (typeof demo !== "number") return null;
  const l = linkedAllowance(bundle, q);
  if (!l || !(l.state === "allowance" || l.state === "firm") || l.cost <= 0)
    return `Demolition ${dollars(demo)} ex GST${l?.state === "included" ? ", asbestos included" : ""}`;
  const kind =
    l.fromQuote && l.state === "firm"
      ? "asbestos in the quote"
      : l.state === "firm"
        ? "asbestos (firmed up)"
        : "asbestos allowance";
  return `Demolition ${dollars(demo)} + ${dollars(l.cost)} ${kind} = ${dollars(demo + l.cost)} ex GST`;
}
