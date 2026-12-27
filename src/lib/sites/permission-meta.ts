/**
 * What a site's own record says about permissibility (Package D3): a person's
 * tick on the Housing SEPP s 166 answer, an applied s10.7 certificate, or an
 * override with its reason. Pure, tested. The answer itself is worked out in
 * pathways/permission.ts.
 */
import { VIA_SEPP } from "../pathways/permission.ts";
import type { PathwaySite } from "../pathways/types.ts";
import { BY_HAND, readFieldMeta, type MetaEntry } from "./field-meta.ts";
import type { SiteRow } from "./types.ts";

type Row = Pick<SiteRow, "field_meta" | "permissibility" | "pathway_decision">;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** What an applied s10.7 says about dual occupancy. Adopting semi-detached asks a different question, so its answer is then kept with what the adoption replaced. */
export function certificateAnswer(site: Row): "Permitted" | "Prohibited" | null {
  const read = (e: MetaEntry | undefined, value: unknown) => e?.certificate?.answer ?? (e?.authority === "s10.7" && (value === "Permitted" || value === "Prohibited") ? value : null);
  const own = read(readFieldMeta(site.field_meta).fields.permissibility, site.permissibility);
  if (own) return own;
  const before = isObj(site.pathway_decision) && isObj(site.pathway_decision.before) ? site.pathway_decision.before : null;
  return before ? read(readFieldMeta(before.meta as SiteRow["field_meta"]).fields.permissibility, before.permissibility) : null;
}

export function settledPermission(site: Row): NonNullable<PathwaySite["permission"]> {
  const e = readFieldMeta(site.field_meta).fields.permissibility;
  return { confirmed: site.permissibility === "Permitted" && e?.accepted === true && !e.override && !!e.source?.startsWith(VIA_SEPP), certificate: certificateAnswer(site) };
}

/**
 * Whose answer the site holds:
 *   none      blank or "Check"
 *   override  a person's, with a reason (D3)
 *   typed     a person's from before D3, with no source or "Entered by hand"
 *   rules     the lookup's, an adoption's, a certificate's or research's
 */
export function answerKind(site: Row): "none" | "override" | "typed" | "rules" {
  const v = site.permissibility?.trim();
  if (!v || v === "Check") return "none";
  const e = readFieldMeta(site.field_meta).fields.permissibility;
  if (e?.override) return "override";
  return !e || !e.source || e.source === BY_HAND ? "typed" : "rules";
}

/** "Permitted" that nobody has confirmed: the engine reads it as still to check, so the verdict is Marginal at best. */
export const permissionUnconfirmed = (site: Row): boolean => site.permissibility === "Permitted" && readFieldMeta(site.field_meta).fields.permissibility?.accepted === false;
