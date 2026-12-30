"use client";

import { useEffect, useState, type ReactNode } from "react";
import { SubmitButton } from "@/components/submit-button";
import { openResetLink } from "./actions";

type Keys = { access: string; refresh: string };

/** Supabase's own email template: its link works in any browser, and hands the keys over after the #, which only the browser sees. Without them, `children`. */
export function EmailedLink({ children }: { children: ReactNode }) {
  const [keys, setKeys] = useState<Keys | null>(null);
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    const h = new URLSearchParams(window.location.hash.slice(1));
    const [access, refresh] = [h.get("access_token"), h.get("refresh_token")];
    // Out of the address bar and the history straight away.
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
    // React runs effects twice in development, and only the first run finds the keys: its timer has to stand, so no clean-up.
    setTimeout(() => {
      if (h.get("type") === "recovery" && access && refresh) setKeys({ access, refresh });
      setChecked(true);
    });
  }, []);
  if (keys) {
    return (
      <form action={openResetLink} className="space-y-4">
        <p>Continue to choose a new password.</p>
        <input type="hidden" name="access_token" value={keys.access} />
        <input type="hidden" name="refresh_token" value={keys.refresh} />
        <SubmitButton className="w-full" pendingLabel="Checking link…">
          Continue
        </SubmitButton>
      </form>
    );
  }
  return (
    <>
      {!checked && <p className="text-olive/70">Checking link…</p>}
      <div hidden={!checked}>{children}</div>
    </>
  );
}
