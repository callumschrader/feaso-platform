/** The tabs, the "Run research" banner and the Research tab's button, rendered on the server as the app does. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ResearchState } from "@/lib/sites/research-state";
import { benchmarkBundle } from "@/lib/sites/test-bundle";

vi.mock("next/navigation", () => import("./test-nav"));
vi.mock("./actions", () => new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : async () => ({ ok: true })) }));

const { ResearchBanner } = await import("./research-banner");
const { SiteTabs } = await import("./site-tabs");
const { LiveStage } = await import("./live-stage");
const { pageHtml, stageOf } = await import("./test-pages");

const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();
const base: ResearchState = { badge: "not-run", show: "banner", canRun: true, lastAt: null, hasResults: false, imported: false, running: null, failed: null, reasons: [], waived: false };
const ran: ResearchState = { ...base, badge: "done", show: "line", hasResults: true, lastAt: "2027-01-01T22:00:00Z" };
const OK = { message: null, blocked: false, isAdmin: false };
const show = (state: ResearchState, over: Partial<Parameters<typeof ResearchBanner>[0]> = {}) => renderToStaticMarkup(<ResearchBanner siteId="s" state={state} onResearch={false} available hasAddress spend={OK} {...over} />);
const disabled = (html: string) => /<button[^>]*disabled=""[^>]*data-testid="banner-run"/.test(html);

describe("the banner", () => {
  it("says what it does and about what it costs, with the button ready", () => {
    const html = show(base);
    expect(text(html)).toContain("Takes a few minutes; usually costs about A$3.");
    expect(html).not.toContain("A$12");
    expect(disabled(html)).toBe(false);
  });
  it("near the limit: says so and still runs; at it: greyed out. An Analyst sees no link to Spend", () => {
    const near = show(base, { spend: { ...OK, message: "You're near your monthly research limit." } });
    expect(text(near)).toContain("near your monthly research limit");
    expect(disabled(near)).toBe(false);
    expect(near).not.toContain("/admin/spend");
    expect(disabled(show(base, { spend: { message: "x", blocked: true, isAdmin: true } }))).toBe(true);
    expect(show(base, { spend: { message: "x", blocked: true, isAdmin: true } })).toContain("/admin/spend");
  });
  it("waits while the budget is checked, without an address, and where it isn't set up", () => {
    for (const over of [{ spend: null }, { hasAddress: false }, { available: false }]) expect(disabled(show(base, over))).toBe(true);
  });
  it("says when the last try failed", () => {
    expect(text(show({ ...base, failed: { at: "2027-01-01T22:00:00Z", error: "Research budget used." } }))).toContain("The last try on 2 Jan 2027 didn't finish: Research budget used.");
  });
});

describe("the line", () => {
  it("is one line with the date (Sydney) and a link to the button, never a button of its own", () => {
    const html = show(ran);
    expect(text(html)).toBe("Research run on 2 Jan 2027 · Re-run");
    expect(html).toContain('href="/sites/s/research#run-research"');
    expect(html).not.toContain("<button");
  });
  it("has no Re-run for someone who can't; says why one is suggested to someone who can", () => {
    expect(text(show({ ...ran, canRun: false }))).toBe("Research run on 2 Jan 2027");
    expect(text(show({ ...ran, badge: "rerun", reasons: ["it's over 3 months old"] }))).toContain("Suggested: it's over 3 months old.");
  });
  it("covers imported, waived, and nothing at all", () => {
    expect(text(show({ ...ran, imported: true }))).toBe("Researched on 2 Jan 2027 (old tool) · Re-run");
    expect(text(show({ ...base, show: "line", waived: true }))).toBe("Research waived · Run research");
    expect(show({ ...base, show: "none" })).toBe("");
  });
  it("running: asks for changes to be saved first, and never shows the banner", () => {
    const html = show({ ...ran, running: { runId: "r", steps: { planning: { status: "running" }, claude: { status: "waiting" }, sales: { status: "waiting" } } } });
    expect(text(html)).toContain("Research is running");
    expect(text(html)).toContain("Save any changes here before it finishes");
  });
});

describe("the tabs", () => {
  const b = benchmarkBundle(1, { site: { frontage_accepted: false } });
  const stage = stageOf(b);
  const tabs = (current: "overview" | "research" | "full", research: ResearchState["badge"] | null, resolve = stage.resolve) =>
    renderToStaticMarkup(
      <LiveStage resolve={resolve} gates={stage.gates}>
        <SiteTabs siteId="s" current={current} research={research} />
      </LiveStage>,
    );
  it("marks the one that's open, and neither on a stage's page", () => {
    expect(tabs("overview", "done")).toMatch(/aria-current="page"[^>]*href="\/sites\/s"/);
    expect(tabs("research", "done")).toMatch(/aria-current="page"[^>]*href="\/sites\/s\/research"/);
    expect(tabs("full", "done")).not.toContain("aria-current");
    expect(tabs("full", "done")).not.toContain("tab-intro");
  });
  it("the Overview badge is the To resolve count; a tick for none", () => {
    expect(stage.resolve.count).toBeGreaterThan(0);
    expect(tabs("overview", "done")).toContain(`data-count="${stage.resolve.count}"`);
    expect(text(tabs("overview", null, { count: 0, items: [], checkLater: [], groups: [] }))).toContain("Nothing to resolve");
  });
  it("the Research badge in words; no Research tab for a Viewer", () => {
    for (const [k, words] of [["not-run", "Not run"], ["running", "Running"], ["done", "Done"], ["rerun", "Re-run suggested"]] as const) expect(text(tabs("overview", k))).toContain(words);
    expect(tabs("overview", null)).not.toContain("/research");
  });
});

describe("the Research tab", () => {
  const at = (b: ReturnType<typeof benchmarkBundle>) => pageHtml(b, `/sites/${b.site.id}/research`);
  it("has a plain early button at the Quick screen and a prominent one from Full feasibility; readers have none", () => {
    const [early, reader] = at(benchmarkBundle(1, { site: { status: "screening" } }));
    expect(text(early)).toContain("Run research early");
    for (const html of [early, reader]) expect(html).toContain('id="run-research"');
    expect(reader).not.toContain('data-testid="run-research"');
    const [full] = at(benchmarkBundle(1));
    expect(full).toMatch(/class="[^"]*bg-olive[^"]*"[^>]*data-testid="run-research"/);
    expect(text(full)).not.toContain("early");
  });
  it("a failed re-run keeps the last good research, and says what it is", () => {
    const AT = "2026-12-20T03:00:00.000Z";
    const steps = { planning: { status: "done" }, claude: { status: "done" }, sales_research: { status: "done" }, sales: { status: "done" } };
    const researchRun = { id: "r1", status: "ok", started_at: AT, finished_at: AT, error: null, steps, step_claude: { output: { summary: "Three new duplexes sold nearby." } }, step_sales: {}, proposals: [], inputs: {}, updated_at: AT };
    const b = { ...benchmarkBundle(1), researchRun, researchTry: { id: "r2", status: "failed", started_at: AT, finished_at: "2026-12-21T03:00:00.000Z", error: "overloaded", steps } };
    for (const html of at(b)) {
      expect(text(html)).toContain("Three new duplexes sold nearby.");
      expect(text(html)).toContain("The last try on 21 Dec 2026 didn't finish: overloaded. What's below is from the run on 20 Dec 2026.");
    }
    const [running] = at({ ...b, researchTry: { ...b.researchTry, status: "running", finished_at: null as never } });
    expect(text(running)).toContain("Three new duplexes sold nearby.");
    expect(text(running)).toContain("Researching…");
  });
});

it("every page with the banner gives a run its five minutes", () => {
  for (const p of ["page.tsx", "quick/page.tsx", "full/[step]/page.tsx", "prior/page.tsx", "research/page.tsx"]) expect(readFileSync(join(process.cwd(), "src/app/(app)/sites/[id]", p), "utf8"), p).toContain("export const maxDuration = 300;");
});
