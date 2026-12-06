/**
 * Duplex request hashes pinned at Phase 4c (values from main before 4c).
 * Stored results are "out of date" when the request hash changes, so if any of
 * these move, every duplex site would show "Results out of date": a change to
 * buildEngineRequest or the duplex defaults must leave duplex requests exactly
 * as they were. Update a pin only for a deliberate, approved change.
 */
import { describe, expect, it } from "vitest";
import { buildEngineRequest } from "./engine-request";
import { requestHash } from "./results";
import { benchmarkBundle, CONTROLS, ORG_DEFAULTS } from "./test-bundle";

const hashOf = (b: ReturnType<typeof benchmarkBundle>) => requestHash(buildEngineRequest(b));

describe("duplex request hashes (pinned)", () => {
  it.each([
    ["Earlwood benchmark", benchmarkBundle(0), "2b895wj014n"],
    ["Marrickville benchmark", benchmarkBundle(1), "1ok93xahs6q"],
    [
      "unconfirmed site area and height control",
      benchmarkBundle(1, { site: { site_area_accepted: false, controls: { ...CONTROLS, maxHt: { ...CONTROLS.maxHt, accepted: false } } } }),
      "1g57npyxwuw",
    ],
    ["variation sought", benchmarkBundle(0, { site: { variations: { frontage: { clause: "cl 4.6", note: "n", setBy: null, setAt: null } } } }), "2dbhytjel1"],
    ["keep one, proposed height", benchmarkBundle(1, { inputs: { scenario: "Sell one, keep one", proposedHeight: 9 } }), "mgl41xlkyp"],
    // A townhouse target margin must not move duplex requests (Phase 4c, Q1).
    ["org with a townhouse target", benchmarkBundle(0, { orgDefaults: { ...ORG_DEFAULTS, targetMarginByType: { townhouses: 25 } } }), "2b895wj014n"],
  ] as const)("%s", (_name, bundle, pinned) => {
    expect(hashOf(bundle)).toBe(pinned);
  });
});
