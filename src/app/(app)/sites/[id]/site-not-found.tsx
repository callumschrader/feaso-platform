import Link from "next/link";

/**
 * Shown when a site doesn't exist or this person can't read it (RLS).
 * Deliberately the same message for both. Rendered by the page itself rather
 * than through notFound(): the page streams, and notFound() after streaming
 * starts leaves the server HTML empty and the status at 200 anyway.
 */
export function SiteNotFound() {
  return (
    <div className="space-y-3" data-testid="site-not-found">
      <h1 className="text-3xl font-semibold">Site not found</h1>
      <p className="text-olive/80">It doesn&apos;t exist, or you don&apos;t have access to it.</p>
      <Link href="/" className="inline-flex min-h-11 items-center font-medium underline underline-offset-4">
        Back to Sites
      </Link>
    </div>
  );
}
