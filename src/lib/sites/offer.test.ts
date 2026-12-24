/** The offer pack (C3): prices, conditions, risk register, the gate into Offer made, the pack and its PDF. */
import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { CHECKLIST_ITEMS } from "../engine/core/checklist";
import { noGoKeys, siteGates, type GateItem } from "./gates";
import { blockingItems } from "./gates";
import { listBlock } from "./list-block";
import { cleanText, offerPrices, parseOffer, readOffer } from "./offer";
import { carried, offerConditions } from "./offer-conditions";
import { conditionsText, INTERNAL, packBasis, packContent, priceTable, salesLine } from "./offer-pack";
import { offerRisks } from "./offer-risks";
import { packPdf, printable, wrap } from "./pack-pdf";
import { requestHash, evaluateSite } from "./results";
import { buildEngineRequest } from "./engine-request";
import { benchmarkBundle, townhouseBundle } from "./test-bundle";
import type { Json, OfferRow, QuoteRow, SiteBundle, TermsRow } from "./types";

const TODAY = "2026-12-24";
const NOW = new Date("2026-12-24T01:00:00Z");
const FLOOD = "Flood planning area";
const PEST = "Building, pest and asbestos inspection";
const offerRow = (o: Partial<OfferRow> = {}): OfferRow => ({ id: "o", site_id: "s", target_margin_pct: null, min_margin_pct: null, conditions: [], risks: {}, updated_at: "2026-12-24T00:00:00Z", ...o });
const withChecks = (checks: Record<string, unknown>, b = benchmarkBundle(0)): SiteBundle => ({ ...b, site: { ...b.site, checks: checks as Json } });
const clearAll = () => Object.fromEntries(CHECKLIST_ITEMS.map((i) => [i, { s: "Clear / complies" }]));
const stage = (b: SiteBundle) => {
  const results = evaluateSite(b, NOW);
  return { results, ...siteGates(b, results, TODAY) };
};
const conditions = (b: SiteBundle) => {
  const s = stage(b);
  return offerConditions(b, s.resolve, s.evaluation, TODAY);
};
const risks = (b: SiteBundle) => {
  const s = stage(b);
  return offerRisks(b, s.results, s.resolve, s.evaluation, TODAY);
};
const content = (b: SiteBundle) => {
  const s = stage(b);
  return packContent(b, s.results, s.resolve, s.evaluation, TODAY);
};
const gateItem = (b: SiteBundle, id: string): GateItem => stage(b).gates.offer.items.find((i) => i.id === id)!;
/** Saves every suggestion as shown, all ticked. */
const saveAll = (b: SiteBundle): SiteBundle => ({ ...b, offer: offerRow({ conditions: conditions(b).map((c) => ({ key: c.key, text: null, include: true, custom: false })) as unknown as Json }) });

const terms = (o: Partial<TermsRow> = {}): TermsRow => ({
  id: "t1", site_id: "s", document_id: null, run_id: null, lender: "Example Bank", facility_limit: null, lcr_pct: 80, lcr_basis: "incl_finance", lvr_pct: null, lvr_basis: null, interest_rate_pct: 8.5, establishment_fee_pct: 1, line_fee_pct: null, fees: [], term_months: 24,
  presales_required: "one pre-sale at $2,500,000", equity_required: "30% cash equity", conditions: ["QS report on costs of $1,900,000"], issued_on: "2026-12-01", expires_on: "2027-03-01",
  applied: { before: { inputs: {}, checks: {} }, wrote: { inputs: {}, checks: {} }, by: "u", at: "2026-12-02T00:00:00Z" } as unknown as Json, created_at: "2026-12-02T00:00:00Z", updated_at: "2026-12-02T00:00:00Z", ...o,
});
const withTerms = (o: Partial<TermsRow> = {}, b = benchmarkBundle(0)): SiteBundle => ({ ...b, scenario: { ...b.scenario!, lender_terms_id: "t1" }, lenderTerms: [terms(o)] });

describe("max offer and walk-away price", () => {
  it("match the independent worked example (docs/worked-examples/offer-prices.mjs)", () => {
    const p = offerPrices(benchmarkBundle(0), 20, 15)!;
    const near = (x: NonNullable<typeof p.max>, price: number, margin: number, profit: number, equity: number, cost: number) => {
      for (const [a, b] of [[x.price, price], [x.profit, profit], [x.equity, equity], [x.totalCost, cost]]) expect(Math.abs(a - b)).toBeLessThan(1);
      expect(x.marginOnCost).toBeCloseTo(margin, 4);
    };
    near(p.entered!, 2_100_000, 0.199041, 808_602.43, 1_149_533.69, 4_062_488.48);
    near(p.max!, 2_096_952.33, 0.2, 811_802.31, 1_148_569.1, 4_059_011.54);
    near(p.walkAway!, 2_263_159.61, 0.15, 637_294.38, 1_201_173.7, 4_248_629.22);
  });

  it("the max offer at the organisation's target is the site's own; townhouses too", () => {
    for (const b of [benchmarkBundle(0), benchmarkBundle(1), townhouseBundle()]) {
      const s = readOffer(b);
      expect(offerPrices(b, s.target, s.min)!.max!.price).toBeCloseTo(evaluateSite(b, NOW).summary!.residualLandValue!, 0);
    }
  });

  it("says no price reaches the margin, never $0; no price entered shows as none, and nothing calculates without a complete feasibility", () => {
    const poor = benchmarkBundle(0, { inputs: { priceOverride: 900_000 } });
    expect(offerPrices(poor, 20, 15)).toMatchObject({ max: null, walkAway: null });
    expect(priceTable(poor)!.notes.join(" ")).toContain("No land price gives a 20% margin");
    expect(offerPrices(benchmarkBundle(0, { inputs: { purchase: 0 } }), 20, 15)!.entered).toBeNull();
    expect(offerPrices(benchmarkBundle(0, { inputs: { purchase: null } }), 20, 15)).toBeNull();
  });

  it("the extra equity where the loan would pass the lender's limit, and none where it fits", () => {
    const at = (limit: number) => offerPrices(withTerms({ facility_limit: limit, lcr_pct: null, lcr_basis: null }), 20, 15)!;
    const loan = evaluateSite(benchmarkBundle(0), NOW).analysis!;
    const total = loan.debt! + loan.interest! + loan.fees!;
    expect(at(total + 1).entered!.extraEquity).toBe(0);
    expect(at(total + 1).walkAway!.extraEquity).toBeGreaterThan(50_000);
    expect(at(total - 100_000).entered!.extraEquity).toBeCloseTo(100_000, 0);
  });

  it("the site's own margins change the pack only: the verdict, request hash and Sites list stay", () => {
    const b = benchmarkBundle(0);
    const own = { ...b, offer: offerRow({ target_margin_pct: 25, min_margin_pct: 10 }) };
    expect(readOffer(own)).toMatchObject({ target: 25, min: 10, orgTarget: 20 });
    expect(priceTable(own)!.notes.join(" ")).toContain("This pack's target is 25%");
    expect(requestHash(buildEngineRequest(own))).toBe(requestHash(buildEngineRequest(b)));
    const r = evaluateSite(b, NOW);
    expect(evaluateSite(own, NOW)).toEqual(r);
    expect(listBlock(own, r, NOW)).toEqual(listBlock(b, r, NOW));
  });

  it("the default minimum never sits above a lower target", () => {
    expect(readOffer({ ...benchmarkBundle(0), offer: offerRow({ target_margin_pct: 10 }) })).toMatchObject({ target: 10, min: 10 });
  });
});

describe("what the browser sends", () => {
  it("margins in 0.5 steps, the minimum no higher than the target, blanks for the default", () => {
    expect(parseOffer({ target: "", min: "" }, 20)).toEqual({ ok: true, value: { target: null, min: null, conditions: [], risks: {} } });
    expect(parseOffer({ target: "22.5", min: "15" }, 20)).toMatchObject({ ok: true, value: { target: 22.5, min: 15 } });
    for (const raw of [{ target: "4" }, { target: "20.3" }, { target: "abc" }, { min: "21" }, { target: "18", min: "18.5" }, { min: "-1" }]) expect(parseOffer(raw, 20).ok, JSON.stringify(raw)).toBe(false);
  });

  it("contact details come out of typed text; an empty condition of your own is refused", () => {
    expect(cleanText("Call Mr John Smith on 0412 345 678 or j@x.com.au, ABN 12 345 678 901")).not.toMatch(/Smith|0412|@|345/);
    expect(parseOffer({ conditions: [{ key: "custom:1", text: " ", include: true }] }, 20).ok).toBe(false);
    const p = parseOffer({ conditions: [{ key: "custom:1", text: "Access for a survey", include: true }, { key: "custom:1", text: "again" }], mitigations: { price: " ", approval: "Lodge early" } }, 20);
    expect(p).toMatchObject({ ok: true, value: { conditions: [{ key: "custom:1", text: "Access for a survey", include: true, custom: true }], risks: { approval: { mitigation: "Lodge early" } } } });
  });
});

describe("recommended conditions", () => {
  const b = () =>
    withChecks({ [PEST]: { s: "Issue", sev: "allow", n: "Asbestos likely", cost: 15_000, months: 0, phase: "construction" }, "Contamination (previous uses)": { s: "Needs review" }, "Heritage item or conservation area": { s: "Issue", sev: "stop", n: "Item next door" } }, withTerms({ expires_on: "2026-12-01" }));
  const by = (key: string, x = b()) => conditions(x).find((c) => c.key === key);

  it("come from allowances, reviews, terms, documents, and unconfirmed measurements, each with its source", () => {
    expect(by(`allowance:${PEST}`)).toMatchObject({ include: true, category: "Due diligence", from: expect.stringContaining("$15,000") });
    expect(by("review:Contamination (previous uses)")).toMatchObject({ include: true });
    expect(by(`todo:${FLOOD}`)).toMatchObject({ include: false });
    expect(by("terms:expired")).toMatchObject({ include: true });
    expect(by("document:certificate")).toBeTruthy();
    expect(by("document:contract")).toBeTruthy();
    expect(by("document:flood")).toBeTruthy();
    const loose = b();
    loose.site.frontage_accepted = false;
    expect(by("survey:frontage", loose)).toMatchObject({ category: "Survey", covers: expect.arrayContaining(["unconfirmed:frontage"]) });
    expect(by("terms:none", benchmarkBundle(0))).toBeTruthy();
  });

  it("the copied wording never states our allowance or the lender's figures", () => {
    const text = conditionsText(conditions(b()));
    expect(text).toMatch(/^1\. Subject to/);
    expect(text).not.toMatch(/\$|15,000|2,500,000|1,900,000|30%/);
    expect(by("terms:presales")!.from).toContain("$2,500,000");
  });

  it("edits and ticks stay; an edited one outlives its source, an unedited one doesn't", () => {
    const x = { ...b(), offer: offerRow({ conditions: [{ key: `allowance:${PEST}`, text: "My wording", include: false, custom: false }, { key: "gone:edited", text: "Kept", include: true, custom: false }, { key: "gone:plain", text: null, include: true, custom: false }, { key: "custom:1", text: "Mine", include: true, custom: true }] as unknown as Json }) };
    expect(by(`allowance:${PEST}`, x)).toMatchObject({ text: "My wording", include: false, edited: true, saved: true });
    expect(by("gone:edited", x)).toMatchObject({ resolved: true, from: "Source resolved" });
    expect(by("gone:plain", x)).toBeUndefined();
    expect(by("custom:1", x)).toMatchObject({ custom: true, resolved: false });
  });

  it("a deal-breaker's condition covers nothing, and an unsaved tick carries nothing", () => {
    const stop = by("stop:flags:check:Heritage item or conservation area")!;
    expect(stop).toMatchObject({ dealBreaker: true, covers: [] });
    expect(carried(conditions(b())).size).toBe(0);
    expect(carried(conditions(saveAll(b()))).size).toBeGreaterThan(0);
  });
});

describe("the gate into Offer made", () => {
  const STOP = { s: "Issue", sev: "stop", n: "Heritage listed" };
  const HERITAGE = "Heritage item or conservation area";

  it("a ticked condition clears an open item once saved, not before", () => {
    const b = benchmarkBundle(0);
    b.site.frontage_accepted = false;
    expect(gateItem(b, "offer.openItems").items.map((i) => i.id)).toContain("unconfirmed:frontage");
    expect(gateItem(saveAll(b), "offer.openItems").items.map((i) => i.id)).not.toContain("unconfirmed:frontage");
  });

  it("a ticked condition never clears a deal-breaker: only a waiver with a reason does", () => {
    const b = saveAll(withChecks({ ...clearAll(), [HERITAGE]: STOP }));
    const v = gateItem(b, "offer.verdict");
    expect(v).toMatchObject({ state: "open", waivable: true });
    expect(v.items.map((i) => i.id)).toEqual([`flags:check:${HERITAGE}`]);
    expect(v.detail).toContain("A ticked condition doesn't clear it");
    const s = stage(b);
    const waived = { ...b, site: { ...b.site, gate_waivers: { "offer.verdict": { reason: "Heritage advice in hand", covers: noGoKeys(s.results, s.resolve) } } as Json } };
    expect(gateItem(waived, "offer.verdict").state).toBe("waived");
  });

  it("a waiver doesn't cover a deal-breaker that came up later, nor one with nothing recorded", () => {
    const waiver = (covers?: string[]) => ({ "offer.verdict": { reason: "Accepted", ...(covers ? { covers } : {}) } }) as Json;
    const b = withChecks({ ...clearAll(), [HERITAGE]: STOP, [FLOOD]: { ...STOP, n: "Floodway" } });
    b.site.gate_waivers = waiver([`flags:check:${HERITAGE}`]);
    expect(gateItem(b, "offer.verdict")).toMatchObject({ state: "open", detail: expect.stringContaining("Not covered by the earlier waiver") });
    b.site.gate_waivers = waiver();
    expect(gateItem(b, "offer.verdict").state).toBe("open");
  });

  it("a No-go on margin alone holds it too; a prohibited use as well", () => {
    const dear = withChecks(clearAll(), benchmarkBundle(0, { inputs: { purchase: 3_000_000 } }));
    const s = stage(dear);
    expect(s.results.full!.verdict).toBe("no-go");
    expect(noGoKeys(s.results, s.resolve)).toEqual(["margin"]);
    expect(gateItem(dear, "offer.verdict").state).toBe("open");
    const no = withChecks(clearAll());
    no.site.permissibility = "Prohibited";
    expect(gateItem(no, "offer.verdict").state).toBe("open");
  });

  it("prices that don't calculate can't be waived; unfirmed allowances never block", () => {
    const poor = benchmarkBundle(0, { inputs: { priceOverride: 900_000 } });
    poor.site.gate_waivers = { "offer.result": { reason: "x x x" } };
    expect(gateItem(poor, "offer.result")).toMatchObject({ state: "open", waivable: false });
    const allow = withChecks({ [PEST]: { s: "Issue", sev: "allow", n: "Asbestos", cost: 15_000, months: 0, phase: "construction" } });
    expect(gateItem(allow, "offer.openItems").items.map((i) => i.id).filter((i) => i.startsWith("flags:allowance"))).toEqual([]);
  });

  it("terms and quotes must be applied and in date; no demolition cost needs no quote", () => {
    expect(gateItem(benchmarkBundle(0), "offer.terms").state).toBe("open");
    expect(gateItem(withTerms(), "offer.terms").state).toBe("done");
    expect(gateItem(withTerms({ expires_on: "2026-12-23" }), "offer.terms").state).toBe("open");
    expect(gateItem(benchmarkBundle(0), "offer.demolition").state).toBe("open");
    expect(gateItem(benchmarkBundle(0, { inputs: { demo: 0 } }), "offer.demolition").state).toBe("done");
    const q = { id: "q1", site_id: "s", scope: "demolition", status: "applied", amount_ex_gst: 45_000, expires_on: null, allowance_item: null, lines: [], inclusions: [], exclusions: [], applied: { before: { inputs: {}, checks: {} }, wrote: { inputs: { demo: 45_000 }, checks: {} } } } as unknown as QuoteRow;
    expect(gateItem({ ...benchmarkBundle(0), quotes: [q] }, "offer.demolition").state).toBe("done");
    const old = { ...benchmarkBundle(0), quotes: [{ ...q, expires_on: "2026-12-01" }] };
    expect(gateItem(old, "offer.demolition").state).toBe("open");
    // Its own row holds it, so it isn't asked for twice.
    expect(gateItem(old, "offer.openItems").items.map((i) => i.id)).not.toContain("flags:quote:q1:expired");
  });

  it("the pack must be saved, and still say what the site says", () => {
    const b = benchmarkBundle(0);
    expect(gateItem(b, "offer.pack").detail).toBe("No offer pack saved yet");
    const pack = { id: "p", version: 2, created_at: "2026-12-24T00:00:00Z", basis: packBasis(content(b)!) };
    expect(gateItem({ ...b, packs: [pack] }, "offer.pack")).toMatchObject({ state: "done", detail: "Version 2" });
    const moved = { ...benchmarkBundle(0, { inputs: { purchase: 2_150_000 } }), packs: [pack] };
    expect(gateItem(moved, "offer.pack")).toMatchObject({ state: "open", detail: expect.stringContaining("out of date") });
  });

  it("Prior to offer to Offer made passes it; Offer made to Acquired passes nothing", () => {
    const g = stage(benchmarkBundle(0)).gates;
    expect(blockingItems(g, "prior_to_offer", "offer")).toEqual(g.offer.items.filter((i) => i.state === "open"));
    expect(blockingItems(g, "offer", "acquired")).toEqual([]);
  });
});

describe("risk register", () => {
  it("ranks deal-breakers first, then by severity and dollars", () => {
    const r = risks(withChecks({ "Heritage item or conservation area": { s: "Issue", sev: "stop", n: "Listed" }, [PEST]: { s: "Issue", sev: "allow", n: "Asbestos", cost: 15_000, months: 1, phase: "construction" }, "Acid sulfate soils": { s: "Issue", sev: "allow", n: "Class 5", cost: 5_000, months: 0, phase: "construction", firm: true } }));
    expect(r[0]).toMatchObject({ severity: "HIGH", title: "Heritage item or conservation area", effect: "No-go until resolved" });
    expect(r.find((x) => x.key === `allowance:${PEST}`)).toMatchObject({ severity: "MEDIUM", effect: expect.stringContaining("$15,000 and 1 month") });
    expect(r.find((x) => x.key === "allowance:Acid sulfate soils")!.severity).toBe("LOW");
    const rank = { HIGH: 0, MEDIUM: 1, LOW: 2 };
    expect(r.map((x) => rank[x.severity])).toEqual(r.map((x) => rank[x.severity]).sort());
  });

  it("flood by hazard: floodway and H5–H6 high, H3–H4 medium, H1–H2 low; unanswered medium", () => {
    const flood = (hazard: string | null) => {
      const b = withChecks(clearAll());
      b.site.facts = { flood: { value: { mapping: "affected", overland: "not affected", hazard, fplM: null, aep1M: null, from: "flood_certificate", date: "2026-12-01" }, source: "Council flood certificate", sourceUrl: null, authority: "flood_certificate", accepted: true, runId: null, at: null, by: null } } as unknown as Json;
      return risks(b).find((x) => x.key === "flood")!.severity;
    };
    expect(["floodway", "high", "medium", "low"].map(flood)).toEqual(["HIGH", "HIGH", "MEDIUM", "LOW"]);
    expect(risks(withChecks(clearAll())).find((x) => x.key === "flood")!.severity).toBe("MEDIUM");
  });

  it("price evidence and approval delay show what they do to the figures", () => {
    const none = benchmarkBundle(0, { sales: [], inputs: { priceOverride: 2_650_000 } });
    expect(risks(none).find((x) => x.key === "price")).toMatchObject({ severity: "HIGH", effect: expect.stringMatching(/^Prices 5% lower: profit down \$[\d,]+, margin \d/) });
    expect(risks(benchmarkBundle(0)).find((x) => x.key === "approval")!.effect).toMatch(/^3 more months: profit down \$/);
    expect(risks(benchmarkBundle(0, { inputs: { purchase: 2_400_000 } })).find((x) => x.key === "purchase")).toMatchObject({ severity: "HIGH", title: "Price entered is above the walk-away price" });
  });

  it("a person's mitigation replaces the suggestion", () => {
    const b = { ...benchmarkBundle(0), offer: offerRow({ risks: { price: { mitigation: "Agent's letter" } } }) };
    expect(risks(b).find((x) => x.key === "price")).toMatchObject({ mitigation: "Agent's letter", edited: true });
  });
});

describe("the pack and its PDF", () => {
  it("never names a sale; gives the count, dates and median", () => {
    const b = benchmarkBundle(0);
    const text = JSON.stringify(content(b));
    for (const s of b.sales) expect(text).not.toContain(s.address);
    expect(salesLine(b)).toMatch(/^\d+ confirmed sales, .+, median \$2,/);
  });

  it("the basis moves with what it says and nothing else", () => {
    const b = benchmarkBundle(0);
    const was = packBasis(content(b)!);
    expect(packBasis(content({ ...b, site: { ...b.site, updated_at: "2027-01-01T00:00:00Z", status: "offer" } })!)).toBe(was);
    expect(packBasis(content({ ...b, offer: offerRow({ min_margin_pct: 12 }) })!)).not.toBe(was);
  });

  it("nothing to pack when nothing calculates", () => {
    expect(content(benchmarkBundle(0, { inputs: { purchase: null } }))).toBeNull();
  });

  it("writes a PDF: summary on page 1, no person named in its details, whatever the text holds", async () => {
    const c = content(withChecks({ [PEST]: { s: "Issue", sev: "allow", n: "Façade ≥ 2 m → check 日本 ".repeat(10), cost: 15_000, months: 0, phase: "construction" } }, withTerms()))!;
    const long = { ...c, site: "A very long site name ".repeat(20), reasons: Array(12).fill("A long reason ".repeat(30)), risks: Array(12).fill({ severity: "HIGH", title: "T ".repeat(80), detail: "D ".repeat(300), effect: "E ".repeat(90), mitigation: "M ".repeat(90) }) };
    for (const x of [c, long]) {
      const bytes = await packPdf(x, { version: 3, savedOn: TODAY });
      expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
      const doc = await PDFDocument.load(bytes);
      expect(doc.getPageCount()).toBeGreaterThan(1);
      expect(doc.getAuthor()).toBeUndefined();
      expect(doc.getTitle()).toBe("Offer pack v3");
    }
    expect(INTERNAL).toContain("Internal");
  });

  it("text Helvetica can't draw is swapped, and long words are broken", async () => {
    const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
    const has = new Set(font.getCharacterSet());
    expect(printable("≥ 2 m² → −5% ≈ 3 – ok\n日", has)).toBe(">= 2 m² to -5% about  3 – ok ?");
    expect(printable("Ő", has)).not.toBe("");
    const lines = wrap("x".repeat(50) + " a b", 10, (s) => s.length);
    expect(lines.every((l) => l.length <= 10)).toBe(true);
    expect(lines.join("").replace(/ /g, "")).toBe("x".repeat(50) + "ab");
  });
});
