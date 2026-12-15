import { Note, Section } from "@/components/feaso/bits";
import type { SiteGates } from "@/lib/sites/gates";
import { PathwaySwitch } from "./pathway-switch";
import { PathwaysPanel } from "./pathways-panel";

/**
 * Step 1 of the full feasibility (A2): the pathway switch and the evaluator's
 * options, best first. Information only until P4 lets an option be adopted.
 */
export function PathwayStep({ devType, stage, author }: { devType: string | null; stage: SiteGates; author: boolean }) {
  const ev = stage.evaluation;
  return (
    <div className="space-y-6" data-testid="pathway-step">
      <Section title="Pathway" intro="The development the feasibility models. Choosing between pathways comes with the pathway recommendation.">
        <PathwaySwitch devType={devType} />
      </Section>
      {devType === "duplex" && !author && <Note>The pathway options are available to Analysts and Admins.</Note>}
      {devType === "duplex" && author && ev?.state === "evaluated" ? (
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
    </div>
  );
}
