"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Field, inputClass, Notice } from "@/components/ui";
import { createSiteAction, type NewSiteState } from "./actions";
import { AddressInput } from "./address-input";

const TYPES = [
  ["duplex", "Duplex (dual occupancy)"],
  ["townhouses", "Townhouses (3 to 12 dwellings)"],
] as const;

export function NewSiteForm({ researchAvailable }: { researchAvailable: boolean }) {
  const [state, action] = useActionState<NewSiteState, FormData>(createSiteAction, {});
  const v = state.values ?? {};
  const [devType, setDevType] = useState(v.devType === "townhouses" ? "townhouses" : "duplex");
  return (
    <form action={action} className="max-w-xl space-y-4" noValidate>
      {state.error && (
        <Notice tone="error">
          <p className="font-medium">{state.error}</p>
          {state.errors && (
            <ul className="mt-1 list-disc pl-5">
              {state.errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
        </Notice>
      )}
      <Field id="name" name="name" label="Site name" required defaultValue={v.name} autoComplete="off" />
      <AddressInput defaultValue={v.address} />
      <label className="flex min-h-11 items-start gap-3" data-testid="new-site-lookup">
        <input type="checkbox" name="lookup" className="mt-0.5 size-5 accent-olive" defaultChecked={v.lookup === undefined ? true : v.lookup === "on"} />
        <span>
          Look up planning controls when the site is created
          <span className="block text-sm text-olive/70">
            Free (NSW Planning Portal and cadastre) and takes about 20 seconds. Zoning, LEP, height, FSR, lot/DP, site area and hazards are filled in
            unconfirmed, with their sources.
          </span>
        </span>
      </label>
      <label className="flex min-h-11 items-start gap-3" data-testid="new-site-research">
        <input type="checkbox" name="research" className="mt-0.5 size-5 accent-olive" defaultChecked={v.research === "on"} disabled={!researchAvailable} />
        <span>
          Run research now
          <span className="block text-sm text-olive/70">
            {researchAvailable
              ? "Claude searches the web for the listing, LEP and DCP controls, constraints and comparable sales. Uses up to about A$12 of this month's research budget and finishes a few minutes after the site is created. Everything it finds arrives unconfirmed."
              : "Claude research isn't set up on this server."}
          </span>
        </span>
      </label>
      <fieldset className="space-y-2" data-testid="new-site-type">
        <legend className="font-medium">Development type</legend>
        {TYPES.map(([value, label]) => (
          <label key={value} className="flex min-h-11 items-center gap-3">
            <input type="radio" name="devType" value={value} className="size-5 accent-olive" checked={devType === value} onChange={() => setDevType(value)} />
            <span>{label}</span>
          </label>
        ))}
        <p className="text-sm text-olive/70">It can&apos;t be changed later.</p>
      </fieldset>
      {devType === "townhouses" && (
        <div className="space-y-1">
          <label htmlFor="dwellings" className="block font-medium">
            Number of dwellings
          </label>
          <select id="dwellings" name="dwellings" className={`${inputClass} max-w-40`} defaultValue={v.dwellings || "4"}>
            {Array.from({ length: 10 }, (_, i) => String(i + 3)).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="siteArea" name="siteArea" label="Site area (m²)" inputMode="decimal" defaultValue={v.siteArea} hint="Leave blank to use the lookup's" />
        <Field id="frontage" name="frontage" label="Frontage (m)" inputMode="decimal" defaultValue={v.frontage} />
      </div>
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" name="share" className="size-5 accent-olive" defaultChecked={v.share === "on"} />
        <span>Share with the organisation</span>
      </label>
      <p className="text-sm text-olive/70">
        Private sites are visible to you and the Admins only. Everything else starts from the organisation&apos;s defaults (townhouses use their own
        programme and costs); the planning controls start empty, or as the lookup found them, and stay marked unconfirmed until you confirm them.
      </p>
      <SubmitButton pendingLabel="Creating… (with the lookup, about 20 seconds)">Create site</SubmitButton>
    </form>
  );
}
