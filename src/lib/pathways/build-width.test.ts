import { describe, expect, it } from "vitest";
import { BUILD_WIDTH, buildWidthTest } from "./build-width.ts";

const sure = (value: number) => ({ value, confirmed: true });
const open = (value: number) => ({ value, confirmed: false });

describe("the app's practical width for each new lot", () => {
  it.each([
    [3.05, "fail"],
    [BUILD_WIDTH.min - 0.01, "fail"],
    [BUILD_WIDTH.min, "warning"],
    [BUILD_WIDTH.comfortable - 0.01, "warning"],
    [BUILD_WIDTH.comfortable, "pass"],
  ])("%s m: %s", (w, want) => {
    expect(buildWidthTest([sure(w)], null).result).toBe(want);
  });

  it("says it's the app's rule, and that it's too narrow", () => {
    const t = buildWidthTest([sure(3.05)], null);
    expect([t.clause, t.kind]).toEqual(["App rule, not a planning control", null]);
    expect(t.note).toMatch(/^Too narrow to build: each new lot needs at least 4 m/);
    expect(buildWidthTest([sure(4.5)], null).note).toMatch(/^Narrow to build/);
    expect(buildWidthTest([sure(6)], null).note).toBeNull();
  });

  it("Unconfirmed while the width is unconfirmed, flagged or missing", () => {
    expect(buildWidthTest([open(3)], null).result).toBe("unconfirmed");
    expect(buildWidthTest([sure(3)], "looks wrong").result).toBe("unconfirmed");
    expect(buildWidthTest([sure(8)], "looks wrong").result).toBe("unconfirmed");
    expect(buildWidthTest([{ value: null, confirmed: false }], null).result).toBe("unconfirmed");
  });

  it("a narrower map width opens it only when it would change the answer", () => {
    expect(buildWidthTest([sure(3.05), open(3.12)], null)).toMatchObject({ result: "fail", actual: 3.05 });
    expect(buildWidthTest([sure(6), open(5.5)], null).result).toBe("pass");
    expect(buildWidthTest([sure(4.1), open(3.9)], null)).toMatchObject({ result: "unconfirmed", actual: 3.9 });
  });
});
