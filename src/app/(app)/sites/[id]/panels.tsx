import type { ReactNode } from "react";
import { CHECKLIST } from "@/lib/engine/core/checklist";
import { Fields, Note, Section, UnconfirmedPill } from "@/components/feaso/bits";
import { configFor, devTypeOf, type DevTypeConfig } from "@/lib/sites/dev-types";
import { ruleNumber } from "@/lib/rules/packs";
import { readChecks, readControls, readVariations, targetMarginPct } from "@/lib/sites/engine-request";
import { readFieldMeta, type MetaEntry } from "@/lib/sites/field-meta";
import { pathwayEvaluation, pathwayLines } from "@/lib/sites/pathways";
import { fsrOptions } from "@/lib/sites/planning-view";
import { FsrOptions } from "./fsr-options";
import { CONTROL_UNITS } from "./control-units";
import { RowGroup, RowNote, RowSource, ValueRow } from "./value-row";
import { checkAnchor } from "@/lib/sites/routes";
import { testWord } from "@/lib/sites/rows";
import { money, monthYear, pct, pctValue, quantity, sourceText } from "@/lib/sites/format";
import { SourceLink, SourceLinks } from "@/components/source-link";
import { possibleDuplicates } from "@/lib/research/dedupe";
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

/** Viewers' note, and research imported from the old tool (Analysts and Admins; Claude research has its own panel, 5c-2). */
export function ResearchPanel({ research, canReadResearch, title = "Research" }: { research: ResearchView | null; canReadResearch: boolean; title?: string }) {
  if (!canReadResearch) {
    return (
      <Section title="Research">
        <Note>Research is visible to Analysts and Admins.</Note>
      </Section>
    );
  }
  if (!research) return null;
  const block = (title: string, body: string) =>
    body ? (
      <div className="space-y-1">
        <h3 className="font-semibold">{title}</h3>
        <p className="whitespace-pre-line text-sm leading-relaxed">{body}</p>
      </div>
    ) : null;
  return (
    <Section title={title} intro={research.date ? `Researched ${research.date}.` : undefined}>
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
                {s.title && !/^https?:/i.test(s.title) && <span>{s.title} </span>}
                <SourceLink url={s.url} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  );
}

/* ---------------- Site & planning ---------------- */

/** Housing SEPP low and mid-rise standards, from the state rule pack. */
const LMR = {
  lot: ruleNumber("STATE-LMR", "lot_min"),
  width: ruleNumber("STATE-LMR", "width_min"),
  fsr: ruleNumber("STATE-LMR", "fsr_max"),
  height: ruleNumber("STATE-LMR", "height_max"),
};

const controlRows = (cfg: DevTypeConfig): [key: string, label: string, unit: string][] =>
  cfg.controlKeys.map((k) => [k, cfg.controlLabels[k] ?? k, CONTROL_UNITS[k] ?? ""]);

/** The number of dwellings the engine used (2 for a duplex). */
const dwellingsOf = (inputs: Record<string, unknown>, cfg: DevTypeConfig) => (cfg.devType === "duplex" ? 2 : n(inputs, "dwellings"));

/** A value's source: its description (no raw URL) and, when it has a link, one source chip. */
function FieldSource({ source, url, className = "" }: { source: string; url?: string | null; className?: string }) {
  const text = sourceText(source, url);
  return (
    <span className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-olive/60 ${className}`}>
      {text && <span>Source: {text}</span>}
      <SourceLink url={url} />
    </span>
  );
}

export function SitePanel({ bundle, inputs, proposedHeight, results }: PanelProps) {
  const s = bundle.site;
  const meta = readFieldMeta(s.field_meta);
  const devType = devTypeOf(bundle);
  const cfg = configFor(devType);
  const controls = readControls(s.controls);
  const checks = readChecks(s.checks);
  const variations = readVariations(s.variations, devType) as Record<string, { clause: string; note: string } | undefined>;
  const dwellings = dwellingsOf(inputs, cfg);
  const fsr = controls.maxFSR?.value ?? null;
  const fsrByPathway = fsrOptions(bundle);
  const pathway = pathwayLines(pathwayEvaluation(bundle));
  const fsrArea = s.site_area_m2 !== null && fsr !== null ? s.site_area_m2 * fsr : null;
  const notSet = (t = "—") => <span className="font-normal text-olive/60">{t}</span>;

  /** A site value with its source (when it has one); Confirmed or Unconfirmed when it came from research (5a). */
  const sourced = (label: string, value: string | null, field: string, e: MetaEntry | undefined) => (
    <ValueRow key={field} fields={[field]} label={label} value={value || notSet()} confirmed={e ? e.accepted !== false : undefined}>
      {e?.source ? <RowSource source={e.source} url={e.sourceUrl} /> : undefined}
    </ValueRow>
  );
  /** Site area and frontage (4b-3): source, and Confirmed or Unconfirmed. */
  const measure = (k: "siteArea" | "frontage", label: string, value: number | null, unit: string, source: string | null, accepted: boolean | null) => (
    <ValueRow key={k} id={`field-${k}`} fields={[k]} label={label} value={quantity(value, unit)} confirmed={accepted !== false} data={{ "data-confirmable": k }}>
      {source ? <RowSource source={source} /> : undefined}
    </ValueRow>
  );

  return (
    <div className="space-y-8">
      <RowGroup title="Site">
        <ValueRow label="Site name" value={s.name} />
        <ValueRow fields={["address"]} label="Address" value={s.address ?? notSet()} />
        {sourced("Council / LEP", s.council, "council", meta.fields.council)}
        {sourced("Lot / DP", s.lot_dp, "lotDp", meta.fields.lotDp)}
        {sourced("Zoning", s.zone, "zone", meta.fields.zone)}
        {sourced("Approval pathway", s.pathway, "pathway", meta.fields.pathway)}
        {sourced(`${cfg.useName} in land use table`, s.permissibility, "permissibility", meta.fields.permissibility)}
        {measure("siteArea", "Site area", s.site_area_m2, "m²", s.site_area_source, s.site_area_accepted)}
        {measure("frontage", "Frontage", s.frontage_m, "m", s.frontage_source, s.frontage_accepted)}
      </RowGroup>

      <RowGroup title="Development standards">
        {controlRows(cfg).map(([key, label, unit]) => {
          const c = controls[key];
          const value = c?.value ?? null;
          const reason = key === "maxFSR" && (fsrByPathway.length > 0 || pathway) ? <FsrOptions options={fsrByPathway} pathway={pathway} /> : null;
          return (
            <ValueRow
              key={key}
              id={`field-${key}`}
              fields={[key]}
              label={label}
              value={unit === ":1" ? (value === null ? notSet() : `${quantity(value)}:1`) : quantity(value, unit)}
              confirmed={c ? c.accepted !== false : false}
              data={{ "data-confirmable": key }}
            >
              {c?.source || reason ? (
                <>
                  {reason}
                  {c?.source && <RowSource source={c.source} />}
                </>
              ) : undefined}
            </ValueRow>
          );
        })}
        <ValueRow label="Proposed GFA per dwelling" value={quantity(n(inputs, "gfaEach"), "m²")} />
        <ValueRow label="Proposed height" value={quantity(proposedHeight, "m")}>
          <RowNote>Default 8.5 m unless set.</RowNote>
        </ValueRow>
      </RowGroup>

      <div className="space-y-2">
        {results?.standards ? (
          <RowGroup title="Standards test" id="standards">
            {results.standards.map((t) => {
              const v = variations[t.id];
              return (
                <ValueRow key={t.id} id={`test-${t.id}`} fields={[`test:${t.id}`]} word={testWord(t)} label={t.label} value={<span className="font-normal text-olive/85">{t.detail}</span>}>
                  {(t.variation && v) || t.unconfirmed?.length ? (
                    <>
                      {!!t.unconfirmed?.length && <RowNote>Relies on a value not yet confirmed, so it counts as unresolved.</RowNote>}
                      {t.variation === "sought" && v && (
                        <RowNote>
                          {v.clause}: {v.note}
                        </RowNote>
                      )}
                      {t.variation === "not-needed" && <RowNote>Variation recorded but not needed: the test passes.</RowNote>}
                    </>
                  ) : undefined}
                </ValueRow>
              );
            })}
          </RowGroup>
        ) : (
          <Section title="Standards test" id="standards">
            <Note>The standards can&apos;t be tested until the missing site values are filled in.</Note>
          </Section>
        )}
        {fsrArea !== null && cfg.devType === "duplex" && (
          <Note>
            Dual occupancy, whole site: max GFA at FSR {Math.round(fsrArea)} m² ({Math.round(fsrArea / 2)} m² per dwelling). Under the Housing SEPP low and mid-rise standards a
            dual occupancy needs {LMR.lot} m², {LMR.width} m frontage, max FSR {LMR.fsr}:1 and {LMR.height} m height. A council LEP can be more generous, so use whichever applies.
          </Note>
        )}
        {fsrArea !== null && cfg.devType === "townhouses" && (
          <Note>
            Max GFA at FSR: {Math.round(fsrArea)} m²{dwellings ? ` (${Math.floor(fsrArea / dwellings)} m² per dwelling for ${dwellings} dwellings)` : ""}. Check
            whether the Housing SEPP low and mid-rise standards for multi dwelling housing apply to the site, and use whichever control applies. The
            Torrens lots test applies only to Torrens title.
          </Note>
        )}
      </div>

      {Object.entries(CHECKLIST).map(([group, items]) => (
        <RowGroup key={group} title={group}>
          {items.map((item) => {
            const c = checks[item];
            const m = meta.checks[item];
            return (
              <ValueRow
                key={item}
                id={checkAnchor(item)}
                fields={[`check:${item}`]}
                label={item}
                value={c?.s || notSet("Not checked")}
                confirmed={m ? m.accepted !== false : undefined}
              >
                {c?.n || m?.source ? (
                  <>
                    {m?.source && <RowSource source={m.source} url={m.sourceUrl} />}
                    {c?.n && <RowNote>{c.n}</RowNote>}
                  </>
                ) : undefined}
              </ValueRow>
            );
          })}
        </RowGroup>
      ))}
    </div>
  );
}

/* ---------------- Product ---------------- */

export function ProductPanel({ bundle, inputs }: PanelProps) {
  const p = product(bundle);
  const cfg = configFor(devTypeOf(bundle));
  const fsr = readControls(bundle.site.controls).maxFSR?.value ?? null;
  const area = bundle.site.site_area_m2;
  const gfaEach = n(inputs, "gfaEach");
  const buildRate = n(inputs, "buildRate");
  const dwellings = dwellingsOf(inputs, cfg);
  const construction =
    gfaEach !== null && buildRate !== null && dwellings !== null
      ? dwellings * gfaEach * buildRate + (n(inputs, "external") ?? 0) + (n(inputs, "extras") ?? 0)
      : null;
  const lineValue = (key: string, kind: string): ReactNode =>
    kind === "money" ? money(n(inputs, key)) : kind === "count" ? (n(inputs, key) ?? "—") : quantity(n(inputs, key), "m²");
  const otherLines = cfg.productLineRows.filter((r) => !["buildRate", "gfaEach", "dwellings"].includes(r.key));
  const frontBack = p.type === "Front & back" && (bundle.site.frontage_m ?? 0) < 15;
  return (
    <div className="space-y-8">
      <RowGroup title="Product">
        {cfg.productFields.map((f) => (
          <ValueRow key={f.key} label={f.label} value={p[f.key] || "—"}>
            {f.key === "type" && frontBack ? <RowNote>Front-and-back layouts usually need room for a side driveway. Check the frontage and the DCP access controls.</RowNote> : undefined}
          </ValueRow>
        ))}
      </RowGroup>
      <RowGroup title="What the product sets">
        {cfg.devType !== "duplex" && <ValueRow label="Dwellings" value={dwellings ?? "—"} />}
        <ValueRow label="Build rate" value={buildRate === null ? "—" : `${money(buildRate)}/m²`} />
        <ValueRow label="GFA per dwelling" value={quantity(gfaEach, "m²")} />
        <ValueRow
          label={cfg.devType === "duplex" ? "Max GFA per dwelling at the dual occupancy FSR" : "Max GFA per dwelling at FSR"}
          value={area !== null && fsr !== null && dwellings ? quantity(Math.floor((area * fsr) / dwellings), "m²") : "—"}
        />
        <ValueRow label={`Construction (${dwellings ?? "?"} dwellings, before prelims)`} value={money(construction)} />
        {otherLines.map((r) => (
          <ValueRow key={r.key} label={r.label} value={lineValue(r.key, r.kind)} />
        ))}
      </RowGroup>
    </div>
  );
}

/* ---------------- Sales ---------------- */

export function SalesPanel({ bundle, inputs, results, canSeeLicensed }: PanelProps & { canSeeLicensed: boolean }) {
  const dups = possibleDuplicates(bundle.sales);
  const cfg = configFor(devTypeOf(bundle));
  const beds = Number(product(bundle).beds) || null;
  const stats = results?.analysis?.comps ?? null;
  const gfaEach = n(inputs, "gfaEach");
  const priceOverride = n(inputs, "priceOverride") ?? 0;
  return (
    <div id="sales" className="scroll-mt-4 space-y-8">
      <Section
        title="Comparable sales"
        intro={cfg.salesIntro}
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
                    <SourceLinks urls={[c.source_url, ...(c.source_urls ?? [])]} />
                    {dups.has(c.id) && <p className="text-xs font-medium text-[#8f3a25]">Possible duplicate of {dups.get(c.id)!.join(" and ")}</p>}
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
            <table className="w-full min-w-[50rem] text-left text-sm">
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
                  <th scope="col" className="px-3 py-2 font-medium">Source</th>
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
                        {dups.has(c.id) && <span className="block text-xs font-medium text-[#8f3a25]" data-testid="possible-duplicate">Possible duplicate of {dups.get(c.id)!.join(" and ")}</span>}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">{monthYear(c.sold_date)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{money(c.price)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{quantity(c.land_m2)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{quantity(c.gfa_m2)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{c.beds ?? "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{quantity(c.adjustment_pct)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{adjusted !== null && c.gfa_m2 ? money(adjusted / c.gfa_m2) : "—"}</td>
                      <td className="px-3 py-2">{c.included ? "Yes" : "No"}</td>
                      <td className="px-3 py-2">
                        <SourceLinks urls={[c.source_url, ...(c.source_urls ?? [])]} fallback="—" />
                      </td>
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
            ...(cfg.devType === "townhouses"
              ? ([
                  ...(inputs.scenario === "Sell all but N, keep N" ? [["Dwellings kept", n(inputs, "keep") ?? "—"]] : []),
                  ["Sales timing", salesTimingLabel(inputs.salesTiming)],
                ] as [ReactNode, ReactNode][])
              : []),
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

export function CostsPanel({ bundle, inputs, results }: PanelProps) {
  const cfg = configFor(devTypeOf(bundle));
  const m = (k: string) => money(n(inputs, k));
  const p = (k: string) => pctValue(n(inputs, k));
  const dutyOverride = n(inputs, "dutyOverride") ?? 0;
  /** One cost: the type's wording where it differs, and its note inside the row. */
  const row = (k: string, label: string, value: ReactNode, note?: ReactNode) => {
    const hint = note ?? cfg.inputHints[k];
    return (
      <ValueRow key={k} fields={k === "purchase" ? ["purchase"] : []} label={cfg.inputLabels[k] ?? label} value={value}>
        {hint ? <RowNote>{hint}</RowNote> : undefined}
      </ValueRow>
    );
  };
  return (
    <div className="space-y-8">
      <RowGroup title="Acquisition">
        {row("purchase", "Purchase price", m("purchase"))}
        {row(
          "dutyOverride",
          "Transfer duty (override)",
          dutyOverride > 0 ? money(dutyOverride) : "None: calculated",
          <>
            Transfer duty used: {money(results?.analysis?.transferDuty)}
            {dutyOverride > 0 ? " (override)" : " on the NSW general rates from 1 July 2026"}. Foreign purchaser surcharge is not included.
          </>,
        )}
        {row("purchLegal", "Purchase legals & conveyancing", m("purchLegal"))}
        {row("dd", "Due diligence (s10.7, survey, B&P, asbestos)", m("dd"))}
      </RowGroup>
      <RowGroup title="Consultants & authorities">
        {row("architect", "Architect & design", m("architect"))}
        {row("engineers", "Structural / civil / hydraulic", m("engineers"))}
        {row("surveyor", "Survey (detail & ID)", m("surveyor"))}
        {row("reports", "BASIX, arborist, geotech, acoustic, landscape", m("reports"))}
        {row("approval", "DA / CDC fees, PCA & certification", m("approval"))}
        {row("contrib", "Section 7.11 / 7.12 contributions", m("contrib"))}
        {row("services", "Sydney Water s73, Ausgrid, NBN", m("services"))}
        {row("subdiv", "Subdivision (plans, council, registration)", m("subdiv"))}
      </RowGroup>
      <div className="space-y-2">
        <RowGroup title="Construction">
          {row("demo", "Demolition incl. asbestos removal", m("demo"))}
          {row("buildRate", "Build rate on GFA (trade cost)", n(inputs, "buildRate") === null ? "—" : `${m("buildRate")}/m²`)}
          {row("external", "External works, driveways, fences, landscape", m("external"))}
          {row("extras", "Pools & extras", m("extras"))}
          {row("prelims", "Site preliminaries", p("prelims"))}
          {row("hbcf", "Home warranty (HBCF)", p("hbcf"))}
          {row("lsl", "Long service levy", p("lsl"))}
          {row("cont", "Contingency", p("cont"))}
        </RowGroup>
        <Note>No builder margin: your company builds it, so the margin shows up as profit.</Note>
      </div>
      <RowGroup title="Holding costs (per year)">
        {row("rates", "Council & water rates", m("rates"))}
        {row("landTax", "Land tax", m("landTax"))}
        {row("insur", "Insurance (incl. construction works)", m("insur"))}
      </RowGroup>
    </div>
  );
}

/* ---------------- Finance ---------------- */

export function FinancePanel({ bundle, inputs }: PanelProps) {
  const prog = { approve: n(inputs, "mApprove") ?? 0, build: n(inputs, "mBuild") ?? 0, sell: n(inputs, "mSell") ?? 0 };
  return (
    <div className="space-y-8">
      <RowGroup title="Programme">
        <ValueRow label="Purchase → approval" value={quantity(prog.approve, "months")} />
        <ValueRow label="Demolition & build" value={quantity(prog.build, "months")} />
        <ValueRow label="Sales period" value={quantity(prog.sell, "months")} />
        <ValueRow label="Total" value={quantity(totalMonths(prog), "months")}>
          <RowNote>
            {isStandardSplit(prog)
              ? "Standard split of the total (15 months is 3 / 10 / 2; 19 months is 4 / 12 / 3)."
              : "Override: the months differ from the standard split of the total."}
          </RowNote>
        </ValueRow>
      </RowGroup>
      <div className="space-y-2">
        <RowGroup title="Finance">
          <ValueRow label="Debt share of costs (LCR)" value={pctValue(n(inputs, "lvr"))} />
          <ValueRow label="Interest rate" value={`${pctValue(n(inputs, "rate"))} p.a.`} />
          <ValueRow label="Establishment & line fees" value={pctValue(n(inputs, "estab"))} />
          <ValueRow label="Target margin on cost" value={pctValue(targetMarginPct(bundle.orgDefaults, devTypeOf(bundle)))}>
            <RowNote>An organisation setting, the same for every site of this type.</RowNote>
          </ValueRow>
        </RowGroup>
        <Note>
          Equity goes in first: land, then soft costs, then construction. Debt interest is capitalised. IRR is worked out from monthly cash flows: land
          at month 0, soft costs spread across approval, construction across the build, and sale proceeds at the end
          {inputs.salesTiming === "staged" ? " or, with staged sales, as each dwelling settles (proceeds repay the loan first)" : ""}.
        </Note>
      </div>
    </div>
  );
}

/* ---------------- Quick screen inputs ---------------- */

export function QuickInputs({ bundle, inputs, results }: PanelProps) {
  const p = product(bundle);
  const devType = devTypeOf(bundle);
  const cfg = configFor(devType);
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
          [`${cfg.useName} permitted in the zone?`, bundle.site.permissibility ?? "—"],
          ...(cfg.devType === "townhouses" ? ([["Dwellings", p.dwellings || "—"]] as [ReactNode, ReactNode][]) : []),
          ["Finish level", p.quality || "—"],
          ["Bedrooms per dwelling", p.beds || "—"],
        ]}
      />
      <Note>Margins use the organisation target of {pct(targetMarginPct(bundle.orgDefaults, devType) / 100, 0)}.</Note>
    </Section>
  );
}

/** "At the end" / "Staged over the sales period". */
export function salesTimingLabel(v: unknown): string {
  return v === "staged" ? "Staged over the sales period" : "At the end (all settle together)";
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
      {source && <FieldSource source={source} />}
    </>,
    quantity(value, unit),
    accepted === false ? <UnconfirmedPill key="u" /> : undefined,
  ]);
}
