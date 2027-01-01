"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Field, Notice, buttonClass, inputClass } from "@/components/ui";
import { EMAIL_LINKS_ENABLED } from "@/lib/auth/features";
import type { LimitChoice } from "@/lib/spend/limits";
import { inviteMember, newLink, removeMember, resetMemberTwoFactor, saveMember, sendReset, setLimit, setRole, type EditState } from "./actions";

const ROLE_HELP = {
  admin: "Admin: everything, plus users and settings. Needs 2FA.",
  analyst: "Analyst: create and edit their own sites, research, export, publish.",
  viewer: "Viewer: read shared sites and published reports only.",
};

export function CopyLink({ link, note }: { link: string; note?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2">
      {note && <p className="text-sm">{note}</p>}
      <div className="flex flex-col gap-2 sm:flex-row">
        <input readOnly value={link} aria-label="Invite link" className={`${inputClass} font-mono text-xs`} onFocus={(e) => e.target.select()} />
        <button
          type="button"
          className={buttonClass.secondary}
          onClick={async () => {
            await navigator.clipboard.writeText(link);
            setCopied(true);
          }}
        >
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
      <p className="text-xs text-olive/70">Invite links work once and expire after 24 hours. Anyone with the link can use it, so send it privately.</p>
    </div>
  );
}

export function InviteForm() {
  const [state, action] = useActionState(inviteMember, null);
  return (
    <form action={action} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="invite-email" name="email" type="email" label="Email" autoComplete="off" required />
        <Field id="invite-name" name="displayName" label="Name (optional)" autoComplete="off" />
      </div>
      <fieldset>
        <legend className="text-sm font-medium">Role</legend>
        <div className="mt-1 grid gap-1">
          {(Object.keys(ROLE_HELP) as (keyof typeof ROLE_HELP)[]).map((role) => (
            <label key={role} className="flex min-h-11 items-center gap-3">
              <input type="radio" name="role" value={role} defaultChecked={role === "analyst"} className="size-5 accent-olive" />
              <span className="text-sm">{ROLE_HELP[role]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {state?.error && <Notice tone="error">{state.error}</Notice>}
      {state?.link && (
        <Notice tone="success">
          <CopyLink link={state.link} note={state.note} />
        </Notice>
      )}
      {state?.note && !state.link && <Notice tone="success">{state.note}</Notice>}
      {state?.sentTo && <Notice tone="success">Invite emailed to {state.sentTo}.</Notice>}
      <div className="flex flex-wrap gap-2">
        <SubmitButton name="delivery" value="link" pendingLabel="Creating…">
          Create invite link
        </SubmitButton>
        {EMAIL_LINKS_ENABLED && (
          <SubmitButton name="delivery" value="email" variant="secondary" pendingLabel="Sending…">
            Send invite email
          </SubmitButton>
        )}
      </div>
      {!EMAIL_LINKS_ENABLED && (
        <p className="text-xs text-olive/70">Send the link to them yourself (email, text or Teams).</p>
      )}
    </form>
  );
}

export function RoleForm({ membershipId, role, disabled }: { membershipId: string; role: string; disabled: boolean }) {
  const [state, action] = useActionState(setRole, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="membershipId" value={membershipId} />
      <label className="sr-only" htmlFor={`role-${membershipId}`}>
        Role
      </label>
      <select id={`role-${membershipId}`} name="role" defaultValue={role} disabled={disabled} className={`${inputClass} w-auto`}>
        <option value="admin">Admin</option>
        <option value="analyst">Analyst</option>
        <option value="viewer">Viewer</option>
      </select>
      {!disabled && (
        <SubmitButton variant="secondary" pendingLabel="Saving…">
          Save
        </SubmitButton>
      )}
      {state?.error && <p role="alert" className="w-full text-sm text-olive">⚠ {state.error}</p>}
      {state?.ok && <p role="status" className="w-full text-sm text-olive/80">{state.ok}</p>}
    </form>
  );
}

/** This month's paid calls, and the limit on them. */
export function LimitForm({ membershipId, role, limit, analystDefault, spent }: { membershipId: string; role: string; limit: { choice: LimitChoice; aud: number | null }; analystDefault: number; spent: number }) {
  const [state, setState] = useState<Awaited<ReturnType<typeof setLimit>>>(null);
  const [choice, setChoice] = useState<LimitChoice>(limit.choice);
  const [amount, setAmount] = useState(limit.choice === "own" ? String(limit.aud) : "");
  const [pending, start] = useTransition();
  const id = `limit-${membershipId}`;
  return (
    <form
      className="flex flex-wrap items-center gap-2 md:col-span-full"
      data-testid="user-limit"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        start(async () => setState(await setLimit(null, form).catch(() => ({ error: "Couldn't save the limit. Try again." }))));
      }}
    >
      <input type="hidden" name="membershipId" value={membershipId} />
      <p className="w-full text-sm text-olive/80">
        Paid calls this month: A${spent.toFixed(2)}
        {limit.aud === null ? ", no limit" : ` of A$${limit.aud}`}
      </p>
      <label className="text-sm font-medium" htmlFor={id}>
        Monthly limit
      </label>
      <select id={id} name="choice" value={choice} onChange={(e) => setChoice(e.target.value as LimitChoice)} className={`${inputClass} w-auto!`}>
        <option value="default">{role === "analyst" ? `Default (A$${analystDefault})` : "Default (no limit)"}</option>
        <option value="own">Their own</option>
        <option value="none">No limit</option>
      </select>
      {choice === "own" && (
        <input name="amount" inputMode="numeric" aria-label="Their monthly limit in A$" placeholder="A$" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inputClass} w-28!`} />
      )}
      <button type="submit" className={buttonClass.secondary} disabled={pending}>
        {pending ? "Saving…" : "Save limit"}
      </button>
      {state?.error && <p role="alert" className="w-full text-sm text-olive">⚠ {state.error}</p>}
      {state?.ok && <p role="status" className="w-full text-sm text-olive/80">{state.ok}</p>}
    </form>
  );
}

export function NewLinkForm({ membershipId }: { membershipId: string }) {
  const [state, action] = useActionState(newLink, null);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="membershipId" value={membershipId} />
      {state?.link ? (
        <CopyLink link={state.link} />
      ) : (
        <SubmitButton variant="quiet" className="-ml-3" pendingLabel="Creating…">
          New invite link
        </SubmitButton>
      )}
      {state?.error && <p role="alert" className="text-sm">⚠ {state.error}</p>}
    </form>
  );
}

/** Name and email. Stays open after an email change, to offer the notice to the old address. */
export function EditMember({ membershipId, name, email, isMe }: { membershipId: string; name: string | null; email: string; isMe: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<EditState>(null);
  const [typed, setTyped] = useState({ name: name ?? "", email });
  const [pending, start] = useTransition();
  const moved = typed.email.trim().toLowerCase() !== email.toLowerCase();
  const id = `edit-${membershipId}`;
  return (
    <>
      <button
        type="button"
        className={buttonClass.secondary}
        data-testid="edit-member"
        onClick={() => {
          setState(null);
          setTyped({ name: name ?? "", email });
          dialog.current?.showModal();
        }}
      >
        Edit
      </button>
      <dialog ref={dialog} aria-label={`Edit ${name ?? email}`} className="m-auto max-h-[92vh] w-[min(32rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl bg-cream p-5 text-olive backdrop:bg-olive/50" data-testid="edit-dialog">
        <form
          className="space-y-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            start(async () => setState(await saveMember(null, form).catch(() => ({ error: "Couldn't reach the server. Reload to see what was saved." }))));
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xl font-semibold">Edit member</h2>
            <button type="button" className={buttonClass.quiet} onClick={() => dialog.current?.close()}>
              Close
            </button>
          </div>
          <input type="hidden" name="membershipId" value={membershipId} />
          <input type="hidden" name="nameWas" value={name ?? ""} />
          <input type="hidden" name="emailWas" value={email} />
          <Field id={`${id}-name`} name="name" label="Name" autoComplete="off" maxLength={80} value={typed.name} onChange={(e) => setTyped({ ...typed, name: e.target.value })} />
          <Field
            id={`${id}-email`}
            name="email"
            type="email"
            label="Email"
            autoComplete="off"
            readOnly={isMe}
            hint={isMe ? "You can't change your own email here. Ask another Admin." : "They sign in with this. Their password and 2FA stay the same."}
            value={typed.email}
            onChange={(e) => setTyped({ ...typed, email: e.target.value })}
          />
          {moved && <Field id={`${id}-code`} name="code" label="Your 2FA code" inputMode="numeric" autoComplete="one-time-code" hint="The 6 digits from your own authenticator app." />}
          {state?.error && <Notice tone="error">{state.error}</Notice>}
          {state?.ok && (
            <Notice tone="success">
              <p>{state.ok}</p>
              {state.notice && (
                <p className="mt-2" data-testid="change-notice">
                  {state.notice.href ? (
                    <>
                      {state.notice.failed ? "The notice to their old address couldn't be sent. Tell them yourself: " : "The app hasn't emailed their old address. Tell them yourself: "}
                      <a href={state.notice.href} className="break-all font-medium underline">
                        {`Email ${state.notice.to}`}
                      </a>
                    </>
                  ) : (
                    `We've told them at their old address, ${state.notice.to}.`
                  )}
                </p>
              )}
            </Notice>
          )}
          <button type="submit" className={buttonClass.primary} disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </button>
        </form>
      </dialog>
    </>
  );
}

export function SendResetForm({ membershipId, label, email }: { membershipId: string; label: string; email: string }) {
  const [state, action] = useActionState(sendReset, null);
  return (
    <form
      action={action}
      data-testid="send-reset"
      onSubmit={(e) => {
        if (!window.confirm(`Send ${label} a password reset email, to ${email}? Their current password works until they choose a new one.`)) e.preventDefault();
      }}
    >
      <input type="hidden" name="membershipId" value={membershipId} />
      <SubmitButton variant="secondary" pendingLabel="Sending…">
        Send password reset
      </SubmitButton>
      {state?.error && <p role="alert" className="mt-1 text-sm">⚠ {state.error}</p>}
      {state?.ok && <p role="status" className="mt-1 text-sm">{state.ok}</p>}
    </form>
  );
}

/** Stays mounted once it's done, so the answer still shows when 2FA is no longer on. */
export function ResetTwoFactor({ membershipId, label, on }: { membershipId: string; label: string; on: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<Awaited<ReturnType<typeof resetMemberTwoFactor>>>(null);
  const [pending, start] = useTransition();
  if (!on && !state) return null;
  return (
    <>
      {on && (
        <button
          type="button"
          className={buttonClass.secondary}
          data-testid="reset-2fa"
          onClick={() => {
            setState(null);
            dialog.current?.showModal();
          }}
        >
          Reset 2FA
        </button>
      )}
      <dialog ref={dialog} aria-label={`Reset 2FA for ${label}`} className="m-auto max-h-[92vh] w-[min(32rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl bg-cream p-5 text-olive backdrop:bg-olive/50" data-testid="reset-2fa-dialog">
        <form
          className="space-y-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            start(async () => setState(await resetMemberTwoFactor(null, form).catch(() => ({ error: "Couldn't reach the server. Reload to see whether it was reset." }))));
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xl font-semibold">{`Reset 2FA for ${label}?`}</h2>
            <button type="button" className={buttonClass.quiet} onClick={() => dialog.current?.close()}>
              Close
            </button>
          </div>
          {state?.ok ? (
            <Notice tone="success">{state.ok}</Notice>
          ) : (
            <>
              <p>For a lost or replaced phone. It signs them out everywhere and removes their authenticator. Until they set it up again, their password alone is enough to sign in.</p>
              <p>First make sure the request is really from them, by phone or in person. If someone else may know their password, send a password reset too.</p>
              <input type="hidden" name="membershipId" value={membershipId} />
              <Field id={`reset-2fa-${membershipId}`} name="code" label="Your 2FA code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} hint="The 6 digits from your own authenticator app, not theirs." />
              {state?.error && <Notice tone="error">{state.error}</Notice>}
              <button type="submit" className={buttonClass.primary} disabled={pending}>
                {pending ? "Resetting…" : "Reset 2FA"}
              </button>
            </>
          )}
        </form>
      </dialog>
    </>
  );
}

export function RemoveForm({ membershipId, label }: { membershipId: string; label: string }) {
  const [state, action] = useActionState(removeMember, null);
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm(`Remove ${label}? They lose access immediately and can't sign in. You can re-invite them later.`)) {
          e.preventDefault();
        }
      }}
    >
      <input type="hidden" name="membershipId" value={membershipId} />
      <SubmitButton variant="danger" pendingLabel="Removing…">
        Remove
      </SubmitButton>
      {state?.error && <p role="alert" className="mt-1 text-sm">⚠ {state.error}</p>}
    </form>
  );
}
