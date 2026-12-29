import Link from "next/link";
import type { ReactNode } from "react";
import type { FeedbackRow } from "@/lib/feedback/feedback-run";
import { IMPORTANCE_LABELS, sourceHref, STATUS_LABELS, TYPE_LABELS } from "@/lib/feedback/feedback";
import { isSiteStatus, STAGE_LABELS } from "@/lib/sites/stages";
import { OpenScreenshot } from "./bits";

const when = new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeStyle: "short", timeZone: "Australia/Sydney" });
export const at = (iso: string) => when.format(new Date(iso));

const Chip = ({ children, strong = false }: { children: ReactNode; strong?: boolean }) => (
  <span className={`inline-flex items-center rounded-full border-2 px-2.5 py-0.5 text-sm font-medium ${strong ? "border-olive bg-olive text-cream" : "border-olive/25"}`}>{children}</span>
);

/** One item, as its sender and Admins both see it. `children` is what each can do with it. */
export function FeedbackItem({ f, from, children }: { f: FeedbackRow; from?: string; children?: ReactNode }) {
  const href = sourceHref(f);
  const place = [f.step, f.site_name].filter(Boolean).join(" · ");
  const stage = f.stage && isSiteStatus(f.stage) ? `Stage: ${STAGE_LABELS[f.stage]}` : null;
  return (
    <li className="space-y-3 rounded-lg border-2 border-olive/10 bg-white/50 p-4" data-testid="feedback-item" data-id={f.id}>
      <div className="flex flex-wrap items-center gap-2">
        <Chip strong={f.status === "new"}>{STATUS_LABELS[f.status]}</Chip>
        <Chip>{TYPE_LABELS[f.type]}</Chip>
        <Chip>{IMPORTANCE_LABELS[f.importance]}</Chip>
        <span className="text-sm text-olive/75">{[from, at(f.created_at)].filter(Boolean).join(" · ")}</span>
      </div>
      <p className="max-w-prose break-words whitespace-pre-wrap">{f.description}</p>
      <div className="text-sm text-olive/80">
        {href ? (
          <Link href={href} className="inline-flex min-h-11 items-center font-medium text-olive underline underline-offset-4">
            {place || "Open the page"}
          </Link>
        ) : (
          <p>{place} (site deleted)</p>
        )}
        <p className="break-words">{[stage, f.browser, f.screen, f.app_version && `Version ${f.app_version}`].filter(Boolean).join(" · ")}</p>
      </div>
      {f.screenshot_state === "stored" && <OpenScreenshot id={f.id} />}
      {f.screenshot_state === "removed" && <p className="text-sm text-olive/75">Screenshot removed.</p>}
      {children}
    </li>
  );
}
