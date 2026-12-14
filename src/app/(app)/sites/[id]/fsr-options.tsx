import { fsrText, HIGHER_YIELD, type FsrOption } from "@/lib/sites/planning-view";

/** What each pathway's FSR allows, one line each, inside the Max FSR row (P2). */
export function FsrOptions({ options }: { options: FsrOption[] }) {
  if (!options.length) return null;
  return (
    <ul className="mt-1 space-y-1 text-sm text-olive" data-testid="fsr-options">
      {options.map((o) => (
        <li key={o.pathway} data-pathway={o.pathway}>
          {o.label}: <span className="font-semibold tabular-nums">{fsrText(o)}</span> — {o.clause}
          {o.higher && <span className="ml-2 inline-block rounded bg-tan/25 px-1.5 text-xs font-medium">{HIGHER_YIELD}</span>}
        </li>
      ))}
    </ul>
  );
}
