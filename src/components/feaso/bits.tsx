import type { ReactNode } from "react";

/**
 * Small display pieces for the feasibility screens (server components).
 * Status is always given in words as well as colour.
 */

type Verdict = "go" | "marginal" | "no-go";

const VERDICT_STYLE: Record<Verdict, string> = {
  go: "border-[#5d7448] bg-[#5d7448]/15",
  marginal: "border-tan bg-tan/20",
  "no-go": "border-[#a9472f] bg-[#a9472f]/12",
};
const VERDICT_LABEL: Record<Verdict, string> = { go: "Go", marginal: "Marginal", "no-go": "No-go" };
const VERDICT_TEXT: Record<"quick" | "full", Record<Verdict, string>> = {
  full: { go: "Proceed to detailed due diligence", marginal: "Marginal or unverified", "no-go": "Does not stack up as entered" },
  quick: { go: "Worth a full analysis", marginal: "Marginal: worth a closer look", "no-go": "Unlikely to work as entered" },
};

export function verdictLabel(v: string | null | undefined): string {
  return v && v in VERDICT_LABEL ? VERDICT_LABEL[v as Verdict] : "Not calculated";
}

/** The big verdict line at the top of a results panel. */
export function VerdictBanner({ verdict, view }: { verdict: Verdict | null; view: "quick" | "full" }) {
  if (!verdict) {
    return (
      <div className="rounded-lg border-2 border-olive/20 bg-white/60 px-4 py-3">
        <p className="text-xl font-bold">No verdict</p>
        <p className="text-sm text-olive/80">Fill in the missing values listed below.</p>
      </div>
    );
  }
  return (
    <div className={`flex flex-wrap items-baseline gap-x-3 rounded-lg border-2 px-4 py-3 ${VERDICT_STYLE[verdict]}`} data-verdict={verdict}>
      <p className="text-xl font-bold">{VERDICT_LABEL[verdict]}</p>
      <p className="font-medium">{VERDICT_TEXT[view][verdict]}</p>
    </div>
  );
}

/** Compact verdict for tables and cards. */
/** Verdict pill. `size="lg"` is the site overview's: uppercase, and "No verdict" in outline when there's none. */
export function VerdictChip({ verdict, incomplete, size }: { verdict: string | null | undefined; incomplete?: boolean; size?: "lg" }) {
  const lg = size === "lg";
  if (verdict && verdict in VERDICT_LABEL) {
    return (
      <span
        className={`inline-block rounded-full border font-semibold whitespace-nowrap ${lg ? "px-3.5 py-1 text-base tracking-wide uppercase" : "px-2 py-0.5 text-sm"} ${VERDICT_STYLE[verdict as Verdict]}`}
        data-verdict={verdict}
      >
        {VERDICT_LABEL[verdict as Verdict]}
      </span>
    );
  }
  if (lg) {
    return (
      <span className="inline-block rounded-full border-2 border-olive/40 px-3.5 py-1 text-base font-semibold tracking-wide whitespace-nowrap text-olive/75 uppercase" data-verdict="none">
        No verdict
      </span>
    );
  }
  return <span className="text-olive/70">{incomplete ? "Incomplete" : "Not calculated"}</span>;
}

export type TestStatus = "pass" | "fail" | "unresolved";

/** Standards-test result: Complies / Fails / Check / Unconfirmed / Fails: variation sought. */
export function TestPill({ status, unconfirmed, variation }: { status: TestStatus; unconfirmed?: boolean; variation?: "sought" | "not-needed" }) {
  if (variation === "sought") {
    return (
      <span className="inline-flex flex-wrap gap-1">
        <span className="inline-block rounded-full border border-[#8f3a25] bg-tan/20 px-2 py-0.5 text-sm font-semibold whitespace-nowrap text-[#8f3a25]">
          Fails: variation sought
        </span>
        {unconfirmed && <UnconfirmedPill />}
      </span>
    );
  }
  if (unconfirmed) return <UnconfirmedPill />;
  const s = {
    pass: ["bg-[#5d7448]/15 text-[#46592f]", "Complies"],
    fail: ["bg-[#a9472f]/15 text-[#8f3a25]", "Fails"],
    unresolved: ["bg-tan/25 text-[#6e5a3c]", "Check"],
  }[status];
  return <span className={`inline-block rounded-full px-2 py-0.5 text-sm font-semibold whitespace-nowrap ${s[0]}`}>{s[1]}</span>;
}

/** Stored results that no longer match the current inputs or engine version. */
export function OutOfDatePill() {
  return (
    <span
      data-testid="results-out-of-date"
      className="inline-block rounded-full border border-dashed border-olive/50 bg-olive/5 px-2 py-0.5 text-xs font-semibold whitespace-nowrap"
      title="The inputs or the calculation have changed since these results were saved"
    >
      Results out of date
    </span>
  );
}

/** Marks a value that hasn't been confirmed (accepted: false). */
export function UnconfirmedPill({ title }: { title?: string }) {
  return (
    <span
      className="inline-block rounded-full border border-dashed border-[#8f3a25] bg-[#a9472f]/10 px-2 py-0.5 text-sm font-semibold whitespace-nowrap text-[#8f3a25]"
      title={title ?? "Not yet confirmed: check this value before relying on it"}
    >
      Unconfirmed
    </span>
  );
}

/** A labelled value in a responsive grid. */
export function Stat({ label, value, note }: { label: ReactNode; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="rounded-md border-2 border-olive/10 bg-white/50 px-3 py-2">
      <dt className="text-sm text-olive/75">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
      {note && <dd className="text-xs text-olive/70">{note}</dd>}
    </div>
  );
}

export function StatGrid({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-2 gap-2">{children}</dl>;
}

/** Read-only field list: label on the left, value on the right; stacks on a phone. */
export function Fields({ rows }: { rows: [label: ReactNode, value: ReactNode, extra?: ReactNode, id?: string][] }) {
  return (
    <dl className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50">
      {rows.map(([label, value, extra, id], i) => (
        <div key={i} id={id} className="grid scroll-mt-4 gap-x-4 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_auto]">
          <dt className="text-sm text-olive/80">{label}</dt>
          <dd className="flex flex-wrap items-center gap-2 font-medium tabular-nums sm:justify-end">
            {value}
            {extra}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Section({ title, children, intro, id }: { title: string; children: ReactNode; intro?: ReactNode; id?: string }) {
  return (
    <section id={id} className="scroll-mt-4 space-y-3" aria-label={title}>
      <h2 className="text-xl font-semibold">{title}</h2>
      {intro && <div className="text-sm text-olive/80">{intro}</div>}
      {children}
    </section>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="text-sm text-olive/75">{children}</p>;
}

export const TAX_NOTE =
  "Before income tax. A build-to-sell company usually pays company tax (25% or 30%) on the profit, with no CGT discount. Get accounting advice.";
