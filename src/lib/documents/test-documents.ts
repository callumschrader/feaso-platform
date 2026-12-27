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

/** A made-up demolition quote: the contractor's business name stays; its person, phone, email, ABN and licence never come back. */
export const QUOTE_ANSWER = {
  kind: "quote",
  quote: {
    contractor: "Made-Up Demolitions Pty Ltd ABN 12 345 678 901",
    scope: "demolition",
    total: { value: 38500, gst: "inc", page: 1, quote: "Total price $38,500 incl. GST. Contact Mr John Testperson on 0400 111 222" },
    lines: [
      { label: "Demolition and removal", value: 30000, page: 1, quote: "Demolition and removal $30,000" },
      { label: "Asbestos removal, email jt@example.com", value: 5000, page: 1, quote: "Asbestos removal (Class B) $5,000" },
      { label: "Made up", value: 999, page: 1, quote: "nothing here" },
    ],
    inclusions: ["Site fencing", "Made-Up Demolitions Pty Ltd ABN 12 345 678 901 will cap services"],
    exclusions: ["Tree removal", "Licence No. DL12345 holder to attend"],
    hazmat: "included",
    floorArea: null,
    issued: "2026-12-01",
    expires: null,
    validDays: 30,
  },
  unreadable: [],
};

/** A made-up term sheet: the lender's business name stays; the broker and bank officer go. */
export const TERMS_ANSWER = {
  kind: "term_sheet",
  terms: {
    lender: "Example Lending Pty Ltd",
    facilityLimit: { value: 2400000, page: 1, quote: "Facility limit: $2,400,000" },
    lcr: { value: 65, page: 1, quote: "LCR 65% of total development costs" },
    lcrBasis: "incl_finance",
    lvr: { value: 70, page: 1, quote: "LVR 70% of gross realisation (ex GST)" },
    lvrBasis: "grv_ex_gst",
    rate: { value: 9.5, page: 2, quote: "Interest rate 9.50% p.a." },
    rateText: null,
    establishmentFee: { value: 1.5, page: 2, quote: "Establishment fee 1.5%" },
    lineFee: { value: 0.5, page: 2, quote: "Line fee 0.5% p.a." },
    otherFees: [{ label: "Valuation fee, call Ms Jane Officer on (02) 9999 8888", amount: { value: 4400, page: 2, quote: "Valuation fee $4,400" }, percent: null }],
    termMonths: { value: 24, page: 1, quote: "Term: 24 months" },
    presales: "Two qualifying presales",
    equity: null,
    conditions: ["Broker: Mr Sam Broker, sam@broker.example, 0411 222 333"],
    issued: "2026-12-10",
    expires: "2027-01-31",
  },
  unreadable: [],
};

/** A made-up agent's appraisal of one new duplex half (D2): a range, no name or contact kept. */
export const APPRAISAL_ANSWER = {
  kind: "appraisal",
  appraisal: {
    basis: "agent",
    value: null,
    low: { value: 2500000, page: 1, quote: "Each dwelling: $2,500,000 to $2,700,000. Call Mr John Testperson on 0400 111 222" },
    high: { value: 2700000, page: 1, quote: "Each dwelling: $2,500,000 to $2,700,000" },
    perDwelling: true,
    floorArea: { value: 190, page: 1, quote: "New 4 bedroom duplex half of 190 m²" },
    subject: "New 4 bedroom duplex half, per Made-Up Realty Pty Ltd",
    issued: "2026-12-01",
  },
  unreadable: [],
};

/** A made-up hazmat survey with a removal cost. */
export const REPORT_ANSWER = {
  kind: "report",
  report: { topic: "Hazardous materials survey", finding: "Bonded asbestos in eaves and wet areas, prepared by Dr Alex Surveyor", cost: { value: 8800, gst: "inc", page: 3, quote: "Estimated removal cost $8,800 inc GST" }, months: null, issued: "2026-12-05" },
  unreadable: [],
};

/** A made-up council flood certificate (C2b): overland flow, high hazard on part, with levels. No real council or person. */
export const FLOOD_CERTIFICATE_ANSWER = {
  parts: [{ type: "flood_certificate", from: 1, to: 3, date: "2026-11-20" }],
  property: [{ lotDp: "Lot 12 DP 34567", address: "43 Prince Edward Avenue, Earlwood", page: 1 }],
  values: [
    { key: "floodPlanningLevel", text: null, measures: [{ value: 12.85, unit: "m" }], page: 2, quote: "Flood Planning Level: 12.85 m AHD" },
    { key: "aep1Level", text: null, measures: [{ value: 12.35, unit: "m" }], page: 2, quote: "1% AEP flood level: 12.35 m AHD" },
  ],
  findings: [
    { topic: "flood", status: "not affected", class: null, detail: "", page: 2, quote: "The property is not affected by mainstream flooding from the Cooks River" },
    { topic: "overlandFlow", status: "affected", class: "High hazard (H5)", detail: "Overland flow path across the rear of the lot", page: 2, quote: "Part of the property is affected by overland flow, hazard category H5" },
  ],
  unreadable: [],
};

/** Made-up BYDA responses (D4), one per asset owner. The enquirer and their numbers must never come back. */
export const SEWER_BYDA = {
  owner: "Sydney Water",
  planDate: "2026-12-01",
  property: [{ lotDp: "Lot 12 DP 34567", address: "43 Prince Edward Avenue, Earlwood", page: 1 }],
  siteShown: true,
  noAssets: null,
  assets: [
    { owner: "Sydney Water", kind: "sewer", position: "in site", side: "rear", size: "225 VC", major: false, distance: null, sameSide: null, page: 2, quote: "225 VC sewer. Enquirer: Alex Testperson" },
    { owner: "Sydney Water", kind: "water", position: "in street", side: "front", size: "100 CICL", major: false, distance: 4.5, sameSide: null, page: 2, quote: "100 CICL, Job No 123456789" },
  ],
  unreadable: [],
};
export const POWER_BYDA = {
  owner: "Ausgrid",
  planDate: "2026-12-02",
  property: [{ lotDp: "12/34567", address: null, page: 1 }],
  siteShown: true,
  noAssets: null,
  assets: [
    { owner: "Ausgrid", kind: "electricity", position: "along boundary", side: "front", size: "11 kV", major: false, distance: null, sameSide: null, page: 1, quote: "11 kV underground" },
    { owner: "Ausgrid", kind: "pole", position: "in street", side: "front", size: null, major: false, distance: 11.5, sameSide: true, page: 1, quote: "Pole 11.5 m from boundary" },
  ],
  unreadable: [],
};
export const NONE_BYDA = { owner: "Jemena", planDate: null, property: [], siteShown: false, noAssets: { page: 1, quote: "Jemena has no gas assets in the area of your enquiry" }, assets: [], unreadable: [] };
