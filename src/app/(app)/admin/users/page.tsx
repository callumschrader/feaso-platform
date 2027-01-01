import type { Metadata } from "next";
import { Suspense } from "react";
import { Badge, SupabaseStatus } from "@/components/supabase-status";
import { getAuthUser, hasSignedIn } from "@/lib/auth/members";
import { readResetFailure } from "@/lib/auth/reset";
import type { Role } from "@/lib/auth/mfa";
import { requireAdmin } from "@/lib/auth/session";
import { twoFactorOn, twoFactorStatus } from "@/lib/auth/two-factor";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AdminNav } from "../admin-nav";
import { limitFor, loadUserLimits } from "@/lib/spend/limits";
import { EditMember, InviteForm, LimitForm, NewLinkForm, RemoveForm, ResetTwoFactor, RoleForm, SendResetForm } from "./member-controls";

export const metadata: Metadata = { title: "Users · Admin · JACulator" };

export default function AdminUsersPage() {
  return (
    <div className="space-y-10">
      <div className="space-y-4">
        <div>
          <p className="text-sm font-medium uppercase tracking-widest text-tan">Admin</p>
          <h1 className="text-3xl font-semibold">Users</h1>
        </div>
        <AdminNav current="users" />
      </div>
      <Suspense fallback={<p className="text-olive/70">Loading members…</p>}>
        <Members />
      </Suspense>
      <section aria-labelledby="system" className="space-y-3">
        <h2 id="system" className="text-xl font-semibold">
          System
        </h2>
        <Suspense fallback={<Badge tone="pending" label="Checking Supabase…" />}>
          <SupabaseStatus />
        </Suspense>
      </section>
    </div>
  );
}

const dateFmt = new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeStyle: "short", timeZone: "Australia/Sydney" });

async function Members() {
  const me = await requireAdmin();
  const supabase = await createSupabaseServerClient();

  const [{ data: org }, { data: rows, error }, limits] = await Promise.all([
    supabase.from("organisations").select("name").eq("id", me.membership.orgId).single(),
    supabase
      .from("memberships")
      .select("id, user_id, role, display_name, created_at")
      .eq("org_id", me.membership.orgId)
      .order("created_at"),
    loadUserLimits(supabase, me.membership.orgId),
  ]);
  if (error) throw new Error(`Couldn't load members: ${error.message}`);

  // Emails and sign-in status live in Supabase Auth (secret key, server only).
  const members = await Promise.all(
    (rows ?? []).map(async (row) => ({ ...row, auth: await getAuthUser(row.user_id as string) })),
  );

  return (
    <>
      <section aria-labelledby="members" className="space-y-4">
        <h2 id="members" className="text-xl font-semibold">
          {org?.name ?? "Organisation"} members ({members.length})
        </h2>
        <ul className="divide-y-2 divide-olive/10 rounded-lg border-2 border-olive/10 bg-white/50">
          {members.map((m) => {
            const isMe = m.user_id === me.id;
            const email = m.auth?.email ?? "(account missing)";
            const label = (m.display_name as string | null) ?? email;
            const invited = !m.auth || !hasSignedIn(m.auth);
            return (
              <li key={m.id as string} className="grid gap-3 p-4 md:grid-cols-[1fr_auto_auto] md:items-start">
                <div className="min-w-0">
                  <p className="font-medium">
                    {label}
                    {isMe && <span className="ml-2 text-sm text-olive/70">(you)</span>}
                  </p>
                  {m.display_name && <p className="break-all text-sm text-olive/80">{email}</p>}
                  <p className="mt-1 text-sm text-olive/70">
                    {invited
                      ? "Invited, not signed in yet"
                      : `Last signed in ${dateFmt.format(new Date(m.auth!.last_sign_in_at!))}`}
                    {m.auth && <span data-testid="two-factor-status">{` · ${twoFactorStatus(m.role as Role, m.auth)}`}</span>}
                  </p>
                  {(() => {
                    const failed = readResetFailure(m.auth?.app_metadata);
                    return failed && (
                      <p className="mt-1 text-sm font-medium text-[#8f3a25]" data-testid="reset-failed">
                        {`Password reset email couldn't be sent, ${dateFmt.format(new Date(failed.at))}: ${failed.why}`}
                      </p>
                    );
                  })()}
                  {invited && !isMe && <NewLinkForm membershipId={m.id as string} />}
                  {m.auth?.email && (
                    <div className="mt-2 flex flex-wrap items-start gap-2">
                      <EditMember membershipId={m.id as string} name={m.display_name as string | null} email={m.auth.email} isMe={isMe} />
                      {!invited && <SendResetForm membershipId={m.id as string} label={label} email={m.auth.email} />}
                      {!isMe && <ResetTwoFactor membershipId={m.id as string} label={label} on={twoFactorOn(m.auth)} />}
                    </div>
                  )}
                </div>
                <RoleForm membershipId={m.id as string} role={m.role as string} disabled={isMe} />
                {!isMe && <RemoveForm membershipId={m.id as string} label={label} />}
                {limits && m.role !== "viewer" && (
                  <LimitForm
                    membershipId={m.id as string}
                    role={m.role as string}
                    limit={limitFor(limits, m.user_id as string, m.role as string)}
                    analystDefault={limits.analystDefault}
                    spent={limits.spent.get(m.user_id as string) ?? 0}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="invite" className="space-y-4">
        <h2 id="invite" className="text-xl font-semibold">
          Invite someone
        </h2>
        <div className="rounded-lg border-2 border-olive/10 bg-white/50 p-4 sm:p-6">
          <InviteForm />
        </div>
      </section>
    </>
  );
}
