import { assertActive, roleOf, staffCommitGuard } from "./members.mjs";
import { readMemberRooms } from "./room-storage.mjs";

/**
 * The site owner's link key (owner, 2026-12-19: "Build a key into Lootsplitter. This should only be
 * used for my account and not available for public use.").
 *
 * One key at most, made and revoked only by the site owner from My account. Only its SHA-256 hash is
 * stored. A request that carries it reads, and only reads, the NPC list of campaigns where the
 * owner's own account holds the DM seat. The key stops working the moment the account is no longer
 * the site owner, is suspended, or the key is replaced or revoked. No other account can have one.
 */
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
const PREFIX = "lsk_";
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const digest = async (value) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
const LAST_USED_STEP_MS = 3_600_000;
export const OWNER_LINK_NOTE_LIMIT = 600;

async function ownerOnly(db, userId) {
  if ((await roleOf(db, userId)) !== "owner") fail("Owner access is required.", 403);
}
const statusOf = (row) => ({
  exists: !!row,
  createdAt: row?.created_at ?? null,
  lastUsedAt: row?.last_used_at ?? null,
});

/** Whether a key exists, and when it was made and last used. Never the key. */
export async function ownerLinkStatus(db, userId) {
  await ownerOnly(db, userId);
  return statusOf(await db.prepare("SELECT created_at,last_used_at FROM owner_link_key WHERE id=1").first());
}

/** Make a key (replacing any earlier one) or revoke it. The key itself is returned once, on create. */
export async function ownerLinkChange(db, userId, body, sessionId) {
  await ownerOnly(db, userId);
  const guard = await staffCommitGuard(db, userId, sessionId, ["owner"]);
  if (body?.action === "revoke") {
    await db.prepare(`DELETE FROM owner_link_key WHERE id=1 AND ${guard.sql}`).bind(...guard.binds).run();
    return ownerLinkStatus(db, userId);
  }
  if (body?.action !== "create") fail("Choose create or revoke.");
  const key = PREFIX + hex(crypto.getRandomValues(new Uint8Array(32)));
  const now = Date.now();
  const result = await db
    .prepare(
      `INSERT INTO owner_link_key (id,user_id,key_hash,created_at,last_used_at) SELECT 1,?,?,?,NULL WHERE ${guard.sql}
       ON CONFLICT(id) DO UPDATE SET user_id=excluded.user_id,key_hash=excluded.key_hash,created_at=excluded.created_at,last_used_at=NULL`,
    )
    .bind(userId, await digest(key), now, ...guard.binds)
    .run();
  if (!result.meta.changes) fail("Current owner access is required.", 403);
  return { ...statusOf({ created_at: now, last_used_at: null }), key };
}

/** The account a presented key belongs to, if the key is current and that account is still the active site owner. */
async function ownerOfKey(db, authorization, now) {
  const key = /^Bearer (lsk_[0-9a-f]{64})$/.exec(authorization ?? "")?.[1];
  // One answer for every failure: a caller learns nothing about whether a key exists.
  const refuse = () => fail("This link key is not valid.", 401);
  if (!key) refuse();
  const row = await db.prepare("SELECT user_id,last_used_at FROM owner_link_key WHERE id=1 AND key_hash=?").bind(await digest(key)).first();
  if (!row) refuse();
  if ((await roleOf(db, row.user_id)) !== "owner") refuse();
  try {
    await assertActive(db, row.user_id);
  } catch {
    refuse();
  }
  // Last use is noted at most once an hour, so reading with the key does not write on every request.
  if (!row.last_used_at || now - row.last_used_at > LAST_USED_STEP_MS)
    await db.prepare("UPDATE owner_link_key SET last_used_at=? WHERE id=1").bind(now).run();
  return row.user_id;
}

/** The owner's DM seat in a stored room, or null: the saved membership plus the current server seat, never a client role. */
const dmSeat = (entry) => {
  const room = entry.stored.room;
  const seat = room?.seats?.find((s) => s.id === entry.member.seat_id && s.token === entry.member.token);
  return seat?.role === "dm" ? seat : null;
};

/**
 * Read with the link key. Without `campaign`: the campaigns the owner runs (code and name).
 * With `campaign`: that campaign's NPCs (name, where they are, whether players can see them, a short
 * description, tags, deceased). Nothing else of the campaign is returned, and nothing is written.
 */
export async function ownerLinkRead(db, authorization, url, now = Date.now()) {
  const userId = await ownerOfKey(db, authorization, now);
  const code = url.searchParams.get("campaign");
  if (!code) {
    const members = await db.prepare("SELECT code,name FROM library_members WHERE user_id=? AND archived=0 ORDER BY updated_at DESC").bind(userId).all();
    return { campaigns: members.results.map((m) => ({ code: m.code, name: m.name })) };
  }
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(code)) fail("Campaign not found.", 404);
  const [entry] = await readMemberRooms(db, userId, { code });
  // A campaign the owner only plays in is not the owner's to read here: hidden NPCs are the DM's.
  if (!entry || !dmSeat(entry)) fail("Campaign not found.", 404);
  const journal = entry.stored.room.table?.journal ?? {};
  const places = new Map((journal.market?.locations ?? []).map((l) => [l.id, l]));
  const placeOf = (id) => {
    const chain = [];
    for (let at = places.get(id), hops = 0; at && hops < 6; at = places.get(at.parentId), hops++) chain.push(String(at.name));
    return chain.join(", ").slice(0, 200);
  };
  return {
    campaign: { code: entry.member.code, name: String(entry.stored.room.campaignName || entry.member.name).slice(0, 120) },
    npcs: (journal.world?.npcs ?? []).map((n) => ({
      id: n.id,
      name: String(n.name).slice(0, 120),
      place: placeOf(n.locationId),
      visible: n.visible === true,
      deceased: !!n.deceased,
      tags: Array.isArray(n.tags) ? n.tags.slice(0, 12) : [],
      description: String(n.description ?? "").slice(0, OWNER_LINK_NOTE_LIMIT),
    })),
  };
}
