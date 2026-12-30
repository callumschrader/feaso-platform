"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import type { ShareView } from "@/lib/sites/shares";
import { shareSiteAction } from "./actions";

const ROLE = { admin: "Admin", analyst: "Analyst", viewer: "Viewer" } as const;
const WORDS = { view: "Can view", edit: "Can edit" } as const;

/** Who else has this site: for Admins and the person who created it. Each change saves at once. */
export function ShareControl({ siteId, view }: { siteId: string; view: ShareView }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const [person, setPerson] = useState("");
  const [access, setAccess] = useState<"view" | "edit">("view");
  const chosen = view.others.find((m) => m.id === person);

  const save = (userId: string, to: "view" | "edit" | null) => {
    setProblem(null);
    start(async () => {
      const r = await shareSiteAction(siteId, userId, to).catch(() => ({ ok: false as const, error: "Couldn't reach the server. Try again." }));
      if (!r.ok) return setProblem(r.error);
      setPerson("");
      setAccess("view");
      router.refresh();
    });
  };

  return (
    <>
      <button type="button" className="inline-flex min-h-11 items-center rounded-full border-2 border-olive px-4 text-sm font-medium hover:bg-olive/5" onClick={() => dialog.current?.showModal()} data-testid="share">
        Share{view.shared.length > 0 && ` · ${view.shared.length}`}
      </button>
      <dialog ref={dialog} aria-label="Share this site" className="m-auto max-h-[92vh] w-[min(32rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl bg-cream p-5 text-olive backdrop:bg-olive/50" data-testid="share-dialog">
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xl font-semibold">Share this site</h2>
            <button type="button" className={buttonClass.quiet} onClick={() => dialog.current?.close()}>
              Close
            </button>
          </div>
          <p className="text-sm text-olive/80">Admins see every site. Anyone else sees it only if you add them here. Can edit covers everything on the site except sharing and deleting it.</p>
          {view.shared.length === 0 ? (
            <p>Not shared with anyone.</p>
          ) : (
            <ul className="divide-y divide-olive/10 rounded-lg bg-white/50" data-testid="shared-with">
              {view.shared.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 p-3" data-shared={m.id}>
                  <span className="min-w-0 break-words">
                    {m.name} <span className="text-sm text-olive/70">{ROLE[m.role]}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    {m.role === "viewer" ? (
                      <span className="text-sm">Can view</span>
                    ) : (
                      <select aria-label={`Access for ${m.name}`} className={`${inputClass} w-auto!`} value={m.access} disabled={pending} onChange={(e) => save(m.id, e.target.value === "edit" ? "edit" : "view")}>
                        <option value="view">{WORDS.view}</option>
                        <option value="edit">{WORDS.edit}</option>
                      </select>
                    )}
                    <button type="button" className={buttonClass.danger} disabled={pending} onClick={() => save(m.id, null)} aria-label={`Remove ${m.name}`}>
                      Remove
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {view.others.length === 0 ? (
            <p className="text-sm text-olive/75">There&apos;s nobody else to share it with.</p>
          ) : (
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (chosen) save(chosen.id, chosen.role === "viewer" ? "view" : access);
              }}
            >
              <label className="min-w-40 flex-1 text-sm font-medium">
                Person
                <select className={inputClass} value={person} onChange={(e) => setPerson(e.target.value)} name="person">
                  <option value="">Choose…</option>
                  {view.others.map((m) => (
                    <option key={m.id} value={m.id}>{`${m.name} (${ROLE[m.role]})`}</option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium">
                Access
                <select className={inputClass} value={chosen?.role === "viewer" ? "view" : access} onChange={(e) => setAccess(e.target.value === "edit" ? "edit" : "view")} name="access">
                  <option value="view">{WORDS.view}</option>
                  {chosen?.role !== "viewer" && <option value="edit">{WORDS.edit}</option>}
                </select>
              </label>
              <button type="submit" className={buttonClass.primary} disabled={pending || !chosen}>
                {pending ? "Saving…" : "Share"}
              </button>
            </form>
          )}
          {problem && <Notice tone="error">{problem}</Notice>}
        </div>
      </dialog>
    </>
  );
}
