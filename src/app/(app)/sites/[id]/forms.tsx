"use client";

import { packsOf } from "@/lib/rules/versions";
import { useMemo, useState, type ReactNode } from "react";
import { InputList, NumberInput, SelectInput, TextInput } from "@/components/feaso/inputs";
import { Note, Section } from "@/components/feaso/bits";
import { buttonClass, inputClass } from "@/components/ui";
import { CHECKLIST, type ChecklistEntry } from "@/lib/engine/core/checklist";
import { defaultPhase, defaultSeverity } from "@/lib/engine/core/risk";
import { configFor, devTypeOf, productFromJson } from "@/lib/sites/dev-types";
import { applyEdit, CHECK_STATUSES, keepsAdoptedGfa, nicknameOf, numberFromField, PRODUCT_OPTIONS, type CheckDraft, type PriceEdit, type SaleDraft, type SiteEdit } from "@/lib/sites/edit";
import { readChecks, readControls, targetMarginPct } from "@/lib/sites/engine-request";
import { readFieldMeta, type FieldMetaKey } from "@/lib/sites/field-meta";
import { AUTHORITY_TEXT, columnAuthority, LMR_TEXT, lmrOf, readFacts, type FactEntry } from "@/lib/sites/facts";
import { SITE_TYPE_TEXT, type SiteType } from "@/lib/planning/boundaries";
import { checkText, money, monthYear, pct, sourceLabel } from "@/lib/sites/format";
import { SourceLink, SourceLinks } from "@/components/source-link";
import { possibleDuplicates } from "@/lib/research/dedupe";
import { LINK_MISMATCH, shownLinks } from "@/lib/research/link-match";
import { bedDifference, distanceText, linkWasDropped, priceEnteredByHand, productSpec } from "@/lib/sites/near-misses";
import { compFlags, FLAG_TEXT } from "@/lib/research/comps";
import { adoptedOf, configForSite } from "@/lib/sites/adopted";
import { PRICE_EVIDENCE_ITEM } from "@/lib/sites/to-resolve";
import { isAssumed, priceArea, priceInUse, priceOverrideOf, productGfa, readSalePrice, suggestPrice } from "@/lib/sites/sale-price";
import { PriceArea } from "./price-area";
import { PriceBreakdown, type People } from "./price-breakdown";
import { useAdoption } from "./pathway-adopt";
import { fsrOptions } from "@/lib/sites/planning-view";
import { FsrOptions } from "./fsr-options";
import { splitProgramme, totalMonths } from "@/lib/sites/programme";
import { AppAnswer, NO_PERMISSION_DRAFT, PermissionAnswer, permissionEditOf, permissionText } from "./permission-answer";
import { isNotKnownLater } from "@/lib/sites/check-later";
import { NOT_KNOWN } from "@/lib/engine/core/standards-marks";
import { NO_MINIMUM, NO_MINIMUM_KEYS, type SiteBundle } from "@/lib/sites/types";
import type { StoredResults } from "@/lib/sites/results";
import { checkAnchor, researchHref } from "@/lib/sites/routes";
import { locationView, mapLink } from "@/lib/sites/location";
import Link from "next/link";
import { draftValue, saleItemIds } from "@/lib/sites/rows";
import { CONTROL_UNITS } from "./control-units";
import { IssueFields } from "./issue-fields";
import { CheckLaterBlank } from "./check-later";
import { BydaHint, checkLabel } from "./services-hint";
import { prefillFor, readDefaultAllowances, SERVICES_ITEM } from "@/lib/sites/default-allowances";
import { BYDA_ITEM } from "@/lib/sites/services";
import { RiskAllowanceRows } from "./risk-rows";
import { RowConfirm, RowGroup, RowNote, RowNumber, RowSelect, RowSource, RowText, ValueRow } from "./value-row";

/**
 * Editing forms, one per tab (Phase 4b-2). Each keeps its own field values
 * and reports the edit to the workspace on every change: only the fields
 * that differ from the saved site, or null when nothing does. The workspace
 * previews the edit and saves it.
 */

export type FormProps = {
  bundle: SiteBundle;
  /** Effective engine inputs for the saved site (defaults filled in). */
  inputs: Record<string, unknown>;
  onDraft: (edit: SiteEdit | null) => void;
  /** The results on show (the preview while editing), for figures a row explains (the duty used). */
  results?: StoredResults | null;
  /** Names for who set the price (D2). */
  people?: People;
};

const str = (v: unknown): string => (typeof v === "number" && Number.isFinite(v) ? String(v) : typeof v === "string" ? v : "");
const isEmpty = (e: SiteEdit) => Object.values(e).every((v) => v === undefined);

/** String state for a set of fields, with "changed" relative to the starting values. */
function useFields(initial: Record<string, string>) {
  const [values, setValues] = useState(initial);
  return {
    values,
    changed: (k: string) => values[k] !== initial[k],
    set: (k: string, v: string) => {
      const next = { ...values, [k]: v };
      setValues(next);
      return next;
    },
    setMany: (patch: Record<string, string>) => {
      const next = { ...values, ...patch };
      setValues(next);
      return next;
    },
    initial,
  };
}

function changedInputs(values: Record<string, string>, initial: Record<string, string>, keys: readonly string[], textKeys: readonly string[] = []) {
  const out: Record<string, number | string | null> = {};
  for (const k of keys) {
    if (values[k] === initial[k]) continue;
    out[k] = textKeys.includes(k) ? values[k] : numberFromField(values[k]);
  }
  return Object.keys(out).length ? out : undefined;
}

type Row = [key: string, label: string, unit?: string, hint?: string];

/* ---------------- Costs ---------------- */

const COST_GROUPS: [title: string, rows: Row[], note?: string][] = [
  [
    "Acquisition",
    [
      ["purchase", "Purchase price", "$"],
      ["dutyOverride", "Transfer duty override", "$", "0 = calculated on the NSW general rates"],
      ["purchLegal", "Purchase legals & conveyancing", "$"],
      ["dd", "Due diligence (s10.7, survey, B&P, asbestos)", "$"],
    ],
  ],
  [
    "Consultants & authorities",
    [
      ["architect", "Architect & design", "$"],
      ["engineers", "Structural / civil / hydraulic", "$"],
      ["surveyor", "Survey (detail & ID)", "$"],
      ["reports", "BASIX, arborist, geotech, acoustic, landscape", "$"],
      ["approval", "DA / CDC fees, PCA & certification", "$"],
      ["contrib", "Section 7.11 / 7.12 contributions", "$"],
      ["services", "Sydney Water s73, Ausgrid, NBN", "$"],
      ["subdiv", "Subdivision (plans, council, registration)", "$"],
    ],
  ],
  [
    "Construction",
    [
      ["demo", "Demolition incl. asbestos removal", "$"],
      ["buildRate", "Build rate on GFA (trade cost)", "$/m²"],
      ["external", "External works, driveways, fences, landscape", "$"],
      ["extras", "Pools & extras", "$"],
      ["prelims", "Site preliminaries", "%"],
      ["hbcf", "Home warranty (HBCF)", "%"],
      ["lsl", "Long service levy", "%"],
      ["cont", "Contingency", "%"],
    ],
    "No builder margin: your company builds it, so the margin shows up as profit.",
  ],
  [
    "Holding costs (per year)",
    [
      ["rates", "Council & water rates", "$"],
      ["landTax", "Land tax", "$"],
      ["insur", "Insurance (incl. construction works)", "$"],
    ],
  ],
];
const COST_KEYS = COST_GROUPS.flatMap(([, rows]) => rows.map(([k]) => k));

export function CostsForm({ bundle, inputs, onDraft, results }: FormProps) {
  const cfg = configFor(devTypeOf(bundle));
  /** The type's own label and note where it words a line differently. */
  const forType = (rows: Row[]): Row[] => rows.map(([k, label, unit, hint]) => [k, cfg.inputLabels[k] ?? label, unit, cfg.inputHints[k] ?? hint]);
  const f = useFields(Object.fromEntries(COST_KEYS.map((k) => [k, str(inputs[k])])));
  const change = (k: string, v: string) => {
    const next = f.set(k, v);
    const edit: SiteEdit = { inputs: changedInputs(next, f.initial, COST_KEYS) };
    onDraft(isEmpty(edit) ? null : edit);
  };
  const shown = (k: string, unit?: string): ReactNode => {
    const v = f.values[k] ?? "";
    if (!v.trim()) return <span className="font-normal text-olive/60">Default</span>;
    if (k === "dutyOverride" && Number(v) === 0) return <span className="font-normal">Calculated</span>;
    return draftValue(v, unit);
  };
  const dutyOverride = numberFromField(f.values.dutyOverride ?? "") ?? 0;
  return (
    <div className="space-y-8">
      <p className="text-olive/80">Open a row to change it. Clear a value to go back to the organisation&apos;s default.</p>
      {COST_GROUPS.map(([title, rows, note]) => (
        <div key={title} className="space-y-2">
          <RowGroup title={title}>
            {forType(rows).map(([k, label, unit, hint]) => (
              <ValueRow key={k} fields={k === "purchase" ? ["purchase"] : []} label={label} value={shown(k, unit)} changed={f.changed(k)}>
                {k === "dutyOverride" && (
                  <RowNote>
                    Transfer duty used: {money(results?.analysis?.transferDuty)}
                    {dutyOverride > 0 ? " (override)" : " on the NSW general rates from 1 July 2026"}. Foreign purchaser surcharge is not included.
                  </RowNote>
                )}
                <RowNumber id={`cost-${k}`} label={label} unit={unit} hint={hint} value={f.values[k] ?? ""} onChange={(v) => change(k, v)} />
              </ValueRow>
            ))}
          </RowGroup>
          {note && <Note>{note}</Note>}
        </div>
      ))}
      <RiskAllowanceRows bundle={bundle} show="cost" />
    </div>
  );
}

/* ---------------- Finance ---------------- */

const FINANCE_KEYS = ["mApprove", "mBuild", "mSell", "lvr", "rate", "estab"];

export function FinanceForm({ bundle, inputs, onDraft }: FormProps) {
  const f = useFields(Object.fromEntries(FINANCE_KEYS.map((k) => [k, str(inputs[k])])));
  const report = (next: Record<string, string>) => {
    const edit: SiteEdit = { inputs: changedInputs(next, f.initial, FINANCE_KEYS) };
    onDraft(isEmpty(edit) ? null : edit);
  };
  const months = { approve: Number(f.values.mApprove) || 0, build: Number(f.values.mBuild) || 0, sell: Number(f.values.mSell) || 0 };
  const [total, setTotal] = useState(String(totalMonths(months)));
  const applyTotal = () => {
    const t = numberFromField(total);
    if (t === null || !Number.isFinite(t)) return;
    const s = splitProgramme(t);
    report(f.setMany({ mApprove: String(s.approve), mBuild: String(s.build), mSell: String(s.sell) }));
  };
  const period = (k: string, label: string) => (
    <ValueRow key={k} label={label} value={draftValue(f.values[k] ?? "", "months")} changed={f.changed(k)}>
      <RowNumber id={`fin-${k}`} label={label} unit="months" value={f.values[k] ?? ""} onChange={(v) => report(f.set(k, v))} />
    </ValueRow>
  );
  const rate = (k: string, label: string, unit: string) => (
    <ValueRow key={k} label={label} value={draftValue(f.values[k] ?? "", unit)} changed={f.changed(k)}>
      <RowNumber id={`fin-${k}`} label={label} unit={unit} value={f.values[k] ?? ""} onChange={(v) => report(f.set(k, v))} />
    </ValueRow>
  );
  return (
    <div className="space-y-8">
      <p className="text-olive/80">Open a row to change it. The full results are below.</p>
      <RowGroup title="Programme">
        {period("mApprove", "Purchase → approval")}
        {period("mBuild", "Demolition & build")}
        {period("mSell", "Sales period")}
        <ValueRow label="Total" value={`${totalMonths(months)} months`}>
          <RowNote>The standard split of 15 months is 3 / 10 / 2. Enter a total to split it the standard way, or change each period above.</RowNote>
          <div className="flex flex-wrap items-end gap-3">
            <RowNumber id="fin-total" label="Total months" value={total} onChange={setTotal} />
            <button type="button" className={buttonClass.secondary} onClick={applyTotal}>
              Use the standard split
            </button>
          </div>
        </ValueRow>
      </RowGroup>
      <RiskAllowanceRows bundle={bundle} show="months" />
      <RowGroup title="Finance">
        {rate("lvr", "Debt share of costs (LCR)", "%")}
        {rate("rate", "Interest rate", "% p.a.")}
        {rate("estab", "Establishment & line fees", "%")}
        <ValueRow label="Target margin on cost" value={pct(targetMarginPct(bundle.orgDefaults, devTypeOf(bundle)) / 100, 0)}>
          <RowNote>An organisation setting, the same for every site of this type. Admins change it under Admin → Settings.</RowNote>
        </ValueRow>
      </RowGroup>
    </div>
  );
}

/* ---------------- Product ---------------- */

export function ProductForm({ bundle, inputs, onDraft }: FormProps) {
  const devType = devTypeOf(bundle) ?? "duplex";
  const cfg = configFor(devType);
  const start = productFromJson(bundle.scenario?.product, devType).stored;
  const f = useFields(start);
  const change = (k: string, v: string) => {
    const next = f.set(k, v);
    const changed = cfg.productFields.some(({ key }) => next[key] !== start[key]);
    onDraft(changed ? { product: next } : null);
  };
  let lines: Record<string, number> | null = null;
  try {
    const c = readControls(bundle.site.controls, packsOf(bundle));
    lines = cfg.productLines(productFromJson(f.values, devType).typed, bundle.site.site_area_m2, c.maxFSR?.value ?? null, bundle.orgDefaults);
  } catch {
    lines = null;
  }
  const lineValue = (key: string, kind: string) =>
    kind === "rate" ? `${money(lines![key])}/m²` : kind === "area" ? `${lines![key]} m²` : kind === "count" ? String(lines![key]) : money(lines![key]);
  const noFsr = readControls(bundle.site.controls, packsOf(bundle)).maxFSR?.value == null;
  const frontBack = f.values.type === "Front & back" && (bundle.site.frontage_m ?? 0) < 15;
  return (
    <div className="space-y-8">
      <p className="text-olive/80">Open a row to change it. A changed product sets the lines below when you save; you can still adjust each one on the Costs step.</p>
      <RowGroup title="Product">
        {cfg.productFields.map(({ key: k, label, options }) => (
          <ValueRow key={k} label={label} value={draftValue(f.values[k] ?? "")} changed={f.changed(k)}>
            {k === "type" && frontBack && <RowNote>Front-and-back layouts usually need room for a side driveway. Check the frontage and the DCP access controls.</RowNote>}
            <RowSelect
              id={`product-${k}`}
              label={label}
              value={f.values[k] ?? ""}
              options={f.values[k] && !options.includes(f.values[k]) ? [f.values[k], ...options] : options}
              onChange={(v) => change(k, v)}
            />
          </ValueRow>
        ))}
      </RowGroup>
      <RowGroup title="What the product sets">
        {lines ? (
          cfg.productLineRows.map(({ key, label, kind }) => (
            <ValueRow key={key} label={label} value={lineValue(key, kind)}>
              {key === "gfaEach" && keepsAdoptedGfa(bundle) ? (
                <RowNote>From the product&apos;s bedrooms. The adopted pathway&apos;s floor area ({String(inputs.gfaEach)} m² each) stays in use when the product changes.</RowNote>
              ) : key === "gfaEach" && noFsr ? <RowNote>GFA isn&apos;t capped at the FSR share until the max FSR is entered.</RowNote> : undefined}
            </ValueRow>
          ))
        ) : (
          <p className="px-3 py-2 text-sm text-olive/75">Choose every option to see what the product sets.</p>
        )}
      </RowGroup>
    </div>
  );
}

/* ---------------- Sales ---------------- */

type SaleRowState = {
  key: string;
  id?: string;
  address: string;
  sold_date: string;
  price: string;
  land_m2: string;
  gfa_m2: string;
  beds: string;
  baths: string;
  cars: string;
  adjustment_pct: string;
  source_url: string;
  licensed: boolean;
  included: boolean;
  accepted: boolean;
  /** Research details, shown read-only (5c-2). */
  source?: string;
  info?: { description: string | null; reason: string | null; searchOnly: boolean; newBuild: boolean | null; monthOnly: boolean; flags: string[]; beds: string | null; distance: string | null; priceByHand: boolean };
  /** Further links kept from merged duplicates (read-only). */
  moreLinks?: string[];
  /** Research gave a link that wasn't about this address, so none was stored. */
  linkDropped?: boolean;
  /** Other sales on the site that may be the same one (not merged: a person decides). */
  possibleDuplicateOf?: string[];
};

/** Research and paste sales start unconfirmed and carry their Confirmed box (5c-2). */
const confirmable = (r: SaleRowState) => r.source === "claude" || r.source === "paste";

const EXIT_KEYS = ["scenario", "agentPct", "marketing", "saleLegal"];
/** Townhouses also choose how many to keep and when sales settle (4c). */
const TOWNHOUSE_EXIT_KEYS = [...EXIT_KEYS, "keep", "salesTiming"];
const KEEP_EXIT = "Sell all but N, keep N";

function rowsFrom(bundle: SiteBundle): SaleRowState[] {
  const dups = possibleDuplicates(bundle.sales);
  const productBeds = productSpec(bundle.scenario, devTypeOf(bundle) ?? "duplex")?.beds ?? null;
  return bundle.sales.map((s) => ({
    moreLinks: s.source_urls ?? [],
    possibleDuplicateOf: dups.get(s.id) ?? [],
    key: s.id,
    id: s.id,
    address: s.address,
    sold_date: s.sold_date ?? "",
    price: str(s.price),
    land_m2: str(s.land_m2),
    gfa_m2: str(s.gfa_m2),
    beds: str(s.beds),
    baths: str(s.baths),
    cars: str(s.cars),
    adjustment_pct: str(s.adjustment_pct),
    source_url: s.source_url ?? "",
    licensed: s.licensed,
    included: s.included,
    accepted: s.accepted ?? true,
    source: s.source,
    linkDropped: linkWasDropped(s.field_sources),
    info:
      s.source === "claude" || s.source === "paste"
        ? {
            description: s.description ?? null,
            reason: s.adj_reason ?? null,
            searchOnly: s.seen_in === "search_only",
            newBuild: s.new_build ?? null,
            monthOnly: s.sold_date_precision === "month",
            flags: compFlags(
              { source: s.source, distance_m: s.distance_m ?? null, sold_date: s.sold_date },
              new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" }),
              bundle.site.lat !== null && bundle.site.lng !== null,
            ).map((f) => FLAG_TEXT[f]),
            beds: bedDifference(s.beds, productBeds),
            distance: distanceText(s.distance_m, s.distance_basis),
            priceByHand: priceEnteredByHand(s.field_sources),
          }
        : undefined,
  }));
}

/** The sale's source chips. A research sale's link that isn't about its address is never shown: it says so instead. */
function SaleLinks({ row }: { row: SaleRowState }) {
  const { urls, dropped } = shownLinks(row.source, [row.source_url, ...(row.moreLinks ?? [])]);
  const good = urls.filter((u) => sourceLabel(u));
  return (
    <>
      {good.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" data-testid="sale-sources">
          <span>Sources:</span>
          <SourceLinks urls={good} />
        </div>
      )}
      {(dropped || (row.linkDropped && !good.length)) && (
        <p className="text-xs text-olive/70" data-testid="sale-link-dropped">
          {good.length ? "Another link isn't" : "No link"} shown: {LINK_MISMATCH}. Add the sale&apos;s own page under its link.
        </p>
      )}
    </>
  );
}

function draftFrom(r: SaleRowState): SaleDraft {
  return {
    ...(r.id ? { id: r.id } : {}),
    address: r.address,
    sold_date: r.sold_date || null,
    price: numberFromField(r.price),
    land_m2: numberFromField(r.land_m2),
    gfa_m2: numberFromField(r.gfa_m2),
    beds: numberFromField(r.beds),
    baths: numberFromField(r.baths),
    cars: numberFromField(r.cars),
    adjustment_pct: numberFromField(r.adjustment_pct) ?? 0,
    source_url: r.source_url.trim() || null,
    licensed: r.licensed,
    included: r.included,
    ...(confirmable(r) ? { accepted: r.accepted } : {}),
  };
}

type PriceState = { choice: "median" | "typed"; price: string; /** Blank until a person accepts or changes it: the product's floor area stands in. */ gfa: string; gfaOk: boolean; reason: string; /** The median chosen again, for today's product. */ again?: true };

const areaText = (gfa: number | null | undefined): string => (gfa ? String(Math.round(gfa * 10) / 10) : "");
/** The floor area shown until a person accepts or changes it. A new price is for today's product. */
const startArea = (saved: SiteBundle, live: SiteBundle): string =>
  areaText((priceOverrideOf(saved.scenario) !== null && priceOverrideOf(saved.scenario) === priceOverrideOf(live.scenario) ? priceArea(live)?.gfa : null) ?? productGfa(live.scenario));

function priceStateOf(bundle: SiteBundle): PriceState {
  const r = readSalePrice(bundle.scenario);
  const set = priceOverrideOf(bundle.scenario);
  // An assumed price's wording is the app's own: typing over it needs a reason of their own.
  return { choice: set !== null ? "typed" : "median", price: set === null ? "" : String(set), gfa: r?.choice === "typed" && r.gfa ? areaText(r.gfa) : "", gfaOk: r?.choice === "typed" && !!r.gfa, reason: isAssumed(r) ? "" : (r?.reason ?? "") };
}

function priceEditOf(p: PriceState, start: PriceState): PriceEdit | undefined {
  if (p === start || JSON.stringify(p) === JSON.stringify(start)) return undefined;
  if (p.choice === "median") return { choice: "median" };
  return { choice: "typed", price: numberFromField(p.price) ?? 0, gfa: p.gfaOk ? numberFromField(p.gfa) : null, reason: p.reason.trim() || null };
}

/** The price's choices (D2); "Accept, check later" follows from the row itself. */
function PriceChoice({ saved, live, state, onChange, onUse, suggested }: { saved: SiteBundle; live: SiteBundle; state: PriceState; onChange: (p: PriceState) => void; onUse: () => void; suggested: boolean }) {
  const s = suggestPrice(live);
  const gfa = productGfa(live.scenario);
  const record = readSalePrice(live.scenario);
  const typed = state.choice === "typed" && !suggested;
  // Chosen again, the median is scaled to today's product.
  const again = !typed && !suggested && gfa !== null && (record?.choice !== "median" || record.gfa !== gfa);
  return (
    <div className="space-y-3">
      {/* With no floor area recorded, nobody knows whether the price is for another size: ask for it, below. */}
      {s && !s.unsized && !suggested && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border-2 border-tan/60 px-3 py-2" data-testid="price-suggestion">
          <p className="min-w-0">
            For {Math.round(s.gfa)} m²: <strong>{money(s.price)}</strong>. {s.text}. Unconfirmed.
            {s.far && " The floor areas are more than 25% apart, so treat it as rough."}
          </p>
          <span className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass.secondary} onClick={onUse}>
              Use
            </button>
          </span>
          <p className="basis-full text-olive/75">Your price stays as it is unless you choose Use.</p>
        </div>
      )}
      {suggested && (
        <div className="flex flex-wrap items-center justify-between gap-2" data-testid="price-suggested">
          <p>Using the suggested price once you save.</p>
          <button type="button" className={buttonClass.quiet} onClick={() => onChange(state)}>
            Keep my price
          </button>
        </div>
      )}
      <fieldset className="space-y-1">
        <legend className="font-medium">How is the price set?</legend>
        <label className="flex min-h-11 items-center gap-2">
          <input type="radio" name="price-choice" className="size-5 accent-olive" checked={!typed && !suggested} onChange={() => onChange({ ...state, choice: "median" })} />
          Use median-adjusted price
        </label>
        <label className="flex min-h-11 items-center gap-2">
          <input type="radio" name="price-choice" className="size-5 accent-olive" checked={typed} onChange={() => onChange({ price: state.price, gfa: state.gfa, gfaOk: state.gfaOk, reason: state.reason, choice: "typed" })} />
          Enter my own
        </label>
      </fieldset>
      {!typed && !suggested && (
        <RowNote>The median of the sales used, scaled by floor area only when 3 or more are within 25% of the product&apos;s size. Otherwise it&apos;s the plain median.</RowNote>
      )}
      {again && (
        <button type="button" className={buttonClass.secondary} onClick={() => onChange({ ...state, choice: "median", again: true })} data-testid="price-median-again">
          Work out the median for {Math.round(gfa!)} m²
        </button>
      )}
      {typed && (
        <>
          <RowNumber id="price-own" label="Price per dwelling" unit="$" value={state.price} onChange={(v) => onChange({ ...state, price: v })} />
          <PriceArea
            id="price-gfa"
            value={state.gfaOk ? state.gfa : startArea(saved, live)}
            confirmed={state.gfaOk}
            onChange={(v) => onChange({ ...state, gfa: v, gfaOk: true })}
            onConfirm={(on) => onChange({ ...state, gfa: on ? startArea(saved, live) : "", gfaOk: on })}
          />
          <RowText id="price-reason" label="Reason" hint="Where it comes from. Everyone who can see the site can read this, so don't name people or licensed sales" value={state.reason} onChange={(v) => onChange({ ...state, reason: v })} />
        </>
      )}
    </div>
  );
}

export function SalesForm({ bundle, inputs, onDraft, results, people = {} }: FormProps) {
  const cfg = configFor(devTypeOf(bundle));
  const exitKeys = cfg.devType === "townhouses" ? TOWNHOUSE_EXIT_KEYS : EXIT_KEYS;
  const startRows = rowsFrom(bundle);
  const [rows, setRows] = useState(startRows);
  const [nextKey, setNextKey] = useState(0);
  const f = useFields(Object.fromEntries(exitKeys.map((k) => [k, k === "keep" ? str(inputs.keep ?? 1) : str(inputs[k])])));
  const salesChanged = (rs: SaleRowState[]) => JSON.stringify(rs.map(draftFrom)) !== JSON.stringify(startRows.map(draftFrom));

  const [startPrice] = useState(() => priceStateOf(bundle));
  const [price, setPrice] = useState<PriceState>(startPrice);
  const [suggested, setSuggested] = useState(false);

  const editOf = (rs: SaleRowState[], values: Record<string, string>, p: PriceState, useIt: boolean): SiteEdit => ({
    inputs: changedInputs(values, f.initial, exitKeys, ["scenario", "salesTiming"]),
    sales: salesChanged(rs) ? rs.map(draftFrom) : undefined,
    price: useIt ? { choice: "assumed" } : priceEditOf(p, startPrice),
  });
  const send = (edit: SiteEdit) => onDraft(isEmpty(edit) ? null : edit);
  const report = (rs: SaleRowState[], values: Record<string, string>) => send(editOf(rs, values, price, suggested));
  const setPriceState = (p: PriceState) => {
    setPrice(p);
    setSuggested(false);
    send(editOf(rows, f.values, p, false));
  };
  const useSuggestion = () => {
    setSuggested(true);
    send(editOf(rows, f.values, price, true));
  };
  const current = editOf(rows, f.values, price, suggested);
  const priceEdit = current.price;
  // The site as edited, so the breakdown follows each change.
  const live = isEmpty(current) ? bundle : applyEdit(bundle, current).bundle;
  const updateRow = (key: string, patch: Partial<SaleRowState>) => {
    const next = rows.map((r) => (r.key === key ? { ...r, ...patch } : r));
    setRows(next);
    report(next, f.values);
  };
  const addRow = () => {
    const next = [
      ...rows,
      { key: `new-${nextKey}`, address: "", sold_date: "", price: "", land_m2: "", gfa_m2: "", beds: "", baths: "", cars: "", adjustment_pct: "0", source_url: "", licensed: false, included: true, accepted: true },
    ];
    setNextKey(nextKey + 1);
    setRows(next);
    report(next, f.values);
  };
  const removeRow = (key: string) => {
    const next = rows.filter((r) => r.key !== key);
    setRows(next);
    report(next, f.values);
  };
  const cell = `${inputClass} min-w-0 px-2 text-sm`;
  const saved = new Map(startRows.map((r) => [r.key, JSON.stringify(draftFrom(r))]));
  const rowChanged = (r: SaleRowState) => saved.get(r.key) !== JSON.stringify(draftFrom(r));
  const stats = results?.analysis?.comps ?? null;
  const gfaEach = typeof inputs.gfaEach === "number" ? inputs.gfaEach : null;
  const exitValue = (k: string, unit: string) => (f.values[k]?.trim() ? draftValue(f.values[k], unit) : <span className="font-normal text-olive/60">Default</span>);
  const exitRow = (k: string, label: string, unit: string, hint?: string, value?: ReactNode) => (
    <ValueRow key={k} label={label} value={value ?? exitValue(k, unit)} changed={f.changed(k)}>
      <RowNumber id={`exit-${k}`} label={label} unit={unit} hint={hint} value={f.values[k] ?? ""} onChange={(v) => report(rows, f.set(k, v))} />
    </ValueRow>
  );
  return (
    <div id="sales" className="scroll-mt-4 space-y-8">
      <p className="text-olive/80">{cfg.salesIntro}</p>
      <div className="space-y-2">
        <RowGroup title="Comparable sales">
          {rows.length === 0 && <p className="px-3 py-2 text-sm text-olive/75">No sales yet. Add the first one below.</p>}
          {rows.map((r, i) => (
            <ValueRow
              key={r.key}
              id={`sale-${r.key}`}
              ids={r.id ? saleItemIds(r.id) : []}
              label={
                <>
                  {r.address.trim() || `New sale ${i + 1}`}
                  {!r.id && <span className="ml-2 rounded bg-tan/25 px-1.5 text-xs">new</span>}
                  {r.source === "claude" && <span className="ml-2 rounded bg-olive/10 px-1.5 text-xs">from research</span>}
                </>
              }
              value={`${draftValue(r.price, "$")} · ${r.sold_date ? monthYear(r.sold_date) : "no date"}`}
              changed={rowChanged(r)}
              fallback={r.included ? "Used" : "Not used"}
            >
              {r.possibleDuplicateOf?.length ? (
                <p className="font-medium text-[#8f3a25]" data-testid="possible-duplicate">
                  Possible duplicate of {r.possibleDuplicateOf.join(" and ")}. Compare them under Possible duplicates above.
                </p>
              ) : null}
              <SaleLinks row={r} />
              {r.info && (
                <div className="space-y-1 text-olive/80" data-testid="sale-research-info">
                  {r.info.description && <p>{r.info.description}</p>}
                  {r.info.reason && <p>Suggested adjustment: {r.info.reason}</p>}
                  <p className="flex flex-wrap gap-x-3 text-xs">
                    {r.info.newBuild === true && <span>New or near-new</span>}
                    {r.info.newBuild === false && <span>Established (context, not like-for-like)</span>}
                    {r.info.distance && <span>{r.info.distance}</span>}
                    {r.info.beds && <span data-testid="sale-bed-difference">{r.info.beds}</span>}
                    {r.info.priceByHand && <span>Price entered by hand</span>}
                    {r.info.monthOnly && <span>Sale month only</span>}
                    {r.info.searchOnly && <span>Seen in search only (page not opened)</span>}
                    {r.info.flags.map((t) => (
                      <span key={t} className="font-medium text-[#8f3a25]">
                        {t}
                      </span>
                    ))}
                  </p>
                </div>
              )}
              <div className="grid gap-2 sm:grid-cols-[2fr_1fr]">
                <label className="space-y-1">
                  <span>Address</span>
                  <input className={cell} value={r.address} onChange={(e) => updateRow(r.key, { address: e.target.value })} />
                </label>
                <label className="space-y-1">
                  <span>Sold</span>
                  <input type="date" className={cell} value={r.sold_date} onChange={(e) => updateRow(r.key, { sold_date: e.target.value })} />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                {(
                  [
                    ["price", "Price $"],
                    ["land_m2", "Land m²"],
                    ["gfa_m2", "GFA m²"],
                    ["beds", "Beds"],
                    ["baths", "Baths"],
                    ["cars", "Cars"],
                    ["adjustment_pct", "Adjust %"],
                  ] as const
                ).map(([k, label]) => (
                  <label key={k} className="space-y-1">
                    <span>{label}</span>
                    <input inputMode="decimal" className={`${cell} text-right tabular-nums`} value={r[k]} onChange={(e) => updateRow(r.key, { [k]: e.target.value })} />
                  </label>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
                {confirmable(r) && (
                  <label className="flex min-h-11 items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      className="size-5 accent-olive"
                      checked={r.accepted}
                      onChange={(e) => updateRow(r.key, e.target.checked ? { accepted: true } : { accepted: false, included: false })}
                    />
                    Confirmed (checked against the source)
                  </label>
                )}
                <label className="flex min-h-11 items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-5 accent-olive"
                    checked={r.included}
                    disabled={confirmable(r) && !r.accepted}
                    onChange={(e) => updateRow(r.key, { included: e.target.checked })}
                  />
                  Use in the price{confirmable(r) && !r.accepted && <span className="text-olive/60"> (confirm it first)</span>}
                </label>
                <label className="flex min-h-11 items-center gap-2">
                  <input type="checkbox" className="size-5 accent-olive" checked={r.licensed} onChange={(e) => updateRow(r.key, { licensed: e.target.checked })} />
                  Licensed data (hidden from Viewers)
                </label>
              </div>
              {/* The URL is edited here only; the row shows it as a chip above. */}
              <details className="text-sm" data-testid="sale-link-edit">
                <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium">{r.source_url.trim() ? "Edit link" : "Add a link"}</summary>
                <label className="mt-1 flex min-w-60 items-center gap-2">
                  <span className="shrink-0">Link</span>
                  <input className={cell} value={r.source_url} placeholder="https://…" onChange={(e) => updateRow(r.key, { source_url: e.target.value })} />
                </label>
              </details>
              <button type="button" className={buttonClass.quiet} onClick={() => removeRow(r.key)} aria-label={`Remove sale ${i + 1}${r.address ? `, ${r.address}` : ""}`}>
                Remove this sale
              </button>
            </ValueRow>
          ))}
        </RowGroup>
        <button type="button" className={buttonClass.secondary} onClick={addRow}>
          Add a sale
        </button>
      </div>

      <RowGroup title="Sale price">
        <ValueRow id="exit-priceOverride" ids={[PRICE_EVIDENCE_ITEM]} label="Sale price per dwelling" value={money(priceInUse(live))} changed={priceEdit !== undefined}>
          <PriceChoice saved={bundle} live={live} state={price} onChange={setPriceState} onUse={useSuggestion} suggested={priceEdit?.choice === "assumed"} />
        </ValueRow>
        <ValueRow label="Average adjusted $/m² GFA" value={money(stats?.rate)} />
        <ValueRow label="Implied by $/m² × your GFA" value={stats?.rate && gfaEach ? money(stats.rate * gfaEach) : "—"} />
      </RowGroup>
      <PriceBreakdown bundle={live} people={people} unsaved={priceEdit !== undefined} />

      <div className="space-y-2">
        <RowGroup title="Exit">
          <ValueRow label="Exit strategy" value={f.values.scenario || "—"} changed={f.changed("scenario")}>
            <RowSelect id="exit-scenario" label="Exit strategy" value={f.values.scenario} options={cfg.exits} onChange={(v) => report(rows, f.set("scenario", v))} />
          </ValueRow>
          {cfg.devType === "townhouses" && f.values.scenario === KEEP_EXIT && exitRow("keep", "Dwellings kept", "", "Valued at the sale price and counted as a return")}
          {cfg.devType === "townhouses" && (
            <ValueRow label="Sales timing" value={f.values.salesTiming === "staged" ? "Staged" : "At the end"} changed={f.changed("salesTiming")}>
              {f.values.salesTiming === "staged" && (
                <RowNote>Staged: whole dwellings settle evenly across the sales months (any remainder in the last month). Each settlement repays the loan first, which saves interest.</RowNote>
              )}
              <RowSelect
                id="exit-timing"
                label="Sales timing"
                value={f.values.salesTiming}
                options={[
                  ["end", "At the end (all settle together)"],
                  ["staged", "Staged over the sales period"],
                ]}
                onChange={(v) => report(rows, f.set("salesTiming", v))}
              />
            </ValueRow>
          )}
          {exitRow("agentPct", "Agent commission", "%")}
          {exitRow("marketing", "Marketing & styling", "$")}
          {exitRow("saleLegal", "Sale legals per dwelling", "$")}
        </RowGroup>
        <Note>
          The company is GST registered. GST on the new dwellings is calculated under the margin scheme: (sale price − purchase price share) ÷ 11. Costs are
          entered ex-GST because input tax credits are claimed.
        </Note>
      </div>
    </div>
  );
}

/** What Lot / DP is for, and how it's corrected (D1). */
export function LotDpNote({ siteId }: { siteId: string }) {
  return (
    <RowNote>
      The legal parcel. It&apos;s used to order the title search, s10.7 certificate and deposited plan, to match uploaded documents to this site, and for the boundary on the cadastre. It comes from the planning lookup: if it&apos;s missing or wrong, correct the address, then{" "}
      <Link href={researchHref(siteId)} className="font-medium underline underline-offset-4">
        look up planning again
      </Link>
      .
    </RowNote>
  );
}

/* ---------------- Site & planning ---------------- */

const SITE_TEXT: [key: string, label: string][] = [
  ["address", "Address"],
  ["name", "Nickname (optional)"],
  ["council", "Council / LEP"],
  ["lot_dp", "Lot / DP"],
  ["zone", "Zoning"],
  ["pathway", "Approval pathway"],
];

/** sites columns whose value can carry a source in field_meta (5a). */
const META_KEY_OF: Record<string, FieldMetaKey> = { council: "council", lot_dp: "lotDp", zone: "zone", pathway: "pathway" };

export function SiteForm({ bundle, inputs, onDraft }: FormProps) {
  const cfg = configForSite(bundle);
  const CONTROL_KEYS = cfg.controlKeys;
  const s = bundle.site;
  const meta = readFieldMeta(s.field_meta);
  // Confirmed ticks for researched fields ("f.<key>") and checklist items ("c.<item>"): "yes"/"no".
  const ticks = useFields({
    ...Object.fromEntries(Object.entries(meta.fields).map(([k, e]) => [`f.${k}`, e!.accepted ? "yes" : "no"])),
    ...Object.fromEntries(Object.entries(meta.checks).map(([k, e]) => [`c.${k}`, e.accepted ? "yes" : "no"])),
  });
  const rec = s as unknown as Record<string, unknown>;
  const site = useFields({
    ...Object.fromEntries(SITE_TEXT.map(([k]) => [k, str(rec[k])])),
    name: nicknameOf(s) ?? "",
  });
  const [permission, setPermission] = useState(NO_PERMISSION_DRAFT);
  const startControls = readControls(s.controls, packsOf(bundle));
  const fsrByPathway = fsrOptions(bundle);
  const adoption = useAdoption();
  const adopted = adoptedOf(bundle)?.decision.wrote ?? null;
  // Site area, frontage and the planning controls: value, source, Confirmed ("yes"/"no").
  const ctrlInitial: Record<string, string> = {
    "siteArea.value": str(s.site_area_m2),
    "siteArea.source": s.site_area_source ?? "",
    "siteArea.accepted": s.site_area_accepted === false ? "no" : "yes",
    "frontage.value": str(s.frontage_m),
    "frontage.source": s.frontage_source ?? "",
    "frontage.accepted": s.frontage_accepted === false ? "no" : "yes",
    ...Object.fromEntries(
      CONTROL_KEYS.flatMap((k) => [
        [`${k}.value`, str(startControls[k]?.value)],
        [`${k}.source`, startControls[k]?.source ?? ""],
        [`${k}.none`, startControls[k]?.none ? "yes" : "no"],
        [`${k}.accepted`, startControls[k]?.accepted === false ? "no" : startControls[k] ? "yes" : "no"],
      ]),
    ),
  };
  const ctrl = useFields(ctrlInitial);
  // Q2 (4b-3): the tick applies to the value that was checked, so changing the value unticks it.
  const setValue = (k: string, v: string) => build(undefined, ctrl.setMany({ [`${k}.value`]: v, [`${k}.accepted`]: "no" }));
  // "No minimum" is an answer of its own: it clears the value (never 0) and needs its own source; unticking goes back to what was there, unconfirmed.
  const setNone = (k: string, on: boolean) => {
    const was = ctrlInitial[`${k}.none`] === "yes";
    const back = on === was;
    build(
      undefined,
      ctrl.setMany({
        [`${k}.none`]: on ? "yes" : "no",
        [`${k}.value`]: on || was ? "" : ctrlInitial[`${k}.value`],
        [`${k}.source`]: back ? ctrlInitial[`${k}.source`] : "",
        [`${k}.accepted`]: back ? ctrlInitial[`${k}.accepted`] : on ? "yes" : "no",
      }),
    );
  };
  const scen = useFields({ proposedHeight: str(inputs.proposedHeight ?? (bundle.scenario?.inputs as Record<string, unknown> | null)?.proposedHeight ?? 8.5), gfaEach: str(inputs.gfaEach) });
  const startChecks = readChecks(s.checks);
  const [checks, setChecks] = useState(startChecks);
  const allowanceDefaults = readDefaultAllowances(bundle.orgDefaults);
  // Site facts (pathway engine P1): Confirmed ticks, the LMR viewer's answer, where site area and frontage came from.
  const facts = readFacts(s.facts);
  const lmr = lmrOf(s);
  const authorityOf = (k: "siteArea" | "frontage") => columnAuthority(s, k) ?? "user";
  const fx = useFields({
    "c.localProvisions": facts.localProvisions?.accepted ? "yes" : "no",
    "c.lotSizeMap": facts.lotSizeMap?.accepted ? "yes" : "no",
    "c.siteType": facts.siteType?.accepted ? "yes" : "no",
    "c.adoptedGfa": adopted?.gfaAccepted ? "yes" : "no",
    "lmr.value": "",
    "lmr.checkedOn": new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" }),
    "a.siteArea": authorityOf("siteArea"),
    "a.frontage": authorityOf("frontage"),
  });

  // Changing a researched value unticks its Confirmed box (as for the controls, Q2 4b-3).
  const setSiteText = (k: string, v: string) => {
    const key = META_KEY_OF[k];
    const tk = key && meta.fields[key] ? ticks.set(`f.${key}`, "no") : ticks.values;
    build(site.set(k, v), undefined, undefined, undefined, tk);
  };
  const tick = (k: string, on: boolean) => build(undefined, undefined, undefined, undefined, ticks.set(k, on ? "yes" : "no"));
  const setFx = (k: string, v: string) => build(undefined, undefined, undefined, undefined, undefined, fx.set(k, v));

  const build = (sv = site.values, cv = ctrl.values, scv = scen.values, ch = checks, tk = ticks.values, fv = fx.values, pd = permission) => {
    const sitePatch: NonNullable<SiteEdit["site"]> = {};
    for (const [k] of SITE_TEXT) if (sv[k] !== site.initial[k]) sitePatch[k as "name"] = sv[k];
    for (const [k, col] of [
      ["siteArea", "site_area"],
      ["frontage", "frontage"],
    ] as const) {
      const num = k === "siteArea" ? "site_area_m2" : "frontage_m";
      if (cv[`${k}.value`] !== ctrlInitial[`${k}.value`]) sitePatch[num] = numberFromField(cv[`${k}.value`]);
      if (cv[`${k}.source`] !== ctrlInitial[`${k}.source`]) sitePatch[`${col}_source`] = cv[`${k}.source`].trim() || null;
      if (cv[`${k}.accepted`] !== ctrlInitial[`${k}.accepted`]) sitePatch[`${col}_accepted`] = cv[`${k}.accepted`] === "yes";
    }
    const controls: NonNullable<SiteEdit["controls"]> = {};
    for (const k of CONTROL_KEYS) {
      if (cv[`${k}.none`] === "yes") {
        if ([".none", ".source"].some((x) => cv[k + x] !== ctrlInitial[k + x])) controls[k] = { value: null, source: cv[`${k}.source`].trim() || null, accepted: true, none: true };
      } else if ([".none", ".value", ".source", ".accepted"].some((x) => cv[k + x] !== ctrlInitial[k + x])) {
        controls[k] = { value: numberFromField(cv[`${k}.value`]), source: cv[`${k}.source`].trim() || null, accepted: cv[`${k}.accepted`] === "yes" };
      }
    }
    const checksChanged = JSON.stringify(ch) !== JSON.stringify(startChecks);
    const fieldTicks: Partial<Record<FieldMetaKey, boolean>> = {};
    for (const [col, key] of Object.entries(META_KEY_OF)) {
      if (!meta.fields[key]) continue;
      const valueChanged = sv[col] !== site.initial[col];
      if (valueChanged || tk[`f.${key}`] !== ticks.initial[`f.${key}`]) fieldTicks[key] = tk[`f.${key}`] === "yes";
    }
    // Permissibility is worked out (D3): only its tick, unless it's being overridden or handed back to the rules.
    if (meta.fields.permissibility && !pd.choice && tk["f.permissibility"] !== ticks.initial["f.permissibility"]) fieldTicks.permissibility = tk["f.permissibility"] === "yes";
    // The location has no value to edit here (it's corrected by looking up again): only its tick.
    if (meta.fields.location && tk["f.location"] !== ticks.initial["f.location"]) fieldTicks.location = tk["f.location"] === "yes";
    const checkTicks: Record<string, boolean> = {};
    for (const item of Object.keys(meta.checks)) {
      const valueChanged = JSON.stringify(ch[item] ?? null) !== JSON.stringify(startChecks[item] ?? null);
      if (valueChanged || tk[`c.${item}`] !== ticks.initial[`c.${item}`]) checkTicks[item] = tk[`c.${item}`] === "yes";
    }
    const fieldMeta =
      Object.keys(fieldTicks).length || Object.keys(checkTicks).length
        ? { ...(Object.keys(fieldTicks).length ? { fields: fieldTicks } : {}), ...(Object.keys(checkTicks).length ? { checks: checkTicks } : {}) }
        : undefined;
    const factsEdit: NonNullable<SiteEdit["facts"]> = {};
    for (const k of ["localProvisions", "lotSizeMap", "siteType"] as const) {
      if (facts[k] && fv[`c.${k}`] !== fx.initial[`c.${k}`]) factsEdit.confirm = { ...factsEdit.confirm, [k]: fv[`c.${k}`] === "yes" };
    }
    if (fv["lmr.value"] === "outside" || fv["lmr.value"] === "inside") factsEdit.lmr = { value: fv["lmr.value"], checkedOn: fv["lmr.checkedOn"] };
    for (const k of ["siteArea", "frontage"] as const) {
      const a = fv[`a.${k}`];
      const valueChanged = cv[`${k}.value`] !== ctrlInitial[`${k}.value`];
      // A new value, or a changed choice, records where the value came from.
      if ((a === "user" || a === "plan") && (a !== fx.initial[`a.${k}`] || (valueChanged && a === "plan"))) factsEdit.authority = { ...factsEdit.authority, [k]: a };
    }
    const edit: SiteEdit = {
      facts: Object.keys(factsEdit).length ? factsEdit : undefined,
      permission: permissionEditOf(pd),
      adoptedGfa: adopted && fv["c.adoptedGfa"] !== fx.initial["c.adoptedGfa"] ? fv["c.adoptedGfa"] === "yes" : undefined,
      fieldMeta,
      site: Object.keys(sitePatch).length ? sitePatch : undefined,
      controls: Object.keys(controls).length ? controls : undefined,
      checks: checksChanged ? (Object.fromEntries(Object.entries(ch).map(([k, v]) => [k, { ...v, s: v?.s ?? "", n: v?.n ?? "" } satisfies CheckDraft]))) : undefined,
      inputs: changedInputs(scv, scen.initial, ["proposedHeight", "gfaEach"]),
    };
    onDraft(isEmpty(edit) ? null : edit);
  };

  /** To resolve fields for the site text rows. */
  const FIELDS_OF: Record<string, string[]> = { name: [], address: ["address"], council: ["council"], lot_dp: ["lotDp"], zone: ["zone"], pathway: ["pathway"] };
  const ctrlChanged = (k: string) => [".none", ".value", ".source", ".accepted"].some((x) => ctrl.changed(k + x));

  /** Site area, frontage or a planning control: value, source and Confirmed. */
  const confirmableRow = (k: string, label: string, unit: string, opts: { reason?: ReactNode; extra?: ReactNode; confirmLabel?: string } = {}) => {
    const mayBeNone = (NO_MINIMUM_KEYS as readonly string[]).includes(k);
    const none = ctrl.values[`${k}.none`] === "yes";
    return (
    <ValueRow
      key={k}
      id={`field-${k}`}
      fields={[k]}
      label={label}
      value={none ? NO_MINIMUM : !ctrl.values[`${k}.value`].trim() && isNotKnownLater(bundle, k) ? NOT_KNOWN : draftValue(ctrl.values[`${k}.value`], unit)}
      confirmed={ctrl.values[`${k}.accepted`] === "yes"}
      changed={ctrlChanged(k)}
      data={{ "data-confirmable": k }}
    >
      {opts.reason}
      {mayBeNone && <RowConfirm id={`site-${k}-none`} label={NO_MINIMUM} checked={none} onChange={(on) => setNone(k, on)} />}
      <div className="grid gap-3 sm:grid-cols-2">
        {!none && <RowNumber id={`site-${k}-value`} label={`Value (${unit})`} value={ctrl.values[`${k}.value`]} onChange={(v) => setValue(k, v)} />}
        <RowText id={`site-${k}-source`} label={none ? "Where it says so (required)" : "Source"} hint={none ? "The LEP or DCP clause, or who at the council and when" : undefined} value={ctrl.values[`${k}.source`]} onChange={(v) => build(undefined, ctrl.set(`${k}.source`, v))} />
      </div>
      {opts.extra}
      {!none && <RowConfirm
        id={`site-${k}-ok`}
        label={opts.confirmLabel ?? "Confirmed"}
        checked={ctrl.values[`${k}.accepted`] === "yes"}
        onChange={(on) => build(undefined, ctrl.set(`${k}.accepted`, on ? "yes" : "no"))}
      />}
    </ValueRow>
    );
  };

  /** Where site area or frontage was measured from (P1). */
  const measuredFrom = (k: "siteArea" | "frontage") => (
    <RowSelect
      id={`site-${k}-authority`}
      label="Measured from"
      value={fx.values[`a.${k}`]}
      options={[
        ...(fx.initial[`a.${k}`] === "cadastre" ? [["cadastre", AUTHORITY_TEXT.cadastre] as const] : []),
        ...(fx.initial[`a.${k}`] === "s10.7" ? [["s10.7", AUTHORITY_TEXT["s10.7"]] as const] : []),
        ["user", AUTHORITY_TEXT.user] as const,
        ["plan", AUTHORITY_TEXT.plan] as const,
      ]}
      onChange={(v) => {
        const next = fx.set(`a.${k}`, v);
        // Picking the deposited plan also names it as the source, unless a source was typed.
        if (v === "plan" && !ctrl.changed(`${k}.source`)) build(undefined, ctrl.set(`${k}.source`, AUTHORITY_TEXT.plan), undefined, undefined, undefined, next);
        else build(undefined, undefined, undefined, undefined, undefined, next);
      }}
    />
  );

  /** A site fact from the lookup: value, source, detail and Confirmed. */
  const factRow = (k: "localProvisions" | "lotSizeMap" | "siteType", label: string, value: string, entry: FactEntry, opts: { detail?: string; confirmLabel?: string; fields?: string[] } = {}) => (
    <ValueRow
      key={k}
      id={`field-${k}`}
      fields={opts.fields ?? [k]}
      label={label}
      value={value}
      confirmed={fx.values[`c.${k}`] === "yes"}
      changed={fx.changed(`c.${k}`)}
      data={{ "data-fact": k }}
    >
      <RowSource source={entry.source} url={entry.sourceUrl} />
      {opts.detail && <RowNote>{opts.detail}</RowNote>}
      <RowConfirm id={`fact-${k}-ok`} label={opts.confirmLabel ?? "Confirmed"} checked={fx.values[`c.${k}`] === "yes"} onChange={(on) => setFx(`c.${k}`, on ? "yes" : "no")} />
    </ValueRow>
  );

  /** The site's map point (the NSW address point): what it was matched to, Lot/DP and council, and Confirmed. */
  const locationRow = () => {
    const loc = locationView(s);
    const m = meta.fields.location;
    return (
      <ValueRow
        id="field-location"
        fields={["location"]}
        label="Location (map point)"
        value={loc.coordinates ?? <span className="font-normal text-olive/60">Not set</span>}
        changed={!!m && ticks.changed("f.location")}
        confirmed={m ? ticks.values["f.location"] === "yes" : undefined}
        data={{ "data-location": "" }}
      >
        <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr]" data-testid="location-detail">
          <dt className="font-medium">Matched to</dt>
          <dd>{loc.matched ?? <span className="text-olive/60">Not recorded</span>}</dd>
          <dt className="font-medium">Lot / DP</dt>
          <dd>{site.values.lot_dp || <span className="text-olive/60">Not entered</span>}</dd>
          <dt className="font-medium">Council / LEP</dt>
          <dd>{site.values.council || <span className="text-olive/60">Not entered</span>}</dd>
          <dt className="font-medium">Coordinates</dt>
          <dd className="tabular-nums">{loc.coordinates ?? <span className="text-olive/60">Not set</span>}</dd>
        </dl>
        <SourceLink url={mapLink(loc.point)} label="View on map" />
        {loc.matches === false && (
          <RowNote>
            <strong>Differs from the site&apos;s address</strong> ({s.address}). If the address is right, the point may be on another property: don&apos;t confirm it.
          </RowNote>
        )}
        {m && <RowSource source={m.source} url={m.sourceUrl} />}
        <RowNote>
          {loc.point ? "Wrong point? " : "Set by a planning lookup. "}Correct the address above and save, then{" "}
          <Link href={researchHref(s.id)} className="font-medium underline underline-offset-4">
            look up planning again
          </Link>{" "}
          on the Research page. A new point comes up as a difference to accept.
        </RowNote>
        {m && <RowConfirm id="site-location-ok" label="Confirmed (I've checked the point is on this site)" checked={ticks.values["f.location"] === "yes"} onChange={(on) => tick("f.location", on)} />}
      </ValueRow>
    );
  };

  const lmrDraft = fx.values["lmr.value"] as "" | "outside" | "inside";

  return (
    <div className="space-y-8">
      <p className="text-olive/80">Check each value. Open a row only if you need the source or want to change it.</p>
      <RowGroup title="Site">
        {SITE_TEXT.map(([k, label]) => {
          const key = META_KEY_OF[k];
          const m = key ? meta.fields[key] : undefined;
          // The legal parcel, from the cadastre or an applied document: nothing to type or tick (D1).
          if (k === "lot_dp") {
            return (
              <ValueRow key={k} id="site-lot_dp" fields={FIELDS_OF[k]} label={label} value={draftValue(site.values[k])} confirmed={m ? m.accepted !== false : undefined}>
                {m && <RowSource source={m.source} url={m.sourceUrl} />}
                <LotDpNote siteId={s.id} />
              </ValueRow>
            );
          }
          return (
            <ValueRow
              key={k}
              fields={FIELDS_OF[k]}
              label={label}
              value={draftValue(site.values[k])}
              changed={site.changed(k) || (!!key && ticks.changed(`f.${key}`))}
              confirmed={m ? ticks.values[`f.${key}`] === "yes" : undefined}
            >
              {m && <RowSource source={m.source} url={m.sourceUrl} />}
              <RowText id={`site-${k}`} label={label} hint={k === "name" ? "Shown in place of the address, e.g. in the Sites list. Leave it blank to use the address." : undefined} value={site.values[k]} onChange={(v) => setSiteText(k, v)} />
              {m && <RowConfirm id={`site-${k}-ok`} checked={ticks.values[`f.${key}`] === "yes"} onChange={(on) => tick(`f.${key}`, on)} />}
            </ValueRow>
          );
        })}
        {locationRow()}
        <ValueRow
          fields={["permissibility"]}
          id="site-permit"
          label={`${cfg.useName} permitted in the zone`}
          value={<>{permissionText(bundle)}<AppAnswer bundle={bundle} /></>}
          changed={permission.choice !== "" || (!!meta.fields.permissibility && ticks.changed("f.permissibility"))}
          confirmed={meta.fields.permissibility && !meta.fields.permissibility.override ? ticks.values["f.permissibility"] === "yes" : undefined}
        >
          <PermissionAnswer
            bundle={bundle}
            prefix="site-permit"
            draft={permission}
            onDraft={(d) => {
              setPermission(d);
              build(undefined, undefined, undefined, undefined, undefined, undefined, d);
            }}
            confirmed={ticks.values["f.permissibility"] === "yes"}
            onConfirm={(on) => tick("f.permissibility", on)}
          />
        </ValueRow>
        {confirmableRow("siteArea", "Site area", "m²", { extra: measuredFrom("siteArea") })}
        {confirmableRow("frontage", "Frontage", "m", { extra: measuredFrom("frontage") })}
      </RowGroup>

      {(facts.localProvisions || facts.lotSizeMap || facts.siteType || facts.lmr) && (
        <RowGroup title="Site facts" intro="From the planning lookup. A deposited plan or survey outranks the cadastre.">
          {facts.localProvisions && factRow("localProvisions", "Clause Application area", String(facts.localProvisions.value), facts.localProvisions)}
          {facts.lotSizeMap && factRow("lotSizeMap", "Lot Size Map", `${Number(facts.lotSizeMap.value).toLocaleString("en-AU")} m²`, facts.lotSizeMap)}
          {facts.siteType &&
            factRow("siteType", "Site type", SITE_TYPE_TEXT[facts.siteType.value as SiteType] ?? String(facts.siteType.value), facts.siteType, {
              detail: factDetail(facts.frontages, facts.widthAtBuildingLine),
              confirmLabel: "Confirmed (I've checked which side is the street)",
              fields: ["siteType", "widthAtBuildingLine"],
            })}
          {facts.lmr && (
            <ValueRow
              id="field-lmr"
              fields={["lmr"]}
              label="Low and mid-rise housing area"
              value={lmrDraft ? LMR_TEXT[lmrDraft] : lmr ? LMR_TEXT[lmr.value] : String(facts.lmr.value)}
              changed={fx.changed("lmr.value")}
              data={{ "data-fact": "lmr" }}
            >
              <RowSource source={facts.lmr.source} url={facts.lmr.sourceUrl} />
              {facts.lmr.authority !== "user" && facts.lmr.accepted && <RowNote>Confirmed: a straight line can&apos;t be shorter than the walk.</RowNote>}
              <div className="grid gap-3 sm:grid-cols-2">
                <RowSelect
                  id="site-lmr"
                  label="Record the LMR viewer's answer"
                  value={fx.values["lmr.value"]}
                  options={[
                    ["", "No change"],
                    ["outside", "Outside"],
                    ["inside", "Inside"],
                  ]}
                  onChange={(v) => setFx("lmr.value", v)}
                />
                <RowText id="site-lmr-date" type="date" label="Date checked" value={fx.values["lmr.checkedOn"]} onChange={(v) => setFx("lmr.checkedOn", v)} />
              </div>
            </ValueRow>
          )}
        </RowGroup>
      )}

      <RowGroup title="Development standards" intro="Changing a value unticks Confirmed. Unconfirmed values hold the verdict at Marginal at best.">
        {CONTROL_KEYS.map((k) =>
          confirmableRow(k, cfg.controlLabels[k] ?? k, CONTROL_UNITS[k] ?? "", {
            reason: k === "maxFSR" && (fsrByPathway.length > 0 || adoption) ? <FsrOptions options={fsrByPathway} /> : undefined,
            confirmLabel: "Confirmed (checked against the LEP or DCP)",
          }),
        )}
        <ValueRow
          id="field-gfaEach"
          fields={["gfaEach"]}
          label="Proposed GFA per dwelling"
          value={draftValue(scen.values.gfaEach, "m²")}
          changed={scen.changed("gfaEach") || fx.changed("c.adoptedGfa")}
          confirmed={keepsAdoptedGfa(bundle) && !scen.changed("gfaEach") ? fx.values["c.adoptedGfa"] === "yes" : undefined}
        >
          {keepsAdoptedGfa(bundle) && !scen.changed("gfaEach") && (
            <>
              <RowNote>The most the adopted pathway&apos;s floor area rule allows. Confirm it once a design shows it fits.</RowNote>
              <RowConfirm id="site-gfa-ok" checked={fx.values["c.adoptedGfa"] === "yes"} onChange={(on) => setFx("c.adoptedGfa", on ? "yes" : "no")} />
            </>
          )}
          <RowNumber id="site-gfa" label="Proposed GFA per dwelling" unit="m²" value={scen.values.gfaEach} onChange={(v) => build(undefined, undefined, scen.set("gfaEach", v))} />
        </ValueRow>
        <ValueRow label="Proposed height" value={draftValue(scen.values.proposedHeight, "m")} changed={scen.changed("proposedHeight")}>
          <RowNumber
            id="site-height"
            label="Proposed height"
            hint="Default 8.5 m unless set"
            unit="m"
            value={scen.values.proposedHeight}
            onChange={(v) => build(undefined, undefined, scen.set("proposedHeight", v))}
          />
        </ValueRow>
      </RowGroup>

      {Object.entries(CHECKLIST).map(([group, items]) => (
        <RowGroup key={group} title={group}>
          {items.map((item, i) => {
            const c = checks[item];
            const id = `check-${group.length}-${i}`;
            const m = meta.checks[item];
            const prefill = prefillFor(allowanceDefaults, item);
            const setItem = (patch: Partial<ChecklistEntry>) => {
              const was = { s: c?.s ?? "", n: c?.n ?? "" };
              let entry: ChecklistEntry = { ...c, ...was, ...patch };
              if (entry.s !== "Issue") entry = { s: entry.s, n: entry.n };
              // A newly marked Issue starts at the item's usual choice; changing one from before the two choices makes it a deal-breaker.
              else if (!entry.sev) entry.sev = was.s === "Issue" ? "stop" : defaultSeverity(item);
              // A new allowance starts from the organisation's default (D4); a person still saves it.
              if (was.s !== "Issue" && entry.sev === "allow" && prefill) entry = { ...entry, n: entry.n || prefill.from, cost: prefill.cost, months: prefill.months, phase: prefill.phase };
              if (entry.sev === "allow") entry.phase ??= defaultPhase(item);
              else entry = { s: entry.s, n: entry.n, ...(entry.sev ? { sev: entry.sev } : {}) };
              const next = { ...checks, [item]: entry };
              if (!next[item]!.s && !next[item]!.n) delete next[item];
              setChecks(next);
              build(undefined, undefined, undefined, next, m && (entry.s !== was.s || entry.n !== was.n) ? ticks.set(`c.${item}`, "no") : undefined);
            };
            return (
              <ValueRow
                key={item}
                id={checkAnchor(item)}
                fields={[`check:${item}`]}
                label={checkLabel(item)}
                value={checkText(c) || <span className="font-normal text-olive/60">Not checked</span>}
                changed={JSON.stringify(c ?? null) !== JSON.stringify(startChecks[item] ?? null) || (!!m && ticks.changed(`c.${item}`))}
                confirmed={m ? ticks.values[`c.${item}`] === "yes" : undefined}
              >
                {m && <RowSource source={m.source} url={m.sourceUrl} />}
                {(item === SERVICES_ITEM || item === BYDA_ITEM) && <BydaHint siteId={s.id} />}
                <div className="grid gap-3 sm:grid-cols-[14rem_minmax(0,1fr)]">
                  <RowSelect id={id} label="Status" value={c?.s ?? ""} options={CHECK_STATUSES.map((st) => [st, st || "Not checked"] as const)} onChange={(v) => setItem({ s: v })} />
                  <RowText id={`${id}-note`} label="Note" value={c?.n ?? ""} onChange={(v) => setItem({ n: v })} />
                </div>
                {c?.s === "Issue" && <IssueFields id={id} item={item} entry={c} prefill={prefill} onChange={setItem} />}
                {m && <RowConfirm id={`${id}-ok`} checked={ticks.values[`c.${item}`] === "yes"} onChange={(on) => tick(`c.${item}`, on)} />}
                <CheckLaterBlank bundle={bundle} item={item} />
              </ValueRow>
            );
          })}
        </RowGroup>
      ))}
    </div>
  );
}

/** Road frontages and the width at the building line, in one line. */
function factDetail(frontages: FactEntry | undefined, widths: FactEntry | undefined): string | undefined {
  const fs = Array.isArray(frontages?.value) ? (frontages!.value as { road?: unknown; lengthM?: unknown; role?: unknown }[]) : [];
  const ws = Array.isArray(widths?.value) ? (widths!.value as { setbackM?: unknown; widthM?: unknown }[]) : [];
  const title = (t: string) => t.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
  const roads = fs.filter((f) => f.role !== "minor" && typeof f.road === "string" && typeof f.lengthM === "number").map((f) => `${title(f.road as string)} ${f.lengthM} m`);
  const width = ws.filter((w) => w.setbackM === 4.5 || w.setbackM === 6).filter((w) => typeof w.widthM === "number").map((w) => `${w.widthM} m at ${w.setbackM} m`);
  return [roads.length ? `Frontages: ${roads.join("; ")}.` : "", width.length ? `Width at the building line: ${width.join(", ")}.` : ""].filter(Boolean).join(" ") || undefined;
}

function ConfirmedBox({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label htmlFor={id} className="flex min-h-11 items-center gap-2 px-3 text-sm text-olive/85">
      <input id={id} type="checkbox" className="size-5 accent-olive" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
      {!checked && <span className="text-xs text-olive/60">(unconfirmed values hold the verdict at Marginal at best)</span>}
    </label>
  );
}

/* ---------------- Quick screen ---------------- */

export function QuickForm({ bundle, inputs, onDraft }: FormProps) {
  const devType = devTypeOf(bundle) ?? "duplex";
  const cfg = configForSite(bundle);
  const product = productFromJson(bundle.scenario?.product, devType).stored;
  const bedOptions = cfg.productFields.find((x) => x.key === "beds")?.options ?? ["3", "4", "5"];
  const dwellingOptions = cfg.productFields.find((x) => x.key === "dwellings")?.options ?? [];
  const startTotal = String(totalMonths({ approve: Number(inputs.mApprove) || 0, build: Number(inputs.mBuild) || 0, sell: Number(inputs.mSell) || 0 }));
  const meta = readFieldMeta(bundle.site.field_meta).fields;
  const tickOf = (k: "zone" | "permissibility") => (meta[k]?.accepted === false ? "no" : "yes");
  const startPrice = priceStateOf(bundle);
  const f = useFields({
    address: bundle.site.address ?? "",
    zone: bundle.site.zone ?? "",
    zone_ok: tickOf("zone"),
    permissibility_ok: tickOf("permissibility"),
    perm_choice: "",
    perm_value: "",
    perm_reason: "",
    purchase: str(inputs.purchase),
    // The site's own input: a scaled median isn't a typed price (D2).
    priceOverride: String(priceOverrideOf(bundle.scenario) ?? 0),
    priceGfa: startPrice.gfa,
    priceGfa_ok: startPrice.gfaOk ? "yes" : "no",
    site_area_m2: str(bundle.site.site_area_m2),
    frontage_m: str(bundle.site.frontage_m),
    site_area_accepted: bundle.site.site_area_accepted === false ? "no" : "yes",
    frontage_accepted: bundle.site.frontage_accepted === false ? "no" : "yes",
    total: startTotal,
    quality: product.quality,
    beds: product.beds,
    dwellings: product.dwellings ?? "",
  });
  // The site as edited: the floor area beside the price follows the product until someone accepts it.
  const [draft, setDraft] = useState<SiteEdit | null>(null);
  const live = useMemo(() => {
    try {
      return draft ? applyEdit(bundle, draft).bundle : bundle;
    } catch {
      return bundle;
    }
  }, [bundle, draft]);
  const change = (k: string, v: string) => changeAll({ [k]: v });
  const changeAll = (values: Record<string, string>) => {
    const [[k, v]] = Object.entries(values);
    // Q2 (4b-3): changing site area or frontage unticks its Confirmed box.
    const n =
      k === "site_area_m2" ? f.setMany({ [k]: v, site_area_accepted: "no" }) : k === "frontage_m" ? f.setMany({ [k]: v, frontage_accepted: "no" }) : k === "zone" && meta[k] ? f.setMany({ [k]: v, [`${k}_ok`]: "no" }) : f.setMany(values);
    const permission = permissionEditOf({ choice: n.perm_choice as "", value: n.perm_value, reason: n.perm_reason });
    const inputsEdit = changedInputs(n, f.initial, ["purchase"]) ?? {};
    const own = numberFromField(n.priceOverride) ?? 0;
    const priceChanged = n.priceOverride !== f.initial.priceOverride;
    const price: PriceEdit | undefined =
      (!priceChanged && ((n.priceGfa === f.initial.priceGfa && n.priceGfa_ok === f.initial.priceGfa_ok) || own === 0)) ? undefined : own === 0 ? { choice: "median" } : { choice: "typed", price: own, gfa: n.priceGfa_ok === "yes" ? numberFromField(n.priceGfa) : null, reason: priceChanged ? null : startPrice.reason || null };
    if (n.total !== f.initial.total) {
      const t = numberFromField(n.total);
      if (t !== null && Number.isFinite(t)) {
        const s = splitProgramme(t);
        Object.assign(inputsEdit, { mApprove: s.approve, mBuild: s.build, mSell: s.sell });
      } else Object.assign(inputsEdit, { mBuild: Number.NaN });
    }
    const site: NonNullable<SiteEdit["site"]> = {};
    for (const key of ["site_area_m2", "frontage_m"] as const) if (n[key] !== f.initial[key]) site[key] = numberFromField(n[key]);
    for (const key of ["site_area_accepted", "frontage_accepted"] as const) if (n[key] !== f.initial[key]) site[key] = n[key] === "yes";
    for (const key of ["address", "zone"] as const) if (n[key] !== f.initial[key]) site[key] = n[key].trim() || null;
    const ticks: Partial<Record<FieldMetaKey, boolean>> = {};
    if (meta.zone && (n.zone !== f.initial.zone || n.zone_ok !== f.initial.zone_ok)) ticks.zone = n.zone_ok === "yes";
    if (meta.permissibility && !permission && n.permissibility_ok !== f.initial.permissibility_ok) ticks.permissibility = n.permissibility_ok === "yes";
    const productChanged = n.quality !== product.quality || n.beds !== product.beds || (devType === "townhouses" && n.dwellings !== product.dwellings);
    const edit: SiteEdit = {
      inputs: Object.keys(inputsEdit).length ? inputsEdit : undefined,
      price,
      permission,
      site: Object.keys(site).length ? site : undefined,
      fieldMeta: Object.keys(ticks).length ? { fields: ticks } : undefined,
      product: productChanged ? { ...product, quality: n.quality, beds: n.beds, ...(devType === "townhouses" ? { dwellings: n.dwellings } : {}) } : undefined,
    };
    const next = isEmpty(edit) ? null : edit;
    setDraft(next);
    onDraft(next);
  };
  return (
    <Section title="Quick screen" intro="A handful of inputs and a first answer. Everything else uses standard assumptions, listed under the result.">
      <InputList>
        <TextInput id="q-address" label="Address" hint="The planning lookup reads the maps here. Look up again after changing it" value={f.values.address} changed={f.changed("address")} onChange={(v) => change("address", v)} />
        <TextInput id="q-zone" label="Zone" hint="e.g. R2 Low Density Residential. It decides which rule pack applies" value={f.values.zone} changed={f.changed("zone")} onChange={(v) => change("zone", v)} />
        {meta.zone && <ConfirmedBox id="q-zone-ok" label="Zone confirmed" checked={f.values.zone_ok === "yes"} onChange={(on) => change("zone_ok", on ? "yes" : "no")} />}
        <NumberInput id="q-purchase" label="Purchase / asking price" unit="$" value={f.values.purchase} changed={f.changed("purchase")} onChange={(v) => change("purchase", v)} />
        <NumberInput
          id="q-price"
          label="Expected sale price per dwelling"
          hint="0 = use the median-adjusted price of the sales on file"
          unit="$"
          value={f.values.priceOverride}
          changed={f.changed("priceOverride")}
          onChange={(v) => change("priceOverride", v)}
        />
        {(numberFromField(f.values.priceOverride) ?? 0) > 0 && (
          <PriceArea
            id="q-price-gfa"
            value={f.values.priceGfa_ok === "yes" ? f.values.priceGfa : startArea(bundle, live)}
            confirmed={f.values.priceGfa_ok === "yes"}
            onChange={(v) => changeAll({ priceGfa: v, priceGfa_ok: "yes" })}
            onConfirm={(on) => changeAll({ priceGfa: on ? startArea(bundle, live) : "", priceGfa_ok: on ? "yes" : "no" })}
          />
        )}
        <NumberInput id="q-area" label="Site area" unit="m²" value={f.values.site_area_m2} changed={f.changed("site_area_m2")} onChange={(v) => change("site_area_m2", v)} />
        <ConfirmedBox id="q-area-ok" label="Site area confirmed" checked={f.values.site_area_accepted === "yes"} onChange={(on) => change("site_area_accepted", on ? "yes" : "no")} />
        <NumberInput id="q-frontage" label="Frontage" unit="m" value={f.values.frontage_m} changed={f.changed("frontage_m")} onChange={(v) => change("frontage_m", v)} />
        <ConfirmedBox id="q-frontage-ok" label="Frontage confirmed" checked={f.values.frontage_accepted === "yes"} onChange={(on) => change("frontage_accepted", on ? "yes" : "no")} />
        <NumberInput id="q-total" label="Programme" hint="Total months, split the standard way" unit="months" value={f.values.total} changed={f.changed("total")} onChange={(v) => change("total", v)} />
        <div id="q-permit" className="space-y-2 px-3 py-2 text-sm" data-row="">
          <p className="flex flex-wrap justify-between gap-x-3 text-[15px]">
            <span>{`${cfg.useName} permitted in the zone`}</span>
            <strong className="font-semibold">{permissionText(bundle)}<AppAnswer bundle={bundle} /></strong>
          </p>
          <PermissionAnswer
            bundle={bundle}
            prefix="q-permit"
            draft={{ choice: f.values.perm_choice as "", value: f.values.perm_value, reason: f.values.perm_reason }}
            onDraft={(d) => changeAll({ perm_choice: d.choice, perm_value: d.value, perm_reason: d.reason })}
            confirmed={f.values.permissibility_ok === "yes"}
            onConfirm={(on) => change("permissibility_ok", on ? "yes" : "no")}
          />
        </div>
        {devType === "townhouses" && (
          <SelectInput id="q-dwellings" label="Dwellings" value={f.values.dwellings} changed={f.changed("dwellings")} options={dwellingOptions} onChange={(v) => change("dwellings", v)} />
        )}
        <SelectInput id="q-quality" label="Finish level" value={f.values.quality} changed={f.changed("quality")} options={PRODUCT_OPTIONS.quality} onChange={(v) => change("quality", v)} />
        <SelectInput id="q-beds" label="Bedrooms per dwelling" value={f.values.beds} changed={f.changed("beds")} options={bedOptions} onChange={(v) => change("beds", v)} />
      </InputList>
      <Note>Margins use the organisation target of {pct(targetMarginPct(bundle.orgDefaults, devType) / 100, 0)}.</Note>
    </Section>
  );
}
