import { SourceLink } from "@/components/source-link";
import { BYDA_ITEM, BYDA_HINT, BYDA_URL } from "@/lib/sites/services";
import { priorHref } from "@/lib/sites/routes";

/** The checklist item keeps its stored name; the service it names is now Before You Dig (D4). */
export const checkLabel = (item: string): string => (item === BYDA_ITEM ? "Before You Dig (BYDA)" : item);

/** Where to lodge the enquiry, how, and where its files go (D4). `siteId` adds the way to the upload. */
export function BydaHint({ siteId }: { siteId?: string }) {
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-2" data-testid="byda-hint">
      <SourceLink url={BYDA_URL} label="Lodge a BYDA enquiry" />
      <span>{BYDA_HINT}</span>
      {siteId && (
        <a href={`${priorHref(siteId)}#services`} className="inline-flex min-h-11 items-center font-medium underline underline-offset-4">
          Upload the response
        </a>
      )}
    </p>
  );
}
