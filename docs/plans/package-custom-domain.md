# Package: custom domain (jaculator.au)

Status: **live** (31 Dec 2026, PR #46); all 9 tests passed. Only step 9, on 7 Jan 2027, is left. No migration.

`https://jaculator.au` becomes the live address. `feaso-platform.vercel.app` redirects to it. Staging, previews and localhost don't change.

## 1. Where the address is used
- **Only `NEXT_PUBLIC_SITE_URL`** decides invite and reset links (`getSiteUrl`, `site-url.ts`). It's fixed at build time: a change needs a new deployment.
- Sign-in, 2FA, cookies, uploads, offer packs and feedback don't depend on the address. There's no CSP or allowed-origins list.
- Without the variable (previews, localhost), links use the address that's open.

## 2. Switch-over (owner)

| # | When | Where | What |
| --- | --- | --- | --- |
| 1 | Done, 31 Dec 2026 | Vercel → Settings → Domains | `jaculator.au` serves Production; `www` redirects to it (308) |
| 2 | Done, 31 Dec 2026 | Supabase production → Authentication → URL Configuration → Redirect URLs | `/auth/reset` and `/auth/confirm` on both `https://jaculator.au` and `https://feaso-platform.vercel.app` |
| 3 | Done, 31 Dec 2026 | Vercel → Settings → Environment Variables | `NEXT_PUBLIC_SITE_URL` = `https://jaculator.au`, Production only. Never on Preview or Development |
| 4 | Done, 31 Dec 2026 | GitHub | Merged and deployed. New links use the new address from here |
| 5 | Done, 31 Dec 2026 | Supabase production → URL Configuration | Site URL = `https://jaculator.au` |
| 6 | Done, 31 Dec 2026 | Supabase production → Email Templates | Reset Password: no edit. Test 3's link has the template's form |
| 7 | Done, 31 Dec 2026 | `https://jaculator.au` | Tests 1–8 below |
| 8 | Done, 31 Dec 2026 | Vercel → Settings → Domains | `feaso-platform.vercel.app` redirects to `jaculator.au` (307) |
| 9 | **7 Jan 2027** | Vercel → Settings → Domains; Supabase production → Redirect URLs | Change 307 to 308; remove the two `feaso-platform.vercel.app` addresses |

- **Why list the old address:** Supabase accepts any page on the Site URL's own address unlisted, so it stops being accepted when the Site URL changes.
- **Step 8:** links already sent keep working. Everyone signs in once more. A tab still open on the old address can't save, so warn people first.
- **Undo:** remove the redirect in step 8. For links, put the old value back in step 3 and redeploy.

## 3. Tests on https://jaculator.au
1. Sign in with 2FA; the address stays the same.
2. Sign out; a site link then asks for sign-in.
3. Forgot password (own account): the link starts `https://jaculator.au/auth/reset?token_hash=`.
4. Admin → Users → Send password reset: the same start. Only the Supabase team's addresses get it for now.
5. Invite link (a spare address): starts `https://jaculator.au/auth/confirm?token_hash=`. Remove the member afterwards.
6. Upload a harmless PDF on Prior to offer, open it, delete it. Don't press Read (paid).
7. Open an existing offer pack PDF. Saving a new one is permanent.
8. Feedback with a screenshot: open it in Admin → Feedback and follow its page link.
9. After step 8: `https://feaso-platform.vercel.app/login?next=%2Fprecedents` lands on the same page at `jaculator.au`, `?next=` kept. Passed. After 2FA the owner landed on Sites, not Precedents: a separate fault in the 2FA step, noted in `CLAUDE.md` → Open items.

A research run is paid and doesn't use the address: skipped unless the owner agrees.

## 4. For the email package
- No MX, SPF or DMARC records on the domain (31 Dec 2026). Resend's go at `send` and `resend._domainkey`; add DMARC too. None touch the website.
- `no-reply@jaculator.au` can send, not receive: a mailbox needs its own provider and MX records.
- The SMTP password is kept only in Supabase, which starts custom SMTP at 30 emails an hour. Link tracking stays off.
- Invite and sign-in emails return to `/auth/confirm?next=…`: with `{{ .RedirectTo }}`, their templates add the token with `&`, not `?`. Supabase matches the query too, so staging previews may need a wider Redirect URL.
