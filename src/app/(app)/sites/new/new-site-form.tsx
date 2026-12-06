"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Field, Notice } from "@/components/ui";
import { createSiteAction, type NewSiteState } from "./actions";

export function NewSiteForm() {
  const [state, action] = useActionState<NewSiteState, FormData>(createSiteAction, {});
  const v = state.values ?? {};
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
      <Field id="address" name="address" label="Address" defaultValue={v.address} autoComplete="off" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="siteArea" name="siteArea" label="Site area (m²)" inputMode="decimal" defaultValue={v.siteArea} />
        <Field id="frontage" name="frontage" label="Frontage (m)" inputMode="decimal" defaultValue={v.frontage} />
      </div>
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" name="share" className="size-5 accent-olive" defaultChecked={v.share === "on"} />
        <span>Share with the organisation</span>
      </label>
      <p className="text-sm text-olive/70">
        Private sites are visible to you and the Admins only. Everything else starts from the organisation&apos;s defaults; the planning controls start
        empty and marked unconfirmed until you fill them in.
      </p>
      <SubmitButton pendingLabel="Creating…">Create site</SubmitButton>
    </form>
  );
}
