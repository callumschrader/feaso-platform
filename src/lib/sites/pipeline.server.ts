import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ListQuery } from "./list";
import { loadPipeline, type Pipeline } from "./pipeline";

/** Server-only: the Sites list for the signed-in user. The secret key only answers "is it current?" for sites they can read. */
export async function sitesPipeline(user: { orgId: string; role: "admin" | "analyst" | "viewer"; userId: string }, query: ListQuery): Promise<Pipeline> {
  return loadPipeline(await createSupabaseServerClient(), createSupabaseAdminClient(), user, query);
}
