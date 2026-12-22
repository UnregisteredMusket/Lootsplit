import { rollLootTable } from "../src/lib/encounters/roll-table.mjs";
import {
  encounterSchema,
  generatorSchema,
  generateEncounter,
  blankEncounter,
} from "../src/lib/encounters/model.mjs";
import { parseDice, throwDice } from "../src/lib/characters/model.mjs";
import { applyEncounterSplit } from "../src/lib/quire/coin-split.ts";
import { encounterPoolRows } from "../src/lib/quire/loot-claims.ts";
import { encounterCoinLine, encounterItemLine } from "../src/lib/quire/award-tag.ts";
import { itemDetailsFor } from "../src/lib/quire/item-details.ts";
import { applyEncounterXp, campaignXpMode } from "../src/lib/quire/encounter-xp.ts";
import {
  readStoredRoom,
  readMemberRooms,
  roomVersionSql,
  roomWriteStatements,
} from "./room-storage.mjs";
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
const text = (v, max = 120) => {
  if (typeof v !== "string" || v.length > max) fail("Invalid encounter request.");
  return v;
};
const parse = (schema, v) => {
  const r = schema.safeParse(v);
  if (!r.success) fail(r.error.issues[0]?.message || "Check encounter fields.");
  return r.data;
};
export async function dmMembership(db, user, code) {
  if (code === "personal") return { personal: true, room: { table: { purses: [] } } };
  const m = await db
    .prepare("SELECT * FROM library_members WHERE user_id=? AND code=?")
    .bind(user, text(code, 16))
    .first();
  const stored = await readStoredRoom(db, code);
  const room = stored ? stored.room : null;
  const seat = room?.seats.find((s) => s.id === m?.seat_id && s.token === m?.token);
  if (seat?.role !== "dm")
    fail(
      "Only an active saved campaign DM can use encounters. Save your DM membership in My account.",
      403,
    );
  // `version` (room-storage.mjs) guards every write below: the room must be exactly as read.
  return { room, version: stored.version, revision: stored.version.revision, seat, m };
}
function requireOpenCampaign(d) {
  if (!d.personal && d.room.closed)
    fail("This campaign is closed. Reopen it before changing encounters or rolling.", 403);
}
async function detail(db, user, id) {
  const row = await db
    .prepare("SELECT * FROM dm_encounters WHERE id=? AND user_id=?")
    .bind(text(id), user)
    .first();
  if (!row) fail("Encounter not found.", 404);
  return { row, ...(await dmMembership(db, user, row.code)) };
}
const view = (r) => ({ ...r, user_id: undefined, body: JSON.parse(r.body) });
/** The DM's coin-split preview inputs: party membership, NPC flags and the split settings only. */
function splitTable(table) {
  const j = table.journal ?? {};
  return {
    purses: (table.purses ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      kind: p.kind,
      ...(p.control ? { control: p.control } : {}),
      ...(p.nonParty ? { nonParty: true } : {}),
      coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    })),
    journal: {
      ...(j.coinSplit ? { coinSplit: j.coinSplit } : {}),
      world: {
        npcs: (j.world?.npcs ?? []).map((n) => ({ id: n.id, locationId: n.locationId, visible: n.visible })),
        characterPositions: j.world?.characterPositions ?? [],
      },
      fleet: { aboard: j.fleet?.aboard ?? [] },
      tradeEconomy: { exchanges: (j.tradeEconomy?.exchanges ?? []).map((e) => ({ purseId: e.purseId })) },
    },
  };
}
async function save(db, user, d, encounter, status = d.row.status) {
  if (d.personal) {
    const result = await db
      .prepare(
        "UPDATE dm_encounters SET body=?,status=?,revision=revision+1,updated_at=? WHERE id=? AND user_id=? AND revision=? AND code='personal'",
      )
      .bind(JSON.stringify(encounter), status, Date.now(), d.row.id, user, d.row.revision)
      .run();
    if (!result.meta.changes) fail("Encounter changed. Export your draft and reload.", 409);
    return { id: d.row.id };
  }
  const result = await db
    .prepare(
      `UPDATE dm_encounters SET body=?,status=?,revision=revision+1,updated_at=? WHERE id=? AND user_id=? AND revision=? AND ${roomVersionSql(d.version).sql} AND EXISTS(SELECT 1 FROM library_members WHERE user_id=? AND code=? AND seat_id=? AND token=?)`,
    )
    .bind(
      JSON.stringify(encounter),
      status,
      Date.now(),
      d.row.id,
      user,
      d.row.revision,
      ...roomVersionSql(d.version).args,
      user,
      d.row.code,
      d.m.seat_id,
      d.m.token,
    )
    .run();
  if (!result.meta.changes)
    fail("Encounter or campaign changed. Export your draft, then reload before retrying.", 409);
  return { id: d.row.id };
}
/**
 * "Award XP" on an awarded encounter (XP from encounters): an encounter awarded before this
 * feature, or without XP, gets its XP once. The award receipt's `xp` is the exactly-once guard:
 * it is set only while still empty, against the room version read, and the room write requires it.
 */
async function awardXpLater(db, user, d, e, body) {
  const stored = await db
    .prepare("SELECT receipt_id,body FROM dm_encounter_awards WHERE encounter_id=?")
    .bind(d.row.id)
    .first();
  if (d.row.status !== "awarded" || !stored) fail("Transfer this encounter's loot first.", 409);
  const prior = JSON.parse(stored.body);
  if (prior.xp) return { award: prior, duplicate: true };
  if (Object.values(d.room.drafts || {}).some((rows) => rows.length))
    fail("Submit or discard pending campaign turns before awarding XP.", 409);
  if (!d.room.live && d.room.seats[d.room.turn]?.id !== d.seat.id)
    fail("Return the campaign turn to the DM before awarding XP.", 409);
  const room = structuredClone(d.room),
    at = Date.now(),
    // Unique per request: the room write below requires this request's own receipt, so a
    // concurrent Award XP that lost the race writes nothing (not even an identical campaign).
    xpId = `${stored.receipt_id}-xp-${crypto.randomUUID()}`;
  let xp;
  try {
    xp = applyEncounterXp(room.table, d.seat, body.xp, { id: xpId, at, reason: e.name }).receipt;
  } catch (err) {
    fail(err.message);
  }
  room.revision = d.revision + 1;
  const award = { ...prior, xp };
  const roomWrite = roomWriteStatements(db, room, {
    expect: null,
    extraWhere: "EXISTS(SELECT 1 FROM dm_encounter_awards WHERE encounter_id=? AND json_extract(body,'$.xp.id')=?)",
    extraArgs: [d.row.id, xpId],
  });
  await db.batch([
    db
      .prepare(
        `UPDATE dm_encounter_awards SET body=? WHERE encounter_id=? AND receipt_id=? AND json_extract(body,'$.xp') IS NULL AND ${roomVersionSql(d.version).sql} AND EXISTS(SELECT 1 FROM library_members WHERE user_id=? AND code=? AND seat_id=? AND token=?)`,
      )
      .bind(
        JSON.stringify(award),
        d.row.id,
        stored.receipt_id,
        ...roomVersionSql(d.version).args,
        user,
        d.row.code,
        d.m.seat_id,
        d.m.token,
      ),
    ...roomWrite.statements,
  ]);
  const after = await db
    .prepare("SELECT body FROM dm_encounter_awards WHERE encounter_id=?")
    .bind(d.row.id)
    .first();
  const saved = after ? JSON.parse(after.body) : null;
  if (!saved?.xp) fail("The encounter or campaign changed. Reload and try again.", 409);
  return { award: saved, duplicate: saved.xp.id !== xpId };
}
export { creatureIndex } from "../src/lib/encounters/index.mjs";
import { creatureIndex, filterCreatures } from "../src/lib/encounters/index.mjs";
import { afterResponse } from "./request-context.mjs";
/**
 * @param {{creatures?: () => Promise<{rows: any[]}>}} [options] `creatures` reads the bundled creature files (from the static assets)
 */
export async function handleEncounters(db, user, path, body = {}, options = {}) {
  if (path === "encounters") {
    // Read memberships and current seats together instead of issuing two more
    // database round trips per saved campaign. Mutations retain dmMembership/CAS.
    const ms = await readMemberRooms(db, user, { archived: false });
    const campaigns = [{ code: "personal", name: "My account drafts", purses: [] }];
    for (const { member: m, stored } of ms) {
      const room = stored.room;
      const seat = room.seats.find((s) => s.id === m.seat_id && s.token === m.token);
      if (seat?.role !== "dm") continue;
      campaigns.push({
        code: m.code, name: m.name, closed: room.closed === true,
        purses: room.table.purses.map((p) => ({ id: p.id, name: p.name, kind: p.kind })),
      });
    }
    const rows = await db
      .prepare(
        "SELECT id,code,json_extract(body, '$.name') AS name,status,updated_at FROM dm_encounters WHERE user_id=? ORDER BY updated_at DESC",
      )
      .bind(user)
      .all();
    return {
      campaigns,
      encounters: rows.results
        .filter((r) => campaigns.some((c) => c.code === r.code))
        .map((r) => ({
          id: r.id,
          code: r.code,
          name: r.name,
          status: r.status,
          updated_at: r.updated_at,
        })),
    };
  }
  if (path === "encounters/create") {
    const code = text(body.code, 16),
      d = await dmMembership(db, user, code),
      id = text(body.id);
    if (!/^[a-zA-Z0-9-]{16,80}$/.test(id)) fail("Invalid encounter creation key.");
    requireOpenCampaign(d);
    const encounter = parse(encounterSchema, body.encounter || blankEncounter());
    const prior = await db
      .prepare("SELECT id,user_id,code FROM dm_encounters WHERE id=?")
      .bind(id)
      .first();
    if (prior) {
      if (prior.user_id !== user || prior.code !== code)
        fail("Encounter key is already in use.", 409);
      return { id };
    }
    if (d.personal) {
      await db
        .prepare(
          "INSERT INTO dm_encounters(id,user_id,code,body,created_at,updated_at) VALUES (?,?,?,?,?,?)",
        )
        .bind(id, user, code, JSON.stringify(encounter), Date.now(), Date.now())
        .run();
      return { id };
    }
    const created = await db
      .prepare(
        `INSERT INTO dm_encounters(id,user_id,code,body,created_at,updated_at) SELECT ?,?,?,?,?,? WHERE ${roomVersionSql(d.version).sql} AND EXISTS(SELECT 1 FROM library_members WHERE user_id=? AND code=? AND seat_id=? AND token=?)`,
      )
      .bind(
        id,
        user,
        code,
        JSON.stringify(encounter),
        Date.now(),
        Date.now(),
        ...roomVersionSql(d.version).args,
        user,
        code,
        d.m.seat_id,
        d.m.token,
      )
      .run();
    if (!created.meta.changes) fail("Campaign permissions changed. Refresh and retry.", 409);
    return { id };
  }
  if (path === "encounters/index" || path === "encounters/generate") {
    await dmMembership(db, user, text(body.code, 16));
    const g = parse(generatorSchema, body.filters);
    // A stale creature list answers at once and refreshes after the response.
    const rows = filterCreatures(
      await creatureIndex({ defer: (task) => void afterResponse(task), bundled: options.creatures }),
      g,
    );
    if (path.endsWith("/generate")) return { combatants: generateEncounter(rows, g) };
    const page = body.page ?? 1;
    if (!Number.isInteger(page) || page < 1 || page > 250) fail("Invalid index page.");
    return {
      creatures: rows.slice((page - 1) * 20, page * 20),
      more: rows.length > page * 20,
      count: rows.length,
    };
  }
  if (!path.startsWith("encounters/")) return null;
  // Deleting again after a lost answer finds nothing: that is the same success.
  if (path === "encounters/delete") {
    const exists = await db.prepare("SELECT 1 AS x FROM dm_encounters WHERE id=? AND user_id=?").bind(text(body.id), user).first();
    if (!exists) return { id: text(body.id), deleted: true };
  }
  const d = await detail(db, user, body.id),
    e = JSON.parse(d.row.body);
  if (path === "encounters/detail") {
    const award = await db
      .prepare("SELECT body FROM dm_encounter_awards WHERE encounter_id=?")
      .bind(d.row.id)
      .first();
    return {
      ...view(d.row),
      readOnly: d.room.closed === true,
      purses: d.room.table.purses.map((p) => ({ id: p.id, name: p.name, kind: p.kind })),
      splitTable: splitTable(d.room.table),
      // XP from encounters: whether the party levels by milestones (computed from its sheets).
      xpMode: d.personal ? "xp" : campaignXpMode(d.room.table),
      award: award ? JSON.parse(award.body) : null,
    };
  }
  if (path === "encounters/log") {
    const before = body.before ?? Number.MAX_SAFE_INTEGER;
    if (!Number.isSafeInteger(before) || before < 1) fail("Invalid history page.");
    const rows = await db
      .prepare(
        "SELECT seq,body,created_at FROM dm_encounter_rolls WHERE encounter_id=? AND seq<? ORDER BY seq DESC LIMIT 51",
      )
      .bind(d.row.id, before)
      .all();
    return {
      rolls: rows.results
        .slice(0, 50)
        .map((r) => ({ ...JSON.parse(r.body), seq: r.seq, at: r.created_at })),
      more: rows.results.length > 50,
    };
  }
  requireOpenCampaign(d);
  // A committed receipt belongs to its original request, even after another device saves/concludes.
  // Current membership and lifecycle still take precedence over receipt recovery.
  if (path === "encounters/roll") {
    const key = text(body.requestKey, 80);
    if (!/^[a-zA-Z0-9-]{16,80}$/.test(key)) fail("Invalid roll key.");
    const prior = await db.prepare("SELECT body FROM dm_encounter_rolls WHERE encounter_id=? AND request_key=?")
      .bind(d.row.id, key).first();
    if (prior) return JSON.parse(prior.body);
  }
  if (path === "encounters/award") {
    if (d.personal)
      fail("Import this draft into a device or DM campaign before transferring loot.");
    const old = await db
      .prepare("SELECT body FROM dm_encounter_awards WHERE encounter_id=?")
      .bind(d.row.id)
      .first();
    if (old) return { award: JSON.parse(old.body), duplicate: true };
  }
  if (path === "encounters/award-xp") return awardXpLater(db, user, d, e, body);
  // Delete (owner, 2026-12-08: "Encounters can be saved to drafts or deleted"). An awarded
  // encounter's record backs its receipts and stays; a battle running on a map is ended first.
  if (path === "encounters/delete") {
    if (body.revision !== undefined && d.row.revision !== body.revision)
      fail("Encounter changed on another device. Reload before deleting.", 409);
    if (d.row.status === "awarded")
      fail("This encounter's loot was awarded, and its record backs the award receipts. It can't be deleted.", 409);
    if (!d.personal && d.room.table.journal?.world?.combat?.encounterId === d.row.id)
      fail("This encounter is running on a map. End it on the map first.", 409);
    const result = d.personal
      ? await db
          .prepare("DELETE FROM dm_encounters WHERE id=? AND user_id=? AND revision=? AND status<>'awarded' AND code='personal'")
          .bind(d.row.id, user, d.row.revision)
          .run()
      : await db
          .prepare(
            `DELETE FROM dm_encounters WHERE id=? AND user_id=? AND revision=? AND status<>'awarded' AND ${roomVersionSql(d.version).sql} AND EXISTS(SELECT 1 FROM library_members WHERE user_id=? AND code=? AND seat_id=? AND token=?)`,
          )
          .bind(d.row.id, user, d.row.revision, ...roomVersionSql(d.version).args, user, d.row.code, d.m.seat_id, d.m.token)
          .run();
    if (!result.meta.changes) fail("Encounter or campaign changed. Reload before deleting.", 409);
    return { id: d.row.id, deleted: true };
  }
  if (d.row.revision !== body.revision)
    fail("Encounter changed on another device. Export your draft and reload.", 409);
  if (d.row.status === "awarded")
    fail("This encounter has already been awarded and is read-only.", 409);
  if (path === "encounters/save") {
    const next = parse(encounterSchema, body.encounter);
    if (d.row.status === "review" && JSON.stringify(next.tables) !== JSON.stringify(e.tables))
      fail("Loot tables are resolved. Edit the loot award directly.");
    return save(db, user, d, next);
  }
  if (path === "encounters/start") {
    if (d.row.status !== "draft") fail("Only a draft encounter can be started.", 409);
    return save(db, user, d, e, "active");
  }
  // Back to draft: a started or concluded encounter returns to editing. Loot that concluding
  // took from loot tables is removed again, so the tables are re-resolved on the next conclude.
  if (path === "encounters/to-draft") {
    if (d.row.status === "draft") return { id: d.row.id };
    if (!d.personal && d.room.table.journal?.world?.combat?.encounterId === d.row.id)
      fail("This encounter is running on a map. End it on the map first.", 409);
    return save(db, user, d, parse(encounterSchema, { ...e, loot: e.loot.filter((l) => !l.sourceTableId) }), "draft");
  }
  if (path === "encounters/conclude") {
    if (d.row.status === "review") return { id: d.row.id };
    // Each table uses the explicitly selected manual result; no physical dice result is invented.
    for (const t of e.tables) {
      if (t.selected === null) fail(`Choose or roll a result for ${t.name} before concluding.`);
      e.loot.push({
        ...t.entries[t.selected].loot,
        id: crypto.randomUUID(),
        sourceTableId: t.id,
        notes: `${t.entries[t.selected].loot.notes}\nLoot table: ${t.name}`.trim(),
      });
    }
    return save(db, user, d, parse(encounterSchema, e), "review");
  }
  if (path === "encounters/roll") {
    const key = text(body.requestKey, 80);
    if (!/^[a-zA-Z0-9-]{16,80}$/.test(key)) fail("Invalid roll key.");
    if (d.row.status === "review") fail("The encounter is concluded.", 409);
    const manual = body.manual === true;
    let result;
    if (body.tableId) {
      const table = e.tables.find((t) => t.id === body.tableId);
      if (!table) fail("Loot table not found.");
      try {
        result = rollLootTable(table, manual, body.total, "server");
      } catch (error) {
        fail(error.message);
      }
    } else {
      const formula = text(body.formula, 120);
      try {
        parseDice(formula);
      } catch (err) {
        fail(err.message);
      }
      if (manual && (!Number.isSafeInteger(body.total) || Math.abs(body.total) > 100000))
        fail("Enter a whole-number manual total.");
      result = {
        label: text(body.label || "Encounter roll"),
        formula,
        source: manual ? "manual" : "server",
        ...(manual ? { dice: [], total: body.total } : throwDice(formula)),
      };
    }
    if (d.personal) {
      await db
        .prepare(
          "INSERT INTO dm_encounter_rolls(encounter_id,request_key,body,created_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM dm_encounters WHERE id=? AND user_id=? AND revision=?) ON CONFLICT(encounter_id,request_key) DO NOTHING",
        )
        .bind(d.row.id, key, JSON.stringify(result), Date.now(), d.row.id, user, d.row.revision)
        .run();
    } else {
      await db
        .prepare(
          `INSERT INTO dm_encounter_rolls(encounter_id,request_key,body,created_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM dm_encounters WHERE id=? AND revision=?) AND ${roomVersionSql(d.version).sql} AND EXISTS(SELECT 1 FROM library_members WHERE user_id=? AND code=? AND seat_id=? AND token=?) ON CONFLICT(encounter_id,request_key) DO NOTHING`,
        )
        .bind(
          d.row.id,
          key,
          JSON.stringify(result),
          Date.now(),
          d.row.id,
          d.row.revision,
          ...roomVersionSql(d.version).args,
          user,
          d.row.code,
          d.m.seat_id,
          d.m.token,
        )
        .run();
    }
    const receipt = await db
      .prepare("SELECT body FROM dm_encounter_rolls WHERE encounter_id=? AND request_key=?")
      .bind(d.row.id, key)
      .first();
    if (!receipt) fail("Encounter permissions changed. Refresh and retry.", 409);
    return JSON.parse(receipt.body);
  }
  if (path === "encounters/award") {
    if (d.row.status !== "review")
      fail("Conclude and review this encounter before transferring loot.", 409);
    if (Object.values(d.room.drafts || {}).some((rows) => rows.length))
      fail("Submit or discard pending campaign turns before awarding loot.", 409);
    if (!d.room.live && d.room.seats[d.room.turn]?.id !== d.seat.id)
      fail("Return the campaign turn to the DM before awarding loot.", 409);
    const room = structuredClone(d.room),
      at = Date.now(),
      receiptId = crypto.randomUUID();
    const findPurse = (id) => {
      const p = room.table.purses.find((p) => p.id === id);
      if (!p) fail("Choose an existing recipient for every item and coin award.");
      return p;
    };
    const coins = e.coins,
      copper = coins.cp + coins.sp * 10 + coins.ep * 50 + coins.gp * 100 + coins.pp * 1000;
    let split = null;
    if (copper > 0 && e.coinSplit) {
      // One planner for the Worker and the device path (src/lib/quire/coin-split.ts).
      try {
        split = applyEncounterSplit(room.table, e.coinSplit, copper, receiptId, at, e.name);
      } catch (err) {
        fail(err.message);
      }
      room.table.ledger.push(...split.ledger);
    } else if (copper > 0) {
      const p = findPurse(e.coinPurseId);
      for (const k of Object.keys(coins)) {
        const v = p.coins[k] + coins[k];
        if (!Number.isSafeInteger(v)) fail("Award exceeds the supported coin balance.");
        p.coins[k] = v;
      }
      const total =
        p.coins.cp + p.coins.sp * 10 + p.coins.ep * 50 + p.coins.gp * 100 + p.coins.pp * 1000;
      if (!Number.isSafeInteger(total)) fail("Award exceeds the supported total coin balance.");
      // One helper for the Worker and the device path, with the award tag (award-tag.ts).
      room.table.ledger.push(encounterCoinLine(receiptId, at, p.id, e.name, copper));
    }
    // Treasure-pool items (prompt 2, phase 2): the same rows as the device path.
    let pool = null;
    try {
      pool = encounterPoolRows(room.table, e.loot, {
        ...(e.poolFundId ? { fundId: e.poolFundId } : {}),
        receiptId,
        encounterId: d.row.id,
        encounterName: e.name,
        at,
      });
    } catch (err) {
      fail(err.message);
    }
    if (pool) {
      room.table.holdings.push(...pool.holdings);
      room.table.ledger.push(...pool.ledger);
      room.table.journal = room.table.journal ?? {};
      room.table.journal.events = [...(room.table.journal.events ?? []), ...pool.events];
      room.table.notes.push(pool.note);
    }
    for (const [index, item] of e.loot.entries()) {
      if (item.pool) continue;
      const p = findPurse(item.purseId);
      const holdingId = `${receiptId}-item-${index}`; // One ID on both award paths.
      room.table.holdings.push({
        id: holdingId,
        purseId: p.id,
        name: item.name,
        kind: "item",
        quantity: item.quantity,
        unitCopper: item.unitCopper,
        notes: item.notes,
        // Charges, attunement and the presented record, in this same write (item-details.ts).
        ...itemDetailsFor(item),
      });
      try {
        room.table.ledger.push(encounterItemLine(receiptId, index, at, p.id, item, e.name, holdingId));
      } catch (err) {
        fail(err.message);
      }
    }
    // XP from encounters: the same planner, sheet write and journal entry as xp-award, in this
    // same atomic write; the receipt keeps it, so a retry or "Award XP" never gives it twice.
    let xp = null;
    if (body.xp !== undefined && body.xp !== null) {
      try {
        xp = applyEncounterXp(room.table, d.seat, body.xp, { id: `${receiptId}-xp`, at, reason: e.name }).receipt;
      } catch (err) {
        fail(err.message);
      }
    }
    room.revision = d.revision + 1;
    const award = {
      receiptId,
      encounterId: d.row.id,
      name: e.name,
      code: d.row.code,
      at,
      coins,
      coinPurseId: e.coinPurseId,
      ...(split ? split.receipt : {}),
      ...(pool ? { poolFundId: pool.fundId } : {}),
      ...(xp ? { xp } : {}),
      items: e.loot,
      recipients: room.table.purses
        .filter(
          (p) =>
            (split
              ? split.touched.includes(p.id)
              : p.id === e.coinPurseId) ||
            e.loot.some((i) => i.purseId === p.id) ||
            p.id === pool?.fundId,
        )
        .map((p) => ({ id: p.id, name: p.name })),
    };
    // D1 batch is one serializable transaction. A unique receipt is acquired only against
    // the current room, encounter and DM membership; every mutation requires that receipt.
    // The room write carries no version guard of its own: the award receipt it requires was
    // acquired against the room version in the statement before it, in the same transaction.
    const roomWrite = roomWriteStatements(db, room, {
      expect: null,
      extraWhere: "EXISTS(SELECT 1 FROM dm_encounter_awards WHERE encounter_id=? AND receipt_id=?)",
      extraArgs: [d.row.id, receiptId],
    });
    const results = await db.batch([
      db
        .prepare(
          `INSERT INTO dm_encounter_awards(encounter_id,receipt_id,body,created_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM dm_encounters WHERE id=? AND revision=? AND status='review') AND ${roomVersionSql(d.version).sql} AND EXISTS(SELECT 1 FROM library_members WHERE user_id=? AND code=? AND seat_id=? AND token=?) ON CONFLICT(encounter_id) DO NOTHING`,
        )
        .bind(
          d.row.id,
          receiptId,
          JSON.stringify(award),
          at,
          d.row.id,
          d.row.revision,
          ...roomVersionSql(d.version).args,
          user,
          d.row.code,
          d.m.seat_id,
          d.m.token,
        ),
      ...roomWrite.statements,
      db
        .prepare(
          "UPDATE dm_encounters SET status='awarded',revision=revision+1,updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM dm_encounter_awards WHERE encounter_id=? AND receipt_id=?)",
        )
        .bind(at, d.row.id, d.row.id, receiptId),
    ]);
    const receipt = await db
      .prepare("SELECT body FROM dm_encounter_awards WHERE encounter_id=?")
      .bind(d.row.id)
      .first();
    if (!receipt)
      fail("The encounter or campaign changed. Reload and review before retrying.", 409);
    return { award: JSON.parse(receipt.body), duplicate: !results[0].meta.changes };
  }
  return null;
}
