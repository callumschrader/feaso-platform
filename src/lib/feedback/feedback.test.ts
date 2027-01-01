import { describe, expect, it } from "vitest";
import { browserOf, MAX_SCREENSHOT_BYTES, pageOf, parseDecision, parseFeedback, parseFilters, screenOf, screenshotProblem, siteIdOf, sourceHref, stepOf, sydneyDayStart } from "./feedback";
import { parseSupportEmail } from "./support";

const ID = "0a1b2c3d-0000-4000-8000-00000000abcd";

describe("what is captured", () => {
  it("the path and anchor, never the query string", () => {
    expect(pageOf(`/sites/${ID}/full/costs?tab=x&q=12+Smith+St#cost-purchase`)).toBe(`/sites/${ID}/full/costs#cost-purchase`);
    expect(pageOf("/?q=someone")).toBe("/");
    expect(pageOf("/a#b?c=d")).toBe("/a#b");
    expect(pageOf(undefined)).toBe("/");
    expect(pageOf(`/${"a".repeat(500)}`).length).toBe(300);
  });
  it("never a link out of the app", () => {
    for (const bad of ["//evil.example", "/\\evil.example", "https://evil.example/x", "javascript:alert(1)"]) expect(sourceHref({ page: bad, site_id: null })).toBe("/");
  });
  it("the site from the path", () => {
    expect(siteIdOf(`/sites/${ID}`)).toBe(ID);
    expect(siteIdOf(`/sites/${ID}#to-resolve`)).toBe(ID);
    expect(siteIdOf("/sites/new")).toBeNull();
    expect(siteIdOf(`/admin/councils/${ID}`)).toBeNull();
  });
  it("the step in words", () => {
    const s = `/sites/${ID}`;
    expect(["/", "/sites/new", s, `${s}/quick`, `${s}/full/costs#x`, `${s}/prior`, `${s}/prior/${ID}`, `${s}/research`, "/admin/spend", "/precedents", "/auth/set-password", "/account"].map(stepOf)).toEqual([
      "Sites list", "New site", "Overview", "Quick screen", "Costs", "Prior to offer", "Document review", "Research", "Admin: Spend", "Precedents", "Password", "Account settings",
    ]);
  });
  it("the browser's name and system only", () => {
    const win = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
    expect(browserOf(win)).toBe("Chrome 143, Windows");
    expect(browserOf(`${win} Edg/143.0.0.0`)).toBe("Edge 143, Windows");
    expect(browserOf("Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1")).toBe("Safari 19, iOS");
    expect(browserOf("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Safari/605.1.15")).toBe("Safari 19, macOS");
    expect(browserOf("Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0")).toBe("Firefox 140, Linux");
    expect(browserOf("")).toBe("Unknown browser");
  });
});

describe("checks", () => {
  const good = { type: "bug", importance: "blocks", description: " It broke ", page: `/sites/${ID}/quick?x=1`, version: "abc1234 · engine 1.2.0", screen: screenOf({ width: 1920, height: 1080, innerWidth: 1280, innerHeight: 720.4 }) };
  it("accepts a full form and works out the site and step", () => {
    expect(parseFeedback(good)).toEqual({ ok: true, value: { type: "bug", importance: "blocks", description: "It broke", page: `/sites/${ID}/quick`, step: "Quick screen", siteId: ID, version: good.version, screen: "Screen 1920 × 1080, window 1280 × 720" } });
  });
  it("needs a type, importance and description; an odd version or screen is dropped", () => {
    for (const bad of [{ type: "x" }, { importance: undefined }, { description: "   " }, { description: "a".repeat(4001) }]) expect(parseFeedback({ ...good, ...bad }).ok).toBe(false);
    expect(parseFeedback(null).ok).toBe(false);
    expect(parseFeedback({ ...good, version: "<b>", screen: "my name" })).toMatchObject({ ok: true, value: { version: null, screen: null } });
  });
  it("screenshots: PNG or JPG up to 5 MB", () => {
    expect(screenshotProblem("image/png", MAX_SCREENSHOT_BYTES)).toBeNull();
    expect(screenshotProblem("image/jpeg", 1)).toBeNull();
    for (const [m, n] of [["image/png", MAX_SCREENSHOT_BYTES + 1], ["image/png", 0], ["image/gif", 10], ["application/pdf", 10]] as const) expect(screenshotProblem(m, n)).not.toBeNull();
  });
  it("an Admin's answer: a blank reply is none", () => {
    expect(parseDecision({ status: "done", reply: "  " })).toEqual({ ok: true, status: "done", reply: null });
    expect(parseDecision({ status: "nope", reply: "" }).ok).toBe(false);
  });
});

describe("links and filters", () => {
  it("no link once the site is gone; other pages keep theirs", () => {
    expect(sourceHref({ page: `/sites/${ID}/quick`, site_id: ID })).toBe(`/sites/${ID}/quick`);
    expect(sourceHref({ page: `/sites/${ID}/quick`, site_id: null })).toBeNull();
    expect(sourceHref({ page: "/precedents", site_id: null })).toBe("/precedents");
  });
  it("unknown filters mean all", () => {
    expect(parseFilters({ status: "new", type: ["idea", "bug"], importance: "x", user: ID, from: "2026-12-01", to: "2026-02-31" })).toEqual({ status: "new", type: "idea", importance: null, user: ID, from: "2026-12-01", to: null });
  });
  it("days start at midnight in Sydney, on daylight saving's changeover too", () => {
    expect(sydneyDayStart("2026-12-30")).toBe("2026-12-29T13:00:00.000Z");
    expect(sydneyDayStart("2026-07-01")).toBe("2026-06-30T14:00:00.000Z");
    expect(sydneyDayStart("2026-10-04")).toBe("2026-10-03T14:00:00.000Z"); // clocks go forward at 2 am
    expect(sydneyDayStart("2026-10-04", 1)).toBe("2026-10-04T13:00:00.000Z");
    expect(sydneyDayStart("2026-12-31", 1)).toBe("2026-12-31T13:00:00.000Z");
  });
});

describe("the contact on the sign-in pages", () => {
  it("one address, or blank for none", () => {
    expect(parseSupportEmail(" help@example.com ")).toEqual({ ok: true, value: "help@example.com" });
    for (const none of ["", "   ", null]) expect(parseSupportEmail(none)).toEqual({ ok: true, value: null });
    for (const bad of ["help", "a@b", "a@b.com, c@d.com", "a@b.com?subject=x", "<a@b.com>"]) expect(parseSupportEmail(bad).ok, bad).toBe(false);
  });
});
