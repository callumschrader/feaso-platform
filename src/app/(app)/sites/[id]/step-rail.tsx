"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { MouseEvent } from "react";
import { FULL_STEPS, fullHref, STEP_LABELS, stepCounts, type FullStep } from "@/lib/sites/routes";
import { useLiveStage } from "./live-stage";

/**
 * The full feasibility step rail (A2): every step clickable, a tick when it has
 * nothing to resolve, else its open count (the step's "To close out" list). On a phone it's a "Step 2 of 6"
 * selector. `onNavigate` lets the editor ask before unsaved changes are lost.
 */
export function StepRail({
  siteId,
  step,
  onNavigate,
}: {
  siteId: string;
  step: FullStep;
  onNavigate?: (e: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const router = useRouter();
  // The same To resolve items as the step lists, the overview and the gate (live while editing).
  const live = useLiveStage();
  const counts = stepCounts(live?.resolve.items ?? []);
  const n = FULL_STEPS.indexOf(step) + 1;
  const status = (s: FullStep) => (counts[s] ? `${counts[s]} to resolve` : "nothing to resolve");
  return (
    <nav aria-label="Full feasibility steps" data-testid="step-rail">
      <label className="block space-y-1 lg:hidden">
        <span className="text-sm font-medium">
          Step {n} of {FULL_STEPS.length}
        </span>
        <select
          className="min-h-11 w-full rounded-md border-2 border-olive/25 bg-white/70 px-3"
          value={step}
          onChange={(e) => {
            if (document.querySelector("[data-unsaved='true']") && !window.confirm("You have unsaved changes. Leave without saving them?")) {
              e.target.value = step;
              return;
            }
            router.push(fullHref(siteId, e.target.value as FullStep));
          }}
        >
          {FULL_STEPS.map((s, i) => (
            <option key={s} value={s}>
              {i + 1}. {STEP_LABELS[s]} ({counts[s] ? counts[s] : "✓"})
            </option>
          ))}
        </select>
      </label>
      <ol className="hidden space-y-1 lg:block">
        {FULL_STEPS.map((s, i) => (
          <li key={s}>
            <Link
              href={fullHref(siteId, s)}
              onClick={onNavigate}
              aria-current={s === step ? "step" : undefined}
              className={`flex min-h-11 items-center justify-between gap-2 rounded-lg px-3 text-sm ${s === step ? "bg-olive font-semibold text-cream" : "hover:bg-olive/5"}`}
              data-step={s}
              data-open={counts[s]}
            >
              <span>
                {i + 1}. {STEP_LABELS[s]}
              </span>
              <span aria-label={status(s)} className={counts[s] ? "rounded-full bg-tan/30 px-2 text-xs font-semibold" : ""}>
                {counts[s] ? counts[s] : "✓"}
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}
