import { patternText } from "@/lib/sites/site-evidence";
import { Note, Section } from "@/components/feaso/bits";
import type { PathwayEvaluation, PathwayOption, TestResult } from "@/lib/pathways/types";
import { money, moneyShort } from "@/lib/sites/format";
import { bindingText, currentMoney, pathwayLines, RESULT_TEXT, STATE_TEXT } from "@/lib/sites/pathways";

/**
 * Every pathway and approval route, tested (pathway engine P3). The site
 * changes only when an option is adopted (P4, pathway-adopt.tsx). Results are written
 * out, never shown by colour alone.
 */
export function PathwaysPanel({ evaluation, options = "all" }: { evaluation: PathwayEvaluation | null; options?: "all" | "ranked" }) {
  const lines = pathwayLines(evaluation);
  if (!evaluation || !lines) return null;
  return (
    <Section
      title="Pathways"
      intro="Each pathway and approval route, tested against the council and state rules. The verdict covers planning only, and the site's feasibility changes only when a pathway is adopted."
    >
      <div className="space-y-3" data-testid="pathways">
        {/* The Pathway step shows the recommendation, with Adopt, above this list. */}
        {options === "all" && (
          <div className="space-y-1 rounded-lg bg-tan/15 px-3 py-2 text-sm">
            <p className="font-semibold">{lines.best}</p>
            {lines.unlocks.map((u) => (
              <p key={u}>{u}</p>
            ))}
          </div>
        )}
        {evaluation.state === "evaluated" && (
          <>
            {(options === "ranked" ? rankedFirst(evaluation.options, evaluation.ranking) : evaluation.options).map((o) => (
              <Option key={o.key} o={o} rank={evaluation.ranking.indexOf(o.key) + 1} />
            ))}
            <Note>{evaluation.priceBasis}</Note>
            <Note>{evaluation.assumptions.join(" ")}</Note>
          </>
        )}
      </div>
    </Section>
  );
}

/** Ranked options best first, then the rest as the evaluator lists them (the step view, A2). */
function rankedFirst(options: readonly PathwayOption[], ranking: readonly string[]): PathwayOption[] {
  const at = (o: PathwayOption) => (ranking.includes(o.key) ? ranking.indexOf(o.key) : ranking.length);
  return options.map((o, i) => ({ o, i })).sort((a, b) => at(a.o) - at(b.o) || a.i - b.i).map((x) => x.o);
}

const STATE_STYLE: Record<PathwayOption["state"], string> = {
  go: "border-olive bg-olive text-cream",
  marginal: "border-[#7a4a0e] text-[#7a4a0e]",
  "no-go": "border-[#8f3a25] text-[#8f3a25]",
  "not-checked": "border-[#8f3a25] bg-[#8f3a25] text-cream",
  "not-available": "border-olive/40 text-olive/80",
};
const ATTENTION: readonly TestResult[] = ["fail", "near", "variation"];

function Option({ o, rank }: { o: PathwayOption; rank: number }) {
  const open = o.state !== "not-available";
  const own = currentMoney(o);
  return (
    <details className="rounded-lg border-2 border-olive/10 bg-white/50 px-3 text-sm" data-option={o.key} data-state={o.state} data-rank={rank || undefined}>
      <summary className="min-h-11 cursor-pointer space-y-1 py-2">
        <span className="inline-flex flex-wrap items-center gap-2">
          <span className="font-semibold">
            {rank > 0 && `${rank}. `}
            {o.label}
          </span>
          <span className={`rounded-md border-2 px-2 text-xs font-semibold ${STATE_STYLE[o.state]}`}>{STATE_TEXT[o.state]}</span>
        </span>
        {open && (
          <span className="block tabular-nums">
            {o.gfa.length ? `${o.gfa.length === 2 && o.gfa[0] === o.gfa[1] ? `2 × ${o.gfa[0]}` : o.gfa.join(" + ")} m²` : "Floor area not known"}
            {o.money && ` · RLV ~${moneyShort(o.money.rlv)} at the assumed price, ${moneyShort(o.money.price)} each (${money(o.money.pricePerM2)}/m²; for comparison only, unconfirmed)`}
            {own && <span data-testid="rlv-current">{` · RLV ~${moneyShort(own.rlv)} at your current price, ${moneyShort(own.price)} each`}</span>}
            {o.pathway === "dual_occ" && " · no RLV: one title can't be priced from single-dwelling sales"}
          </span>
        )}
        <span className="block text-olive/80">{o.binding.length ? bindingText(o.binding) : "Limited only by its floor area"}</span>
      </summary>
      <div className="space-y-2 pb-3">
        <ul className="divide-y divide-olive/10">
          {o.tests.map((t) => (
            <li key={t.id} className="grid gap-1 py-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]" data-test={t.id} data-result={t.result}>
              <span className="font-medium">{t.label}</span>
              <span className="space-y-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="tabular-nums">{t.detail}</span>
                  <span className={`rounded border px-1.5 text-xs ${t.result === "pass" ? "border-olive/40" : ATTENTION.includes(t.result) ? "border-[#8f3a25] font-semibold text-[#8f3a25]" : "border-[#8f3a25] text-[#8f3a25]"}`}>{RESULT_TEXT[t.result]}</span>
                </span>
                {t.note && <span className="block text-olive/80">{t.note}</span>}
                {t.pattern && (
                  <span className="block text-olive/80" data-pattern={t.pattern.basis}>
                    {patternText(t)}
                  </span>
                )}
                {t.clause && <span className="block text-xs text-olive/70">{t.clause}</span>}
              </span>
            </li>
          ))}
        </ul>
        {open && (
          <p>
            Modelled on {o.months.approve} months for approval{o.variation ? " (a variation is needed)" : ""}
            {o.months.subdivision > 0 && `, plus ${o.months.subdivision} months to subdivide after the build`}.
          </p>
        )}
        {open && o.levy && (
          <p>
            Contributions {money(o.contributions)}, including a {o.levy.percent}% levy ({money(o.levy.amount)}) on a building cost of {money(o.levy.cost)} with GST (unconfirmed).
          </p>
        )}
        {open && o.checks.length > 0 && (
          <div>
            <p className="font-medium">Subject to checking before an offer:</p>
            <ul className="list-disc space-y-1 pl-5">
              {o.checks.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </details>
  );
}
