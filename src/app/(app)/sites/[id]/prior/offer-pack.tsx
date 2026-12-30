"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import { DEFAULT_MIN_MARGIN, TEXT_MAX } from "@/lib/sites/offer";
import type { Condition } from "@/lib/sites/offer-conditions";
import { conditionsText, INTERNAL, SOLICITOR, type PriceTable } from "@/lib/sites/offer-pack";
import type { OfferRisk } from "@/lib/sites/offer-risks";
import { TARGET_MAX, TARGET_MIN, TARGET_STEP } from "@/lib/sites/settings-limits";
import { useOpensFiles } from "../live-stage";
import { openPackAction, saveOfferAction, savePackAction } from "./actions";

type Pack = { id: string; version: number; saved: string; current: boolean };
type Props = {
  siteId: string;
  token: string;
  editable: boolean;
  /** The site's own margins; null = the default. */
  target: number | null;
  min: number | null;
  orgTarget: number;
  prices: PriceTable | null;
  conditions: Condition[];
  risks: OfferRisk[];
  typed: string[];
  packs: Pack[];
};
type Failed = { ok: false; error: string; errors?: string[] };
const BROKE: Failed = { ok: false, error: "Something went wrong. Try again." };
const SEVERITY: Record<OfferRisk["severity"], string> = { HIGH: "border-[#8f3a25] text-[#8f3a25]", MEDIUM: "border-[#7a4a0e] text-[#7a4a0e]", LOW: "border-olive/40 text-olive" };

/** The offer pack (C3): margins and prices, conditions with ticks, risk register, then saved versions. */
export function OfferPack({ siteId, token, editable, target, min, orgTarget, prices, conditions, risks, typed, packs }: Props) {
  const opens = useOpensFiles();
  const router = useRouter();
  const [margins, setMargins] = useState({ target: target?.toString() ?? "", min: min?.toString() ?? "" });
  const [list, setList] = useState(conditions);
  const [mitigations, setMitigations] = useState<Record<string, string>>(() => Object.fromEntries(risks.filter((r) => r.edited).map((r) => [r.key, r.mitigation])));
  const [dirty, setDirty] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [link, setLink] = useState<{ id: string; url: string } | null>(null);
  const [pending, start] = useTransition();
  // Suggestions nobody has saved yet carry nothing to the gate: saving is worth doing even with no change.
  const unsavedTicks = conditions.some((c) => !c.saved);
  useEffect(() => {
    if (!link) return;
    const id = setTimeout(() => setLink(null), 55_000);
    return () => clearTimeout(id);
  }, [link]);

  const change = (fn: () => void) => {
    fn();
    setDirty(true);
    setChecking(false);
  };
  const set = (key: string, patch: Partial<Condition>) => change(() => setList((l) => l.map((c) => (c.key === key ? { ...c, ...patch } : c))));
  const run = (fn: () => Promise<{ ok: true } | Failed>, done: () => void) =>
    start(async () => {
      const r = await fn().catch(() => BROKE);
      setProblems(r.ok ? [] : (r.errors ?? [r.error]));
      if (!r.ok) return;
      done();
      router.refresh();
    });
  const save = () =>
    run(
      () => saveOfferAction(siteId, token, { target: margins.target, min: margins.min, conditions: list.map(({ key, text, include }) => ({ key, text, include })), mitigations }),
      () => setDirty(false),
    );
  const open = (id: string) =>
    start(async () => {
      const r = await openPackAction(siteId, id).catch(() => BROKE);
      setProblems(r.ok ? [] : [r.error]);
      setLink(r.ok ? { id, url: r.url } : null);
    });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(conditionsText(list.filter((c) => c.include)));
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      setProblems(["Couldn't copy: your browser blocked it."]);
    }
  };
  const categories = [...new Set(list.map((c) => c.category))];

  return (
    <div className="space-y-5" data-testid="offer-pack" data-unsaved={dirty ? "true" : undefined}>
      <div className="space-y-3 rounded-lg border-2 border-olive/10 bg-white/50 p-4">
        <h3 className="font-semibold">Max offer and walk-away price</h3>
        {editable && (
          <div className="flex flex-wrap gap-4">
            <Margin id="offer-target" label="Target margin (%)" hint={`Blank uses the organisation's ${orgTarget}%`} value={margins.target} min={TARGET_MIN} onChange={(v) => change(() => setMargins((m) => ({ ...m, target: v })))} />
            <Margin id="offer-min" label="Minimum margin (%)" hint={`Blank uses ${DEFAULT_MIN_MARGIN}%`} value={margins.min} min={0} onChange={(v) => change(() => setMargins((m) => ({ ...m, min: v })))} />
          </div>
        )}
        {prices ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[32rem] text-sm tabular-nums" data-testid="offer-prices">
                <thead>
                  <tr className="border-b-2 border-olive/20">
                    <th scope="col" className="py-2 text-left font-medium">
                      <span className="sr-only">Figure</span>
                    </th>
                    {prices.columns.map((c) => (
                      <th key={c} scope="col" className="py-2 pl-3 text-right font-semibold">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-olive/10">
                  {prices.rows.map((r, n) => (
                    <tr key={r.label}>
                      <th scope="row" className="py-2 text-left font-normal">
                        {r.label}
                      </th>
                      {r.values.map((v, i) => (
                        <td key={i} className={`py-2 pl-3 text-right ${n ? "" : "font-semibold"}`}>
                          {v}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {prices.notes.map((n) => (
              <p key={n} className="text-sm">
                {n}
              </p>
            ))}
            {dirty && <p className="text-sm text-olive/75">Prices update when you save.</p>}
          </>
        ) : (
          <p className="text-sm">The figures don&apos;t calculate yet: fill in what&apos;s missing in the full feasibility.</p>
        )}
      </div>

      <div className="space-y-3 rounded-lg border-2 border-olive/10 bg-white/50 p-4" data-testid="offer-conditions">
        <h3 className="font-semibold">Recommended conditions</h3>
        <p className="text-sm text-olive/80">{SOLICITOR} Once saved, a ticked condition counts as done at the gate for the open item it covers. A deal-breaker still needs a waiver with a reason.</p>
        {categories.map((cat) => (
          <fieldset key={cat} className="space-y-1">
            <legend className="text-sm font-semibold">{cat}</legend>
            <ul className="divide-y divide-olive/10">
              {list.filter((c) => c.category === cat).map((c) => (
                <li key={c.key} className="space-y-1 py-2 text-sm" data-condition={c.key} data-include={c.include}>
                  <div className="flex items-start gap-3">
                    <label className="flex min-h-11 min-w-11 shrink-0 items-center justify-center">
                      <input type="checkbox" className="h-5 w-5 accent-olive" checked={c.include} disabled={!editable} onChange={(e) => set(c.key, { include: e.target.checked })} />
                      <span className="sr-only">Include in offer: {c.text}</span>
                    </label>
                    <div className="min-w-0 flex-1 space-y-1">
                      {editable ? (
                        <textarea aria-label="Condition wording" className={`${inputClass} min-h-14 py-2 text-sm`} rows={2} maxLength={TEXT_MAX} value={c.text} onChange={(e) => set(c.key, { text: e.target.value })} />
                      ) : (
                        <p className="break-words">{c.text}</p>
                      )}
                      <p className="break-words text-olive/75">
                        {c.from}
                        {c.dealBreaker && <span className="font-medium text-[#8f3a25]"> · Doesn&apos;t clear the gate: it needs a waiver</span>}
                      </p>
                    </div>
                    {editable && (c.custom || c.resolved) && (
                      <button type="button" className={buttonClass.quiet} onClick={() => change(() => setList((l) => l.filter((x) => x.key !== c.key)))}>
                        Remove
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </fieldset>
        ))}
        <div className="flex flex-wrap gap-2">
          {editable && (
            <button type="button" className={buttonClass.secondary} onClick={() => change(() => setList((l) => [...l, { key: `custom:${crypto.randomUUID()}`, category: "Other", text: "", from: "Added by hand", include: true, edited: true, custom: true, saved: false, resolved: false, dealBreaker: false, covers: [] }]))}>
              Add a condition
            </button>
          )}
          <button type="button" className={buttonClass.quiet} onClick={copy}>
            {copied ? "Copied" : "Copy conditions"}
          </button>
        </div>
      </div>

      <div className="space-y-3 rounded-lg border-2 border-olive/10 bg-white/50 p-4" data-testid="offer-risks">
        <h3 className="font-semibold">Risk register</h3>
        <ul className="divide-y divide-olive/10">
          {risks.map((r) => (
            <li key={r.key} className="space-y-1 py-3 text-sm" data-risk={r.key} data-severity={r.severity}>
              <p className="flex flex-wrap items-center gap-2">
                <span className={`rounded border px-1.5 text-xs font-semibold ${SEVERITY[r.severity]}`}>{r.severity}</span>
                <span className="font-medium">{r.title}</span>
              </p>
              <p className="break-words">{r.detail}</p>
              {r.effect && <p className="break-words tabular-nums">Effect: {r.effect}</p>}
              {editable ? (
                <label className="block space-y-1">
                  <span className="text-olive/75">Mitigation</span>
                  <input
                    className={inputClass}
                    maxLength={TEXT_MAX}
                    value={mitigations[r.key] ?? r.mitigation}
                    onChange={(e) => change(() => setMitigations((m) => ({ ...m, [r.key]: e.target.value })))}
                  />
                </label>
              ) : (
                <p className="break-words">Mitigation: {r.mitigation}</p>
              )}
            </li>
          ))}
        </ul>
      </div>

      {problems.length > 0 && (
        <Notice tone="error">
          <ul>
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Notice>
      )}

      {editable && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={buttonClass.primary} disabled={pending || (!dirty && !unsavedTicks)} onClick={save} data-testid="save-offer">
              {pending ? "Working…" : "Save offer"}
            </button>
            <button type="button" className={buttonClass.secondary} disabled={pending || dirty || unsavedTicks || !prices} onClick={() => setChecking(true)} data-testid="check-pack">
              Save offer pack (PDF)…
            </button>
            {dirty && (
              <button type="button" className={buttonClass.quiet} disabled={pending} onClick={() => window.location.reload()}>
                Discard changes
              </button>
            )}
          </div>
          {(dirty || unsavedTicks) && <p className="text-sm text-olive/75">Save the offer first: the conditions&apos; ticks count only once they&apos;re saved.</p>}
        </div>
      )}

      {checking && (
        <div className="space-y-3 rounded-lg border-2 border-tan bg-white/70 p-4 text-sm" data-testid="pack-check">
          <p className="font-medium">Check there are no people&apos;s names below. The PDF prints this text as typed; emails and phone numbers are already taken out.</p>
          <ul className="list-disc space-y-1 pl-5">
            {typed.map((t, i) => (
              <li key={i} className="break-words">
                {t}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass.primary} disabled={pending} onClick={() => run(() => savePackAction(siteId, token), () => setChecking(false))} data-testid="save-pack">
              {pending ? "Saving…" : "No names: save the PDF"}
            </button>
            <button type="button" className={buttonClass.quiet} onClick={() => setChecking(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="space-y-2" data-testid="offer-packs">
        <h3 className="font-semibold">Saved offer packs</h3>
        <p className="text-sm text-olive/80">{INTERNAL}. Only people who can edit the site can open the PDFs.</p>
        {packs.length === 0 ? (
          <p className="text-sm">None yet.</p>
        ) : (
          <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50">
            {packs.map((p, i) => (
              <li key={p.id} className="flex min-h-11 flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm" data-pack={p.version} data-current={p.current}>
                <span>
                  Version {p.version}, {p.saved}
                  <span className="text-olive/75"> · {p.current ? "Up to date" : i === 0 ? "Out of date: the site has changed since" : "Earlier version"}</span>
                </span>
                {opens &&
                  (link?.id === p.id ? (
                    <a className={buttonClass.secondary} href={link.url} target="_blank" rel="noopener noreferrer">
                      Open the PDF
                    </a>
                  ) : (
                    <button type="button" className={buttonClass.quiet} disabled={pending} onClick={() => open(p.id)}>
                      Get a link (60 seconds)
                    </button>
                  ))}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Margin({ id, label, hint, value, min, onChange }: { id: string; label: string; hint: string; value: string; min: number; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      <input id={id} type="number" inputMode="decimal" step={TARGET_STEP} min={min} max={TARGET_MAX} className={`${inputClass} max-w-40`} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={`${id}-hint`} />
      <p id={`${id}-hint`} className="text-sm text-olive/70">
        {hint}
      </p>
    </div>
  );
}
