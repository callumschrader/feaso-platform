import type { ReactNode } from "react";
import { safeUrl, sourceLabel } from "@/lib/sites/format";

/**
 * A source link: http(s) only, opens in a new tab, never passes the page on
 * (rel="noopener noreferrer"). Labelled with the website's name unless a
 * label is given; a label that is itself a URL is replaced by the name.
 * Anything else (javascript:, data:, junk) shows as plain text, or nothing.
 */
export function SourceLink({ url, label, fallback = null, className }: { url: unknown; label?: ReactNode; fallback?: ReactNode; className?: string }) {
  const href = safeUrl(url);
  if (!href) return <>{label ?? fallback}</>;
  const text = typeof label === "string" && (!label.trim() || /^https?:\/\//i.test(label.trim())) ? null : label;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" title={href} className={className ?? "underline underline-offset-2"} data-testid="source-link">
      {text ?? sourceLabel(href)}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

/** Several source links, separated by " · ". */
export function SourceLinks({ urls }: { urls: unknown[] }) {
  const list = [...new Set(urls.map(safeUrl).filter((u): u is string => !!u))];
  return (
    <>
      {list.map((u, i) => (
        <span key={u}>
          {i > 0 && " · "}
          <SourceLink url={u} />
        </span>
      ))}
    </>
  );
}
