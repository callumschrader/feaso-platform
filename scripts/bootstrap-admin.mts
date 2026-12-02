/**
 * One-off: make the FIRST Admin of JAC Projects. Run by the owner in their own terminal.
 *
 *   npm run bootstrap:admin -- --env .env.test.local --project zeovvksrwujvdogppvqj --email you@example.com [--name "Your Name"] [--site-url http://localhost:3000]
 *
 * Safety:
 *  - The email is a command-line argument, never stored in code or Git.
 *  - The secret key is read from the given env file on this machine only.
 *  - Refuses unless --project matches the project in the env file.
 *  - Refuses if JAC Projects already has ANY Admin, so it works exactly once
 *    and can't later be used as a back door. Later Admins are invited from
 *    the Admin page by an Admin who has passed 2FA.
 *  - Never handles a password. It prints a one-time invite link (no email
 *    needed); opening it lets you set your password, then set up 2FA.
 */
import { readFileSync } from "node:fs";
import { parseArgs, parseEnv } from "node:util";
import { createClient } from "@supabase/supabase-js";

const JAC_PROJECTS_ORG_ID = "a1ac0000-0000-4000-8000-000000000001";

function fail(message: string): never {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

const { values } = parseArgs({
  options: {
    env: { type: "string" },
    project: { type: "string" },
    email: { type: "string" },
    name: { type: "string" },
    "site-url": { type: "string" },
  },
});

if (!values.env || !values.project || !values.email) {
  fail("Usage: npm run bootstrap:admin -- --env <file> --project <ref> --email <address> [--name <display name>] [--site-url <url>]");
}

const email = values.email.trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("That email address doesn't look valid.");

let env: Record<string, string | undefined>;
try {
  env = parseEnv(readFileSync(values.env, "utf8"));
} catch {
  fail(`Can't read ${values.env}.`);
}

const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const secretKey = env.SUPABASE_SECRET_KEY?.trim();
if (!url || !secretKey) fail(`${values.env} needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY.`);

const ref = /^https:\/\/([a-z0-9]{20})\.supabase\.(co|com|in)\/?$/.exec(url)?.[1];
if (!ref) fail(`NEXT_PUBLIC_SUPABASE_URL in ${values.env} is not a Supabase project URL.`);
if (ref !== values.project.trim().toLowerCase()) {
  fail(`--project ${values.project} doesn't match ${values.env}, which points at ${ref}. Nothing was changed.`);
}

const siteUrl = new URL(values["site-url"] ?? env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").origin;

const admin = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });

console.log(`\nProject: ${ref}`);

const { data: org, error: orgError } = await admin
  .from("organisations")
  .select("id, name")
  .eq("id", JAC_PROJECTS_ORG_ID)
  .maybeSingle();
if (orgError) fail(`Couldn't read organisations: ${orgError.message}`);
if (!org) fail("JAC Projects organisation not found. Have the migrations been applied to this project?");

const { count, error: countError } = await admin
  .from("memberships")
  .select("id", { count: "exact", head: true })
  .eq("org_id", JAC_PROJECTS_ORG_ID)
  .eq("role", "admin");
if (countError) fail(`Couldn't read memberships: ${countError.message}`);
if ((count ?? 0) > 0) {
  fail(`${org.name} already has an Admin. This script only creates the first one; invite others from the Admin page. Nothing was changed.`);
}

// Find or create the auth user, and get a one-time link.
let userId: string | undefined;
let tokenHash: string;
let linkType: "invite" | "email";

for (let page = 1; page <= 20 && !userId; page++) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
  if (error) fail(`Couldn't list users: ${error.message}`);
  userId = data.users.find((u) => u.email?.toLowerCase() === email)?.id;
  if (data.users.length < 200) break;
}

if (userId) {
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) fail(`Couldn't create a sign-in link: ${error.message}`);
  tokenHash = data.properties.hashed_token;
  linkType = "email";
  console.log("Existing account found; it will be made Admin.");
} else {
  const { data, error } = await admin.auth.admin.generateLink({ type: "invite", email, options: { redirectTo: `${siteUrl}/auth/confirm` } });
  if (error || !data.user) fail(`Couldn't create the account: ${error?.message}`);
  userId = data.user.id;
  tokenHash = data.properties.hashed_token;
  linkType = "invite";
  console.log("Account created.");
}

const { error: memberError } = await admin
  .from("memberships")
  .insert({ org_id: JAC_PROJECTS_ORG_ID, user_id: userId, role: "admin", display_name: values.name?.trim() || null });
if (memberError) {
  if (linkType === "invite") await admin.auth.admin.deleteUser(userId);
  fail(`Couldn't create the Admin membership: ${memberError.message}`);
}

const link = new URL("/auth/confirm", siteUrl);
link.searchParams.set("token_hash", tokenHash);
link.searchParams.set("type", linkType);
link.searchParams.set("next", "/auth/set-password");

console.log(`\n✔ ${email} is now the first Admin of ${org.name}.`);
console.log(`\nOpen this link in your browser (works once and expires, so open it now; don't share it):\n\n  ${link.toString()}\n`);
console.log(`Make sure the app is running at ${siteUrl}. You'll set a password, then set up your authenticator app.\n`);
