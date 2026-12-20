"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { buttonClass } from "@/components/ui";
import { removeOldFilesAction } from "./actions";

/** One click, as the owner asked: only files go, and the server checks the 90 days again. */
export function RemoveFiles({ siteId }: { siteId: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <span className="space-y-1 text-right">
      <button
        type="button"
        className={buttonClass.danger}
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const r = await removeOldFilesAction(siteId);
            setError(r.ok ? null : r.error);
            if (r.ok) router.refresh();
          })
        }
      >
        {pending ? "Removing…" : "Remove files"}
      </button>
      {error && (
        <span role="alert" className="block text-sm text-[#8f3a25]">
          {error}
        </span>
      )}
    </span>
  );
}
