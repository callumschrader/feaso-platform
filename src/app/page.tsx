import { Suspense } from "react";
import { connection } from "next/server";
import { checkSupabase } from "@/lib/supabase/health";

export default function Home() {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="w-full max-w-md text-center">
        <p className="text-sm font-medium uppercase tracking-widest text-tan">JAC Projects</p>
        <h1 className="mt-2 text-4xl font-semibold">Initial Feaso</h1>
        <p className="mt-2 text-lg text-olive/80">Phase 2 complete</p>
        <div className="mt-8">
          <Suspense fallback={<Badge tone="pending" label="Checking Supabase…" />}>
            <SupabaseStatus />
          </Suspense>
        </div>
      </div>
    </main>
  );
}

async function SupabaseStatus() {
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

function Badge({
  tone,
  label,
  detail,
}: {
  tone: keyof typeof tones;
  label: string;
  detail?: string;
}) {
  return (
    <div role="status" aria-live="polite">
      <span
        className={`inline-flex min-h-11 items-center gap-2 rounded-full border-2 px-5 font-medium ${tones[tone]}`}
      >
        <span aria-hidden="true">{tone === "ok" ? "●" : tone === "bad" ? "○" : "…"}</span>
        {label}
      </span>
      {detail && <p className="mt-3 text-sm text-olive/80 break-words">{detail}</p>}
    </div>
  );
}
