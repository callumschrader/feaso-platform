/**
 * Saving contributions, quotes and lender terms (Package C2a). Database-
 * taking, tested against staging. The caller's RLS client does every write,
 * so the database decides who may (Admins, and the site's owner).
 *
 * Every Apply is worked out again on the server from freshly loaded data
 * (the browser sends only the form), shown first as before and after, and
 * guarded by the version token and each row's updated_at. Writes, in order:
 *   1. a replaced quote is marked superseded (one applied per kind: the
 *      database checks it);
 *   2. the quote or term sheet row, with what it replaced;
 *   3. the scenario's inputs, then the site's checklist;
 *   4. the reading, marked reviewed; then the results.
 * If step 3 is refused, the new row is removed and the replaced one restored.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  isMoneyKind,
  stripContacts,
  type MoneyOutput,
} from "../documents/money.ts";
import {
  contributionsJson,
  parseItems,
  planContributions,
  planUndoContributions,
} from "./contributions.ts";
import {
  readStepDocument,
  type ReviewRecord,
  type StepDocument,
} from "./document-review.ts";
import { figuresOf, type Figures } from "./document-run.ts";
import { versionToken } from "./edit.ts";
import {
  appliedTerms,
  draftOf,
  parseTerms,
  planTerms,
  planUndoTerms,
  solveTerms,
  termsChanges,
  termsColumns,
  type Solved,
  type TermsDraft,
} from "./lender.ts";
import { isUuid, loadSiteBundle } from "./load.ts";
import {
  appliedQuotes,
  parseDraft,
  planQuote,
  planUndoQuote,
  quoteChanges,
  appliedText,
  quoteLine,
  readApplied,
  recordJson,
  SCOPE_LABELS,
  textList,
  type QuoteDraft,
  type QuotePlan,
} from "./quotes.ts";
import { evaluateSite } from "./results.ts";
import {
  CONFLICT,
  guardedUpdate,
  loadForEdit,
  refreshResults,
  runSave,
  type Actor,
  type SaveResult,
} from "./save.ts";
import { sydneyDay } from "../rules/label.ts";
import {
  APPRAISAL_LABELS,
  isDay,
  productGfa,
  readAppraisal,
} from "./sale-price.ts";
import type { Json, QuoteRow, SiteBundle, TermsRow } from "./types.ts";

type Fail = Extract<SaveResult, { ok: false }>;
const fail = (error: string, errors?: string[]): Fail => ({
  ok: false,
  error,
  ...(errors ? { errors } : {}),
});
const GONE = "This reading is no longer here, or has already been dealt with.";
const NO_SCENARIO = "This site has no feasibility to apply it to.";

export type MoneyFigures = Figures & {
  equity: number | null;
  totalCost: number | null;
};
export type MoneyPreview = {
  ok: true;
  before: MoneyFigures;
  after: MoneyFigures;
  notes: string[];
};

/** The figures shown above Apply: C1's four, plus equity and total cost. */
export function moneyFigures(bundle: SiteBundle, now: Date): MoneyFigures {
  const r = evaluateSite(bundle, now);
  return {
    ...figuresOf(bundle, now),
    equity: r.summary?.equity ?? null,
    totalCost: r.summary?.totalDevelopmentCost ?? null,
  };
}

/** The site as the person saw it, fresh, with its quotes, terms and readings. */
async function fresh(
  db: SupabaseClient,
  actor: Actor,
  siteId: string,
  token: string,
): Promise<{ ok: true; bundle: SiteBundle } | Fail> {
  const loaded = await loadForEdit(db, actor, siteId, token);
  if (!loaded.ok) return loaded.result as Fail;
  const full = await loadSiteBundle(db, siteId, { includeResearch: true });
  if (!full || versionToken(full) !== token) return fail(CONFLICT);
  if (!full.scenario) return fail(NO_SCENARIO);
  return { ok: true, bundle: full };
}

type Reading = {
  runId: string;
  documentId: string | null;
  step: StepDocument;
  money: MoneyOutput;
  updatedAt: string;
};

/** An unreviewed reading of a quote, report or term sheet. */
function readingOf(
  bundle: SiteBundle,
  runId: unknown,
): Reading | null | "none" {
  if (runId === null || runId === undefined || runId === "") return "none";
  if (typeof runId !== "string" || !isUuid(runId)) return null;
  const run = (bundle.documentRuns ?? []).find((r) => r.id === runId);
  const step = readStepDocument(run?.step_document);
  if (!run || !step?.money || step.review || !isMoneyKind(step.kind))
    return null;
  return {
    runId,
    documentId: run.document_id,
    step,
    money: step.money,
    updatedAt: run.updated_at,
  };
}

const reviewed = (
  by: string,
  at: string,
  label: string,
  display: string,
  decision: "applied" | "rejected",
): ReviewRecord => ({
  at,
  by,
  items: [{ id: "money", label, display, decision }],
});

async function markReviewed(
  db: SupabaseClient,
  r: Reading,
  record: ReviewRecord,
): Promise<boolean> {
  return guardedUpdate(db, "research_runs", r.runId, r.updatedAt, {
    step_document: { ...r.step, review: record } as unknown as Json,
  });
}

/* ------------------------------------------------------------------ */
/* Contributions                                                        */
/* ------------------------------------------------------------------ */

export function previewContributions(
  db: SupabaseClient,
  actor: Actor,
  siteId: string,
  token: string,
  raw: unknown,
  now = new Date(),
): Promise<MoneyPreview | Fail> {
  return runSave(async () => {
    const f = await fresh(db, actor, siteId, token);
    if (!f.ok) return f;
    const items = parseItems((raw as { items?: unknown } | null)?.items);
    if (!items.ok) return fail("Check the items.", items.errors);
    const p = planContributions(f.bundle, items.value, {
      userId: actor.userId,
      at: now.toISOString(),
    });
    const after = {
      ...f.bundle,
      scenario: { ...f.bundle.scenario!, inputs: p.inputs as Json },
    };
    return {
      ok: true as const,
      before: moneyFigures(f.bundle, now),
      after: moneyFigures(after, now),
      notes: p.contributions.changes ?? [],
    };
  });
}

export function saveContributions(
  db: SupabaseClient,
  actor: Actor,
  siteId: string,
  token: string,
  raw: unknown,
  now = new Date(),
): Promise<SaveResult> {
  return runSave(async () => {
    const f = await fresh(db, actor, siteId, token);
    if (!f.ok) return f;
    const items = parseItems((raw as { items?: unknown } | null)?.items);
    if (!items.ok) return fail("Check the items.", items.errors);
    const p = planContributions(f.bundle, items.value, {
      userId: actor.userId,
      at: now.toISOString(),
    });
    const sc = f.bundle.scenario!;
    if (
      !(await guardedUpdate(db, "scenarios", sc.id, sc.updated_at, {
        inputs: p.inputs,
        contributions: contributionsJson(p.contributions),
      }))
    )
      return fail(CONFLICT);
    await refreshResults(db, siteId, now);
    return { ok: true };
  });
}

/** Undo steps back one save of the list (to the single figure from the first). */
export function undoContributions(
  db: SupabaseClient,
  actor: Actor,
  siteId: string,
  token: string,
  now = new Date(),
): Promise<SaveResult & { kept?: string[] }> {
  return runSave(async () => {
    const f = await fresh(db, actor, siteId, token);
    if (!f.ok) return f;
    const u = planUndoContributions(f.bundle);
    if (!u) return fail("There's nothing to undo. Reload the page.");
    const sc = f.bundle.scenario!;
    if (
      !(await guardedUpdate(db, "scenarios", sc.id, sc.updated_at, {
        inputs: u.inputs,
        contributions: u.contributions
          ? contributionsJson(u.contributions)
          : null,
      }))
    )
      return fail(CONFLICT);
    await refreshResults(db, siteId, now);
    return { ok: true, kept: u.kept };
  });
}

/* ------------------------------------------------------------------ */
/* Quotes                                                               */
/* ------------------------------------------------------------------ */

type QuoteReady = {
  ok: true;
  bundle: SiteBundle;
  draft: QuoteDraft;
  plan: QuotePlan;
  reading: Reading | null;
  amends: QuoteRow | null;
  inclusions: string[];
  exclusions: string[];
};

/** Inclusions or exclusions typed by hand: one per line, contact details stripped, business names kept. */
const typedList = (v: unknown): string[] | null =>
  Array.isArray(v)
    ? v
        .map((x) => stripContacts(x, 160, { keepBusiness: true }))
        .filter(Boolean)
        .slice(0, 20)
    : null;
const AMEND_SCOPE =
  "To change what the quote is for, Undo it and enter a new one.";

async function quoteReady(
  db: SupabaseClient,
  actor: Actor,
  siteId: string,
  token: string,
  raw: unknown,
  now: Date,
): Promise<QuoteReady | Fail> {
  const f = await fresh(db, actor, siteId, token);
  if (!f.ok) return f;
  const o = (raw ?? {}) as {
    draft?: unknown;
    runId?: unknown;
    amends?: unknown;
    inclusions?: unknown;
    exclusions?: unknown;
  };
  const reading = readingOf(f.bundle, o.runId);
  if (reading === null) return fail(GONE);
  if (reading !== "none" && reading.money.kind === "term_sheet")
    return fail(GONE);
  const parsed = parseDraft(o.draft);
  if (!parsed.ok) return fail("Check the quote.", parsed.errors);
  let amends: QuoteRow | null = null;
  if (o.amends !== undefined && o.amends !== null) {
    amends = appliedQuotes(f.bundle).find((q) => q.id === o.amends) ?? null;
    if (!amends || reading !== "none")
      return fail("This quote isn't applied any more. Reload the page.");
    if (
      amends.scope !== parsed.value.scope ||
      (amends.scope === "allowance" &&
        amends.allowance_item !== parsed.value.allowance?.item)
    )
      return fail(AMEND_SCOPE);
  }
  const p = planQuote(f.bundle, parsed.value, {
    userId: actor.userId,
    at: now.toISOString(),
  });
  if (!p.ok) return fail(p.error);
  const fromReading = reading === "none" ? null : reading;
  const q = fromReading?.money.quote;
  const inclusions =
    typedList(o.inclusions) ??
    (amends ? textList(amends.inclusions) : (q?.inclusions ?? [])).slice(0, 20);
  const exclusions =
    typedList(o.exclusions) ??
    (amends ? textList(amends.exclusions) : (q?.exclusions ?? [])).slice(0, 20);
  const prevRecord = amends ? readApplied(amends.applied) : null;
  const plan: QuotePlan = {
    ...p.plan,
    record: {
      ...p.plan.record,
      // An amend of a quote that came from a document no longer matches it exactly.
      edited: !!amends && (!!amends.run_id || !!prevRecord?.edited),
      changes: amends
        ? quoteChanges(amends, {
            draft: parsed.value,
            inclusions,
            exclusions,
            record: p.plan.record,
          })
        : [
            ...(p.plan.supersedes ? ["Replaced the earlier quote"] : []),
            ...appliedText(parsed.value, p.plan),
          ],
    },
  };
  return {
    ok: true,
    bundle: f.bundle,
    draft: parsed.value,
    plan,
    reading: fromReading,
    amends,
    inclusions,
    exclusions,
  };
}

/** After the quote: the site as it would be. */
function quoteAfter(b: SiteBundle, plan: QuotePlan): SiteBundle {
  return {
    ...b,
    scenario: { ...b.scenario!, inputs: plan.inputs as Json },
    site: plan.checks ? { ...b.site, checks: plan.checks as Json } : b.site,
  };
}

export function previewQuote(
  db: SupabaseClient,
  actor: Actor,
  siteId: string,
  token: string,
  raw: unknown,
  now = new Date(),
): Promise<MoneyPreview | Fail> {
  return runSave(async () => {
    const r = await quoteReady(db, actor, siteId, token, raw, now);
    if (!r.ok) return r;
    const notes = r.amends
      ? [...(r.plan.record.changes ?? []), ...r.plan.notes]
      : r.plan.notes;
    return {
      ok: true as const,
      before: moneyFigures(r.bundle, now),
      after: moneyFigures(quoteAfter(r.bundle, r.plan), now),
      notes,
    };
  });
}

export function applyQuote(
  db: SupabaseClient,
  actor: Actor,
  siteId: string,
  token: string,
  raw: unknown,
  now = new Date(),
): Promise<SaveResult> {
  return runSave(async () => {
    const r = await quoteReady(db, actor, siteId, token, raw, now);
    if (!r.ok) return r;
    const { bundle, draft, plan, reading, amends } = r;
    const old = plan.supersedes;
    if (
      old &&
      !(await guardedUpdate(db, "quotes", old.id, old.updated_at, {
        status: "superseded",
      }))
    )
      return fail(CONFLICT);
    const q = reading?.money.quote;
    const row = {
      org_id: actor.orgId,
      site_id: siteId,
      created_by: actor.userId,
      // An amend keeps the document it came from (and is marked edited).
      document_id: reading?.documentId ?? amends?.document_id ?? null,
      run_id: reading?.runId ?? amends?.run_id ?? null,
      scope: draft.scope,
      amount_stated: draft.amount,
      gst_basis: draft.gst,
      amount_ex_gst: plan.amountExGst,
      floor_area_m2: draft.floorArea,
      lines: q
        ? q.lines.map((l) => ({ label: l.label, amount: l.value }))
        : (amends?.lines ?? []),
      inclusions: r.inclusions,
      exclusions: r.exclusions,
      issued_on: draft.issued,
      expires_on: draft.expires,
      allowance_item: draft.allowance?.item ?? null,
      status: "applied",
      applied: recordJson(plan.record),
    };
    const ins = await db
      .from("quotes")
      .insert(row)
      .select("id, updated_at")
      .single();
    const restoreOld = async () => {
      if (old)
        await db.from("quotes").update({ status: "applied" }).eq("id", old.id);
    };
    if (ins.error) {
      await restoreOld();
      console.error("quote insert failed:", ins.error.code);
      return fail(
        ins.error.code === "23505" ? CONFLICT : "Couldn't save. Try again.",
      );
    }
    const sc = bundle.scenario!;
    const wroteInputs = await guardedUpdate(
      db,
      "scenarios",
      sc.id,
      sc.updated_at,
      { inputs: plan.inputs },
    );
    const wroteChecks =
      wroteInputs &&
      (!plan.checks ||
        (await guardedUpdate(db, "sites", siteId, bundle.site.updated_at, {
          checks: plan.checks,
        })));
    if (!wroteChecks) {
      if (wroteInputs)
        await db
          .from("scenarios")
          .update({ inputs: sc.inputs })
          .eq("id", sc.id);
      await db.from("quotes").delete().eq("id", ins.data.id);
      await restoreOld();
      return fail(CONFLICT);
    }
    if (reading) {
      const label =
        draft.scope === "allowance"
          ? `For "${draft.allowance!.item}"`
          : SCOPE_LABELS[draft.scope];
      await markReviewed(
        db,
        reading,
        reviewed(
          actor.userId,
          now.toISOString(),
          label,
          plan.amountExGst !== null
            ? `$${Math.round(plan.amountExGst).toLocaleString("en-AU")} ex GST`
            : "no amount",
          "applied",
        ),
      );
    }
    await refreshResults(db, siteId, now);
    return { ok: true };
  });
}

/** Undo steps back one change: to the version this replaced, else to the estimate. */
export function undoQuote(
  db: SupabaseClient,
  actor: Actor,
  siteId: string,
  token: string,
  quoteId: string,
  now = new Date(),
): Promise<SaveResult & { kept?: string[] }> {
  return runSave(async () => {
    const f = await fresh(db, actor, siteId, token);
    if (!f.ok) return f;
    const quote = (f.bundle.quotes ?? []).find((q) => q.id === quoteId);
    const u = quote ? planUndoQuote(f.bundle, quote) : null;
    if (!quote || !u)
      return fail("This quote isn't applied any more. Reload the page.");
    // Withdraw first: only one quote of a kind may be applied at a time.
    if (
      !(await guardedUpdate(db, "quotes", quote.id, quote.updated_at, {
        status: "withdrawn",
      }))
    )
      return fail(CONFLICT);
    const putBack = async () => {
      if (u.restores)
        await db
          .from("quotes")
          .update({ status: "superseded" })
          .eq("id", u.restores.id);
      await db.from("quotes").update({ status: "applied" }).eq("id", quote.id);
    };
    if (
      u.restores &&
      !(await guardedUpdate(
        db,
        "quotes",
        u.restores.id,
        u.restores.updated_at,
        { status: "applied" },
      ))
    ) {
      await db.from("quotes").update({ status: "applied" }).eq("id", quote.id);
      return fail(CONFLICT);
    }
    const sc = f.bundle.scenario!;
    if (
      u.inputs &&
      !(await guardedUpdate(db, "scenarios", sc.id, sc.updated_at, {
        inputs: u.inputs,
      }))
    ) {
      await putBack();
      return fail(CONFLICT);
    }
    if (
      u.checks &&
      !(await guardedUpdate(db, "sites", siteId, f.bundle.site.updated_at, {
        checks: u.checks,
      }))
    ) {
      console.error("quote undo: checklist not restored");
    }
    await refreshResults(db, siteId, now);
    return { ok: true, kept: u.kept };
  });
}

/* ------------------------------------------------------------------ */
/* Lender terms                                                         */
/* ------------------------------------------------------------------ */

type TermsReady = {
  ok: true;
  bundle: SiteBundle;
  draft: TermsDraft;
  solved: Solved;
  reading: Reading | null;
  amends: TermsRow | null;
};

async function termsReady(
  db: SupabaseClient,
  actor: Actor,
  siteId: string,
  token: string,
  raw: unknown,
): Promise<TermsReady | Fail> {
  const f = await fresh(db, actor, siteId, token);
  if (!f.ok) return f;
  const o = (raw ?? {}) as {
    draft?: unknown;
    runId?: unknown;
    amends?: unknown;
  };
  const reading = readingOf(f.bundle, o.runId);
  if (
    reading === null ||
    (reading !== "none" && reading.money.kind !== "term_sheet")
  )
    return fail(GONE);
  let amends: TermsRow | null = null;
  if (o.amends !== undefined && o.amends !== null) {
    amends = appliedTerms(f.bundle);
    if (!amends || amends.id !== o.amends || reading !== "none")
      return fail("These terms aren't applied any more. Reload the page.");
  }
  const parsed = parseTerms(o.draft);
  if (!parsed.ok) return fail("Check the terms.", parsed.errors);
  const s = solveTerms(f.bundle, parsed.value);
  if (!s.ok) return fail(s.error);
  return {
    ok: true,
    bundle: f.bundle,
    draft: parsed.value,
    solved: s.solved,
    reading: reading === "none" ? null : reading,
    amends,
  };
}

export type TermsPreview = MoneyPreview & { solved: Solved };

function termsPlan(r: TermsReady, actor: Actor, now: Date) {
  const p = planTerms(r.bundle, r.solved, {
    userId: actor.userId,
    at: now.toISOString(),
  });
  const prev = r.amends ?? appliedTerms(r.bundle);
  const changes = r.amends
    ? termsChanges(draftOf(r.amends), r.draft)
    : prev
      ? ["Replaced the earlier terms"]
      : [];
  const edited =
    !!r.amends &&
    (!!r.amends.run_id || !!readApplied(r.amends.applied)?.edited);
  return { ...p, record: { ...p.record, changes, edited } };
}

export function previewTerms(
  db: SupabaseClient,
  actor: Actor,
  siteId: string,
  token: string,
  raw: unknown,
  now = new Date(),
): Promise<TermsPreview | Fail> {
  return runSave(async () => {
    const r = await termsReady(db, actor, siteId, token, raw);
    if (!r.ok) return r;
    const p = termsPlan(r, actor, now);
    const after = {
      ...r.bundle,
      scenario: { ...r.bundle.scenario!, inputs: p.inputs as Json },
    };
    return {
      ok: true as const,
      before: moneyFigures(r.bundle, now),
      after: moneyFigures(after, now),
      notes: r.amends ? (p.record.changes ?? []) : [],
      solved: r.solved,
    };
  });
}

export function applyTerms(
  db: SupabaseClient,
  actor: Actor,
  siteId: string,
  token: string,
  raw: unknown,
  now = new Date(),
): Promise<SaveResult> {
  return runSave(async () => {
    const r = await termsReady(db, actor, siteId, token, raw);
    if (!r.ok) return r;
    const p = termsPlan(r, actor, now);
    const source = {
      document_id: r.reading?.documentId ?? r.amends?.document_id ?? null,
      run_id: r.reading?.runId ?? r.amends?.run_id ?? null,
    };
    const ins = await db
      .from("lender_terms")
      .insert({
        org_id: actor.orgId,
        site_id: siteId,
        ...source,
        ...termsColumns(r.draft),
        applied: recordJson(p.record),
      })
      .select("id")
      .single();
    if (ins.error) {
      console.error("terms insert failed:", ins.error.code);
      return fail("Couldn't save. Try again.");
    }
    const sc = r.bundle.scenario!;
    if (
      !(await guardedUpdate(db, "scenarios", sc.id, sc.updated_at, {
        inputs: p.inputs,
        lender_terms_id: ins.data.id,
      }))
    ) {
      await db.from("lender_terms").delete().eq("id", ins.data.id);
      return fail(CONFLICT);
    }
    if (r.reading)
      await markReviewed(
        db,
        r.reading,
        reviewed(
          actor.userId,
          now.toISOString(),
          "Lender terms",
          `${r.solved.share}% of costs at ${r.solved.rate}%`,
          "applied",
        ),
      );
    await refreshResults(db, siteId, now);
    return { ok: true };
  });
}

/** Undo steps back one change: to the terms these replaced, else to the finance defaults. */
export function undoTerms(
  db: SupabaseClient,
  actor: Actor,
  siteId: string,
  token: string,
  now = new Date(),
): Promise<SaveResult & { kept?: string[] }> {
  return runSave(async () => {
    const f = await fresh(db, actor, siteId, token);
    if (!f.ok) return f;
    const terms = (f.bundle.lenderTerms ?? []).find(
      (t) => t.id === f.bundle.scenario?.lender_terms_id,
    );
    const u = terms ? planUndoTerms(f.bundle, terms) : null;
    if (!u) return fail("No lender terms are applied. Reload the page.");
    const sc = f.bundle.scenario!;
    if (
      !(await guardedUpdate(db, "scenarios", sc.id, sc.updated_at, {
        inputs: u.inputs,
        lender_terms_id: u.restores?.id ?? null,
      }))
    )
      return fail(CONFLICT);
    await refreshResults(db, siteId, now);
    return { ok: true, kept: u.kept };
  });
}

/* ------------------------------------------------------------------ */
/* Appraisal or valuation (D2)                                          */
/* ------------------------------------------------------------------ */

export type AppraisalDraft = {
  kind: "agent" | "valuer" | "";
  value: number | null;
  low: number | null;
  high: number | null;
  gfa: number | null;
  issued: string | null;
};

/** For the review page: an appraisal's starting form. A range alone gives its middle. */
export function appraisalDraftFrom(money: MoneyOutput): AppraisalDraft {
  const a = money.appraisal;
  const low = a?.low?.value ?? null;
  const high = a?.high?.value ?? null;
  return {
    kind: a?.basis ?? "",
    value:
      a?.value?.value ??
      (low !== null && high !== null ? Math.round((low + high) / 2) : null),
    low,
    high,
    gfa: a?.floorArea?.value ?? null,
    issued: a?.issued ?? null,
  };
}

function parseAppraisal(
  raw: unknown,
  today: string,
): { ok: true; value: AppraisalDraft } | { ok: false; errors: string[] } {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const errors: string[] = [];
  const figure = (v: unknown, label: string, min: number, max: number) => {
    if (v === null || v === undefined) return null;
    if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) {
      errors.push(`${label}: check the number`);
      return null;
    }
    return v;
  };
  if (o.kind !== "agent" && o.kind !== "valuer")
    errors.push("Say whether it's an agent's appraisal or a valuer's valuation");
  const value = figure(o.value, "Value per dwelling", 50_000, 100_000_000);
  const low = figure(o.low, "Bottom of the range", 50_000, 100_000_000);
  const high = figure(o.high, "Top of the range", 50_000, 100_000_000);
  const gfa = figure(o.gfa, "Floor area", 10, 10_000);
  if (value === null && !errors.length)
    errors.push("Value per dwelling: enter it");
  if (
    value !== null &&
    ((low !== null && low > value) || (high !== null && high < value))
  )
    errors.push("The value must be inside the range");
  if (!isDay(o.issued)) errors.push("Date: enter the date on it");
  else if (o.issued > today) errors.push("Date: it can't be in the future");
  return errors.length
    ? { ok: false, errors }
    : {
        ok: true,
        value: {
          kind: o.kind as "agent" | "valuer",
          value,
          low,
          high,
          gfa,
          issued: o.issued as string,
        },
      };
}

/**
 * Applies a reading as the price's evidence. It never changes the price. Only
 * its figures are kept on the scenario: Viewers can read them.
 */
export function applyAppraisal(
  db: SupabaseClient,
  actor: Actor,
  siteId: string,
  token: string,
  raw: unknown,
  now = new Date(),
): Promise<SaveResult> {
  return runSave(async () => {
    const f = await fresh(db, actor, siteId, token);
    if (!f.ok) return f;
    const reading = readingOf(
      f.bundle,
      (raw as { runId?: unknown } | null)?.runId,
    );
    if (!reading || reading === "none" || reading.money.kind !== "appraisal")
      return fail(GONE);
    const p = parseAppraisal(raw, sydneyDay(now));
    if (!p.ok)
      return { ok: false, error: "Some values need fixing.", errors: p.errors };
    const sc = f.bundle.scenario!;
    const appraisal = {
      ...p.value,
      productGfa: productGfa(sc),
      runId: reading.runId,
      by: actor.userId,
      at: now.toISOString(),
    };
    if (
      !(await guardedUpdate(db, "scenarios", sc.id, sc.updated_at, {
        appraisal,
      }))
    )
      return fail(CONFLICT);
    const marked = await markReviewed(
      db,
      reading,
      reviewed(
        actor.userId,
        now.toISOString(),
        APPRAISAL_LABELS[p.value.kind as "agent" | "valuer"],
        `$${Math.round(p.value.value!).toLocaleString("en-AU")} per dwelling`,
        "applied",
      ),
    );
    await refreshResults(db, siteId, now);
    return marked ? { ok: true } : fail(CONFLICT);
  });
}

/** Takes the applied appraisal off the price. The document and its reading stay. */
export function removeAppraisal(
  db: SupabaseClient,
  actor: Actor,
  siteId: string,
  token: string,
  now = new Date(),
): Promise<SaveResult> {
  return runSave(async () => {
    const f = await fresh(db, actor, siteId, token);
    if (!f.ok) return f;
    const sc = f.bundle.scenario!;
    if (!readAppraisal(sc.appraisal))
      return fail("No appraisal is applied. Reload the page.");
    if (
      !(await guardedUpdate(db, "scenarios", sc.id, sc.updated_at, {
        appraisal: null,
      }))
    )
      return fail(CONFLICT);
    await refreshResults(db, siteId, now);
    return { ok: true };
  });
}

/* ------------------------------------------------------------------ */
/* Setting a reading aside                                              */
/* ------------------------------------------------------------------ */

/** "Set aside": the reading is kept, nothing on the site changes, and it leaves To resolve. */
export function setAsideReading(
  db: SupabaseClient,
  actor: Actor,
  siteId: string,
  token: string,
  runId: string,
  now = new Date(),
): Promise<SaveResult> {
  return runSave(async () => {
    const f = await fresh(db, actor, siteId, token);
    if (!f.ok) return f;
    const reading = readingOf(f.bundle, runId);
    if (!reading || reading === "none") return fail(GONE);
    if (
      !(await markReviewed(
        db,
        reading,
        reviewed(
          actor.userId,
          now.toISOString(),
          "Reading",
          "set aside",
          "rejected",
        ),
      ))
    )
      return fail(CONFLICT);
    await refreshResults(db, siteId, now);
    return { ok: true };
  });
}

/** For the review page: a reading's starting form. */
export function quoteDraftFrom(
  money: MoneyOutput,
): Partial<QuoteDraft> & {
  lines: string[];
  inclusions: string[];
  exclusions: string[];
} {
  const q = money.quote;
  const r = money.report;
  if (r)
    return {
      scope: "allowance",
      amount: r.cost?.value ?? null,
      gst: r.cost?.gst ?? null,
      issued: r.issued,
      lines: [],
      inclusions: [],
      exclusions: [],
      allowance: {
        item: "",
        choice: r.cost ? "use" : "stands",
        months: r.months?.value ?? 0,
        phase: "",
        note: `${r.topic}: ${r.finding}`.slice(0, 500),
      },
    };
  return {
    scope:
      q?.scope === "demolition" || q?.scope === "build" ? q.scope : "allowance",
    amount: q?.total?.value ?? null,
    gst: q?.total?.gst ?? null,
    floorArea: q?.floorArea?.value ?? null,
    issued: q?.issued ?? null,
    expires: q?.expires ?? null,
    hazmat:
      q?.scope === "demolition"
        ? q.hazmat === "included"
          ? { mode: "included" }
          : null
        : null,
    lines: (q?.lines ?? []).map(
      (l) => `${l.label}: $${Math.round(l.value).toLocaleString("en-AU")}`,
    ),
    inclusions: q?.inclusions ?? [],
    exclusions: q?.exclusions ?? [],
  };
}

export function termsDraftFrom(money: MoneyOutput): TermsDraft {
  const t = money.terms;
  const v = (f: { value: number } | null | undefined) => f?.value ?? null;
  return {
    lender: t?.lender ?? null,
    limit: v(t?.facilityLimit),
    lcr: v(t?.lcr),
    lcrBasis: t?.lcrBasis ?? null,
    lvr: v(t?.lvr),
    lvrBasis: t?.lvrBasis ?? null,
    rate: v(t?.rate),
    estabPct: v(t?.establishmentFee),
    linePct: v(t?.lineFee),
    fees: (t?.otherFees ?? []).map((f) => ({
      label: f.label,
      amount: v(f.amount),
      percent: f.amount ? null : v(f.percent),
    })),
    term: v(t?.termMonths),
    presales: t?.presales ?? null,
    equity: t?.equity ?? null,
    conditions: t?.conditions ?? [],
    issued: t?.issued ?? null,
    expires: t?.expires ?? null,
  };
}

export { draftOf, quoteLine };
export type { QuoteRow };
