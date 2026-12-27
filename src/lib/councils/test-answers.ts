/** Test helper (no test of its own): a made-up LEP and DCP, and answers read from them. No real council's figures. */
import type { CouncilRead } from "./prompt.ts";
import type { PageTexts } from "./text.ts";

export const LEP_READ: CouncilRead = { type: "lep", title: "Madeup LEP 2020", zone: "R2", pages: 2 };
export const LEP_PAGES = [7, 9];
export const LEP_TEXTS: PageTexts = {
  7: "Zone R2 Low Density Residential\n1 Objectives of zone\n• To house people.\n2 Permitted without consent\nHome occupations\n3 Permitted with consent\nDual occupancies (attached); Dwelling houses; Semi-detached dwellings; Shops\n4 Prohibited\nAny other development not specified in item 2 or 3\nZone R3 Medium Density Residential\n1 Objectives of zone",
  9: "4.1Z Minimum lot size for dual occupancies\nA lot must have an area of at least 777m2 for a dual occupancy.\nThe maximum floor space ratio is as shown on the Floor Space Ratio Map.\nClause 4.6 does not allow consent to contravene this clause.\nLand use Lot size Ratio\nDual occupancies (attached) up to 910m2 0.44:1\nmore than 910m2 0.41:1",
};
const q = (page: number, quote: string) => ({ page, quote });
export const rule = (over: Record<string, unknown>) => ({ slot: "lot_parent", uses: ["dual_attached", "dual_detached"], zones: null, areas: null, condition: null, value: { type: "number", value: 777 }, clause: "cl 4.1Z", quotes: [q(2, "A lot must have an area of at least 777m2 for a dual occupancy")], noVariation: false, worked: null, figure: false, note: null, ...over });
const TABLE = [q(2, "Dual occupancies (attached) | up to 910m2 | 0.44:1 | more than 910m2 | 0.41:1")];
export const FSR_BANDS = { type: "bands", basis: "whole_site", bands: [{ upTo: 910, value: 0.44 }, { value: 0.41 }] };
export const LEP_ANSWER = {
  document: { title: "Madeup Local Environmental Plan 2020", version: "1 May 2026" },
  rules: [
    rule({ noVariation: true }),
    rule({ slot: "fsr", value: { type: "from", from: "fsr_map" }, uses: ["dual_attached", "dual_detached", "semi", "house"], clause: "cl 4.4", quotes: [q(2, "as shown on the Floor Space Ratio Map")] }),
    rule({ slot: "fsr", uses: ["dual_attached"], value: FSR_BANDS, clause: "cl 4.4Z", quotes: TABLE }),
  ],
  none: [],
  permissions: [
    { use: "dual_attached", answer: "with consent", term: "Dual occupancies (attached)", quotes: [q(1, "Dual occupancies (attached); Dwelling houses")] },
    { use: "dual_detached", answer: "prohibited", term: "Any other development", quotes: [q(1, "Any other development not specified in item 2 or 3")] },
    { use: "semi", answer: "with consent", term: "Semi-detached dwellings", quotes: [q(1, "Semi-detached dwellings; Shops")] },
    { use: "house", answer: "with consent", term: "Dwelling houses", quotes: [q(1, "Dual occupancies (attached); Dwelling houses")] },
  ],
  levies: [],
  majorRoads: null,
  elsewhere: [],
  unreadable: [],
};
