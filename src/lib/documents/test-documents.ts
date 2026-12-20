/** Test helper (no test of its own): made-up answers about made-up documents. No real certificate, contract or person. */
export const CERTIFICATE_ANSWER = {
  parts: [{ type: "s10.7", from: 1, to: 6, date: "2026-11-03" }],
  property: [{ lotDp: "Lot 12 DP 34567", address: "43 Prince Edward Avenue, Earlwood", page: 1 }],
  values: [
    { key: "zone", text: "R2 Low Density Residential", measures: [], page: 2, quote: "Zone R2 Low Density Residential" },
    { key: "lep", text: "Canterbury-Bankstown Local Environmental Plan 2023", measures: [], page: 2, quote: "Canterbury-Bankstown Local Environmental Plan 2023" },
    { key: "dualOccupancy", text: "permitted", measures: [], page: 2, quote: "Permitted with consent: ... Dual occupancies; Dwelling houses" },
  ],
  findings: [
    { topic: "heritage", status: "not affected", class: null, detail: "", page: 3, quote: "The land is not in a heritage conservation area and no item is situated on it" },
    { topic: "flood", status: "affected", class: null, detail: "Flood related development controls apply", page: 4, quote: "The land is subject to flood related development controls" },
    { topic: "acidSulfate", status: "affected", class: "Class 5", detail: "Acid sulfate soils Class 5", page: 4, quote: "Acid Sulfate Soils Map: Class 5" },
    { topic: "bushfire", status: "not affected", class: null, detail: "", page: 5, quote: "None of the land is bush fire prone land" },
    { topic: "complyingDevelopment", status: "affected", class: null, detail: "Complying development can't be carried out on part of the land", page: 5, quote: "Complying development may not be carried out on the land" },
  ],
  unreadable: [],
};

/** A contract holding a title search, an old deposited plan, an 88B and a sewer diagram. */
export const CONTRACT_ANSWER = {
  parts: [
    { type: "contract", from: 1, to: 3, date: null },
    { type: "title", from: 4, to: 4, date: "2026-10-20" },
    { type: "deposited_plan", from: 5, to: 5, date: null },
    { type: "88B", from: 6, to: 7, date: null },
    { type: "sewer_diagram", from: 8, to: 8, date: null },
  ],
  property: [{ lotDp: "12/34567", address: null, page: 4 }],
  values: [
    { key: "siteArea", text: null, measures: [{ value: 24, unit: "perch" }], page: 5, quote: "Area 24 perches" },
    { key: "frontage", text: null, measures: [{ value: 50, unit: "ft" }], page: 5, quote: "50' frontage to Prince Edward Avenue" },
  ],
  findings: [
    { topic: "easement", status: "affected", class: null, detail: "Drainage easement 1.5 m wide along the rear boundary", page: 6, quote: "Easement to drain water 1.5 wide" },
    { topic: "restriction", status: "affected", class: null, detail: "Only one main building may be built on the lot", page: 7, quote: "Not more than one main building shall be erected" },
    { topic: "sewer", status: "affected", class: null, detail: "Sewer main along the rear boundary", page: 8, quote: "150 VC" },
  ],
  unreadable: [],
};
