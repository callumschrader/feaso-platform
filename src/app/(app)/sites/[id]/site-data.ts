import "server-only";
import type { ResultsSource } from "@/components/feaso/results";
import { requireUser, type Member } from "@/lib/auth/session";
import { adoptionView, type AdoptionView } from "@/lib/sites/adopt";
import { adoptedOf } from "@/lib/sites/adopted";
import { buildEngineRequest } from "@/lib/sites/engine-request";
import { versionToken } from "@/lib/sites/edit";
import { siteGates, type SiteGates } from "@/lib/sites/gates";
import { loadSiteBundle } from "@/lib/sites/load";
import { evaluateSite, isCurrent, readStoredResults, type StoredResults } from "@/lib/sites/results";
import { canEdit } from "@/lib/sites/save";
import { storedResultsCurrent } from "@/lib/sites/staleness.server";
import type { SiteBundle } from "@/lib/sites/types";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type SitePageData = {
  user: Member;
  role: "admin" | "analyst" | "viewer";
  /** Analysts and Admins: can read research runs and licensed sales (RLS). */
  author: boolean;
  editable: boolean;
  bundle: SiteBundle;
  results: StoredResults | null;
  source: ResultsSource;
  stale: boolean;
  token: string;
  inputs: Record<string, unknown>;
  proposedHeight: number;
  mode: "quick" | "full";
  /** To resolve, the pathway evaluation and both gates, worked out once per page (A2). Gates are shown to editors only. */
  stage: SiteGates;
  /** The recommended and the adopted pathway (P4); null when there is neither. */
  adoption: AdoptionView | null;
};

export type SiteLoad = { kind: "ok"; data: SitePageData } | { kind: "missing" } | { kind: "error" };

/**
 * Everything a site page needs (overview, quick screen, full analysis,
 * research). Runs as the user's RLS client after requireUser().
 *
 * Viewers see the saved results only, marked "Results out of date" when they
 * no longer match (checked server-side; only a yes/no comes back). Analysts
 * and Admins see the saved results when they're current, otherwise a
 * calculation made now.
 */
export async function loadSitePage(id: string): Promise<SiteLoad> {
  const user = await requireUser();
  const role = user.membership.role;
  const author = role === "admin" || role === "analyst";
  const supabase = await createSupabaseServerClient();
  let bundle: SiteBundle | null;
  try {
    bundle = await loadSiteBundle(supabase, id, { includeResearch: author });
  } catch (e) {
    console.error("site load failed:", e instanceof Error ? e.message : "unknown");
    return { kind: "error" };
  }
  // RLS returns nothing for a site this person can't read; the org check is belt and braces.
  if (!bundle || bundle.site.org_id !== user.membership.orgId) return { kind: "missing" };

  const stored = readStoredResults(bundle.scenario?.results);
  let results: StoredResults | null = stored;
  let source: ResultsSource = "saved";
  let stale = false;
  if (author) {
    stale = stored !== null && !isCurrent(stored, bundle);
    if (!isCurrent(stored, bundle)) {
      results = evaluateSite(bundle);
      source = "live";
    }
  } else if (stored) {
    try {
      stale = (await storedResultsCurrent(supabase, [bundle.site.id])).get(bundle.site.id) === false;
    } catch (e) {
      console.error("results check failed:", e instanceof Error ? e.message : "unknown");
    }
  }

  const req = buildEngineRequest(bundle);
  const editable = canEdit({ userId: user.id, orgId: user.membership.orgId, role }, bundle.site);
  const stage = siteGates(bundle, results);
  // Who adopted it: a name only when this person may read it.
  const byId = adoptedOf(bundle)?.decision.by ?? null;
  let by = byId === user.id ? (user.membership.displayName ?? "you") : null;
  if (byId && !by) {
    const m = await supabase.from("memberships").select("display_name").eq("org_id", bundle.site.org_id).eq("user_id", byId).maybeSingle();
    by = (m.data?.display_name as string | null | undefined) ?? null;
  }
  return {
    kind: "ok",
    data: {
      user,
      role,
      author,
      editable,
      bundle,
      results,
      source,
      stale,
      token: versionToken(bundle),
      inputs: req.inputs,
      proposedHeight: req.site.proposedHeight as number,
      mode: bundle.scenario?.mode === "full" ? "full" : "quick",
      stage,
      adoption: adoptionView(bundle, stage.evaluation, { editable, by }),
    },
  };
}
