"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { buttonClass, Notice } from "@/components/ui";
import { deleteList, type SiteCounts } from "@/lib/sites/delete";
import { deleteSiteAction } from "./actions";

/**
 * "Delete…" opens a dialog that names the site, lists what goes (with counts)
 * and says it can't be undone: "Delete permanently" or "Cancel". The server
 * checks the role, 2FA and the organisation again (and RLS a final time).
 */
export function DeleteSite({ siteId, name, counts }: { siteId: string; name: string; counts: SiteCounts }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const id = useId();

  const close = () => {
    dialog.current?.close();
    setError(null);
  };

  return (
    <>
      <button type="button" className={buttonClass.danger} onClick={() => dialog.current?.showModal()} data-testid="delete-site">
        Delete…
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-desc`}
        className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl bg-cream p-0 text-olive backdrop:bg-olive/50"
        onClose={() => setError(null)}
        // Escape closes it (the browser's own); so does a click or tap on the backdrop, outside the box.
        onClick={(e) => {
          if (e.target === e.currentTarget && !pending) close();
        }}
        data-testid="delete-dialog"
      >
        <div className="space-y-4 p-5">
          <h2 id={`${id}-title`} className="text-xl font-semibold break-words">
            Delete {name}?
          </h2>
          <div id={`${id}-desc`} className="space-y-3 text-sm">
            <p>This permanently deletes the site and everything under it:</p>
            <ul className="divide-y divide-olive/10 rounded-xl bg-white/60" data-testid="delete-list">
              {deleteList(counts).map((r) => (
                <li key={r.label} className="flex justify-between gap-3 px-3 py-2">
                  <span>{r.label}</span>
                  <span className="font-semibold tabular-nums">{r.count}</span>
                </li>
              ))}
            </ul>
            <p className="font-semibold">This can&apos;t be undone.</p>
            <p className="text-olive/80">Kept: spend records (with the site&apos;s name) and the audit log, which records that you deleted it.</p>
          </div>
          {error && <Notice tone="error">{error}</Notice>}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={`${buttonClass.primary} bg-[#a3301c]! hover:bg-[#8a2716]! focus-visible:outline-[#a3301c]`}
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  const r = await deleteSiteAction(siteId);
                  if (r.ok) {
                    close();
                    router.refresh();
                  } else setError(r.error);
                })
              }
              data-testid="delete-confirm"
            >
              {pending ? "Deleting…" : "Delete permanently"}
            </button>
            <button type="button" className={buttonClass.secondary} onClick={close} disabled={pending} autoFocus>
              Cancel
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
