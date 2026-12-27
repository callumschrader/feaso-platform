import { readerUrl, sourceLabel } from "@/lib/sites/format";

/** Chip styling, in step with the app's secondary buttons (ui.tsx). 44 px tall on a phone. */
export const sourceChipClass =
  "inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border-2 border-olive/25 bg-white/70 px-3 align-middle text-sm font-medium text-olive no-underline hover:border-olive hover:bg-olive/5 sm:min-h-8";

function NewTabIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 2.5h4.5V7" />
      <path d="M13.5 2.5 7.5 8.5" />
      <path d="M12 9.5V13a.5.5 0 0 1-.5.5h-8A.5.5 0 0 1 3 13V5a.5.5 0 0 1 .5-.5H7" />
    </svg>
  );
}

/**
 * One source, as one chip: the website's name ("Domain", "NSW Legislation")
 * and a new-tab icon. http(s) only; opens in a new tab and never passes the
 * page on (rel="noopener noreferrer"). The full URL is only the hover
 * tooltip, never shown as text. `label` replaces the website name where a
 * better short name exists (e.g. "Map layer"). Anything that isn't an
 * http(s) link renders `fallback` (default nothing).
 */
export function SourceLink({ url, label, fallback = null }: { url: unknown; label?: string; fallback?: React.ReactNode }) {
  const href = readerUrl(url);
  if (!href) return <>{fallback}</>;
  const name = label?.trim() && !/^https?:\/\//i.test(label.trim()) ? label.trim() : sourceLabel(href);
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" title={href} className={sourceChipClass} data-testid="source-link">
      <span className="truncate">{name}</span>
      <NewTabIcon />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

/** Several sources as a row of chips (duplicates removed), wrapping on a phone. */
export function SourceLinks({ urls, fallback = null }: { urls: unknown[]; fallback?: React.ReactNode }) {
  const list = [...new Set(urls.map(readerUrl).filter((u): u is string => !!u))];
  if (!list.length) return <>{fallback}</>;
  return (
    <span className="inline-flex flex-wrap items-center gap-2" data-testid="source-links">
      {list.map((u) => (
        <SourceLink key={u} url={u} />
      ))}
    </span>
  );
}
