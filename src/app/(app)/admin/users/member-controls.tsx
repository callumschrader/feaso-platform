"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Field, Notice, buttonClass, inputClass } from "@/components/ui";
import { EMAIL_LINKS_ENABLED } from "@/lib/auth/features";
import { inviteMember, newLink, removeMember, setRole } from "./actions";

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
        <p className="text-xs text-olive/70">Send the link to them yourself (email, text or Teams). Invite emails will come later.</p>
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
