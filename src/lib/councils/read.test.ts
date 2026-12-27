import { describe, expect, it } from "vitest";
import { answerMessage } from "../research/test-claude.ts";
import type { ClaudeRequest } from "../research/call.ts";
import { PACKS } from "../rules/packs.ts";
import { COUNCIL_PROMPT, councilUserText } from "./prompt.ts";
import { councilRequest, councilWorstAud, readCouncil } from "./read.ts";
import { SLOTS, slotsFor, USES } from "./slots.ts";
import { LEP_ANSWER, LEP_READ } from "./test-answers.ts";
import { TEST_COUNCILS } from "./test-councils.ts";

const request = councilRequest(LEP_READ, "AAAA");

describe("the request", () => {
  it("sends the pages inline to Opus 5.6, with no tools", () => {
    expect(request).toMatchObject({ model: "claude-opus-5-6", output_config: { effort: "medium" } });
    expect(request).not.toHaveProperty("tools");
    expect((request.messages[0].content as unknown[])[0]).toMatchObject({ type: "document", source: { type: "base64", data: "AAAA" } });
  });
  it("asks only for what the document can hold", () => {
    expect(councilUserText(LEP_READ)).toMatch(/Land Use Table's answer/);
    expect(councilUserText(LEP_READ)).not.toMatch(/setback_front/);
    expect(councilUserText({ ...LEP_READ, type: "dcp" })).toMatch(/setback_front/);
    expect(slotsFor("contributions")).toEqual([]);
  });
  it("never carries a tested council's name or figures", () => {
    const all = [COUNCIL_PROMPT, ...(["lep", "dcp", "contributions"] as const).map((type) => councilUserText({ ...LEP_READ, type }))].join("\n").replace(/at most \d+ characters/g, "");
    expect(all).not.toMatch(/randwick|canterbury|bankstown|marrickville|inner west/i);
    // Every figure of two digits or more, and every decimal, in the packs being tested against.
    const figures = new Set(TEST_COUNCILS.flatMap((c) => JSON.stringify(PACKS.find((p) => p.id === c.pack)!.rules.map((r) => r.value)).match(/\d+\.\d+|\d{2,}/g) ?? []));
    // "10 or more" is the format's own example.
    expect([...figures].filter((f) => f !== "10" && new RegExp(`(?<![\\d.])${f.replace(".", "\\.")}(?![\\d.])`).test(all))).toEqual([]);
  });
  it("the worst case covers the read and one full repair", () => {
    // (2×60k + 24k)×$4 + 48k×$20 = US$1.536.
    expect(councilWorstAud(60_000, 1.55)).toBe(2.4);
  });
});

describe("the answer", () => {
  it("gets one repair for a bad shape", async () => {
    const sent: ClaudeRequest[] = [];
    const replies = [answerMessage({ rules: "none" }), answerMessage(LEP_ANSWER)];
    const r = await readCouncil(async (q) => (sent.push(q), replies[sent.length - 1]), request);
    expect(r).toMatchObject({ error: null, repair: "ok", answer: LEP_ANSWER });
    expect(JSON.stringify(sent[1].messages.at(-1))).toMatch(/must be a list/);
  });
});

it("each slot is named once, and information-only slots aren't tested", () => {
  expect(new Set(SLOTS.map((s) => s.key)).size).toBe(SLOTS.length);
  for (const s of SLOTS) {
    expect(!!s.topic).not.toBe(!!(s.measure || s.envelope));
    if (s.control) expect(s.measure).toBeTruthy();
  }
  expect(USES).toHaveLength(4);
});
