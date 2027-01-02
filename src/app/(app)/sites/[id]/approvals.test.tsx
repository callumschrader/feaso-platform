import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { planApproval } from "@/lib/sites/approvals";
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
