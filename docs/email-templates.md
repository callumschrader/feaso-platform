# Supabase email templates

Paste into **Authentication → Emails → Templates** in each Supabase project. Change the text here first, then in both projects. Production sends them through Resend from `JACulator <support@jaculator.au>`; staging uses Supabase's built-in email, which only reaches the Supabase team.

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
<!doctype html>
<html lang="en">
<body>
<h2>Reset your password</h2>
<p>Hi,</p>
<p>We were asked to reset the JACulator password for {{ .Email }}. If that was you, or your Admin sent this, choose a new one here:</p>
<p><a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery">Choose a new password</a></p>
<p>The link works once, in any browser, and expires after 24 hours. If you didn't expect this, ignore it: your password stays the same.</p>
<p>Questions? Reply to this email or write to support@jaculator.au.</p>
<hr>
<p><small><strong>JACulator</strong> (jaculator.au) is JAC Projects' property feasibility app. We only email you about your account.</small></p>
</body>
</html>
```

## Invite user

Subject: `You're invited to JACulator`

```html
<!doctype html>
<html lang="en">
<body>
<h2>You're invited to JACulator</h2>
<p>Hi,</p>
<p>An Admin has set up a JACulator account for {{ .Email }}. Choose a password to get started:</p>
<p><a href="{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=invite">Accept the invite</a></p>
<p>The link works once and expires after 24 hours. If you didn't expect this, ignore it.</p>
<p>Questions? Reply to this email or write to support@jaculator.au.</p>
<hr>
<p><small><strong>JACulator</strong> (jaculator.au) is JAC Projects' property feasibility app. We only email you about your account.</small></p>
</body>
</html>
```

## Magic Link

Subject: `Your JACulator sign-in link`

```html
<!doctype html>
<html lang="en">
<body>
<h2>Sign in to JACulator</h2>
<p>Hi,</p>
<p>Here is the sign-in link you asked for, for {{ .Email }}:</p>
<p><a href="{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=email">Sign in</a></p>
<p>The link works once and expires after 24 hours. If you didn't ask for it, ignore this email.</p>
<p>Questions? Reply to this email or write to support@jaculator.au.</p>
<hr>
<p><small><strong>JACulator</strong> (jaculator.au) is JAC Projects' property feasibility app. We only email you about your account.</small></p>
</body>
</html>
```

## Keeping out of Junk

Say what JACulator is and why the person got the email. Keep it short, with no images, and link only to `jaculator.au`: a link to another domain can look like phishing. Supabase sends HTML only; Resend adds the matching plain-text copy (its Insights tab shows it, 1 Jan 2027). More in `docs/plans/package-email-delivery.md` §7.

## Tracking

Turn off link tracking in the email provider: it rewrites links, and they stop working.
