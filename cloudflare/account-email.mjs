// Changing the email address an account signs in with (owner request, 2026-12-17).
//
// An email address is a sign-in name here, not a verified identity: nothing is ever sent to it
// and email reset is not enabled (docs/WEBSITE-ACCOUNTS.md). So the change needs no message to
// either address. It needs the signed-in session and the current password, so a borrowed device
// or a stolen session alone cannot take the account's sign-in name.
//
// Attempts are counted per account and UTC day, wrong passwords included, in library_limits
// (key, window, hits); `window` is the minute number at which the day ends, as in
// credential-limits.mjs, so rate-limit-expiry.mjs removes the row an hour after the day closes.
// The limit also bounds what this route can reveal: "already registered" is answered only after a
// correct password, at most EMAIL_CHANGES_PER_DAY times a day per account.
import { verifyPassword } from "better-auth/crypto";
import { keyedDigest } from "./signin-throttle.mjs";

export const EMAIL_CHANGES_PER_DAY = 5;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const fail = (message, status = 400, retryAfterMs = 0) => {
  throw Object.assign(new Error(message), {
    status,
    ...(retryAfterMs ? { retryAfter: Math.max(1, Math.ceil(retryAfterMs / 1000)) } : {}),
  });
};
// One "@", something on both sides, a dot in the host, no spaces: what sign-up accepts in practice.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The address as stored (trimmed, lower case), or a 400 when it is not a usable address. */
export function signInEmail(value) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!email || email.length > 254 || !EMAIL.test(email)) fail("Enter a valid email address.");
  return email;
}

/**
 * Sets the signed-in account's sign-in email to `body.email` after checking `body.password`
 * against the account's current password. Every session stays signed in; the recovery key and
 * everything else on the account are untouched.
 */
export async function changeSignInEmail(db, userId, body, secret, now = Date.now()) {
  if (!body || typeof body !== "object" || Array.isArray(body)) fail("Invalid request.");
  const email = signInEmail(body.email);
  if (typeof body.password !== "string" || !body.password || body.password.length > 128)
    fail("Enter your current password.");
  const end = (Math.floor(now / DAY) + 1) * DAY;
  const hits = await db
    .prepare(
      "INSERT INTO library_limits (key, window, hits) VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET window=excluded.window, hits=CASE WHEN library_limits.window=excluded.window THEN library_limits.hits+1 ELSE 1 END RETURNING hits",
    )
    .bind(await keyedDigest(secret, "email-change:" + userId), end / MINUTE)
    .first();
  if (hits.hits > EMAIL_CHANGES_PER_DAY)
    fail("Too many email changes today. Try again tomorrow.", 429, end - now);
  const row = await db
    .prepare(
      "SELECT a.password, u.email FROM account a JOIN user u ON u.id=a.userId WHERE a.userId=? AND a.providerId='credential'",
    )
    .bind(userId)
    .first();
  if (!row?.password || !(await verifyPassword({ hash: row.password, password: body.password })))
    fail("The current password did not match.", 401);
  if (row.email.toLowerCase() === email) fail("That is already your sign-in email.");
  let changed;
  try {
    changed = await db
      .prepare(
        'UPDATE "user" SET email=?, emailVerified=0, updatedAt=? WHERE id=? AND NOT EXISTS (SELECT 1 FROM "user" WHERE lower(email)=? AND id<>?)',
      )
      .bind(email, new Date(now).toISOString(), userId, email, userId)
      .run();
  } catch (error) {
    // The unique index decides a race between two accounts taking the same address.
    if (!/UNIQUE/i.test(String(error?.message))) throw error;
  }
  if (!changed?.meta?.changes) fail("Another account already signs in with that email.", 409);
  return { email };
}
