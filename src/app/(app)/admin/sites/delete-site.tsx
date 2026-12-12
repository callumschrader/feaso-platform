"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import { nameMatches } from "@/lib/sites/delete";
import { deleteSiteAction } from "./actions";

/**
 * "Delete…" opens a dialog that says what goes, keeps spend and the audit log,
 * and enables Delete only once the site's name is typed. The server checks
 * the name, the role and 2FA again (and RLS a final time).
 */
export function DeleteSite({ siteId, name, holds }: { siteId: string; name: string; holds: string }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const id = useId();
  const ok = nameMatches(typed, name);

  const close = () => {
    dialog.current?.close();
    setTyped("");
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
        className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl bg-cream p-0 text-olive backdrop:bg-olive/50"
        onClose={() => {
          setTyped("");
          setError(null);
        }}
      >
        <form
          className="space-y-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!ok) return;
            startTransition(async () => {
              const r = await deleteSiteAction(siteId, typed);
              if (r.ok) {
                close();
                router.refresh();
              } else setError(r.error);
            });
          }}
        >
          <h2 id={`${id}-title`} className="text-xl font-semibold break-words">
            Delete {name}?
          </h2>
          <div className="space-y-2 text-sm">
            <p>
              This permanently deletes the site and <strong>{holds}</strong>. It can&apos;t be undone.
            </p>
            <p>Kept: spend records (with the site&apos;s name) and the audit log, which records that you deleted it.</p>
          </div>
          <label className="block space-y-1">
            <span className="font-medium">Type the site&apos;s name to confirm</span>
            <input className={inputClass} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} data-testid="delete-confirm-name" />
          </label>
          {error && <Notice tone="error">{error}</Notice>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={`${buttonClass.primary} bg-[#8f3a25] hover:bg-[#8f3a25]/90`} disabled={!ok || pending}>
              {pending ? "Deleting…" : "Delete permanently"}
            </button>
            <button type="button" className={buttonClass.secondary} onClick={close} disabled={pending}>
              Cancel
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
