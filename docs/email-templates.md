# Supabase email templates

Paste into **Authentication → Email Templates** in each Supabase project (editable since the move to Pro, 30 Dec 2026). Change the text here first, then in both projects.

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
<p>The link works once, in any browser, and expires after 24 hours. If you didn't expect this, ignore it: your password stays the same.</p>
```

Turn off link tracking in the email provider: it rewrites links, and they stop working.
