import { describe, expect, it } from "vitest";
import { limitFor, parseLimitAud, parseUserLimit } from "./limits";

describe("limits per person", () => {
  it("whole dollars, A$0 to A$1,000", () => {
    expect(["20", "A$1,000", "$0", " 5 "].map(parseLimitAud)).toEqual([20, 1000, 0, 5]);
    for (const bad of ["", "20.5", "-1", "1001", "x", null, 20]) expect(parseLimitAud(bad), String(bad)).toBeNull();
  });
  it("default, their own, or none", () => {
    expect(parseUserLimit("default", "")).toEqual({ ok: true, choice: "default" });
    expect(parseUserLimit("own", "35")).toEqual({ ok: true, choice: "set", aud: 35 });
    expect(parseUserLimit("none", "35")).toEqual({ ok: true, choice: "set", aud: null });
    expect(parseUserLimit("own", "").ok).toBe(false);
    expect(parseUserLimit("other", "1").ok).toBe(false);
  });
  it("an Analyst falls back to the default, an Admin to no limit; their own row wins, A$0 included", () => {
    const l = { analystDefault: 20, own: new Map<string, number | null>([["a", 0], ["b", null]]) };
    expect(limitFor(l, "x", "analyst")).toEqual({ choice: "default", aud: 20 });
    expect(limitFor(l, "x", "admin")).toEqual({ choice: "default", aud: null });
    expect(limitFor(l, "a", "admin")).toEqual({ choice: "own", aud: 0 });
    expect(limitFor(l, "b", "analyst")).toEqual({ choice: "none", aud: null });
  });
});
