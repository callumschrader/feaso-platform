"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { numberFromField } from "@/lib/sites/edit";
import { createSite } from "@/lib/sites/save";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type NewSiteState = { error?: string; errors?: string[]; values?: Record<string, string> };

export async function createSiteAction(_prev: NewSiteState, form: FormData): Promise<NewSiteState> {
  const user = await requireUser();
  const field = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" ? v : "";
  };
  const values = { name: field("name"), address: field("address"), siteArea: field("siteArea"), frontage: field("frontage"), share: field("share") };
  const db = await createSupabaseServerClient();
  const res = await createSite(
    db,
    { userId: user.id, orgId: user.membership.orgId, role: user.membership.role },
    {
      name: values.name,
      address: values.address,
      siteArea: numberFromField(values.siteArea),
      frontage: numberFromField(values.frontage),
      share: values.share === "on",
    },
  );
  if (!res.ok) return { error: res.error, errors: res.errors, values };
  redirect(`/sites/${res.siteId}`);
}
