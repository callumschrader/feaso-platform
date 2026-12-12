"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { searchable } from "@/lib/planning/address";
import { searchAddresses } from "@/lib/planning/lookup";
import { serverFetch } from "@/lib/planning/server-fetch";
import { numberFromField } from "@/lib/sites/edit";
import { claudeConfigured, serverClaude } from "@/lib/research/client.server";
import { runPlanningLookup } from "@/lib/sites/planning-run";
import { executeResearch, startResearch } from "@/lib/sites/research-run";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { canCreate, createSite, removeHalfMadeSite } from "@/lib/sites/save";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type NewSiteState = { error?: string; errors?: string[]; values?: Record<string, string> };

export async function createSiteAction(_prev: NewSiteState, form: FormData): Promise<NewSiteState> {
  const user = await requireUser();
  const field = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" ? v : "";
  };
  const values = {
    name: field("name"),
    address: field("address"),
    siteArea: field("siteArea"),
    frontage: field("frontage"),
    share: field("share"),
    devType: field("devType") || "duplex",
    dwellings: field("dwellings"),
    lookup: field("lookup"),
    research: field("research"),
  };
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
      devType: values.devType,
      // Only townhouses take a dwelling count; the field is ignored for a duplex.
      dwellings: values.devType === "townhouses" ? numberFromField(values.dwellings) : undefined,
    },
    new Date(),
    // Only Admins may delete sites through RLS, so a half-made site is removed with the secret key.
    (siteId) => removeHalfMadeSite(createSupabaseAdminClient(), { userId: user.id, orgId: user.membership.orgId }, siteId),
  );
  if (!res.ok) return { error: res.error, errors: res.errors, values };
  // Planning lookup (5a): free; whatever it finds arrives unconfirmed. The site
  // exists either way, and its page shows how the lookup went.
  if (values.lookup === "on" && values.address.trim()) {
    try {
      await runPlanningLookup(db, { userId: user.id, orgId: user.membership.orgId, role: user.membership.role }, res.siteId, serverFetch);
    } catch (e) {
      console.error("new site planning lookup failed:", e instanceof Error ? e.message : "unknown");
    }
  }
  // Claude research (5c-2): reserved now, run after the redirect. A refusal
  // (budget, no key) leaves a failed run on the site page saying why.
  if (values.research === "on" && values.address.trim() && claudeConfigured()) {
    const actor = { userId: user.id, orgId: user.membership.orgId, role: user.membership.role };
    const secret = createSupabaseAdminClient();
    const siteId = res.siteId;
    const started = await startResearch(db, secret, actor, siteId);
    if (started.ok) {
      after(async () => {
        try {
          await executeResearch(db, secret, actor, siteId, started.runId, started.usageId, { claude: serverClaude(), fetchFn: serverFetch });
        } catch (e) {
          console.error("new site research failed:", e instanceof Error ? e.message : "unknown");
        }
      });
    }
  }
  redirect(`/sites/${res.siteId}`);
}

export type AddressSuggestion = { label: string };

/** Address suggestions for New site (NSW address points). Analysts and Admins only. */
export async function suggestAddressesAction(typed: string): Promise<AddressSuggestion[]> {
  const user = await requireUser();
  if (!canCreate({ userId: user.id, orgId: user.membership.orgId, role: user.membership.role })) return [];
  if (typeof typed !== "string" || typed.length > 200 || !searchable(typed)) return [];
  try {
    return (await searchAddresses(serverFetch, typed, 8)).map((m) => ({ label: m.label }));
  } catch {
    return [];
  }
}
