"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

export const WRONG = { ok: false as const, error: "Something went wrong. Try again." };

/** Runs a server action, shows its error, and reloads the page's data. */
export function useAction() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, then?: () => void) =>
    startTransition(async () => {
      const r = await fn().catch(() => WRONG);
      setError(r.ok ? null : r.error);
      if (r.ok) then?.();
      router.refresh();
    });
  return { run, pending, error, setError };
}
