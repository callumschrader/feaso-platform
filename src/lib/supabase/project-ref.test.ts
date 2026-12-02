import { describe, expect, it } from "vitest";
import { assertNotProduction, projectRefFromUrl } from "./project-ref";

const STAGING = "stagingrefaaaaaaaaaa";
const PROD = "productionrefbbbbbbb";
const url = (ref: string) => `https://${ref}.supabase.co`;

describe("projectRefFromUrl", () => {
  it("extracts the 20-character ref", () => {
    expect(projectRefFromUrl(url(STAGING))).toBe(STAGING);
    expect(projectRefFromUrl(`${url(PROD)}/`)).toBe(PROD);
  });

  it("returns null for anything else", () => {
    expect(projectRefFromUrl(undefined)).toBeNull();
    expect(projectRefFromUrl("")).toBeNull();
    expect(projectRefFromUrl("not a url")).toBeNull();
    expect(projectRefFromUrl("http://127.0.0.1:54321")).toBeNull();
    expect(projectRefFromUrl("https://short.supabase.co")).toBeNull();
    expect(projectRefFromUrl(`https://${STAGING}.evil.com`)).toBeNull();
  });
});

describe("assertNotProduction", () => {
  const ok = { testUrl: url(STAGING), declaredStagingRef: STAGING, productionRefs: [PROD] };

  it("passes for staging and returns its ref", () => {
    expect(assertNotProduction(ok)).toBe(STAGING);
  });

  it("refuses the production project", () => {
    expect(() =>
      assertNotProduction({ testUrl: url(PROD), declaredStagingRef: PROD, productionRefs: [PROD] }),
    ).toThrow(/PRODUCTION/);
  });

  it("refuses when production is detected from either source", () => {
    expect(() =>
      assertNotProduction({ ...ok, productionRefs: [null, STAGING] }),
    ).toThrow(/PRODUCTION/);
  });

  it("refuses when the declared staging ref doesn't match the URL", () => {
    expect(() => assertNotProduction({ ...ok, testUrl: url(PROD) })).toThrow(/points at/);
  });

  it("refuses when anything is missing", () => {
    expect(() => assertNotProduction({ ...ok, testUrl: undefined })).toThrow(/missing/);
    expect(() => assertNotProduction({ ...ok, declaredStagingRef: "" })).toThrow(/SUPABASE_STAGING_PROJECT_REF/);
    expect(() => assertNotProduction({ ...ok, productionRefs: [undefined, null] })).toThrow(/unknown/);
  });
});
