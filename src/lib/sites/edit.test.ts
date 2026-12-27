import { describe, expect, it } from "vitest";
import {
  applyEdit,
  duplexRatesFrom,
  numberFromField,
  parseEdit,
  parseNewSite,
  parseVariation,
  productFromJson,
  productLines,
  versionToken,
  BY_HAND,
  type SaleDraft,
  type SiteEdit,
  nicknameOf,
} from "./edit";
import { readFieldMeta } from "./field-meta";
import { evaluateSite } from "./results";
import { benchmarkBundle, CONTROLS } from "./test-bundle";
import type { Json, SaleRow } from "./types";
import { columnAuthority, readFacts } from "./facts";

const ok = <T,>(r: { ok: true; value: T } | { ok: false; errors: string[] }): T => {
  if (!r.ok) throw new Error(r.errors.join("; "));
  return r.value;
};
const errs = (r: { ok: boolean; errors?: string[] }) => (r.ok ? [] : (r.errors ?? []));

const UUID_A = "11111111-1111-4111-8111-111111111111";

function withSales(): ReturnType<typeof benchmarkBundle> {
  const sales: SaleRow[] = [
    { id: UUID_A, address: "1 Open St", sold_date: "2026-05-01", price: 3000000, land_m2: 300, gfa_m2: 200, beds: 4, baths: 3, cars: 1, adjustment_pct: 0, source: "manual", source_url: null, licensed: false, included: true, updated_at: "2026-12-01T00:00:00Z" },
  ];
  return benchmarkBundle(1, { sales });
}
const draftOf = (s: SaleRow): SaleDraft => ({
  id: s.id,
  address: s.address,
  sold_date: s.sold_date,
  price: s.price,
  land_m2: s.land_m2,
  gfa_m2: s.gfa_m2,
  beds: s.beds,
  baths: s.baths,
  cars: s.cars,
  adjustment_pct: s.adjustment_pct,
  source_url: s.source_url,
  licensed: s.licensed,
  included: s.included,
});

describe("parseEdit: what each tab may change", () => {
  it("accepts a tab's own inputs", () => {
    expect(ok(parseEdit("costs", { inputs: { purchase: 2400000, cont: 5 } }))).toEqual({ inputs: { purchase: 2400000, cont: 5 } });
    expect(ok(parseEdit("finance", { inputs: { mApprove: 3, mBuild: 10, mSell: 2 } })).inputs).toEqual({ mApprove: 3, mBuild: 10, mSell: 2 });
  });

  it("refuses inputs and parts that belong to another tab", () => {
    expect(errs(parseEdit("finance", { inputs: { purchase: 1 } }))).toEqual(['This tab can\'t change "Purchase price"']);
    expect(errs(parseEdit("costs", { site: { name: "X" } }))).toContain('This tab can\'t change "site"');
    expect(errs(parseEdit("quick", { site: { name: "X" } }))).toContain('This tab can\'t change "name"');
    expect(errs(parseEdit("costs", { sales: [] }))).toContain('This tab can\'t change "sales"');
    expect(errs(parseEdit("finance", { inputs: { target: 15 } }))).toContain('This tab can\'t change "target"'); // org setting only
    expect(errs(parseEdit("nope", {}))).toEqual(["Unknown tab"]);
  });

  it("checks numbers: finite, not negative, whole months, percentages to 100", () => {
    const e = errs(parseEdit("finance", { inputs: { mBuild: 0, mSell: 1.5, lvr: 120, rate: Number.NaN } }));
    expect(e).toEqual([
      "Build months: must be 1 or more",
      "Sales months: must be a whole number",
      "Debt share of costs: must be 100 or less",
      "Interest rate: must be a number",
    ]);
    expect(errs(parseEdit("costs", { inputs: { purchase: -1, demo: "45000" } }))).toEqual(["Purchase price: must be 0 or more", "Demolition: must be a number"]);
  });

  it("null clears an input (the default applies), except the exit", () => {
    expect(ok(parseEdit("costs", { inputs: { demo: null } })).inputs).toEqual({ demo: null });
    expect(errs(parseEdit("sales", { inputs: { scenario: null } }))).toEqual(["Exit strategy: choose one"]);
    expect(errs(parseEdit("sales", { inputs: { scenario: "Sell all" } }))[0]).toMatch(/Exit strategy: must be one of/);
  });

  it("site fields: nickname optional, text trimmed, no Lot / DP, no permissibility (worked out, D3)", () => {
    expect(ok(parseEdit("site", { site: { name: "  A  ", zone: " ", site_area_m2: 600 } })).site).toEqual({ name: "A", zone: null, site_area_m2: 600 });
    expect(ok(parseEdit("site", { site: { name: " " } })).site).toEqual({ name: null });
    expect(errs(parseEdit("site", { site: { lot_dp: "Lot 1 DP 2" } }))).toEqual([`This tab can't change "lot_dp"`]);
    expect(errs(parseEdit("site", { site: { permissibility: "Permitted" } }))[0]).toMatch(/can't change "permissibility"/);
    expect(errs(parseEdit("site", { site: { address: "x".repeat(201) } }))).toEqual(["Address: at most 200 characters"]);
  });

  it("permissibility is changed only by an override with a reason, or handed back to the rules (D3)", () => {
    for (const tab of ["site", "quick"]) {
      expect(ok(parseEdit(tab, { permission: { choice: "override", value: "Permitted", reason: " Council planner, 20 Dec " } })).permission).toEqual({ choice: "override", value: "Permitted", reason: "Council planner, 20 Dec" });
      expect(parseEdit(tab, { permission: { choice: "override", value: "Permitted", reason: " " } }).ok).toBe(false);
      expect(parseEdit(tab, { permission: { choice: "override", value: "Check", reason: "Because" } }).ok).toBe(false);
      expect(ok(parseEdit(tab, { permission: { choice: "rules" } })).permission).toEqual({ choice: "rules" });
    }
    expect(parseEdit("costs", { permission: { choice: "rules" } }).ok).toBe(false);
    const b = benchmarkBundle(1);
    const over = applyEdit(b, { permission: { choice: "override", value: "Prohibited", reason: "Council planner, 20 Dec" } }, { userId: "u", at: "2026-12-27T00:00:00Z" }).bundle;
    expect(over.site.permissibility).toBe("Prohibited");
    expect(readFieldMeta(over.site.field_meta).fields.permissibility).toMatchObject({ override: { reason: "Council planner, 20 Dec", by: "u" } });
    expect(evaluateSite(over).full!.verdict).toBe("no-go");
    // Handed back with nothing to answer it: not known, never a guess.
    expect(applyEdit(over, { permission: { choice: "rules" } }, { userId: "u", at: "2026-12-27T00:00:00Z" }).bundle.site.permissibility).toBe("Check");
  });

  it("site area and frontage carry a Confirmed flag and a source (4b-3)", () => {
    const v = ok(parseEdit("site", { site: { frontage_m: 14, frontage_accepted: false, frontage_source: " Survey " } }));
    expect(v.site).toEqual({ frontage_m: 14, frontage_accepted: false, frontage_source: "Survey" });
    expect(ok(parseEdit("quick", { site: { site_area_m2: 610, site_area_accepted: false } })).site).toEqual({ site_area_m2: 610, site_area_accepted: false });
    expect(errs(parseEdit("site", { site: { frontage_accepted: "no" } }))).toEqual(["Frontage confirmed: must be yes or no"]);
    expect(errs(parseEdit("quick", { site: { frontage_source: "x" } }))).toEqual([`This tab can't change "frontage_source"`]);
    const a = applyEdit(benchmarkBundle(1), v);
    expect(evaluateSite(a.bundle).standards!.find((t) => t.id === "frontage")!.unconfirmed).toEqual(["frontage"]);
  });

  it("controls carry value, source and an explicit confirmed flag", () => {
    const v = ok(parseEdit("site", { controls: { minFront: { value: 12, source: "DCP", accepted: false } } }));
    expect(v.controls).toEqual({ minFront: { value: 12, source: "DCP", accepted: false } });
    expect(errs(parseEdit("site", { controls: { minFront: { value: 12, source: null } } }))).toEqual(["Min frontage: confirmed must be yes or no"]);
    expect(errs(parseEdit("site", { controls: { maxWidth: { value: 1, accepted: true } } }))).toEqual(['Unknown development standard "maxWidth"']);
  });

  it("no minimum: stored as such (never 0), confirmed, and only with where it says so", () => {
    const none = { value: null, source: " DCP Ch 5, no minimum frontage ", accepted: true, none: true };
    const v = ok(parseEdit("site", { controls: { minFront: none } }));
    expect(v.controls).toEqual({ minFront: { value: null, source: "DCP Ch 5, no minimum frontage", accepted: true, none: true } });
    const a = applyEdit(benchmarkBundle(1), v);
    expect((a.bundle.site.controls as Record<string, unknown>).minFront).toEqual(v.controls!.minFront);
    expect(evaluateSite(a.bundle)).toMatchObject({ status: "ok" });
    // A number entered later replaces it.
    const back = applyEdit(a.bundle, ok(parseEdit("site", { controls: { minFront: { value: 12, source: "DCP", accepted: false } } })));
    expect((back.bundle.site.controls as Record<string, unknown>).minFront).toEqual({ value: 12, source: "DCP", accepted: false });
    for (const source of [null, " ", "Not yet entered"]) expect(errs(parseEdit("site", { controls: { minFront: { ...none, source } } }))[0]).toMatch(/say where it says there's no minimum/);
    expect(errs(parseEdit("site", { controls: { maxFSR: none } }))[0]).toMatch(/isn't available for this standard/);
    expect(errs(parseEdit("site", { controls: { minFront: { ...none, value: 0 } } }))[0]).toMatch(/clear the value/);
  });

  it("the quick screen edits address and zone, with their Confirmed ticks and no others", () => {
    const v = ok(parseEdit("quick", { site: { address: " 1 New St ", zone: "R2" }, fieldMeta: { fields: { zone: true } } }));
    expect(v.site).toEqual({ address: "1 New St", zone: "R2" });
    expect(errs(parseEdit("quick", { fieldMeta: { fields: { council: true } } }))).toEqual(["This tab can't change those Confirmed ticks"]);
    const looked = benchmarkBundle(1, { site: { field_meta: { zone: { source: "NSW Planning Portal", sourceUrl: null, accepted: true, runId: "r", at: "2026-12-07T00:00:00Z" } } as never } });
    const meta = (applyEdit(looked, ok(parseEdit("quick", { site: { zone: "R3" } }))).bundle.site.field_meta as Record<string, unknown>).zone;
    expect(meta).toMatchObject({ source: "Entered by hand", accepted: false });
  });

  it("checklist: known items and statuses only; empty entries dropped", () => {
    const v = ok(parseEdit("site", { checks: { "Flood planning area": { s: "Issue", n: "1% AEP" }, "Heritage item or conservation area": { s: "", n: "" } } }));
    expect(v.checks).toEqual({ "Flood planning area": { s: "Issue", n: "1% AEP" } });
    expect(errs(parseEdit("site", { checks: { "Flood planning area": { s: "Bad", n: "" } } }))).toEqual(["Flood planning area: unknown status"]);
    expect(errs(parseEdit("site", { checks: { Nope: { s: "Issue" } } }))).toEqual(['Unknown checklist item "Nope"']);
  });

  it("product must be a valid duplex product", () => {
    const p = { type: "Front & back", title: "Strata", quality: "Luxury", beds: "5", baths: "4", cars: "2", pool: "Both" };
    expect(ok(parseEdit("product", { product: p })).product).toEqual(p);
    expect(errs(parseEdit("product", { product: { ...p, beds: "7" } }))).toEqual(["Product: beds: must be 3, 4 or 5"]);
  });

  it("sales: address required, dates, links, flags; no duplicates", () => {
    const sale = { address: "3 New St", sold_date: "2026-04-01", price: 2900000, land_m2: null, gfa_m2: 190, beds: 4, baths: 3, cars: 1, adjustment_pct: 2, source_url: "https://example.com/s", licensed: false, included: true };
    expect(ok(parseEdit("sales", { sales: [sale] })).sales).toEqual([sale]);
    expect(errs(parseEdit("sales", { sales: [{ ...sale, address: " " }] }))).toEqual(["Sale 1: enter the address"]);
    expect(errs(parseEdit("sales", { sales: [{ ...sale, sold_date: "2026-13-45" }] }))).toEqual(["Sale 1 sold date: must be a date"]);
    expect(errs(parseEdit("sales", { sales: [{ ...sale, source_url: "javascript:alert(1)" }] }))).toEqual(["Sale 1 link: must start with http:// or https://"]);
    expect(errs(parseEdit("sales", { sales: [{ ...sale, licensed: "yes" }] }))).toEqual(["Sale 1: licensed must be yes or no"]);
    expect(errs(parseEdit("sales", { sales: [{ ...sale, id: "x" }] }))).toEqual(["Sale 1: unknown sale"]);
    expect(errs(parseEdit("sales", { sales: [sale, { ...sale, address: "3 NEW ST" }] }))).toEqual(["Sales: two sales have the same address and date"]);
  });

  it("sales: a research sale's Confirmed box (5c-2): absent means unchanged; unconfirmed can't be used in the price", () => {
    const sale = { address: "3 New St", sold_date: "2026-04-01", price: 2900000, land_m2: null, gfa_m2: 190, beds: 4, baths: 3, cars: 1, adjustment_pct: 2, source_url: null, licensed: true, included: false };
    expect(ok(parseEdit("sales", { sales: [sale] })).sales![0]).not.toHaveProperty("accepted");
    expect(ok(parseEdit("sales", { sales: [{ ...sale, accepted: false }] })).sales![0].accepted).toBe(false);
    expect(ok(parseEdit("sales", { sales: [{ ...sale, accepted: true, included: true }] })).sales![0]).toMatchObject({ accepted: true, included: true });
    expect(errs(parseEdit("sales", { sales: [{ ...sale, accepted: false, included: true }] }))).toEqual(["Sale 1: tick Confirmed before using it in the price"]);
    expect(errs(parseEdit("sales", { sales: [{ ...sale, accepted: "yes" }] }))).toEqual(["Sale 1: confirmed must be yes or no"]);
  });
});

describe("applyEdit: a research sale's price changed by hand (research improvements part 2)", () => {
  const research = (over: Partial<SaleRow> = {}): SaleRow => ({ ...withSales().sales[0], source: "claude", accepted: false, included: false, field_sources: { gfa: { source: "x" } }, ...over });
  const ctx = { userId: "u1", at: "2026-12-19T00:00:00.000Z" };

  it("records Entered by hand for the price, keeping other entries", () => {
    const s = research();
    const a = applyEdit(benchmarkBundle(1, { sales: [s] }), { sales: [{ ...draftOf(s), price: 3100000 }] }, ctx);
    expect(a.sales!.update[0].patch).toEqual({ price: 3100000, field_sources: { gfa: { source: "x" }, price: { source: "Entered by hand", at: ctx.at, by: "u1" } } });
  });

  it("not when the price is unchanged, nor for a sale entered by hand", () => {
    const s = research();
    expect(applyEdit(benchmarkBundle(1, { sales: [s] }), { sales: [{ ...draftOf(s), beds: 5 }] }, ctx).sales!.update[0].patch).toEqual({ beds: 5 });
    const m = withSales().sales[0];
    expect(applyEdit(withSales(), { sales: [{ ...draftOf(m), price: 3100000 }] }, ctx).sales!.update[0].patch).toEqual({ price: 3100000 });
  });
});

describe("applyEdit", () => {
  it("merges inputs and clears with null; the preview calculates from the edit", () => {
    const b = benchmarkBundle(1);
    const a = applyEdit(b, { inputs: { purchase: 2000000, demo: null } });
    expect(a.scenarioPatch!.inputs).toMatchObject({ purchase: 2000000 });
    expect("demo" in a.scenarioPatch!.inputs!).toBe(false);
    expect(a.sitePatch).toBeNull();
    expect(evaluateSite(a.bundle).summary!.profit!).toBeGreaterThan(evaluateSite(b).summary!.profit!);
  });

  it("patches site fields and replaces only the named controls", () => {
    const b = benchmarkBundle(1);
    const a = applyEdit(b, { site: { frontage_m: 10 }, controls: { minFront: { value: 12, source: "DCP", accepted: true } } });
    expect(a.sitePatch).toEqual({ frontage_m: 10, controls: { ...CONTROLS, minFront: { value: 12, source: "DCP", accepted: true } } });
    expect(evaluateSite(a.bundle).standards!.find((t) => t.id === "frontage")!.status).toBe("fail");
  });

  it("applies the product's cost lines only when a selector changes", () => {
    const b = benchmarkBundle(1);
    const same = productFromJson(b.scenario!.product).stored;
    expect(applyEdit(b, { product: same }).scenarioPatch!.inputs!.buildRate).toBe((b.scenario!.inputs as Record<string, unknown>).buildRate);
    const lux = applyEdit(b, { product: { ...same, quality: "Luxury" } });
    expect(lux.scenarioPatch!.product!.quality).toBe("Luxury");
    expect(lux.scenarioPatch!.inputs!.buildRate).toBe(5200);
  });

  it("uses the org's build rates", () => {
    const b = benchmarkBundle(1, { orgDefaults: { buildRates: { duplex: { Standard: 4000, Premium: 4800, Luxury: 6000 } } } });
    const p = productFromJson(b.scenario!.product).stored;
    expect(applyEdit(b, { product: { ...p, quality: "Premium" } }).scenarioPatch!.inputs!.buildRate).toBe(4800);
  });

  it("diffs sales: update changed rows, insert new, remove missing", () => {
    const b = withSales();
    const existing = draftOf(b.sales[0]);
    const fresh: SaleDraft = { ...existing, id: undefined, address: "9 Fresh St" };
    delete fresh.id;
    const a = applyEdit(b, { sales: [{ ...existing, price: 3100000 }, fresh] });
    expect(a.sales!.update).toEqual([{ id: UUID_A, seenUpdatedAt: "2026-12-01T00:00:00Z", patch: { price: 3100000 } }]);
    expect(a.sales!.insert).toEqual([fresh]);
    expect(a.sales!.remove).toEqual([]);
    expect(a.bundle.sales.map((s) => s.address)).toEqual(["1 Open St", "9 Fresh St"]);

    const removed = applyEdit(b, { sales: [] });
    expect(removed.sales).toEqual({ insert: [], update: [], remove: [UUID_A] });
    expect(applyEdit(b, { sales: [existing] }).sales).toEqual({ insert: [], update: [], remove: [] });
  });

  it("flags a sale that no longer exists", () => {
    const b = withSales();
    const gone = { ...draftOf(b.sales[0]), id: "22222222-2222-4222-8222-222222222222" };
    expect(applyEdit(b, { sales: [gone] }).issues).toEqual(["Sale 1 (1 Open St) was removed by someone else"]);
  });
});

describe("versionToken", () => {
  it("changes when the site, scenario or any sale changes", () => {
    const b = withSales();
    const t = versionToken(b);
    expect(versionToken({ ...b })).toBe(t);
    expect(versionToken({ ...b, site: { ...b.site, updated_at: "x" } })).not.toBe(t);
    expect(versionToken({ ...b, scenario: { ...b.scenario!, updated_at: "x" } })).not.toBe(t);
    expect(versionToken({ ...b, sales: [{ ...b.sales[0], updated_at: "x" }] })).not.toBe(t);
    expect(versionToken({ ...b, sales: [] })).not.toBe(t);
  });
});

describe("product helpers", () => {
  it("reads text sizes as numbers for the engine", () => {
    expect(productFromJson({ type: "Front & back", beds: "4", baths: 3 } as never).typed).toMatchObject({ beds: 4, baths: 3 });
  });

  it("doesn't cap GFA until the site area and max FSR are known", () => {
    const p = { type: "Attached side-by-side", title: "Torrens", quality: "Standard", beds: 5, baths: 4, cars: 1, pool: "None" } as const;
    const r = duplexRatesFrom(null);
    expect(productLines(p, 600, null, r).gfaEach).toBe(192);
    expect(productLines(p, 600, 0.5, r).gfaEach).toBe(150);
  });

  it("falls back to the spec rates for anything missing or malformed", () => {
    expect(duplexRatesFrom({ buildRates: { duplex: { Standard: "x" } }, typeAdj: { "Front & back": 1.1 } }).buildRates.Standard).toBe(3500);
    expect(duplexRatesFrom({ typeAdj: { "Front & back": 1.1 } }).typeAdj["Front & back"]).toBe(1.1);
  });
});

describe("parseVariation", () => {
  it("needs a note; the clause defaults to cl 4.6", () => {
    expect(ok(parseVariation({ clause: "", note: " Frontage 14.2 m " }))).toEqual({ clause: "cl 4.6", note: "Frontage 14.2 m" });
    expect(errs(parseVariation({ clause: "cl 4.6", note: "" }))).toEqual(["Note: say why a variation is justified"]);
    expect(errs(parseVariation(null))).toEqual(["Variation: not valid"]);
  });
});

describe("parseNewSite", () => {
  it("is called by its address unless it has a nickname", () => {
    expect(ok(parseNewSite({ address: " 12 Example St " }))).toMatchObject({ name: "12 Example St", address: "12 Example St" });
    expect(ok(parseNewSite({ name: "Tuga", address: "12 Example St" }))).toMatchObject({ name: "Tuga", address: "12 Example St" });
  });

  it("the name follows the address, until there's a nickname; clearing the nickname goes back to the address", () => {
    const site = (name: string, edit: object) => applyEdit(benchmarkBundle(0, { site: { name, address: "1 Old St" } }), { site: edit } as SiteEdit);
    expect(site("1 Old St", { address: "2 New St" }).bundle.site.name).toBe("2 New St");
    expect(site("Tuga", { address: "2 New St" }).bundle.site.name).toBe("Tuga");
    expect(site("Tuga", { name: null }).bundle.site.name).toBe("1 Old St");
    expect(site("1 Old St", { name: "Tuga" }).bundle.site.name).toBe("Tuga");
    expect(site("1 Old St", { address: null }).issues).toEqual(["Address: enter the address, or give the site a nickname"]);
    expect([nicknameOf({ name: "Tuga", address: "1 Old St" }), nicknameOf({ name: "1 Old St", address: "1 Old St " })]).toEqual(["Tuga", null]);
  });

  it("needs an address or a name; the rest is optional", () => {
    expect(ok(parseNewSite({ name: "12 Example St", address: "", siteArea: 600, frontage: null, share: true }))).toEqual({
      name: "12 Example St",
      address: null,
      siteArea: 600,
      frontage: null,
      share: true,
      devType: "duplex",
      dwellings: null,
    });
    expect(errs(parseNewSite({ name: "", siteArea: -1 }))).toEqual(["Address: enter the address", "Site area: must be 0 or more"]);
    expect(ok(parseNewSite({ name: "A", share: "yes" })).share).toBe(false);
  });
});

describe("numberFromField", () => {
  it("reads typed numbers, allowing $, commas and spaces", () => {
    expect(numberFromField("")).toBeNull();
    expect(numberFromField(" $1,250,000 ")).toBe(1250000);
    expect(numberFromField("8.5")).toBe(8.5);
    expect(numberFromField("abc")).toBeNaN();
  });
});

describe("Confirmed ticks on researched fields (5a)", () => {
  const meta = {
    zone: { source: "NSW Planning Portal, Land Zoning", sourceUrl: "https://x", accepted: false, runId: "r1", at: "t" },
    checks: { "Flood planning area": { source: "NSW Planning Portal, Flood Planning", accepted: false } },
  };
  const researched = () =>
    benchmarkBundle(0, { site: { zone: "R2 Low Density Residential", field_meta: meta, checks: { "Flood planning area": { s: "", n: "Not mapped" } } } });

  it("ticks a researched field and a checklist item", () => {
    const p = parseEdit("site", { fieldMeta: { fields: { zone: true }, checks: { "Flood planning area": true } } });
    expect(p.ok).toBe(true);
    const a = applyEdit(researched(), (p as { value: SiteEdit }).value);
    const m = a.sitePatch!.field_meta as Record<string, Record<string, unknown>>;
    expect(m.zone).toMatchObject({ accepted: true, source: "NSW Planning Portal, Land Zoning", sourceUrl: "https://x" });
    expect((m.checks as Record<string, Record<string, unknown>>)["Flood planning area"].accepted).toBe(true);
  });

  it("changing a researched value by hand records that and unticks it", () => {
    const a = applyEdit(researched(), { site: { zone: "R3 Medium Density Residential" } });
    expect((a.sitePatch!.field_meta as Record<string, unknown>).zone).toEqual({ source: BY_HAND, sourceUrl: null, accepted: false, runId: null, at: null });
  });

  it("can change and tick in one save", () => {
    const a = applyEdit(researched(), { site: { zone: "R3" }, fieldMeta: { fields: { zone: true } } });
    expect((a.sitePatch!.field_meta as Record<string, Record<string, unknown>>).zone).toMatchObject({ source: BY_HAND, accepted: true });
  });

  it("leaves field_meta alone for fields without a source, and for unchanged values", () => {
    expect(applyEdit(researched(), { site: { council: "Some LEP" } }).sitePatch).not.toHaveProperty("field_meta");
    expect(applyEdit(benchmarkBundle(0), { fieldMeta: { fields: { zone: true } } }).sitePatch).toBeNull();
  });

  it("refuses ticks on other tabs and unknown keys", () => {
    expect(parseEdit("costs", { fieldMeta: { fields: { zone: true } } }).ok).toBe(false);
    expect(parseEdit("site", { fieldMeta: { fields: { frontage: true } } })).toMatchObject({ ok: false });
    expect(parseEdit("site", { fieldMeta: { checks: { "Not an item": true } } })).toMatchObject({ ok: false });
    expect(parseEdit("site", { fieldMeta: { fields: { zone: "yes" } } })).toMatchObject({ ok: false });
  });
});

describe("site facts (pathway engine P1)", () => {
  const withFacts = () => {
    const b = benchmarkBundle(0);
    const e = (value: Json, authority = "cadastre") => ({ value, source: "NSW cadastre", sourceUrl: "https://x", authority, accepted: false, runId: "r", at: "2026-12-12", by: null });
    return { ...b, site: { ...b.site, facts: { localProvisions: e("Area 2", "map"), siteType: e("mid_block"), frontages: e([]), widthAtBuildingLine: e([]), lmr: e("check", "map") } } };
  };
  const ctx = { userId: "user-1", at: "2026-12-12T09:00:00.000Z" };

  it("only Site & planning may change facts, and only known parts", () => {
    expect(parseEdit("costs", { facts: { confirm: { siteType: true } } }).ok).toBe(false);
    const bad = parseEdit("site", { facts: { confirm: { frontages: true, siteType: "yes" }, lmr: { value: "maybe" }, authority: { siteArea: "s10.7" }, extra: 1 } });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors).toEqual(expect.arrayContaining([expect.stringMatching(/unknown part "extra"/), expect.stringMatching(/"frontages" can't be confirmed/), expect.stringMatching(/Outside or Inside/), expect.stringMatching(/Site area: choose where it came from/)]));
    expect(parseEdit("site", { facts: { lmr: { value: "outside", checkedOn: "12/12/2026" } } }).ok).toBe(false);
  });

  it("confirming the site type also confirms the road frontages and width", () => {
    const parsed = parseEdit("site", { facts: { confirm: { siteType: true, localProvisions: true } } });
    expect(parsed.ok).toBe(true);
    const a = applyEdit(withFacts(), parsed.ok ? parsed.value : {}, ctx);
    const f = readFacts(a.sitePatch!.facts as never);
    expect([f.siteType!.accepted, f.frontages!.accepted, f.widthAtBuildingLine!.accepted, f.localProvisions!.accepted]).toEqual([true, true, true, true]);
    expect(f.lmr!.accepted).toBe(false);
  });

  it("records the LMR viewer's answer, confirmed, with who and the date checked; never a future date", () => {
    const parsed = parseEdit("site", { facts: { lmr: { value: "outside", checkedOn: "2026-12-12" } } });
    const a = applyEdit(withFacts(), parsed.ok ? parsed.value : {}, ctx);
    expect(readFacts(a.sitePatch!.facts as never).lmr).toMatchObject({ value: "outside", authority: "user", accepted: true, at: "2026-12-12", by: "user-1", source: expect.stringMatching(/viewer: Outside, checked 2026-12-12/) });
    const future = parseEdit("site", { facts: { lmr: { value: "inside", checkedOn: "2026-12-13" } } });
    expect(applyEdit(withFacts(), future.ok ? future.value : {}, ctx).issues).toEqual(["Low and mid-rise housing: the date checked can't be in the future"]);
  });

  it("today's date in Sydney is never 'in the future', even in the morning when UTC is still on yesterday", () => {
    // 07:30 on 15 Dec in Sydney is 20:30 on 14 Dec UTC: the form offers 15 Dec.
    const morning = { userId: "user-1", at: "2026-12-14T20:30:00.000Z" };
    const today = parseEdit("site", { facts: { lmr: { value: "inside", checkedOn: "2026-12-15" } } });
    const a = applyEdit(withFacts(), today.ok ? today.value : {}, morning);
    expect(a.issues).toEqual([]);
    expect(readFacts(a.sitePatch!.facts as never).lmr).toMatchObject({ value: "inside", authority: "user", at: "2026-12-15" });
    const tomorrow = parseEdit("site", { facts: { lmr: { value: "inside", checkedOn: "2026-12-16" } } });
    expect(applyEdit(withFacts(), tomorrow.ok ? tomorrow.value : {}, morning).issues).toEqual(["Low and mid-rise housing: the date checked can't be in the future"]);
  });

  it("records a deposited plan as the site area's source, which then outranks the cadastre", () => {
    const parsed = parseEdit("site", { site: { site_area_m2: 551.3, site_area_source: "DP 83531" }, facts: { authority: { siteArea: "plan" } } });
    expect(parsed.ok).toBe(true);
    const a = applyEdit(withFacts(), parsed.ok ? parsed.value : {}, ctx);
    expect(readFacts(a.sitePatch!.facts as never).siteArea).toMatchObject({ value: 551.3, authority: "plan", source: "DP 83531", by: "user-1" });
    expect(columnAuthority(a.bundle.site, "siteArea")).toBe("plan");
  });
});
