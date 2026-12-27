import { Note, Section } from "@/components/feaso/bits";
import type { SiteGates } from "@/lib/sites/gates";
import { PathwayRecommendation } from "./pathway-adopt";
import { PathwaySwitch } from "./pathway-switch";
import type { HistoryLine } from "@/lib/sites/pathway-history";
import { PathwayHistory } from "./pathway-history";
import { PathwaysPanel } from "./pathways-panel";

/**
 * Step 1 of the full feasibility (A2): the pathway in use, the recommendation
 * with Adopt and Undo (P4), and the evaluator's options, best first.
 */
export function PathwayStep({ devType, stage, author, adopted, history = [] }: { devType: string | null; stage: SiteGates; author: boolean; adopted: string | null; history?: readonly HistoryLine[] }) {
  const ev = stage.evaluation;
  const evaluated = devType === "duplex" && author && ev?.state === "evaluated";
  return (
    <div className="space-y-6" data-testid="pathway-step">
      <Section title="Pathway" intro="The development the feasibility models. Adopting an option changes it; nothing switches by itself.">
        <div className="space-y-3">
          <PathwaySwitch devType={devType} adopted={adopted} />
          {(evaluated || adopted) && <PathwayRecommendation />}
        </div>
      </Section>
      {devType === "duplex" && !author && <Note>The pathway options are available to Analysts and Admins.</Note>}
      {evaluated ? (
        <PathwaysPanel evaluation={ev} options="ranked" />
      ) : (
        author && (
          <Section title="Pathway options">
            <p id="pathway-assessment" className="scroll-mt-4 text-sm" data-testid="pathway-assessment">
              {stage.pathway.text}
            </p>
          </Section>
        )
      )}
      {author && <PathwayHistory lines={history} />}
    </div>
  );
}
