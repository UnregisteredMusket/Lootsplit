// The site owner's link key (owner, 2026-12-19: "Build a key into Lootsplitter. This should only be
// used for my account and not available for public use."). Only the owner can make one; only its
// hash is stored; it reads only the NPCs of campaigns where the owner's account is the DM; and it
// stops working when revoked, replaced, or when the account is no longer the active owner.
// A disposable local D1 stand-in only.
import test from "node:test";
import assert from "node:assert/strict";
import { localAccountDb } from "./account-dev-db.mjs";

const url = (query = "") => new URL(`https://lootsplitter.test/api/account/owner-link${query}`);
async function setup() {
  const db = localAccountDb();
  globalThis.__env__ = { DB: db, HOSTED_CAMPAIGN_LIMIT: "100" };
  const { openRoom } = await import("../src/lib/quire/cloud.server.ts");
  const { tradeFixture } = await import("../src/lib/quire/test-fixtures/trade-economy.ts");
  const link = await import("../cloudflare/owner-link.mjs");
  for (const [id, email] of [["owner-1", "owner@example.com"], ["member-1", "member@example.com"]]) {
    await db.prepare(`INSERT INTO "user"(id,name,email,emailVerified,image,createdAt,updatedAt) VALUES(?,'U',?,1,null,0,0)`).bind(id, email).run();
    await db.prepare(`INSERT INTO "session"(id,expiresAt,token,createdAt,updatedAt,userId) VALUES(?,?,?,0,0,?)`).bind(`${id}-session`, new Date(Date.now() + 86_400_000).toISOString(), `${id}-token`, id).run();
  }
  await db.prepare("INSERT INTO site_roles VALUES ('owner-1','owner',?)").bind(Date.now()).run();
  const table = tradeFixture();
  const { readWorld } = await import("../src/lib/quire/world-schema.ts");
  table.journal.world = readWorld({
    ...(table.journal.world ?? {}),
    npcs: [
      { id: "npc-a", name: "Ileana Voss", description: "A fence who knows the docks.", locationId: "dock", visible: true, barterAllowed: false, controllerPurseId: null, tags: ["fence"] },
      { id: "npc-b", name: "The Hidden One", description: "x".repeat(900), locationId: "desert", visible: false, barterAllowed: false, controllerPurseId: null, deceased: {} },
    ],
  });
  // An NPC is a purse the DM controls plus its world record.
  for (const [id, name] of [["npc-a", "Ileana Voss"], ["npc-b", "The Hidden One"]])
    table.purses.push({ id, name, kind: "character", control: "npc", coins: { cp: 0, sp: 0, ep: 0, gp: 5, pp: 0 } });
  const mine = await openRoom({ name: "DM", campaignName: "Jungle Saga", table, userId: "owner-1" });
  const theirs = await openRoom({ name: "Someone else's", table, userId: "member-1" });
  const link_ = async (userId, room, name, seat) =>
    db.prepare("INSERT OR REPLACE INTO library_members(user_id,code,seat_id,token,name,archived,updated_at) VALUES (?,?,?,?,?,0,1)").bind(userId, room.code, seat.id, seat.token, name).run();
  return { db, link, mine, theirs, linkMember: link_ };
}

test("only the site owner can make, see or revoke the key", async () => {
  const { db, link } = await setup();
  await assert.rejects(link.ownerLinkStatus(db, "member-1"), /Owner access/);
  await assert.rejects(link.ownerLinkChange(db, "member-1", { action: "create" }, "member-1-session"), /Owner access/);
  await assert.rejects(link.ownerLinkChange(db, "member-1", { action: "revoke" }, "member-1-session"), /Owner access/);
  assert.equal((await link.ownerLinkStatus(db, "owner-1")).exists, false);
  await assert.rejects(link.ownerLinkChange(db, "owner-1", { action: "other" }, "owner-1-session"), /create or revoke/);
  // The commit guard: a session that is not the owner's current one cannot write the key.
  await assert.rejects(link.ownerLinkChange(db, "owner-1", { action: "create" }, "no-such-session"), /owner access/i);
  assert.equal(Number((await db.prepare("SELECT COUNT(*) AS n FROM owner_link_key").first()).n), 0);
});

test("the key is shown once, stored only as a hash, and there is only ever one", async () => {
  const { db, link } = await setup();
  const made = await link.ownerLinkChange(db, "owner-1", { action: "create" }, "owner-1-session");
  assert.match(made.key, /^lsk_[0-9a-f]{64}$/);
  const row = await db.prepare("SELECT * FROM owner_link_key").first();
  assert.equal(row.user_id, "owner-1");
  assert.ok(!JSON.stringify(row).includes(made.key.slice(4)), "the key itself is not stored");
  const status = await link.ownerLinkStatus(db, "owner-1");
  assert.deepEqual(Object.keys(status).sort(), ["createdAt", "exists", "lastUsedAt"]);
  const second = await link.ownerLinkChange(db, "owner-1", { action: "create" }, "owner-1-session");
  assert.notEqual(second.key, made.key);
  assert.equal(Number((await db.prepare("SELECT COUNT(*) AS n FROM owner_link_key").first()).n), 1);
  // The replaced key is dead at once.
  await assert.rejects(link.ownerLinkRead(db, `Bearer ${made.key}`, url()), /not valid/);
  await link.ownerLinkRead(db, `Bearer ${second.key}`, url());
});

test("the key reads only the NPCs of campaigns the owner runs", async () => {
  const { db, link, mine, theirs, linkMember } = await setup();
  const { readRoom } = await import("../src/lib/quire/room-store.server.ts");
  const { key } = await link.ownerLinkChange(db, "owner-1", { action: "create" }, "owner-1-session");
  const auth = `Bearer ${key}`;
  const listed = await link.ownerLinkRead(db, auth, url());
  assert.deepEqual(listed.campaigns.map((c) => c.code), [mine.code]);
  const read = await link.ownerLinkRead(db, auth, url(`?campaign=${mine.code}`));
  assert.deepEqual(Object.keys(read).sort(), ["campaign", "npcs"]);
  assert.equal(read.campaign.name, "Jungle Saga");
  assert.deepEqual(read.npcs.map((n) => [n.id, n.name, n.place, n.visible, n.deceased]), [
    ["npc-a", "Ileana Voss", "Dock, Port, Coast", true, false],
    ["npc-b", "The Hidden One", "Desert", false, true],
  ]);
  assert.equal(read.npcs[1].description.length, link.OWNER_LINK_NOTE_LIMIT);
  // Nothing else of the campaign leaves: no coins, seats, tokens or tables.
  const text = JSON.stringify(read);
  for (const leak of [mine.token, "purses", "seats", "coins", "token"]) assert.ok(!text.includes(leak), `no ${leak}`);
  // Another account's campaign is not reachable, and neither is one the owner only plays in.
  await assert.rejects(link.ownerLinkRead(db, auth, url(`?campaign=${theirs.code}`)), /not found/);
  const room = await readRoom(theirs.code);
  const playerSeat = { id: "seat-player", token: "player-token" };
  await linkMember("owner-1", theirs, "Played only", playerSeat);
  await assert.rejects(link.ownerLinkRead(db, auth, url(`?campaign=${theirs.code}`)), /not found/);
  assert.ok(room, "the other room exists");
  await assert.rejects(link.ownerLinkRead(db, auth, url("?campaign=../x")), /not found/);
});

test("a wrong, missing or revoked key gets one answer, and the key dies with the owner role", async () => {
  const { db, link } = await setup();
  const { key } = await link.ownerLinkChange(db, "owner-1", { action: "create" }, "owner-1-session");
  for (const bad of [null, "", "Bearer nope", `Bearer lsk_${"0".repeat(64)}`, key, `bearer ${key}`])
    await assert.rejects(link.ownerLinkRead(db, bad, url()), (e) => e.status === 401 && /not valid/.test(e.message));
  // Reading notes the use at most once an hour, and writes nothing else.
  await link.ownerLinkRead(db, `Bearer ${key}`, url(), 1_000_000);
  await link.ownerLinkRead(db, `Bearer ${key}`, url(), 1_000_500);
  assert.equal((await link.ownerLinkStatus(db, "owner-1")).lastUsedAt, 1_000_000);
  // Suspended: refused. Restored: works. No longer the owner: refused.
  await db.prepare("UPDATE member_access SET status='banned' WHERE user_id='owner-1'").run();
  await assert.rejects(link.ownerLinkRead(db, `Bearer ${key}`, url()), /not valid/);
  await db.prepare("UPDATE member_access SET status='active' WHERE user_id='owner-1'").run();
  await link.ownerLinkRead(db, `Bearer ${key}`, url());
  await db.prepare("DELETE FROM site_roles WHERE user_id='owner-1'").run();
  await assert.rejects(link.ownerLinkRead(db, `Bearer ${key}`, url()), /not valid/);
  await db.prepare("INSERT INTO site_roles VALUES ('owner-1','owner',1)").run();
  assert.equal((await link.ownerLinkChange(db, "owner-1", { action: "revoke" }, "owner-1-session")).exists, false);
  await assert.rejects(link.ownerLinkRead(db, `Bearer ${key}`, url()), /not valid/);
});
