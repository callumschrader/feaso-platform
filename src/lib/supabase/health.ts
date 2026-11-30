import "server-only";
import { readPublicSupabaseConfig } from "./config";

export type SupabaseStatus =
  | { state: "connected" }
  | { state: "not_connected"; reason: string }
  | { state: "not_configured"; missing: string[] };

const TIMEOUT_MS = 5000;

/**
 * Server-side reachability check against the Supabase Auth health endpoint.
 * Needs no tables, so it works before any schema exists.
 * Never includes key values in its result.
 */
export async function checkSupabase(): Promise<SupabaseStatus> {
  const config = readPublicSupabaseConfig();
  if (!config.ok) return { state: "not_configured", missing: config.missing };

  try {
    const res = await fetch(`${config.url}/auth/v1/health`, {
      headers: { apikey: config.publishableKey },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) return { state: "connected" };
    return { state: "not_connected", reason: `Supabase responded with HTTP ${res.status}` };
  } catch (err) {
    const reason =
      err instanceof Error && err.name === "TimeoutError"
        ? `No response within ${TIMEOUT_MS / 1000} s`
        : "Could not reach the Supabase URL";
    return { state: "not_connected", reason };
  }
}
