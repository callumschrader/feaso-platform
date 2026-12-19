import { fsrText, type FsrOption } from "@/lib/sites/planning-view";
import { PathwayRecommendation } from "./pathway-adopt";

/**
 * What each pathway's FSR allows, one line each, inside the Max FSR row (P2),
 * then the recommended pathway (every planning test and the RLV) with Adopt (P4).
 */
export function FsrOptions({ options }: { options: FsrOption[] }) {
  return (
    <div className="mt-1 space-y-1 text-sm text-olive">
      {options.length > 0 && (
        <ul className="space-y-1" data-testid="fsr-options">
          {options.map((o) => (
            <li key={o.pathway} data-pathway={o.pathway}>
              {o.label}: <span className="font-semibold tabular-nums">{fsrText(o)}</span> — {o.clause}
            </li>
          ))}
        </ul>
      )}
      <PathwayRecommendation />
    </div>
  );
}
