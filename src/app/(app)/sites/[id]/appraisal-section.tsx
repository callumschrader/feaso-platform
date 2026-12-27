"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { buttonClass, Notice } from "@/components/ui";
import type { DocumentGroup } from "@/lib/sites/documents-view";
import { fullHref } from "@/lib/sites/routes";
import { readAppraisal } from "@/lib/sites/sale-price";
import type { SiteBundle } from "@/lib/sites/types";
import { AppraisalRow, type People } from "./price-breakdown";
import { applyAppraisalAction, removeAppraisalAction } from "./prior/actions";
import { DocumentList } from "./prior/documents";
import { RowNumber, RowSelect, RowText } from "./value-row";

/** Sales evidence from an appraisal or valuation (D2), on the Sales step: upload, read, review, apply. */
export function AppraisalSection({ siteId, token, bundle, people, group, editable, available }: { siteId: string; token: string; bundle: SiteBundle; people: People; group: DocumentGroup | null; editable: boolean; available: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const applied = readAppraisal(bundle.scenario?.appraisal);
  const remove = () => {
    if (document.querySelector("[data-unsaved='true']")) return setError("Save or discard your changes first.");
    startTransition(async () => {
      const r = await removeAppraisalAction(siteId, token).catch(() => ({ ok: false as const, error: "Couldn't reach the server. Try again." }));
      setError(r.ok ? null : r.error);
      if (r.ok) router.refresh();
    });
  };
  return (
    <div className="space-y-3" data-testid="appraisal-section">
      <AppraisalRow bundle={bundle} people={people}>
        {editable && applied && (
          <button type="button" className={buttonClass.quiet} disabled={pending} onClick={remove}>
            {pending ? "Saving…" : "Remove the appraisal"}
          </button>
        )}
      </AppraisalRow>
      {error && <Notice tone="error">{error}</Notice>}
      {group ? (
        <div className="space-y-2 rounded-lg border-2 border-olive/10 bg-white/50 p-4">
          <p className="text-sm text-olive/80">An agent&apos;s appraisal or a valuer&apos;s valuation of the finished dwellings can stand in for 3 confirmed sales. Claude reads it, you check it, then apply it. It never changes the price.</p>
          <DocumentList siteId={siteId} group={group} editable={editable} available={available} />
        </div>
      ) : (
        <Notice tone="error">Couldn&apos;t load the appraisals. Reload to try again.</Notice>
      )}
    </div>
  );
}

export type AppraisalStart = { kind: string; value: number | null; low: number | null; high: number | null; gfa: number | null; issued: string | null };
const text = (v: number | null) => (v === null ? "" : String(v));
const figure = (v: string): number | null => (v.trim() === "" ? null : Number(v.replace(/[\s,$]/g, "")));

/** The form on an appraisal's review page: check the figures, then apply. */
export function AppraisalForm({ siteId, token, runId, start, setAside }: { siteId: string; token: string; runId: string; start: AppraisalStart; setAside: (siteId: string, token: string, runId: string) => Promise<{ ok: true } | { ok: false; error: string }> }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [problems, setProblems] = useState<string[]>([]);
  const [f, setF] = useState({ kind: start.kind, value: text(start.value), low: text(start.low), high: text(start.high), gfa: text(start.gfa), issued: start.issued ?? "" });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string; errors?: string[] }>) =>
    startTransition(async () => {
      const r = await fn().catch(() => ({ ok: false as const, error: "Couldn't reach the server. Try again.", errors: undefined }));
      if (!r.ok) return setProblems(r.errors ?? [r.error]);
      router.push(fullHref(siteId, "sales", "appraisal"));
    });
  const request = () => ({ runId, kind: f.kind, value: figure(f.value), low: figure(f.low), high: figure(f.high), gfa: figure(f.gfa), issued: f.issued || null });
  return (
    <form
      className="space-y-3 rounded-lg border-2 border-olive/10 bg-white/50 p-4 text-sm"
      data-testid="appraisal-form"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => applyAppraisalAction(siteId, token, request()));
      }}
    >
      <RowSelect id="appraisal-kind" label="What is it?" value={f.kind} options={[["", "Choose"], ["agent", "Agent's appraisal"], ["valuer", "Valuer's valuation"]]} onChange={set("kind")} />
      <RowNumber id="appraisal-value" label="Value per dwelling" unit="$" value={f.value} onChange={set("value")} hint={start.low && start.high && !f.value ? undefined : "For one finished dwelling. Where it gives only a range, this starts at the middle"} />
      <RowNumber id="appraisal-low" label="Bottom of the range (if any)" unit="$" value={f.low} onChange={set("low")} />
      <RowNumber id="appraisal-high" label="Top of the range (if any)" unit="$" value={f.high} onChange={set("high")} />
      <RowNumber id="appraisal-gfa" label="Floor area it's for" unit="m²" value={f.gfa} onChange={set("gfa")} hint="Leave blank if it doesn't say: today's product is assumed" />
      <RowText id="appraisal-issued" type="date" label="Date on it" value={f.issued} onChange={set("issued")} />
      <p className="text-olive/80">Applying records it as the price&apos;s evidence. The price itself doesn&apos;t change.</p>
      {problems.length > 0 && (
        <Notice tone="error">
          <ul>
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Notice>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={buttonClass.primary} disabled={pending}>
          {pending ? "Saving…" : "Apply"}
        </button>
        <button type="button" className={buttonClass.quiet} disabled={pending} onClick={() => run(() => setAside(siteId, token, runId))}>
          Set aside
        </button>
      </div>
    </form>
  );
}
