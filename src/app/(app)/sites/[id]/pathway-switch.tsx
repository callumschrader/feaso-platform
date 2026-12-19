/** The pathway the feasibility models: the adopted one (P4), else the development type. It's changed by adopting an option. */
export function PathwaySwitch({ devType, adopted }: { devType: string | null; adopted?: string | null }) {
  if (devType !== "townhouses" && devType !== "duplex") return null;
  return (
    <span className="inline-flex min-h-11 items-center rounded-lg border-2 border-olive bg-olive px-3 text-sm font-medium text-cream" data-testid="pathway">
      {devType === "townhouses" ? "Townhouses" : (adopted ?? "Dual occupancy")}
    </span>
  );
}
