"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { buttonClass } from "@/components/ui";
import { repliesRead } from "@/lib/feedback/seen";
import { deleteMineAction, markSeenAction, openScreenshotAction } from "./actions";

/** Opening My feedback reads its replies. The page keeps its "New reply" labels until it's next loaded. */
export function MarkSeen({ upTo }: { upTo: string }) {
  useEffect(() => {
    markSeenAction(upTo)
      .then((ok) => ok && repliesRead())
      .catch(() => {});
  }, [upTo]);
  return null;
}

export function OpenScreenshot({ id }: { id: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2">
      <button
        type="button"
        className={`${buttonClass.quiet} -ml-3 underline`}
        disabled={pending}
        onClick={() =>
          url
            ? setUrl(null)
            : start(async () => {
                const r = await openScreenshotAction(id).catch(() => null);
                setError(r?.ok ? null : (r?.error ?? "Couldn't open the screenshot. Try again."));
                setUrl(r?.ok ? r.url : null);
              })
        }
      >
        {pending ? "Opening…" : url ? "Hide screenshot" : "Show screenshot"}
      </button>
      {url && (
        // A private link that works for a minute: next/image would fetch and keep a copy.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="Screenshot sent with this feedback" className="max-h-[70vh] max-w-full rounded-md border-2 border-olive/10" />
      )}
      {error && (
        <p role="alert" className="text-sm">
          ⚠ {error}
        </p>
      )}
    </div>
  );
}

export function DeleteMine({ id }: { id: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div>
      <button
        type="button"
        className={buttonClass.danger}
        disabled={pending}
        onClick={() => {
          if (!window.confirm("Delete this feedback and its screenshot?")) return;
          start(async () => {
            const r = await deleteMineAction(id).catch(() => null);
            if (!r?.ok) setError(r?.error ?? "Couldn't delete it. Try again.");
            router.refresh();
          });
        }}
      >
        {pending ? "Deleting…" : "Delete"}
      </button>
      {error && (
        <p role="alert" className="mt-1 text-sm">
          ⚠ {error}
        </p>
      )}
    </div>
  );
}
