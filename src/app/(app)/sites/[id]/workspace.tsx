"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import { Note, Section } from "@/components/feaso/bits";
import { FullResults, PhoneSummary, QuickResults, SummaryBar, type ResultsSource } from "@/components/feaso/results";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import { configFor, devTypeOf } from "@/lib/sites/dev-types";
import { applyEdit, DEFAULT_VARIATION_CLAUSE, VARIATION_REMINDER, type SiteEdit } from "@/lib/sites/edit";
import { buildEngineRequest, readVariations } from "@/lib/sites/engine-request";
import { stillToResolve } from "@/lib/sites/flags";
import { siteGates } from "@/lib/sites/gates";
import { evaluateSite, type StoredResults } from "@/lib/sites/results";
import { fullHref, stepNeighbours, STEP_LABELS, type FullStep } from "@/lib/sites/routes";
import type { SiteBundle } from "@/lib/sites/types";
import { saveTabAction, setVariationAction } from "./actions";
import { QuickCloseOut, QuickLater, StepCloseOut, usePublishLive } from "./live-stage";
import { StepRail } from "./step-rail";
import { RowGroup, RowNote, ValueRow } from "./value-row";
import type { People } from "./price-breakdown";
import { DuplicatePairs } from "./duplicates";
import { NearMisses } from "./near-misses";
import { testWord } from "@/lib/sites/rows";
import { CostsForm, FinanceForm, ProductForm, QuickForm, SalesForm, SiteForm, type FormProps } from "./forms";

/**
 * The site page for someone who can edit it (Admins; Analysts on sites they
 * created). Editing one step at a time with a live preview: results
 * recalculate in the browser as you type, "Unsaved changes" shows until you
 * save or discard, and leaving with unsaved changes asks first. Saving goes
 * through the server actions, which check everything again.
 *
 * Full feasibility (A2): summary bar, step rail, Back / "Save and next". The
 * Pathway step has no form (nothing to save until P4); Finance and review
 * shows the full results. Stage moves live in the stage tracker.
 */


type Props = {
  bundle: SiteBundle;
  token: string;
  view: "quick" | "full";
  step: FullStep;
  results: StoredResults | null;
  source: ResultsSource;
  stale: boolean;
  /** Planning lookup panel (5a), above the quick screen. Research has its own page (A1). */
  planning: ReactNode;
  /** The Pathway step's content (server-rendered). */
  pathway?: ReactNode;
  /** The Sales step's appraisal or valuation (D2). */
  appraisal?: ReactNode;
  people?: People;
};

type Problem = { error: string; errors?: string[] };

const FORMS: Record<Exclude<FullStep, "pathway">, (p: FormProps) => ReactNode> = {
  site: SiteForm,
  product: ProductForm,
  sales: SalesForm,
  costs: CostsForm,
  finance: FinanceForm,
};

export function SiteWorkspace({ bundle, token, view, step, results, source, stale, planning, pathway, appraisal, people }: Props) {
  const router = useRouter();
  const [draft, setDraft] = useState<SiteEdit | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const dirty = draft !== null;
  const editTab = view === "quick" ? "quick" : step;

  // Leaving the page (reload, close, typed URL) with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const inputs = useMemo(() => buildEngineRequest(bundle).inputs, [bundle]);
  const preview = useMemo(() => {
    if (!draft) return null;
    try {
      const applied = applyEdit(bundle, draft).bundle;
      return { results: evaluateSite(applied), inputs: buildEngineRequest(applied).inputs, researchStatus: applied.site.research_status, bundle: applied };
    } catch {
      return null;
    }
  }, [bundle, draft]);

  // Unsaved changes (a Confirmed box unticked, say) show at once in the gate, the rail, the step lists and the row flags.
  const publish = usePublishLive();
  const deferred = useDeferredValue(preview);
  useEffect(() => {
    if (!deferred) {
      publish(null);
      return;
    }
    const g = siteGates(deferred.bundle, deferred.results);
    publish({ resolve: g.resolve, gates: g.gates });
  }, [deferred, publish]);
  useEffect(() => () => publish(null), [publish]);

  const shown = preview?.results ?? results;
  const shownSource: ResultsSource = preview ? "preview" : source;
  const flags = stillToResolve(bundle.site.research_status, shown, preview?.inputs ?? inputs);
  const exit = String((preview?.inputs ?? inputs).scenario ?? "");

  const discard = () => {
    setDraft(null);
    setProblem(null);
    setFormKey((k) => k + 1);
  };
  const after = (r: { ok: true } | ({ ok: false } & Problem)) => {
    if (r.ok) {
      setDraft(null);
      setProblem(null);
      setSaved(true);
      setFormKey((k) => k + 1);
      router.refresh();
    } else {
      setSaved(false);
      setProblem({ error: r.error, errors: r.errors });
    }
  };
  const save = (then?: string) => {
    if (!draft || editTab === "pathway") return;
    setSaved(false);
    startTransition(async () => {
      const r = await saveTabAction(bundle.site.id, token, editTab, draft);
      after(r);
      if (r.ok && then) router.push(then);
    });
  };
  const guard = (e: React.MouseEvent) => {
    if (dirty && !window.confirm("You have unsaved changes. Leave without saving them?")) e.preventDefault();
  };

  const Form = editTab === "quick" ? QuickForm : editTab === "pathway" ? null : FORMS[editTab];
  const form = Form && <Form key={`${token}-${formKey}`} bundle={bundle} inputs={inputs} onDraft={setDraft} results={shown} people={people} />;
  const saveBar = (nav?: StepNavProps) => (
    <SaveBar dirty={dirty} pending={pending} saved={saved} problem={problem} onSave={save} onDiscard={discard} hasForm={!!Form} nav={nav} guard={guard} />
  );

  if (view === "quick") {
    return (
      <div className="space-y-6" data-unsaved={dirty ? "true" : undefined}>
        <PhoneSummary results={shown} view="quick" stale={!preview && stale} preview={!!preview} />
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]" data-view="quick">
          <div className="min-w-0 space-y-6">
            <QuickCloseOut />
            <QuickLater />
            {planning}
            {form}
            {saveBar()}
          </div>
          <aside id="results" aria-label="Quick screen result" className="scroll-mt-4 lg:sticky lg:top-4 lg:self-start">
            <QuickResults results={shown} source={shownSource} exit={exit} flags={flags} stale={!preview && stale} />
          </aside>
        </div>
      </div>
    );
  }

  const id = bundle.site.id;
  const { back, next } = stepNeighbours(step);
  return (
    <div className="space-y-4" data-unsaved={dirty ? "true" : undefined}>
      <SummaryBar results={shown} stale={!preview && stale} preview={!!preview} resultsHref={fullHref(id, "finance", "results")} />
      <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]" data-view="full" data-step={step}>
        <aside className="lg:sticky lg:top-16 lg:self-start">
          <StepRail siteId={id} step={step} onNavigate={guard} />
        </aside>
        <div className="min-w-0 space-y-6">
          <h2 className="text-2xl font-semibold">{STEP_LABELS[step]}</h2>
          <StepCloseOut step={step} />
          {step === "sales" && <DuplicatePairs bundle={bundle} token={token} dirty={dirty} pending={pending} startTransition={startTransition} after={after} />}
          {step === "pathway" ? pathway : form}
          {step === "sales" && appraisal}
          {step === "sales" && <NearMisses bundle={bundle} token={token} dirty={dirty} pending={pending} startTransition={startTransition} after={after} />}
          {step === "site" && (
            <Standards bundle={bundle} token={token} results={results} dirty={dirty} pending={pending} startTransition={startTransition} after={after} />
          )}
          {step === "finance" && (
            <section id="results" aria-label="Results" className="scroll-mt-20">
              <FullResults results={shown} source={shownSource} exit={exit} flags={flags} stale={!preview && stale} />
            </section>
          )}
          {saveBar({
            back: back && { href: fullHref(id, back), label: STEP_LABELS[back] },
            next: next ? { href: fullHref(id, next), label: STEP_LABELS[next] } : { href: "#gate", label: "the gate", review: true },
          })}
        </div>
      </div>
    </div>
  );
}

type StepNavProps = { back: { href: string; label: string } | null; next: { href: string; label: string; review?: boolean } };

/** Save / Discard, and in the step view Back and "Save and next" (or Next when nothing is unsaved). */
function SaveBar({
  dirty,
  pending,
  saved,
  problem,
  onSave,
  onDiscard,
  hasForm,
  nav,
  guard,
}: {
  dirty: boolean;
  pending: boolean;
  saved: boolean;
  problem: Problem | null;
  onSave: (then?: string) => void;
  onDiscard: () => void;
  hasForm: boolean;
  nav?: StepNavProps;
  guard: (e: React.MouseEvent) => void;
}) {
  const nextHref = nav?.next.review ? "#gate" : nav?.next.href;
  return (
    <div
      className="sticky bottom-0 z-10 -mx-4 space-y-2 border-t-2 border-olive/10 bg-cream/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur"
      data-testid="save-bar"
    >
      {problem && (
        <Notice tone="error">
          <p className="font-medium">{problem.error}</p>
          {problem.errors && problem.errors.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {problem.errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
        </Notice>
      )}
      <div className="grid grid-cols-2 items-center gap-3 sm:flex sm:flex-wrap">
        {nav?.back && (
          <Link href={nav.back.href} onClick={guard} className={`${buttonClass.quiet} w-full sm:w-auto`} data-testid="step-back">
            ‹ Back
          </Link>
        )}
        {hasForm && (
          <>
            <button type="button" className={`${nav ? buttonClass.secondary : buttonClass.primary} w-full sm:w-auto`} onClick={() => onSave()} disabled={!dirty || pending}>
              {pending ? "Saving…" : "Save"}
            </button>
            <button type="button" className={`${buttonClass.quiet} w-full sm:w-auto`} onClick={onDiscard} disabled={!dirty || pending}>
              Discard changes
            </button>
          </>
        )}
        {nav &&
          (dirty && !nav.next.review ? (
            <button type="button" className={`${buttonClass.primary} w-full sm:ml-auto sm:w-auto`} onClick={() => onSave(nav.next.href)} disabled={pending} data-testid="step-next">
              Save and next ›
            </button>
          ) : (
            <Link
              href={nextHref!}
              onClick={nav.next.review ? undefined : guard}
              className={`${buttonClass.primary} w-full sm:ml-auto sm:w-auto ${dirty && nav.next.review ? "pointer-events-none opacity-60" : ""}`}
              aria-disabled={dirty && nav.next.review ? true : undefined}
              data-testid="step-next"
            >
              {nav.next.review ? "Review the gate ›" : `Next: ${nav.next.label} ›`}
            </Link>
          ))}
        <p role="status" className="col-span-2 text-sm">
          {dirty ? <span className="rounded bg-tan/25 px-2 py-0.5 font-medium">Unsaved changes</span> : saved ? "Saved." : ""}
        </p>
      </div>
    </div>
  );
}

type ActionProps = {
  bundle: SiteBundle;
  token: string;
  dirty: boolean;
  pending: boolean;
  startTransition: (fn: () => Promise<void>) => void;
  after: (r: { ok: true } | ({ ok: false } & Problem)) => void;
};

/** Standards test with "variation sought" on failed standards (saved results only, not the preview). */
function Standards({ bundle, token, results, dirty, pending, startTransition, after }: ActionProps & { results: StoredResults | null }) {
  const [open, setOpen] = useState<string | null>(null);
  const [clause, setClause] = useState(DEFAULT_VARIATION_CLAUSE);
  const [note, setNote] = useState("");
  const devType = devTypeOf(bundle);
  const variations = readVariations(bundle.site.variations, devType) as Record<string, { clause: string; note: string } | undefined>;
  const id = bundle.site.id;
  if (!results?.standards) {
    return (
      <Section title="Standards test" id="standards">
        <Note>The standards can&apos;t be tested until the missing site values are filled in.</Note>
      </Section>
    );
  }
  const variable = (t: string) => configFor(devType).variableTests.includes(t);
  return (
    <div className="space-y-2">
      <RowGroup title="Standards test" id="standards" intro={dirty ? "Shows the saved site. Save your changes to update it." : undefined}>
        {results.standards.map((t) => {
          const v = variations[t.id];
          const canSeek = variable(t.id) && t.status !== "pass" && !t.variation;
          const body = (t.variation && v) || canSeek || open === t.id || !!t.unconfirmed?.length;
          return (
            <ValueRow key={t.id} id={`test-${t.id}`} fields={[`test:${t.id}`]} word={testWord(t)} label={t.label} value={<span className="font-normal text-olive/85">{t.detail}</span>}>
              {body ? (
                <>
                  {!!t.unconfirmed?.length && <RowNote>Relies on a value not yet confirmed, so it counts as unresolved.</RowNote>}
                  {t.variation && v && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-olive/85">
                        {t.variation === "not-needed" ? "Variation recorded but not needed: the test passes. " : ""}
                        {v.clause}: {v.note}
                      </p>
                      <button
                        type="button"
                        className={buttonClass.quiet}
                        disabled={dirty || pending}
                        onClick={() => startTransition(async () => after(await setVariationAction(id, token, t.id, null)))}
                      >
                        Clear variation
                      </button>
                    </div>
                  )}
                  {canSeek && open !== t.id && (
                    <button type="button" className={buttonClass.secondary} disabled={dirty || pending} onClick={() => setOpen(t.id)}>
                      Seek variation
                    </button>
                  )}
                  {open === t.id && (
                    <form
                      className="space-y-2 rounded-md border-2 border-tan bg-white/70 p-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        startTransition(async () => {
                          const r = await setVariationAction(id, token, t.id, { clause, note });
                          after(r);
                          if (r.ok) {
                            setOpen(null);
                            setNote("");
                          }
                        });
                      }}
                    >
                      <p className="font-medium" role="note">
                        {VARIATION_REMINDER}
                      </p>
                      <label className="block space-y-1">
                        <span>Clause</span>
                        <input className={inputClass} value={clause} onChange={(e) => setClause(e.target.value)} />
                      </label>
                      <label className="block space-y-1">
                        <span>Why a variation is justified (required)</span>
                        <textarea className={`${inputClass} min-h-24 py-2`} value={note} onChange={(e) => setNote(e.target.value)} required />
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <button type="submit" className={buttonClass.primary} disabled={pending}>
                          Record variation sought
                        </button>
                        <button type="button" className={buttonClass.quiet} onClick={() => setOpen(null)}>
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </>
              ) : undefined}
            </ValueRow>
          );
        })}
      </RowGroup>
      <Note>A failed standard with a variation sought counts as unresolved, so the verdict is Marginal at best instead of No-go.</Note>
    </div>
  );
}
