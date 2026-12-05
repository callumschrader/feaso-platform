/** Display helpers for the Sites list. Pure, unit-tested. */

export const SITE_STATUSES = ["screening", "full", "offer", "acquired", "not_proceeding"] as const;
export type SiteStatus = (typeof SITE_STATUSES)[number];

/** Pipeline labels from requirements.md 4.1. */
const STATUS_LABELS: Record<SiteStatus, string> = {
  screening: "Screening",
  full: "Full feasibility",
  offer: "Offer made",
  acquired: "Acquired",
  not_proceeding: "Not proceeding",
};

export function statusLabel(status: string): string {
  return STATUS_LABELS[status as SiteStatus] ?? "Unknown";
}

const updatedFmt = new Intl.DateTimeFormat("en-AU", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Australia/Sydney",
});

/** "5 Dec 2026, 8:41 pm" in Sydney time; "—" if missing or invalid. */
export function formatUpdated(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : updatedFmt.format(d);
}

/** Until the engine exists (Phase 4) every site shows this. */
export const VERDICT_PLACEHOLDER = "Not calculated";
