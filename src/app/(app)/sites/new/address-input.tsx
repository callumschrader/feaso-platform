"use client";

import { useRef, useState } from "react";
import { inputClass } from "@/components/ui";
import { suggestAddressesAction, type AddressSuggestion } from "./actions";

/**
 * Address with NSW address suggestions (Phase 5a). Typing a house number and
 * part of the street asks the server for matching NSW address points; picking
 * one fills the field. Typing any address still works: the suggestions only
 * help the planning lookup find the right point.
 */
export function AddressInput({ defaultValue }: { defaultValue?: string }) {
  const [value, setValue] = useState(defaultValue ?? "");
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const latest = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Asks for suggestions once typing pauses; only the latest answer is shown.
  const change = (next: string) => {
    setValue(next);
    if (timer.current) clearTimeout(timer.current);
    const n = ++latest.current;
    const q = next.trim();
    if (q.length < 5) {
      setSuggestions([]);
      setOpen(false);
      return;
    }
    timer.current = setTimeout(async () => {
      const found = await suggestAddressesAction(q).catch(() => []);
      if (n === latest.current) {
        setSuggestions(found);
        setOpen(found.length > 0);
      }
    }, 350);
  };

  const pick = (label: string) => {
    if (timer.current) clearTimeout(timer.current);
    latest.current++;
    setValue(label);
    setSuggestions([]);
    setOpen(false);
  };

  return (
    <div className="relative space-y-1">
      <label htmlFor="address" className="block text-sm font-medium">
        Address
      </label>
      <input
        id="address"
        name="address"
        className={inputClass}
        value={value}
        autoComplete="off"
        aria-describedby="address-hint"
        aria-expanded={open}
        aria-controls="address-suggestions"
        role="combobox"
        aria-autocomplete="list"
        onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
      />
      <p id="address-hint" className="text-sm text-olive/70">
        Start with the house number, e.g. &quot;43 Prince Edward Ave&quot;, then pick the NSW address.
      </p>
      {open && suggestions.length > 0 && (
        <ul id="address-suggestions" role="listbox" aria-label="Matching NSW addresses" className="absolute z-10 mt-1 w-full overflow-hidden rounded-md border-2 border-olive/25 bg-cream shadow-lg">
          {suggestions.map((s) => (
            <li key={s.label} role="option" aria-selected={false}>
              <button type="button" className="flex min-h-11 w-full items-center px-3 text-left hover:bg-olive/10 focus-visible:bg-olive/10" onClick={() => pick(s.label)}>
                {s.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
