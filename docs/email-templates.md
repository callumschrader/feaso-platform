# Supabase email templates

Paste into **Authentication → Emails → Templates** in each Supabase project. Change the text here first, then in both projects. Production sends them through Resend from `noreply@jaculator.au`; staging uses Supabase's built-in email, which only reaches the Supabase team.

The return address already has `?next=` for invites and sign-in links, so they add the token with `&`. A reset's has no `?`, so it adds `?`.

The token-hash link is the main path: opening it uses nothing up, and the key is spent only when the person presses Continue, so a scanner that opens links can't spoil it. `/auth/reset` still accepts Supabase's default link, whose key comes after a `#`: a scanner can use that one up, and a sign-in page in front of the site (Vercel's, on previews) loses it.

Keep `{{ .RedirectTo }}`: it's the site the reset was asked for on (`https://jaculator.au` in production, or a preview). It needs `/auth/reset` in the project's Redirect URLs.

## Reset Password

Subject:

```
Reset your JACulator password
```

Body:

```html
<h2>Reset your password</h2>
<p>Someone asked to reset the JACulator password for {{ .Email }}. If it was you, or your Admin sent this, choose a new one here:</p>
<p><a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery">Choose a new password</a></p>
<p>The link works once, in any browser, and expires after 24 hours. If you didn't expect this, ignore it: your password stays the same. Questions? Email support@jaculator.au.</p>
```

## Invite user

Subject: `You're invited to JACulator`

```html
<h2>You're invited to JACulator</h2>
<p>An Admin has invited you to JACulator. Set your password to get started:</p>
<p><a href="{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=invite">Accept the invite</a></p>
<p>The link works once and expires after 24 hours. Questions? Email support@jaculator.au.</p>
```

## Magic Link

Subject: `Your JACulator sign-in link`

```html
<h2>Sign in to JACulator</h2>
<p><a href="{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=email">Sign in</a></p>
<p>The link works once and expires after 24 hours. If you didn't ask for it, ignore this email. Questions? Email support@jaculator.au.</p>
```

## Tracking

Turn off link tracking in the email provider: it rewrites links, and they stop working.
