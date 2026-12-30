"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { buttonClass } from "@/components/ui";
import type { Gate } from "@/lib/sites/gates";
import { stepOfField, type FullStep } from "@/lib/sites/routes";
import { STAGE_LABELS, type GateKey } from "@/lib/sites/stages";
import type { ResolveItem, ToResolve } from "@/lib/sites/to-resolve";
import { CheckLaterButton } from "./check-later";

/**
 * What's open on a site, shared by everything on the page (A2): the stage
 * tracker's gate counts, the step rail, each step's "To close out" list and
 * the flags on the rows. The server's figures come in as props; while the
 * editor has unsaved changes it publishes figures worked out from the
 * preview, so ticking or unticking Confirmed shows at once. All of it comes
 * from one `toResolve` list, so every place shows the same items.
 */
export type LiveFigures = { resolve: ToResolve; gates: Record<GateKey, Gate>; unsaved: boolean };

/** Who may save, and from which version of the site; null for a reader. */
export type StageEdit = { siteId: string; token: string };

type Ctx = { opensFiles: boolean; live: LiveFigures; edit: StageEdit | null; publish: (draft: Omit<LiveFigures, "unsaved"> | null) => void };

const LiveContext = createContext<Ctx | null>(null);

export function LiveStage({ resolve, gates, edit = null, opensFiles = edit !== null, children }: { resolve: ToResolve; gates: Record<GateKey, Gate>; edit?: StageEdit | null; opensFiles?: boolean; children: ReactNode }) {
  const [draft, setDraft] = useState<Omit<LiveFigures, "unsaved"> | null>(null);
  const live = useMemo<LiveFigures>(() => (draft ? { ...draft, unsaved: true } : { resolve, gates, unsaved: false }), [draft, resolve, gates]);
  const publish = useCallback((d: Omit<LiveFigures, "unsaved"> | null) => setDraft(d), []);
  return (
    <LiveContext.Provider value={{ live, edit, opensFiles, publish }}>
      {children}
      <RowFlags items={live.resolve.items} />
    </LiveContext.Provider>
  );
}

/** The figures to show; null outside a site page. */
export function useLiveStage(): LiveFigures | null {
  return useContext(LiveContext)?.live ?? null;
}

/** What "Accept, check later" saves with; null for a reader. */
export function useStageEdit(): StageEdit | null {
  return useContext(LiveContext)?.edit ?? null;
}

/** Whether this person may open the site's files, which an archived site still allows. */
export function useOpensFiles(): boolean {
  return useContext(LiveContext)?.opensFiles ?? false;
}

/** For the editor: publish the preview's figures (null when nothing is unsaved). */
export function usePublishLive(): (draft: Omit<LiveFigures, "unsaved"> | null) => void {
  return useContext(LiveContext)?.publish ?? noop;
}
const noop = () => {};

/* ------------------------------------------------------------------ */
/* Rows: flag the open ones, and open one on request                    */
/* ------------------------------------------------------------------ */

const FLAG = "data-flag";
const TARGET = "data-row-target";

function split(href: string): { path: string; anchor: string } {
  const [path, anchor = ""] = href.split("#");
  return { path, anchor };
}

/** The row an anchor names: a form field's whole row, a list item or a panel. */
function rowOf(anchor: string): HTMLElement | null {
  if (!anchor) return null;
  const el = document.getElementById(anchor);
  if (!el) return null;
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return el.closest<HTMLElement>("[data-row], li") ?? el;
  return el;
}

/** Scrolls to a row, opens it (and any collapsed section around it), highlights it and focuses its first field. */
function reveal(anchor: string): boolean {
  const row = rowOf(anchor);
  if (!row) return false;
  for (let d: HTMLElement | null = row; d; d = d.parentElement) if (d instanceof HTMLDetailsElement) d.open = true;
  document.querySelectorAll(`[${TARGET}]`).forEach((e) => e.removeAttribute(TARGET));
  row.setAttribute(TARGET, "");
  row.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  // A field first (inside an opened row too), else the row's summary or a button.
  const field =
    row.querySelector<HTMLElement>("input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled])") ??
    row.querySelector<HTMLElement>("summary, button:not([disabled])");
  (field ?? row).focus({ preventScroll: true });
  return true;
}

/**
 * Goes to an item's row: on this page, straight there; on another page, there
 * and then to the row (RowFlags reveals the hash once it loads).
 */
export function useOpenRow(): (href: string) => void {
  const router = useRouter();
  return useCallback(
    (href: string) => {
      const { path, anchor } = split(href);
      if (path === window.location.pathname) {
        if (anchor) window.history.replaceState(null, "", `#${anchor}`);
        if (reveal(anchor)) return;
      }
      if (document.querySelector("[data-unsaved='true']") && !window.confirm("You have unsaved changes. Leave without saving them?")) return;
      router.push(href);
    },
    [router],
  );
}

/**
 * Marks the rows on this page that have something open (a status pill plus a
 * highlight, from globals.css: never colour alone), and opens the row named in
 * the address (#field-…) when the page loads.
 */
function RowFlags({ items }: { items: readonly ResolveItem[] }) {
  const pathname = usePathname();
  useEffect(() => {
    let marked: HTMLElement[] = [];
    const apply = () => {
      const words = new Map<HTMLElement, string[]>();
      for (const i of items) {
        const { path, anchor } = split(i.href);
        if (path !== pathname) continue;
        const row = rowOf(anchor);
        // Rows (A2b) show their own status word: no pill on top.
        if (row && !row.hasAttribute("data-own-status")) words.set(row, [...(words.get(row) ?? []), i.status]);
      }
      for (const r of marked) if (!words.has(r)) r.removeAttribute(FLAG);
      for (const [row, w] of words) {
        const text = [...new Set(w)].join(" · ");
        if (row.getAttribute(FLAG) !== text) row.setAttribute(FLAG, text);
      }
      marked = [...words.keys()];
    };
    apply();
    // Forms remount (Discard, after a save): flag the new rows too.
    let frame = 0;
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(apply);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      marked.forEach((r) => r.removeAttribute(FLAG));
    };
  }, [items, pathname]);

  useEffect(() => {
    const anchor = window.location.hash.slice(1);
    if (anchor && anchor !== "gate") {
      // After the page's own layout settles.
      const t = window.setTimeout(() => reveal(anchor), 50);
      return () => window.clearTimeout(t);
    }
  }, [pathname]);
  return null;
}

/* ------------------------------------------------------------------ */
/* A step's "To close out" list                                          */
/* ------------------------------------------------------------------ */

export function CloseOut({ items, empty }: { items: readonly ResolveItem[]; empty?: string }) {
  const open = useOpenRow();
  if (!items.length) {
    return empty ? (
      <p className="rounded-lg bg-white/50 px-3 py-2 text-sm" data-testid="close-out" data-count={0}>
        <span aria-hidden>✓ </span>
        {empty}
      </p>
    ) : null;
  }
  return (
    <section aria-label="To close out" className="space-y-1 rounded-xl border-2 border-tan/60 bg-white/60 p-3" data-testid="close-out" data-count={items.length}>
      <h3 className="font-semibold">To close out ({items.length})</h3>
      <ul className="divide-y divide-olive/10">
        {items.map((i) => (
          <li key={i.id} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1 text-sm" data-item={i.id}>
            <span className="min-w-0 break-words">{i.short}</span>
            <span className="ml-auto flex flex-wrap items-center justify-end gap-x-1">
              <CheckLaterButton item={i} />
              <a
                href={i.href}
                className={`${buttonClass.quiet} shrink-0`}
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
    </section>
  );
}

/** A full feasibility step's list: the items the rail counts for it. */
export function StepCloseOut({ step }: { step: FullStep }) {
  const live = useLiveStage();
  const items = (live?.resolve.items ?? []).filter((i) => stepOfField(i.field) === step);
  return <CloseOut items={items} empty="Nothing to close out on this step." />;
}

/** The quick screen's list: what blocks the move to Full feasibility, item by item. */
export function QuickCloseOut() {
  const live = useLiveStage();
  if (!live) return null;
  const items = live.gates.quick.items
    .filter((g) => g.state === "open")
    .flatMap((g): ResolveItem[] =>
      g.items.length ? g.items : [{ id: g.id, group: "gaps", field: g.id, text: g.detail, short: `${g.label} — ${g.detail.charAt(0).toLowerCase()}${g.detail.slice(1)}`, status: "Gap", href: g.href ?? "" }],
    );
  return <CloseOut items={items} empty="Nothing to close out before Full feasibility." />;
}

/** What the next gate will hold, for information (it can't be entered at this stage). */
export function LaterItems({ items }: { items: readonly ResolveItem[] }) {
  const open = useOpenRow();
  if (!items.length) return null;
  return (
    <section aria-label="Needed before Prior to offer" className="rounded-lg bg-white/50 px-3 py-2 text-sm" data-testid="needed-later" data-count={items.length}>
      <h3 className="font-semibold">Needed before {STAGE_LABELS.prior_to_offer}</h3>
      <p className="text-olive/75">For information: these don&apos;t hold the move to {STAGE_LABELS.full}. There&apos;s no verdict until they&apos;re filled in.</p>
      <ul>
        {items.map((i) => (
          <li key={i.id} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3" data-later={i.id}>
            <span className="min-w-0 break-words">{i.short}</span>
            <a
              href={i.href}
              className={`${buttonClass.quiet} shrink-0`}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                e.preventDefault();
                open(i.href);
              }}
            >
              Go to it ›
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** On the quick screen: the blank planning controls the next gate will hold. */
export function QuickLater() {
  return <LaterItems items={useLiveStage()?.gates.quick.later ?? []} />;
}
