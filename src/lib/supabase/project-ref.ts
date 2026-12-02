/**
 * Supabase project-ref helpers. Pure, no I/O, safe to unit test.
 *
 * The database test fixtures (tests/db) use assertNotProduction() so they
 * refuse to create or delete users anywhere except the staging project.
 */

/** "https://abcdefghijklmnopqrst.supabase.co" -> "abcdefghijklmnopqrst" */
export function projectRefFromUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const host = new URL(url.trim()).hostname.toLowerCase();
    const match = /^([a-z0-9]{20})\.supabase\.(co|com|in)$/.exec(host);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

export type ProductionGuardInput = {
  /** URL the tests will connect to (from .env.test.local). */
  testUrl: string | undefined;
  /** Staging ref declared in .env.test.local; must match testUrl. */
  declaredStagingRef: string | undefined;
  /** Production refs to refuse: from .env.local's URL and/or declared explicitly. */
  productionRefs: (string | null | undefined)[];
};

/** Returns the staging ref, or throws if anything points at production or is unclear. */
export function assertNotProduction(input: ProductionGuardInput): string {
  const testRef = projectRefFromUrl(input.testUrl);
  if (!testRef) {
    throw new Error("Refusing to run: NEXT_PUBLIC_SUPABASE_URL in .env.test.local is missing or not a Supabase project URL.");
  }

  const staging = input.declaredStagingRef?.trim().toLowerCase();
  if (!staging) {
    throw new Error("Refusing to run: set SUPABASE_STAGING_PROJECT_REF in .env.test.local.");
  }
  if (staging !== testRef) {
    throw new Error(`Refusing to run: test URL points at ${testRef}, but SUPABASE_STAGING_PROJECT_REF is ${staging}.`);
  }

  const production = input.productionRefs
    .map((r) => r?.trim().toLowerCase())
    .filter((r): r is string => !!r);
  if (production.length === 0) {
    throw new Error("Refusing to run: production project ref is unknown (set SUPABASE_PRODUCTION_PROJECT_REF in .env.test.local).");
  }
  if (production.includes(testRef)) {
    throw new Error(`Refusing to run: ${testRef} is the PRODUCTION project.`);
  }

  return testRef;
}
