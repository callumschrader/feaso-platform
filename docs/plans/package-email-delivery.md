# Package: email delivery

Status: **approved and built** (31 Dec 2026, branch `package-email-delivery`). No migration, recalculation or backfill. Optional two-factor (§6) is the next package.

## 1. Who sends what

| Email | Sent by | From | Replies reach support@ by |
| --- | --- | --- | --- |
| Invite, password reset, Admin reset, sign-in link | Supabase production, through Resend's SMTP | `noreply@jaculator.au` | `noreply@` being forwarded too |
| "Your sign-in email has changed", to the old address | The app's server, through Resend's API | `noreply@jaculator.au` | A real Reply-To |

- **No Reply-To on Supabase's emails:** neither its SMTP settings nor its Management API has a field for one. Forwarding `noreply@` to the same inbox means a reply still arrives, and each template names `support@jaculator.au`. A real Reply-To would need Supabase's Send Email hook, which puts our app in the path of every sign-in email: not worth it.
- **Staging stays on Supabase's built-in email.** Its tests invent people at `example.com`; through Resend those would bounce, and Resend may pause an account above 4% bounces. A staging test also relies on the built-in service refusing outside addresses.
- **Replies come from the owner's Outlook address**, so the recipient sees it. Sending as `support@` needs a paid mailbox: later.

## 2. What gets built

1. **Email-change notice** (`src/lib/email/`, `server-only`): after an email change succeeds, the server posts to Resend with `RESEND_API_KEY`. Plain text, tracking off, Reply-To from Admin → Settings.
   - Sent: "We've told them at their old address." Failed, or no key (staging, previews, localhost): the ready-to-send email shown today. A failure never undoes the change.
   - Someone who has never signed in isn't emailed by itself: the old address may be a typo. The Admin gets the ready-to-send email.
   - Audited as sent or failed. The key never reaches the browser, a log or an error message.
   - Supabase can't do this: its "Email address changed" notice isn't sent when an Admin makes the change (checked in its source).
2. **Invites and sign-in links by email:** already built, behind `NEXT_PUBLIC_EMAIL_LINKS`. The sign-in link moves to the same sender as resets, so it opens in any browser, and its answer never hints whether an account exists.
3. **Admin's email kept out of the notice:** an Admin with no name set is "An Admin", not their email address.
4. **Tests can't send email:** `tests/no-paid-api.ts` also removes the Resend key and refuses calls to Resend.
5. **Docs:** templates, `CLAUDE.md`, `.env.example`, changelog.

## 3. Owner's steps, in order

Never paste a key or password in chat.

### A. Forwarding (first, so support@ works before it's published)
1. `improvmx.com` → create a free account with your Outlook address. Domain `jaculator.au`.
2. Aliases, each to your Outlook address: `support`, `noreply`, `dmarc`. Remove the catch-all `*` if one was made: it forwards spam to any name.
3. Vercel → your team → **Domains** → `jaculator.au` → **DNS Records** → add:

| Name | Type | Value | Priority |
| --- | --- | --- | --- |
| (blank) | MX | `mx1.improvmx.com` | 10 |
| (blank) | MX | `mx2.improvmx.com` | 20 |
| (blank) | TXT | `v=spf1 include:spf.improvmx.com ~all` | |

4. ImprovMX → check that the domain shows as active. From another account, email `support@` and `noreply@jaculator.au`; look in Junk too.

### B. Resend
5. `resend.com` → sign up, then turn on two-factor for the account. Resend keeps each email, with its link, for 30 days, in the United States.
6. **Domains → Add domain:** `jaculator.au`, region **Tokyo (ap-northeast-1)**. Leave click tracking, open tracking and Receiving off.
7. In the same Vercel DNS page, add the records Resend shows. **Copy the values from Resend**; expect:

| Name | Type | Value | Priority |
| --- | --- | --- | --- |
| `send` | MX | `feedback-smtp.ap-northeast-1.amazonses.com` | 10 |
| `send` | TXT | `v=spf1 include:amazonses.com ~all` | |
| `resend._domainkey` | TXT | the long key starting `p=` | |
| `_dmarc` | TXT | `v=DMARC1; p=none; rua=mailto:dmarc@jaculator.au;` | |

   These don't clash with step 3: Resend's are on `send`, ImprovMX's on the domain itself. Leave the website's records alone.
8. Resend → **Verify DNS Records**. Wait for Verified.
9. **API Keys → Create**, twice, each with **Sending access** and domain `jaculator.au`: `supabase-production` and `app-production`. Each is shown once: paste it straight where it goes (steps 10 and 14).

### C. Supabase production (`feaso-platform`)
10. **Authentication → Emails → SMTP Settings** → enable custom SMTP:

| Field | Value |
| --- | --- |
| Sender email | `noreply@jaculator.au` |
| Sender name | `JACulator` |
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | the `supabase-production` key |
| Minimum interval per user | `60` seconds (the app relies on it) |

11. **Authentication → Rate Limits** → emails: **30 an hour** (set when custom SMTP is turned on). Enough for us. Resend's free plan stops at 100 a day and 3,000 a month.
12. **Authentication → Emails → Templates:** paste Invite user, Magic Link and Reset Password from §4.
13. Leave the "Email address changed" notification off. Leave the Site URL and Redirect URLs alone: production accepts any page on `jaculator.au`.

### D. Vercel and the app (after the preview passes)
14. **Settings → Environment Variables**, **Production only**: `RESEND_API_KEY` = the `app-production` key, marked Sensitive; `EMAIL_FROM` = `JACulator <noreply@jaculator.au>`; `NEXT_PUBLIC_EMAIL_LINKS` = `on`. Do step 12 first: this shows the invite and sign-in link buttons.
15. Merge, which deploys with those values.
16. `https://jaculator.au` → **Admin → Settings → Contact for sign-in problems** → `support@jaculator.au`.

### E. Two weeks later
17. If the DMARC reports show Resend passing, change `p=none` to `p=quarantine` in the `_dmarc` record.

**Undo:** turn custom SMTP off in Supabase (back to team-only email); remove `NEXT_PUBLIC_EMAIL_LINKS` and redeploy (back to copied links).

## 4. Templates (production; Magic Link in staging too)

The return address already has `?next=` for invites and sign-in links, so the token is added with `&`. Resets have no `?`, so theirs keeps `?`.

**Invite user.** Subject: `You're invited to JACulator`

```html
<h2>You're invited to JACulator</h2>
<p>An Admin has invited you to JACulator. Set your password to get started:</p>
<p><a href="{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=invite">Accept the invite</a></p>
<p>The link works once and expires after 24 hours. Questions? Email support@jaculator.au.</p>
```

**Magic Link.** Subject: `Your JACulator sign-in link`

```html
<h2>Sign in to JACulator</h2>
<p><a href="{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=email">Sign in</a></p>
<p>The link works once and expires after 24 hours. If you didn't ask for it, ignore this email. Questions? Email support@jaculator.au.</p>
```

**Reset Password.** As in `docs/email-templates.md`, with "Questions? Email support@jaculator.au." added to the end.

## 5. Checks

**Preview (staging, built-in email: only the Supabase team's addresses, 2 an hour).** Beforehand: paste Magic Link into staging; check staging's Redirect URLs cover `/auth/confirm` with a query on preview addresses (an entry ending `.vercel.app/**` does); set `NEXT_PUBLIC_EMAIL_LINKS` = `on` for Preview, this branch only, and redeploy.
1. Sign out → Email me a sign-in link → your own address. Open it in a different browser: Continue, then the 2FA code.
2. Admin → Users: "Send invite email" shows beside "Create invite link".
3. Edit a test member's email: the change saves and the ready-to-send notice shows (no key on previews).

**Production, after step 16,** with a spare address outside the Supabase team:
1. Send invite email → it arrives from `noreply@jaculator.au`; the link starts `https://jaculator.au/auth/confirm?next=` and has `&token_hash=`. Set a password.
2. Forgot password, then Admin → Send password reset, over a minute apart: both arrive.
3. In Outlook or Gmail, view the message source: `spf=pass`, `dkim=pass`, `dmarc=pass`.
4. Change that member's email to a second address: the notice arrives at the first, and Reply goes to `support@`.
5. Reply to the invite: it reaches your Outlook.
6. The sign-in page shows `support@jaculator.au`. Remove the test member.

## 6. Next package: optional two-factor (owner, 31 Dec 2026)

Not two-factor for everyone. Still required for Admins; Analysts and Viewers may turn it on and off in their own account settings, with a clear prompt encouraging it. Plan first, then approval.

- **Account page:** turn on (QR code, first code) and off (needs a current code). Admins can't turn theirs off.
- **Sign-in:** anyone with it on is asked for a code.
- **Admin → Users → Reset 2FA,** for a lost phone: needs the Admin's own fresh code, audited, never for yourself, and the person is emailed. Status shown for everyone.
- **`?next=`** kept through the 2FA step.
- **Migration: one small one, recommended.** The screens need none. But without it only the app would ask for the code: someone with a stolen password could still read data straight from the database's API. `private.org_role` would return nothing where the person has a verified authenticator and the session hasn't used it. Nobody without one is affected. Order: app first, then the migration.
