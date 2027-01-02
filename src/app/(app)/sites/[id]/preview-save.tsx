"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { verdictLabel } from "@/components/feaso/bits";
import { Notice } from "@/components/ui";
import type { EvidenceFigures, EvidencePreview } from "@/lib/sites/evidence-run";
import { money, pct } from "@/lib/sites/format";

/** Checking an answer before and after, then saving it. Shared by Prior to offer and the Pathway step. */
export type Failed = { ok: false; error: string; errors?: string[] };
export const problemsOf = (r: Failed) => r.errors ?? [r.error];

export function Problems({ list }: { list: string[] }) {
  return list.length ? (
    <Notice tone="error">
      <ul>
        {list.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </Notice>
  ) : null;
}

/** Before and after: the site's figures, then the lot-pattern tests of each option. */
export function EvidenceChange({ before, after, notes = [] }: { before: EvidenceFigures; after: EvidenceFigures; notes?: string[] }) {
  const verdict = (f: EvidenceFigures) => (f.incomplete ? "Incomplete" : verdictLabel(f.verdict));
  const rows: [string, string, string][] = [
    ["Verdict", verdict(before), verdict(after)],
    ["Margin on cost", pct(before.marginOnCost), pct(after.marginOnCost)],
    ["Max offer", money(before.maxOffer), money(after.maxOffer)],
    ["Recommended pathway", before.pathway ?? "None", after.pathway ?? "None"],
    ...after.pattern.map((a, i): [string, string, string] => {
      const b = before.pattern.find((x) => x.option === a.option && x.test.split(" (")[0] === a.test.split(" (")[0]) ?? before.pattern[i];
      const line = (x: typeof a | undefined) => (x ? `${x.detail}, ${x.result === "pass" ? "passes" : x.result === "unconfirmed" ? "Unconfirmed" : x.result}` : "—");
      return [`${a.option}: ${a.test.split(" (")[0]}`, line(b), line(a)];
    }),
  ];
  return (
    <div className="space-y-2">
      <dl className="divide-y divide-olive/10" data-testid="evidence-change">
        {rows.map(([label, was, now]) => (
          <div key={label} className="flex flex-wrap justify-between gap-x-4 py-2 text-sm" data-changed={was !== now}>
            <dt>{label}</dt>
            <dd className="tabular-nums">
              {was === now ? (
                <>{now} (no change)</>
              ) : (
                <>
                  {was} → <strong>{now}</strong>
                </>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {notes.map((x) => (
        <p key={x} className="text-sm">
          {x}
        </p>
      ))}
    </div>
  );
}

/** Preview, then save: the pattern every form here follows. */
export function usePreviewSave<T>(siteId: string, token: string, preview: (s: string, t: string, r: T) => Promise<EvidencePreview | Failed>, save: (s: string, t: string, r: T) => Promise<{ ok: true } | Failed>, done: () => void) {
  const router = useRouter();
  const [result, setResult] = useState<EvidencePreview | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [pending, start] = useTransition();
  const check = (request: T) =>
    start(async () => {
      const r = await preview(siteId, token, request).catch((): Failed => ({ ok: false, error: "Something went wrong. Try again." }));
      setResult(r.ok ? r : null);
      setProblems(r.ok ? [] : problemsOf(r));
    });
  const commit = (request: T) =>
    start(async () => {
      const r = await save(siteId, token, request).catch((): Failed => ({ ok: false, error: "Something went wrong. Try again." }));
      if (!r.ok) return setProblems(problemsOf(r));
      setResult(null);
      setProblems([]);
      done();
      router.refresh();
    });
  return { result, setResult, problems, setProblems, pending, check, commit, start };
}
