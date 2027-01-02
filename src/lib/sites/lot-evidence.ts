/**
 * A person's evidence that the new Torrens lots are acceptable, where no LEP
 * minimum settles it (owner, 2 Jan 2027): pre-DA advice, a planner's advice
 * or comparable approved lots, with its day and a note. The option can then be
 * ranked, and stays Marginal. Pure, tested; approvals-run.ts saves it.
 *
 * Kept in sites.field_meta.checks under its own entry, beside the other checks'
 * sources. It's for the lots as they were: other lots need it again. Viewers
 * can read it: no names or contact details.
 */
import { dayText } from "../rules/label.ts";
import { readFieldMeta, writeFieldMeta, type LotEvidence } from "./field-meta.ts";
import { noContacts } from "./lender.ts";
import { readProposedLots } from "./site-evidence.ts";
import type { SiteBundle } from "./types.ts";

export const LOT_EVIDENCE_ITEM = "New lots' size and pattern";
export const LOT_EVIDENCE_KINDS = { pre_da: "Pre-DA advice from the council", planner: "A planner's advice", comparable: "Comparable approved lots" } as const satisfies Record<LotEvidence["kind"], string>;
export const EVIDENCE_NOTE = { min: 10, max: 500 } as const;
/** The same lots, give or take a survey's rounding. */
const SAME = 0.01;

type Site = Pick<SiteBundle, "site">;
type Lots = Pick<LotEvidence, "areas" | "widths">;

/** The two new lots as the app has them: as proposed, else two equal halves. */
export function newLots(b: Site): Lots | null {
  const p = readProposedLots(b)?.value.lots;
  if (p) return { areas: [p[0].area, p[1].area], widths: [p[0].frontage, p[1].frontage] };
  const { site_area_m2: a, frontage_m: f } = b.site;
  return a && f ? { areas: [a / 2, a / 2], widths: [f / 2, f / 2] } : null;
}

const close = (a: readonly number[], b: readonly number[]) => a.every((v, i) => Math.abs(v - b[i]) <= Math.abs(b[i]) * SAME + 1e-9);
const n = (v: number) => v.toLocaleString("en-AU", { maximumFractionDigits: 2 });
export const lotsText = (l: Lots): string => `${n(l.areas[0])} and ${n(l.areas[1])} m², ${n(l.widths[0])} and ${n(l.widths[1])} m wide`;

/** What's recorded, and whether it's still for these lots. */
export function readLotEvidence(b: Site): { evidence: LotEvidence; text: string; current: boolean } | null {
  const e = readFieldMeta(b.site.field_meta).checks[LOT_EVIDENCE_ITEM]?.evidence;
  if (!e) return null;
  const now = newLots(b);
  return { evidence: e, text: `${LOT_EVIDENCE_KINDS[e.kind]}, ${dayText(e.date)}: ${e.note}`, current: !!now && close(now.areas, e.areas) && close(now.widths, e.widths) };
}

/** The site with the evidence saved, or taken off (`raw` null). */
export function planLotEvidence(bundle: SiteBundle, raw: unknown, ctx: { userId: string; at: string; today: string }): { ok: true; bundle: SiteBundle } | { ok: false; errors: string[] } {
  const meta = readFieldMeta(bundle.site.field_meta);
  if (raw === null) delete meta.checks[LOT_EVIDENCE_ITEM];
  else {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const errors: string[] = [];
    const kind = (Object.keys(LOT_EVIDENCE_KINDS) as LotEvidence["kind"][]).find((k) => k === r.kind);
    if (!kind) errors.push("Choose the kind of evidence");
    const d = typeof r.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? new Date(`${r.date}T00:00:00Z`) : null;
    const date = d && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === r.date && r.date <= ctx.today && r.date >= "2000-01-01" ? (r.date as string) : null;
    if (!date) errors.push("Give the day, today or earlier");
    const typed = typeof r.note === "string" ? r.note.trim() : "";
    const note = noContacts(typed, EVIDENCE_NOTE.max);
    if (note.replaceAll("[removed]", "").trim().length < EVIDENCE_NOTE.min) errors.push("Say what it says about the lots, in a few words");
    if (typed.length > EVIDENCE_NOTE.max) errors.push(`Keep the note under ${EVIDENCE_NOTE.max} characters`);
    const lots = newLots(bundle);
    if (!lots) errors.push("Enter the site area and frontage first");
    if (errors.length || !kind || !date || !lots) return { ok: false, errors };
    meta.checks[LOT_EVIDENCE_ITEM] = { source: `${LOT_EVIDENCE_KINDS[kind]}, ${dayText(date)}`, sourceUrl: null, accepted: true, runId: null, at: ctx.at, evidence: { kind, date, note, ...lots, by: ctx.userId } };
  }
  return { ok: true, bundle: { ...bundle, site: { ...bundle.site, field_meta: writeFieldMeta(meta) } } };
}
