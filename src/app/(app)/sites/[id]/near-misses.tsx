"use client";

import { useState } from "react";
import { buttonClass, inputClass } from "@/components/ui";
import { SourceLink } from "@/components/source-link";
import { LINK_MISMATCH } from "@/lib/research/link-match";
import { money } from "@/lib/sites/format";
import { NEAR_MISS_TEXT, openNearMisses, readNearMisses, type NearMissView } from "@/lib/sites/near-misses";
import type { SiteBundle } from "@/lib/sites/types";
import { addNearMissSaleAction } from "./actions";

/**
 * Near misses on the Sales step (research improvements part 2): sales the
 * latest research run found just outside what a comparable needs. Never
 * added automatically: "Add as sale…" opens a form pre-filled from the run,
 * the person completes the price (and checks the date), and the server adds
 * it as an unconfirmed research sale with the price recorded as entered by
 * hand. Ones already on file are hidden.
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

export function NearMisses(props: Props) {
  const run = props.bundle.researchRun;
  const open = run ? openNearMisses(readNearMisses(run.step_claude), props.bundle.sales) : [];
  if (!run || !open.length) return null;
  return (
    <section id="near-misses" aria-label="Near misses" className="scroll-mt-20 space-y-3 rounded-xl border-2 border-olive/15 bg-white/60 p-3" data-testid="near-misses">
      <h3 className="text-lg font-semibold">Near misses ({open.length})</h3>
      <p className="text-sm text-olive/80">
        The last research run found these just outside what a comparable needs. None is added on its own: if one is worth using, add it with its price. It arrives unconfirmed and not used in the price.
      </p>
      {props.dirty && <p className="text-sm font-medium">Save or discard your changes before adding a sale.</p>}
      <ul className="space-y-3">
        {open.map(({ index, nm }) => (
          <Miss key={`${index}:${nm.address}`} runId={run.id} index={index} nm={nm} {...props} />
        ))}
      </ul>
    </section>
  );
}

const field = `${inputClass} min-w-0 px-2 text-sm`;
const str = (v: number | null) => (v === null ? "" : String(v));
const num = (v: string) => {
  const t = v.replace(/[$,\s]/g, "");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};

function Miss({ runId, index, nm, bundle, token, dirty, pending, startTransition, after }: Props & { runId: string; index: number; nm: NearMissView }) {
  const [adding, setAdding] = useState(false);
  const [v, setV] = useState({
    price: str(nm.price),
    soldDate: nm.soldDate ?? "",
    beds: str(nm.beds),
    baths: "",
    cars: "",
    land: str(nm.land),
    gfa: str(nm.gfa),
    adjustmentPct: "0",
    adjReason: "",
  });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const id = `nm-${index}`;
  const submit = () =>
    startTransition(async () =>
      after(
        await addNearMissSaleAction(bundle.site.id, token, {
          runId,
          index,
          address: nm.address,
          price: num(v.price),
          soldDate: v.soldDate,
          precision: nm.precision === "month" && v.soldDate === nm.soldDate ? "month" : "day",
          beds: num(v.beds),
          baths: num(v.baths),
          cars: num(v.cars),
          land: num(v.land),
          gfa: num(v.gfa),
          adjustmentPct: num(v.adjustmentPct) ?? 0,
          adjReason: v.adjReason,
        }),
      ),
    );
  return (
    <li className="space-y-2 rounded-lg border-2 border-olive/10 bg-cream/60 p-3 text-sm" data-near-miss={index}>
      <p className="font-semibold">{nm.address}</p>
      <p>
        <span className="rounded bg-tan/25 px-1.5 text-xs font-medium">{NEAR_MISS_TEXT[nm.reason]}</span>
        {nm.note && nm.note !== NEAR_MISS_TEXT[nm.reason] && <span className="ml-2 text-olive/80">{nm.note}</span>}
      </p>
      <p className="tabular-nums text-olive/80">
        {nm.price !== null ? money(nm.price) : "No published price"}
        {nm.soldDate && ` · sold ${nm.soldDate}`}
        {nm.beds !== null && ` · ${nm.beds} bed`}
        {nm.gfa !== null && ` · ${Math.round(nm.gfa)} m²`}
      </p>
      {nm.description && <p className="text-olive/80">{nm.description}</p>}
      {nm.url && <SourceLink url={nm.url} />}
      {nm.linkDropped && <p className="text-xs text-olive/70">No link: {LINK_MISMATCH}.</p>}
      {!adding ? (
        <button type="button" className={buttonClass.secondary} disabled={dirty || pending} onClick={() => setAdding(true)} data-testid="near-miss-add">
          Add as sale…
        </button>
      ) : (
        <form
          className="space-y-2 rounded-md border-2 border-olive/15 bg-white/80 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          data-testid="near-miss-form"
        >
          <p className="text-xs text-olive/75">Check the details against the source. The price you enter is recorded as entered by hand; {nm.url ? "the link stays the research source" : "there is no source link, so add one on the sale afterwards"}.</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <label className="space-y-1">
              <span>Price $ (required)</span>
              <input id={`${id}-price`} required inputMode="decimal" className={`${field} text-right tabular-nums`} value={v.price} onChange={set("price")} />
            </label>
            <label className="space-y-1">
              <span>Sold (required)</span>
              <input id={`${id}-date`} required type="date" className={field} value={v.soldDate} onChange={set("soldDate")} />
            </label>
            {(
              [
                ["beds", "Beds"],
                ["baths", "Baths"],
                ["cars", "Cars"],
                ["land", "Land m²"],
                ["gfa", "GFA m²"],
                ["adjustmentPct", "Adjust %"],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="space-y-1">
                <span>{label}</span>
                <input inputMode="decimal" className={`${field} text-right tabular-nums`} value={v[k]} onChange={set(k)} />
              </label>
            ))}
          </div>
          <label className="block space-y-1">
            <span>Reason for the adjustment</span>
            <input className={field} value={v.adjReason} maxLength={200} onChange={set("adjReason")} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={buttonClass.primary} disabled={dirty || pending} data-testid="near-miss-save">
              Add this sale
            </button>
            <button type="button" className={buttonClass.quiet} onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </li>
  );
}
