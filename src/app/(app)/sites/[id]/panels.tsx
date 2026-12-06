import type { ReactNode } from "react";
import { CHECKLIST } from "@/lib/engine/core/checklist";
import { Fields, Note, Section, TestPill, UnconfirmedPill } from "@/components/feaso/bits";
import { readChecks, readControls, readVariations, targetMarginPct } from "@/lib/sites/engine-request";
import { money, monthYear, pct, pctValue, quantity } from "@/lib/sites/format";
import { isStandardSplit, totalMonths } from "@/lib/sites/programme";
import type { ResearchView } from "@/lib/sites/research";
import type { StoredResults } from "@/lib/sites/results";
import type { Json, SiteBundle } from "@/lib/sites/types";

/**
 * Read-only tab panels for the full feasibility (Phase 4b-1). Values shown
 * are the ones the engine used: the scenario's inputs with gaps filled from
 * the organisation defaults.
 */

export type PanelProps = {
  bundle: SiteBundle;
  /** Effective engine inputs (buildEngineRequest(bundle).inputs). */
  inputs: Record<string, unknown>;
  proposedHeight: number;
  results: StoredResults | null;
};

export const n = (inputs: Record<string, unknown>, k: string): number | null => {
  const v = inputs[k];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};

const text = (v: Json | undefined): string => (typeof v === "string" || typeof v === "number" ? String(v) : "");

function product(bundle: SiteBundle): Record<string, string> {
  const p = bundle.scenario?.product;
  if (!p || typeof p !== "object" || Array.isArray(p)) return {};
  return Object.fromEntries(Object.entries(p).map(([k, v]) => [k, text(v)]));
}

/* ---------------- Research ---------------- */

export function ResearchPanel({ research, canReadResearch, researchStatus }: { research: ResearchView | null; canReadResearch: boolean; researchStatus: string }) {
  if (!canReadResearch) {
    return (
      <Section title="Research">
        <Note>Research is visible to Analysts and Admins.</Note>
      </Section>
    );
  }
  if (!research) {
    return (
      <Section title="Research">
        <Note>
          No research on this site yet{researchStatus === "requested" || researchStatus === "running" ? " (research has been requested)" : ""}. Running
          research from here comes in a later release.
        </Note>
      </Section>
    );
  }
  const block = (title: string, body: string) =>
    body ? (
      <div className="space-y-1">
        <h3 className="font-semibold">{title}</h3>
        <p className="whitespace-pre-line text-sm leading-relaxed">{body}</p>
      </div>
    ) : null;
  return (
    <Section title="Research" intro={research.date ? `Researched ${research.date}.` : undefined}>
      {block("Findings", research.summary)}
      {block("Planning notes", research.planning)}
      {block("Sales notes", research.sales)}
      {block("Not found, so check these yourself", research.gaps)}
      {research.sources.length > 0 && (
        <div className="space-y-1">
          <h3 className="font-semibold">Sources</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {research.sources.map((s, i) => (
              <li key={i}>
                {s.url ? (
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                    {s.title}
                  </a>
                ) : (
                  s.title
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  );
}

/* ---------------- Site & planning ---------------- */

const CONTROL_ROWS: [key: string, label: string, unit: string, hint?: string][] = [
  ["minLot", "Min lot size for dual occupancy", "m²"],
  ["minFront", "Min frontage", "m"],
  ["maxFSR", "Max FSR", ":1"],
  ["maxHt", "Max height", "m"],
  ["minSub", "Min subdivision lot (each)", "m²"],
];

export function SitePanel({ bundle, inputs, proposedHeight, results }: PanelProps) {
  const s = bundle.site;
  const controls = readControls(s.controls);
  const checks = readChecks(s.checks);
  const variations = readVariations(s.variations) as Record<string, { clause: string; note: string } | undefined>;
  const fsr = controls.maxFSR?.value ?? null;
  const fsrArea = s.site_area_m2 !== null && fsr !== null ? s.site_area_m2 * fsr : null;
  return (
    <div className="space-y-8">
      <Section title="Site">
        <Fields
          rows={[
            ["Site name", s.name],
            ["Address", s.address ?? "—"],
            ["Council / LEP", s.council ?? "—"],
            ["Lot / DP", s.lot_dp ?? "—"],
            ...siteMeasureRows(s),
            ["Zoning", s.zone ?? "—"],
            ["Dual occupancy in land use table", s.permissibility ?? "—"],
            ["Approval pathway", s.pathway ?? "—"],
          ]}
        />
      </Section>

      <Section title="Development standards">
        <Fields
          rows={[
            ...CONTROL_ROWS.map(([key, label, unit]): [ReactNode, ReactNode, ReactNode?] => {
              const c = controls[key];
              const value = c?.value ?? null;
              return [
                <>
                  {label}
                  {c?.source && <span className="block text-xs text-olive/60">Source: {c.source}</span>}
                </>,
                unit === ":1" ? (value === null ? "—" : `${quantity(value)}:1`) : quantity(value, unit),
                c?.accepted === false ? <UnconfirmedPill key="u" /> : undefined,
              ];
            }),
            ["Proposed GFA per dwelling", quantity(n(inputs, "gfaEach"), "m²")],
            [
              <>
                Proposed height
                <span className="block text-xs text-olive/60">Default 8.5 m unless set</span>
              </>,
              quantity(proposedHeight, "m"),
            ],
          ]}
        />
      </Section>

      <Section title="Standards test">
        {results?.standards ? (
          <div className="overflow-x-auto rounded-lg border-2 border-olive/10 bg-white/50">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Planning standards test</caption>
              <thead className="hidden border-b-2 border-olive/10 text-olive/80 sm:table-header-group">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">Test</th>
                  <th scope="col" className="px-3 py-2 font-medium">Result</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Site / control</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-olive/10">
                {results.standards.map((t) => (
                  <tr key={t.id} className="block px-3 py-2 sm:table-row sm:p-0">
                    <td className="block font-medium sm:table-cell sm:px-3 sm:py-2 sm:font-normal">{t.label}</td>
                    <td className="block py-1 sm:table-cell sm:px-3 sm:py-2">
                      <TestPill status={t.status} unconfirmed={!!t.unconfirmed?.length} variation={t.variation} />
                      {t.variation === "sought" && variations[t.id] && (
                        <p className="mt-1 text-xs text-olive/80">
                          {variations[t.id]!.clause}: {variations[t.id]!.note}
                        </p>
                      )}
                      {t.variation === "not-needed" && <p className="mt-1 text-xs text-olive/70">Variation recorded but not needed: the test passes.</p>}
                    </td>
                    <td className="block text-olive/85 tabular-nums sm:table-cell sm:px-3 sm:py-2 sm:text-right sm:text-olive">
                      <span className="sm:sr-only">Site / control: </span>
                      {t.detail}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Note>The standards can&apos;t be tested until the missing site values are filled in.</Note>
        )}
        {fsrArea !== null && (
          <Note>
            Max GFA at FSR: {Math.round(fsrArea)} m² ({Math.round(fsrArea / 2)} m² per dwelling). Under the Housing SEPP low and mid-rise standards a
            dual occupancy needs 450 m², 12 m frontage, max FSR 0.65:1 and 9.5 m height. A council LEP can be more generous, so use whichever applies.
          </Note>
        )}
      </Section>

      <Section title="Constraints, DCP and due diligence">
        {Object.entries(CHECKLIST).map(([group, items]) => (
          <div key={group} className="space-y-2">
            <h3 className="font-semibold">{group}</h3>
            <ul className="divide-y divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50">
              {items.map((item) => {
                const c = checks[item];
                return (
                  <li key={item} className="grid gap-1 px-3 py-2 text-sm sm:grid-cols-[1fr_10rem]">
                    <span>{item}</span>
                    <span className={c?.s === "Issue" ? "font-semibold text-[#8f3a25]" : c?.s ? "font-medium" : "text-olive/60"}>
                      {c?.s || "Not checked"}
                    </span>
                    {c?.n && <span className="text-olive/75 sm:col-span-2">{c.n}</span>}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </Section>
    </div>
  );
}

/* ---------------- Product ---------------- */

export function ProductPanel({ bundle, inputs }: PanelProps) {
  const p = product(bundle);
  const fsr = readControls(bundle.site.controls).maxFSR?.value ?? null;
  const area = bundle.site.site_area_m2;
  const gfaEach = n(inputs, "gfaEach");
  const buildRate = n(inputs, "buildRate");
  const construction =
    gfaEach !== null && buildRate !== null ? 2 * gfaEach * buildRate + (n(inputs, "external") ?? 0) + (n(inputs, "extras") ?? 0) : null;
  return (
    <div className="space-y-8">
      <Section title="Product">
        <Fields
          rows={[
            ["Dwelling type", p.type || "—"],
            ["Title", p.title || "—"],
            ["Finish level", p.quality || "—"],
            ["Bedrooms (each)", p.beds || "—"],
            ["Bathrooms (each)", p.baths || "—"],
            ["Car spaces (each)", p.cars || "—"],
            ["Pools", p.pool || "—"],
          ]}
        />
      </Section>
      <Section title="What the product sets">
        <Fields
          rows={[
            ["Build rate", buildRate === null ? "—" : `${money(buildRate)}/m²`],
            ["GFA per dwelling", quantity(gfaEach, "m²")],
            ["Max GFA per dwelling at FSR", area !== null && fsr !== null ? quantity(Math.floor((area * fsr) / 2), "m²") : "—"],
            ["Construction (2 dwellings, before prelims)", money(construction)],
            ["Subdivision", money(n(inputs, "subdiv"))],
            ["Pools & extras", money(n(inputs, "extras"))],
          ]}
        />
        {p.type === "Front & back" && (bundle.site.frontage_m ?? 0) < 15 && (
          <Note>Front-and-back layouts usually need room for a side driveway. Check the frontage and the DCP access controls.</Note>
        )}
      </Section>
    </div>
  );
}

/* ---------------- Sales ---------------- */

export function SalesPanel({ bundle, inputs, results, canSeeLicensed }: PanelProps & { canSeeLicensed: boolean }) {
  const beds = Number(product(bundle).beds) || null;
  const stats = results?.analysis?.comps ?? null;
  const gfaEach = n(inputs, "gfaEach");
  const priceOverride = n(inputs, "priceOverride") ?? 0;
  return (
    <div className="space-y-8">
      <Section
        title="Comparable sales"
        intro="Recent sales of new or near-new duplexes and semis nearby, ideally within 12 months and 1.5 km. Adjust % normalises each sale to your product (+ if your dwelling is better)."
      >
        {bundle.sales.length === 0 ? (
          <Note>No sales on file.</Note>
        ) : (
          <>
            <ul className="space-y-2 sm:hidden" data-testid="sales-cards" aria-label="Comparable sales">
              {bundle.sales.map((c) => {
                const adjusted = c.price !== null ? c.price * (1 + (c.adjustment_pct ?? 0) / 100) : null;
                const match = beds !== null && c.beds === beds;
                return (
                  <li key={c.id} className={`rounded-lg border-2 border-olive/10 p-3 text-sm ${match ? "bg-tan/10" : "bg-white/50"}`}>
                    <p className="font-medium">
                      {c.address}
                      {c.licensed && <span className="ml-2 rounded bg-olive/10 px-1.5 text-xs font-normal">Licensed</span>}
                    </p>
                    <p className="text-olive/80">
                      {monthYear(c.sold_date)} · <strong className="text-olive tabular-nums">{money(c.price)}</strong>
                      {match && " · same bedrooms"}
                    </p>
                    <dl className="mt-1 grid grid-cols-3 gap-x-3 gap-y-0.5 tabular-nums">
                      {(
                        [
                          ["Land", c.land_m2 === null ? "—" : `${quantity(c.land_m2)} m²`],
                          ["GFA", c.gfa_m2 === null ? "—" : `${quantity(c.gfa_m2)} m²`],
                          ["Beds", c.beds ?? "—"],
                          ["Adj", c.adjustment_pct === null ? "—" : `${quantity(c.adjustment_pct)}%`],
                          ["Adj. $/m²", adjusted !== null && c.gfa_m2 ? money(adjusted / c.gfa_m2) : "—"],
                          ["Used", c.included ? "Yes" : "No"],
                        ] as const
                      ).map(([k, v]) => (
                        <div key={k}>
                          <dt className="text-xs text-olive/70">{k}</dt>
                          <dd>{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </li>
                );
              })}
            </ul>
          <div className="hidden overflow-x-auto rounded-lg border-2 border-olive/10 bg-white/50 sm:block">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <caption className="sr-only">Comparable sales. Rows with the same bedroom count as the product are marked.</caption>
              <thead className="border-b-2 border-olive/10 text-olive/80">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">Address</th>
                  <th scope="col" className="px-3 py-2 font-medium">Sold</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Price</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Land m²</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">GFA m²</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Beds</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Adj %</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Adj. $/m²</th>
                  <th scope="col" className="px-3 py-2 font-medium">Used</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-olive/10">
                {bundle.sales.map((c) => {
                  const adjusted = c.price !== null ? c.price * (1 + (c.adjustment_pct ?? 0) / 100) : null;
                  const match = beds !== null && c.beds === beds;
                  return (
                    <tr key={c.id} className={match ? "bg-tan/10" : undefined}>
                      <td className="px-3 py-2">
                        {match && <span className="sr-only">Same bedrooms: </span>}
                        {c.address}
                        {c.licensed && <span className="ml-2 rounded bg-olive/10 px-1.5 text-xs">Licensed</span>}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">{monthYear(c.sold_date)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{money(c.price)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{quantity(c.land_m2)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{quantity(c.gfa_m2)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{c.beds ?? "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{quantity(c.adjustment_pct)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{adjusted !== null && c.gfa_m2 ? money(adjusted / c.gfa_m2) : "—"}</td>
                      <td className="px-3 py-2">{c.included ? "Yes" : "No"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
        {!canSeeLicensed && <Note>Licensed sales data isn&apos;t shown to Viewers.</Note>}
        <Fields
          rows={[
            ["Sales used", stats?.n ?? 0],
            ["Median adjusted price", money(stats?.med)],
            ["Average adjusted $/m² GFA", money(stats?.rate)],
            ["Implied by $/m² × your GFA", stats?.rate && gfaEach ? money(stats.rate * gfaEach) : "—"],
          ]}
        />
      </Section>

      <Section title="Exit">
        <Fields
          rows={[
            ["Exit strategy", String(inputs.scenario ?? "—")],
            ["Sale price per dwelling (override)", priceOverride > 0 ? money(priceOverride) : "None: using the median of the sales"],
            ["Agent commission", pctValue(n(inputs, "agentPct"))],
            ["Marketing & styling", money(n(inputs, "marketing"))],
            ["Sale legals per dwelling", money(n(inputs, "saleLegal"))],
          ]}
        />
        <Note>
          The company is GST registered. GST on the new dwellings is calculated under the margin scheme: (sale price − purchase price share) ÷ 11. Costs
          are entered ex-GST because input tax credits are claimed.
        </Note>
      </Section>
    </div>
  );
}

/* ---------------- Costs ---------------- */

export function CostsPanel({ inputs, results }: PanelProps) {
  const m = (k: string) => money(n(inputs, k));
  const p = (k: string) => pctValue(n(inputs, k));
  const dutyOverride = n(inputs, "dutyOverride") ?? 0;
  return (
    <div className="space-y-8">
      <Section title="Acquisition">
        <Fields
          rows={[
            ["Purchase price", m("purchase")],
            ["Transfer duty (override)", dutyOverride > 0 ? money(dutyOverride) : "None: calculated"],
            ["Purchase legals & conveyancing", m("purchLegal")],
            ["Due diligence (s10.7, survey, B&P, asbestos)", m("dd")],
          ]}
        />
        <Note>
          Transfer duty used: {money(results?.analysis?.transferDuty)}
          {dutyOverride > 0 ? " (override)" : " on the NSW general rates from 1 July 2026"}. Foreign purchaser surcharge is not included.
        </Note>
      </Section>
      <Section title="Consultants & authorities">
        <Fields
          rows={[
            ["Architect & design", m("architect")],
            ["Structural / civil / hydraulic", m("engineers")],
            ["Survey (detail & ID)", m("surveyor")],
            ["BASIX, arborist, geotech, acoustic, landscape", m("reports")],
            ["DA / CDC fees, PCA & certification", m("approval")],
            ["Section 7.11 / 7.12 contributions", m("contrib")],
            ["Sydney Water s73, Ausgrid, NBN", m("services")],
            ["Subdivision (plans, council, registration)", m("subdiv")],
          ]}
        />
      </Section>
      <Section title="Construction">
        <Fields
          rows={[
            ["Demolition incl. asbestos removal", m("demo")],
            ["Build rate on GFA (trade cost)", n(inputs, "buildRate") === null ? "—" : `${m("buildRate")}/m²`],
            ["External works, driveways, fences, landscape", m("external")],
            ["Pools & extras", m("extras")],
            ["Site preliminaries", p("prelims")],
            ["Home warranty (HBCF)", p("hbcf")],
            ["Long service levy", p("lsl")],
            ["Contingency", p("cont")],
          ]}
        />
        <Note>No builder margin: your company builds it, so the margin shows up as profit.</Note>
      </Section>
      <Section title="Holding costs (per year)">
        <Fields
          rows={[
            ["Council & water rates", m("rates")],
            ["Land tax", m("landTax")],
            ["Insurance (incl. construction works)", m("insur")],
          ]}
        />
      </Section>
    </div>
  );
}

/* ---------------- Finance ---------------- */

export function FinancePanel({ bundle, inputs }: PanelProps) {
  const prog = { approve: n(inputs, "mApprove") ?? 0, build: n(inputs, "mBuild") ?? 0, sell: n(inputs, "mSell") ?? 0 };
  return (
    <div className="space-y-8">
      <Section title="Programme">
        <Fields
          rows={[
            ["Purchase → approval", quantity(prog.approve, "months")],
            ["Demolition & build", quantity(prog.build, "months")],
            ["Sales period", quantity(prog.sell, "months")],
            ["Total", quantity(totalMonths(prog), "months")],
          ]}
        />
        <Note>
          {isStandardSplit(prog)
            ? "Standard split of the total (15 months is 3 / 10 / 2)."
            : "Override: the months differ from the standard split of the total."}
        </Note>
      </Section>
      <Section title="Finance">
        <Fields
          rows={[
            ["Debt share of costs (LCR)", pctValue(n(inputs, "lvr"))],
            ["Interest rate", `${pctValue(n(inputs, "rate"))} p.a.`],
            ["Establishment & line fees", pctValue(n(inputs, "estab"))],
            ["Target margin on cost", <>{pctValue(targetMarginPct(bundle.orgDefaults))} <span className="text-sm font-normal text-olive/70">(organisation setting)</span></>],
          ]}
        />
        <Note>
          Equity goes in first: land, then soft costs, then construction. Debt interest is capitalised. IRR is worked out from monthly cash flows: land
          at month 0, soft costs spread across approval, construction across the build, and sale proceeds at the end.
        </Note>
      </Section>
    </div>
  );
}

/* ---------------- Quick screen inputs ---------------- */

export function QuickInputs({ bundle, inputs, results }: PanelProps) {
  const p = product(bundle);
  const prog = { approve: n(inputs, "mApprove") ?? 0, build: n(inputs, "mBuild") ?? 0, sell: n(inputs, "mSell") ?? 0 };
  const override = n(inputs, "priceOverride") ?? 0;
  const stats = results?.analysis?.comps;
  return (
    <Section title="Quick screen" intro="A handful of inputs and a first answer. Everything else uses standard assumptions, listed under the result.">
      <Fields
        rows={[
          ["Address", bundle.site.address ?? "—"],
          ["Purchase / asking price", money(n(inputs, "purchase"))],
          [
            "Expected sale price per dwelling",
            override > 0 ? money(override) : stats?.n ? `${money(stats.med)} (median of ${stats.n} sales)` : "No price yet",
          ],
          ...siteMeasureRows(bundle.site),
          ["Programme", `${totalMonths(prog)} months (${prog.approve} / ${prog.build} / ${prog.sell})`],
          ["Dual occupancy permitted in the zone?", bundle.site.permissibility ?? "—"],
          ["Finish level", p.quality || "—"],
          ["Bedrooms per dwelling", p.beds || "—"],
        ]}
      />
      <Note>Margins use the organisation target of {pct(targetMarginPct(bundle.orgDefaults) / 100, 0)}.</Note>
    </Section>
  );
}

/** Site area and frontage, with their source and an Unconfirmed pill (4b-3). */
function siteMeasureRows(s: SiteBundle["site"]): [ReactNode, ReactNode, ReactNode?][] {
  return (
    [
      ["Site area", s.site_area_m2, "m²", s.site_area_source, s.site_area_accepted],
      ["Frontage", s.frontage_m, "m", s.frontage_source, s.frontage_accepted],
    ] as const
  ).map(([label, value, unit, source, accepted]) => [
    <>
      {label}
      {source && <span className="block text-xs text-olive/60">Source: {source}</span>}
    </>,
    quantity(value, unit),
    accepted === false ? <UnconfirmedPill key="u" /> : undefined,
  ]);
}
