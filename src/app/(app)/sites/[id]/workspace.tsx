"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import { Note, Section, TestPill } from "@/components/feaso/bits";
import { FullResults, PhoneSummary, QuickResults, type ResultsSource } from "@/components/feaso/results";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import { configFor, devTypeOf } from "@/lib/sites/dev-types";
import { applyEdit, DEFAULT_VARIATION_CLAUSE, SITE_STATUSES, VARIATION_REMINDER, type SiteEdit } from "@/lib/sites/edit";
import { buildEngineRequest, readVariations } from "@/lib/sites/engine-request";
import { stillToResolve } from "@/lib/sites/flags";
import { statusLabel } from "@/lib/sites/labels";
import { evaluateSite, type StoredResults } from "@/lib/sites/results";
import { fullHref, quickHref } from "@/lib/sites/routes";
import type { SiteBundle } from "@/lib/sites/types";
import { saveTabAction, setModeAction, setStatusAction, setVariationAction } from "./actions";
import { TabBar } from "./tab-bar";
import { type Tab } from "./tabs";
import { CostsForm, FinanceForm, ProductForm, QuickForm, SalesForm, SiteForm, type FormProps } from "./forms";

/**
 * The site page for someone who can edit it (Admins; Analysts on sites they
 * created). Editing one tab at a time with a live preview: results recalculate
 * in the browser as you type, "Unsaved changes" shows until you save or
 * discard, and leaving with unsaved changes asks first. Saving goes through
 * the server actions, which check everything again.
 */


type Props = {
  bundle: SiteBundle;
  token: string;
  view: "quick" | "full";
  tab: Tab;
  results: StoredResults | null;
  source: ResultsSource;
  stale: boolean;
  /** Planning lookup panel (5a), above the quick screen. Research has its own page (A1). */
  planning: ReactNode;
};

type Problem = { error: string; errors?: string[] };

const FORMS: Record<Tab, (p: FormProps) => ReactNode> = {
  site: SiteForm,
  product: ProductForm,
  sales: SalesForm,
  costs: CostsForm,
  finance: FinanceForm,
};

export function SiteWorkspace({ bundle, token, view, tab, results, source, stale, planning }: Props) {
  const router = useRouter();
  const [draft, setDraft] = useState<SiteEdit | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const dirty = draft !== null;
  const editTab = view === "quick" ? "quick" : tab;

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
      return { results: evaluateSite(applied), inputs: buildEngineRequest(applied).inputs, researchStatus: applied.site.research_status };
    } catch {
      return null;
    }
  }, [bundle, draft]);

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
  const save = () => {
    if (!draft) return;
    setSaved(false);
    startTransition(async () => after(await saveTabAction(bundle.site.id, token, editTab, draft)));
  };
  const guard = (e: React.MouseEvent) => {
    if (dirty && !window.confirm("You have unsaved changes. Leave without saving them?")) e.preventDefault();
  };

  const Form = editTab === "quick" ? QuickForm : FORMS[editTab];
  const resultsPanel =
    view === "quick" ? (
      <QuickResults results={shown} source={shownSource} exit={exit} flags={flags} stale={!preview && stale} />
    ) : (
      <FullResults results={shown} source={shownSource} exit={exit} flags={flags} stale={!preview && stale} />
    );

  return (
    <div className="space-y-6">
      <HeaderActions
        bundle={bundle}
        token={token}
        dirty={dirty}
        pending={pending}
        startTransition={startTransition}
        after={after}
        onModeChanged={(mode) => router.push(mode === "full" ? fullHref(bundle.site.id) : quickHref(bundle.site.id))}
      />

      <PhoneSummary results={shown} view={view} stale={!preview && stale} preview={!!preview} />

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]" data-view={view}>
        <div className="min-w-0 space-y-6">
          {view === "full" && <TabBar siteId={bundle.site.id} tab={tab} onNavigate={guard} />}

          {editTab === "quick" && planning}
          <Form key={`${token}-${formKey}`} bundle={bundle} inputs={inputs} onDraft={setDraft} />
          {editTab === "site" && (
            <Standards bundle={bundle} token={token} results={results} dirty={dirty} pending={pending} startTransition={startTransition} after={after} />
          )}
          <SaveBar dirty={dirty} pending={pending} saved={saved} problem={problem} onSave={save} onDiscard={discard} />
        </div>
        <aside id="results" aria-label={view === "quick" ? "Quick screen result" : "Results"} className="scroll-mt-4 lg:sticky lg:top-4 lg:self-start">
          {resultsPanel}
        </aside>
      </div>
    </div>
  );
}

function SaveBar({
  dirty,
  pending,
  saved,
  problem,
  onSave,
  onDiscard,
}: {
  dirty: boolean;
  pending: boolean;
  saved: boolean;
  problem: Problem | null;
  onSave: () => void;
  onDiscard: () => void;
}) {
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
        <button type="button" className={`${buttonClass.primary} w-full sm:w-auto`} onClick={onSave} disabled={!dirty || pending}>
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" className={`${buttonClass.quiet} w-full sm:w-auto`} onClick={onDiscard} disabled={!dirty || pending}>
          Discard changes
        </button>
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

/**
 * Status and quick ↔ full. The button follows the saved mode (either page can
 * be open for either mode) and then goes to the matching page. Disabled while
 * there are unsaved changes, so they can't be lost or conflict.
 */
function HeaderActions({ bundle, token, dirty, pending, startTransition, after, onModeChanged }: ActionProps & { onModeChanged: (mode: "quick" | "full") => void }) {
  const id = bundle.site.id;
  const setMode = (mode: "quick" | "full") =>
    startTransition(async () => {
      const r = await setModeAction(id, token, mode);
      after(r);
      if (r.ok) onModeChanged(mode);
    });
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="space-y-1">
        <label htmlFor="site-status" className="block text-sm font-medium">
          Status
        </label>
        <select
          id="site-status"
          className={`${inputClass} w-56`}
          value={bundle.site.status}
          disabled={dirty || pending}
          onChange={(e) => {
            const status = e.target.value;
            startTransition(async () => after(await setStatusAction(id, token, status)));
          }}
        >
          {SITE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {statusLabel(s)}
            </option>
          ))}
        </select>
      </div>
      {bundle.scenario?.mode !== "full" ? (
        <button type="button" className={buttonClass.primary} disabled={dirty || pending || !bundle.scenario} onClick={() => setMode("full")}>
          Move to full analysis
        </button>
      ) : (
        <button type="button" className={buttonClass.secondary} disabled={dirty || pending || !bundle.scenario} onClick={() => setMode("quick")}>
          Back to quick screen
        </button>
      )}
      {dirty && <p className="text-sm text-olive/75">Save or discard your changes first.</p>}
    </div>
  );
}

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
    <Section title="Standards test" id="standards" intro={dirty ? "Shows the saved site. Save your changes to update it." : undefined}>
      <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50">
        {results.standards.map((t) => (
          <li key={t.id} className="space-y-2 px-3 py-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{t.label}</span>
              <span className="flex flex-wrap items-center gap-3">
                <span className="tabular-nums text-olive/80">{t.detail}</span>
                <TestPill status={t.status} unconfirmed={!!t.unconfirmed?.length} variation={t.variation} />
              </span>
            </div>
            {t.variation && variations[t.id] && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-tan/10 px-2 py-1">
                <p className="text-olive/85">
                  {t.variation === "not-needed" ? "Variation recorded but not needed: the test passes. " : ""}
                  {variations[t.id]!.clause}: {variations[t.id]!.note}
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
            {variable(t.id) && t.status !== "pass" && !t.variation && open !== t.id && (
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
          </li>
        ))}
      </ul>
      <Note>A failed standard with a variation sought counts as unresolved, so the verdict is Marginal at best instead of No-go.</Note>
    </Section>
  );
}
