# Package: optional two-factor (2FA)

Status: **approved by the owner** (1 Jan 2027, branch `package-optional-2fa`). Built the same day. The owner checked the preview. The migration is applied to staging and production (1 Jan 2027). One small migration. No recalculation, backfill or `LIST_VERSION` change.

## 1. The rule

| Role | 2FA | Can turn it off? |
| --- | --- | --- |
| Admin | Required, as now | No |
| Analyst, Viewer | Optional, encouraged | Yes, with a current code |

Anyone with 2FA on gives a code at each new sign-in, whether by password, sign-in link or reset link. The app asks, and the database refuses data until it's given.

- **Made an Admin:** must set it up at their next visit, as now.
- **No longer an Admin:** it stays on, and they may now turn it off.

## 2. Where people find it (for the help guide)

**Account settings → Two-factor authentication**, at `https://jaculator.au/account`.

- **Computer:** "Account settings" at the top right, between your name and "Sign out". It replaces today's "Password" link.
- **Phone:** tap "Account" at the top, then "Account settings".

The page has two sections:
- **Password:** "Change password", which opens today's Password page.
- **Two-factor authentication:** "On" or "Off", and one button:
  - Off: "Turn on two-factor authentication" → QR code and key → first code → "On".
  - On: "Turn off two-factor authentication" → current code → "Off".
  - Admins see "On. Required for Admins" and no button.

Turning it on signs the person out on their other devices (Supabase does this). The page says so first.

**The banner**, at the top of the Sites page, for Analysts and Viewers with 2FA off:

> **Protect your account with two-factor authentication.** A code from your phone stops anyone who gets hold of your password. It takes about two minutes.
> [Set it up] [Not now]

"Not now" hides it for good on every device; Account settings still says "Off. We recommend turning it on". The choice is saved on the person's sign-in account, so it needs no new column.

**In the authenticator app** the entry is called "Initial Feaso (JAC Projects)" today. New set-ups will say "JACulator". Existing entries keep the old name and still work.

## 3. Admin → Users

- **Status for everyone:** "2FA on", "2FA off (optional)", "2FA needed, not set up yet" (Admins), or "2FA reset, not set up again yet".
- **"Reset 2FA"** for anyone with it on, except yourself. A dialog names the person and asks for your own current code. Then, in order:
  1. Recorded in the audit log. If that fails, nothing happens.
  2. They're signed out everywhere.
  3. Their authenticator is removed.
  4. They're emailed.
- **If a step fails,** the Admin is told which, it's recorded, and the button can be pressed again.
- **At their next sign-in** they're taken to set-up. Admins can't skip it. Analysts and Viewers also get "Leave it off", since it's optional for them.
- **Refused** for someone who also belongs to another organisation, as email changes are.

**Why sign them out:** removing an authenticator leaves a signed-in phone signed in. Whoever holds a lost phone could then set up their own authenticator. Supabase has no Admin call for this, so the migration adds one.

**What a reset can't do:** after it, the password alone is enough until they set 2FA up again. If the password may also be known, press "Send password reset" too. Confirm by phone or in person that the request is really from them.

**Emails** (owner, 1 Jan 2027: yes), from `support@jaculator.au`: a short notice when 2FA is turned on, turned off or reset, so a change someone didn't make gets noticed. It uses the sender already live, on production only. A failed notice never undoes the change.

**Audit:** `two_factor_on`, `two_factor_off`, `two_factor_reset` and `two_factor_reset_failed`, as `share` on `memberships` like the other account events. Never a code or key.

## 4. Landing on the page you asked for

`requireUser` (`src/lib/auth/session.ts:81`) sends people to `/auth/mfa` without saying where they were going. The 2FA page already accepts `?next=`.

- `proxy.ts` passes the requested page and its query on in a request header, always overwriting anything the browser sent.
- `requireUser` adds it as `?next=`, through `safeNextPath`, which will also refuse `/auth/mfa` itself so it can't loop.
- The same covers Analysts and Viewers with 2FA on, and the sign-in redirect.

## 5. The migration

`20270101094120_optional_two_factor`. No new table or column.

1. **`private.org_role`** (every access rule goes through it):
   - Has a working authenticator: a role only if this session used a code.
   - Has none: Analysts and Viewers as today; an Admin gets nothing.

   So a stolen password can't read data straight from the database's API. The Admin half is slightly stricter than now: after a reset, an Admin session still open elsewhere loses data at once, instead of within the hour.
2. **`public.end_sessions(p_user)`**: signs one person out everywhere. Only the server's secret key may call it.

Checked on staging, read only (1 Jan 2027): the function's owner can read authenticators and delete sessions, both lookups are indexed, and deleting a session removes its refresh tokens.

**Order: migration just before the merge.** My earlier note said app first. Migration first is better: nobody can turn 2FA on before the database enforces it, and Reset needs the new function. The one risk is an Analyst or Viewer who already has an authenticator (a former Admin), because today's app can't ask them for a code. Before the production push I'd count them, read only, with your approval. Expected: none. Staging has none.

**Undo:** a new migration restoring today's `org_role`. The app keeps working.

## 6. What gets built

| Part | Where |
| --- | --- |
| The rule for all roles | `mfa.ts`, `session.ts`. If Supabase can't say whether 2FA is on, the page shows an error, never "off" |
| Account page, turn on and off | `src/app/(app)/account/`; set-up form shared with `/auth/mfa` |
| Banner | Sites page |
| Status and reset | `admin/users/`, `member-run.ts` |
| `?next=` | `proxy.ts`, `session.ts`, `paths.ts` |
| Password page | Asks for the code first if 2FA is on: Supabase refuses the change otherwise |
| Signed out elsewhere | See below |

- **A loop to prevent:** when 2FA is turned on or reset, other devices hold a session that has ended but looks valid for up to an hour. Sign-in would bounce them back and forth. A small route clears the dead session first, then shows sign-in.
- **Speed:** every page asks Supabase about the session once. It runs alongside the membership check, so it should add little. (Changed in the build: the plan had it only for people without a code this session, but one given a code before a reset would have stayed in for up to an hour.)
- **Known limit:** after a reset, an Analyst's or Viewer's session already open on a lost phone is refused by the app at once, but could still reach data straight through the database's API for up to an hour. "Remove" cuts access at once if that matters.

## 7. Tests

- **Unit:** the rule for every role and state; `?next=` (query kept, other sites refused, no loop); a forged header ignored; banner shown and dismissed; an Admin can't turn 2FA off; reset order and each failure.
- **Staging, database:** an Analyst and a Viewer with 2FA on read and write nothing, files included, until the code; without 2FA nothing changes; an Admin whose authenticator was removed loses access at once; only the secret key can call `end_sessions`; a reset really ends the sessions.
- **Staging, pages:** the code page and return for each role; Account settings; status and Reset for Admins only; a dead session reaches sign-in without looping.
- **Before pushing:** unit tests, lint and type check side by side, then the full staging suite once, on its own.

## 8. Order of work

1. You approve this plan.
2. I write the migration, do the staging dry run, show you, and **wait**. Then push to staging and regenerate types.
3. Build and test. Full suite once. Update docs and `CLAUDE.md`. Push for preview.
4. You check the preview (§9).
5. Production: the read-only count and the dry run, shown to you, and **wait**. Push only on your approval in chat.
6. You merge straight after. Then the production checks (§10).

## 9. Preview steps

Use the preview link I give you. It uses staging, so your live account isn't touched. No emails are sent from previews. You need your staging Admin, one staging Analyst, and two browsers (A and B).

1. **Analyst, browser A:** sign in. The banner is on Sites. Press "Not now", reload: it's gone.
2. **Same Analyst, browser B:** sign in with the password. No banner here either.
3. **Browser A:** Account settings (top right) → "Turn on two-factor authentication". Scan, enter the code. It says "On". The app entry is called "JACulator".
4. **Browser B:** open any page. You're asked to sign in again, with no endless loading.
5. **Browser B:** open `<preview>/precedents` while signed out. Sign in, give the code: you land on **Precedents**, not Sites.
6. **On a phone:** Account → Account settings shows the same page.
7. **Admin, browser A** (sign the Analyst out first): open `<preview>/admin/settings` signed out. Sign in and give the code: you land on **Settings**.
8. **Admin → Account settings:** "On. Required for Admins", with no off button.
9. **Admin → Users:** every member shows a 2FA status. Your own row has no "Reset 2FA".
10. **The Analyst's row → Reset 2FA:** a wrong code is refused. The right code works, and the status reads "2FA reset, not set up again yet".
11. **Browser B:** the Analyst is signed out. Sign in: set-up appears, with "Leave it off". Set it up again.
12. **Analyst → Account settings → Turn off:** a wrong code is refused; the right one turns it off. Sign out and in: no code asked.

## 10. Production checks, after the merge

1. Sign in as usual with your code.
2. With a spare-address test member: turn 2FA on, reset it from Admin → Users, and see both emails arrive. Remove the member.
3. Sign out, open `https://jaculator.au/precedents`, sign in: you land on Precedents.

## 11. Not locking yourself out (nothing to build)

**Owner, 1 Jan 2027:** adding a second Admin account of their own on a separate device, and securing the Supabase account. Step 4 is the documented last resort.

You can't reset your own 2FA, and if you're the only Admin nobody else can. My recommendation, in order:

1. **A second Admin. Do this first.** Ideally someone you trust fully, since an Admin sees every site, spend and user. Otherwise a second account of your own, on a different email, with its authenticator on a **different device** and its password in your password manager. Either one can press "Reset 2FA" for the other.
2. **Secure your Supabase account.** It's the last resort, so it mustn't depend on the same phone. At supabase.com → Account → Security: turn on its 2FA, save its 10 recovery codes in your password manager and on paper, and add a second authenticator on another device.
3. **A copy of your JACulator authenticator.** When you next set 2FA up, scan the QR code on two devices, or save the key shown under it. Today's key can't be shown again, so this waits until the second Admin can reset you. Keeping the key beside your password makes that password manager the one thing to protect.
4. **The last-resort path,** which I'd put in the docs:
   1. Supabase → `feaso-platform` → Authentication → Users → you → "Remove MFA factors".
   2. This doesn't sign out other devices. If the phone is lost rather than broken, also change your password (Forgot password), which does.
   3. Sign in to JACulator straight away and set 2FA up again.

   It works today. It isn't in JACulator's audit log, so note when and why.

**Recovery codes inside JACulator: not yet.** Supabase has them for its own dashboard, but its code library marks them experimental and "not yet publicly available to projects". Building our own would mean our own way around 2FA. Look again when Supabase releases them.

## 12. Decisions (owner, 1 Jan 2027)

1. Plan approved, including the migration in §5 and its staging dry run. Applying it needs a separate yes, on staging and again on production.
2. After a reset, an Analyst or Viewer may choose "Leave it off".
3. A short email goes out when 2FA is turned on, turned off or reset.
