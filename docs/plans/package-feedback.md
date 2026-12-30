# Package: in-app feedback, and a spending limit per person — plan

Status: **plan approved** (30 Dec 2026): rule B, no default limit for Admins, plus the support line (§11). Migrations applied to staging (30 Dec 2026); production pending. Built. Branch `package-feedback`. Two migrations; no change to the engine, request hashes, `LIST_VERSION` or benchmarks, and no recalculation or backfill.

## 1. The Feedback button
- **Where:** in the header of every signed-in page, and on the Password page. On a phone it's an icon with a label for screen readers. It isn't a floating button, because the editor's save bar is fixed to the bottom of the screen.
- **Not on** sign-in, invite, two-factor or "no access" pages: the database gives nobody access there yet.
- **Opens over the page,** so unsaved changes on a site stay as they are. It closes with Escape or Cancel, and asks first if something has been typed.
- **Fields:** type, description (required, up to 4,000 characters), importance, screenshot (optional, one PNG or JPG up to 5 MB).
- **"What we'll send with this"** lists the captured details before sending.
- **The text is saved first,** then the screenshot. A failed upload never loses the feedback: it says so and offers another try.

## 2. What is captured
| Detail | From |
| --- | --- |
| Page | The path and the field's anchor. **Anything after `?` is dropped** |
| Site, its name and stage | The database, from the site in the path, read as the user. Never taken from the browser |
| Step | The path (e.g. "Costs", "Prior to offer") |
| Version | The commit the open page was built from, fixed at build time, so a page left open since before a release says so. Also the engine version |
| Browser | Name, main version and system ("Chrome 143, Windows"), not the full browser string |
| Screen | Screen and window size |

- **Screenshots** are redrawn in the browser before upload, which removes hidden data such as a phone photo's location. The server checks the real contents. The file's name is never sent.
- The form says a screenshot shows whatever is on it, and that only the sender and Admins can open it.

## 3. My feedback (`/feedback`, everyone)
- The person's own items, newest first: status, reply, screenshot, link to the page.
- **Badge** on the header's Feedback button when a reply hasn't been read. Opening My feedback clears it. An edited reply shows as new again; a status change alone doesn't.
- An item can be deleted by its sender while it's New (for example, the wrong screenshot). After that it stays.

## 4. Admin → Feedback (Admins with 2FA)
- **Filters:** status, type, importance, person, date from and to. Kept in the address, so a filtered list can be bookmarked. Newest first.
- **Each item:** the description, captured details, screenshot, and a link to the page. If the site has been deleted, its name is shown with no link.
- **Status** (New, Accepted, Declined, Done) and **one reply**, which can be edited. If two Admins edit at once, the second is told to reload.
- **Remove screenshot,** since files share Supabase's 1 GB.
- **Count of New** beside "Feedback" in the Admin menu.

## 5. Migration 1: `feedback`
**Table `feedback`:** organisation, sender, type, importance, description, page, site (cleared if the site is deleted, with its name kept), stage, step, version, browser, screen, status, reply, who and when for both, when the reply was read, and the screenshot's path, type, size and state.

| | Sender (any role) | Admin (2FA) | Other users |
| --- | --- | --- | --- |
| Read | own | all in the organisation | none |
| Add | as themselves, always New with no reply, only for a site they can read | same | none |
| Change | only "reply read" and their screenshot's upload, through functions | status and reply; remove a screenshot | none |
| Delete | own, while New | own, while New | none |

- **This is the first thing a Viewer can write.** They still can't change any site.
- **Bucket `feedback-screenshots`:** private, PNG and JPG only, 5 MB, opened by the sender and Admins through a 60-second link.
- **Audit:** adding, changing and deleting are recorded by the usual trigger, and opening a screenshot is recorded first. The description and reply are left out of the log's copy of a deleted item.
- **Limit:** 30 items a day per person.

## 6. Migration 2: `user_spend_limits`
**A migration is needed.** The limit has to be checked in the same database step that checks the organisation's cap (`reserve_spend`), or two calls started together could both pass. The amounts also need somewhere only Admins can read: every member can read the memberships table.

- **`organisations.analyst_monthly_limit_aud`:** the default for Analysts, A$20.
- **Table `user_spend_limits`:** a person's own limit where an Admin has set one (A$0–1,000 whole dollars, or "No limit"). Admins only.
- **Who it covers:** Analysts get the default. Admins have no limit unless one is set. Viewers can't make paid calls.
- **What counts:** everything the person started this Sydney month (research, document reads, council documents), including calls still running.
- **The organisation's cap is unchanged** and always applies as well.
- **`reserve_spend`** also says which limit refused the call. The live code ignores the extra answer, so the migration is safe to apply before the release.

**Screens**
- Admin → Settings → Research budget: the default for Analysts.
- Admin → Users: each person's limit and what they've used this month.
- Analysts still see no figures: "You're near your monthly research limit", or "You've reached your monthly research limit. Ask an Admin."
- Admins with a limit see the figures.

**The first month:** spending already made this month counts, so an Analyst already past A$20 is stopped until 1 January or a higher limit.

## 7. How the limit is checked (question 1)
A research run holds A$12 until it finishes, but the last measured run cost A$2.98.

| | A: hold must fit | B: must be under the limit to start (recommended) |
| --- | --- | --- |
| Rule | Spent + A$12 must be within A$20 | Spent, plus calls still running, must be below A$20 |
| Runs at about A$3 each | about 3 a month | about 7 a month |
| Can go over the limit | never | by the last call: up to about A$3 at that cost, A$12 at the very most for research |

The organisation's cap keeps rule A either way, so total spending can't pass it.

## 8. Order of work
1. Plan approved → write both migrations → staging dry run shown to the owner → **wait for approval** → apply to staging, types.
2. Feedback: table code, form, My feedback, Admin → Feedback.
3. Spending limits: database, settings, users, messages.
4. Tests (below), docs, the full suite once, then commit and push for preview with the hash and exact steps.
5. Production dry run shown separately. Both production migrations go on before the merge, each push approved by the owner.

## 9. Tests
- **Unit:** captured details (query dropped, step, browser names), form checks, filters, screenshot type and size, limit messages.
- **Staging:** each role reads and adds only its own; nobody can forge a sender, status or reply; an Analyst or Viewer can't read another's item or screenshot; an Admin without 2FA sees nothing; audit rows for each kind of change; a deleted site keeps the feedback.
- **Limits:** default, own, none and A$0; two calls at once; last month not counted; the organisation's cap still refuses; Admins without a limit unaffected.
- **Pages:** the button on every signed-in page for each role; the New count; the reply badge appears and clears.
- No paid calls.

## 10. Questions for the owner
1. **Limit rule:** A or B (§7)? Recommended: B.
2. **Limits for Admins:** none unless set (recommended), or a default for them too?

**Answered 30 Dec 2026:** 1. B. 2. None unless set.

## 11. Added on approval: the support line
"Trouble signing in? Email …" on the sign-in, invite, two-factor and "no access" pages, where the Feedback button can't work. The address is `organisations.support_email`, set on Admin → Settings; blank hides the line. It's public, so the server reads that one value with the secret key and no table is opened to signed-out visitors.

## Added 30 Dec 2026 (approved): sharing, view-only sites, password reset

- Existing organisation-shared sites start unshared. Archived sites are view only for everyone, Admins included, until restored.
- `site_shares` (view or edit, per named person); shared by Admins and the site's creator. Migration `20261230120000_site_shares`: staging 30 Dec 2026; production with the other two, just before the merge.
- Password reset: always the same answer; failed sends shown to Admins on Users (no migration).

## Added 30 Dec 2026 (approved): editing members and Admin-sent resets

No migration. Admins edit a member's name and email, and send a password reset, from Admin → Users. The notice to the old address is a ready-to-send email until email delivery is set up.
