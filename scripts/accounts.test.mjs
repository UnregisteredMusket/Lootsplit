import test from "node:test";
import { readStoredRoom, roomWriteStatements } from "../cloudflare/room-storage.mjs";
import assert from "node:assert/strict";
import { localAccountDb } from "./account-dev-db.mjs";
import {
  accountRateLimitClock,
  handleAccounts,
  LIBRARY_LIMITS,
} from "../cloudflare/accounts.mjs";
import { closeRoom, roomState } from "../src/lib/quire/cloud.server.ts";
import { WIDGET_SESSION_AGENT } from "../cloudflare/monitor-journal.mjs";
import { signinKey, signinNetwork } from "../cloudflare/signin-throttle.mjs";
import {
  APP_CREDENTIAL_LIMITS,
  DUPLICATE_SIGNUP_REPLIES_PER_DAY,
} from "../cloudflare/credential-limits.mjs";
const origin = "http://localhost:8080";
function setup() {
  const DB = localAccountDb();
  const env = {
    DB,
    ACCOUNT_SECRET: "only-a-disposable-test-secret-12345678901234567890",
    ACCOUNT_ORIGIN: origin,
  };
  let ip = 0;
  const call = async (path, body, cookie = "", requestOrigin = origin, address = null) => {
    const headers = { origin: requestOrigin, "cf-connecting-ip": address ?? `192.0.2.${++ip}` };
    if (cookie) headers.cookie = cookie;
    if (body !== undefined) headers["content-type"] = "application/json";
    const response = await handleAccounts(
      new Request(origin + "/api/account/" + path, {
        method: body === undefined ? "GET" : "POST",
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      env,
    );
    return {
      response,
      data: await response.json(),
      cookie: response.headers
        .getSetCookie()
        .map((s) => s.split(";")[0])
        .join("; "),
    };
  };
  const signup = async (email) => {
    const r = await call("auth/sign-up/email", {
      email,
      password: "a long unique test password",
      name: "Test DM",
    });
    assert.equal(r.response.status, 200, JSON.stringify(r.data));
    assert.ok(r.cookie);
    return r;
  };
  return { DB, env, call, signup };
}
/**
 * Clears Better Auth's own per-IP limiter (3 sign-ins or sign-ups per 10 s), so a test that sends
 * several from one network sees only Lootsplitter's limits.
 */
const clearAuthLimiter = (DB) => DB.prepare('DELETE FROM "rateLimit"').run();
test("a DM can reopen both saved campaigns from independent signed-in devices without restoring old player access", async () => {
  const { DB, env, call, signup } = setup();
  globalThis.__env__ = env;
  try {
    const phone = await signup("dm-resume@example.com");
    const desktop = await call("auth/sign-in/email", {
      email: "dm-resume@example.com",
      password: "a long unique test password",
    });
    assert.equal(desktop.response.status, 200);
    assert.notEqual(phone.cookie, desktop.cookie);
    const player = await signup("resume-player@example.com");
    for (const [code, device, gp] of [
      ["PHONE123", phone, 23],
      ["DESK1234", desktop, 47],
    ]) {
      const room = {
        code,
        revision: 1,
        closed: false,
        live: true,
        turn: 0,
        seats: [
          { id: "dm", token: `${code}-dm-token`, name: "DM", role: "dm", purseIds: [] },
          {
            id: "player",
            token: `${code}-player-token`,
            name: "Player",
            role: "player",
            purseIds: ["hero"],
          },
        ],
        table: {
          purses: [
            {
              id: "hero",
              name: "Hero",
              kind: "character",
              coins: { cp: 0, sp: 0, ep: 0, gp, pp: 0 },
            },
          ],
          holdings: [],
          ledger: [],
          shops: [],
          stock: [],
          listings: [],
          loans: [],
          sheets: [],
          notes: [],
        },
        seen: { gifts: [], sales: [] },
      };
      await DB.prepare("INSERT INTO campaign_rooms(code,revision,body) VALUES (?,1,?)")
        .bind(code, JSON.stringify(room))
        .run();
      assert.equal(
        (await call("link", { code, token: room.seats[0].token, name: code }, device.cookie))
          .response.status,
        200,
      );
      assert.equal(
        (await call("link", { code, token: room.seats[1].token, name: code }, player.cookie))
          .response.status,
        200,
      );
      await closeRoom({ code, token: room.seats[0].token });
    }
    const library = (await call("library", undefined, desktop.cookie)).data;
    assert.equal(library.members.length, 2);
    for (const member of library.members) {
      assert.equal(member.role, "dm", "A closed shared session must retain its linked DM identity");
      assert.equal(member.closed, true);
      const before = await storedRoomOf(DB, member.code);
      const request = { code: member.code, reopen: true, revision: member.room_revision };
      assert.equal(
        (await call("resume", { ...request, role: "dm" }, player.cookie)).response.status,
        403,
      );
      assert.equal(
        (await call("resume", { code: member.code }, phone.cookie)).response.status,
        409,
      );
      assert.equal(
        (await call("resume", { ...request, revision: 0 }, phone.cookie)).response.status,
        409,
      );
      const pending = { ...before, drafts: { dm: [{ id: "keep-pending-action" }] } };
      await writeStoredRoom(DB, pending);
      assert.equal((await call("resume", request, phone.cookie)).response.status, 409);
      assert.deepEqual(
        await storedRoomOf(DB, member.code),
        pending,
        "Pending actions must never be discarded by reopen",
      );
      await writeStoredRoom(DB, before);
      const resumed = await call("resume", request, desktop.cookie);
      assert.equal(resumed.response.status, 200, JSON.stringify(resumed.data));
      assert.equal(resumed.data.role, "dm");
      assert.equal(resumed.data.reopened, true);
      const after = await storedRoomOf(DB, member.code);
      assert.equal(after.closed, false);
      assert.deepEqual(
        after.table,
        before.table,
        "Money, inventory, journal and campaign data are preserved",
      );
      assert.equal(after.revision, before.revision + 1);
      assert.deepEqual(
        after.seats.map((s) => s.role),
        ["dm"],
      );
      await assert.rejects(
        roomState({ code: member.code, token: `${member.code}-player-token` }),
        /not seated/,
      );
      assert.equal((await call("resume", request, player.cookie)).response.status, 403);
      assert.equal(
        (await call("resume", request, phone.cookie)).response.status,
        200,
        "A repeated DM resume is safe across devices",
      );
      assert.equal(
        (await storedRoomOf(DB, member.code)).revision,
        after.revision,
      );
    }
  } finally {
    DB.close();
    delete globalThis.__env__;
  }
});
test("accounts enforce owner isolation, CSRF, durable sessions, and revoked memberships", async () => {
  const { DB, call, signup } = setup();
  try {
    const a = await signup("a@example.com"),
      b = await signup("b@example.com");
    assert.equal((await call("library")).response.status, 401);
    assert.equal(
      (await call("character", { name: "Stolen" }, a.cookie, "https://evil.example")).response
        .status,
      403,
    );
    const me = await call("library", undefined, a.cookie);
    assert.equal(me.data.user.email, "a@example.com");
    const room = {
      code: "TESTROOM",
      seats: [{ id: "dm-seat", token: "private-token", role: "dm", purseIds: [] }],
      table: {},
    };
    await DB.prepare("INSERT INTO campaign_rooms (code,revision,body) VALUES (?,1,?)")
      .bind(room.code, JSON.stringify(room))
      .run();
    assert.equal(
      (await call("link", { code: room.code, token: "wrong", name: "Game" }, a.cookie)).response
        .status,
      403,
    );
    assert.equal(
      (await call("link", { code: room.code, token: "private-token", name: "Game" }, a.cookie))
        .response.status,
      200,
    );
    assert.equal((await call("resume", { code: room.code }, b.cookie)).response.status, 404);
    assert.equal(
      (await call("link", { code: room.code, token: "private-token", name: "Game" }, b.cookie))
        .response.status,
      409,
    );
    assert.equal((await call("resume", { code: room.code }, a.cookie)).data.role, "dm");
    room.seats = [];
    await DB.prepare("UPDATE campaign_rooms SET body=? WHERE code=?")
      .bind(JSON.stringify(room), room.code)
      .run();
    assert.equal((await call("resume", { code: room.code }, a.cookie)).response.status, 403);
    const payload = {
      kind: "quire",
      version: 2,
      purses: [],
      holdings: [],
      ledger: [],
      shops: [],
      stock: [],
      books: [],
      articles: [],
    };
    const backup = await call("backup", { name: "Campaign", payload }, a.cookie);
    assert.equal(backup.response.status, 200);
    assert.equal(
      (await call("read-backup", { id: backup.data.id }, b.cookie)).response.status,
      404,
    );
    await call("remove", { kind: "backup", id: backup.data.id }, b.cookie);
    assert.equal(
      (await call("read-backup", { id: backup.data.id }, a.cookie)).response.status,
      200,
    );
    assert.equal(
      (await call("backup", { name: "PDF", payload: { ...payload, books: [{}] } }, a.cookie))
        .response.status,
      400,
    );
    await call("character", { name: "Kaito", description: "Sword dancer" }, a.cookie);
    assert.equal((await call("library", undefined, b.cookie)).data.characters.length, 0);
    assert.equal((await call("library", undefined, a.cookie)).data.characters[0].name, "Kaito");
    await call("auth/sign-out", {}, a.cookie);
    assert.equal((await call("library", undefined, a.cookie)).response.status, 401);
  } finally {
    DB.close();
  }
});
test("failed sign-ins slow one email down, the same way for unknown emails, and never lock it", async () => {
  const { DB, env, call, signup } = setup();
  globalThis.__env__ = env;
  try {
    await signup("throttle@example.com");
    // One network (audit 2026-11-10 H3: the wait is keyed on the email plus the network).
    const tries = async (email, password = "not the right password at all", address = "192.0.2.250") => {
      await clearAuthLimiter(DB);
      const r = await call("auth/sign-in/email", { email, password }, "", origin, address);
      return {
        status: r.response.status,
        data: r.data,
        retry: r.response.headers.get("retry-after"),
      };
    };
    const known = [],
      unknown = [];
    for (let i = 0; i < 6; i++) {
      known.push(await tries("throttle@example.com"));
      unknown.push(await tries("no-such-account@example.com"));
    }
    assert.deepEqual(
      known.map((r) => r.status),
      [401, 401, 401, 401, 401, 429],
    );
    // No enumeration signal: identical statuses, bodies and waits for a registered address.
    assert.deepEqual(unknown, known);
    // The right password waits too on that network, but only until the wait ends...
    assert.equal((await tries("throttle@example.com", "a long unique test password")).status, 429);
    // ...and never on another network (audit 2026-11-10 H3).
    const elsewhere = await tries("throttle@example.com", "a long unique test password", "198.51.100.33");
    assert.equal(elsewhere.status, 200, JSON.stringify(elsewhere.data));
    await DB.prepare("UPDATE signin_throttle SET blocked_until=0").run();
    const ok = await tries("throttle@example.com", "a long unique test password");
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    const keys = (await DB.prepare("SELECT key FROM signin_throttle").all()).results.map((r) => r.key);
    assert.ok(
      !keys.includes(await signinKey("throttle@example.com", signinNetwork("192.0.2.250"), env.ACCOUNT_SECRET)),
      "a successful sign-in clears that network's count",
    );
    assert.ok(
      keys.includes(await signinKey("no-such-account@example.com", signinNetwork("192.0.2.250"), env.ACCOUNT_SECRET)),
      "the unknown address keeps its count",
    );
  } finally {
    delete globalThis.__env__;
    DB.close();
  }
});
test("app-origin sign-ups and sign-ins have a small per-network allowance; the website keeps its own (audit 2026-11-10 H1)", async () => {
  const { DB, env, call, signup } = setup();
  globalThis.__env__ = env;
  try {
    const app = "https://localhost";
    const phoneWifi = "203.0.113.40";
    const appSignup = async (email, address = phoneWifi) =>
      (await clearAuthLimiter(DB), call("auth/sign-up/email", { email, password: "a long unique test password", name: "App" }, "", app, address));
    for (let i = 0; i < APP_CREDENTIAL_LIMITS.signUpsPerDay; i++) {
      const r = await appSignup(`app-${i}@example.com`);
      assert.equal(r.response.status, 200, JSON.stringify(r.data));
    }
    const refused = await appSignup("app-extra@example.com");
    assert.equal(refused.response.status, 429);
    assert.match(refused.data.error, /accounts in the app today/);
    assert.ok(Number(refused.response.headers.get("retry-after")) > 0);
    assert.equal(refused.response.headers.get("access-control-allow-origin"), app);
    assert.equal(await DB.prepare("SELECT 1 FROM user WHERE email='app-extra@example.com'").first(), null);
    // The website from the same network, and the app from another network, still sign up.
    await clearAuthLimiter(DB);
    const web = await call("auth/sign-up/email", { email: "web@example.com", password: "a long unique test password", name: "Web" }, "", origin, phoneWifi);
    assert.equal(web.response.status, 200, JSON.stringify(web.data));
    assert.equal((await appSignup("app-elsewhere@example.com", "203.0.113.41")).response.status, 200);
    // App sign-ins: the hourly allowance, then a refusal that names the website.
    await signup("app-signin@example.com");
    const appSignin = async () => (
      await clearAuthLimiter(DB),
      call("auth/sign-in/email", { email: "app-signin@example.com", password: "a long unique test password" }, "", app, phoneWifi)
    );
    for (let i = 0; i < APP_CREDENTIAL_LIMITS.signInsPerHour; i++)
      assert.equal((await appSignin()).response.status, 200);
    const late = await appSignin();
    assert.equal(late.response.status, 429);
    assert.match(late.data.error, /sign in on lootsplitter\.com/);
  } finally {
    delete globalThis.__env__;
    DB.close();
  }
});

test("sign-up tells one network that an email is registered only a few times a day (audit 2026-11-10 H5)", async () => {
  const { DB, env, call, signup } = setup();
  globalThis.__env__ = env;
  try {
    await signup("registered@example.com");
    const probe = "192.0.2.230";
    const attempt = async (email) => (
      await clearAuthLimiter(DB),
      call("auth/sign-up/email", { email, password: "a long unique test password", name: "Probe" }, "", origin, probe)
    );
    for (let i = 0; i < DUPLICATE_SIGNUP_REPLIES_PER_DAY; i++)
      assert.equal((await attempt("registered@example.com")).response.status, 422);
    const registered = await attempt("registered@example.com");
    const unregistered = await attempt("unregistered@example.com");
    assert.equal(registered.response.status, 429);
    assert.deepEqual(unregistered.data, registered.data, "the same reply whether or not the email is registered");
    assert.equal(unregistered.response.status, 429);
    assert.match(registered.data.error, /Too many sign-up attempts from this network today/);
    assert.equal(await DB.prepare("SELECT 1 FROM user WHERE email='unregistered@example.com'").first(), null);
    // New accounts from the same network before the cap never used it up.
    const fresh = await call("auth/sign-up/email", { email: "fresh@example.com", password: "a long unique test password", name: "Fresh" }, "", origin, "192.0.2.231");
    assert.equal(fresh.response.status, 200, JSON.stringify(fresh.data));
  } finally {
    delete globalThis.__env__;
    DB.close();
  }
});

test("the storage guard refuses new backups, characters and map images through the API, never reads (audit 2026-11-10 H2)", async () => {
  const { DB, env, call, signup } = setup();
  globalThis.__env__ = env;
  try {
    const dm = await signup("guard-api@example.com");
    const kept = await call("character", { name: "Kept" }, dm.cookie);
    assert.equal(kept.response.status, 200);
    const now = Date.now();
    await DB.prepare("INSERT OR IGNORE INTO owner_monitor_registry(id,body,registered_at) VALUES('cloudflare-usage','{}',0)").run();
    await DB.prepare("INSERT INTO owner_monitor_logs(id,source,observed_at,collected_at,summary,body) VALUES('usage:guard','cloudflare-usage',?,?,'usage',?)")
      .bind(now, now, JSON.stringify({ usage: { state: "ready", checkedAt: now, data: { metrics: [{ key: "d1StorageBytes", state: "ready", current: { value: 4_200_000_000 } }] } } }))
      .run();
    const payload = { kind: "quire", version: 2, purses: [], holdings: [], ledger: [], shops: [], stock: [] };
    for (const [path, body] of [
      ["backup", { name: "Guarded", payload }],
      ["character", { name: "Guarded" }],
      ["map-assets", { request: { action: "begin", manifest: { id: "x" } } }],
    ]) {
      const r = await call(path, body, dm.cookie);
      assert.equal(r.response.status, 507, `${path}: ${JSON.stringify(r.data)}`);
      assert.match(r.data.error, /online storage is nearly full/);
    }
    const library = await call("library", undefined, dm.cookie);
    assert.equal(library.response.status, 200);
    assert.deepEqual(library.data.characters.map((c) => c.name), ["Kept"]);
    assert.equal((await call("remove", { kind: "character", id: kept.data.id }, dm.cookie)).response.status, 200);
  } finally {
    delete globalThis.__env__;
    DB.close();
  }
});

test("the sign-in email changes only with the session and the current password", async () => {
  const { DB, call, signup } = setup();
  try {
    const a = await signup("old-address@example.com");
    const other = await signup("taken@example.com");
    const password = "a long unique test password";
    const key = await call("recovery-key", {}, a.cookie);
    // No session, a wrong password, a bad address and a taken address change nothing.
    assert.equal((await call("email", { email: "new-address@example.com", password })).response.status, 401);
    const wrong = await call("email", { email: "new-address@example.com", password: "not the password!" }, a.cookie);
    assert.equal(wrong.response.status, 401, JSON.stringify(wrong.data));
    assert.equal((await call("email", { email: "not an address", password }, a.cookie)).response.status, 400);
    assert.equal((await call("email", { email: "Taken@Example.com", password }, a.cookie)).response.status, 409);
    assert.equal((await call("email", { email: "old-address@example.com", password }, a.cookie)).response.status, 400);
    assert.equal((await call("library", undefined, a.cookie)).data.user.email, "old-address@example.com");
    // The change succeeds and is stored lower case.
    const changed = await call("email", { email: " New-Address@Example.com ", password }, a.cookie);
    assert.equal(changed.response.status, 200, JSON.stringify(changed.data));
    assert.deepEqual(changed.data, { email: "new-address@example.com" });
    // The session stays signed in and shows the new address; the other account is untouched.
    assert.equal((await call("library", undefined, a.cookie)).data.user.email, "new-address@example.com");
    assert.equal((await call("library", undefined, other.cookie)).data.user.email, "taken@example.com");
    await clearAuthLimiter(DB);
    assert.equal((await call("auth/sign-in/email", { email: "new-address@example.com", password })).response.status, 200);
    assert.notEqual((await call("auth/sign-in/email", { email: "old-address@example.com", password })).response.status, 200);
    // The recovery key follows the account to its new address.
    const recovered = await call("recover", { email: "new-address@example.com", key: key.data.key, password: "replacement password here" });
    assert.equal(recovered.response.status, 200, JSON.stringify(recovered.data));
    // Five attempts a day, wrong passwords included; the sixth is refused before the password is looked at.
    const again = await call("auth/sign-in/email", { email: "new-address@example.com", password: "replacement password here" });
    assert.equal(again.response.status, 200, JSON.stringify(again.data));
    assert.equal((await call("email", { email: "third-address@example.com", password: "not the password!" }, again.cookie)).response.status, 401);
    const limited = await call("email", { email: "third-address@example.com", password: "replacement password here" }, again.cookie);
    assert.equal(limited.response.status, 429, JSON.stringify(limited.data));
    assert.ok(Number(limited.response.headers.get("retry-after")) > 0);
    assert.equal((await call("library", undefined, again.cookie)).data.user.email, "new-address@example.com");
  } finally {
    DB.close();
  }
});

test("recovery rotates the key, revokes sessions and rejects replay", async () => {
  const { DB, call, signup } = setup();
  try {
    const a = await signup("recover@example.com");
    const key = await call("recovery-key", {}, a.cookie);
    assert.equal(key.data.key.length, 64);
    const wrong = await call("recover", {
      email: "recover@example.com",
      key: "wrong",
      password: "replacement password here",
    });
    assert.equal(wrong.response.status, 401);
    const recovered = await call("recover", {
      email: "recover@example.com",
      key: key.data.key,
      password: "replacement password here",
    });
    assert.equal(recovered.response.status, 200, JSON.stringify(recovered.data));
    assert.equal((await call("library", undefined, a.cookie)).response.status, 401);
    assert.equal(
      (
        await call("recover", {
          email: "recover@example.com",
          key: key.data.key,
          password: "another replacement password",
        })
      ).response.status,
      401,
    );
    assert.equal(
      (
        await call("auth/sign-in/email", {
          email: "recover@example.com",
          password: "replacement password here",
        })
      ).response.status,
      200,
    );
  } finally {
    DB.close();
  }
});

/** The stored room (assembled when sectioned) and a same-revision write through the storage API. */
const storedRoomOf = async (DB, code) => (await readStoredRoom(DB, code)).room;
async function writeStoredRoom(DB, room) {
  const current = await readStoredRoom(DB, room.code);
  await DB.batch(roomWriteStatements(DB, room, { expect: current.version }).statements);
}

test("signed native sessions work without third-party cookies; unsigned tokens fail", async () => {
  const { DB, env } = setup();
  try {
    const request = (path, body, token) =>
      handleAccounts(
        new Request(origin + "/api/account/" + path, {
          method: body ? "POST" : "GET",
          headers: {
            origin: "https://localhost",
            "content-type": "application/json",
            "cf-connecting-ip": "192.0.2.77",
            ...(token ? { authorization: `Bearer ${token}` } : {}),
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        }),
        env,
      );
    const response = await request("auth/sign-up/email", {
      email: "native@example.com",
      name: "Native",
      password: "native password testing 2026",
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), "https://localhost");
    const token = response.headers.get("set-auth-token");
    assert.ok(token);
    assert.equal((await request("library", undefined, token)).status, 200);
    assert.equal((await request("library", undefined, "forged-token")).status, 401);
    await request("auth/sign-out", {}, token);
    assert.equal((await request("library", undefined, token)).status, 401);
  } finally {
    DB.close();
  }
});

test("site owner grants are server-only, revocable, audited and conflict-safe", async () => {
  const { DB, call, signup } = setup();
  try {
    const a = await signup("owner@example.com"),
      b = await signup("member@example.com");
    const id = a.data.user.id;
    assert.equal((await call("owner")).response.status, 401);
    assert.equal((await call("owner", undefined, a.cookie)).response.status, 403);
    assert.equal((await call("library", undefined, a.cookie)).data.user.role, "member");
    await DB.prepare("INSERT INTO site_roles VALUES (?,'owner',?)").bind(id, Date.now()).run();
    assert.equal((await call("library", undefined, a.cookie)).data.user.role, "owner");
    const overview = await call("owner", undefined, a.cookie);
    assert.equal(overview.response.status, 200);
    assert.equal(overview.data.stats.accounts, 2);
    assert.equal(JSON.stringify(overview.data).includes("member@example.com"), false);
    const announcement = {
      title: "News",
      message: "Hello <b>party</b>",
      published: true,
      revision: 0,
    };
    assert.equal((await call("site-announcement")).data.announcement, null);
    assert.equal((await call("owner/announcement", announcement, b.cookie)).response.status, 403);
    assert.equal(
      (await call("owner/announcement", announcement, a.cookie, "https://evil.example")).response
        .status,
      403,
    );
    assert.equal((await call("owner/announcement", announcement, a.cookie)).response.status, 200);
    assert.equal((await call("owner/announcement", announcement, a.cookie)).response.status, 409);
    assert.deepEqual((await call("site-announcement")).data.announcement, {
      title: announcement.title,
      message: announcement.message,
    });
    assert.equal((await DB.prepare("SELECT COUNT(*) AS n FROM site_audit").first()).n, 1);
    assert.equal(
      (
        await call(
          "owner/announcement",
          { ...announcement, published: false, revision: 1 },
          a.cookie,
        )
      ).response.status,
      200,
    );
    assert.equal((await call("site-announcement")).data.announcement, null);
    assert.equal((await call("site-donations")).data.donationUrl, null);
    for (const donationUrl of [
      "javascript:alert(1)",
      "http://example.com",
      "https://user:password@example.com",
      "not a url",
    ]) {
      assert.equal(
        (await call("owner/donations", { donationUrl, revision: 0 }, a.cookie)).response.status,
        400,
      );
    }
    const donation = { donationUrl: "https://example.com/support", revision: 0 };
    assert.equal((await call("owner/donations", donation)).response.status, 401);
    assert.equal(
      (await call("owner/donations", { ...donation, userId: id }, b.cookie)).response.status,
      403,
    );
    assert.equal((await call("owner/donations", donation, a.cookie)).response.status, 200);
    assert.equal((await call("owner/donations", donation, a.cookie)).response.status, 409);
    assert.equal((await call("site-donations")).data.donationUrl, donation.donationUrl);
    assert.equal(
      (await call("owner/donations", { donationUrl: "", revision: 1 }, a.cookie)).response.status,
      200,
    );
    assert.equal((await call("site-donations")).data.donationUrl, null);
    assert.equal((await DB.prepare("SELECT COUNT(*) AS n FROM site_audit").first()).n, 4);
    await DB.prepare("DELETE FROM site_roles WHERE user_id=?").bind(id).run();
    assert.equal((await call("owner", undefined, a.cookie)).response.status, 403);
    assert.equal(
      (await call("owner/donations", { ...donation, revision: 2 }, a.cookie)).response.status,
      403,
    );
  } finally {
    DB.close();
  }
});

test("member moderation enforces role hierarchy, bans, revocation, and audit revisions", async () => {
  const { DB, call, signup } = setup();
  try {
    const owner = await signup("siteowner@example.com"),
      admin = await signup("admin@example.com"),
      mod = await signup("mod@example.com"),
      member = await signup("ordinary@example.com");
    for (const [u, role] of [
      [owner, "owner"],
      [admin, "admin"],
      [mod, "moderator"],
    ])
      await DB.prepare("INSERT INTO site_roles VALUES (?,?,?)")
        .bind(u.data.user.id, role, Date.now())
        .run();
    const id = member.data.user.id;
    assert.equal((await call("staff/members", undefined, member.cookie)).response.status, 403);
    const directory = await call("staff/members", undefined, owner.cookie);
    assert.equal(directory.data.total, 4);
    assert.ok(directory.data.members.every((m) => "member_since" in m && "last_online" in m));
    const act = (action, revision, extra = {}) => ({
      id,
      action,
      revision,
      reason: "Test moderation reason",
      ...extra,
    });
    assert.equal(
      (await call("staff/action", act("role", 0, { role: "admin" }), admin.cookie)).response.status,
      403,
    );
    assert.equal(
      (await call("staff/action", act("ban", 0, { until: null }), mod.cookie)).response.status,
      403,
    );
    assert.equal(
      (
        await call(
          "staff/action",
          { ...act("ban", 0, { until: null }), id: owner.data.user.id },
          admin.cookie,
        )
      ).response.status,
      403,
    );
    assert.equal((await call("staff/action", act("warn", 0), mod.cookie)).response.status, 200);
    assert.equal((await call("staff/action", act("warn", 0), mod.cookie)).response.status, 409);
    assert.equal(
      (await call("library", undefined, member.cookie)).data.notices[0].reason,
      "Test moderation reason",
    );
    assert.equal(
      (await call("staff/action", act("ban", 1, { until: Date.now() + 86400000 }), mod.cookie))
        .response.status,
      200,
    );
    assert.equal((await call("library", undefined, member.cookie)).response.status, 401);
    const login = () =>
      call("auth/sign-in/email", {
        email: "ordinary@example.com",
        password: "a long unique test password",
      });
    assert.equal((await login()).response.status, 403);
    await DB.prepare("UPDATE member_access SET ban_until=? WHERE user_id=?")
      .bind(Date.now() - 1, id)
      .run();
    assert.equal((await login()).response.status, 200);
    assert.equal(
      (await call("staff/action", act("ban", 2, { until: null }), admin.cookie)).response.status,
      200,
    );
    assert.equal((await login()).response.status, 403);
    assert.equal(
      (await call("staff/action", act("restore", 3), admin.cookie)).response.status,
      200,
    );
    const signed = await login();
    assert.equal(signed.response.status, 200);
    assert.equal((await call("staff/action", act("revoke", 4), admin.cookie)).response.status, 200);
    assert.equal((await login()).response.status, 403);
    assert.equal(
      (await DB.prepare("SELECT COUNT(*) AS n FROM user WHERE id=?").bind(id).first()).n,
      1,
    );
    assert.equal(
      (await call("staff/action", act("restore", 5), owner.cookie)).response.status,
      200,
    );
    assert.equal(
      (await call("staff/action", act("role", 6, { role: "moderator" }), owner.cookie)).response
        .status,
      200,
    );
    assert.equal((await call("staff/action", act("revoke", 7), admin.cookie)).response.status, 403);
    assert.equal(
      (await call("staff/action", act("role", 7, { role: "member" }), owner.cookie)).response
        .status,
      200,
    );
    assert.equal(
      (
        await DB.prepare("SELECT COUNT(*) AS n FROM moderation_audit WHERE target_id=?")
          .bind(id)
          .first()
      ).n,
      8,
    );
  } finally {
    DB.close();
  }
});

test("profile edits are private, validated, optimistic, and ignore role injection", async () => {
  const { DB, call, signup } = setup();
  try {
    const user = await signup("profile@example.com");
    const me = await call("library", undefined, user.cookie);
    assert.ok(me.data.profile.member_since);
    assert.ok(me.data.profile.last_online);
    const profile = {
      name: "Updated name",
      introduction: "Hello <script>literal</script>",
      portrait: "",
      contact_email: "contact@example.com",
      share_contact: false,
      email_opt_in: true,
      revision: 0,
      role: "owner",
    };
    assert.equal(
      (
        await call(
          "profile",
          { ...profile, portrait: "https://tracking.example.com/image" },
          user.cookie,
        )
      ).response.status,
      400,
    );
    assert.equal((await call("profile", profile, user.cookie)).response.status, 200);
    assert.equal(
      (await call("profile", { ...profile, name: "Conflict" }, user.cookie)).response.status,
      409,
    );
    const saved = await call("library", undefined, user.cookie);
    assert.equal(saved.data.user.role, "member");
    assert.equal(saved.data.profile.name, "Updated name");
    assert.equal(saved.data.profile.email_opt_in, 1);
    assert.equal(
      (await call("profile", { ...profile, email_opt_in: false, revision: 1 }, user.cookie))
        .response.status,
      200,
    );
    assert.equal(
      (await call("profile", { ...profile, revision: 2 }, user.cookie, "https://evil.example"))
        .response.status,
      403,
    );
  } finally {
    DB.close();
  }
});

test("campaign deletion requires linked DM, confirmation and current revision; saved state survives", async () => {
  const { DB, call, signup } = setup();
  try {
    const dm = await signup("campaign-dm@example.com"),
      player = await signup("campaign-player@example.com");
    const room = {
      code: "DELETE01",
      revision: 1,
      seats: [
        { id: "dm-seat", token: "dm-token", role: "dm", purseIds: [] },
        { id: "player-seat", token: "player-token", role: "player", purseIds: [] },
      ],
      table: { purses: [], holdings: [], ledger: [], shops: [], stock: [], notes: [] },
      drafts: {},
    };
    await DB.prepare("INSERT INTO campaign_rooms(code,revision,body) VALUES (?,1,?)")
      .bind(room.code, JSON.stringify(room))
      .run();
    for (const [u, token] of [
      [dm, "dm-token"],
      [player, "player-token"],
    ])
      assert.equal(
        (await call("link", { code: room.code, token, name: "Saved campaign" }, u.cookie)).response
          .status,
        200,
      );
    room.table.notes = [
      { id: "private", to: "player", text: "private message" },
      { id: "party", to: "party", text: "party message" },
    ];
    room.table.realm = { scale: 2 };
    // Each link bumps the room revision (one per linked seat).
    const { revision } = await DB.prepare("SELECT revision FROM campaign_rooms WHERE code=?")
      .bind(room.code)
      .first();
    assert.equal(revision, 3);
    room.revision = revision;
    await DB.prepare("UPDATE campaign_rooms SET body=? WHERE code=?")
      .bind(JSON.stringify(room), room.code)
      .run();
    const body = { code: room.code, action: "delete", confirm: room.code, revision };
    assert.equal((await call("campaign", body, player.cookie)).response.status, 403);
    assert.equal(
      (await call("campaign", { ...body, confirm: "wrong" }, dm.cookie)).response.status,
      400,
    );
    assert.equal(
      (await call("campaign", { ...body, revision: 0 }, dm.cookie)).response.status,
      409,
    );
    assert.equal(
      (await call("campaign", { action: "rename", code: room.code, name: "New title" }, dm.cookie))
        .response.status,
      200,
    );
    assert.equal((await call("campaign", body, dm.cookie)).response.status, 200);
    assert.equal(
      await DB.prepare("SELECT code FROM campaign_rooms WHERE code=?").bind(room.code).first(),
      null,
    );
    const library = await call("library", undefined, dm.cookie);
    assert.equal(library.data.members.length, 0);
    assert.equal(library.data.backups.length, 1);
    const saved = (await call("read-backup", { id: library.data.backups[0].id }, dm.cookie)).data
      .payload;
    assert.deepEqual(saved.notes, [{ id: "party", to: "party", text: "party message" }]);
    assert.deepEqual(saved.settings, { scale: 2 });
    assert.ok(saved.exportedAt);
    assert.equal(
      (await call("read-backup", { id: library.data.backups[0].id }, player.cookie)).response
        .status,
      404,
    );
  } finally {
    DB.close();
  }
});

test("server monitoring is owner/admin only, no-store and exposes aggregates without secrets", async () => {
  const { DB, env, call, signup } = setup();
  try {
    const member = await signup("monitor@example.com");
    const id = member.data.user.id;
    assert.equal((await call("monitor")).response.status, 401);
    assert.equal((await call("monitor", undefined, member.cookie)).response.status, 403);
    await DB.prepare("INSERT INTO site_roles VALUES (?,'moderator',?)").bind(id, Date.now()).run();
    assert.equal((await call("monitor", undefined, member.cookie)).response.status, 403);
    await DB.prepare("UPDATE site_roles SET role='admin' WHERE user_id=?").bind(id).run();
    env.ASSETS = {
      fetch: async (request) => {
        assert.equal(new URL(request.url).pathname, "/favicon.svg");
        assert.equal(request.method, "HEAD");
        assert.equal(request.headers.get("cookie"), null);
        return new Response(null, { headers: { "content-type": "image/svg+xml" } });
      },
    };
    env.CF_VERSION_METADATA = { id: "release-123", timestamp: "2026-10-02T00:00:00Z" };
    await DB.prepare("INSERT INTO push_config VALUES ('vapid',?)")
      .bind('{"privateKey":"DO-NOT-EXPOSE"}')
      .run();
    const result = await call("monitor", undefined, member.cookie);
    assert.equal(result.response.status, 200);
    assert.equal(result.response.headers.get("cache-control"), "no-store");
    assert.equal(result.data.status, "healthy");
    assert.equal(result.data.stats.accounts, 1);
    assert.equal(result.data.stats.active5m, 1);
    assert.equal(result.data.stats.pushConfigured, 1);
    assert.equal(result.data.stats.sharedCampaigns, 0);
    assert.equal(result.data.version.id, "release-123");
    assert.doesNotMatch(
      JSON.stringify(result.data),
      /DO-NOT-EXPOSE|monitor@example.com|privateKey|token/,
    );
    await DB.prepare("UPDATE site_roles SET role='owner' WHERE user_id=?").bind(id).run();
    assert.equal((await call("monitor", undefined, member.cookie)).response.status, 200);
    assert.equal(
      (await call("monitor", undefined, member.cookie, "https://evil.example")).response.status,
      403,
    );
    assert.equal((await call("monitor", {}, member.cookie)).response.status, 404);
    env.ASSETS.fetch = async () =>
      new Response("not an asset", { headers: { "content-type": "text/html" } });
    const failedAsset = await call("monitor", undefined, member.cookie);
    assert.equal(failedAsset.data.status, "degraded");
    assert.equal(failedAsset.data.checks[1].status, "unavailable");
    assert.equal(failedAsset.data.stats.accounts, 1);
    await DB.prepare("UPDATE site_roles SET role='moderator' WHERE user_id=?").bind(id).run();
    assert.equal((await call("monitor", undefined, member.cookie)).response.status, 403);
    await DB.prepare("UPDATE site_roles SET role='admin' WHERE user_id=?").bind(id).run();
    await DB.prepare("UPDATE member_access SET status='revoked' WHERE user_id=?").bind(id).run();
    assert.equal((await call("monitor", undefined, member.cookie)).response.status, 403);
  } finally {
    DB.close();
  }
});

test("owner overview requires current owner session and returns actual account without provider secrets", async () => {
  const { DB, env, call, signup } = setup();
  try {
    const member = await signup("owner-monitor@example.com");
    const id = member.data.user.id;
    assert.equal((await call("owner/monitor")).response.status, 401);
    assert.equal((await call("owner/monitor", undefined, member.cookie)).response.status, 403);
    await DB.prepare("INSERT INTO site_roles VALUES (?,'admin',?)").bind(id, Date.now()).run();
    assert.equal((await call("owner/monitor", undefined, member.cookie)).response.status, 403);
    await DB.prepare("UPDATE site_roles SET role='moderator' WHERE user_id=?").bind(id).run();
    assert.equal((await call("owner/monitor", undefined, member.cookie)).response.status, 403);
    await DB.prepare("UPDATE site_roles SET role='owner' WHERE user_id=?").bind(id).run();
    env.ASSETS = {
      fetch: async (request) => {
        assert.equal(request.headers.get("cookie"), null);
        return new URL(request.url).pathname === "/favicon.svg"
          ? new Response(null, { headers: { "content-type": "image/svg+xml" } })
          : Response.json({ commit: "b".repeat(40), private: "DO-NOT-EXPOSE" });
      },
    };
    const result = await call("owner/monitor", undefined, member.cookie);
    assert.equal(result.response.status, 200);
    assert.equal(result.response.headers.get("cache-control"), "no-store");
    assert.deepEqual(result.data.account, { name: "Test DM", email: "owner-monitor@example.com" });
    assert.equal(result.data.health.stats.accounts, 1);
    assert.equal(result.data.analytics.data.metrics.sessions, 0);
    assert.equal(result.data.traffic.state, "not-connected");
    assert.equal(result.data.development.state, "not-connected");
    assert.deepEqual(result.data.release.data, { commit: "b".repeat(40) });
    assert.doesNotMatch(JSON.stringify(result.data), /DO-NOT-EXPOSE|ACCOUNT_SECRET/);
    assert.equal(
      (await call("owner/monitor", undefined, member.cookie, "https://evil.example")).response
        .status,
      403,
    );
    assert.equal((await call("owner/monitor", {}, member.cookie)).response.status, 404);
    // Expire the shared provider snapshot so this remains an in-flight revocation check.
    await DB.prepare("UPDATE owner_monitor_snapshots SET collected_at=0").run();
    env.ASSETS.fetch = async () => {
      await DB.prepare("UPDATE site_roles SET role='admin' WHERE user_id=?").bind(id).run();
      return Response.json({ commit: "b".repeat(40) });
    };
    assert.equal((await call("owner/monitor", undefined, member.cookie)).response.status, 403);
    await DB.prepare("UPDATE site_roles SET role='owner' WHERE user_id=?").bind(id).run();
    await DB.prepare("UPDATE owner_monitor_snapshots SET collected_at=0").run();
    env.ASSETS.fetch = async () => {
      await DB.prepare("DELETE FROM session WHERE userId=?").bind(id).run();
      return Response.json({ commit: "b".repeat(40) });
    };
    assert.equal((await call("owner/monitor", undefined, member.cookie)).response.status, 401);
  } finally {
    DB.close();
  }
});

test("server monitoring reports partial failure without leaking database exceptions", async () => {
  const { serverMonitor } = await import("../cloudflare/monitoring.mjs");
  const DB = {
    prepare(sql) {
      return {
        bind() {
          return this;
        },
        async first() {
          if (sql.includes("site_roles")) return { role: "admin" };
          throw new Error("sensitive SQL and credentials");
        },
      };
    },
  };
  const result = await serverMonitor(
    {
      DB,
      ACCOUNT_ORIGIN: origin,
      ASSETS: {
        fetch: async () => new Response(null, { headers: { "content-type": "image/svg+xml" } }),
      },
    },
    "admin",
  );
  assert.equal(result.status, "degraded");
  assert.equal(result.stats, null);
  assert.equal(result.checks[0].status, "unavailable");
  assert.equal(result.checks[1].status, "healthy");
  assert.doesNotMatch(JSON.stringify(result), /sensitive|credentials/);
});

test("bug reports keep member data private, enforce quotas and safely audit triage", async () => {
  const { DB, call, signup } = setup();
  try {
    const a = await signup("bug-a@example.com"),
      b = await signup("bug-b@example.com");
    const payload = {
      requestKey: crypto.randomUUID(),
      title: "Shop stops responding",
      area: "shops",
      description: "<script>alert(1)</script>",
      steps: "Open shop",
      expected: "Items load",
      diagnostics: {
        appVersion: "1.3.1",
        platform: "web",
        browser: "test",
        viewport: "390 × 844",
        token: "must not store",
      },
      status: "fixed",
      user_id: b.data.user.id,
    };
    assert.equal((await call("reports")).response.status, 401);
    assert.equal(
      (await call("reports", payload, a.cookie, "https://evil.example")).response.status,
      403,
    );
    assert.equal(
      (await call("reports", { ...payload, title: "x".repeat(121) }, a.cookie)).response.status,
      400,
    );
    const first = await call("reports", payload, a.cookie);
    assert.equal(first.response.status, 201, JSON.stringify(first.data));
    const id = first.data.id;
    assert.equal((await call("reports", payload, a.cookie)).data.id, id);
    assert.equal((await call("reports", undefined, a.cookie)).data.reports.length, 1);
    assert.equal((await call("reports", undefined, b.cookie)).data.reports.length, 0);
    assert.equal((await call("reports/detail", { id }, b.cookie)).response.status, 404);
    const detail = (await call("reports/detail", { id }, a.cookie)).data;
    assert.equal(detail.status, "new");
    assert.equal(detail.diagnostics.token, undefined);
    assert.equal(detail.description, payload.description);
    assert.equal(detail.user_id, undefined);
    for (let i = 0; i < 4; i++)
      assert.equal(
        (await call("reports", { ...payload, requestKey: crypto.randomUUID() }, a.cookie)).response
          .status,
        201,
      );
    assert.equal(
      (await call("reports", { ...payload, requestKey: crypto.randomUUID() }, a.cookie)).response
        .status,
      429,
    );
    assert.equal((await call("reports", payload, a.cookie)).data.id, id);
    const update = {
      id,
      status: "reviewing",
      priority: "high",
      response: "Reproduced; investigating.",
      revision: 0,
    };
    assert.equal((await call("reports/update", update, a.cookie)).response.status, 403);
    await DB.prepare("INSERT INTO site_roles VALUES (?,'moderator',?)")
      .bind(b.data.user.id, Date.now())
      .run();
    assert.equal((await call("reports?scope=all", undefined, b.cookie)).response.status, 403);
    await DB.prepare("UPDATE site_roles SET role='admin' WHERE user_id=?")
      .bind(b.data.user.id)
      .run();
    assert.equal((await call("reports?scope=all", undefined, b.cookie)).data.reports.length, 5);
    assert.equal((await call("reports/update", update, b.cookie)).response.status, 200);
    assert.equal((await call("reports/update", update, b.cookie)).response.status, 409);
    const revised = (await call("reports/detail", { id }, a.cookie)).data;
    assert.equal(revised.response, update.response);
    assert.equal(revised.revision, 1);
    assert.equal(revised.history.length, 1);
    assert.equal(
      (await call("reports?status=reviewing", undefined, a.cookie)).data.reports.length,
      1,
    );
    assert.equal((await call("reports?offset=-1", undefined, a.cookie)).response.status, 400);
    await DB.prepare("UPDATE member_access SET status='revoked' WHERE user_id=?")
      .bind(b.data.user.id)
      .run();
    assert.equal((await call("reports?scope=all", undefined, b.cookie)).response.status, 403);
  } finally {
    DB.close();
  }
});

test("interactive sheets require active accounts and reject cross-origin changes", async () => {
  const { DB, call, signup } = setup();
  try {
    assert.equal((await call("sheets")).response.status, 401);
    const a = await signup("sheet-api@example.com");
    const { blankSheet } = await import("../src/lib/characters/model.mjs");
    const body = { sheet: blankSheet() };
    assert.equal(
      (await call("sheets/save", body, a.cookie, "https://evil.example")).response.status,
      403,
    );
    const saved = await call("sheets/save", body, a.cookie);
    assert.equal(saved.response.status, 200, JSON.stringify(saved.data));
    assert.equal((await call("sheets", undefined, a.cookie)).data.characters.length, 1);
    // Audit U06: each save returns the new revision, so a second save needs no refresh; a
    // retry of a save whose response was lost reports that save; a real conflict still fails.
    assert.equal(saved.data.revision, 0);
    const first = { id: saved.data.id, revision: 0, sheet: { ...blankSheet(), name: "Ada" } };
    const once = await call("sheets/save", first, a.cookie);
    assert.equal(once.response.status, 200, JSON.stringify(once.data));
    assert.equal(once.data.revision, 1);
    const retried = await call("sheets/save", first, a.cookie);
    assert.equal(retried.response.status, 200, JSON.stringify(retried.data));
    assert.equal(retried.data.revision, 1);
    const other = { ...first, sheet: { ...blankSheet(), name: "Someone else" } };
    assert.equal((await call("sheets/save", other, a.cookie)).response.status, 409);
    const second = { id: saved.data.id, revision: 1, sheet: { ...blankSheet(), name: "Ada II" } };
    const next = await call("sheets/save", second, a.cookie);
    assert.equal(next.response.status, 200, JSON.stringify(next.data));
    assert.equal(next.data.revision, 2);
    const stored = (await call("sheets/detail", { id: saved.data.id }, a.cookie)).data;
    assert.equal(stored.revision, 2);
    assert.equal(stored.body.name, "Ada II");
    await DB.prepare("UPDATE member_access SET status='revoked' WHERE user_id=?")
      .bind(a.data.user.id)
      .run();
    assert.equal(
      (
        await call(
          "sheets/roll",
          {
            id: saved.data.id,
            revision: 0,
            kind: "ability",
            key: "str",
            requestKey: crypto.randomUUID(),
          },
          a.cookie,
        )
      ).response.status,
      403,
    );
  } finally {
    DB.close();
  }
});

test("account-owned sessions rotate invitations, retain campaign data and reconnect only current account seats", async () => {
  const { DB, env, call, signup } = setup();
  globalThis.__env__ = env;
  const { openRoom, previewRoom, joinRoom, manageRoom } =
    await import("../src/lib/quire/cloud.server.ts");
  const { emptyCloudTable } = await import("../src/lib/quire/cloud.ts");
  const { blankPurse } = await import("../src/lib/quire/economy.ts");
  try {
    const dm = await signup("owned-dm@example.com"),
      player = await signup("owned-player@example.com");
    const dmId = (await call("library", undefined, dm.cookie)).data.user.id;
    const playerId = (await call("library", undefined, player.cookie)).data.user.id;
    const table = emptyCloudTable();
    table.purses = [
      { ...blankPurse("character"), id: "hero", name: "Hero" },
      { ...blankPurse("character"), id: "other", name: "Other" },
    ];
    const opened = await openRoom({ name: "DM", table, userId: dmId });
    const view = await roomState(opened);
    assert.ok(view.sessionId);
    assert.equal((await call("library", undefined, dm.cookie)).data.members[0].role, "dm");
    await assert.rejects(previewRoom(opened.code), /expired/);
    const joined = await joinRoom({
      code: opened.code,
      sessionId: view.sessionId,
      purseId: "hero",
      name: "Player",
      userId: playerId,
    });
    const again = await joinRoom({
      code: opened.code,
      sessionId: view.sessionId,
      purseId: "hero",
      name: "Player",
      userId: playerId,
    });
    assert.equal(again.token, joined.token);
    assert.equal((await call("library", undefined, player.cookie)).data.members[0].role, "player");
    await closeRoom(opened);
    await assert.rejects(roomState({ ...joined, code: opened.code }), /closed/);
    const member = (await call("library", undefined, dm.cookie)).data.members[0];
    assert.equal(
      (
        await call(
          "resume",
          { code: opened.code, reopen: true, revision: member.room_revision },
          dm.cookie,
        )
      ).response.status,
      200,
    );
    const reopened = await roomState(opened);
    assert.notEqual(reopened.sessionId, view.sessionId);
    assert.deepEqual(
      reopened.table.purses.map((p) => p.id),
      ["hero", "other"],
    );
    await assert.rejects(
      joinRoom({
        code: opened.code,
        sessionId: view.sessionId,
        purseId: "hero",
        name: "Player",
        userId: playerId,
      }),
      /expired/,
    );
    await assert.rejects(roomState({ ...joined, code: opened.code }), /not seated/);
    const fresh = await joinRoom({
      code: opened.code,
      sessionId: reopened.sessionId,
      purseId: "hero",
      name: "Player",
      userId: playerId,
    });
    assert.notEqual(fresh.token, joined.token);
    assert.equal(
      (await call("resume", { code: opened.code }, player.cookie)).data.token,
      fresh.token,
    );
    await manageRoom({ ...opened, action: "release", seatId: fresh.seatId });
    const reassigned = await joinRoom({
      code: opened.code,
      sessionId: reopened.sessionId,
      purseId: "other",
      name: "Player",
      userId: playerId,
    });
    assert.deepEqual(
      reassigned.purseIds,
      ["other"],
      "The DM can release an account player for a different character assignment",
    );
  } finally {
    delete globalThis.__env__;
    DB.close();
  }
});

test("account shortcuts persist by owner and role and reject stale writes", async () => {
  const { call, signup } = setup();
  const a = await signup("shortcuts-a@example.test"),
    b = await signup("shortcuts-b@example.test");
  assert.equal((await call("shortcuts?role=player")).response.status, 401);
  const initial = await call("shortcuts?role=player", undefined, a.cookie);
  assert.equal(initial.data.revision, 0);
  const items = [{ destination: "bank", label: "My bank", icon: "coins" }];
  const saved = await call("shortcuts", { role: "player", revision: 0, items }, a.cookie);
  assert.equal(saved.response.status, 200);
  assert.equal(saved.data.revision, 1);
  assert.equal(
    (await call("shortcuts?role=player", undefined, a.cookie)).data.items[0].label,
    "My bank",
  );
  assert.equal((await call("shortcuts?role=player", undefined, b.cookie)).data.revision, 0);
  assert.equal((await call("shortcuts?role=dm", undefined, a.cookie)).data.revision, 0);
  assert.equal(
    (await call("shortcuts", { role: "player", revision: 0, items }, a.cookie)).response.status,
    409,
  );
  const restricted = await call(
    "shortcuts",
    {
      role: "player",
      revision: 1,
      items: [{ destination: "financial", label: "Forbidden", icon: "coins" }],
    },
    a.cookie,
  );
  assert.notEqual(restricted.data.items[0].destination, "financial");
});

test("the owner link key: only the site owner makes it, and it reads without a session and without an origin", async () => {
  const { DB, env, call, signup } = setup();
  const a = await signup("link-owner@example.test"),
    b = await signup("link-member@example.test");
  assert.equal((await call("owner/link-key")).response.status, 401);
  assert.equal((await call("owner/link-key", undefined, b.cookie)).response.status, 403);
  assert.equal((await call("owner/link-key", { action: "create" }, b.cookie)).response.status, 403);
  await DB.prepare("INSERT INTO site_roles VALUES (?,'owner',?)").bind(a.data.user.id, Date.now()).run();
  assert.equal((await call("owner/link-key", { action: "create" }, b.cookie)).response.status, 403);
  assert.deepEqual((await call("owner/link-key", undefined, a.cookie)).data, { exists: false, createdAt: null, lastUsedAt: null });
  const made = await call("owner/link-key", { action: "create" }, a.cookie);
  assert.equal(made.response.status, 200);
  assert.match(made.data.key, /^lsk_[0-9a-f]{64}$/);
  assert.equal((await call("owner/link-key", undefined, a.cookie)).data.key, undefined, "the key is never shown again");
  // A server-to-server read: no cookie, no Origin header, only the key.
  const read = (key, query = "") =>
    handleAccounts(new Request(`${origin}/api/account/owner-link${query}`, { headers: key ? { authorization: `Bearer ${key}` } : {} }), env);
  const ok = await read(made.data.key);
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { campaigns: [] });
  assert.equal(ok.headers.get("cache-control"), "no-store");
  assert.equal(ok.headers.get("access-control-allow-origin"), null, "no browser on another site can read it");
  assert.equal((await read(null)).status, 401);
  assert.equal((await read(`lsk_${"1".repeat(64)}`)).status, 401);
  // A member's session cookie is no substitute for the key.
  assert.equal((await call("owner-link", undefined, b.cookie)).response.status, 401);
  assert.equal((await call("owner/link-key", { action: "revoke" }, a.cookie)).data.exists, false);
  assert.equal((await read(made.data.key)).status, 401);
});

test("the compass dial is saved per account and role, never names a screen that role cannot open, and rejects stale writes", async () => {
  const { call, signup } = setup();
  const a = await signup("dial-a@example.test"),
    b = await signup("dial-b@example.test");
  assert.equal((await call("compass-dial?role=player")).response.status, 401);
  const initial = await call("compass-dial?role=player", undefined, a.cookie);
  assert.equal(initial.data.revision, 0);
  assert.deepEqual(initial.data.dial, ["inventory", "chat", "market", "quests", "library", "maps"]);
  const dial = ["bank", "chat", "market", "quests", "library", "maps"];
  const saved = await call("compass-dial", { role: "player", revision: 0, dial }, a.cookie);
  assert.equal(saved.response.status, 200);
  assert.equal(saved.data.revision, 1);
  assert.deepEqual((await call("compass-dial?role=player", undefined, a.cookie)).data.dial, dial);
  // Another account, and the same account's other role, are untouched.
  assert.equal((await call("compass-dial?role=player", undefined, b.cookie)).data.revision, 0);
  assert.equal((await call("compass-dial?role=dm", undefined, a.cookie)).data.revision, 0);
  // A save from a stale revision is refused.
  assert.equal((await call("compass-dial", { role: "player", revision: 0, dial }, a.cookie)).response.status, 409);
  // DM-only or unknown screens never land on a player's dial; repeats are not kept.
  const odd = await call(
    "compass-dial",
    { role: "player", revision: 1, dial: ["review", "financial", "bank", "bank", "nope", "<script>"] },
    a.cookie,
  );
  assert.equal(odd.response.status, 200);
  assert.equal(odd.data.dial.length, 6);
  assert.equal(new Set(odd.data.dial).size, 6);
  for (const id of ["review", "financial", "nope", "<script>"]) assert.ok(!odd.data.dial.includes(id), id);
  // Malformed requests are refused.
  for (const bad of [
    { role: "owner", revision: 0, dial },
    { role: "player", revision: -1, dial },
    { role: "player", revision: 2, dial: "bank" },
    { role: "player", revision: 2, dial: Array(13).fill("bank") },
  ])
    assert.equal((await call("compass-dial", bad, a.cookie)).response.status, 400, JSON.stringify(bad));
  // The DM dial accepts DM screens.
  const dmDial = await call("compass-dial", { role: "dm", revision: 0, dial: ["review", "time", "market", "quests", "library", "maps"] }, a.cookie);
  assert.deepEqual(dmDial.data.dial.slice(0, 2), ["review", "time"]);
});

test("monitoring writes, logs, reports and device records require the current owner session", async () => {
  const { DB, call, signup } = setup();
  try {
    const member = await signup("monitor-journal-owner@example.com");
    const id = member.data.user.id;
    const task = {
      id: "audit-task",
      eventId: "audit-start",
      revision: 0,
      title: "Verify",
      objective: "Check authorization",
      state: "testing",
    };
    const register = {
      id: "external-check",
      name: "External check",
      description: "Disposable integration",
      mode: "external",
      expectedMs: 1800000,
    };
    const entry = {
      source: "external-check",
      id: "observation-1",
      summary: "Actual synthetic test observation",
      observedAt: Date.now(),
    };
    const paths = [
      ["task", task],
      ["registry", register],
      ["registry/retire", { id: "external-check", eventId: "audit-retire", revision: 0 }],
      ["registry/reinstate", { id: "external-check", eventId: "audit-reinstate", revision: 1 }],
      ["entry", entry],
      ["device", { id: "device-audit-123", snapshotId: 4, version: "test" }],
      ["settings", {}],
      ["report", {}],
    ];
    for (const [path, body] of paths)
      assert.equal((await call("owner/monitor/" + path, body, member.cookie)).response.status, 403);
    await DB.prepare("INSERT INTO site_roles VALUES (?,'owner',?)").bind(id, Date.now()).run();
    assert.equal((await call("owner/monitor/entry", entry, member.cookie)).response.status, 400);
    for (const [path, body] of paths)
      assert.equal(
        (await call("owner/monitor/" + path, body, member.cookie)).response.status,
        200,
        path,
      );
    assert.equal((await call("owner/monitor/entry", entry, member.cookie)).data.recorded, false);
    assert.equal(
      (await call("owner/monitor/task", { ...task, eventId: "stale-revision" }, member.cookie))
        .response.status,
      409,
    );
    for (const path of ["history", "export", "reports", "registry", "task"]) {
      const response = await call("owner/monitor/" + path, undefined, member.cookie);
      assert.equal(response.response.status, 200, path);
      assert.equal(response.response.headers.get("cache-control"), "no-store");
    }
    assert.equal(
      (await call("owner/monitor/registry", register, member.cookie, "https://evil.example"))
        .response.status,
      403,
    );
    await DB.prepare("UPDATE site_roles SET role='admin' WHERE user_id=?").bind(id).run();
    for (const [path, body] of paths)
      assert.equal((await call("owner/monitor/" + path, body, member.cookie)).response.status, 403);
    await DB.prepare("DELETE FROM session WHERE userId=?").bind(id).run();
    for (const path of ["history", "reports", "task"])
      assert.equal(
        (await call("owner/monitor/" + path, undefined, member.cookie)).response.status,
        401,
      );
  } finally {
    DB.close();
  }
});

test("cloud library storage is bounded per account; edits and removals keep working", async () => {
  const { DB, call, signup } = setup();
  try {
    const a = await signup("limits@example.com");
    const userId = (await call("library", undefined, a.cookie)).data.user.id;
    const payload = {
      kind: "quire",
      version: 2,
      purses: [],
      holdings: [],
      ledger: [],
      shops: [],
      stock: [],
    };
    for (let i = 0; i < LIBRARY_LIMITS.backups; i++)
      await DB.prepare(
        "INSERT INTO library_backups (id,user_id,name,body,created_at) VALUES (?,?,?,?,?)",
      )
        .bind(`existing-${i}`, userId, "Old", "{}", i)
        .run();
    const full = await call("backup", { name: "One more", payload }, a.cookie);
    assert.equal(full.response.status, 413);
    assert.match(full.data.error, /backup storage is full/);
    await call("remove", { kind: "backup", id: "existing-0" }, a.cookie);
    assert.equal((await call("backup", { name: "Fits", payload }, a.cookie)).response.status, 200);
    await DB.prepare("DELETE FROM library_backups WHERE user_id=?").bind(userId).run();
    await DB.prepare(
      "INSERT INTO library_backups (id,user_id,name,body,created_at) VALUES ('big',?,'Big',?,0)",
    )
      .bind(userId, "x".repeat(LIBRARY_LIMITS.backupBytes - 10))
      .run();
    assert.equal(
      (await call("backup", { name: "Over bytes", payload }, a.cookie)).response.status,
      413,
      "the byte bound includes existing backups",
    );
    const saved = await call("character", { name: "Hero" }, a.cookie);
    assert.equal(saved.response.status, 200);
    for (let i = 1; i < LIBRARY_LIMITS.characters; i++)
      await DB.prepare(
        "INSERT INTO library_characters (id,user_id,body,updated_at) VALUES (?,?,?,0)",
      )
        .bind(`c${i}`, userId, JSON.stringify({ name: "x", description: "", portrait: "" }))
        .run();
    const extra = await call("character", { name: "Extra" }, a.cookie);
    assert.equal(extra.response.status, 413);
    assert.match(extra.data.error, /character storage is full/);
    const edited = await call("character", { id: saved.data.id, name: "Renamed" }, a.cookie);
    assert.equal(edited.response.status, 200, "editing an existing character is not blocked");
  } finally {
    DB.close();
  }
});

test("the home-screen widget gets its own owner session that app sign-out leaves intact and non-owners cannot mint", async () => {
  const { DB, env, call, signup } = setup();
  try {
    const bearer = (path, body, token, viewQuery = "") =>
      handleAccounts(
        new Request(origin + "/api/account/" + path + viewQuery, {
          method: body === undefined ? "GET" : "POST",
          headers: {
            origin: "https://localhost",
            "content-type": "application/json",
            "cf-connecting-ip": "192.0.2.90",
            authorization: `Bearer ${token}`,
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
        env,
      );
    env.ASSETS = { fetch: async () => Response.json({ commit: "c".repeat(40) }) };
    const stranger = await signup("widget-stranger@example.com");
    const strangerId = stranger.data.user.id;
    // Members, admins and moderators are refused: only the owner role mints a widget session.
    for (const role of [null, "admin", "moderator"]) {
      if (role)
        await DB.prepare("INSERT OR REPLACE INTO site_roles VALUES (?,?,?)")
          .bind(strangerId, role, Date.now())
          .run();
      const refused = await call(
        "owner/monitor/widget-session",
        { action: "create" },
        stranger.cookie,
      );
      assert.equal(refused.response.status, 403, String(role));
    }
    assert.equal(
      (await call("owner/monitor/widget-session", { action: "create" })).response.status,
      401,
    );
    const owner = await signup("widget-owner@example.com");
    const ownerId = owner.data.user.id;
    await DB.prepare("INSERT INTO site_roles VALUES (?,'owner',?)").bind(ownerId, Date.now()).run();
    // The app signs in natively (bearer token) and asks for a widget session.
    const native = await bearer(
      "auth/sign-in/email",
      {
        email: "widget-owner@example.com",
        password: "a long unique test password",
      },
      "",
    );
    const appToken = native.headers.get("set-auth-token");
    assert.ok(appToken);
    const minted = await bearer("owner/monitor/widget-session", { action: "create" }, appToken);
    assert.equal(minted.status, 200);
    const widget = await minted.json();
    assert.match(widget.token, /^[A-Za-z0-9_-]{16,64}\.[A-Za-z0-9+/]+=*$/);
    assert.notEqual(widget.token, appToken);
    assert.ok(Date.parse(widget.expiresAt) > Date.now() + 300 * 86400000);
    const widgetRow = await DB.prepare("SELECT userAgent, userId FROM session WHERE token=?")
      .bind(widget.token.split(".")[0])
      .first();
    assert.deepEqual({ ...widgetRow }, { userAgent: WIDGET_SESSION_AGENT, userId: ownerId });
    // The widget reads with its own token; a forged signature is refused.
    assert.equal(
      (await bearer("owner/monitor", undefined, widget.token, "?view=widget")).status,
      200,
    );
    assert.equal(
      (
        await bearer(
          "owner/monitor",
          undefined,
          widget.token.split(".")[0] + ".forged",
          "?view=widget",
        )
      ).status,
      401,
    );
    // The widget session cannot be used to mint or revoke anything but widget sessions, and the
    // app's own session is never touched by a revoke.
    assert.equal(
      (
        await bearer(
          "owner/monitor/widget-session",
          { action: "revoke", token: appToken },
          widget.token,
        )
      ).status,
      200,
    );
    assert.equal((await bearer("library", undefined, appToken)).status, 200);
    // Signing the app out (what the owner does when switching accounts) leaves the widget reading.
    assert.equal((await bearer("auth/sign-out", {}, appToken)).status, 200);
    assert.equal((await bearer("library", undefined, appToken)).status, 401);
    assert.equal(
      (await bearer("owner/monitor", undefined, widget.token, "?view=widget")).status,
      200,
    );
    // Reconnecting rotates: the previous widget session is revoked once the new one exists.
    const again = await bearer(
      "auth/sign-in/email",
      {
        email: "widget-owner@example.com",
        password: "a long unique test password",
      },
      "",
    );
    const appToken2 = again.headers.get("set-auth-token");
    const rotated = await (
      await bearer(
        "owner/monitor/widget-session",
        { action: "create", previousToken: widget.token },
        appToken2,
      )
    ).json();
    assert.equal(
      (await bearer("owner/monitor", undefined, widget.token, "?view=widget")).status,
      401,
    );
    assert.equal(
      (await bearer("owner/monitor", undefined, rotated.token, "?view=widget")).status,
      200,
    );
    // Losing the owner role stops the widget on its next read, and a non-owner cannot revoke it.
    assert.equal(
      (
        await call(
          "owner/monitor/widget-session",
          { action: "revoke", token: rotated.token },
          stranger.cookie,
        )
      ).response.status,
      403,
    );
    await DB.prepare("UPDATE site_roles SET role='admin' WHERE user_id=?").bind(ownerId).run();
    assert.equal(
      (await bearer("owner/monitor", undefined, rotated.token, "?view=widget")).status,
      403,
    );
    await DB.prepare("UPDATE site_roles SET role='owner' WHERE user_id=?").bind(ownerId).run();
    // An explicit disconnect revokes the widget session.
    const revoked = await (
      await bearer(
        "owner/monitor/widget-session",
        { action: "revoke", token: rotated.token },
        appToken2,
      )
    ).json();
    assert.equal(revoked.revoked, true);
    assert.equal(
      (await bearer("owner/monitor", undefined, rotated.token, "?view=widget")).status,
      401,
    );
    assert.equal((await bearer("library", undefined, appToken2)).status, 200);
  } finally {
    DB.close();
  }
});

test("a signed-in DM's encounter polling counts against the account, not the table's shared Wi-Fi (audit 2026-10-28 F4)", async () => {
  const { DB, env, call, signup } = setup();
  // Every request below must land in one per-minute allowance window: the later assertions
  // count on earlier hits (e.g. the flood adds to the DM's polling). Pin the limiter's clock
  // so a slow runner crossing a minute boundary cannot reset the counts mid-test.
  const realClock = accountRateLimitClock.now;
  const pinned = realClock();
  accountRateLimitClock.now = () => pinned;
  try {
    const household = "198.51.100.7";
    const fromHome = async (path, body, cookie = "", ip = household) => {
      const response = await handleAccounts(
        new Request(origin + "/api/account/" + path, {
          method: "POST",
          headers: {
            origin,
            "content-type": "application/json",
            "cf-connecting-ip": ip,
            ...(cookie ? { cookie } : {}),
          },
          body: JSON.stringify(body),
        }),
        env,
      );
      return { status: response.status, data: await response.json() };
    };
    const dm = await signup("household-dm@example.com");
    const player = await signup("household-player@example.com");
    await signup("household-late@example.com");
    const id = crypto.randomUUID();
    assert.equal((await call("encounters/create", { id, code: "personal" }, dm.cookie)).response.status, 200);
    // One minute at the table: the TV display controller (every 2 s) and the Initiative panel
    // (every 3 s) on the DM's devices, plus another member's account actions, all on one IP.
    const statuses = [];
    for (let second = 0; second < 60; second++) {
      if (second % 2 === 0) statuses.push((await fromHome("encounters/detail", { id }, dm.cookie)).status);
      if (second % 3 === 0) statuses.push((await fromHome("encounters/detail", { id }, dm.cookie)).status);
      if (second % 5 === 0)
        statuses.push((await fromHome("shortcuts", { action: "noop" }, player.cookie)).status);
    }
    assert.ok(statuses.length > 60, "more signed-in requests than the old shared allowance");
    assert.equal(statuses.filter((s) => s === 429).length, 0, JSON.stringify(statuses));
    assert.ok(statuses.slice(0, 2).every((s) => s === 200), JSON.stringify(statuses.slice(0, 5)));
    // Another member signs in from the same Wi-Fi afterwards.
    const late = await fromHome("auth/sign-in/email", {
      email: "household-late@example.com",
      password: "a long unique test password",
    });
    assert.equal(late.status, 200, JSON.stringify(late.data));

    // Anonymous and credential requests keep their per-IP limit, even with a session attached
    // (recovery-key guessing here; sign-in also has Better Auth's and the per-email throttles).
    const attacker = "203.0.113.9";
    const attempts = [];
    for (let i = 0; i < 61; i++)
      attempts.push(
        (
          await fromHome(
            "recover",
            { email: "household-dm@example.com", key: `guess-${i}`, password: "a new long password" },
            i % 2 ? dm.cookie : "",
            attacker,
          )
        ).status,
      );
    assert.deepEqual(
      [...new Set(attempts.slice(0, 60))],
      [401],
      "60 guesses per minute are answered",
    );
    assert.equal(attempts.at(-1), 429, "the 61st recovery attempt from one IP is refused");
    assert.equal(
      (
        await fromHome(
          "auth/sign-in/email",
          { email: "household-dm@example.com", password: "a long unique test password" },
          dm.cookie,
          attacker,
        )
      ).status,
      429,
      "sign-in from that IP is refused even with a valid session cookie",
    );
    // The attacker's IP being limited does not lock the account out elsewhere.
    assert.equal((await fromHome("encounters/detail", { id }, dm.cookie)).status, 200);

    // One account flooding on its own is still bounded.
    const { ACCOUNT_RATE_LIMITS } = await import("../cloudflare/accounts.mjs");
    let refused = 0;
    for (let i = 0; i < ACCOUNT_RATE_LIMITS.perAccount; i++)
      if ((await fromHome("encounters/detail", { id }, dm.cookie, `192.0.2.${200 + (i % 50)}`)).status === 429)
        refused++;
    assert.ok(refused > 0, "the per-account allowance applies across IPs");
    assert.equal((await fromHome("encounters/detail", { id }, player.cookie)).status === 429, false);
  } finally {
    accountRateLimitClock.now = realClock;
    DB.close();
  }
});
