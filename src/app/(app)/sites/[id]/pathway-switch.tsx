/**
 * The pathway (Package A shows it; P4 makes it a choice). Two-dwelling sites
 * are Dual occupancy for now; Semi-detached (Torrens) is "coming soon".
 */
export function PathwaySwitch({ devType }: { devType: string | null }) {
  if (devType === "townhouses") {
    return (
      <span className="inline-flex min-h-11 items-center rounded-lg border-2 border-olive bg-olive px-3 text-sm font-medium text-cream" data-testid="pathway">
        Townhouses
      </span>
    );
  }
  if (devType !== "duplex") return null;
  return (
    <div role="group" aria-label="Pathway" className="flex flex-wrap gap-2" data-testid="pathway">
      <span aria-current="true" className="inline-flex min-h-11 items-center rounded-lg border-2 border-olive bg-olive px-3 text-sm font-medium text-cream">
        Dual occupancy
      </span>
      <button
        type="button"
        disabled
        aria-disabled="true"
        className="inline-flex min-h-11 cursor-not-allowed items-center rounded-lg border-2 border-olive/20 px-3 text-sm text-olive/60"
        title="Semi-detached (Torrens) is coming soon"
      >
        Semi-detached (Torrens) · coming soon
      </button>
    </div>
  );
}
