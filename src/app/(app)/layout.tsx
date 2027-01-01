import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Menu } from "@/components/menu";
import { SubmitButton } from "@/components/submit-button";
import { requireUser } from "@/lib/auth/session";
import { FeedbackControl } from "./feedback/feedback-control";
import { signOut } from "../auth/actions";

/**
 * Signed-in area: the olive JACulator header (Package A1). The nav reads the
 * session, so it streams in behind a Suspense boundary; each page also calls
 * requireUser()/requireAdmin() itself (layouts don't re-run on every
 * navigation).
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="bg-olive text-cream">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2">
          <Link href="/" className="flex min-h-11 flex-col justify-center leading-tight">
            <span className="text-xl font-bold tracking-wide">JACulator</span>
            <span className="text-xs font-medium tracking-widest text-cream/75 uppercase">JAC Projects</span>
          </Link>
          <Suspense fallback={<div className="min-h-11 flex-1" />}>
            <HeaderNav />
          </Suspense>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-8">{children}</main>
    </>
  );
}

async function HeaderNav() {
  const user = await requireUser();
  const name = user.membership.displayName ?? user.email ?? "Account";
  return (
    <div className="flex flex-1 flex-wrap items-center justify-end gap-x-2 sm:justify-between">
      <nav aria-label="Main" className="flex items-center gap-1">
        <NavLink href="/">Sites</NavLink>
        <NavLink href="/precedents">Precedents</NavLink>
        {user.membership.role === "admin" && <NavLink href="/admin/users">Admin</NavLink>}
        <FeedbackControl className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-3 font-medium hover:bg-cream/10" compact />
      </nav>
      {/* Wide screens: name, Account settings and Sign out in the bar. Phones: an Account menu (opens without JavaScript; closes on outside tap and Escape). */}
      <div className="hidden items-center gap-1 text-sm sm:flex">
        <span className="text-cream/80">
          {name} · <span className="capitalize">{user.membership.role}</span>
        </span>
        <NavLink href="/account">Account settings</NavLink>
        <SignOut />
      </div>
      <Menu className="relative sm:hidden" summaryClassName="inline-flex min-h-11 items-center rounded-md px-3 font-medium hover:bg-cream/10" label="Account" testId="account-menu">
        <div className="absolute right-0 z-20 mt-1 w-60 space-y-1 rounded-lg bg-cream p-3 text-olive shadow-lg">
          <p className="text-sm break-words text-olive/80">
            {name} · <span className="capitalize">{user.membership.role}</span>
          </p>
          <Link href="/account" className="flex min-h-11 items-center rounded-md px-2 font-medium hover:bg-olive/5">
            Account settings
          </Link>
          <form action={signOut}>
            <SubmitButton variant="quiet" pendingLabel="Signing out…">
              Sign out
            </SubmitButton>
          </form>
        </div>
      </Menu>
    </div>
  );
}

function SignOut() {
  return (
    <form action={signOut}>
      <SubmitButton variant="quiet" pendingLabel="Signing out…" className="text-cream! hover:bg-cream/10">
        Sign out
      </SubmitButton>
    </form>
  );
}

function NavLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="inline-flex min-h-11 items-center rounded-md px-3 font-medium hover:bg-cream/10">
      {children}
    </Link>
  );
}
