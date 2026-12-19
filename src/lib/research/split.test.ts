import { describe, expect, it } from "vitest";
import type { ClaudeRequest } from "./call.ts";
import { mergeAnswers, runResearchCalls } from "./split.ts";
import { answerMessage, replayClaude } from "./test-claude.ts";

const input = { address: "43 Prince Edward Ave, Earlwood", devType: "duplex" as const, today: "2026-12-19", planning: null };
const planningAnswer = { listing: null, controls: { zone: null }, lmr: { likelyInside: null, confidence: "low", note: "" }, dcp: [], constraints: [], summary: "Site.", gaps: ["s10.7"], sources: [{ title: "LEP", url: "https://a.example/lep" }], sales: [{ address: "ignored" }] };
const salesAnswer = { sales: [{ address: "37B Earlwood Ave" }], context: [], nearMisses: [{ address: "40 X St" }], summary: "Sales.", gaps: ["Agent appraisal"], sources: [{ title: "Agent", url: "https://a.example/s" }], controls: { zone: "ignored" } };

describe("mergeAnswers", () => {
  it("takes each call's own keys, joins gaps and sources, and puts the summaries one after the other", () => {
    const m = mergeAnswers(planningAnswer, salesAnswer)!;
    expect(m.controls).toEqual({ zone: null });
    expect(m.sales).toEqual([{ address: "37B Earlwood Ave" }]);
    expect(m.nearMisses).toEqual([{ address: "40 X St" }]);
    expect(m.summary).toBe("Site.\n\nSales.");
    expect(m.gaps).toEqual(["s10.7", "Agent appraisal"]);
    expect(m.sources).toHaveLength(2);
  });

  it("one answer alone still merges; none gives null", () => {
    expect(mergeAnswers(null, salesAnswer)).toMatchObject({ sales: [{ address: "37B Earlwood Ave" }], summary: "Sales." });
    expect(mergeAnswers(planningAnswer, null)).not.toHaveProperty("sales");
    expect(mergeAnswers(null, "x")).toBeNull();
  });
});

describe("runResearchCalls", () => {
  it("runs both calls, each within half the limit, and adds their usage", async () => {
    const claude = replayClaude({ planning: [answerMessage(planningAnswer)], sales: [answerMessage(salesAnswer)] });
    const r = await runResearchCalls(claude, input, undefined, 7.74);
    expect(claude.requests).toHaveLength(2);
    expect(r.issues).toEqual([]);
    expect(r.answer).toMatchObject({ summary: "Site.\n\nSales." });
    expect(r.usage.byModel[0].inputTokens).toBe(2000);
    expect([r.planning.called, r.sales.called]).toEqual([true, true]);
    expect(r.model).toBe("claude-opus-5-5");
  });

  it("one call failing leaves the other's answer and says which failed", async () => {
    const fn = replayClaude({ planning: [answerMessage(planningAnswer)], sales: [] });
    const r = await runResearchCalls(fn, input, undefined, 7.74);
    expect(r.sales.error).toMatch(/no more recorded responses/);
    expect(r.issues).toEqual([expect.stringMatching(/^The sales research didn't finish: /)]);
    expect(r.answer).toMatchObject({ controls: { zone: null } });
    expect(r.answer).not.toHaveProperty("sales");
    expect(r.usage.byModel[0].inputTokens).toBe(1000);
  });

  it("an unusable answer from both gives no answer, with both issues", async () => {
    const bad = (req: ClaudeRequest) => {
      void req;
      return Promise.resolve(answerMessage("not json"));
    };
    const r = await runResearchCalls(bad, input, undefined, 7.74);
    expect(r.answer).toBeNull();
    expect(r.issues).toHaveLength(2);
  });
});
