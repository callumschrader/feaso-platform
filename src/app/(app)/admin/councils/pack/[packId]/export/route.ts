import { requireAdmin } from "@/lib/auth/session";
import { packToExport } from "@/lib/councils/publish-run";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * GET /admin/councils/pack/RANDWICK/export?version=2 → that version of the
 * rules as JSON (Package D5d). Admins with 2FA only. Public planning rules,
 * but still recorded first: no record, no file.
 */
export async function GET(request: Request, { params }: { params: Promise<{ packId: string }> }) {
  const me = await requireAdmin();
  const db = await createSupabaseServerClient();
  const { packId } = await params;
  const version = Number(new URL(request.url).searchParams.get("version"));
  const headers = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
  const pack = await packToExport(db, { userId: me.id, orgId: me.membership.orgId, role: me.membership.role }, packId, version);
  if (!pack) return new Response("That version isn't here.", { status: 404, headers: { ...headers, "content-type": "text/plain; charset=utf-8" } });
  const audit = await db.rpc("log_event", { p_org_id: me.membership.orgId, p_action: "export", p_entity: "rule_pack_versions", p_entity_id: me.membership.orgId, p_detail: { event: "export_pack", pack_id: pack.id, version: pack.version } });
  if (audit.error) {
    console.error("pack export audit failed:", audit.error.code);
    return new Response("Couldn't record the export, so it wasn't created. Try again.", { status: 500, headers: { ...headers, "content-type": "text/plain; charset=utf-8" } });
  }
  return new Response(`${JSON.stringify(pack, null, 2)}\n`, { headers: { ...headers, "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="${pack.id.toLowerCase()}-v${pack.version}.json"` } });
}
