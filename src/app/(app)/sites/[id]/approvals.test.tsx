import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { planApproval } from "@/lib/sites/approvals";
import type { PathwayEvaluation } from "@/lib/pathways/types";
import { planLotEvidence } from "@/lib/sites/lot-evidence";
import { approvalsView } from "@/lib/sites/approvals-view";
import { benchmarkBundle } from "@/lib/sites/test-bundle";

vi.mock("next/navigation", () => import("./test-nav"));
vi.mock("./actions", () => new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : async () => ({ ok: true })) }));
const { Approvals } = await import("./approvals");

const show = (today: string, editable = true, b = benchmarkBundle(0)) => renderToStaticMarkup(<Approvals view={approvalsView(b, null, today)} siteId="s" token="t" today={today} editable={editable} />);

describe("Application and certificates", () => {
  it("says today's rules apply with nothing lodged, and that certificates open on 1 Feb 2027", () => {
    const html = show("2027-01-05");
    expect(html).toContain("today&#x27;s rules apply");
    expect(html).toContain("The council can grant these from 1 Feb 2027");
    expect(html).not.toContain("Record the council&#x27;s answer");
    expect(show("2027-02-01")).toContain("Record the council&#x27;s answer");
  });
  it("asks for evidence for the new lots only where it can settle them, and shows it once saved", () => {
    const held = { state: "evaluated", options: [{ key: "semi_torrens:DA", lotsOpen: { why: "x", fix: "record evidence for the lots" } }] } as unknown as PathwayEvaluation;
    const b = benchmarkBundle(0);
    const html = (x: typeof b, ev: PathwayEvaluation | null) => renderToStaticMarkup(<Approvals view={approvalsView(x, ev, "2027-01-05")} siteId="s" token="t" today="2027-01-05" editable />);
    expect(html(b, null)).not.toContain("Evidence for the new lots");
    expect(html(b, held)).toContain("Record evidence");
    const p = planLotEvidence(b, { kind: "pre_da", date: "2027-01-04", note: "The lots suit the street" }, { userId: "u", at: "2027-01-05T02:00:00Z", today: "2027-01-05" });
    if (!p.ok) throw new Error(p.errors.join());
    expect(html(p.bundle, null)).toContain("Pre-DA advice from the council, 4 Jan 2027: The lots suit the street");
  });
  it("shows what's recorded, and no buttons to someone who can't edit", () => {
    const p = planApproval(benchmarkBundle(0), "lodgement", { application: "CDC", date: "2027-02-01", planned: true }, { userId: "u", at: "2027-01-05T02:00:00Z", today: "2027-01-05" });
    if (!p.ok) throw new Error(p.errors.join());
    const html = show("2027-01-05", false, p.bundle);
    expect(html).toContain("1 Feb 2027");
    expect(html).toContain("Planned lodgement");
    expect(html).toContain("Planned, not lodged: CDC on 1 Feb 2027");
    expect(html).not.toContain("Application lodged on");
    expect(html).not.toContain("<button");
  });
});
