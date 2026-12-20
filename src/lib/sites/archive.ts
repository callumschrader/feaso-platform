/**
 * "Not proceeding" as the archive (Package A3). Pure, tested.
 *
 * `sites.not_proceeding` holds why, when, who and the stage the site came
 * from. Restoring to that stage passes no gate (it was already there); further
 * forward passes the gates from that stage on. Sites archived before A3 have
 * no earlier stage on record, so they pass every gate, as before.
 */
import { isSiteStatus, stageIndex, type SiteStatus } from "./stages.ts";
import type { Json } from "./types.ts";

export type Archive = { reason: string; from: SiteStatus | null; by: string | null; at: string | null };

/** sites.not_proceeding → a well-formed record, or null. */
export function readArchive(json: Json | undefined | null): Archive | null {
  if (!json || typeof json !== "object" || Array.isArray(json) || typeof json.reason !== "string") return null;
  const { from, by, at } = json;
  return {
    reason: json.reason,
    from: typeof from === "string" && isSiteStatus(from) && stageIndex(from) >= 0 ? from : null,
    by: typeof by === "string" ? by : null,
    at: typeof at === "string" ? at : null,
  };
}

/** The stage a move starts from, for its gates: an archived site's earlier stage, when it's known. */
export function movesFrom(site: { status: string; not_proceeding?: Json | null }): string {
  return site.status === "not_proceeding" ? (readArchive(site.not_proceeding)?.from ?? site.status) : site.status;
}
