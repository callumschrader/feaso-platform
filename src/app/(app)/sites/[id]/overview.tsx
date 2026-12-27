import Link from "next/link";
import type { ReactNode } from "react";
import { OutOfDatePill, VerdictChip } from "@/components/feaso/bits";
import { money, pct } from "@/lib/sites/format";
import { sectionSummaries, verdictWhy, type SectionKey } from "@/lib/sites/overview";
import { verdictFor } from "@/lib/sites/results";
import { nextActions, topRisks, type Severity } from "@/lib/sites/risks";
import { fullHref, researchHref, type FullStep } from "@/lib/sites/routes";
import { GATE_INTO, nextStage, STAGE_LABELS } from "@/lib/sites/stages";
import type { ToResolve } from "@/lib/sites/to-resolve";
import { CheckLaterButton } from "./check-later";
import { CostsPanel, FinancePanel, ProductPanel, SalesPanel, SitePanel, type PanelProps } from "./panels";
import { PathwayRecommendation } from "./pathway-adopt";
import { PathwaySwitch } from "./pathway-switch";
import type { SitePageData } from "./site-data";

/**
 * The site overview (Package A1, ux-principles "Site page"): summary card,
 * top risks, next actions, collapsed detail sections, and the "To resolve"
 * box. Everything here is read-only; each item links to where it's fixed.
 */
export function SiteOverview({ data }: { data: SitePageData }) {
  const { bundle, results, mode } = data;
  const open = data.stage.resolve;
  // What's needed to unlock the next stage (editors: the gate is theirs to pass).
  const next = nextStage(bundle.site.status);
  const gateKey = next ? GATE_INTO[next] : undefined;
  const unlock = data.editable && next && gateKey ? { stage: STAGE_LABELS[next], open: data.stage.gates[gateKey].open } : null;
  const risks = topRisks(bundle, results, open);
  const actions = nextActions(bundle, results, open);
  const sections = sectionSummaries(bundle, data.inputs, { canReadResearch: data.author });
  const panel: PanelProps = { bundle, inputs: data.inputs, proposedHeight: data.proposedHeight, results };

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start" data-testid="site-overview">
      <SummaryCard data={data} />
      <ToResolveBox open={open} unlock={unlock} />
      <div className="grid gap-5 md:grid-cols-2 lg:col-start-1">
        <Card title="Top risks" testId="top-risks">
          {risks.length ? (
            <ul className="space-y-2">
              {risks.map((r) => (
                <li key={r.text} className="flex items-baseline gap-3">
                  <SeverityWord severity={r.severity} />
                  <Link href={r.href} className="underline-offset-4 hover:underline">
                    {r.text}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-olive/75">No risks found in the data so far.</p>
          )}
        </Card>
        <Card title="Next actions" testId="next-actions">
          <ul className="space-y-2">
            {actions.map((a) => (
              <li key={a.label}>
                <Link
                  href={a.href}
                  className={`flex min-h-11 items-center justify-between gap-3 rounded-lg px-4 font-medium ${
                    a.primary ? "bg-olive text-cream hover:bg-olive/90" : "border-2 border-olive/20 hover:bg-olive/5"
                  }`}
                >
                  <span>{a.label}</span>
                  <span aria-hidden>›</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <section aria-label="Details" className="rounded-2xl bg-white/50 px-4 sm:px-6 lg:col-start-1" data-testid="detail-sections">
        {sections.map((s) => (
          <details key={s.key} className="group border-b border-olive/10 last:border-b-0" data-section={s.key}>
            <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 [&::-webkit-details-marker]:hidden">
              <strong className="font-semibold">{s.title}</strong>
              <span className="flex items-center gap-2 text-sm text-olive/75">
                <span>{s.line}</span>
                <span aria-hidden className="transition-transform group-open:rotate-90">
                  ›
                </span>
              </span>
            </summary>
            <div className="space-y-4 pb-5">
              <SectionLink data={data} section={s.key} />
              {s.key === "planning" && <SitePanel {...panel} />}
              {s.key === "product" && <ProductPanel {...panel} />}
              {s.key === "sales" && <SalesPanel {...panel} canSeeLicensed={data.author} people={data.people} />}
              {s.key === "costs" && <CostsPanel {...panel} />}
              {s.key === "finance" && <FinancePanel {...panel} />}
            </div>
          </details>
        ))}
      </section>
      {mode === "quick" && (
        <p className="text-sm text-olive/75 lg:col-start-1">
          This site is at the quick screen: the figures above are the quick screen&apos;s.
        </p>
      )}
    </div>
  );
}

const SECTION_TAB: Record<Exclude<SectionKey, "research">, FullStep> = { planning: "site", product: "product", sales: "sales", costs: "costs", finance: "finance" };

function SectionLink({ data, section }: { data: SitePageData; section: SectionKey }) {
  const id = data.bundle.site.id;
  if (section === "research") {
    if (!data.author) return <p className="text-sm text-olive/75">Research details are available to Analysts and Admins.</p>;
    return (
      <Link href={researchHref(id)} className="inline-flex min-h-11 items-center font-medium underline underline-offset-4">
        Open Research
      </Link>
    );
  }
  return (
    <Link href={fullHref(id, SECTION_TAB[section])} className="inline-flex min-h-11 items-center font-medium underline underline-offset-4">
      {data.editable ? "Edit" : "Open"} in the full feasibility
    </Link>
  );
}

function SummaryCard({ data }: { data: SitePageData }) {
  const { results, mode, bundle } = data;
  const s = results?.summary ?? null;
  const verdict = verdictFor(s, mode);
  const why = verdictWhy(results, mode);
  const target = s?.targetPct ?? null;
  return (
    <section aria-label="Summary" className="space-y-4 rounded-2xl bg-white/60 p-4 shadow-[0_1px_0_rgb(49_61_42/0.1)] sm:p-6 lg:col-start-1" data-testid="summary-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <VerdictChip verdict={verdict} incomplete={results?.status === "incomplete"} size="lg" />
          {why && <span className="text-sm text-olive/80">{why}</span>}
          {data.stale && <OutOfDatePill />}
        </div>
        <PathwaySwitch devType={bundle.scenario?.dev_type ?? null} adopted={data.adoption?.adopted?.label} />
      </div>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Figure label="Profit" value={money(s?.profit)} />
        <Figure label="Margin on cost" value={pct(s?.marginOnCost)} />
        <Figure label={target !== null ? `Max offer at ${target}%` : "Max offer"} value={money(s?.residualLandValue)} note="Residual land value at the target margin" />
        <Figure label="Equity IRR" value={pct(s?.equityIRR)} />
      </dl>
      <PathwayRecommendation />
    </section>
  );
}

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl bg-cream p-3" title={note}>
      <dt className="text-sm text-olive/75">{label}</dt>
      <dd className="text-xl font-semibold tabular-nums sm:text-2xl">{value}</dd>
    </div>
  );
}

const SEVERITY_STYLE: Record<Severity, string> = {
  HIGH: "text-[#8f3a25]",
  MEDIUM: "text-[#7a4a0e]",
  LOW: "text-olive/70",
};

function SeverityWord({ severity }: { severity: Severity }) {
  return <span className={`min-w-16 shrink-0 text-xs font-bold tracking-wide ${SEVERITY_STYLE[severity]}`}>{severity}</span>;
}

function Card({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3 rounded-2xl bg-white/50 p-4 sm:p-5" data-testid={testId}>
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function ToResolveBox({ open, unlock }: { open: ToResolve; unlock: { stage: string; open: number } | null }) {
  return (
    <aside
      aria-label="To resolve"
      className="space-y-3 rounded-2xl bg-white/50 p-4 sm:p-5 lg:col-start-2 lg:row-span-4 lg:row-start-1"
      data-testid="to-resolve"
      data-count={open.count}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">To resolve</h2>
        <span className="rounded-full bg-olive px-2.5 py-0.5 text-sm font-semibold text-cream">{open.count}</span>
      </div>
      {open.count === 0 ? (
        <p className="text-sm text-olive/75">Nothing to resolve.</p>
      ) : (
        open.groups.map((g) => (
          <div key={g.key} className="space-y-1" data-group={g.key}>
            <h3 className="text-xs font-bold tracking-wide text-olive/70 uppercase">
              {g.label} · {g.items.length}
            </h3>
            <ul>
              {g.items.map((i) => (
                <li key={i.id} className="border-b border-olive/10 text-sm last:border-b-0">
                  <Link href={i.href} className="flex min-h-11 items-center justify-between gap-2 py-1 text-sm hover:bg-olive/5">
                    <span className="min-w-0 break-words">{i.text}</span>
                    <span aria-hidden>›</span>
                  </Link>
                  <span className="flex flex-wrap justify-end">
                    <CheckLaterButton item={i} />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
      {unlock && (
        <p className="border-t-2 border-olive/10 pt-2 text-sm font-medium" data-testid="unlock-line">
          <a href="#gate" className="underline-offset-4 hover:underline">
            {unlock.open === 0 ? `Ready for ${unlock.stage}` : `To unlock ${unlock.stage}: ${unlock.open} ${unlock.open === 1 ? "item" : "items"}`}
          </a>
        </p>
      )}
    </aside>
  );
}
