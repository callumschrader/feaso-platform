import { describe, expect, it } from "vitest";
import { fakeExport } from "./fake-export";
import { parseCorrections, planImport, researchDate, uuidV5, validateLegacySite } from "./legacy-site";

const target = { orgId: "11111111-1111-4111-8111-111111111111", ownerId: "22222222-2222-4222-8222-222222222222" };

describe("uuidV5", () => {
  it("matches the RFC 4122 example (DNS namespace, www.example.com)", () => {
    expect(uuidV5("www.example.com", "6ba7b810-9dad-11d1-80b4-00c04fd430c8")).toBe("2ed6657d-e927-568b-95e1-2665a8aea6a2");
  });

  it("is stable and differs per name", () => {
    expect(uuidV5("a")).toBe(uuidV5("a"));
    expect(uuidV5("a")).not.toBe(uuidV5("b"));
  });
});

describe("researchDate", () => {
  it("gives midnight in Sydney, with daylight saving", () => {
    expect(researchDate("29 Nov 2026")).toBe("2026-11-29T00:00:00+11:00");
    expect(researchDate("5 Jun 2026")).toBe("2026-06-05T00:00:00+10:00");
  });

  it.each(["", "2026-11-29", "31 Feb 2026", "29 Foo 2026"])("rejects %j", (t) => {
    expect(researchDate(t)).toBeNull();
  });
});

describe("planImport", () => {
  const plan = planImport(fakeExport(), target);

  it("maps the site with the approved status, visibility and owner", () => {
    expect(plan.site).toMatchObject({
      id: plan.siteId,
      org_id: target.orgId,
      created_by: target.ownerId,
      name: "1 Example Street",
      address: "1 Example Street, Exampleville NSW 2000",
      lot_dp: null,
      site_area_m2: 650,
      frontage_m: 15.5,
      permissibility: "Permitted",
      status: "full",
      research_status: "done",
      visibility: "organisation",
    });
  });

  it("puts the five controls on the site, accepted and marked imported", () => {
    expect(plan.site.controls).toEqual({
      minLot: { value: 600, source: "imported", accepted: true },
      minFront: { value: 15, source: "imported", accepted: true },
      maxFSR: { value: 0.5, source: "imported", accepted: true },
      maxHt: { value: 8.5, source: "imported", accepted: true },
      minSub: { value: 300, source: "imported", accepted: true },
    });
  });

  it("keeps checks unchanged", () => {
    expect(plan.site.checks).toEqual(fakeExport().checks);
  });

  it("puts the other numbers and the exit in scenario inputs", () => {
    expect(plan.scenario).toMatchObject({
      id: plan.scenarioId,
      site_id: plan.siteId,
      name: "Duplex – sell both",
      dev_type: "duplex",
      mode: "full",
      product: fakeExport().product,
      inputs: { gfaEach: 150, purchase: 2_000_000, priceOverride: 0, cont: 7.5, scenario: "Sell both" },
    });
    const inputs = plan.scenario.inputs as Record<string, unknown>;
    for (const k of ["siteArea", "frontage", "minLot", "maxFSR", "updated", "id"]) expect(inputs).not.toHaveProperty(k);
  });

  it("stores research unchanged as a finished, free run", () => {
    expect(plan.research).toMatchObject({
      site_id: plan.siteId,
      run_by: target.ownerId,
      status: "ok",
      cost_aud: 0,
      searches: 0,
      started_at: "2026-11-29T00:00:00+11:00",
      step_claude: fakeExport().research,
    });
  });

  it("maps comps to manual, unlicensed sales; month → 1st; zero areas → null", () => {
    expect(plan.sales).toEqual([
      expect.objectContaining({ address: "2 Sample Rd", sold_date: "2025-07-01", price: 2_000_000, land_m2: null, gfa_m2: null, beds: 4, adjustment_pct: 0, source: "manual", licensed: false, included: true }),
      expect.objectContaining({ address: "3 Sample Rd", sold_date: "2026-01-01", land_m2: 300, gfa_m2: 210, adjustment_pct: -5 }),
    ]);
  });

  it("gives the same ids every time, and different ids in another org", () => {
    const again = planImport(fakeExport(), target);
    expect(again.siteId).toBe(plan.siteId);
    expect(again.sales.map((s) => s.id)).toEqual(plan.sales.map((s) => s.id));
    expect(planImport(fakeExport(), { ...target, orgId: "33333333-3333-4333-8333-333333333333" }).siteId).not.toBe(plan.siteId);
  });

  it("skips research when there is none", () => {
    expect(planImport(fakeExport({ research: null }), target).research).toBeNull();
  });
});

describe("corrections", () => {
  const corrections = parseCorrections({
    fake000000001: {
      set: { permit: "Check", frontage: 14 },
      checks: { "Heritage item or conservation area": { s: "" }, "Front, side and rear setbacks": { s: "Needs review", n: "Needs a variation." } },
      unaccepted: ["maxFSR", "maxHt"],
    },
  });
  const plan = planImport(fakeExport(), target, corrections);

  it("overrides fields before mapping", () => {
    expect(plan.site).toMatchObject({ permissibility: "Check", frontage_m: 14 });
  });

  it("changes check status and keeps the note unless replaced", () => {
    const checks = plan.site.checks as Record<string, { s: string; n: string }>;
    expect(checks["Heritage item or conservation area"]).toEqual({ s: "", n: "Not checked yet." });
    expect(checks["Front, side and rear setbacks"]).toEqual({ s: "Needs review", n: "Needs a variation." });
    expect(checks["Flood planning area"]).toEqual({ s: "Clear / complies", n: "" });
  });

  it("marks listed controls as not accepted", () => {
    const controls = plan.site.controls as Record<string, { accepted: boolean }>;
    expect(controls.maxFSR.accepted).toBe(false);
    expect(controls.maxHt.accepted).toBe(false);
    expect(controls.minLot.accepted).toBe(true);
  });

  it("lists what was corrected, without figures", () => {
    expect(plan.corrected.join(" ")).not.toMatch(/14/);
    expect(plan.corrected).toContain("set permit");
    expect(plan.corrected).toContain("not accepted: maxFSR, maxHt");
  });

  it("passes pending questions through", () => {
    const p = planImport(fakeExport(), target, { fake000000001: { pending: ["Frontage?"] } });
    expect(p.pending).toEqual(["Frontage?"]);
  });

  it("re-validates corrected values", () => {
    expect(() => planImport(fakeExport(), target, { fake000000001: { set: { permit: "To be confirmed" } } })).toThrow(/permit/);
    expect(() => planImport(fakeExport(), target, { fake000000001: { checks: { "Flood planning area": { s: "Maybe" } } } })).toThrow(/status "Maybe"/);
  });

  it("refuses unknown keys, unknown controls and unknown check items", () => {
    expect(() => parseCorrections({ x: { sett: {} } })).toThrow(/unknown keys/);
    expect(() => parseCorrections({ x: { unaccepted: ["frontage"] } })).toThrow(/not a control/);
    expect(() => planImport(fakeExport(), target, { fake000000001: { checks: { "No such item": { n: "x" } } } })).toThrow(/unknown check item/);
  });
});

describe("validateLegacySite", () => {
  const errorsFor = (o: Record<string, unknown>) => {
    const r = validateLegacySite(fakeExport(o));
    return r.ok ? [] : r.errors;
  };

  it("accepts the fake export", () => {
    expect(validateLegacySite(fakeExport()).ok).toBe(true);
  });

  it.each([
    [{ name: "  " }, /name: empty/],
    [{ mode: "draft" }, /mode/],
    [{ permit: "Maybe" }, /permit/],
    [{ siteArea: "650" }, /siteArea/],
    [{ purchase: -1 }, /purchase: negative/],
    [{ mystery: "x" }, /mystery: unknown field/],
    [{ lender: { lender: "Bank" } }, /lender/],
    [{ comps: [{ a: "x", adj: 0, b: 1, d: "2025-13", g: 0, l: 0, p: 1 }] }, /comps\[0\]\.d/],
    [{ comps: [{ a: "x", adj: 0, b: 1, d: "2025-01", g: 0, l: 0, p: 1 }, { a: "x", adj: 0, b: 1, d: "2025-01", g: 0, l: 0, p: 2 }] }, /duplicate/],
    [{ research: { date: "soon", gaps: "", planning: "", sales: "", summary: "", sources: [] } }, /research\.date/],
    [{ research: { date: "1 Jan 2026", gaps: "", planning: "", sales: "", summary: "", sources: [{ title: "x", url: "javascript:x" }] } }, /sources\[0\]/],
  ])("rejects %j", (override, pattern) => {
    expect(errorsFor(override).join("\n")).toMatch(pattern);
  });

  it("reports every problem at once", () => {
    expect(errorsFor({ name: 1, mode: "x", permit: "y" }).length).toBeGreaterThanOrEqual(3);
  });
});
