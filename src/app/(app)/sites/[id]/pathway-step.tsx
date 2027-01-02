import { Note, Section } from "@/components/feaso/bits";
import type { SiteGates } from "@/lib/sites/gates";
import { NO_PRICE } from "@/lib/pathways/evaluate";
import { fullHref } from "@/lib/sites/routes";
import { PathwayRecommendation } from "./pathway-adopt";
import { PathwaySwitch } from "./pathway-switch";
import type { HistoryLine } from "@/lib/sites/pathway-history";
import { PathwayHistory } from "./pathway-history";
import { Approvals, type ApprovalsView } from "./approvals";
import { PathwaysPanel } from "./pathways-panel";

/**
 * Step 2 of the full feasibility (A2; after Site and planning since D3): the pathway in use, the recommendation
 * with Adopt and Undo (P4), and the evaluator's options, best first.
 * `#pathway-assessment` is on the step in every state: To resolve links to it.
 */
export function PathwayStep({ siteId, devType, stage, author, adopted, history = [], approvals = null }: { /** The application and its certificates; null where the person can't see them. */ approvals?: { view: ApprovalsView; token: string; today: string; editable: boolean } | null; siteId: string; devType: string | null; stage: SiteGates; author: boolean; adopted: string | null; history?: readonly HistoryLine[] }) {
  const ev = stage.evaluation;
  const evaluated = devType === "duplex" && author && ev?.state === "evaluated";
  return (
    <div className="space-y-6" data-testid="pathway-step">
      <Section title="Pathway" intro="The development the feasibility models. Adopting an option changes it; nothing switches by itself.">
        <div id="pathway-assessment" className="scroll-mt-20 space-y-3" tabIndex={-1}>
          <PathwaySwitch devType={devType} adopted={adopted} />
          {(evaluated || adopted) && <PathwayRecommendation />}
          {ev?.state === "evaluated" && evaluated && ev.unranked === NO_PRICE && (
            <a href={fullHref(siteId, "sales", "exit-priceOverride")} className="inline-flex min-h-11 items-center font-medium underline underline-offset-4">
              Enter a sale price on the Sales step ›
            </a>
          )}
        </div>
      </Section>
      {devType === "duplex" && !author && <Note>The pathway options are available to Analysts and Admins.</Note>}
      {evaluated ? (
        <PathwaysPanel evaluation={ev} options="ranked" />
      ) : (
        author && (
          <Section title="Pathway options">
            <p className="text-sm" data-testid="pathway-assessment">
              {stage.pathway.text}
            </p>
          </Section>
        )
      )}
      {devType === "duplex" && author && approvals && (
        <Section title="Application and certificates" id="approvals" intro="Which day's rules apply, and the answers only the council or an engineer can give.">
          <Approvals siteId={siteId} {...approvals} />
        </Section>
      )}
      {author && <PathwayHistory lines={history} />}
    </div>
  );
}
