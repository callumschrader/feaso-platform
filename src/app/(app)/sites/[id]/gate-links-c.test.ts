/** The gates and their links, one part of the cases in test-gate-links.ts. */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => import("./test-nav"));
vi.mock("./actions", () => new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : async () => ({ ok: true })) }));

const { CASES, gateLinkSuite } = await import("./test-gate-links");
gateLinkSuite(CASES.slice(6));

describe("the cases", () => {
  it("cover every council rule pack", () => {
    const dir = "src/lib/rules/packs";
    const councils = readdirSync(dir)
      .map((f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as { id: string; applies?: { lep?: string } })
      .filter((p) => p.applies?.lep)
      .map((p) => p.id);
    expect(councils.length).toBeGreaterThan(3);
    for (const id of councils) expect(CASES.map((c) => c.pack), `add a case for ${id} to test-gate-links.ts`).toContain(id);
  });
});
