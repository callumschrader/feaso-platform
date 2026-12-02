import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { SubmitButton } from "@/components/submit-button";
import { requireUser } from "@/lib/auth/session";
import { signOut } from "../auth/actions";

/**
 * Signed-in area. The header reads the session, so it streams in behind a
 * Suspense boundary; each page also calls requireUser()/requireAdmin() itself
 * (layouts don't re-run on every navigation).
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="border-b-2 border-olive/10 bg-cream">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2">
          <Link href="/" className="flex min-h-11 flex-col justify-center leading-tight">
            <span className="text-xs font-medium uppercase tracking-widest text-tan">JAC Projects</span>
            <span className="text-lg font-semibold">Initial Feaso</span>
          </Link>
          <Suspense fallback={<div className="min-h-11 flex-1" />}>
            <HeaderNav />
          </Suspense>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">{children}</main>
    </>
  );
}

async function HeaderNav() {
  const user = await requireUser();
  const name = user.membership.displayName ?? user.email ?? "Account";
  return (
    <div className="flex flex-1 flex-wrap items-center justify-between gap-x-4">
      <nav aria-label="Main" className="flex items-center gap-1">
        <NavLink href="/">Sites</NavLink>
        {user.membership.role === "admin" && <NavLink href="/admin/users">Admin</NavLink>}
      </nav>
      <div className="flex items-center gap-1 text-sm">
        <span className="hidden text-olive/80 sm:inline">
          {name} · <span className="capitalize">{user.membership.role}</span>
        </span>
        <NavLink href="/auth/set-password">Password</NavLink>
        <form action={signOut}>
          <SubmitButton variant="quiet" pendingLabel="Signing out…">
            Sign out
          </SubmitButton>
        </form>
      </div>
    </div>
  );
}

function NavLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="inline-flex min-h-11 items-center rounded-md px-3 font-medium hover:bg-olive/5">
      {children}
    </Link>
  );
}
