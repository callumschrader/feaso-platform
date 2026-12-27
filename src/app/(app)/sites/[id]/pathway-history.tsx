import { Section } from "@/components/feaso/bits";
import type { HistoryLine } from "@/lib/sites/pathway-history";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Sydney" });

/** Each change of the recommendation and what moved it (D3), newest first. Analysts and Admins only. */
export function PathwayHistory({ lines }: { lines: readonly HistoryLine[] }) {
  if (!lines.length) return null;
  return (
    <Section title="Recommendation history" intro="Why the recommended pathway changed. Options within 2% of each other don't count as a change, and an adopted pathway never changes by itself.">
      <ol className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50 text-sm" data-testid="pathway-history">
        {lines.map((l) => (
          <li key={l.id} className="space-y-1 px-3 py-2">
            <p>
              <span className="text-olive/75">{day(l.at)}: </span>
              {l.first ? (
                <>
                  <strong>{l.to}</strong> recommended when the history began.
                </>
              ) : (
                <>
                  <strong>
                    {l.from} → {l.to}
                  </strong>{" "}
                  because {l.because}.
                </>
              )}
            </p>
            {l.rlv && <p className="text-olive/80">{l.rlv}.</p>}
          </li>
        ))}
      </ol>
    </Section>
  );
}
