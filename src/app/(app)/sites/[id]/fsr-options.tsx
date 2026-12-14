import type { PathwayLines } from "@/lib/sites/pathways";
import { fsrText, type FsrOption } from "@/lib/sites/planning-view";

/**
 * What each pathway's FSR allows, one line each, inside the Max FSR row (P2),
 * then which pathway is best on every planning test and the RLV (P3).
 */
export function FsrOptions({ options, pathway }: { options: FsrOption[]; pathway: PathwayLines | null }) {
  if (!options.length && !pathway) return null;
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
      {pathway && (
        <div className="space-y-1 rounded bg-tan/15 px-2 py-1" data-testid="pathway-best">
          <p className="font-medium">{pathway.best}</p>
          {pathway.unlocks.map((u) => (
            <p key={u}>{u}</p>
          ))}
        </div>
      )}
    </div>
  );
}
