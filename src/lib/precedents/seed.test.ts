import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { planSeed } from "./seed.ts";

const file = JSON.parse(readFileSync(new URL("../../../docs/research/precedents/seed.json", import.meta.url), "utf8"));

describe("precedent seed", () => {
  it("the seed file is valid: nine precedents, each with a street", () => {
    const plan = planSeed(file, []);
    expect(plan.issues).toEqual([]);
    expect(plan.insert).toHaveLength(9);
    expect(plan.insert.map((p) => p.street_key)).toContain("NEVILLE STREET|MARRICKVILLE");
    // Figures as the notes give them.
    expect(plan.insert.find((p) => p.da_number === "DA/2025/0378")).toMatchObject({ site_area_m2: 551.3, frontage_m: 11.53, decided: "2025-11-21", approx: false });
    expect(plan.insert.find((p) => p.da_number === "DA/2024/0853")).toMatchObject({ approx: true });
  });

  it("skips DA numbers already on file (case ignored), so it can run again", () => {
    const plan = planSeed(file, ["da/2025/0378", "CD-730/2025"]);
    expect(plan.insert).toHaveLength(7);
    expect(plan.skip.map((s) => s.why)).toEqual(["already on file", "already on file"]);
  });

  it("refuses a file without a list, and repeats within the file", () => {
    expect(planSeed({}, []).issues).toEqual(["The seed file has no precedents list"]);
    const twice = planSeed({ precedents: [file.precedents[2], file.precedents[2]] }, []);
    expect(twice.insert).toHaveLength(1);
    expect(twice.skip[0].why).toBe("repeated in the file");
  });
});
