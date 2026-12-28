"use client";

import { useState, type ReactNode } from "react";
import { SourceLink } from "@/components/source-link";
import { buttonClass, Notice } from "@/components/ui";
import { contributionsAreas, ruleAreas, type Area, type AreaMethod } from "@/lib/councils/areas";
import type { AreaAnswer, AreaDecisions } from "@/lib/councils/decided";
import { confirmAreasAction, resetAreasAction, saveAreasAction } from "../actions";
import { AreaFields } from "../area-fields";
import { useAction } from "../use-action";
import { ContributionsAreas } from "./contributions-areas";

const BY: Record<AreaAnswer["by"], string> = { app: "Decided by the app", person: "Set by a person", pack: "From the current pack" };

/** What the app decided about areas, with its evidence. A person changes it only where it's wrong. */
export function Areas({ draftId, isUpdate, decided, plans }: { draftId: string; isUpdate: boolean; decided: AreaDecisions; plans: { id: string; title: string }[] }) {
  const land = contributionsAreas(decided.areas);
  return (
    <div className="space-y-4">
      <Answer draftId={draftId} part="rules" question="Do the rules differ by area?" a={decided.rules} fixed={isUpdate}>
        <RuleAreas key={JSON.stringify([decided.method, ruleAreas(decided.areas)])} draftId={draftId} method={decided.method} areas={ruleAreas(decided.areas)} />
      </Answer>
      <Answer draftId={draftId} part="contributions" question="Which contributions plan applies where?" a={decided.contributions}>
        <ContributionsAreas key={JSON.stringify(land)} draftId={draftId} areas={land} plans={plans} />
      </Answer>
      {decided.contributions.missing.length > 0 && (
        <div data-testid="missing-plans">
          <Notice tone="error">
            <p className="font-semibold">Needed, but not uploaded</p>
            <ul className="space-y-1">
              {decided.contributions.missing.map((m) => (
                <li key={m.title}>
                  {m.title} <span className="text-olive/80">({m.why})</span> <SourceLink url={m.url} label="Download" />
                </li>
              ))}
            </ul>
          </Notice>
        </div>
      )}
    </div>
  );
}

function Answer({ draftId, part, question, a, fixed, children }: { draftId: string; part: "rules" | "contributions"; question: string; a: AreaAnswer; fixed?: boolean; children: ReactNode }) {
  const run = useAction();
  return (
    <div className="space-y-2 rounded-lg border-2 border-olive/10 bg-white/50 p-4 text-sm" data-area-answer={part} data-by={a.by}>
      <h3 className="text-base font-semibold">{question}</h3>
      <p>
        <span className="font-medium">{a.answer}</span> <span className="text-olive/75">{!a.waiting && BY[a.by]}</span>
      </p>
      {a.evidence.length > 0 && (
        <details open={a.doubts.length > 0}>
          <summary className="min-h-11 cursor-pointer py-2.5">Why ({a.evidence.length})</summary>
          <ul className="list-disc space-y-1 pl-5">
            {a.evidence.map((e, i) => (
              <li key={i} className="break-words">
                {e.text}
                {e.document && <span className="text-olive/75"> · {e.document}{e.page ? `, page ${e.page}` : ""}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {a.doubts.length > 0 && (
        <div data-testid="area-doubts">
          <Notice tone="info">
            <p className="font-semibold">Check this</p>
            <ul className="list-disc pl-5">
              {a.doubts.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          </Notice>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {a.doubts.length > 0 && (
          <button type="button" className={buttonClass.secondary} disabled={run.pending} onClick={() => run.run(() => confirmAreasAction(draftId, part))}>
            This is right
          </button>
        )}
        {a.by === "person" && !fixed && (
          <button type="button" className={buttonClass.quiet} disabled={run.pending} onClick={() => run.run(() => resetAreasAction(draftId, part))}>
            Back to the app&apos;s answer
          </button>
        )}
      </div>
      {run.error && <Notice tone="error">{run.error}</Notice>}
      {!fixed && (
        <details>
          <summary className="min-h-11 cursor-pointer py-2.5">Correct it</summary>
          {children}
        </details>
      )}
    </div>
  );
}

const areaText = (method: AreaMethod, areas: Area[]) => (method === "suburbs" ? areas.map((a) => `${a.name}: ${(a.suburbs ?? []).join(", ")}`).join("\n") : (areas[0]?.name ?? ""));

function RuleAreas({ draftId, method, areas }: { draftId: string; method: AreaMethod; areas: Area[] }) {
  const save = useAction();
  const [m, setM] = useState(method);
  const [area, setArea] = useState(areaText(method, areas));
  return (
    <div className="space-y-3 pt-2">
      <AreaFields method={m} area={area} onMethod={(x) => (setM(x), setArea(x === method ? areaText(method, areas) : ""))} onArea={setArea} />
      <button type="button" className={buttonClass.secondary} disabled={save.pending} onClick={() => save.run(() => saveAreasAction(draftId, { areaMethod: m, area }))}>
        {save.pending ? "Saving…" : "Save this answer"}
      </button>
      {save.error && <Notice tone="error">{save.error}</Notice>}
    </div>
  );
}
