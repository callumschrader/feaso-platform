/**
 * Turning what someone types ("43 Prince Edward Ave, Earlwood NSW 2206") into
 * the form NSW address points are stored in ("43 PRINCE EDWARD AVENUE
 * EARLWOOD"), and back into something readable. Pure, tested.
 */

export const STREET_TYPES: Record<string, string> = {
  AV: "AVENUE",
  AVE: "AVENUE",
  AVNU: "AVENUE",
  BVD: "BOULEVARD",
  BLVD: "BOULEVARD",
  BVDE: "BOULEVARD",
  CCT: "CIRCUIT",
  CL: "CLOSE",
  CR: "CRESCENT",
  CRES: "CRESCENT",
  CT: "COURT",
  DR: "DRIVE",
  DRV: "DRIVE",
  ESP: "ESPLANADE",
  GR: "GROVE",
  GRV: "GROVE",
  HWY: "HIGHWAY",
  LN: "LANE",
  PDE: "PARADE",
  PL: "PLACE",
  RD: "ROAD",
  SQ: "SQUARE",
  ST: "STREET",
  TCE: "TERRACE",
  WY: "WAY",
};

/**
 * The address-point search text for what was typed: upper case, no
 * punctuation, state or postcode, any unit prefix ("2/10") dropped, and the
 * first street-type abbreviation that follows a street name expanded. A
 * leading "ST" ("10 St Johns Rd") isn't expanded, since it's a name.
 */
export function searchText(input: string): string {
  let s = input.toUpperCase().replace(/[’']/g, "'");
  s = s.replace(/^\s*(UNIT|U|APT|SHOP)\s*\d+[A-Z]?\s*[/,]?\s*/, "");
  s = s.replace(/^\s*\d+[A-Z]?\s*\/\s*/, "");
  s = s.replace(/[,.]/g, " ");
  s = s.replace(/\bNEW SOUTH WALES\b|\bNSW\b/g, " ");
  s = s.replace(/\b\d{4}\s*$/, " ");
  const tokens = s.split(/\s+/).filter(Boolean);
  let expanded = false;
  let nameWords = 0;
  const out = tokens.map((t, i) => {
    if (i === 0 && /^\d/.test(t)) return t;
    if (!expanded && nameWords > 0 && STREET_TYPES[t]) {
      expanded = true;
      return STREET_TYPES[t];
    }
    if (!expanded) nameWords++;
    return t;
  });
  return out.join(" ").trim();
}

/** A LIKE prefix clause, with quotes doubled and wildcards in the input neutralised. */
export function likeClause(field: string, text: string): string {
  const safe = text.replace(/[%_]/g, " ").replace(/'/g, "''").replace(/\s+/g, " ").trim();
  return `${field} LIKE '${safe}%'`;
}

const SMALL = new Set(["OF", "THE", "AND"]);

/** "43 PRINCE EDWARD AVENUE EARLWOOD" → "43 Prince Edward Avenue Earlwood". */
export function readable(address: string): string {
  return address
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w, i) => (i > 0 && SMALL.has(w.toUpperCase()) ? w : w.replace(/(^|[-'])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase())))
    .join(" ");
}

/** True when the typed text is long enough to be worth searching (a number and part of a street name). */
export function searchable(input: string): boolean {
  const t = searchText(input);
  return /\d/.test(t) && t.replace(/[^A-Z]/g, "").length >= 3;
}
