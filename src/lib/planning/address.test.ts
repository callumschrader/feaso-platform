import { describe, expect, it } from "vitest";
import { likeClause, readable, searchable, searchText } from "./address";

describe("searchText", () => {
  it("matches the NSW address point format", () => {
    expect(searchText("43 Prince Edward Ave, Earlwood NSW 2206")).toBe("43 PRINCE EDWARD AVENUE EARLWOOD");
    expect(searchText("10 Cary St, Marrickville")).toBe("10 CARY STREET MARRICKVILLE");
    expect(searchText("4 morrow street gerringong")).toBe("4 MORROW STREET GERRINGONG");
  });
  it("doesn't expand a leading Saint, and expands only the street type", () => {
    expect(searchText("10 St Johns Rd St Ives")).toBe("10 ST JOHNS ROAD ST IVES");
  });
  it("drops a unit prefix", () => {
    expect(searchText("2/10 Cary St Marrickville")).toBe("10 CARY STREET MARRICKVILLE");
    expect(searchText("Unit 3, 12 Smith Pde")).toBe("12 SMITH PARADE");
  });
  it("leaves partial typing alone", () => {
    expect(searchText("43 prince edw")).toBe("43 PRINCE EDW");
  });
});

describe("likeClause", () => {
  it("escapes quotes and wildcards", () => {
    expect(likeClause("address", "1 O'CONNELL STREET")).toBe("address LIKE '1 O''CONNELL STREET%'");
    expect(likeClause("address", "1%_X")).toBe("address LIKE '1 X%'");
  });
});

describe("readable / searchable", () => {
  it("title-cases", () => {
    expect(readable("43 PRINCE EDWARD AVENUE EARLWOOD")).toBe("43 Prince Edward Avenue Earlwood");
    expect(readable("1 O'CONNELL STREET BAY OF ISLES")).toBe("1 O'Connell Street Bay of Isles");
  });
  it("needs a number and a few letters", () => {
    expect(searchable("43 pr")).toBe(false);
    expect(searchable("43 pri")).toBe(true);
    expect(searchable("prince edward")).toBe(false);
  });
});
