import Link from "next/link";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth/session";
import { countNew } from "@/lib/feedback/feedback-run";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Users | Sites | Councils | Feedback | Settings | Spend, shown at the top of each Admin page. Links only: each page checks requireAdmin() itself. */
export function AdminNav({ current }: { current: "users" | "sites" | "councils" | "feedback" | "settings" | "spend" }) {
  const items = [
    ["users", "/admin/users", "Users"],
    ["sites", "/admin/sites", "Sites"],
    ["councils", "/admin/councils", "Councils"],
    ["feedback", "/admin/feedback", "Feedback"],
    ["settings", "/admin/settings", "Settings"],
    ["spend", "/admin/spend", "Spend"],
  ] as const;
  return (
    <nav aria-label="Admin" className="flex gap-1 overflow-x-auto border-b-2 border-olive/10">
      {items.map(([key, href, label]) => (
        <Link
          key={key}
          href={href}
          aria-current={current === key ? "page" : undefined}
          className={`-mb-0.5 inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium ${
            current === key ? "border-olive text-olive" : "border-transparent text-olive/70 hover:text-olive"
          }`}
        >
          {label}
          {key === "feedback" && (
            <Suspense fallback={null}>
              <NewCount />
            </Suspense>
          )}
        </Link>
      ))}
    </nav>
  );
}

async function NewCount() {
  const me = await requireAdmin();
  const n = await countNew(await createSupabaseServerClient(), me.membership.orgId);
  if (!n) return null;
  return (
    <span className="ml-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-olive px-1.5 text-xs font-semibold text-cream" data-testid="new-feedback">
      {n}
      <span className="sr-only"> new</span>
    </span>
  );
}
