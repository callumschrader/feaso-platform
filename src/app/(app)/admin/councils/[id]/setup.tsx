"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import { areasIn, contributionsAreas, ruleAreas, type Area, type AreaMethod } from "@/lib/councils/areas";
import type { TestAddress } from "@/lib/councils/draft";
import { addAddressAction, deleteDraftAction, removeAddressAction, saveAreasAction, searchAction } from "../actions";
import { AreaFields } from "../area-fields";
import { useAction } from "../use-action";

/** While Claude works, the page asks again every 5 seconds. */
export function Poll({ on }: { on: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(id);
  }, [on, router]);
  return null;
}

const areaText = (method: AreaMethod, areas: Area[]) => (method === "suburbs" ? areas.map((a) => `${a.name}: ${(a.suburbs ?? []).join(", ")}`).join("\n") : (areas[0]?.name ?? ""));

export function Setup({ draftId, isUpdate, method, areas: every, addresses }: { draftId: string; isUpdate: boolean; method: AreaMethod; areas: Area[]; addresses: TestAddress[] }) {
  const areas = ruleAreas(every);
  const plans = contributionsAreas(every);
  const look = useAction();
  const save = useAction();
  const [address, setAddress] = useState("");
  const [m, setM] = useState(method);
  const [area, setArea] = useState(areaText(method, areas));
  const changed = m !== method || area.trim() !== areaText(method, areas);
  return (
    <div className="space-y-4 rounded-lg border-2 border-olive/10 bg-white/50 p-4">
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          look.run(() => addAddressAction(draftId, address), () => setAddress(""));
        }}
      >
        <label className="block space-y-1 text-sm">
          <span className="block font-medium">Test address</span>
          <input className={inputClass} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Street address and suburb" maxLength={200} />
        </label>
        <button type="submit" className={buttonClass.secondary} disabled={look.pending || address.trim().length < 5}>
          {look.pending ? "Looking up…" : "Look up (free)"}
        </button>
        {look.error && <Notice tone="error">{look.error}</Notice>}
      </form>
      {addresses.length > 0 && (
        <ul className="divide-y divide-olive/10 text-sm" data-testid="addresses">
          {addresses.map((a) => (
            <li key={a.address} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0">
                <span className="font-medium break-words">{a.address}</span>
                <span className="block text-olive/75">
                  {[a.lep, a.zone, a.localProvisions && `Clause map: ${a.localProvisions}`, a.fsr.length && `FSR Map: ${a.fsr.join(", ")}`, a.lotSize.length && `Lot Size Map: ${a.lotSize.join(", ")}`, a.suburb && `Suburb: ${a.suburb}`, plans.length > 0 && `Contributions: ${areasIn(plans, a.suburb).map((x) => (x.part ? `${x.name} (part of the suburb: check the plan's map)` : x.name)).join(" or ") || "in none of the areas"}`].filter(Boolean).join(" · ")}
                </span>
              </span>
              <button type="button" className={buttonClass.quiet} disabled={look.pending} onClick={() => look.run(() => removeAddressAction(draftId, a.address))} aria-label={`Remove ${a.address}`}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {isUpdate ? (
        <p className="text-sm text-olive/75">{areas[0] ? `For ${areas[0].name} only.` : "Areas stay as they are in the current pack."}</p>
      ) : (
        <div className="space-y-3 border-t border-olive/10 pt-3">
          <AreaFields method={m} area={area} onMethod={(x) => (setM(x), setArea(x === method ? areaText(method, areas) : ""))} onArea={setArea} />
          {changed && (
            <button type="button" className={buttonClass.secondary} disabled={save.pending} onClick={() => save.run(() => saveAreasAction(draftId, { areaMethod: m, area }))}>
              {save.pending ? "Saving…" : "Save areas"}
            </button>
          )}
          {save.error && <Notice tone="error">{save.error}</Notice>}
        </div>
      )}
    </div>
  );
}

export function Search({ draftId, council, running, busy, again, error, cost, available }: { draftId: string; council: string; running: boolean; busy: boolean; again: boolean; error: string | null; cost: string; available: boolean }) {
  const a = useAction();
  return (
    <div className="space-y-2">
      <button type="button" className={again ? buttonClass.secondary : buttonClass.primary} disabled={a.pending || busy || !available} onClick={() => a.run(() => searchAction(draftId))}>
        {running ? "Searching…" : again ? "Search again" : `Find documents for ${council}`}
      </button>
      <p className="text-sm text-olive/75">{available ? cost : "Claude isn't set up on this server."}</p>
      {running && (
        <p role="status" className="text-sm">
          Claude is searching. This takes a minute or two; you can leave the page.
        </p>
      )}
      {(a.error ?? error) && <Notice tone="error">{a.error ?? error}</Notice>}
    </div>
  );
}

export function DeleteDraft({ draftId, council }: { draftId: string; council: string }) {
  const router = useRouter();
  const a = useAction();
  const [sure, setSure] = useState(false);
  return (
    <div className="space-y-2 border-t-2 border-olive/10 pt-4">
      {sure ? (
        <div className="space-y-2 text-sm">
          <p>Delete the draft for {council}? Its files, what was read from them and every decision go for good. The current rules and all sites stay as they are.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass.danger} disabled={a.pending} onClick={() => a.run(async () => {
              const r = await deleteDraftAction(draftId);
              if (r.ok) router.push("/admin/councils");
              return r;
            })}>
              {a.pending ? "Deleting…" : "Delete for good"}
            </button>
            <button type="button" className={buttonClass.quiet} onClick={() => setSure(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className={buttonClass.danger} onClick={() => setSure(true)}>
          Delete this draft…
        </button>
      )}
      {a.error && <Notice tone="error">{a.error}</Notice>}
    </div>
  );
}
