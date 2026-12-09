import { requireAdmin } from "@/lib/auth/session";
import { loadUsageReport } from "@/lib/spend/report.server";
import { fyLabel, parseFy, reportCsv, reportFilename } from "@/lib/spend/report";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * GET /admin/spend/export?fy=2026 → the usage report for that financial year
 * as CSV (Phase 5c-1). Admins with 2FA only (requireAdmin, then RLS on
 * api_usage). Every export is recorded in the audit log first; if that fails,
 * no file is sent.
 */
export async function GET(request: Request) {
  const me = await requireAdmin();
  const supabase = await createSupabaseServerClient();
  const now = new Date();
  const fy = parseFy(new URL(request.url).searchParams.get("fy"), now);
  const orgId = me.membership.orgId;

  const [org, rows] = await Promise.all([supabase.from("organisations").select("name").eq("id", orgId).maybeSingle(), loadUsageReport(supabase, orgId, fy, now)]);
  if (org.error || !org.data || !rows) {
    return new Response("Couldn't build the usage report. Try again.", { status: 500, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  }

  const audit = await supabase.rpc("log_event", {
    p_org_id: orgId,
    p_action: "export",
    p_entity: "api_usage",
    p_entity_id: orgId,
    p_detail: { report: "usage", fy: fyLabel(fy), rows: rows.length, format: "csv" },
  });
  if (audit.error) {
    console.error("usage export audit failed:", audit.error.code);
    return new Response("Couldn't record the export, so it wasn't created. Try again.", {
      status: 500,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  }

  // BOM so Excel reads the en dash and names as UTF-8.
  const body = "\uFEFF" + reportCsv(rows, fy, org.data.name as string, now);
  return new Response(body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${reportFilename(fy)}"`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
