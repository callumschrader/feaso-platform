import { describe, expect, it } from "vitest";
import { PACKS } from "../rules/packs.ts";
import { answerMessage } from "../research/test-claude.ts";
import type { ClaudeMessage } from "../research/transcript.ts";
import { FINDER_LIMITS, FINDER_PROMPT, finderRequest, findDocuments, holdsOf, printedDay, validateFinder } from "./finder.ts";
import { FINDER_ANSWER, FINDER_MESSAGE } from "./test-answers.ts";

const check = (answer: unknown, messages: ClaudeMessage[] = [FINDER_MESSAGE]) => validateFinder(answer, messages);

describe("the request", () => {
  const r = finderRequest("Madeup", "2026-12-28");
  it("sends the council's name and the date only, with capped tools", () => {
    expect(r.messages[0].content).toMatch(/^NSW council: Madeup\nToday's date: 2026-12-28/);
    expect(r.tools).toMatchObject([{ name: "web_search", max_uses: FINDER_LIMITS.searches }, { name: "web_fetch", max_uses: FINDER_LIMITS.fetches, blocked_domains: expect.arrayContaining(["legislation.nsw.gov.au"]) }]);
    // Its link comes from the search results, so searching it isn't blocked.
    expect((r.tools as object[])[0]).not.toHaveProperty("blocked_domains");
  });
  it("names no real council", () => expect(FINDER_PROMPT).not.toMatch(/randwick|canterbury|bankstown|marrickville|inner west/i));
});

describe("the checklist", () => {
  it("keeps what the search saw, in order, and says what's missing and what's being replaced", () => {
    const { result, issues } = check(FINDER_ANSWER);
    expect(result.documents.map((d) => [d.need, d.url])).toEqual([
      ["lep", "https://legislation.nsw.gov.au/view/html/inforce/current/epi-2020-9999"],
      ["dcp", "https://www.madeup.nsw.gov.au/dcp"],
      ["residential", "https://www.madeup.nsw.gov.au/files/dcp-c1.pdf"],
      ["parking", null],
    ]);
    expect(result.missing).toEqual(["landscaping", "contributions"]);
    expect(result.replacing).toMatchObject([{ status: "Adopted, not yet in force", date: "1 March 2027", sourceUrl: "https://www.madeup.nsw.gov.au/dcp" }]);
    // The parking link was never seen: dropped and said, never shown.
    expect(issues.join()).toMatch(/C2 Parking.*left out, as the search never saw it/);
    expect(result.documents[3].note).toMatch(/No link found/);
  });
  it("a long list of sections, or what is happening to a plan, isn't cut short", () => {
    const sections = Array.from({ length: 12 }, (_, i) => `3.5.${i + 1} A heading about parking and access`).join("; ");
    const status = "Exhibition closed; listed for one committee and then a council meeting; the outcome was not found, so check with the council before relying on the current PDF";
    const { result } = check({ documents: [{ need: "parking", title: "Madeup DCP", sections }], replacing: [{ what: "Madeup DCP", status }] });
    expect([result.documents[0].sections, result.replacing[0].status]).toEqual([sections, status]);
  });
  it("an LEP link anywhere but the legislation site is left out, and a private site is pointed out", () => {
    const { result } = check({ documents: [{ need: "lep", title: "Madeup LEP 2020", url: "https://www.madeup.nsw.gov.au/dcp" }, { need: "dcp", title: "Madeup DCP", url: "https://planner.example.com/dcp" }], replacing: [] });
    expect(result.documents[0].url).toBeNull();
    expect(result.documents[1].note).toMatch(/Not a government website/);
  });
});

it("a bad shape gets one repair, and the search stops at its limit", async () => {
  const replies = [answerMessage({ documents: "none" }), answerMessage(FINDER_ANSWER)];
  expect(await findDocuments(async () => replies.shift()!, "Madeup", "2026-12-28")).toMatchObject({ error: null, repair: "ok" });
  let sent = 0;
  const dear = { ...answerMessage(""), stop_reason: "pause_turn", usage: { input_tokens: 400_000, output_tokens: 0 } };
  expect(await findDocuments(async () => (sent++, dear), "Madeup", "2026-12-28")).toMatchObject({ answer: null, error: expect.stringMatching(/spending limit/) });
  expect(sent).toBe(1);
});

describe("Check for updates (D5d)", () => {
  const PAGE = "https://www.madeup.nsw.gov.au/dcp";
  const HOLDS = { checked: "2026-12-19", lep: ["Madeup LEP 2020"], dcp: ["Madeup DCP 2021"], contributions: ["s7.12 levy: Plan 2024"] };
  const run = (updates: unknown) => validateFinder({ ...FINDER_ANSWER, updates }, [FINDER_MESSAGE], { holds: HOLDS, today: "2027-12-29" }).result.updates!;
  const dcp = (over: object) => run([{ kind: "dcp", status: "newer", title: "Madeup DCP 2027", date: "1 March 2027", url: PAGE, note: null, ...over }]).find((u) => u.kind === "dcp")!;
  it("sends the documents' titles and the day they were read, and nothing else of the pack", () => {
    const r = finderRequest("Madeup", "2027-12-29", HOLDS);
    expect(r.messages[0].content).toMatch(/read on 2026-12-19 from:\n- lep: Madeup LEP 2020\n- dcp: Madeup DCP 2021\n- contributions: s7\.12 levy: Plan 2024/);
    expect(JSON.stringify(r.system)).toMatch(/Never guess/);
    expect(JSON.stringify(finderRequest("Madeup", "2027-12-29").system)).not.toMatch(/"updates\\*"/);
  });
  it("takes only titles from a pack: no address from a note", () => {
    for (const p of PACKS.filter((x) => x.kind === "council")) {
      const h = holdsOf(p);
      expect(h.lep, p.id).toEqual([p.applies!.lep]);
      expect(h.dcp.length, p.id).toBeGreaterThan(0);
      expect(JSON.stringify(h), p.id).not.toMatch(/\d+ \w+ (St|Street|Ave|Avenue|Rd|Road)\b/);
    }
  });
  it("newer needs a government page the search saw and a full date since the rules were read", () => {
    expect(dcp({})).toMatchObject({ state: "newer", url: PAGE });
    expect(dcp({ date: "1 March 2028" }).state).toBe("coming");
    for (const over of [{ url: null }, { url: "https://planner.example.com/dcp" }, { url: "https://www.madeup.nsw.gov.au/guessed" }, { date: null }, { date: "2027" }, { date: "1 May 2026" }, { title: "" }]) expect(dcp(over).state, JSON.stringify(over)).toBe("unsure");
  });
  it("still in force needs a page too, and a kind not answered is unsure", () => {
    expect(dcp({ status: "same" }).state).toBe("same");
    expect(dcp({ status: "same", url: null }).state).toBe("unsure");
    expect(run([]).map((u) => [u.kind, u.state])).toEqual([["lep", "unsure"], ["dcp", "unsure"], ["contributions", "unsure"]]);
    expect(run("no")).toHaveLength(3);
    expect(dcp({ status: "whatever" }).state).toBe("unsure");
  });
  it("reads a printed date only when there's one full one", () => {
    expect(["1 May 2026", "2026-05-01", "Commenced 1st March 2027.", "May 2026", "1 May 2026 to 3 June 2026", null].map(printedDay)).toEqual(["2026-05-01", "2026-05-01", "2027-03-01", null, null, null]);
  });
  it("without a check, nothing about updates is kept", () => expect(check(FINDER_ANSWER).result).not.toHaveProperty("updates"));
});
