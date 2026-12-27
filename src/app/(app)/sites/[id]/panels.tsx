import { packsOf } from "@/lib/rules/versions";
import type { ReactNode } from "react";
import { priceInUse, priceOverrideOf } from "@/lib/sites/sale-price";
import { AppraisalRow, PriceBreakdown, type People } from "./price-breakdown";
import { locationView, mapLink } from "@/lib/sites/location";
import { CHECKLIST } from "@/lib/engine/core/checklist";
import { allowanceOf } from "@/lib/engine/core/risk";
import { Fields, Note, Section, UnconfirmedPill } from "@/components/feaso/bits";
import { configFor, devTypeOf, type DevTypeConfig } from "@/lib/sites/dev-types";
import { ruleNumber } from "@/lib/rules/packs";
import { readChecks, readControls, readVariations, targetMarginPct } from "@/lib/sites/engine-request";
import { nicknameOf } from "@/lib/sites/edit";
import { readFieldMeta, type MetaEntry } from "@/lib/sites/field-meta";
import { adoptedOf, configForSite } from "@/lib/sites/adopted";
import { pathwayEvaluation, pathwayLines } from "@/lib/sites/pathways";
import { PRICE_EVIDENCE_ITEM } from "@/lib/sites/to-resolve";
import { fsrOptions } from "@/lib/sites/planning-view";
import { FsrOptions } from "./fsr-options";
import { CONTROL_UNITS } from "./control-units";
import { RiskAllowanceRows } from "./risk-rows";
import { checkLabel } from "./services-hint";
import { RowGroup, RowNote, RowSource, ValueRow } from "./value-row";
import { AppAnswer, PermissionAnswer, permissionText } from "./permission-answer";
import { NOT_KNOWN } from "@/lib/engine/core/standards-marks";
import { isNotKnownLater } from "@/lib/sites/check-later";
import { permissionUnconfirmed } from "@/lib/sites/permission-meta";
import { checkAnchor, fieldAnchor } from "@/lib/sites/routes";
import { LMR_TEXT, readFacts } from "@/lib/sites/facts";
import { SITE_TYPE_TEXT, type SiteType } from "@/lib/planning/boundaries";
import { saleItemIds, testWord } from "@/lib/sites/rows";
import { allowanceText, checkText, money, monthYear, pct, pctValue, quantity, sourceText } from "@/lib/sites/format";
import { SourceLink, SourceLinks } from "@/components/source-link";
import { possibleDuplicates } from "@/lib/research/dedupe";
import { shownLinks } from "@/lib/research/link-match";
import { isStandardSplit, totalMonths } from "@/lib/sites/programme";
import type { ResearchView } from "@/lib/sites/research";
import type { StoredResults } from "@/lib/sites/results";
import { NO_MINIMUM, type Json, type SiteBundle } from "@/lib/sites/types";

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
  const cfg = configForSite(bundle);
  const controls = readControls(s.controls, packsOf(bundle));
  const checks = readChecks(s.checks);
  const facts = readFacts(s.facts);
  const variations = readVariations(s.variations, devType) as Record<string, { clause: string; note: string } | undefined>;
  const dwellings = dwellingsOf(inputs, cfg);
  const fsr = controls.maxFSR?.value ?? null;
  const fsrByPathway = fsrOptions(bundle);
  const pathway = pathwayLines(pathwayEvaluation(bundle));
  const fsrArea = s.site_area_m2 !== null && fsr !== null ? s.site_area_m2 * fsr : null;
  const notSet = (t = "—") => <span className="font-normal text-olive/60">{t}</span>;

  /** A site value with its source (when it has one); Confirmed or Unconfirmed when it came from research (5a). */
  /** The same anchors as the editor's inputs, so "Go to it" lands here too (FIELD_ANCHOR in routes.ts). */
  const sourced = (label: string, value: string | null, field: string, e: MetaEntry | undefined) => (
    <ValueRow key={field} id={fieldAnchor(field)} fields={[field]} label={label} value={value || notSet()} confirmed={e ? e.accepted !== false : undefined}>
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
        <ValueRow id={fieldAnchor("address")} fields={["address"]} label="Address" value={s.address ?? notSet()} />
        {nicknameOf(s) && <ValueRow label="Nickname" value={s.name} />}
        {sourced("Council / LEP", s.council, "council", meta.fields.council)}
        {sourced("Lot / DP", s.lot_dp, "lotDp", meta.fields.lotDp)}
        {(() => {
          const loc = locationView(s);
          const m = meta.fields.location;
          return (
            <ValueRow id="field-location" fields={["location"]} label="Location (map point)" value={loc.coordinates ?? notSet()} confirmed={m ? m.accepted !== false : undefined} data={{ "data-location": "" }}>
              {loc.matched ? <RowNote>Matched to {loc.matched}{loc.matches === false ? ". Differs from the site's address." : ""}</RowNote> : undefined}
              {m?.source ? <RowSource source={m.source} url={m.sourceUrl} /> : undefined}
              {loc.point ? <SourceLink url={mapLink(loc.point)} label="View on map" /> : undefined}
            </ValueRow>
          );
        })()}
        {sourced("Zoning", s.zone, "zone", meta.fields.zone)}
        {sourced("Approval pathway", s.pathway, "pathway", meta.fields.pathway)}
        <ValueRow id={fieldAnchor("permissibility")} fields={["permissibility"]} label={`${cfg.useName} permitted in the zone`} value={<>{permissionText(bundle)}<AppAnswer bundle={bundle} /></>} confirmed={meta.fields.permissibility && !meta.fields.permissibility.override ? meta.fields.permissibility.accepted !== false : undefined}>
          <PermissionAnswer bundle={bundle} prefix="site-permit" confirmed={meta.fields.permissibility?.accepted} />
        </ValueRow>
        {measure("siteArea", "Site area", s.site_area_m2, "m²", s.site_area_source, s.site_area_accepted)}
        {measure("frontage", "Frontage", s.frontage_m, "m", s.frontage_source, s.frontage_accepted)}
      </RowGroup>

      {(facts.localProvisions || facts.lotSizeMap || facts.siteType || facts.lmr) && (
        <RowGroup title="Site facts" intro="From the planning lookup. A deposited plan or survey outranks the cadastre.">
          {(
            [
              ["localProvisions", "Clause Application area", ["localProvisions"]],
              ["lotSizeMap", "Lot Size Map", ["lotSizeMap"]],
              ["siteType", "Site type", ["siteType", "widthAtBuildingLine"]],
              ["lmr", "Low and mid-rise housing area", ["lmr"]],
            ] as const
          ).map(([k, label, fields]) => {
            const e = facts[k];
            if (!e) return null;
            const value = k === "lotSizeMap" && typeof e.value === "number" ? `${e.value.toLocaleString("en-AU")} m²` : k === "siteType" ? (SITE_TYPE_TEXT[e.value as SiteType] ?? String(e.value)) : k === "lmr" ? (LMR_TEXT[e.value as keyof typeof LMR_TEXT] ?? String(e.value)) : String(e.value);
            return (
              <ValueRow key={k} id={`field-${k}`} fields={fields} label={label} value={value} confirmed={k === "lmr" ? undefined : e.accepted}>
                {e.source ? <RowSource source={e.source} url={e.sourceUrl} /> : undefined}
              </ValueRow>
            );
          })}
        </RowGroup>
      )}

      <RowGroup title="Development standards">
        {controlRows(cfg).map(([key, label, unit]) => {
          const c = controls[key];
          const value = c?.value ?? null;
          const reason = key === "maxFSR" && (fsrByPathway.length > 0 || pathway || adoptedOf(bundle)) ? <FsrOptions options={fsrByPathway} /> : null;
          return (
            <ValueRow
              key={key}
              id={`field-${key}`}
              fields={[key]}
              label={label}
              value={c?.none ? NO_MINIMUM : value === null && isNotKnownLater(bundle, key) ? NOT_KNOWN : unit === ":1" ? (value === null ? notSet() : `${quantity(value)}:1`) : quantity(value, unit)}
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
        <ValueRow id="field-gfaEach" fields={["gfaEach"]} label="Proposed GFA per dwelling" value={quantity(n(inputs, "gfaEach"), "m²")} />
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
            const a = allowanceOf(item, c);
            return (
              <ValueRow
                key={item}
                id={checkAnchor(item)}
                fields={[`check:${item}`]}
                label={checkLabel(item)}
                value={checkText(c) || notSet("Not checked")}
                confirmed={m ? m.accepted !== false : undefined}
              >
                {c?.n || m?.source ? (
                  <>
                    {m?.source && <RowSource source={m.source} url={m.sourceUrl} />}
                    {c?.n && <RowNote>{c.n}</RowNote>}
                    {a && (
                      <RowNote>
                        Allowed for: {allowanceText(a)}. {a.firm ? "Quote or report received." : "On the Check later list until a quote or report firms it up."}
                      </RowNote>
                    )}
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
  const fsr = readControls(bundle.site.controls, packsOf(bundle)).maxFSR?.value ?? null;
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

export function SalesPanel({ bundle, inputs, results, canSeeLicensed, people = {} }: PanelProps & { canSeeLicensed: boolean; people?: People }) {
  const dups = possibleDuplicates(bundle.sales);
  const cfg = configFor(devTypeOf(bundle));
  const beds = Number(product(bundle).beds) || null;
  const stats = results?.analysis?.comps ?? null;
  const gfaEach = n(inputs, "gfaEach");
  return (
    <div id="sales" className="scroll-mt-4 space-y-8">
      <p className="text-olive/80">{cfg.salesIntro}</p>
      <div className="space-y-2" data-testid="sales-cards">
        <RowGroup title="Comparable sales">
          {bundle.sales.length === 0 && <p className="px-3 py-2 text-sm text-olive/75">No sales on file.</p>}
          {bundle.sales.map((c) => {
            const adjusted = c.price !== null ? c.price * (1 + (c.adjustment_pct ?? 0) / 100) : null;
            const match = beds !== null && c.beds === beds;
            return (
              <ValueRow
                key={c.id}
                id={`sale-${c.id}`}
                ids={saleItemIds(c.id)}
                label={
                  <>
                    {c.address}
                    {c.licensed && <span className="ml-2 rounded bg-olive/10 px-1.5 text-xs">Licensed</span>}
                  </>
                }
                value={`${money(c.price)} · ${monthYear(c.sold_date)}`}
                fallback={c.included ? "Used" : "Not used"}
              >
                {dups.has(c.id) && (
                  <p className="font-medium text-[#8f3a25]" data-testid="possible-duplicate">
                    Possible duplicate of {dups.get(c.id)!.join(" and ")}
                  </p>
                )}
                <SourceLinks urls={shownLinks(c.source, [c.source_url, ...(c.source_urls ?? [])]).urls} />
                {match && <RowNote>Same bedrooms as the product.</RowNote>}
                <dl className="grid grid-cols-3 gap-x-3 gap-y-1 tabular-nums sm:grid-cols-6">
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
              </ValueRow>
            );
          })}
        </RowGroup>
        {!canSeeLicensed && <Note>Licensed sales data isn&apos;t shown to Viewers.</Note>}
      </div>

      <RowGroup title="Sale price">
        <ValueRow id="exit-priceOverride" ids={[PRICE_EVIDENCE_ITEM]} label="Sale price per dwelling" value={money(results?.analysis?.pricePerDwelling ?? priceInUse(bundle))} />
        <ValueRow label="Average adjusted $/m² GFA" value={money(stats?.rate)} />
        <ValueRow label="Implied by $/m² × your GFA" value={stats?.rate && gfaEach ? money(stats.rate * gfaEach) : "—"} />
      </RowGroup>
      <PriceBreakdown bundle={bundle} people={people} summary={canSeeLicensed ? undefined : { n: stats?.n ?? 0, median: stats?.med ?? null, price: results?.analysis?.pricePerDwelling ?? null }} />
      {!canSeeLicensed && <AppraisalRow bundle={bundle} people={people} />}

      <div className="space-y-2">
        <RowGroup title="Exit">
          <ValueRow id="exit-scenario" label="Exit strategy" value={String(inputs.scenario ?? "—")} />
          {cfg.devType === "townhouses" && inputs.scenario === "Sell all but N, keep N" && <ValueRow label="Dwellings kept" value={String(n(inputs, "keep") ?? "—")} />}
          {cfg.devType === "townhouses" && <ValueRow label="Sales timing" value={salesTimingLabel(inputs.salesTiming)} />}
          <ValueRow label="Agent commission" value={pctValue(n(inputs, "agentPct"))} />
          <ValueRow label="Marketing & styling" value={money(n(inputs, "marketing"))} />
          <ValueRow label="Sale legals per dwelling" value={money(n(inputs, "saleLegal"))} />
        </RowGroup>
        <Note>
          The company is GST registered. GST on the new dwellings is calculated under the margin scheme: (sale price − purchase price share) ÷ 11. Costs
          are entered ex-GST because input tax credits are claimed.
        </Note>
      </div>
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
      <ValueRow key={k} id={`cost-${k}`} fields={k === "purchase" ? ["purchase"] : []} label={cfg.inputLabels[k] ?? label} value={value}>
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
      <RiskAllowanceRows bundle={bundle} show="cost" />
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
      <RiskAllowanceRows bundle={bundle} show="months" />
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
  const override = priceOverrideOf(bundle.scenario) ?? 0;
  const scaled = results?.analysis?.pricePerDwelling ?? null;
  const stats = results?.analysis?.comps;
  return (
    <Section title="Quick screen" intro="A handful of inputs and a first answer. Everything else uses standard assumptions, listed under the result.">
      <Fields
        rows={[
          ["Address", bundle.site.address ?? "—", undefined, "q-address"],
          ["Zone", bundle.site.zone ?? "—", readFieldMeta(bundle.site.field_meta).fields.zone?.accepted === false ? <UnconfirmedPill key="z" /> : undefined, "q-zone"],
          ["Purchase / asking price", money(n(inputs, "purchase")), undefined, "q-purchase"],
          [
            "Expected sale price per dwelling",
            override > 0 ? money(override) : stats?.n && stats.med ? (scaled && Math.abs(scaled - stats.med) >= 1 ? `${money(scaled)} (median-adjusted)` : `${money(stats.med)} (median of ${stats.n} sales)`) : "No price yet",
          ],
          ...siteMeasureRows(bundle.site),
          ["Programme", `${totalMonths(prog)} months (${prog.approve} / ${prog.build} / ${prog.sell})`, undefined, "q-total"],
          [`${cfg.useName} permitted in the zone`, <>{permissionText(bundle)}<AppAnswer bundle={bundle} /></>, permissionUnconfirmed(bundle.site) ? <UnconfirmedPill key="p" /> : undefined, "q-permit"],
          ...(cfg.devType === "townhouses" ? ([["Dwellings", p.dwellings || "—"]] as [ReactNode, ReactNode][]) : []),
          ["Finish level", p.quality || "—", undefined, "q-quality"],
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
function siteMeasureRows(s: SiteBundle["site"]): [ReactNode, ReactNode, ReactNode, string][] {
  return (
    [
      ["Site area", s.site_area_m2, "m²", s.site_area_source, s.site_area_accepted, "q-area"],
      ["Frontage", s.frontage_m, "m", s.frontage_source, s.frontage_accepted, "q-frontage"],
    ] as const
  ).map(([label, value, unit, source, accepted, id]) => [
    <>
      {label}
      {source && <FieldSource source={source} />}
    </>,
    quantity(value, unit),
    accepted === false ? <UnconfirmedPill key="u" /> : undefined,
    id,
  ]);
}
