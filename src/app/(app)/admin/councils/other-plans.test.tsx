import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("./actions", () => ({ settlePlanAction: vi.fn(), closeGapAction: vi.fn() }));
const { OtherPlans } = await import("./[id]/other-plans");

const plan = { title: "Harbour Plan 2020", land: null, suburbs: ["Easton"], url: null };
const html = (props: object) => renderToStaticMarkup(<OtherPlans draftId="d" open={[]} kept={[]} dropped={[]} {...props} />);
const TICKED = /type="checkbox"[^>]*checked/;

it("asks how much of the suburbs an excluded plan covers, ticked until someone says all of them", () => {
  expect(html({ open: [{ title: plan.title, why: "named by the plan", url: null }] })).toMatch(TICKED);
  expect(html({ kept: [plan] })).toMatch(TICKED);
  expect(html({ kept: [plan] })).toContain("Land in Easton");
  expect(html({ kept: [{ ...plan, part: true }] })).toContain("Only part of Easton");
  const all = html({ kept: [{ ...plan, part: false }] });
  expect(all).toContain("All of Easton");
  expect(all).not.toMatch(TICKED);
  expect(all).toContain("contribution is left out");
});
