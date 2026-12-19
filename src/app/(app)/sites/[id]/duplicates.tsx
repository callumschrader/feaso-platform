"use client";

import { useState } from "react";
import { buttonClass } from "@/components/ui";
import { SourceLinks } from "@/components/source-link";
import { duplicatePairs } from "@/lib/research/dedupe";
import { shownLinks } from "@/lib/research/link-match";
import { money } from "@/lib/sites/format";
import { mergeChoice } from "@/lib/sites/merge-sales";
import type { SaleRow, SiteBundle } from "@/lib/sites/types";
import { keepBothSalesAction, mergeSalesAction } from "./actions";

/**
 * Possible duplicates on the Sales step (A2b): each flagged pair side by side
 * (address, date, price, sources) with "Same sale – merge" and "Not a
 * duplicate – keep both" (remembered, so the flag doesn't come back). Editors only; the
 * server checks everything again (mergeSales). After a merge the page
 * refreshes, so the row words, the step list, the rail, the overview and the
 * gate all follow.
 */

type Result = { ok: true } | { ok: false; error: string; errors?: string[] };

type Props = {
  bundle: SiteBundle;
  token: string;
  dirty: boolean;
  pending: boolean;
  startTransition: (fn: () => Promise<void>) => void;
  after: (r: Result) => void;
};

const day = (iso: string | null, precision?: string) => {
  if (!iso) return "No date";
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d || 1));
  return date.toLocaleDateString("en-AU", { timeZone: "UTC", ...(precision === "month" ? { month: "long", year: "numeric" } : { day: "numeric", month: "short", year: "numeric" }) });
};

export function DuplicatePairs(props: Props) {
  const byId = new Map(props.bundle.sales.map((s) => [s.id, s]));
  const pairs = duplicatePairs(props.bundle.sales);
  if (!pairs.length) return null;
  return (
    <section id="duplicates" aria-label="Possible duplicates" className="scroll-mt-20 space-y-3 rounded-xl border-2 border-tan/60 bg-white/60 p-3" data-testid="duplicate-pairs">
      <h3 className="text-lg font-semibold">Possible duplicates ({pairs.length})</h3>
      <p className="text-sm text-olive/80">Check each pair against its sources. If they&apos;re the same sale, merge them into one row; if not, keep both and the flag won&apos;t come back.</p>
      {props.dirty && <p className="text-sm font-medium">Save or discard your changes first.</p>}
      <ul className="space-y-3">
        {pairs.map(([a, b]) => (
          <Pair key={`${a}:${b}`} a={byId.get(a)!} b={byId.get(b)!} {...props} />
        ))}
      </ul>
    </section>
  );
}

function Pair({ a, b, bundle, token, dirty, pending, startTransition, after }: Props & { a: SaleRow; b: SaleRow }) {
  const choice = mergeChoice(a, b);
  const [keep, setKeep] = useState(choice.keepable[0]);
  const [price, setPrice] = useState<"keep" | "other">("keep");
  const kept = keep === a.id ? a : b;
  const other = keep === a.id ? b : a;
  const name = `pair-${a.id}-${b.id}`;
  return (
    <li className="space-y-3 rounded-lg border-2 border-olive/10 bg-cream/60 p-3 text-sm" data-pair={`${a.id}:${b.id}`}>
      <div className="grid gap-3 sm:grid-cols-2">
        {[a, b].map((s) => {
          const keepable = choice.keepable.includes(s.id);
          return (
            <div key={s.id} className={`space-y-1 rounded-md border-2 p-3 ${keep === s.id ? "border-olive bg-white/80" : "border-olive/15 bg-white/40"}`}>
              <p className="font-semibold">{s.address}</p>
              <p className="tabular-nums">
                {day(s.sold_date, s.sold_date_precision)} · <strong>{money(s.price)}</strong>
              </p>
              <p className="text-xs text-olive/75">
                {s.included ? "Used in the price" : "Not used in the price"}
                {s.accepted === false ? " · Unconfirmed" : ""}
              </p>
              <SourceLinks urls={shownLinks(s.source, [s.source_url, ...(s.source_urls ?? [])]).urls} fallback={<span className="text-xs text-olive/60">No source link</span>} />
              <label className={`flex min-h-11 items-center gap-2 ${keepable ? "" : "text-olive/50"}`}>
                <input type="radio" name={`${name}-keep`} className="size-5 accent-olive" checked={keep === s.id} disabled={!keepable} onChange={() => setKeep(s.id)} />
                {keepable ? "Keep this row" : "Can't keep: the other is used in the price"}
              </label>
            </div>
          );
        })}
      </div>
      {choice.differs && (
        <fieldset className="space-y-1">
          <legend className="font-medium">The price or date differs. Which should the kept row have?</legend>
          <label className="flex min-h-11 items-center gap-2">
            <input type="radio" name={`${name}-price`} className="size-5 accent-olive" checked={price === "keep"} onChange={() => setPrice("keep")} />
            Reject the other: keep {money(kept.price)}, {day(kept.sold_date, kept.sold_date_precision)}
          </label>
          <label className="flex min-h-11 items-center gap-2">
            <input type="radio" name={`${name}-price`} className="size-5 accent-olive" checked={price === "other"} onChange={() => setPrice("other")} />
            Accept the other: {money(other.price)}, {day(other.sold_date, other.sold_date_precision)}
          </label>
        </fieldset>
      )}
      <p className="text-xs text-olive/75">Merging keeps every source link and fills the kept row&apos;s empty details from the other, then removes the other row.</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={buttonClass.primary}
          disabled={dirty || pending}
          onClick={() => startTransition(async () => after(await mergeSalesAction(bundle.site.id, token, { keep: kept.id, remove: other.id, price })))}
          data-testid="merge-sales"
        >
          Same sale – merge
        </button>
        <button
          type="button"
          className={buttonClass.secondary}
          disabled={dirty || pending}
          onClick={() => startTransition(async () => after(await keepBothSalesAction(bundle.site.id, token, { a: a.id, b: b.id })))}
          data-testid="keep-both-sales"
        >
          Not a duplicate – keep both
        </button>
      </div>
    </li>
  );
}
