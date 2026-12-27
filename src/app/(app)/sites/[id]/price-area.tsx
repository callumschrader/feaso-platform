import { inputClass } from "@/components/ui";
import { UnconfirmedPill } from "@/components/feaso/bits";

/**
 * "for a home of about 154 m²", part of the price input itself (D3 preview
 * feedback). It starts at the product's floor area, unconfirmed, until the
 * person changes or accepts it; either way the pathways can be ranked.
 */
export function PriceArea({ id, value, confirmed, onChange, onConfirm }: { id: string; value: string; confirmed: boolean; onChange: (v: string) => void; onConfirm: (on: boolean) => void }) {
  const bad = value.trim() !== "" && !Number.isFinite(Number(value.replace(/[\s,]/g, "")));
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pb-2 text-sm" data-testid="price-area" data-confirmed={confirmed}>
      <label htmlFor={id} className="flex min-h-11 items-center gap-2">
        for a home of about
        <input id={id} inputMode="decimal" className={`${inputClass} w-24 text-right tabular-nums ${bad ? "border-[#a9472f]" : ""}`} value={value} aria-invalid={bad || undefined} onChange={(e) => onChange(e.target.value)} />
        m²
      </label>
      {!confirmed && <UnconfirmedPill title="The product's floor area: accept it, or enter the size this price is for" />}
      <label htmlFor={`${id}-ok`} className="flex min-h-11 items-center gap-2">
        <input id={`${id}-ok`} type="checkbox" className="size-5 accent-olive" checked={confirmed} onChange={(e) => onConfirm(e.target.checked)} />
        That&apos;s the right size
      </label>
    </div>
  );
}
