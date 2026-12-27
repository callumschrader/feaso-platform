/** D3 preview feedback: the price's floor area in the price input, floor areas beside the RLVs, and the app's answer beside a saved one. */
import { describe, expect, it, vi } from "vitest";
import { applyEdit } from "@/lib/sites/edit";
import { VIA_SEPP } from "@/lib/pathways/permission";
import type { Json, SiteBundle } from "@/lib/sites/types";

vi.mock("next/navigation", () => import("./test-nav"));
vi.mock("./actions", () => new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : async () => ({ ok: true })) }));

const { CASES, quickDone, siteFor } = await import("./test-gate-links");
const { pageHtml, stageOf } = await import("./test-pages");
const { appAnswerText } = await import("./permission-answer");

const CTX = { userId: "u1", at: "2026-12-27T00:00:00.000Z" };
const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const looked = async (pack: string) => quickDone(await siteFor(CASES.find((c) => c.pack === pack)!, "full", "looked up"));
const typed = (b: SiteBundle, gfa: number | null) => applyEdit(b, { price: { choice: "typed", price: 2_650_000, gfa, reason: "Agent" } }, CTX).bundle;

describe("the price's floor area", () => {
  it("is asked for beside the price on Quick and Sales, starting at the product's, Unconfirmed until accepted", async () => {
    const b = await looked("CB-Area2");
    for (const [gfa, shown] of [[null, "154"], [170, "170"]] as const) {
      for (const [page, id] of [["quick", "q-price-gfa"], ["full/sales", "price-gfa"]]) {
        const [editor] = pageHtml(typed(b, gfa), `/sites/${b.site.id}/${page}`);
        const row = editor.slice(editor.indexOf('data-testid="price-area"')).split("</div>")[0];
        expect(text(row)).toContain("for a home of about");
        expect(row).toMatch(new RegExp(`<input[^>]*id="${id}"[^>]*value="${shown}"`));
        expect(row).toContain(`data-confirmed="${gfa !== null}"`);
        expect(row.includes("Unconfirmed")).toBe(gfa === null);
      }
    }
  });
  it("isn't asked for without a typed price", async () => {
    const b = await looked("CB-Area2");
    const none = { ...b, scenario: { ...b.scenario!, inputs: { ...(b.scenario!.inputs as object), priceOverride: 0 } as Json } };
    expect(pageHtml(none, `/sites/${b.site.id}/quick`)[0]).not.toContain('data-testid="price-area"');
  });
});

describe("the options table", () => {
  it("shows each option's total and per-dwelling floor area beside its RLV, in ranking order, the biggest marked", async () => {
    const b = typed(await looked("IW"), null);
    const ev = stageOf(b).evaluation;
    if (ev?.state !== "evaluated") throw new Error("not evaluated");
    const [html] = pageHtml(b, `/sites/${b.site.id}/full/pathway`);
    const rows = [...html.matchAll(/<tr[^>]*data-compare="([^"]+)"[\s\S]*?<\/tr>/g)];
    expect(ev.ranking.length).toBeGreaterThan(1);
    expect(rows.map((r) => r[1]).slice(0, ev.ranking.length)).toEqual(ev.ranking);
    const total = (k: string) => ev.options.find((o) => o.key === k)!.gfa.reduce((x, y) => x + y, 0);
    for (const k of ev.ranking) {
      const row = text(rows.find((r) => r[1] === k)![0]);
      expect(row).toContain(`${(Math.round(total(k) * 10) / 10).toLocaleString("en-AU")} m²`);
      expect(row).toMatch(/~\$[\d.]+[km]/);
    }
    const passing = ev.options.filter((o) => ["go", "marginal"].includes(o.state)).map((o) => o.key);
    const most = Math.max(...passing.map(total));
    expect(rows.filter((r) => r[0].includes("data-largest")).map((r) => r[1]).sort()).toEqual(passing.filter((k) => total(k) >= most - 0.05).sort());
  });
});

describe("the app's answer beside a saved one", () => {
  const saved = (b: SiteBundle, value: string, meta: object | null): SiteBundle => ({ ...b, site: { ...b.site, permissibility: value, field_meta: (meta ? { permissibility: meta } : {}) as Json } });
  it("agrees or differs with an answer from before D3 or an override, changing nothing", async () => {
    const b = await looked("IW");
    expect(appAnswerText(saved(b, "Permitted", null))).toBe("App: Permitted via s 166, unconfirmed – agrees");
    expect(appAnswerText(saved(b, "Prohibited", null))).toBe("App: Permitted via s 166, unconfirmed – differs");
    expect(appAnswerText(saved(await looked("CB-Area2"), "Permitted", null))).toBe("App: Permitted by the LEP – agrees");
    for (const path of ["quick", "full/site"]) for (const html of pageHtml(saved(b, "Prohibited", null), `/sites/${b.site.id}/${path}`)) expect(text(html)).toMatch(/Prohibited App: Permitted via s 166, unconfirmed – differs/);
  });
  it("says nothing beside its own answer, a blank one, or for someone who can't read the lookup", async () => {
    const b = await looked("IW");
    expect(appAnswerText(saved(b, "Permitted", { source: VIA_SEPP, sourceUrl: null, accepted: false, runId: null, at: null }))).toBeNull();
    expect(appAnswerText(saved(b, "Check", null))).toBeNull();
    expect(appAnswerText({ ...saved(b, "Permitted", null), planning: null })).toBeNull();
  });
});
