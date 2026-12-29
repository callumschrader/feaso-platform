/** The new items of a published pack (D5d): every "Go to it" lands, and each gate holds only what can be fixed by then. */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { packById } from "@/lib/rules/packs";
import type { RulePack } from "@/lib/rules/types";
import { contributionsPlanOf } from "@/lib/sites/pathways";
import { withPacks } from "@/lib/sites/pack-impact";
import { CONTRIBUTIONS_PLAN_ITEM, MISSING_PLAN_ITEM } from "@/lib/sites/to-resolve";

vi.mock("next/navigation", () => import("./test-nav"));
vi.mock("./actions", () => new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : async () => ({ ok: true })) }));
vi.mock("./prior/actions", () => ({ previewPlanAction: vi.fn(), savePlanAction: vi.fn(), surveyAction: vi.fn() }));

const { CASES, siteFor } = await import("./test-gate-links");
const { landing, stageOf } = await import("./test-pages");
const { ContributionsPlan } = await import("./prior/contributions-plan");

const area = (name: string, part?: true) => ({ name, suburbs: ["Earlwood"], ...(part ? { part } : {}) });
const pack = (): RulePack => {
  const p = structuredClone(packById("CB-Area2")!);
  const levy = p.contributions[0];
  p.contributions = [{ ...levy, id: "levy", label: "Levy, Old Area", area: area("Old Area") }, { ...levy, id: "levy_2", label: "Levy, Centre", area: area("Centre", true) }];
  p.otherPlans = [{ title: "Harbour Plan 2020", land: "the harbour precinct", suburbs: ["Earlwood"], zones: ["E2"], url: "https://www.madeup.nsw.gov.au/plan.pdf" }];
  for (const r of p.rules) if (r.control === "minLot" && r.value.type === "number") r.value = { type: "number", value: 700 };
  return p;
};
const site = async (mode: "quick" | "full") => withPacks(await siteFor(CASES.find((c) => c.lookup === "earlwood" && !c.townhouses)!, mode, "looked up"), [pack()]);

describe.each(["quick", "full"] as const)("at %s", (mode) => {
  it("both new items are raised, and their links land", async () => {
    const b = await site(mode);
    const { resolve, gates } = stageOf(b);
    const lands = landing(b);
    const mine = resolve.items.filter((i) => i.id === CONTRIBUTIONS_PLAN_ITEM || i.id.startsWith("differences:pack:"));
    expect(mine.map((i) => i.id).sort()).toEqual(["differences:pack:minLot", CONTRIBUTIONS_PLAN_ITEM].sort());
    for (const i of mine) expect([i.id, lands(i.href)]).toEqual([i.id, null]);
    for (const k of ["quick", "full"] as const) expect(gates[k].items.flatMap((i) => i.items.map((x) => x.id))).not.toContain(CONTRIBUTIONS_PLAN_ITEM);
  });
});

it.each(["quick", "full"] as const)("at %s, a plan the rules expect but don't hold lands too, and holds neither gate", async (mode) => {
  const p = { ...pack(), otherPlans: [{ title: "Harbour Plan 2020", land: null, suburbs: ["Earlwood"], url: null, missing: true as const }] };
  const b = withPacks(await siteFor(CASES.find((c) => c.lookup === "earlwood" && !c.townhouses)!, mode, "looked up"), [p]);
  const { resolve, gates } = stageOf(b);
  const item = resolve.items.find((i) => i.id === MISSING_PLAN_ITEM)!;
  expect(landing(b)(item.href)).toBeNull();
  for (const k of ["quick", "full"] as const) expect(gates[k].items.flatMap((i) => i.items.map((x) => x.id))).not.toContain(MISSING_PLAN_ITEM);
  const html = renderToStaticMarkup(<ContributionsPlan siteId="s" token="t" today="2026-12-29" view={contributionsPlanOf(b)!} source={null} editable />);
  expect(html).toContain("not uploaded");
  expect(html).toContain("contributions are unconfirmed");
});

it("the Contributions section says what's open, names the plan not in the pack with its link, and gives the choice only to editors", async () => {
  const view = contributionsPlanOf(await site("full"))!;
  const html = (editable: boolean) => renderToStaticMarkup(<ContributionsPlan siteId="s" token="t" today="2026-12-29" view={view} source={null} editable={editable} />);
  for (const t of ['data-open="true"', "Until then the dearer one is used", "different plan, not in this pack", "Only land zoned E2, so not this site", "https://www.madeup.nsw.gov.au/plan.pdf", "Choose the plan"]) expect(html(true), t).toContain(t);
  expect(html(false)).not.toContain("Choose the plan");
});
