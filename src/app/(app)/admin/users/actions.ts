"use server";

import { revalidatePath } from "next/cache";
import { EMAIL_LINKS_ENABLED } from "@/lib/auth/features";
import { parseInvite, parseRole } from "@/lib/auth/invite";
import { changeNotice, noticeText } from "@/lib/auth/member-edit";
import { changeRole, editMember, sendChangeNotice, sendMemberReset, type Membership } from "@/lib/auth/member-run";
import {
  banAuthUser,
  createInviteLink,
  createLinkForExistingUser,
  deleteAuthUser,
  findAuthUserByEmail,
  getAuthUser,
  hasSignedIn,
  isBanned,
  sendInviteEmail,
  unbanAuthUser,
} from "@/lib/auth/members";
import { parseTotpCode } from "@/lib/auth/mfa";
import { getSiteUrl, requireAdmin, type Member } from "@/lib/auth/session";
import { tellTwoFactor } from "@/lib/auth/two-factor-notice";
import { resetTwoFactor } from "@/lib/auth/two-factor-run";
import { sendResetEmail } from "@/lib/auth/reset-email";
import { emailSender } from "@/lib/email/send";
import { loadSupportEmail } from "@/lib/feedback/support";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { saveUserLimit } from "@/lib/spend/limits";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type InviteState = { error?: string; link?: string; sentTo?: string; note?: string } | null;
export type RowState = { error?: string; link?: string; ok?: string } | null;

const PAGE = "/admin/users";

/** Loads a membership in the Admin's own org through RLS. */
async function loadMembership(me: Member, membershipId: unknown) {
  if (typeof membershipId !== "string" || !membershipId) return null;
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("memberships")
    .select("id, user_id, role, display_name")
    .eq("id", membershipId)
    .eq("org_id", me.membership.orgId)
    .maybeSingle();
  return data as Membership | null;
}

/**
 * Records a generated link as the calling Admin (action "share"). Never logs
 * the link, its token or the email. Callers withhold the link if this fails.
 */
async function logLink(orgId: string, membershipId: string, delivery: "link" | "email"): Promise<boolean> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("log_event", {
    p_org_id: orgId,
    p_action: "share",
    p_entity: "memberships",
    p_entity_id: membershipId,
    p_detail: { event: "access_link", delivery },
  });
  if (error) console.error("access link not recorded:", error.code);
  return !error;
}

const NOT_LOGGED = "The link couldn't be recorded in the audit log, so it isn't shown.";

export async function inviteMember(_prev: InviteState, form: FormData): Promise<InviteState> {
  const me = await requireAdmin();
  const parsed = parseInvite({
    email: form.get("email"),
    role: form.get("role"),
    displayName: form.get("displayName"),
    delivery: form.get("delivery"),
  });
  if (!parsed.ok) return { error: parsed.error };
  const { email, role, displayName } = parsed.value;
  // Where email isn't set up, always hand out a link.
  const delivery = EMAIL_LINKS_ENABLED ? parsed.value.delivery : "link";

  const supabase = await createSupabaseServerClient();
  const site = await getSiteUrl();
  const existing = await findAuthUserByEmail(email);

  let userId: string;
  let link: string | undefined;
  let createdNow = false;

  if (existing) {
    const { data: already } = await supabase
      .from("memberships")
      .select("id")
      .eq("org_id", me.membership.orgId)
      .eq("user_id", existing.id);
    if (already?.length) return { error: "That person is already a member." };
    userId = existing.id;
    if (isBanned(existing)) {
      const res = await unbanAuthUser(userId);
      if (res.error) return { error: `Couldn't restore the account: ${res.error}` };
    }
  } else if (delivery === "email") {
    const res = await sendInviteEmail(email, site);
    if ("error" in res) {
      return {
        error:
          "Supabase couldn't send the invite email. Use “Create invite link” instead.",
      };
    }
    userId = res.userId;
    createdNow = true;
  } else {
    const res = await createInviteLink(email, site);
    if ("error" in res) return { error: `Couldn't create the invite: ${res.error}` };
    userId = res.userId;
    link = res.link;
    createdNow = true;
  }

  // As the Admin, through RLS: the audit log records who added whom.
  const { data: added, error: memberError } = await supabase
    .from("memberships")
    .insert({ org_id: me.membership.orgId, user_id: userId, role, display_name: displayName })
    .select("id")
    .single();
  if (memberError) {
    if (createdNow) await deleteAuthUser(userId);
    return { error: `Couldn't add the membership: ${memberError.message}` };
  }

  revalidatePath(PAGE);

  if (existing) {
    const fresh = await getAuthUser(userId);
    if (!fresh) return { error: "Membership added, but the account couldn't be loaded." };
    // Someone who has signed in before has a password. No link: it would let
    // an Admin sign in as them.
    if (hasSignedIn(fresh)) {
      return { note: `${email} is a member again as ${role}. No link is needed: they sign in with their existing password.` };
    }
    const res = await createLinkForExistingUser(fresh, site);
    if ("error" in res) return { error: `Membership added, but no link was created: ${res.error}` };
    link = res.link;
  }

  const logged = await logLink(me.membership.orgId, added.id as string, link ? "link" : "email");
  if (!logged) {
    return {
      error: link
        ? `Membership added. ${NOT_LOGGED} Use “New invite link” to try again.`
        : "Invite emailed, but it couldn't be recorded in the audit log.",
    };
  }
  if (link) {
    return {
      link,
      note: `Send this link to ${email} privately. It works once and lets them join as ${role}.${
        existing ? " This account existed before, so it was restored." : ""
      }`,
    };
  }
  return { sentTo: email };
}

export async function newLink(_prev: RowState, form: FormData): Promise<RowState> {
  const me = await requireAdmin();
  const membership = await loadMembership(me, form.get("membershipId"));
  if (!membership) return { error: "Member not found." };
  const user = await getAuthUser(membership.user_id);
  if (!user?.email) return { error: "Account not found." };
  // Enforced here, not just by hiding the button: a link for someone who has
  // already signed in would let an Admin sign in as them.
  if (hasSignedIn(user)) return { error: "They've already signed in, so a new invite link can't be created." };
  const res = await createLinkForExistingUser(user, await getSiteUrl());
  if ("error" in res) return { error: `Couldn't create a link: ${res.error}` };
  if (!(await logLink(me.membership.orgId, membership.id, "link"))) return { error: NOT_LOGGED };
  return { link: res.link };
}

export async function setRole(_prev: RowState, form: FormData): Promise<RowState> {
  const me = await requireAdmin();
  const role = parseRole(form.get("role"));
  if (!role) return { error: "Choose a role." };
  const membership = await loadMembership(me, form.get("membershipId"));
  if (!membership) return { error: "Member not found." };
  if (membership.user_id === me.id) return { error: "You can't change your own role. Ask another Admin." };
  if (membership.role === role) return { ok: "No change." };

  const r = await changeRole(await createSupabaseServerClient(), { id: me.id, orgId: me.membership.orgId }, membership, role);
  if (!r.ok) return { error: r.error };

  revalidatePath(PAGE);
  return { ok: role === "admin" ? "Now an Admin. Unless 2FA is already on, they'll be asked to set it up at their next visit." : "Role saved." };
}

export type EditState = { error?: string; ok?: string; notice?: { to: string; href?: string; failed?: true } } | null;

/** Name and email. An email change asks for the Admin's 2FA code again. */
export async function saveMember(_prev: EditState, form: FormData): Promise<EditState> {
  const me = await requireAdmin();
  const membership = await loadMembership(me, form.get("membershipId"));
  if (!membership) return { error: "Member not found." };
  const r = await editMember(await createSupabaseServerClient(), createSupabaseAdminClient(), { id: me.id, orgId: me.membership.orgId }, membership, {
    name: form.get("name"),
    nameWas: form.get("nameWas"),
    email: form.get("email"),
    emailWas: form.get("emailWas"),
    code: form.get("code"),
  });
  revalidatePath(PAGE);
  if (!r.ok) return { error: r.error };
  if (!r.emailFrom || !r.emailTo) return { ok: r.changed ? "Saved." : "No change." };
  const { emailFrom: to, emailTo } = r;
  const support = await loadSupportEmail(createSupabaseAdminClient());
  const text = noticeText(to, emailTo, me.membership.displayName, support);
  // Not by itself for someone who never signed in: the old address may be a typo, and someone else's.
  const send = r.invited ? null : emailSender();
  const told = await sendChangeNotice(await createSupabaseServerClient(), { id: me.id, orgId: me.membership.orgId }, membership, send && (() => send({ to, ...text, replyTo: support })));
  return {
    ok: r.invited
      ? `Email changed to ${r.emailTo}. Any invite link they had no longer works: create a new one.`
      : `Email changed to ${r.emailTo}. Their password and 2FA are the same, and they stay signed in.`,
    notice: told === "sent" ? { to } : { to, href: changeNotice(to, text), ...(told === "failed" && { failed: true as const }) },
  };
}

export async function sendReset(_prev: RowState, form: FormData): Promise<RowState> {
  const me = await requireAdmin();
  const membership = await loadMembership(me, form.get("membershipId"));
  if (!membership) return { error: "Member not found." };
  const site = await getSiteUrl();
  const r = await sendMemberReset(await createSupabaseServerClient(), createSupabaseAdminClient(), { id: me.id, orgId: me.membership.orgId }, membership, (email) => sendResetEmail(email, site));
  revalidatePath(PAGE);
  return r.ok ? { ok: "Sent" } : { error: r.error };
}

/** For a lost phone: signs them out everywhere and removes their authenticator. Needs the Admin's own fresh code. */
export async function resetMemberTwoFactor(_prev: RowState, form: FormData): Promise<RowState> {
  const me = await requireAdmin();
  const membership = await loadMembership(me, form.get("membershipId"));
  if (!membership) return { error: "Member not found." };
  const code = parseTotpCode(form.get("code"));
  if (!code) return { error: "Enter the 6-digit code from your own authenticator app." };
  const r = await resetTwoFactor(await createSupabaseServerClient(), createSupabaseAdminClient(), { id: me.id, orgId: me.membership.orgId }, membership, code);
  const told = r.ok ? await tellTwoFactor(r.email, "reset") : null;
  revalidatePath(PAGE);
  if (!r.ok) return { error: r.error };
  const notice = { sent: "We've emailed them.", failed: "The email to them couldn't be sent, so tell them yourself.", off: "The app hasn't emailed them, so tell them yourself." }[told!];
  return { ok: `2FA reset, and they're signed out. ${membership.role === "admin" ? "They'll set it up again at their next sign-in." : "At their next sign-in they can set it up again or leave it off."} ${notice}` };
}

/** A person's own monthly limit on paid calls, or back to their role's default. */
export async function setLimit(_prev: RowState, form: FormData): Promise<RowState> {
  const me = await requireAdmin();
  const membership = await loadMembership(me, form.get("membershipId"));
  if (!membership) return { error: "Member not found." };
  if (membership.role === "viewer") return { error: "Viewers can't make paid calls." };
  const r = await saveUserLimit(await createSupabaseServerClient(), me.membership.orgId, membership.user_id, form.get("choice"), form.get("amount"));
  if (!r.ok) return { error: r.error };
  revalidatePath(PAGE);
  return { ok: "Limit saved." };
}

/** Remove = delete the membership (instant loss of access via RLS) + ban the sign-in. */
export async function removeMember(_prev: RowState, form: FormData): Promise<RowState> {
  const me = await requireAdmin();
  const membership = await loadMembership(me, form.get("membershipId"));
  if (!membership) return { error: "Member not found." };
  if (membership.user_id === me.id) return { error: "You can't remove yourself." };

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("memberships").delete().eq("id", membership.id).select("id");
  if (error) {
    return { error: /at least one admin/i.test(error.message) ? "The organisation must keep at least one Admin." : error.message };
  }
  if (!data?.length) return { error: "Couldn't remove the member." };

  const ban = await banAuthUser(membership.user_id);
  revalidatePath(PAGE);
  if (ban.error) {
    return { error: `Removed from the organisation, but blocking sign-in failed (${ban.error}). They have no data access. Try again or block them in the Supabase dashboard.` };
  }
  return { ok: "Removed." };
}
