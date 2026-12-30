import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { buttonClass, inputClass, Notice } from "@/components/ui";
import { getAuthUser } from "@/lib/auth/members";
import { requireAdmin } from "@/lib/auth/session";
import { IMPORTANCE_LABELS, IMPORTANCES, isFiltered, parseFilters, STATUS_LABELS, STATUSES, TYPE_LABELS, TYPES, type Filters } from "@/lib/feedback/feedback";
import { LIST_MAX, loadFeedback } from "@/lib/feedback/feedback-run";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { FeedbackItem } from "../../feedback/item";
import { AdminNav } from "../admin-nav";
import { Answer } from "./answer";

export const metadata: Metadata = { title: "Feedback · Admin · JACulator" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default function AdminFeedbackPage({ searchParams }: Props) {
  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <div>
          <p className="text-sm font-medium uppercase tracking-widest text-tan">Admin</p>
          <h1 className="text-3xl font-semibold">Feedback</h1>
        </div>
        <AdminNav current="feedback" />
      </div>
      <Suspense fallback={<p className="text-olive/70">Loading feedback…</p>}>
        <List searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function List({ searchParams }: Props) {
  const me = await requireAdmin();
  const db = await createSupabaseServerClient();
  const orgId = me.membership.orgId;
  const filters = parseFilters(await searchParams);
  const [list, members] = await Promise.all([loadFeedback(db, orgId, filters), db.from("memberships").select("user_id, display_name").eq("org_id", orgId).order("created_at")]);
  if (!list) return <Notice tone="error">Couldn&apos;t load the feedback. Reload to try again.</Notice>;
  // Names where set, else emails (Supabase Auth, server only). People since removed are looked up too.
  const names = new Map((members.data ?? []).map((m) => [m.user_id as string, m.display_name as string | null]));
  const ids = [...new Set([...names.keys(), ...list.rows.flatMap((r) => r.created_by ?? [])])];
  const people = new Map(await Promise.all(ids.map(async (id) => [id, names.get(id) ?? (await getAuthUser(id))?.email ?? "Unknown"] as const)));
  return (
    <>
      <FilterForm filters={filters} people={[...people]} />
      <p className="text-sm text-olive/80" role="status" data-testid="feedback-count">
        {list.total > LIST_MAX ? `Showing the newest ${LIST_MAX} of ${list.total}. Narrow the filters to see the rest.` : `${list.total} item${list.total === 1 ? "" : "s"}, newest first.`}
      </p>
      {list.rows.length === 0 ? (
        <Notice tone="info">{isFiltered(filters) ? "Nothing matches these filters." : "No feedback yet."}</Notice>
      ) : (
        <ul className="space-y-4" data-testid="admin-feedback">
          {list.rows.map((f) => (
            <FeedbackItem key={f.id} f={f} from={f.created_by ? people.get(f.created_by) : "Account deleted"}>
              <Answer id={f.id} status={f.status} reply={f.reply} seen={f.updated_at} screenshot={f.screenshot_state === "stored"} />
            </FeedbackItem>
          ))}
        </ul>
      )}
    </>
  );
}

/** A plain form that puts the filters in the address, so a list can be bookmarked. */
function FilterForm({ filters, people }: { filters: Filters; people: [string, string][] }) {
  const select = (name: "status" | "type" | "importance" | "user", label: string, options: [string, string][]) => (
    <label className="space-y-1 text-sm">
      <span className="block font-medium">{label}</span>
      <select name={name} defaultValue={filters[name] ?? ""} className={inputClass}>
        <option value="">All</option>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
  const date = (name: "from" | "to", label: string) => (
    <label className="space-y-1 text-sm">
      <span className="block font-medium">{label}</span>
      <input type="date" name={name} defaultValue={filters[name] ?? ""} className={inputClass} />
    </label>
  );
  return (
    // Keyed on the filters, so Clear empties the fields as well as the list.
    <form key={JSON.stringify(filters)} action="/admin/feedback" className="grid grid-cols-2 items-end gap-3 lg:grid-cols-6" data-testid="feedback-filters">
      {select("status", "Status", STATUSES.map((s) => [s, STATUS_LABELS[s]]))}
      {select("type", "Type", TYPES.map((t) => [t, TYPE_LABELS[t]]))}
      {select("importance", "Importance", IMPORTANCES.map((i) => [i, IMPORTANCE_LABELS[i]]))}
      {select("user", "Person", people)}
      {date("from", "From")}
      {date("to", "To")}
      <div className="col-span-full flex flex-wrap gap-2">
        <button type="submit" className={buttonClass.secondary}>
          Filter
        </button>
        {isFiltered(filters) && (
          <Link href="/admin/feedback" className={buttonClass.quiet}>
            Clear
          </Link>
        )}
      </div>
    </form>
  );
}
