import { connection } from "next/server";
import { checkSupabase } from "@/lib/supabase/health";

/** Supabase reachability badge (moved from the Phase 2 home page). Render inside <Suspense>. */
export async function SupabaseStatus() {
  await connection(); // run at request time, not at build time
  const status = await checkSupabase();

  switch (status.state) {
    case "connected":
      return <Badge tone="ok" label="Supabase: connected" />;
    case "not_connected":
      return <Badge tone="bad" label="Supabase: not connected" detail={status.reason} />;
    case "not_configured":
      return (
        <Badge
          tone="bad"
          label="Supabase: not connected"
          detail={`Not configured — set ${status.missing.join(" and ")} in .env.local`}
        />
      );
  }
}

const tones = {
  ok: "bg-olive text-cream border-olive",
  bad: "bg-transparent text-olive border-tan",
  pending: "bg-transparent text-tan border-tan",
} as const;

export function Badge({ tone, label, detail }: { tone: keyof typeof tones; label: string; detail?: string }) {
  return (
    <div role="status" aria-live="polite">
      <span className={`inline-flex min-h-11 items-center gap-2 rounded-full border-2 px-5 font-medium ${tones[tone]}`}>
        <span aria-hidden="true">{tone === "ok" ? "●" : tone === "bad" ? "○" : "…"}</span>
        {label}
      </span>
      {detail && <p className="mt-3 break-words text-sm text-olive/80">{detail}</p>}
    </div>
  );
}
