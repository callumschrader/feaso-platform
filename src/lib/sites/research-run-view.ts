/**
 * The latest Claude research run (5c-2), read for the Research panel. The
 * run's content came from the web and its row can be edited by the site's
 * editors, so everything is re-checked: text is cut to length and only
 * http(s) links are kept as links. No costs, prompts or tokens are here:
 * those live in api_usage, which only Admins can read. Pure, tested.
 */
import { contextOnFile, nearMissSale, readNearMisses, storedLinks, type NearMissView } from "./near-misses.ts";
import { CONSTRAINT_ITEMS, type ConstraintKey } from "../research/prompt.ts";
import { SKIPPED } from "../research/transcript.ts";
import { safeUrl } from "./format.ts";
import { readProposals, type Proposal } from "./proposals.ts";
import { readSteps, type Steps } from "./research-steps.ts";
import type { ResearchRunRow, SaleRow } from "./types.ts";

export type ResearchRunView = {
  runId: string;
  status: "running" | "ok" | "partial" | "failed";
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
  steps: Steps;
  date: string | null;
  fallbackModel: string | null;
  summary: string;
  listing: { status: string; priceGuide: string | null; salePrice: number | null; saleDate: string | null; description: string; links: string[] } | null;
  /** matchesPortal: research found the Planning Portal's value ("Matches Portal"). */
  values: { label: string; value: string; clause: string; url: string | null; matchesPortal: boolean }[];
  /** Established or older sales: context only, never comparables, never in Sales (5c-2.3). */
  context: { address: string; date: string; price: number; buildYear: number | null; why: string; description: string; url: string | null; linkDropped: boolean }[];
  lmr: string | null;
  dcp: { control: string; value: string; url: string | null }[];
  constraints: { item: string; status: string; note: string; url: string | null; /** Settled by the planning lookup, not the web (5c-2.9). */ from?: "lookup" }[];
  gaps: string[];
  issues: string[];
  sources: { title: string; url: string }[];
  salesAdded: number;
  salesSkipped: number;
  /** Sales on file that got this run's links (merged duplicates). */
  salesMerged: number;
  /** What the run searched for, in order (runs from research improvements part 1 on). */
  queries: string[];
  /** The sales call's searches, when the run made two calls (part 4); its searches are then not in `queries`. */
  salesQueries: string[];
  /** The suburbs the sales call was told to search, nearest first (part 4). */
  suburbs: string[];
  /** Pages the run tried to open and couldn't, in plain words. */
  failedFetches: { url: string; error: string }[];
  /** Tries at sites the research never opens (5c-2.8). */
  skippedFetches: string[];
  /** The rule pack that set the LEP standards, so they weren't researched (5c-2.8); null if none. */
  pack: string | null;
  /** How many of the run's sales were placed on the address register (for distances), and why the others weren't. */
  placement: { placed: number; of: number; misses: { address: string; why: string }[]; approx: { address: string; why: string }[] } | null;
  /** Sales just outside what a comparable needs, for a person to add (part 2). */
  nearMisses: (NearMissView & { sale: { saleId: string; added: boolean } | null })[];
  pending: Proposal[];
  decided: Proposal[];
  filled: Proposal[];
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

const VALUE_LABELS: [string, string, (v: unknown) => string][] = [
  ["zone", "Zone", (v) => text(v, 100)],
  ["permissibility", "Permissibility", (v) => text(v, 20)],
  ["minLot", "Minimum lot size", (v) => (num(v) === null ? "" : `${num(v)!.toLocaleString("en-AU")} m²`)],
  ["minFront", "Minimum frontage", (v) => (num(v) === null ? "" : `${num(v)} m`)],
  ["sitePerDwelling", "Site area per dwelling", (v) => (num(v) === null ? "" : `${num(v)!.toLocaleString("en-AU")} m²`)],
  ["maxFSR", "FSR", (v) => (num(v) === null ? "" : `${num(v)}:1`)],
  ["maxHt", "Height", (v) => (num(v) === null ? "" : `${num(v)} m`)],
  ["minSub", "Minimum subdivision lot size", (v) => (num(v) === null ? "" : `${num(v)!.toLocaleString("en-AU")} m²`)],
];

const LMR_TEXT = (l: Obj): string | null => {
  const note = text(l.note);
  const inside = l.likelyInside === true ? "Likely inside" : l.likelyInside === false ? "Likely outside" : "Unclear whether inside or outside";
  const conf = ["low", "medium", "high"].includes(String(l.confidence)) ? String(l.confidence) : "low";
  return `${inside} a low and mid-rise housing area (${conf} confidence).${note ? ` ${note}` : ""}`;
};

/** The web fetch tool's error codes, in plain words. */
export const FETCH_ERRORS: Record<string, string> = {
  url_not_accessible: "the site refused or didn't answer",
  url_not_allowed: "not allowed",
  url_not_in_prior_context: "not a link the research had seen",
  too_many_requests: "too many requests",
  unsupported_content_type: "not a page it can read",
  max_uses_exceeded: "the fetch limit was reached",
  invalid_tool_input: "not a valid link",
  unavailable: "the fetch service was unavailable",
};

const PLACE_WHY = new Set(["no match", "several matches", "timeout", "error", "parent lot", "lot"]);

function readPlacement(v: unknown): ResearchRunView["placement"] {
  if (!isObj(v)) return null;
  const placed = num(v.placed);
  const of = num(v.of);
  if (placed === null || of === null) return null;
  const read = (l: unknown) => list(l).flatMap((m) => (isObj(m) && text(m.address) && PLACE_WHY.has(String(m.why)) ? [{ address: text(m.address, 200), why: String(m.why) }] : [])).slice(0, 20);
  return { placed, of, misses: read(v.misses), approx: read(v.approx) };
}

/** The run's searches: per call when it made two (part 4), else as one list. */
function queriesOf(c: Obj): { queries: string[]; salesQueries: string[]; suburbs: string[] } {
  const read = (v: unknown) => list(v).map((q) => text(q, 200)).filter(Boolean).slice(0, 100);
  const calls = isObj(c.calls) ? c.calls : null;
  const sub = isObj(c.suburbs) ? c.suburbs : {};
  const suburbs = [text(sub.own, 60), ...list(sub.nearby).map((n) => text(n, 60))].filter(Boolean).slice(0, 10);
  if (calls && isObj(calls.planning) && isObj(calls.sales)) return { queries: read(calls.planning.queries), salesQueries: read(calls.sales.queries), suburbs };
  return { queries: read(c.queries), salesQueries: [], suburbs };
}

/** `onFile`: the site's sales now. A context sale among them isn't listed again, and a near miss among them says so. */
export function readResearchRun(row: ResearchRunRow | null | undefined, onFile: readonly SaleRow[] = []): ResearchRunView | null {
  if (!row) return null;
  const link = storedLinks(row.step_claude);
  const c = isObj(row.step_claude) ? row.step_claude : {};
  const out = isObj(c.output) ? c.output : {};
  const status = (["running", "ok", "partial", "failed"] as const).find((s) => s === row.status) ?? "failed";
  const controls = isObj(out.controls) ? out.controls : {};
  const l = isObj(out.listing) ? out.listing : null;
  const sales = isObj(row.step_sales) ? row.step_sales : {};
  const proposals = readProposals(row.proposals);
  return {
    runId: row.id,
    status,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    error: text(row.error, 300) || null,
    steps: readSteps(row.steps),
    date: text(c.date, 10) || null,
    fallbackModel: text(c.fallbackModel, 60) || null,
    summary: text(out.summary, 3000),
    listing: l
      ? {
          status: text(l.status, 20),
          priceGuide: text(l.priceGuide, 80) || null,
          salePrice: num(l.salePrice),
          saleDate: text(l.saleDate, 10) || null,
          description: text(l.description, 280),
          links: list(l.sourceUrls).map(safeUrl).filter((u): u is string => !!u),
        }
      : null,
    values: VALUE_LABELS.flatMap(([k, label, fmt]) => {
      const e = controls[k];
      if (!isObj(e)) return [];
      const value = fmt(e.value);
      return value ? [{ label, value, clause: text(e.clause, 80), url: safeUrl(e.sourceUrl), matchesPortal: e.matchesPortal === true }] : [];
    }),
    context: list(out.context).flatMap((x) => {
      if (!isObj(x) || num(x.price) === null || !text(x.address)) return [];
      const sale = { address: text(x.address, 200), date: text(x.soldDate, 10), price: num(x.price)! };
      if (contextOnFile({ ...sale, precision: x.precision === "month" ? "month" : "day" }, onFile)) return [];
      return [{ ...sale, buildYear: num(x.buildYear), why: text(x.why, 120), description: text(x.description, 280), ...link(sale.address, x.url, x.linkDropped) }];
    }).slice(0, 12),
    lmr: isObj(out.lmr) ? LMR_TEXT(out.lmr) : null,
    dcp: list(out.dcp).flatMap((d) => (isObj(d) && text(d.control) ? [{ control: text(d.control, 100), value: text(d.value, 300), url: safeUrl(d.sourceUrl) }] : [])),
    constraints: list(out.constraints).flatMap((x) => {
      if (!isObj(x) || !(String(x.item) in CONSTRAINT_ITEMS)) return [];
      const st = ["found", "not found", "not checked"].includes(String(x.status)) ? String(x.status) : "not checked";
      // Easements and trees are checks for before an offer (5c-2.9), also on older runs.
      if (st !== "found" && (x.item === "easements" || x.item === "trees")) return [];
      return [{ ...(x.from === "lookup" ? { from: "lookup" as const } : {}), item: CONSTRAINT_ITEMS[x.item as ConstraintKey], status: st, note: text(x.note, 300), url: safeUrl(x.sourceUrl) }];
    }),
    gaps: list(out.gaps).map((g) => text(g, 300)).filter(Boolean),
    issues: list(c.issues).map((g) => text(g, 300)).filter(Boolean),
    sources: list(out.sources).flatMap((s) => {
      const url = isObj(s) ? safeUrl(s.url) : null;
      return url ? [{ title: text((s as Obj).title, 200) || url, url }] : [];
    }),
    salesAdded: num(sales.added) ?? 0,
    salesSkipped: list(sales.skipped).length,
    salesMerged: num(sales.merged) ?? 0,
    ...queriesOf(c),
    failedFetches: list(c.failedFetches).flatMap((f) => {
      const url = isObj(f) && f.error !== SKIPPED ? safeUrl(f.url) : null;
      return url ? [{ url, error: FETCH_ERRORS[text((f as Obj).error, 60)] ?? "couldn't be opened" }] : [];
    }).slice(0, 50),
    skippedFetches: list(c.failedFetches).flatMap((f) => {
      const url = isObj(f) && f.error === SKIPPED ? safeUrl(f.url) : null;
      return url ? [url] : [];
    }).slice(0, 50),
    pack: text(c.pack, 40) || null,
    placement: readPlacement(sales.located),
    nearMisses: readNearMisses(row.step_claude).map((nm) => ({ ...nm, sale: nearMissSale(nm, row.id, onFile) })),
    pending: proposals.filter((p) => p.outcome === "pending"),
    decided: proposals.filter((p) => p.outcome === "accepted" || p.outcome === "rejected"),
    filled: proposals.filter((p) => p.outcome === "filled"),
  };
}
