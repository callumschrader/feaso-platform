import { describe, expect, it } from "vitest";
import { LOT_EVIDENCE_ITEM, planLotEvidence, readLotEvidence } from "./lot-evidence";
import { buildEngineRequest } from "./engine-request";
import { readFieldMeta, writeFieldMeta } from "./field-meta";
import { benchmarkBundle } from "./test-bundle";
import { toResolve } from "./to-resolve";
import type { SiteBundle } from "./types";

const ctx = { userId: "u1", at: "2027-01-02T02:00:00Z", today: "2027-01-02" };
const GOOD = { kind: "pre_da", date: "2027-01-02", note: "Council has no objection to two lots this size" };
const b = benchmarkBundle(0);
const plan = (raw: unknown, x: SiteBundle = b) => planLotEvidence(x, raw, ctx);
const saved = (raw: unknown, x: SiteBundle = b) => {
  const p = plan(raw, x);
  if (!p.ok) throw new Error(p.errors.join());
  return p.bundle;
};

describe("evidence for the new lots", () => {
  it("needs a kind, a day that has come and a note", () => {
    expect(plan({})).toEqual({ ok: false, errors: ["Choose the kind of evidence", "Give the day, today or earlier", "Say what it says about the lots, in a few words"] });
    expect(plan({ ...GOOD, date: "2027-01-03" })).toMatchObject({ ok: false });
    expect(plan({ ...GOOD, note: "ok" })).toMatchObject({ ok: false });
    expect(plan(GOOD, { ...b, site: { ...b.site, frontage_m: null } })).toMatchObject({ ok: false });
  });
  it("is read back with its day and who recorded it, and survives other changes to the same record", () => {
    const x = saved(GOOD);
    expect(readLotEvidence(x)).toMatchObject({ current: true, text: "Pre-DA advice from the council, 2 Jan 2027: Council has no objection to two lots this size", evidence: { by: "u1" } });
    const again = { ...x, site: { ...x.site, field_meta: writeFieldMeta(readFieldMeta(x.site.field_meta)) } };
    expect(readLotEvidence(again)).toEqual(readLotEvidence(x));
  });
  it("is for these lots only", () => {
    const x = saved(GOOD);
    expect(readLotEvidence({ ...x, site: { ...x.site, frontage_m: Number(x.site.frontage_m) * 0.8 } })!.current).toBe(false);
    expect(readLotEvidence({ ...x, site: { ...x.site, site_area_m2: Number(x.site.site_area_m2) * 1.005 } })!.current).toBe(true);
  });
  it("keeps no contact details, changes no engine request and adds nothing to resolve", () => {
    const x = saved({ ...GOOD, note: "Lots are fine, call Mr Sam Lee on 0412 345 678" });
    expect(readLotEvidence(x)!.evidence.note).toBe("Lots are fine, call [removed] on [removed]");
    expect(buildEngineRequest(x)).toEqual(buildEngineRequest(b));
    expect(toResolve(x, null).items).toEqual(toResolve(b, null).items);
  });
  it("comes off, leaving the other checks' sources", () => {
    const off = plan(null, saved(GOOD));
    expect(off.ok && readFieldMeta(off.bundle.site.field_meta).checks[LOT_EVIDENCE_ITEM]).toBeUndefined();
  });
});
