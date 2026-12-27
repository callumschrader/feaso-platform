"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { buttonClass } from "@/components/ui";
import { canCheckLater } from "@/lib/sites/check-later";
import { readChecks } from "@/lib/sites/engine-request";
import { blankCheckItem, type ResolveItem } from "@/lib/sites/to-resolve";
import type { SiteBundle } from "@/lib/sites/types";
import { checkLaterAction } from "./actions";
import { useLiveStage, useOpenRow, useStageEdit } from "./live-stage";

/**
 * "Accept, check later" (Package D1): beside an unconfirmed value in every
 * list and row, and the Check later panel at the top of the site's pages.
 */
function useCheckLater() {
  const router = useRouter();
  const edit = useStageEdit();
  const unsaved = useLiveStage()?.unsaved ?? false;
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const save = (item: string, on: boolean) =>
    startTransition(async () => {
      if (!edit) return;
      const r = await checkLaterAction(edit.siteId, edit.token, item, on).catch(() => ({ ok: false as const, error: "Couldn't reach the server. Try again." }));
      setError(r.ok ? null : r.error);
      if (r.ok) router.refresh();
    });
  return { can: edit !== null, unsaved, pending, error, save };
}

const SAVE_FIRST = "Save or discard your changes first";

export function CheckLaterButton({ item }: { item: Pick<ResolveItem, "id" | "group" | "field" | "short"> }) {
  const { can, unsaved, pending, error, save } = useCheckLater();
  if (!can || !canCheckLater(item)) return null;
  return (
    <>
      <button
        type="button"
        className={`${buttonClass.quiet} shrink-0`}
        disabled={unsaved || pending}
        title={unsaved ? SAVE_FIRST : "Use the value for now and confirm it in due diligence. It stays unconfirmed, so the verdict is Marginal at best."}
        aria-label={`Accept and check later: ${item.short}`}
        onClick={() => save(item.id, true)}
        data-check-later={item.id}
      >
        {pending ? "Saving…" : "Accept, check later"}
      </button>
      {error && (
        <span role="alert" className="basis-full text-right text-[#8f3a25]">
          {error}
        </span>
      )}
    </>
  );
}

/**
 * "Accept, check later" on a checklist item nobody has answered, or that needs
 * review (D4). It's blank on the list, so the verdict stays Marginal.
 */
export function CheckLaterBlank({ bundle, item }: { bundle: SiteBundle; item: string }) {
  const live = useLiveStage()?.resolve;
  const checks = readChecks(bundle.site.checks);
  const review = checks[item]?.s === "Needs review";
  const i = blankCheckItem(review ? { ...bundle, site: { ...bundle.site, checks: {} } } : bundle, item);
  if (!i || [...(live?.items ?? []), ...(live?.checkLater ?? [])].some((x) => x.id === i.id)) return null;
  return (
    <p className="flex flex-wrap justify-end">
      <CheckLaterButton item={i} />
    </p>
  );
}

/** Everything accepted to check later, and every allowance not yet firmed up, at every stage until it's confirmed (Offer made too). */
export function CheckLaterPanel() {
  const items = useLiveStage()?.resolve.checkLater ?? [];
  const open = useOpenRow();
  const { can, unsaved, pending, error, save } = useCheckLater();
  if (!items.length) return null;
  return (
    <details className="group rounded-xl border-2 border-tan/60 bg-white/60 px-3" data-testid="check-later" data-count={items.length}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
        <strong className="font-semibold">Check later ({items.length})</strong>
        <span aria-hidden className="text-lg leading-none transition-transform group-open:rotate-90">
          ›
        </span>
      </summary>
      <div className="space-y-2 pb-3 text-sm">
        <p className="text-olive/80">Used for now. Unconfirmed and unchecked values hold the verdict at Marginal at best: confirm each on its row when you&apos;ve checked it. Allowances are already in the figures and come off with a quote or report. Each is a condition in the offer pack.</p>
        {error && <p role="alert">{error}</p>}
        <ul className="divide-y divide-olive/10">
          {items.map((i) => (
            <li key={i.id} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1" data-item={i.id}>
              <span className="min-w-0 break-words">{i.text}</span>
              <span className="ml-auto flex flex-wrap justify-end gap-x-1">
                {can && canCheckLater(i) && (
                  <button type="button" className={buttonClass.quiet} disabled={unsaved || pending} title={unsaved ? SAVE_FIRST : undefined} onClick={() => save(i.id, false)} aria-label={`Take off the list: ${i.short}`}>
                    Take off the list
                  </button>
                )}
                <a
                  href={i.href}
                  className={buttonClass.quiet}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                    e.preventDefault();
                    open(i.href);
                  }}
                >
                  Go to it ›
                </a>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}
