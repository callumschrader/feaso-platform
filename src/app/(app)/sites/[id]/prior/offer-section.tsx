import { Section } from "@/components/feaso/bits";
import { sydneyDay } from "@/lib/rules/label";
import { readOffer } from "@/lib/sites/offer";
import { offerConditions } from "@/lib/sites/offer-conditions";
import { packBasis, packContent, priceTable } from "@/lib/sites/offer-pack";
import { offerRisks } from "@/lib/sites/offer-risks";
import { offerToken } from "@/lib/sites/offer-run";
import type { SitePageData } from "../site-data";
import { OfferPack } from "./offer-pack";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Sydney" });

/** The offer pack on Prior to offer (C3). Admins and Analysts only: it has the walk-away price. */
export function OfferSection({ data: d }: { data: SitePageData }) {
  const { bundle, results, stage } = d;
  const today = sydneyDay(new Date());
  const settings = readOffer(bundle);
  const conditions = offerConditions(bundle, stage.resolve, stage.evaluation, today);
  const risks = offerRisks(bundle, results, stage.resolve, stage.evaluation, today);
  const content = packContent(bundle, results, stage.resolve, stage.evaluation, today);
  const basis = content ? packBasis(content) : null;
  // What people typed that the PDF will print: a plain name can't be spotted by a rule, so a person looks.
  const typed = [
    bundle.site.name,
    ...conditions.filter((c) => c.include && c.edited).map((c) => c.text),
    ...conditions.filter((c) => c.include && c.from.startsWith("Lender terms, ")).map((c) => c.from),
    ...risks.filter((r) => r.edited).map((r) => r.mitigation),
    ...risks.filter((r) => r.key.startsWith("allowance:") || r.key.startsWith("flags:check:")).map((r) => `${r.title}: ${r.detail}`),
  ];
  return (
    <Section title="Offer pack" id="offer-pack" intro="Max offer, walk-away price, conditions and risks, worked out from the site. These margins affect the offer pack only, not the site's verdict.">
      <OfferPack
        // A changed site means changed suggestions, and an older page can't save: start again from what's stored.
        key={offerToken(bundle)}
        siteId={bundle.site.id}
        token={offerToken(bundle)}
        editable={d.editable}
        target={bundle.offer?.target_margin_pct ?? null}
        min={bundle.offer?.min_margin_pct ?? null}
        orgTarget={settings.orgTarget}
        prices={priceTable(bundle)}
        conditions={conditions}
        risks={risks}
        typed={typed}
        packs={(bundle.packs ?? []).map((p, i) => ({ id: p.id, version: p.version, saved: day(p.created_at), current: i === 0 && p.basis === basis }))}
      />
    </Section>
  );
}
