/** What the "Application and certificates" section shows (approvals.ts holds the answers themselves). Pure, tested. */
import { FLOOD_CATEGORIES } from "../pathways/cdc.ts";
import type { PathwayEvaluation } from "../pathways/types.ts";
import { dayText } from "../rules/label.ts";
import { readFloodCertification, readLodgement, readVariationCertificate, variationsNow } from "./approvals.ts";
import { EVIDENCE_NOTE, LOT_EVIDENCE_KINDS, lotsText, newLots, readLotEvidence } from "./lot-evidence.ts";
import { readFacts } from "./facts.ts";
import type { SiteBundle } from "./types.ts";

export function approvalsView(bundle: Pick<SiteBundle, "site">, ev: PathwayEvaluation | null, today: string) {
  const v = variationsNow();
  const f = readFacts(bundle.site.facts);
  const [lodgement, certificate, flood] = [readLodgement(bundle), readVariationCertificate(bundle), readFloodCertification(bundle)];
  const option = ev?.state === "evaluated" ? ev.options.find((o) => o.key === "dual_occ_torrens:CDC") : undefined;
  const e = readLotEvidence(bundle);
  const now = newLots(bundle);
  // Offered where it can settle something: the map was read, and the lots are still open.
  const ask = ev?.state === "evaluated" && ev.options.some((o) => o.lotsOpen?.fix.includes("evidence"));
  return {
    lots: e || ask ? { saved: e && `${e.text}${e.current ? "" : `. This was for other lots (${lotsText(e.evidence)}), so it no longer counts: record it again`}`, now: now && lotsText(now), evidence: e?.evidence ?? null, kinds: Object.entries(LOT_EVIDENCE_KINDS), max: EVIDENCE_NOTE.max } : null,
    lodgement,
    certificate,
    flood,
    sources: {
      lodgement: lodgement && `${f.lodgement?.source ?? ""}. ${lodgement.planned && lodgement.date < today ? "That day has passed, so today's rules apply: record the lodgement, or plan a new day." : lodgement.planned ? "Its options are tested on the rules expected that day, and nothing here counts as lodged." : "It keeps the rules of that day."}`,
      certificate: certificate && `${f.variationCertificate?.source ?? "Variation certificate"}: ${certificate.standards.map((s) => v.standards.find((x) => x.clause === s)?.label.toLowerCase() ?? s).join(", ")}${certificate.conditions ? `. Conditions: ${certificate.conditions}` : ""}`,
      flood: flood && (f.floodCertification?.source ?? null),
    },
    categories: FLOOD_CATEGORIES,
    standards: v.standards.map(({ clause, label, limit }) => ({ clause, label, limit })),
    needed: option?.certificate?.standards ?? [],
    max: v.max,
    from: dayText(v.from),
    open: today >= v.from,
  };
}
