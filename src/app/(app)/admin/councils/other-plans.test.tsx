import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { PlanLine } from "@/lib/councils/plans";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("./actions", () => ({ settlePlanAction: vi.fn(), closeGapAction: vi.fn() }));
const { ContributionsPlans } = await import("./[id]/other-plans");

const plan = (over: Partial<PlanLine> = {}): PlanLine => ({ documentId: null, title: "Harbour Plan 2020", role: "other", by: "app", why: "Named by another plan", evidence: [], missing: true, land: null, suburbs: ["Easton"], url: null, ...over });
const html = (plans: PlanLine[], props: object = {}) => renderToStaticMarkup(<ContributionsPlans draftId="d" plans={plans} charges={[]} carried={[]} {...props} />).replaceAll("<!-- -->", "");
const TICKED = /type="checkbox"[^>]*checked/;

it("asks how much of the suburbs a different plan covers, ticked until someone says all of them", () => {
  expect(html([plan()])).toMatch(TICKED);
  expect(html([plan()])).toContain("Land in Easton");
  expect(html([plan({ part: true })])).toContain("Only part of Easton");
  const all = html([plan({ part: false })]);
  expect(all).toContain("All of Easton");
  expect(all).not.toMatch(TICKED);
  expect(all).toContain("contribution is left out");
});
it("shows what each plan is, why and the quote, and lets a person change it", () => {
  const out = html([plan({ documentId: "x", missing: false, role: "not_applicable", why: "Superseded by the 2019 plan.", evidence: [{ text: '"This plan supersedes it"', document: "Plan 2019", page: 4 }] })]);
  for (const t of ["Not applicable to two dwellings", "Decided by the app", "Superseded by the 2019 plan.", "This plan supersedes it", "Plan 2019, page 4", "Use this plan in these rules"]) expect(out, t).toContain(t);
  expect(out).not.toContain("Back to the app");
  expect(html([plan({ by: "person" })])).toContain("Back to the app&#x27;s answer");
  // One that isn't uploaded can't be used until it is.
  expect(html([plan()])).not.toContain("Use this plan in these rules");
});
it("shows what the rules will charge, and the current pack's own plans", () => {
  const out = html([], { charges: [{ id: "levy", label: "Contribution, Old Town", perAdditionalDwelling: 20_000, status: "VERIFY", checked: "2026-12-29", note: "Dearest of 24 rates" }], carried: [{ title: "Kept Plan 2010", land: null, suburbs: ["Weston"], url: null }] });
  for (const t of ["What these rules will charge", "$20,000", "Unconfirmed", "Dearest of 24 rates", "From the current pack."]) expect(out, t).toContain(t);
});
