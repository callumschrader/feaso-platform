import { describe, expect, it } from "vitest";
import { PACKS } from "../rules/packs";
import { packDisagreement } from "./pack-check";

const p = (over: object) => ({ address: "1 A St, Marrickville", da_number: "DA/1", council: "Inner West LEP 2022", pathway: "semi_torrens" as const, outcome: "approved" as const, lots: [], ...over });

describe("packDisagreement", () => {
  it("lists approved IW semi lots under the pack's 193 m² / 5.73 m", () => {
    const r = packDisagreement([
      p({ lots: [{ label: null, area_m2: 190, frontage_m: 6, gfa_m2: null }] }),
      p({ address: "2 B St", lots: [{ label: null, area_m2: 200, frontage_m: 5.5, gfa_m2: null }] }),
      p({ address: "3 C St", lots: [{ label: null, area_m2: 193, frontage_m: 5.73, gfa_m2: null }] }),
      p({ address: "4 D St", outcome: "refused", lots: [{ label: null, area_m2: 150, frontage_m: 4, gfa_m2: null }] }),
      p({ address: "5 E St", council: "Canterbury-Bankstown LEP 2023", lots: [{ label: null, area_m2: 150, frontage_m: 4, gfa_m2: null }] }),
    ], PACKS);
    expect(r).toEqual({ area: 193, frontage: 5.73, smaller: [{ address: "1 A St, Marrickville", da: "DA/1", area: 190, frontage: 6 }, { address: "2 B St", da: "DA/1", area: 200, frontage: 5.5 }] });
  });
  it("nothing when the log agrees", () => {
    expect(packDisagreement([p({ lots: [{ label: null, area_m2: 272.7, frontage_m: 5.73, gfa_m2: null }] })], PACKS)).toBeNull();
  });
  it("reads the organisation's own pack: its limits, or nothing once it has dropped them", () => {
    const small = [p({ lots: [{ label: null, area_m2: 150, frontage_m: 6, gfa_m2: null }] })];
    const iw = structuredClone(PACKS.find((x) => x.id === "IW")!);
    const area = iw.rules.find((r) => r.id === "lot_pattern_area")!;
    area.value = { ...(area.value as Extract<typeof area.value, { type: "text" }>), min: 140 };
    expect(packDisagreement(small, [iw])).toBeNull();
    expect(packDisagreement(small, [{ ...iw, rules: iw.rules.filter((r) => !r.id.startsWith("lot_pattern")) }])).toBeNull();
    expect(packDisagreement(small, PACKS)).not.toBeNull();
  });
});
