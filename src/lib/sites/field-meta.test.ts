import { describe, expect, it } from "vitest";
import { readFieldMeta, unconfirmedMeta, writeFieldMeta } from "./field-meta";

describe("field_meta", () => {
  it("reads entries, treating a missing flag as confirmed and dropping non-http links", () => {
    const m = readFieldMeta({
      zone: { source: "Portal", sourceUrl: "https://x", accepted: false, runId: "r", at: "t" },
      council: { source: "Portal", sourceUrl: "javascript:alert(1)" },
      bogus: { source: "x" },
      checks: { "Flood planning area": { source: "Portal", accepted: false } },
    });
    expect(m.fields.zone).toEqual({ source: "Portal", sourceUrl: "https://x", accepted: false, runId: "r", at: "t" });
    expect(m.fields.council).toEqual({ source: "Portal", sourceUrl: null, accepted: true, runId: null, at: null });
    expect(Object.keys(m.fields)).toEqual(["zone", "council"]);
    expect(m.checks["Flood planning area"].accepted).toBe(false);
  });
  it("is empty for anything that isn't an object", () => {
    expect(readFieldMeta(null)).toEqual({ fields: {}, checks: {} });
    expect(readFieldMeta([] as never)).toEqual({ fields: {}, checks: {} });
  });
  it("writes back without empty keys", () => {
    expect(writeFieldMeta({ fields: {}, checks: {} })).toEqual({});
    const e = { source: "s", sourceUrl: null, accepted: false, runId: null, at: null };
    expect(writeFieldMeta({ fields: { lotDp: e }, checks: { A: e } })).toEqual({ lotDp: e, checks: { A: e } });
  });
  it("lists unconfirmed fields", () => {
    expect(unconfirmedMeta({ field_meta: { zone: { accepted: false }, council: { accepted: true } } })).toEqual(["zone"]);
    expect(unconfirmedMeta({ field_meta: {} })).toEqual([]);
  });
});
