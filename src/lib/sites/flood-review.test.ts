import { describe, expect, it } from "vitest";
import { CERTIFICATE_ANSWER, FLOOD_CERTIFICATE_ANSWER } from "../documents/test-documents";
import { validateDocument } from "../documents/validate";
import { planApply, reviewOf, startingDecisions } from "./document-review";
import { readFacts } from "./facts";
import { readFlood } from "./site-evidence";
import { benchmarkBundle } from "./test-bundle";
import type { SiteBundle } from "./types";

const AT = "2026-12-22T02:00:00.000Z";
const ctx = { runId: "flood-run", userId: "u", at: AT };
const out = (a: unknown) => validateDocument(a, [1, 2, 3, 4, 5, 6]).output;
const FLOOD = "check:Flood planning area";

describe("a council flood certificate (C2b)", () => {
  it("is read: levels in m AHD, two findings, the part's own authority", () => {
    const o = out(FLOOD_CERTIFICATE_ANSWER);
    expect(o.values.map((v) => [v.key, v.display])).toEqual([["floodPlanningLevel", "12.85 m AHD"], ["aep1Level", "12.35 m AHD"]]);
    expect(o.findings.map((f) => [f.topic, f.status, f.part])).toEqual([["flood", "not affected", "flood_certificate"], ["overlandFlow", "affected", "flood_certificate"]]);
  });

  it("a level not in its quote, or not in metres, is left out", () => {
    const bad = { ...FLOOD_CERTIFICATE_ANSWER, values: [{ key: "aep1Level", measures: [{ value: 9.9, unit: "m" }], page: 2, quote: "1% AEP 12.35" }, { key: "floodPlanningLevel", measures: [{ value: 12.85, unit: "ft" }], page: 2, quote: "12.85" }] };
    const v = validateDocument(bad, [1, 2, 3]);
    expect(v.output.values).toEqual([]);
    expect(v.issues.join(" ")).toMatch(/1% AEP flood level: left out, the figure isn't in the quoted text.*Flood planning level: left out, no level in metres/);
  });

  it("offers the flood item as a deal-breaker for high hazard, with the levels in the note; levels are information", () => {
    const r = reviewOf(benchmarkBundle(0), out(FLOOD_CERTIFICATE_ANSWER));
    const i = r.items.find((x) => x.id === FLOOD)!;
    expect(i).toMatchObject({ group: "checklist", display: "Affected" });
    expect(i.check).toMatchObject({ action: "issue", severity: "stop" });
    expect(i.check!.note).toBe("Overland flow: affected (High hazard, flood planning level 12.85 m AHD, 1% AEP 12.35 m AHD), per the council flood certificate dated 2026-11-20.");
    expect(r.items.find((x) => x.id === "value:floodPlanningLevel")).toMatchObject({ group: "info", why: "Recorded with the flood findings" });
  });

  it("low hazard overland flow suggests an allowance, saved as Needs review until it has figures", () => {
    const low = { ...FLOOD_CERTIFICATE_ANSWER, findings: [FLOOD_CERTIFICATE_ANSWER.findings[0], { ...FLOOD_CERTIFICATE_ANSWER.findings[1], class: "Low hazard (H2)" }] };
    const b = benchmarkBundle(0);
    const r = reviewOf(b, out(low));
    expect(r.items.find((x) => x.id === FLOOD)!.check!.severity).toBe("allow");
    const p = planApply(b, r, startingDecisions(r.items), ctx);
    expect((p.patch.checks as Record<string, { s: string }>)["Flood planning area"].s).toBe("Needs review");
  });

  it("medium hazard (H3–H4) is Needs review until a cost is given or deal-breaker is chosen", () => {
    const medium = { ...FLOOD_CERTIFICATE_ANSWER, findings: [FLOOD_CERTIFICATE_ANSWER.findings[0], { ...FLOOD_CERTIFICATE_ANSWER.findings[1], class: "Hazard category H4" }] };
    const b = benchmarkBundle(0);
    const r = reviewOf(b, out(medium));
    const item = r.items.find((x) => x.id === FLOOD)!;
    expect(item.check).toMatchObject({ severity: "allow", needsCost: true });
    expect(item.check!.note).toContain("Medium hazard");
    const start = startingDecisions(r.items);
    const check = (d: object) => (planApply(b, r, { ...start, [FLOOD]: { ...start[FLOOD], ...d } }, ctx).patch.checks as Record<string, { s: string; sev?: string }>)["Flood planning area"];
    expect(check({}).s).toBe("Needs review");
    expect(check({ severity: "allow", months: 3 }).s).toBe("Needs review");
    expect(check({ severity: "allow", cost: 20000 })).toMatchObject({ s: "Issue", sev: "allow" });
    expect(check({ severity: "stop" })).toMatchObject({ s: "Issue", sev: "stop" });
  });

  it("Apply writes the flood fact with the certificate's authority", () => {
    const b = benchmarkBundle(0);
    const r = reviewOf(b, out(FLOOD_CERTIFICATE_ANSWER));
    const p = planApply(b, r, startingDecisions(r.items), ctx);
    const f = readFlood(p.bundle)!;
    expect(f.entry).toMatchObject({ authority: "flood_certificate", accepted: true, runId: "flood-run", source: "Council flood certificate dated 2026-11-20, p. 2" });
    expect(f.value).toEqual({ mapping: "not affected", overland: "affected", hazard: "high", fplM: 12.85, aep1M: 12.35, from: "flood_certificate", date: "2026-11-20" });
  });

  it("outranks the s10.7 for flood: in the same reading, and once on file", () => {
    const both = {
      parts: [...CERTIFICATE_ANSWER.parts, { type: "flood_certificate", from: 7, to: 8, date: "2026-11-20" }],
      property: CERTIFICATE_ANSWER.property,
      values: [],
      findings: [...CERTIFICATE_ANSWER.findings, { ...FLOOD_CERTIFICATE_ANSWER.findings[1], page: 7 }],
      unreadable: [],
    };
    const r = reviewOf(benchmarkBundle(0), validateDocument(both, [1, 2, 3, 4, 5, 6, 7, 8]).output);
    expect(r.items.find((x) => x.id === "topic:flood:s10.7")).toMatchObject({ group: "info", why: "A council flood certificate outranks the s10.7 for flood" });
    expect(r.items.find((x) => x.id === FLOOD)!.evidence.every((e) => e.part === "Council flood certificate")).toBe(true);

    // On file: a later s10.7's flood finding changes nothing.
    const b = benchmarkBundle(0);
    const r1 = reviewOf(b, out(FLOOD_CERTIFICATE_ANSWER));
    const filed: SiteBundle = planApply(b, r1, startingDecisions(r1.items), ctx).bundle;
    const r2 = reviewOf(filed, out(CERTIFICATE_ANSWER));
    expect(r2.items.find((x) => x.id === FLOOD)).toBeUndefined();
    expect(r2.items.find((x) => x.id === "topic:flood:s10.7")?.group).toBe("info");
    expect(readFacts(planApply(filed, r2, startingDecisions(r2.items), ctx).bundle.site.facts).flood?.authority).toBe("flood_certificate");
  });

  it("an older certificate doesn't replace a newer one on file", () => {
    const b = benchmarkBundle(0);
    const r1 = reviewOf(b, out(FLOOD_CERTIFICATE_ANSWER));
    const filed = planApply(b, r1, startingDecisions(r1.items), ctx).bundle;
    const older = { ...FLOOD_CERTIFICATE_ANSWER, parts: [{ ...FLOOD_CERTIFICATE_ANSWER.parts[0], date: "2024-01-01" }], findings: [{ ...FLOOD_CERTIFICATE_ANSWER.findings[1], status: "not affected", class: null }] };
    const r2 = reviewOf(filed, out(older));
    expect(readFlood(planApply(filed, r2, startingDecisions(r2.items), ctx).bundle)!.value.date).toBe("2026-11-20");
  });
});
