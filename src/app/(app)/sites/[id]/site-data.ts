import "server-only";
import type { ResultsSource } from "@/components/feaso/results";
import { requireUser, type Member } from "@/lib/auth/session";
import { adoptionView, type AdoptionView } from "@/lib/sites/adopt";
import { adoptedOf } from "@/lib/sites/adopted";
import { readArchive, type Archive } from "@/lib/sites/archive";
import { buildEngineRequest } from "@/lib/sites/engine-request";
import { versionToken } from "@/lib/sites/edit";
import { siteGates, type SiteGates } from "@/lib/sites/gates";
import { sinceArchived, type SinceArchived } from "@/lib/sites/list-block";
import { loadSiteBundle } from "@/lib/sites/load";
import { evaluateSite, isCurrent, readStoredResults, type StoredResults } from "@/lib/sites/results";
import { mayEdit as mayEditSite, recordRecommendation, refreshListBlock } from "@/lib/sites/save";
import { readAppraisal, readSalePrice } from "@/lib/sites/sale-price";
import { storedResultsCurrent } from "@/lib/sites/staleness.server";
import { canShare, creatorName, loadMembers, shareView, viewOnlyText, type ShareView } from "@/lib/sites/shares";
import type { SiteBundle } from "@/lib/sites/types";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type SitePageData = {
  user: Member;
  role: "admin" | "analyst" | "viewer";
  /** Analysts and Admins: can read research runs and licensed sales (RLS). */
  author: boolean;
  /** May change the site now: false on an archived one, whoever it is. */
  editable: boolean;
  /** May change it when it isn't archived: moves its stage, and opens its files. */
  mayEdit: boolean;
  /** Why it's view only, for the banner; null when it can be changed. */
  viewOnly: string | null;
  /** Who created it; null when the members couldn't be read. */
  createdBy: string | null;
  /** For Admins and its creator: who it's shared with and who it could be. */
  sharing: ShareView | null;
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
  /** Names of whoever set the sale price or applied the appraisal (D2). */
  people: Record<string, string>;
  /** Not proceeding (A3): why, who, the stage to restore to, and (editors) what has come up since. */
  archive: ArchiveView | null;
};

export type ArchiveView = Pick<Archive, "reason" | "from" | "at"> & { by: string | null; since: SinceArchived | null };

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

  const actor = { userId: user.id, orgId: user.membership.orgId, role };
  const mayEdit = mayEditSite(actor, bundle);
  const archivedNow = bundle.site.status === "not_proceeding";
  const editable = mayEdit && !archivedNow;
  const members = await loadMembers(supabase, createSupabaseAdminClient(), user.membership.orgId);
  const createdBy = creatorName(members, bundle.site.created_by);
  // Before anything reads the version token: this save moves it.
  if (mayEdit) bundle = await refreshListBlock(supabase, actor, bundle, results);
  const req = buildEngineRequest(bundle);
  let all = siteGates(bundle, results);
  if (mayEdit) {
    const recorded = await recordRecommendation(supabase, actor, bundle, all.evaluation);
    // Say why at once: the gates' wording reads the history.
    if (recorded !== bundle) all = siteGates((bundle = recorded), results);
  }
  // The offer pack isn't for Viewers (C3): its gate doesn't go to their browser either.
  const stage: SiteGates = author ? all : { ...all, gates: { ...all.gates, offer: { ...all.gates.offer, items: [], open: 0 } } };
  // Who adopted or archived it: a name only when this person may read it.
  const orgId = bundle.site.org_id;
  const nameOf = async (id: string | null): Promise<string | null> => {
    if (!id) return null;
    if (id === user.id) return user.membership.displayName ?? "you";
    const m = await supabase.from("memberships").select("display_name").eq("org_id", orgId).eq("user_id", id).maybeSingle();
    return (m.data?.display_name as string | null | undefined) ?? null;
  };
  const archived = bundle.site.status === "not_proceeding" ? readArchive(bundle.site.not_proceeding) : null;
  const price = readSalePrice(bundle.scenario);
  const ids = [...new Set([price?.by, ...(price?.history ?? []).map((h) => h.by), readAppraisal(bundle.scenario?.appraisal)?.by].filter((x): x is string => !!x))];
  const people = Object.fromEntries((await Promise.all(ids.map(async (x) => [x, await nameOf(x)] as const))).flatMap(([x, n]) => (n ? [[x, n]] : []))) as Record<string, string>;
  const [by, archivedBy] = await Promise.all([nameOf(adoptedOf(bundle)?.decision.by ?? null), nameOf(archived?.by ?? null)]);
  return {
    kind: "ok",
    data: {
      user,
      role,
      author,
      editable,
      mayEdit,
      viewOnly: viewOnlyText({ mayEdit, archived: archivedNow, owner: createdBy }),
      createdBy,
      sharing: members && canShare(actor, bundle.site) ? shareView(bundle, members) : null,
      bundle,
      results,
      source,
      stale,
      token: versionToken(bundle),
      inputs: req.inputs,
      proposedHeight: req.site.proposedHeight as number,
      mode: bundle.scenario?.mode === "full" ? "full" : "quick",
      stage,
      people,
      adoption: adoptionView(bundle, stage.evaluation, { editable, by }),
      archive: archived && { reason: archived.reason, from: archived.from, at: archived.at, by: archivedBy, since: mayEdit && results ? sinceArchived(bundle, results, stage) : null },
    },
  };
}
