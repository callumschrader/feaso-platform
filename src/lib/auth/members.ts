import "server-only";
import type { User } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { buildConfirmLink } from "./links";

/**
 * Supabase Auth operations that need the secret key. Server only, and only
 * ever called after requireAdmin() (Admin role + 2FA session).
 * Membership rows themselves are written with the Admin's own RLS client so
 * RLS checks them and the audit log records the Admin as the actor.
 */

/** ~100 years: Supabase's way of saying "banned until further notice". */
const BAN_FOREVER = "876000h";

export async function getAuthUser(userId: string): Promise<User | null> {
  const { data } = await createSupabaseAdminClient().auth.admin.getUserById(userId);
  return data.user ?? null;
}

/** Small user base (≤ a few dozen), so a scan is fine. */
export async function findAuthUserByEmail(email: string): Promise<User | null> {
  const admin = createSupabaseAdminClient();
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`listUsers failed: ${error.message}`);
    const hit = data.users.find((u) => u.email?.toLowerCase() === email);
    if (hit) return hit;
    if (data.users.length < 200) return null;
  }
  return null;
}

export function isBanned(user: User): boolean {
  return Boolean(user.banned_until && new Date(user.banned_until).getTime() > Date.now());
}

/** Once true, a sign-in link would let an Admin sign in as this person. */
export function hasSignedIn(user: User): boolean {
  return Boolean(user.last_sign_in_at);
}

export function hasVerifiedTotp(user: User): boolean {
  return (user.factors ?? []).some((f) => f.factor_type === "totp" && f.status === "verified");
}

/** Creates the auth user and returns a copyable invite link. No email is sent. */
export async function createInviteLink(email: string, siteUrl: string) {
  const { data, error } = await createSupabaseAdminClient().auth.admin.generateLink({
    type: "invite",
    email,
    options: { redirectTo: `${siteUrl}/auth/confirm` },
  });
  if (error || !data.user) return { error: error?.message ?? "Could not create the invite." } as const;
  return {
    userId: data.user.id,
    link: buildConfirmLink(siteUrl, data.properties.hashed_token, "invite", "/auth/set-password"),
  } as const;
}

/**
 * Creates the auth user and has Supabase email the invite. Needs custom SMTP
 * for addresses outside the Supabase organisation, plus the Invite email
 * template pointing at /auth/confirm (dashboard settings only).
 */
export async function sendInviteEmail(email: string, siteUrl: string) {
  const { data, error } = await createSupabaseAdminClient().auth.admin.inviteUserByEmail(email, {
    redirectTo: `${siteUrl}/auth/confirm?next=/auth/set-password`,
  });
  if (error || !data.user) {
    // Don't leave a half-created user behind if the email step failed.
    const leftover = await findAuthUserByEmail(email);
    if (leftover && !leftover.last_sign_in_at) await deleteAuthUser(leftover.id);
    return { error: error?.message ?? "Could not send the invite." } as const;
  }
  return { userId: data.user.id } as const;
}

/**
 * A fresh one-time link for an existing user who has never signed in: an
 * invite link if they have never confirmed, otherwise a sign-in link. Refuses
 * anyone who has signed in, so no Admin can use a link to sign in as them.
 */
export async function createLinkForExistingUser(user: User, siteUrl: string) {
  if (hasSignedIn(user)) return { error: "They've already signed in. They use their existing password." } as const;
  const neverConfirmed = !user.email_confirmed_at;
  const type = neverConfirmed ? "invite" : "magiclink";
  const { data, error } = await createSupabaseAdminClient().auth.admin.generateLink({
    type,
    email: user.email!,
    options: { redirectTo: `${siteUrl}/auth/confirm` },
  });
  if (error) return { error: error.message } as const;
  return {
    link: buildConfirmLink(siteUrl, data.properties.hashed_token, neverConfirmed ? "invite" : "email", "/auth/set-password"),
  } as const;
}

export async function banAuthUser(userId: string) {
  const { error } = await createSupabaseAdminClient().auth.admin.updateUserById(userId, { ban_duration: BAN_FOREVER });
  return error ? { error: error.message } : {};
}

export async function unbanAuthUser(userId: string) {
  const { error } = await createSupabaseAdminClient().auth.admin.updateUserById(userId, { ban_duration: "none" });
  return error ? { error: error.message } : {};
}

export async function deleteAuthUser(userId: string) {
  await createSupabaseAdminClient().auth.admin.deleteUser(userId);
}
