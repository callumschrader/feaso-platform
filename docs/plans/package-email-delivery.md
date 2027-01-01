# Package: email delivery

Status: **merged and live** (1 Jan 2027). Only step 16 is left (DMARC, about 15 Jan 2027). No migration, recalculation or backfill. Optional two-factor (§6) is the next package.

**Owner's steps 1–15 are done** (1 Jan 2027), and every production check in §5 passed: emailed invite accepted and signed in, Forgot password, Admin reset, the automatic notice to the old address, and a reply reaching the owner through `support@`. Public DNS checked the same day: every record below is live. A Forgot password test arrived from `noreply@jaculator.au`, the sender until later that day, and showed Delivered in Resend, but Outlook put it in Junk (§7).

## 1. Who sends what

| Email | Sent by | From | Replies reach support@ by |
| --- | --- | --- | --- |
| Invite, password reset, Admin reset, sign-in link | Supabase production, through Resend's SMTP | `support@jaculator.au` | Being the sender |
| "Your sign-in email has changed", to the old address | The app's server, through Resend's API | `support@jaculator.au` | Being the sender, and a Reply-To from Admin → Settings |

- **From `support@`, not `noreply@`** (owner, 1 Jan 2027). Supabase has no Reply-To setting, so the sender is where replies go. Mail providers also trust a no-reply address less. Automatic replies arrive there too. `noreply@` stays forwarded, for replies to the earlier emails.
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
| `send` | CNAME | `send.forge.rmta.net` | |
| `rsend` | CNAME | `rsend-apne1.forge.rmta.net` | |
| `resend._domainkey` | TXT | the long key starting `p=` | |
| `_dmarc` | TXT | `v=DMARC1; p=none; rua=mailto:dmarc@jaculator.au;` | |

   As added (1 Jan 2027). Resend now gives two CNAMEs where it used to give an MX and a TXT on `send`. `rmta.net` is Resend's own sending network; `rsend` leads to Amazon's in Tokyo. Resend keeps the SPF and bounce records behind them, so never add an MX or TXT at `send` or `rsend`: a name with a CNAME can't hold anything else.

   These don't clash with step 3: Resend's are on `send` and `rsend`, ImprovMX's on the domain itself. Leave the website's records alone.
8. Resend → **Verify DNS Records**. Wait for Verified.
9. **API Keys → Create** `supabase-production`, with **Sending access** and domain `jaculator.au`. It's shown once: paste it straight into step 10. (`app-production` is made at step 13.)

### C. Supabase production (`feaso-platform`)
10. **Authentication → Emails → SMTP Settings** → enable custom SMTP:

| Field | Value |
| --- | --- |
| Sender email | `support@jaculator.au` |
| Sender name | `JACulator` |
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | the `supabase-production` key |
| Minimum interval per user | `60` seconds (the app relies on it) |

    Then **Authentication → Rate Limits** → emails: **30 an hour** (set when custom SMTP is turned on). Enough for us. Resend's free plan stops at 100 a day and 3,000 a month.
11. **Authentication → Emails → Templates:** paste Invite user, Magic Link and Reset Password from `docs/email-templates.md`.
12. Leave the "Email address changed" notification off. Leave the Site URL and Redirect URLs alone: production accepts any page on `jaculator.au`.

### D. Vercel and the app (after the preview passes)
13. Resend → **API Keys → Create** `app-production` (**Sending access**, domain `jaculator.au`), then straight into Vercel → **Settings → Environment Variables**, **Production only**: `RESEND_API_KEY` = that key, marked Sensitive; `EMAIL_FROM` = `JACulator <support@jaculator.au>`; `NEXT_PUBLIC_EMAIL_LINKS` = `on`. Do step 11 first: this shows the invite and sign-in link buttons.
14. Merge, which deploys with those values.
15. `https://jaculator.au` → **Admin → Settings → Contact for sign-in problems** → `support@jaculator.au`.

### E. Two weeks later
16. If the DMARC reports show Resend passing, change `p=none` to `p=quarantine` in the `_dmarc` record.

**Undo:** turn custom SMTP off in Supabase (back to team-only email); remove `NEXT_PUBLIC_EMAIL_LINKS` and redeploy (back to copied links).

## 4. Templates (production; Magic Link in staging too)

Kept in `docs/email-templates.md` only, so there's one copy. Reworded on 1 Jan 2027 to help with Junk (§7): paste all three into production again, and Magic Link into staging.

## 5. Checks

**Preview (staging, built-in email: only the Supabase team's addresses, 2 an hour).** Beforehand: paste Magic Link into staging; check staging's Redirect URLs cover `/auth/confirm` with a query on preview addresses (an entry ending `.vercel.app/**` does); set `NEXT_PUBLIC_EMAIL_LINKS` = `on` for Preview, this branch only, and redeploy.
1. Sign out → Email me a sign-in link → your own address. Open it in a different browser: Continue, then the 2FA code.
2. Admin → Users: "Send invite email" shows beside "Create invite link".
3. Edit a test member's email: the change saves and the ready-to-send notice shows (no key on previews).

**Production, after step 15,** with a spare address outside the Supabase team:
1. Send invite email → it arrives from `support@jaculator.au`; the link starts `https://jaculator.au/auth/confirm?next=` and has `&token_hash=`. Set a password.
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

## 7. Keeping out of Junk (1 Jan 2027)

The first test's headers (owner, 1 Jan 2027): `spf`, `dkim`, `dmarc` and `compauth` all pass, SCL 5 (Outlook's own spam score), BCL 0. So the set-up is right, and the likely cause is the new domain: Resend says Microsoft is slower than Gmail to trust one.

- **Already right:** SPF, DKIM and DMARC records are in place, links go to the sending domain, tracking is off, emails are short with no images.
- **Changed:** the templates are complete HTML pages, say why the person got the email, and end with a short footer saying what JACulator is. The app's own notice has the same footer.
- **Plain text:** the app's notice is plain text only. Supabase sends HTML only, but Resend adds a plain-text copy to emails sent over SMTP too: its Insights tab shows "Include Plain Text Version" passing (owner, 1 Jan 2027). Nothing to build.
- **Owner:** the test is marked "Not junk"; ask people invited to look in Junk and do the same; send a few real emails, not batches of tests.
- **Sender changed** to `support@` (§1): Resend marks "no-reply" senders down.
- **Not now:** a separate sending subdomain. It would be another new name with no history.
