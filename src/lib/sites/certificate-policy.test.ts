import { PACKS } from "../rules/packs";
import { describe, expect, it } from "vitest";
import { CERTIFICATE_ANSWER } from "../documents/test-documents";
import { validateDocument } from "../documents/validate";
import { interpret } from "../planning/interpret";
import { lookUpPlanning, type PlanningLookup } from "../planning/lookup";
import { FIXTURES, replayFetch } from "../planning/test-fetch";
import { mapAnswer, notCleared, POLICY_TOPICS } from "./certificate-policy";
import { planApply, reviewOf, startingDecisions } from "./document-review";
import { readCertificate, writeFacts } from "./facts";
import { pathwayInputs } from "./pathways";
import { planFill, planningProposals } from "./proposals";
import { evaluateSite } from "./results";
import { benchmarkBundle } from "./test-bundle";
import { toResolve } from "./to-resolve";
import type { Json, PlanningRunRow, SiteBundle } from "./types";

const AT = "2026-12-27T02:00:00.000Z";
const ACID = POLICY_TOPICS.acidSulfate.item;
const NOISE = POLICY_TOPICS.aircraftNoise.item;
type Status = "found" | "not found" | "failed";

/** The Earlwood lookup with the two layers answering as given. */
async function siteWith(acid: Status | null, noise: Status = "not found"): Promise<{ bundle: SiteBundle; lookup: PlanningLookup }> {
  const l = await lookUpPlanning(replayFetch(["earlwood"]), FIXTURES.earlwood.address, { now: new Date(AT), backoffMs: 0, attempts: 1 });
  const lookup = {
    ...l,
    layers: l.layers.map((x) =>
      x.key === "acidSulfate" ? { ...x, status: acid ?? x.status, features: acid === "found" ? [{ EPI_NAME: "LEP", LAY_CLASS: "Class 5" }] : [] } : x.key === "airportNoise" ? { ...x, status: noise, features: noise === "found" ? [{ ANEF_CODE: "20-25" }] : [] } : x,
    ),
  } as PlanningLookup;
  const planning = acid === null ? null : ({ id: "r", status: "ok", started_at: AT, finished_at: AT, updated_at: AT, step_planning: JSON.parse(JSON.stringify({ lookup })), proposals: [] } as PlanningRunRow);
  return { bundle: { ...benchmarkBundle(0), planning }, lookup };
}

/** "Acid sulfate soils NO", "Aircraft noise NO": the council's policy question, as on a real certificate. */
const NO_POLICY = {
  ...CERTIFICATE_ANSWER,
  findings: [
    { topic: "acidSulfate", status: "not affected", class: null, detail: "No adopted policy restriction for acid sulfate soils", page: 5, quote: "e) Acid sulfate soils NO" },
    { topic: "aircraftNoise", status: "not affected", class: null, detail: "No adopted policy restriction for aircraft noise", page: 5, quote: "g) Aircraft noise NO" },
  ],
};
const review = (b: SiteBundle) => reviewOf(b, validateDocument(NO_POLICY, [1, 2, 3, 4, 5, 6]).output);
const apply = (b: SiteBundle) => {
  const r = review(b);
  return planApply(b, r, startingDecisions(r.items), { runId: "doc", userId: "u", at: AT }).bundle;
};
const checks = (b: SiteBundle) => b.site.checks as Record<string, { s: string; n: string }>;

/** What the old rule saved: both items cleared, whatever the map said. */
function clearedBefore(b: SiteBundle): SiteBundle {
  const meta = { source: "s10.7 certificate dated 2026-12-24, p. 5", sourceUrl: null, accepted: true, runId: "doc", at: AT, authority: "s10.7" };
  const clear = { s: "Clear / complies", n: "Not affected, per the s10.7 certificate." };
  const no = { status: "not affected", class: null };
  const facts = writeFacts({ certificate: { value: { date: "2026-12-24", findings: { acidSulfate: no, aircraftNoise: no } } as unknown as Json, source: "s10.7 certificate", sourceUrl: null, authority: "s10.7", accepted: true, runId: "doc", at: AT, by: "u" } });
  return { ...b, site: { ...b.site, checks: { [ACID]: clear, [NOISE]: clear }, field_meta: { checks: { [ACID]: meta, [NOISE]: meta } }, facts } };
}
const reopened = (b: SiteBundle) => toResolve(b, evaluateSite(b, new Date(AT))).items.filter((i) => i.id.startsWith("unconfirmed:certificate:")).map((i) => i.field);

describe("a certificate's \"no policy restriction\"", () => {
  it("never clears an item the map shows", async () => {
    const { bundle } = await siteWith("found", "found");
    const r = review(bundle);
    for (const [item, cls] of [[ACID, "Class 5"], [NOISE, "20-25"]]) {
      expect(r.items.find((i) => i.id === `check:${item}`)).toMatchObject({ group: "info", why: expect.stringContaining(cls) });
      expect(checks(apply(bundle))[item]?.s).not.toBe("Clear / complies");
    }
    expect(readCertificate(apply(bundle).site.facts)?.findings.acidSulfate).toBeUndefined();
  });

  it("nor one whose map hasn't been read", async () => {
    for (const state of ["failed", null] as const) {
      const { bundle } = await siteWith(state);
      expect(mapAnswer(bundle, "acidSulfate").state).toBe("unread");
      expect(notCleared(bundle, "acidSulfate")).toContain("hasn't been read");
      expect(checks(apply(bundle))[ACID]?.s).not.toBe("Clear / complies");
    }
  });

  it("clears where the map was read and shows nothing, and says what the certificate said", async () => {
    const { bundle } = await siteWith("not found");
    const after = apply(bundle);
    expect(checks(after)[ACID]).toMatchObject({ s: "Clear / complies", n: expect.stringContaining("no council policy restriction") });
    expect(pathwayInputs(after)!.site.land.acidSulfate).toEqual({ status: "not found", classes: [], certificate: true });
  });

  it("leaves a person's Issue as it is", async () => {
    const { bundle } = await siteWith("found");
    const mine = { s: "Issue", sev: "allow", cost: 15000, months: 1, phase: "construction", n: "Class 5" };
    const after = apply({ ...bundle, site: { ...bundle.site, checks: { [ACID]: mine } } });
    expect(checks(after)[ACID]).toMatchObject({ ...mine, n: expect.stringMatching(/^Class 5 .*no council policy restriction/) });
  });
});

describe("a site cleared before the fix", () => {
  it("shows the item as open while the map disagrees, and only then", async () => {
    expect(reopened(clearedBefore((await siteWith("found")).bundle))).toEqual([`check:${ACID}`]);
    expect(reopened(clearedBefore((await siteWith("not found")).bundle))).toEqual([]);
    const b = clearedBefore((await siteWith("found")).bundle);
    const fixed = { ...b, site: { ...b.site, checks: { ...checks(b), [ACID]: { s: "Issue", sev: "allow", cost: 15000, months: 1, phase: "construction", n: "Class 5" } } } };
    expect(reopened(fixed)).toEqual([]);
  });

  it("the pathway land test reads the map's class, or couldn't check", async () => {
    expect(pathwayInputs(clearedBefore((await siteWith("found")).bundle))!.site.land.acidSulfate).toEqual({ status: "found", classes: ["Class 5"] });
    expect(pathwayInputs(clearedBefore((await siteWith("failed")).bundle))!.site.land.acidSulfate?.status).toBe("failed");
  });

  it("the next lookup offers the map's finding as a difference", async () => {
    const { bundle, lookup } = await siteWith("found");
    const b = clearedBefore(bundle);
    const fill = planFill(b.site, planningProposals(lookup, interpret(lookup.layers, "2026-12-27", null), b), "later", AT, PACKS);
    expect(fill.proposals.find((p) => p.field === `check:${ACID}`)).toMatchObject({ outcome: "pending" });
    expect(fill.proposals.find((p) => p.field === `check:${NOISE}`)?.outcome).not.toBe("pending");
  });
});
