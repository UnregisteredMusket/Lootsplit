import { characterVisible, canReadCharacter, seatInParty } from "./character-position.ts";
import { fairnessDigestOfSnapshot, fairnessEligible, withArchivedFairness, type ArchivedFairnessDigest } from "./loot-fairness.ts";
import {
  readRoom,
  readRoomAccess,
  readCombatView,
  createRoom,
  updateRoom,
  keepStoredBody,
  roomImageSources,
  lookupCommandIdReceipts,
  lookupReceipts,
  recentAcknowledged,
  roomReadVersion,
  withRoomHistory,
  type RoomReceipt,
} from "./room-store.server.ts";
import { HISTORY_PROTOCOL, type HistoryCursors } from "./history-pages.ts";
import { ROOM_BODY_LIMIT } from "./room-size.ts";
import { roomHistoryIdsTaken } from "../../../cloudflare/room-storage.mjs";
import { VIEW_VERSION_KEY } from "./view-sections.server.ts";
import { syncTimer } from "./sync-timing.server.ts";
import { retryRoomWrite } from "./room-write-retry.ts";
import {
  claimSeat,
  emptyCloudTable,
  readCloudTableForImport,
  setRoomLive,
  skipTurn,
  type CloudRoom,
  type CloudSeat,
  type CloudTable,
} from "./cloud.ts";
import { archiveSession, hiddenShopNames, projectRecord, seatVisibleShops } from "./session-records.ts";
import { projectIdentities, redactIdentity, tableSecrets } from "./item-identity.ts";
import { playerLedgerLine, playerTable } from "./player-view.ts";
import { HistoryNeeded, runOnWorkingSet } from "./history-window.server.ts";
import { receiptForLine } from "./ledger-reversal.ts";
import { DEFERRED_REPORT_PREFIX, isDeferredSnapshot } from "./history-pages.ts";
import {
  historyCursors,
  historyOffsets,
  questReceiptResolver,
  readHistory,
  roomHasHistory,
  roomPages,
  type HistoryProjector,
} from "./history.server.ts";
import { canReadNote } from "./chat-visibility.ts";
import { roomCampaignName } from "./campaign-name.ts";
import { characterControl } from "./types.ts";
import type { BillFile } from "./table.ts";
import { characterSheet } from "../characters/campaign-sheet.mjs";
import { makeCampaignRoll } from "../characters/campaign-roll.mjs";
import { manualCharacterRolls, database, storedLiveBytes, hydrateDeferredReports } from "./room-store.server.ts";
import { referenceAccess, referenceSection } from "./reference-access.ts";
import { isProbeRoomCode } from "../../../cloudflare/probe-namespace.mjs";
import { SUBMIT_LIMIT_MESSAGE, takeSubmitAllowance } from "./room-submit-limit.ts";
import {
  IMAGE_REFERENCE_PROTOCOL,
  PARTY_GROUPS_PROTOCOL,
  ROOM_IMAGE_SOURCES_KEY,
  groupCommandText,
  refuseOldClientGroupActions,
  upgradeOldClientCommands,
  ZONES_PROTOCOL,
  MARKET_EVENTS_PROTOCOL,
  FACTIONS_PROTOCOL,
  SETTLEMENT_LIMITS_PROTOCOL,
} from "./tabletop-protocol.ts";

/**
 * Server-only options. Client server functions pass a single `data` argument, so a browser can never
 * supply these: only the owner monitor's multiplayer probe (cloudflare/multiplayer-probe.mjs) does.
 */
export type ProbeAccess = { monitorProbe: true; code: string };
/** Probe rooms answer exactly like a missing room to every caller except the probe itself. */
function refuseProbeRoom(room: CloudRoom, probe?: ProbeAccess) {
  if ((room.monitorProbe || isProbeRoomCode(room.code)) && !(probe?.monitorProbe && probe.code === room.code))
    throw new Error("No table uses that code.");
}

async function activeEncounter(code: string): Promise<boolean> {
  const db = database();
  return !!(
    db &&
    (await db
      .prepare("SELECT 1 AS active FROM dm_encounters WHERE code=? AND status='active' LIMIT 1")
      .bind(code)
      .first())
  );
}
/** Only a boolean leaves the private encounter store; names, enemies and drafts stay private. */
export async function assertReferenceLookup(input: { code: string; token: string }, kind: string) {
  const room = await must(input.code);
  const seat = room.seats.find((s) => s.token === input.token);
  if (!seat) throw Error("This browser is not seated at that table.");
  const access = referenceAccess(
    seat.role,
    room.table.journal?.referenceAccess,
    seat.role === "dm" ? false : await activeEncounter(room.code),
    referenceSection(kind),
  );
  if (!access.allowed) throw Error(access.reason);
}

/**
 * What the Encounter screen's look-up may answer for this seat (owner, 2026-12-22: players get
 * everything except what is in the current combat). The DM: everything. A player: the sections
 * Player reference lookup allows, and the combatants of the running encounters to leave out.
 * Those stay on the server: only search results without them go back.
 */
export async function encounterLookupScope(input: { code: string; token: string }) {
  const room = await must(input.code);
  const seat = room.seats.find((s) => s.token === input.token);
  if (!seat) throw Error("This browser is not seated at that table.");
  if (seat.role === "dm") return { allows: (_kind: string) => true, combatants: [] as { id?: string; name?: string; sourceKey?: string }[], partyIds: new Set<string>() };
  // The encounter pause is not applied here: this look-up answers during a fight, without the fight.
  const access = referenceAccess("player", room.table.journal?.referenceAccess, false);
  if (!access.allowed) throw Error(access.reason);
  const policy = room.table.journal?.referenceAccess;
  const combatants: { id?: string; name?: string; sourceKey?: string }[] = [];
  const db = database();
  if (db) {
    // One indexed read (code + status, migration 0025); a room has at most a few running at once.
    const rows = await db.prepare("SELECT body FROM dm_encounters WHERE code=? AND status='active' LIMIT 5").bind(room.code).all<{ body: string }>();
    for (const row of rows.results ?? []) {
      try {
        const list = (JSON.parse(row.body) as { combatants?: unknown }).combatants;
        if (Array.isArray(list))
          for (const c of list.slice(0, 100))
            if (c && typeof c === "object")
              combatants.push({
                id: typeof c.id === "string" ? c.id : undefined,
                name: typeof c.name === "string" ? c.name : undefined,
                sourceKey: typeof c.sourceKey === "string" ? c.sourceKey : undefined,
              });
      } catch {
        // An unreadable encounter must not open the look-up wider: leave out every creature.
        return { allows: (kind: string) => kind !== "creatures" && referenceAccess("player", policy, false, referenceSection(kind)).allowed, combatants, partyIds: new Set<string>() };
      }
    }
  }
  return {
    allows: (kind: string) => referenceAccess("player", policy, false, referenceSection(kind)).allowed,
    combatants,
    partyIds: new Set((room.table.purses ?? []).map((p: { id: string }) => p.id)),
  };
}

/** A roll prepared from a room revision that changed before the roll was saved; nothing was saved. */
class RollRaced extends Error {}
/**
 * A character roll. The roll is saved only if the campaign is still at the revision it was rolled
 * from (seat, character and policy unchanged); if a chat line or another action lands in between,
 * the roll is prepared again from the new revision, up to three times (load audit F10, 2026-10-28).
 */
export async function characterRoll(input: Parameters<typeof characterRollOnce>[0]) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await characterRollOnce(input);
    } catch (error) {
      if (!(error instanceof RollRaced) || attempt === 2) {
        if (error instanceof RollRaced) throw Error("Campaign changed. Reload and retry.");
        throw error;
      }
    }
  }
}
async function characterRollOnce(input: {
  code: string;
  token: string;
  purseId: string;
  log?: boolean;
  before?: number;
  [key: string]: unknown;
}) {
  // A shared room's rolls live in play_rolls: the room itself is only read here (its working set
  // is enough; history on demand). A local development room (no D1) is read whole and written.
  const room = await must(input.code, { working: !!database() });
  const seat = room.seats.find((s) => s.token === input.token);
  const p = room.table.purses.find((p) => p.id === input.purseId && p.kind === "character");
  if (
    !seat ||
    !p ||
    !canReadCharacter(room.table, p, seat) ||
    (seat.role !== "dm" && !seat.purseIds.includes(p.id))
  )
    throw Error("You do not control this character.");
  if (input.policy) return { manualAllowed: await manualCharacterRolls(room.code) };
  if (room.viewOnly && seat.role === "player" && !input.log)
    throw Error("The session has ended. This room is view-only until the DM resumes play.");
  const db = database();
  if (db) {
    if (input.log) {
      const rows = await db
        .prepare(
          "SELECT seq,body,created_at FROM play_rolls WHERE code=? AND (character_id=? OR character_id=? OR character_id=?) AND seq<? ORDER BY seq DESC LIMIT 51",
        )
        .bind(
          room.code,
          `party:${p.id}`,
          p.profileId || "",
          `campaign:${room.code}:${p.id}`,
          input.before || Number.MAX_SAFE_INTEGER,
        )
        .all();
      return {
        rolls: rows.results
          .slice(0, 50)
          .map((r) => ({ ...JSON.parse(r.body), seq: r.seq, at: r.created_at })),
        more: rows.results.length > 50,
      };
    }
    const receipt = `${room.code}:${p.id}:${input.requestKey}`;
    const prior = await db
      .prepare("SELECT body FROM play_rolls WHERE id=?")
      .bind(receipt)
      .first<{ body: string }>();
    if (prior) return JSON.parse(prior.body);
    if ((p.sheetRevision || 0) !== input.revision)
      throw Error("Reload your character before rolling.");
    const roll = {
      ...makeCampaignRoll(
        characterSheet(
          p,
          room.table.holdings,
          room.table.sheets.find((s) => s.purseId === p.id),
        ),
        input,
        seat.name,
        p.id,
        "server",
        await manualCharacterRolls(room.code),
      ),
      id: receipt,
      // The DM's own rolls never reach the TV display, even when the room reports them first.
      ...(seat.role === "dm" ? { byDm: true } : {}),
    };
    await db
      .prepare(
        "INSERT INTO play_rolls(id,user_id,character_id,code,request_key,body,created_at) SELECT ?,NULL,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM campaign_rooms WHERE code=? AND revision=?) AND (?=0 OR EXISTS(SELECT 1 FROM play_policies WHERE code=? AND manual_allowed=1)) ON CONFLICT(id) DO NOTHING",
      )
      .bind(
        receipt,
        `party:${p.id}`,
        room.code,
        String(input.requestKey),
        JSON.stringify(roll),
        Date.now(),
        room.code,
        room.revision,
        input.manual ? 1 : 0,
        room.code,
      )
      .run();
    const saved = await db
      .prepare("SELECT body FROM play_rolls WHERE id=?")
      .bind(receipt)
      .first<{ body: string }>();
    if (!saved) throw new RollRaced();
    return JSON.parse(saved.body);
  }
  const rolls = p.rolls || [];
  if (input.log) {
    const filtered = rolls
      .filter((r) => r.seq < (input.before || Infinity))
      .slice()
      .reverse();
    return { rolls: filtered.slice(0, 50), more: filtered.length > 50 };
  }
  const prior = rolls.find((r) => r.id === input.requestKey);
  if (prior) return prior;
  if ((p.sheetRevision || 0) !== input.revision)
    throw Error("Reload your character before rolling.");
  const roll = {
    ...makeCampaignRoll(
      characterSheet(
        p,
        room.table.holdings,
        room.table.sheets.find((s) => s.purseId === p.id),
      ),
      input,
      seat.name,
      p.id,
      "server",
      false,
    ),
    seq: rolls.length + 1,
    at: Date.now(),
  };
  p.rolls = [...rolls, roll];
  const base = room.revision;
  room.revision++;
  await updateRoom(room, base);
  return roll;
}

export async function openRoom(input: {
  name: string;
  table: CloudTable;
  userId?: string;
  campaignName?: unknown;
}, probe?: ProbeAccess): Promise<{ code: string; token: string; seatId: string; revision: number; userId?: string }> {
  const table = readCloudTableForImport(input.table);
  if (!table)
    throw new Error(
      "This campaign has invalid saved data. Keep a recovery export and repair unreadable archives before sharing a new room.",
    );
  if (table.purses.length === 0) throw new Error("The table has no characters to share.");
  if (probe && (!isProbeRoomCode(probe.code) || input.userId))
    throw new Error("A monitor probe room needs a probe code and no account.");
  const code = probe ? probe.code : await freshCode();
  const seat: CloudSeat = {
    id: crypto.randomUUID(),
    token: crypto.randomUUID(),
    name: input.name.trim() || "Dungeon master",
    role: "dm",
    userId: input.userId,
    purseIds: [],
  };
  const { hostedCampaignLimit } = await import("../../../cloudflare/hosted-campaigns.mjs");
  const campaignName = roomCampaignName(input.campaignName);
  await createRoom({
    ...(campaignName ? { campaignName } : {}),
    ownerId: input.userId,
    sessionId: input.userId ? crypto.randomUUID() : undefined,
    code,
    revision: 1,
    turn: 0,
    live: false,
    seats: [seat],
    table,
    seen: { gifts: [], sales: [] },
    ...(probe ? { monitorProbe: true } : {}),
  }, input.userId ? { hostLimit: { userId: input.userId, limit: hostedCampaignLimit(), path: "open" } } : {});
  return { code, token: seat.token, seatId: seat.id, revision: 1, userId: seat.userId };
}

export async function previewRoom(
  code: string,
  sessionId?: string,
  userId?: string,
): Promise<{ characters: { id: string; name: string }[]; campaignName?: string }> {
  const room = await must(code);
  refuseProbeRoom(room);
  // The same refusals as joinRoom, before anything about the room is shown.
  if (room.testMode) throw Error("Test rooms are private to the owner.");
  if (!seatedAccount(room, userId)) requireInvitationSession(room, sessionId);
  const blocked = userId ? room.blockedUsers?.[userId] : undefined;
  if (blocked === "banned") throw Error("You are banned from this campaign.");
  return {
    // The campaign's name is not private: the join card reads "Joining <name>". A kicked
    // account (which needs a fresh invitation to rejoin) is not told the current name.
    ...(room.campaignName && !blocked ? { campaignName: room.campaignName } : {}),
    characters: room.table.purses
      .filter(
        (purse) =>
          purse.kind === "character" &&
          characterControl(purse) === "player" &&
          characterVisible(room.table, purse) &&
          !room.seats.some(
            (seat) => seat.purseIds.includes(purse.id) && (!userId || seat.userId !== userId),
          ),
      )
      .map((purse) => ({ id: purse.id, name: purse.name })),
  };
}

export async function joinRoom(input: {
  code: string;
  purseId: string;
  name: string;
  invitation?: string;
  userId?: string;
  sessionId?: string;
}, probe?: ProbeAccess): Promise<{
  token: string;
  seatId: string;
  revision: number;
  purseIds: string[];
  shopIds: string[];
  userId?: string;
}> {
  return retryRoomWrite(async () => {
    const room = await must(input.code);
    refuseProbeRoom(room, probe);
    if (room.testMode) throw Error("Test rooms are private to the owner.");
    // A seated account keeps its seat after the link rotates (B4: seated players are unaffected);
    // everyone else needs the current link.
    const existing = seatedAccount(room, input.userId);
    if (!existing) requireInvitationSession(room, input.sessionId);
    if (existing)
      return {
        token: existing.token,
        seatId: existing.id,
        revision: room.revision,
        purseIds: existing.purseIds,
        shopIds: projectRecord(room.table, existing).shops.map((s) => s.id),
        userId: existing.userId,
      };
    const blocked = input.userId && room.blockedUsers?.[input.userId];
    if (blocked === "banned") throw Error("You are banned from this campaign.");
    const restriction = room.departed?.find(
      (s) => s.purseIds.includes(input.purseId) && (s.status === "kicked" || s.status === "banned"),
    );
    if (restriction?.status === "banned")
      throw Error("This character is blocked from joining. Ask the DM.");
    if (
      (blocked === "kicked" || restriction) &&
      (!input.invitation || room.invitations?.[input.purseId] !== input.invitation)
    )
      throw Error("A fresh invitation from the DM is required.");
    const previous =
      input.userId &&
      room.departed?.find((s) => s.userId === input.userId && s.status === "dismissed");
    const claimed = claimSeat(room, input.purseId, input.name);
    claimed.seat.userId = input.userId;
    if (previous) claimed.seat.id = previous.id;
    if (input.invitation && room.invitations?.[input.purseId] !== input.invitation)
      throw Error("This invitation has expired.");
    // A kicked character taken with the DM's fresh invitation (checked above): remember which
    // departed record it re-invites, so a signed-out rejoin can later be linked to that account.
    if (restriction?.status === "kicked") claimed.seat.reinvited = restriction.id;
    if (input.userId && claimed.room.blockedUsers) delete claimed.room.blockedUsers[input.userId];
    if (claimed.room.invitations) delete claimed.room.invitations[input.purseId];
    const next = { ...claimed.room, revision: claimed.room.revision + 1 };
    await updateRoom(next, room.revision);
    return {
      token: claimed.seat.token,
      seatId: claimed.seat.id,
      revision: next.revision,
      purseIds: claimed.seat.purseIds,
      shopIds: projectRecord(claimed.room.table, claimed.seat).shops.map((shop) => shop.id),
      userId: claimed.seat.userId,
    };
  });
}

export async function roomState(input: {
  code: string;
  token: string;
  tabletopProtocol?: number;
}): Promise<RoomView> {
  const timer = syncTimer("full-read");
  try {
    // Protocol 4 clients load map artwork by reference: this read-only view skips those rasters.
    // History on demand (step 4): every read loads only the working set; older clients get the
    // complete view they expect (`legacyView`).
    const working = await timer.measure("hydrate", () =>
      must(input.code, { mapImageReferences: wantsImageReferences(input.tabletopProtocol), working: true }),
    );
    const seat = working.seats.find((item) => item.token === input.token);
    if (!seat) throw new Error("This browser is not seated at that table.");
    const room = historyClient(input.tabletopProtocol) ? working : await legacyView(working);
    const result = await timer.measure("projection", () => view(room, seat, room));
    timer.finish("full");
    return result;
  } catch (error) {
    timer.finish("failed");
    throw error;
  }
}
/** Clients from tabletop protocol 12 load history on demand (history-pages.ts). */
function historyClient(protocol?: number) {
  return (protocol ?? 0) >= HISTORY_PROTOCOL;
}
/**
 * The room as an older client (tabletop protocol 11 or earlier) sees it: the whole campaign, with
 * every older ledger and chat line and every archived session, exactly as before step 4. A live
 * campaign larger than such a client could load before step 4 (`ROOM_BODY_LIMIT`, the cap of
 * that time) can only exist once history is paged; then the older client gets the newest lines
 * and a chat notice saying where the rest is (nothing is deleted). Archived sessions are always
 * complete. Never written back.
 */
export const LEGACY_HISTORY_NOTICE_ID = "lootsplit-history-notice";
async function legacyView(working: CloudRoom): Promise<CloudRoom> {
  if (!roomHasHistory(working)) return working;
  const pages = roomPages(working);
  // Measured on the stored campaign, as the size caps measure it (room-size.ts): map images and
  // resource packs restored for older clients are stored separately and never counted.
  const live = storedLiveBytes(working);
  if (!pages.size || live === null || live <= ROOM_BODY_LIMIT) return withRoomHistory(working, { reports: true });
  const { $history: _pages, ...newest } = working as CloudRoom & { $history?: unknown };
  const complete = await withRoomHistory(newest as CloudRoom, { reports: true });
  const first = working.table.notes[0]?.at ?? Date.now();
  return {
    ...complete,
    table: {
      ...complete.table,
      notes: [
        {
          id: LEGACY_HISTORY_NOTICE_ID,
          at: first,
          from: "dm",
          to: "party",
          purseId: "",
          text: "Lootsplitter: earlier messages and ledger lines of this campaign are kept online but are not shown in this version of the app. Update Lootsplitter to open them. Nothing was deleted.",
        },
        ...complete.table.notes,
      ],
    },
  };
}
export type RoomPollInput = {
  tabletopProtocol?: number;
  /** Protocol 11: section hashes this client holds (view-sections.ts). */
  viewSections?: string[];
  code: string;
  token: string;
  knownRevision?: number;
  knownSeatId?: string;
  /**
   * 3D dice for the DM (owner choice 2026-11-06): a DM seat asks for the room's latest roll
   * number on every poll (unchanged and full replies), to throw players' rolls as they arrive.
   * Player seats never get it.
   */
  watchRolls?: boolean;
};
export type RoomUnchanged = {
  unchanged: true;
  protocol: "lootsplit.room.unchanged.v1";
  code: string;
  seatId: string;
  userId?: string;
  sessionId?: string;
  revision: number;
  encounterActive: boolean;
  /** The room's latest character roll number, for a DM seat that asked (`watchRolls`). */
  rollSeq?: number;
};
/** The room's latest character roll number (indexed: play_rolls(code,seq)); 0 without rolls. */
async function latestRollSeq(code: string): Promise<number | undefined> {
  const db = database();
  if (!db) return undefined;
  const row = await db
    .prepare("SELECT COALESCE(MAX(seq),0) AS seq FROM play_rolls WHERE code=?")
    .bind(code)
    .first<{ seq: number }>();
  return Number(row?.seq ?? 0);
}
export async function pollRoom(input: RoomPollInput): Promise<RoomView | RoomUnchanged> {
  const timer = syncTimer("poll");
  try {
    const access = await timer.measure("access", () => readRoomAccess(input.code));
    if (!access) throw Error("No table uses that code.");
    if (access.closed) throw Error("This room is closed.");
    const seat = access.seats.find((s) => s.token === input.token);
    if (!seat) throw Error("This browser is not seated at that table.");
    if (
      Number.isSafeInteger(input.knownRevision) &&
      input.knownRevision === access.revision &&
      input.knownSeatId === seat.id
    ) {
      const [encounterActive, rollSeq] = await Promise.all([
        timer.measure("encounter", () => activeEncounter(access.code)),
        input.watchRolls && seat.role === "dm" ? latestRollSeq(access.code) : undefined,
      ]);
      timer.finish("unchanged");
      return {
        unchanged: true,
        protocol: "lootsplit.room.unchanged.v1",
        code: access.code,
        seatId: seat.id,
        userId: seat.userId,
        sessionId: invitationSessionOf(access),
        revision: access.revision,
        encounterActive,
        ...(rollSeq === undefined ? {} : { rollSeq }),
      };
    }
    // Initial/changed reads retain the complete legacy projection and migration behavior.
    // A DM seat watching rolls gets the roll number here too: a room that keeps changing answers
    // in full, and a roll made meanwhile must still reach the DM's screen (one indexed read).
    const [result, rollSeq] = await Promise.all([
      roomState(input),
      input.watchRolls && seat.role === "dm" ? latestRollSeq(access.code) : undefined,
    ]);
    timer.finish("full");
    // Set on the view itself: a copy would drop its non-enumerable image and version keys.
    if (rollSeq !== undefined) result.rollSeq = rollSeq;
    return result;
  } catch (error) {
    timer.finish("failed");
    throw error;
  }
}

/** A recorded character roll as the DM's 3D dice need it (no seat or account names). */
export type TableRoll = {
  id: string;
  characterId: string;
  character: string;
  label: string;
  formula: string;
  dice: number[];
  mode: string;
  modifier: number;
  total: number;
  source: string;
  /** When the room recorded it (ms). */
  at: number;
};
/**
 * Character rolls made in the room after `after` (a roll number from `rollSeq`), oldest first, at
 * most 10, for the DM's 3D dice (owner choice 2026-11-06: the roller, the DM and the TV display see
 * a roll). DM seats only; every roll of the room is already readable by the DM in the roll logs.
 */
export async function roomRollsSince(input: {
  code: string;
  token: string;
  after: number;
}): Promise<{ rolls: { seq: number; roll: TableRoll }[]; rollSeq: number; now: number }> {
  const access = await readRoomAccess(input.code);
  if (!access) throw Error("No table uses that code.");
  if (access.closed) throw Error("This room is closed.");
  const seat = access.seats.find((s) => s.token === input.token);
  if (!seat || seat.role !== "dm") throw Error("Only the DM can follow the table's rolls.");
  const db = database();
  if (!db) return { rolls: [], rollSeq: 0, now: Date.now() };
  const after = Number.isSafeInteger(input.after) && input.after > 0 ? input.after : 0;
  const rows = await db
    .prepare(
      "SELECT seq,character_id,body,created_at FROM play_rolls WHERE code=? AND seq>? ORDER BY seq LIMIT 10",
    )
    .bind(access.code, after)
    .all<{ seq: number; character_id: string; body: string; created_at: number }>();
  // Rolls are stored under three ids (see rollCharacterIds in character-play.mjs): `party:<purse>`
  // (guest seats), `campaign:<code>:<purse>`, or an account character's id (its purse's
  // `profileId`, which the DM's screen maps back to the purse).
  const purseOf = (column: string) =>
    column.startsWith("party:")
      ? column.slice(6)
      : column.startsWith(`campaign:${access.code}:`)
        ? column.slice(`campaign:${access.code}:`.length)
        : column;
  const read = rows.results.at(-1)?.seq;
  // The DM's own rolls are thrown by the DM's screen itself and never on the TV display.
  const players = rows.results.filter((r) => JSON.parse(r.body)?.byDm !== true);
  const rolls = players.map((r) => {
    const b = JSON.parse(r.body);
    const roll: TableRoll = {
      id: String(b.id ?? ""),
      characterId: purseOf(String(r.character_id ?? "")),
      character: String(b.character ?? ""),
      label: String(b.label ?? ""),
      formula: String(b.formula ?? ""),
      dice: Array.isArray(b.dice) ? b.dice.map(Number) : [],
      mode: String(b.mode ?? "normal"),
      modifier: Number(b.modifier ?? 0),
      total: Number(b.total ?? 0),
      source: String(b.source ?? "server"),
      at: Number(r.created_at),
    };
    return { seq: Number(r.seq), roll };
  });
  // The cursor moves past every row read, so the next poll never asks for the same rows again.
  // `now` (the server's clock) lets a DM screen judge roll times without trusting its own clock.
  return { rolls, rollSeq: read === undefined ? after : Number(read), now: Date.now() };
}

export async function publishTurn(_input: {
  code: string;
  token: string;
  baseRevision?: number;
  table?: CloudTable;
  bill?: BillFile;
}): Promise<RoomView> {
  throw new Error(
    "This client uses an older sharing protocol. Reload Lootsplitter before submitting changes.",
  );
}

export async function choosePace(input: {
  code: string;
  token: string;
  live: boolean;
}): Promise<RoomView> {
  return retryRoomWrite(async () => {
    const room = await must(input.code);
    if (Object.values(room.drafts ?? {}).some((c) => c.length))
      throw new Error("Submit or discard all pending turns before changing modes.");
    const paced = setRoomLive(room, input.token, input.live);
    const next = {
      ...paced,
      viewOnly: false,
      revision:
        room.viewOnly && paced.revision === room.revision ? room.revision + 1 : paced.revision,
    };
    await updateRoom(next, room.revision);
    const seat = next.seats.find((item) => item.token === input.token);
    if (!seat) throw new Error("This browser is not seated at that table.");
    return view(next, seat, room);
  });
}

/**
 * The DM names the shared campaign (players see it in the header, join card and tab title).
 * Only the DM seat may set it; an unchanged name writes nothing.
 */
export async function nameRoom(input: {
  code: string;
  token: string;
  campaignName: unknown;
}): Promise<RoomView> {
  return retryRoomWrite(async () => {
    const room = await must(input.code);
    const seat = room.seats.find((item) => item.token === input.token);
    if (!seat) throw new Error("This browser is not seated at that table.");
    if (seat.role !== "dm") throw new Error("Only the DM can name the campaign.");
    const campaignName = roomCampaignName(input.campaignName);
    if ((room.campaignName ?? undefined) === campaignName) return view(room, seat);
    const next: CloudRoom = { ...room, revision: room.revision + 1 };
    if (campaignName) next.campaignName = campaignName;
    else delete next.campaignName;
    await updateRoom(next, room.revision);
    return view(next, seat, room);
  });
}

export async function closeRoom(input: {
  code: string;
  token: string;
  keepOnline?: boolean;
}): Promise<void> {
  return retryRoomWrite(async () => {
    const room = await must(input.code);
    const seat = room.seats.find((item) => item.token === input.token);
    if (!seat || seat.role !== "dm")
      throw new Error("Only the dungeon master can return to Local Mode.");
    if (Object.values(room.drafts ?? {}).some((c) => c.length))
      throw new Error("Submit or discard pending turns before closing the campaign.");
    const keepOnline = input.keepOnline === true;
    if (room.viewOnly && keepOnline) return;
    const next = structuredClone(room);
    const active = next.table.journal?.sessions.find((s) => !s.endedAt);
    if (active) {
      active.endedAt = Date.now();
      active.endLedgerIds = next.table.ledger.map((l) => l.id);
    }
    if (!room.viewOnly || active)
      archiveSession(
        next.table,
        active?.id || crypto.randomUUID(),
        active?.name || (keepOnline ? "Session ended" : "Room closed"),
      );
    for (const report of next.table.journal?.reports || [])
      if (!report.seatIds) report.seatIds = room.seats.map((s) => s.id);
    next.closed = !keepOnline;
    next.viewOnly = keepOnline;
    next.revision++;
    for (const p of next.table.purses) {
      p.editingAllowed = false;
      delete p.editBaseline;
    }
    await updateRoom(next, room.revision);
  });
}

export async function passTurn(input: { code: string; token: string }): Promise<RoomView> {
  // The DM skips the participant whose turn it was when they pressed Skip. A retry after a
  // conflict must not skip a second participant if another write already moved the turn on.
  let skipping: string | undefined;
  return retryRoomWrite(async (attempt) => {
    const room = await must(input.code);
    const current = room.seats[room.turn]?.id;
    if (attempt === 0) skipping = current;
    else if (current !== skipping)
      throw new Error("The turn already moved on. Check whose turn it is before skipping again.");
    if (room.drafts?.[room.seats[room.turn]?.id]?.length)
      throw new Error(
        "This participant has pending changes. Submit or discard them before skipping.",
      );
    const next = skipTurn(room, input.token);
    await updateRoom(next, room.revision);
    const seat = next.seats.find((item) => item.token === input.token);
    if (!seat) throw new Error("This browser is not seated at that table.");
    return view(next, seat, room);
  });
}

export type RoomView = {
  /**
   * History on demand (protocol 12): where the ledger and chat continue further back, for
   * `readCloudHistory`. Absent when the view holds every line.
   */
  history?: HistoryCursors;
  /** DM only: the campaign's total with archived sessions passed `ROOM_TOTAL_LIMIT` (a notice). */
  storageWarning?: { totalBytes: number; limit: number };
  encounterActive?: boolean;
  userId?: string;
  viewOnly?: boolean;
  /** The current invitation link's session (rotated on kick and ban). */
  sessionId?: string;
  /**
   * Present once the link has been rotated: the play session this campaign's seats keep ("" when
   * the room never had one). Current apps key their screens and drafts by it.
   */
  playSession?: string;
  code: string;
  revision: number;
  turn: number;
  mine: boolean;
  who: string;
  seatId: string;
  purseIds: string[];
  shopIds: string[];
  seats: {
    id: string;
    name: string;
    role: "dm" | "player";
    pending: number;
    allowParty: boolean;
  }[];
  draft: string;
  acknowledged: string[];
  table: CloudTable;
  live: boolean;
  /** The DM's campaign name; absent when the DM has not named it (shown as "Shared campaign · CODE"). */
  campaignName?: string;
  departed?: Array<{ id: string; name: string; status: string; invitation?: string }>;
  testMode?: boolean;
  /** Full poll replies only: the room's latest character roll number, for a DM seat that asked (`watchRolls`). */
  rollSeq?: number;
};

/** The session the current invitation link carries (B4: rotated on kick and ban). */
export function invitationSessionOf(room: Pick<CloudRoom, "sessionId" | "invitationSession">) {
  return room.invitationSession ?? room.sessionId;
}
function requireInvitationSession(room: CloudRoom, sessionId?: string) {
  const current = invitationSessionOf(room);
  if (current && current !== sessionId)
    throw Error("This invitation has expired. Ask the DM for the current session link.");
}
/** A signed-in account already seated as a player reopening its link gets its own seat back. */
function seatedAccount(room: CloudRoom, userId?: string) {
  return userId ? room.seats.find((s) => s.userId === userId && s.role === "player") : undefined;
}

async function must(
  code: string,
  options?: import("./room-store.server.ts").ReadRoomOptions,
): Promise<CloudRoom> {
  const room = await readRoom(code.trim().toUpperCase(), options);
  if (!room) throw new Error("No table uses that code.");
  if (room.closed) throw new Error("This room is closed.");
  // Older clients may have staged a delayed copy of a committed action. Such a
  // receipt is never pending work and must not block session/turn transitions.
  const draftKeys = Object.entries(room.drafts ?? {}).flatMap(([seatId, commands]) =>
    commands.map((command) => seatId + ":" + command.id),
  );
  const acknowledged = draftKeys.length
    ? new Set((await lookupReceipts(room, "command", draftKeys)).keys())
    : new Set<string>();
  return keepStoredBody(room, {
    ...room,
    drafts: Object.fromEntries(
      Object.entries(room.drafts ?? {}).map(([seatId, commands]) => [
        seatId,
        commands.filter((command) => !acknowledged.has(seatId + ":" + command.id)),
      ]),
    ),
  });
}

/**
 * The seat's projected campaign table: exactly what `view` sends that seat. For a working read
 * (history on demand), quest reward receipts are resolved over the whole campaign first, so the
 * projection equals the one of the whole campaign.
 */
async function seatTable(room: CloudRoom, seat: CloudSeat) {
  const questReceipt = await questReceiptResolver(room, seat);
  const record = projectRecord({ ...room.table, journal: room.table.journal }, seat, {
    directory: true,
    ...(questReceipt ? { questReceipt } : {}),
  });
  const journal = record.journal;
  // Map posters come from the owner's account assets, which the room version does not cover.
  let posters = false;
  if (seat.role !== "dm" && room.ownerId) {
    const { projectedMapPoster } = await import("./map-assets.server.ts");
    await Promise.all(
      (journal?.world?.maps ?? []).map(async (map) => {
        if (map.tabletop?.media) {
          posters = true;
          map.image = (await projectedMapPoster(room.ownerId!, map.tabletop.media)) ?? map.image;
        }
      }),
    );
  }
  const table: CloudTable =
    seat.role === "dm"
      ? {
          ...room.table,
          journal,
          notes: room.table.notes.filter((note) => canReadNote(note, seat)),
        }
      : // Item identification: `playerTable` reads ledger lines and own purses from the room.
        projectIdentities(room.table, playerTable(room.table, record, seat));
  return { record, table, posters };
}

/** `read` is the room as read from storage when `room` is a derived next state of it. */
async function view(room: CloudRoom, seat: CloudSeat, read: CloudRoom = room): Promise<RoomView> {
  const current = room.seats[room.turn];
  const { record, table, posters } = await seatTable(room, seat);
  const result = withImageSources(read, {
    encounterActive: await activeEncounter(room.code),
    userId: seat.userId,
    code: room.code,
    // The session for links and the join lookup; after a kick or ban it differs from the play
    // session, which current apps read from `playSession` (older apps take the new one: they keep
    // their seat and play on, and their share buttons build the current link).
    sessionId: invitationSessionOf(room),
    ...(room.invitationSession !== undefined ? { playSession: room.sessionId ?? "" } : {}),
    revision: room.revision,
    turn: room.turn,
    viewOnly: room.viewOnly === true,
    mine: room.viewOnly ? seat.role === "dm" : room.live || current?.id === seat.id,
    who: room.live ? "everyone" : (current?.name ?? "Someone"),
    live: room.live === true,
    ...(room.campaignName ? { campaignName: room.campaignName } : {}),
    testMode: room.testMode === true,
    departed:
      seat.role === "dm"
        ? room.departed?.map((s) => ({
            id: s.id,
            name: s.name,
            status: s.status,
            invitation: s.purseIds.map((id) => room.invitations?.[id]).find(Boolean),
          }))
        : undefined,
    seatId: seat.id,
    purseIds: seat.purseIds,
    shopIds: record.shops.map((shop) => shop.id),
    seats: room.seats.map((item) => ({
      id: item.id,
      name: item.name,
      role: item.role,
      pending: room.drafts?.[item.id]?.length ?? 0,
      allowParty: room.table.purses.some((p) => p.kind === "party" && item.purseIds.includes(p.id)),
    })),
    // The seat's latest action IDs (bounded; a device holds at most 100 pending actions).
    acknowledged: await recentAcknowledged(read, seat.id),
    draft: JSON.stringify(room.drafts?.[seat.id] ?? []),
    table,
  });
  // The campaign passed the total size at which whole-campaign operations fit comfortably
  // (room-size.ts `ROOM_TOTAL_LIMIT`): a notice for the DM only, recommending Download a copy.
  if (seat.role === "dm" && room.storageWarning) result.storageWarning = { ...room.storageWarning };
  // History on demand: where this seat's ledger and chat continue (absent for a whole room).
  const history = await historyCursors(room, seat, await historyProjector(room.table, seat, room.code));
  if (history) result.history = history;
  // The storage version this view projects (only when it is the room as read, not a derived next
  // state): keys the per-seat projected section cache (view-sections.server.ts). Non-enumerable.
  // A view with map posters is never cached: posters follow the owner's account assets, which
  // the room's revision and write_id do not cover.
  const version = room === read && !posters ? roomReadVersion(room) : null;
  if (version) Object.defineProperty(result, VIEW_VERSION_KEY, { value: version });
  return result;
}

/** Protocol 4 clients receive map images as references (tabletop-protocol.ts). */
function wantsImageReferences(protocol?: number) {
  return typeof protocol === "number" && protocol >= IMAGE_REFERENCE_PROTOCOL;
}
/**
 * Hand the response layer (tabletopResponse) the inline images this read restored from the
 * room's own rows, so protocol 4 responses can send their references instead. Non-enumerable:
 * it never serializes, and older protocols ignore it and receive the full inline envelope.
 */
function withImageSources(room: CloudRoom, value: RoomView): RoomView {
  const sources = roomImageSources(room);
  if (sources.size)
    Object.defineProperty(value, ROOM_IMAGE_SOURCES_KEY, {
      value: new Map([...sources].map(([reference, image]) => [image, reference])),
    });
  return value;
}

/**
 * Seat-authorized read of one shared map image (GET /api/room-image/CODE/HASH). The reference
 * must appear as a current map image in the seat's own projection, the same projection `view`
 * sends, so private or hidden maps, other seats' DM-only data and other campaigns stay
 * unreachable. The raster is read from this room's own rows only (never by hash alone).
 */
export async function authorizedRoomImage(input: {
  code: string;
  token: string;
  reference: string;
}): Promise<{ image: string } | { status: 403 | 404 }> {
  const { ROOM_IMAGE_REFERENCE, readRoomImage } = await import("../../../cloudflare/room-images.mjs");
  if (!ROOM_IMAGE_REFERENCE.test(input.reference)) return { status: 404 };
  const db = database();
  if (!db) return { status: 404 };
  let room: CloudRoom;
  try {
    room = await must(input.code, { mapImageReferences: true, working: true });
  } catch {
    return { status: 404 };
  }
  if (room.monitorProbe || isProbeRoomCode(room.code)) return { status: 404 };
  const seat = room.seats.find((s) => s.token === input.token);
  if (!seat) return { status: 403 };
  const { table } = await seatTable(room, seat);
  if (!(table.journal?.world?.maps ?? []).some((map) => map.image === input.reference))
    return { status: 404 };
  const image = await readRoomImage(db, room.code, input.reference);
  return image === null ? { status: 404 } : { image };
}

/**
 * The view's rules for older history lines of one seat (`readCloudHistory`): the DM reads every
 * ledger line and the messages `canReadNote` allows; a player the ledger lines `playerLedgerLine`
 * allows and the messages `projectRecord` keeps (for the seat's visible characters).
 *
 * `visible` answers the same rules for a whole page from its visibility keys (room-storage.mjs
 * `pageVisibilityKeys`), so pages the seat can read nothing of are skipped unread. `fingerprint`
 * digests everything these rules and archived-session projection read from the current table for
 * this seat (its role, visible characters, the purses whose ledger lines it reads, whether it
 * compares party totals and the eligible party's names), salted with room and seat: it changes
 * whenever what the seat may read changes, and the browser then drops what it loaded before.
 */
async function historyProjector(table: CloudTable, seat: CloudSeat, code: string): Promise<HistoryProjector> {
  const dm = seat.role === "dm";
  const visible = dm
    ? seat
    : {
        ...seat,
        purseIds: seat.purseIds.filter((id) => {
          const p = table.purses.find((p) => p.id === id);
          return p && characterVisible(table, p);
        }),
      };
  const line = dm ? () => true : playerLedgerLine(table, seat);
  const renamed = dm ? null : hiddenShopNames(table, seatVisibleShops(table, visible));
  const shopNames = (l: CloudTable["ledger"][number]) => (renamed ? renamed(l) : l);
  const readNote = (note: Pick<CloudTable["notes"][number], "to" | "purseId" | "recipientId">) =>
    canReadNote(note as CloudTable["notes"][number], visible);
  const ledgerPurses = dm
    ? ["*"]
    : [...new Set([...table.purses.map((p) => p.id), ...seat.purseIds, ...(table.journal?.world?.npcs ?? []).map((n) => n.id)])]
        .filter((purseId) => line({ purseId } as CloudTable["ledger"][number]))
        .sort();
  const compares = !dm && seatInParty(table, visible);
  const party = compares
    ? table.purses.filter((p) => fairnessEligible(table, p)).map((p) => [p.id, p.name]).sort()
    : [];
  // Item identification: older pages name unidentified items as presented, as the view does; a
  // reveal changes what they say, so the unidentified items are part of the fingerprint.
  const secrets = dm ? new Map() : tableSecrets(table);
  const hidden = [...secrets.keys()].sort();
  const fingerprint = (
    await sha256Hex(
      JSON.stringify(["lootsplit-history-projection-v1", code, seat.id, seat.role, [...visible.purseIds].sort(), ledgerPurses, compares, party, ...(hidden.length ? [hidden] : [])]),
    )
  ).slice(0, 32);
  return {
    // A DM's trade at a shop hidden from this player names it "a merchant" (B1 follow-up). A page
    // loaded while the shop was visible keeps its name: the player saw it then.
    ledger: (lines) => redactIdentity(lines.filter(line).map(shopNames), secrets),
    notes: (notes) => redactIdentity(notes.filter((note) => readNote(note)), secrets),
    visible: (list, keys) => {
      if (!keys) return true;
      if (list === "ledger") return dm || keys.some((key) => line({ purseId: JSON.parse(key)[0] } as CloudTable["ledger"][number]));
      return keys.some((key) => {
        const [to, purseId, recipientId] = JSON.parse(key) as string[];
        return readNote({ to, purseId, recipientId: recipientId || undefined } as CloudTable["notes"][number]);
      });
    },
    fingerprint,
  };
}
async function sha256Hex(text: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
async function freshCode(): Promise<string> {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (let attempt = 0; attempt < 20; attempt += 1) {
    let code = "";
    for (const byte of crypto.getRandomValues(new Uint8Array(8)))
      code += alphabet[byte % alphabet.length];
    if (!(await readRoom(code))) return code;
  }
  throw new Error("Could not open a table. Try again.");
}

// Commands are validated against authoritative state and committed with a revision CAS.
export async function submitCommands(input: {
  /** The client's tabletop protocol; protocol 9 and older apps can't see party groups. */
  tabletopProtocol?: number;
  code: string;
  token: string;
  batchId: string;
  commands: unknown[];
  endTurn?: boolean;
  stage?: boolean;
}): Promise<RoomView> {
  const { commandSchema, applyCommandBatch, compactPatch } = await import("./commands.ts");
  const { commandIdentity, canonicalJson, sameCommand } = await import("./command-identity.ts");
  if (JSON.stringify(input).length > 2_000_000)
    throw new Error("The pending batch is too large. Submit smaller changes.");
  if (
    !input.batchId ||
    input.batchId.length > 150 ||
    !Array.isArray(input.commands) ||
    input.commands.length > 100
  )
    throw new Error("Invalid command batch (maximum 100 actions).");
  const commands = input.commands.map((c) => commandSchema.parse(c));
  // Map image references are a wire form only (tabletop protocol 4). Clients restore the inline
  // image before any command is made; a reference inside a command would be stored as artwork.
  if (commands.some((c) => /\/art\/room-image-[a-f0-9]{64}\.webp/.test(JSON.stringify(c))))
    throw Error(
      "This action refers to shared map artwork that has not finished loading. Wait for the map to load, then retry. Your pending actions are retained.",
    );
  const seasonalPlan = (c: (typeof commands)[number]) =>
    c.kind === "trade-season-plan" || (c.kind === "downtime-plan" && c.advanceSeason);
  if (input.stage && commands.some(seasonalPlan))
    throw Error("Seasonal previews must be prepared directly by the DM authority.");
  if (input.stage && commands.some((c) => c.kind.startsWith("npc-barter-")))
    throw Error("NPC barter is answered by the room directly. Send the offer again.");
  // Treasure-pool claims move nothing and resolutions are rolled by the room: both are sent
  // directly, never staged with a turn.
  if (input.stage && commands.some((c) => c.kind === "loot-claim" || c.kind === "loot-resolve"))
    throw Error("Treasure-pool claims and resolutions are sent to the room directly. Send it again.");
  // Quest commands move nothing and are the DM's alone: sent directly, never staged with a turn.
  if (input.stage && commands.some((c) => c.kind.startsWith("quest-")))
    throw Error("Quest changes are sent to the room directly. Send it again.");
  // Pen & Paper totals follow the campaign's manual-roll policy (play_policies), read on the server.
  const manualRolls = commands.some((c) => c.kind === "loot-resolve" && c.rolls === "manual")
    ? await manualCharacterRolls(input.code)
    : false;
  const { randomTradeRoll } = await import("./trade-economy.ts");
  const seasonalRolls = new Map<string, number>();
  const digest = async (value: string) => {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
  };
  const hashes = new Map<string, string>();
  for (const command of commands) {
    const hash = "v2:" + (await digest(commandIdentity(command)));
    if (hashes.has(command.id) && hashes.get(command.id) !== hash)
      throw Error(
        "An action ID contains conflicting changes. Export your pending actions before retrying.",
      );
    hashes.set(command.id, hash);
  }
  const batchHash = "v2:" + (await digest(canonicalJson(commands)));
  // Revision conflicts re-run everything below on a fresh read, after a jittered pause
  // (room-write-retry.ts); receipts keep every action applied once however often it is retried.
  // History on demand (step 4): the batch runs on the working set; whatever needs older history
  // runs again on the whole campaign (`runOnWorkingSet`). The response is the view the client's
  // protocol expects.
  const respond = async (state: CloudRoom, seat: CloudSeat, read: CloudRoom) =>
    historyClient(input.tabletopProtocol) ? view(state, seat, read) : view(await legacyView(state), seat, read);
  return retryRoomWrite(async () => {
    const room = await must(input.code, { working: true }),
      seat = room.seats.find((s) => s.token === input.token);
    if (!seat)
      throw new Error("This session is no longer assigned. Ask the DM to release your character.");
    if (room.viewOnly && seat.role === "player")
      throw Error("The session has ended. This room is view-only until the DM resumes play.");
    // Split the party: older apps place everyone with the main group, so the server refuses their
    // actions for characters in another group (tabletop protocol 10).
    if ((input.tabletopProtocol ?? 0) < PARTY_GROUPS_PROTOCOL) {
      if (commands.some((c) => groupCommandText(c)))
        throw Error("Update Lootsplitter to split, move or merge the party's groups.");
      refuseOldClientGroupActions(room.table, commands);
    }
    const key = seat.id + ":" + input.batchId;
    // Receipts for this batch's actions and the seat's staged actions, under every seat, in one
    // indexed query (room-store.server.ts). This seat's own receipts decide as before. The same
    // action applied under another seat (a player who left and rejoined has a new seat ID) is
    // treated as this seat's own receipt, so it is never applied twice (audit A2). Only an exact
    // content match counts: another seat's receipt with different or unknown content is ignored and
    // the action is new, so no seat can block another's action IDs by committing something else
    // under them first (review of PR 488).
    const byId = await lookupCommandIdReceipts(room, [
      ...new Set([...commands.map((c) => c.id), ...(room.drafts?.[seat.id] ?? []).map((c) => c.id)]),
    ]);
    const commandReceipts = new Map<string, string | undefined>();
    for (const list of byId.values())
      for (const r of list) if (r.key.startsWith(seat.id + ":")) commandReceipts.set(r.key, r.hash);
    // Only a receipt from a seat that has left the room and held one of this seat's characters
    // (or the same account) counts: the same player rejoining. A receipt from a seat still here is
    // ignored, so the action runs under its own authorization and a guessed copy of another seat's
    // action gets the same answer as any other (privacy review of PR 488).
    const present = new Set(room.seats.map((s) => s.id));
    const predecessor = (seatId: string) => {
      if (present.has(seatId)) return false;
      const gone = room.departed?.find((d) => d.id === seatId);
      return (
        !!gone &&
        (gone.purseIds.some((id) => seat.purseIds.includes(id)) ||
          (!!gone.userId && gone.userId === seat.userId))
      );
    };
    const adopted = new Set<string>();
    const elsewhere = new Map(
      commands
        .filter((c) => !commandReceipts.has(seat.id + ":" + c.id))
        .map(
          (c) =>
            [
              c.id,
              (byId.get(c.id) ?? []).filter(
                (r) => !r.key.startsWith(seat.id + ":") && predecessor(r.key.slice(0, r.key.indexOf(":"))),
              ),
            ] as const,
        ),
    );
    for (const command of commands) {
      let match: string | undefined;
      for (const receipt of elsewhere.get(command.id) ?? []) {
        if (!receipt.hash) continue;
        if (
          receipt.hash === hashes.get(command.id) ||
          (!receipt.hash.startsWith("v2:") && receipt.hash === (await digest(JSON.stringify(command))))
        ) {
          match = receipt.hash;
          break;
        }
      }
      if (match === undefined) continue;
      commandReceipts.set(seat.id + ":" + command.id, match);
      adopted.add(command.id);
    }
    const batchReceipt = await lookupReceipts(room, "batch", [key]);
    for (const command of commands) {
      const previous = commandReceipts.get(seat.id + ":" + command.id);
      // Unversioned receipts retain their original validated JSON algorithm;
      // only new receipts use canonical semantics and an explicit version.
      if (
        previous &&
        previous !== hashes.get(command.id) &&
        (previous.startsWith("v2:") || previous !== (await digest(JSON.stringify(command))))
      )
        throw Error(
          "An action ID contains conflicting changes. Export your pending actions before retrying.",
        );
      const staged = room.drafts?.[seat.id]?.find((c) => c.id === command.id);
      // A draft staged with the whole journal equals its split form (journal-patch.ts).
      if (staged && !sameCommand(compactPatch(staged), compactPatch(command)))
        throw Error(
          "Another device saved different changes for this action. Export your pending actions before retrying.",
        );
    }
    if (batchReceipt.has(key)) {
      const previous = batchReceipt.get(key);
      if (
        (previous &&
          previous !== batchHash &&
          (previous.startsWith("v2:") || previous !== (await digest(JSON.stringify(commands))))) ||
        commands.some((c) => !commandReceipts.has(seat.id + ":" + c.id))
      )
        throw Error(
          "This batch ID was already used for different actions. Export your pending actions before retrying.",
        );
      return respond(room, seat, room);
    }
    // Chat, treasure-pool claims and quest changes (which move nothing) may be sent outside the seat's turn
    // (owner decision, 2026-10-23).
    // Quest changes (DM only, nothing moves) are not bound to the turn either.
    // Players move their own tokens outside their room turn too (owner, 2026-10-29); encounter
    // initiative still applies (tabletop.ts).
    const playerToken = (c: (typeof commands)[number]) =>
      seat.role === "player" &&
      (c.kind === "map-token-move" || c.kind === "map-token-claim" || c.kind === "map-token-follow" || c.kind.startsWith("zone-") || c.kind.startsWith("map-move-request"));
    const messagesOnly =
      commands.length > 0 &&
      commands.every(
        (c) => c.kind === "message" || c.kind === "loot-claim" || c.kind.startsWith("quest-") || playerToken(c),
      );
    if (!room.viewOnly && !messagesOnly && !room.live && room.seats[room.turn]?.id !== seat.id)
      throw new Error("It is not your turn. Your pending actions have been preserved.");
    const seen = new Set(commandReceipts.keys());
    // Per-seat flood protection, messages included (room-submit-limit.ts). Message text is
    // counted once: staged or already committed messages do not count again.
    const alreadyStaged = new Set((room.drafts?.[seat.id] ?? []).map((c) => c.id));
    const messageChars = commands.reduce(
      (total, c) =>
        c.kind === "message" && !seen.has(seat.id + ":" + c.id) && !alreadyStaged.has(c.id)
          ? total + c.text.length
          : total,
      0,
    );
    const allowance = takeSubmitAllowance(room.submitAllowance?.[seat.id], Date.now(), messageChars);
    if (!allowance) throw Object.assign(Error(SUBMIT_LIMIT_MESSAGE), { status: 429 });
    const drafts = { ...(room.drafts ?? {}) };
    if (input.stage) {
      // Drafts staged before journal changes were split keep their action IDs in the split form.
      const pending = (drafts[seat.id] ?? []).map((c) => compactPatch(c));
      const known = new Set(pending.map((c) => c.id));
      for (const command of commands)
        if (!seen.has(seat.id + ":" + command.id) && !known.has(command.id)) {
          pending.push(command);
          known.add(command.id);
        }
      if (pending.length > 100)
        throw Error(
          "Another device has pending actions. Submit or resolve the saved turn before adding more.",
        );
      drafts[seat.id] = pending;
    }
    const receipts: RoomReceipt[] = [];
    // Validate the entire merged draft against the authoritative table. Two
    // individually valid device queues may overspend when combined.
    const selected = new Set(seen);
    const unapplied = (input.stage ? drafts[seat.id]! : commands).filter((command) => {
      const key = seat.id + ":" + command.id;
      if (selected.has(key)) return false;
      selected.add(key);
      return true;
    });
    // Turn-based movement: a player's token command on the map with active combat needs the
    // tracker's turn, read once per write attempt from the encounter store (fails closed).
    const binding = room.table.journal?.world?.combat;
    const mapCombat =
      binding?.phase === "active" &&
      unapplied.some((c) =>
        seat.role !== "dm"
          ? (c.kind === "map-token-move" || c.kind === "map-token-claim" || c.kind === "map-move-request") && c.mapId === binding.mapId
          : // The DM's approval of a player's move is held to that token's turn too.
            c.kind === "map-move-request-review" && c.approve,
      )
        ? await readMapCombatTurn(room.code, binding.encounterId)
        : undefined;
    const run = (base: CloudTable) => {
      // Map tokens (tabletop protocols 13+): older apps send footprint tokens in their centre form
      // and scene settings without the fields they can't see; they are applied in stored form.
      const applied = upgradeOldClientCommands(base, unapplied, input.tabletopProtocol ?? 0);
      return applyCommandBatch(base, seat, applied, (command) => ({
        source: "server",
        // Hidden merchant purses are checked when the turn is submitted, not while staging.
        ...(input.stage ? { staged: true } : {}),
        manualRolls,
        mapCombat,
        playerSeats: room.seats.filter((s) => s.role === "player").map((s) => ({ id: s.id, purseIds: s.purseIds })),
        // A client older than zone requests is told to update instead of "ask the party".
        zoneRequestsUnsupported: (input.tabletopProtocol ?? 0) < ZONES_PROTOCOL,
        // Market events: an older app's prices omit them, so a changed price is refused, not charged.
        marketEventsUnsupported: (input.tabletopProtocol ?? 0) < MARKET_EVENTS_PROTOCOL,
        // Factions: an older app's prices omit faction standing, so a changed price is refused.
        factionsUnsupported: (input.tabletopProtocol ?? 0) < FACTIONS_PROTOCOL,
        // Settlement limits: an older app's payouts omit the per-item cap, so a lowered one is refused.
        settlementLimitsUnsupported: (input.tabletopProtocol ?? 0) < SETTLEMENT_LIMITS_PROTOCOL,
        random: (draw) => {
          const key = command.id + ":" + draw;
          if (!seasonalRolls.has(key)) seasonalRolls.set(key, randomTradeRoll());
          return seasonalRolls.get(key)!;
        },
      }));
    };
    // The room the batch ran on: the working read, or the whole campaign when it needed history.
    // A staged batch is validated the same way (the merged draft), and nothing of it is stored.
    let source = room;
    let table = room.table;
    // Undo and quest reward links are the DM's; for any other seat they are refused before anything
    // older is read, so no archived session is loaded (and no selection planned) for them.
    const dmOnly = seat.role !== "dm" && unapplied.every((c) => c.kind === "ledger-void" || c.kind === "quest-link-reward");
    let pages = historyNeedsPages(unapplied),
      sessions = historyNeedsSessions(unapplied) && !dmOnly;
    // Archived sessions the batch can touch, from their lookup keys (archive-keys.mjs): Undo of an
    // archived line or a quest reward link loads only those, not every session. `undefined`: not
    // planned yet; `null`: load every session (the index cannot answer, or the attempt needed more).
    let selection: Set<string> | null | undefined = undefined;
    // "Favour whoever is behind" compares every archived session's fairness digest, not the
    // sessions themselves: each session is read on its own, digested, and released
    // (loot-fairness.ts `withArchivedFairness`). `undefined`: not planned yet; null: not used.
    let digests: Map<string, ArchivedFairnessDigest> | null | undefined = undefined;
    for (let attempt = 0; ; attempt++) {
      let runOn = source;
      let stubbed: Map<string, string> | null = null;
      let usingDigests: Map<string, ArchivedFairnessDigest> | null = null;
      if (pages || sessions) {
        if (sessions && selection === undefined) selection = seat.role === "dm" ? await archiveSelection(source, unapplied) : null;
        if (sessions && !selection && digests === undefined) digests = archiveSelections && favourOnly(unapplied) ? await archivedDigests(source) : null;
        if (sessions && !selection && digests) {
          source = runOn = await withRoomHistory(source, { reports: false });
          usingDigests = digests;
        } else if (sessions && selection) {
          const partial = await withRoomHistory(source, { reports: selection });
          const plan = selectionSafe(partial, unapplied) ? stubArchives(partial, selection) : null;
          if (plan) {
            source = partial;
            ({ room: runOn, stubbed } = plan);
          } else {
            selection = null;
            source = runOn = await withRoomHistory(partial, { reports: true });
          }
        } else source = runOn = await withRoomHistory(source, { reports: sessions });
      }
      try {
        const execute = () => runOnWorkingSet(runOn.table, historyOffsets(runOn), run);
        const result = usingDigests ? withArchivedFairness(usingDigests, execute) : execute();
        // Ledger lines added on the working set must have IDs no older (unloaded) line has.
        if (result.pendingIds.ledger && (await ledgerIdsTaken(runOn, result.pendingIds.ledger)))
          throw new HistoryNeeded("ledger-id");
        table = stubbed ? restoreArchives(result.table, stubbed) : result.table;
        if (stubbed) {
          historyEngineStats.selections.push({ kinds: unapplied.map((c) => c.kind), loaded: selection!.size, archived: stubbed.size + selection!.size });
          if (historyEngineStats.selections.length > 50) historyEngineStats.selections.shift();
        }
        if (usingDigests) {
          historyEngineStats.selections.push({ kinds: unapplied.map((c) => c.kind), loaded: 0, archived: usingDigests.size });
          if (historyEngineStats.selections.length > 50) historyEngineStats.selections.shift();
        }
        break;
      } catch (error) {
        if (!(error instanceof HistoryNeeded) || attempt >= 3) throw error;
        historyEngineStats.fallbacks.push({ kinds: unapplied.map((c) => c.kind), reason: stubbed ? "selection" : error.reason });
        if (historyEngineStats.fallbacks.length > 50) historyEngineStats.fallbacks.shift();
        // A batch that needed more than the selected sessions (or their digests) runs on every session.
        if (stubbed) {
          selection = null;
          sessions = true;
        } else if (usingDigests) {
          digests = null;
          sessions = true;
        } else if (error.reason === "reports") sessions = true;
        else pages = true;
      }
    }
    // Archived sessions read in full here that are not indexed yet (archived before 0030).
    if (sessions && selection === null && !digests) void indexReadArchives(room, source);
    for (const command of unapplied) {
      const key = seat.id + ":" + command.id;
      seen.add(key);
      if (!input.stage) receipts.push({ kind: "command", key, hash: hashes.get(command.id)! });
    }
    // An adopted action (applied under an earlier seat) is acknowledged to this seat as well.
    if (!input.stage)
      for (const id of adopted)
        receipts.push({ kind: "command", key: seat.id + ":" + id, hash: commandReceipts.get(seat.id + ":" + id) });
    if (!input.stage) receipts.push({ kind: "batch", key, hash: batchHash });
    for (const report of table.journal?.reports || [])
      if (!room.table.journal?.reports?.some((r) => r.id === report.id))
        report.seatIds = room.seats.map((s) => s.id);
    if (!input.stage)
      drafts[seat.id] = (drafts[seat.id] ?? []).filter((c) => !seen.has(seat.id + ":" + c.id));
    if (!input.stage && input.endTurn && drafts[seat.id]?.length)
      throw Error(
        "Another device has saved unfinished actions. Refresh and submit the complete turn, or export and resolve those actions before ending it.",
      );
    const next: CloudRoom = {
      ...(input.stage ? room : source),
      table: input.stage ? room.table : table,
      viewOnly:
        !input.stage && seat.role === "dm" && commands.some((c) => c.kind === "session" && !c.end)
          ? false
          : room.viewOnly,
      drafts,
      submitAllowance: {
        ...Object.fromEntries(
          Object.entries(room.submitAllowance ?? {}).filter(([id]) =>
            room.seats.some((s) => s.id === id),
          ),
        ),
        [seat.id]: allowance,
      },
      revision: room.revision + 1,
      turn:
        !input.stage && input.endTurn && !room.live
          ? (room.turn + 1) % room.seats.length
          : room.turn,
    };
    // The combat turn read above must still hold when the room row is written (privacy review
    // 2026-10-29): a turn that advanced in between fails this guard, the write is retried on a fresh
    // read, and the move is refused with "Not your turn".
    const guard =
      !input.stage && mapCombat && mapCombat !== "unavailable"
        ? {
            where:
              "EXISTS(SELECT 1 FROM dm_encounters WHERE id=? AND code=? AND status=? AND json_extract(body,'$.activeId') IS ?)",
            args: [mapCombat.encounterId, room.code, mapCombat.status, mapCombat.activeId],
          }
        : undefined;
    await updateRoom(next, room.revision, { receipts, ...(guard ? { guard } : {}) });
    // Only after the successful write (a retried attempt that lost the race never notifies).
    if (!input.stage) {
      const fresh = next.table.notes.filter(
        (note) => !source.table.notes.some((old) => old.id === note.id),
      );
      if (fresh.length) {
        // After the response on a Worker (waitUntil), so a slow push service never holds the
        // sender's submit or tab lock (2026-10-28 load audit, F12); awaited without a context.
        const { afterResponse } = await import("../../../cloudflare/request-context.mjs");
        await afterResponse(async () => {
          try {
            const { pushMessages } = await import("./push.server.ts");
            await pushMessages(next, seat.id, fresh);
          } catch {
            console.warn("Background notification failed; campaign changes remain saved.");
          }
        });
      }
    }
    return respond(next, seat, room);
  });
}

/**
 * Command kinds that read the whole live ledger or chat (older pages) or archived sessions, so
 * their batch starts on the whole campaign instead of finding out on the working set. Only a
 * shortcut: any other command that needs history is detected (history-window.server.ts).
 */
/** Whether a working read's sealed ledger pages already hold any of `ids` (history on demand). */
async function ledgerIdsTaken(room: CloudRoom, ids: string[]) {
  const pages = roomPages(room).get("ledger") ?? [];
  const db = database();
  if (!pages.length || !db) return false;
  return roomHistoryIdsTaken(db, room.code, pages.map((page) => page.hash), ids);
}
/** Diagnostics for tests: the latest batches (at most 50) that needed history after starting on the working set. */
export const historyEngineStats: {
  fallbacks: { kinds: string[]; reason: string }[];
  /** Batches that ran on the selected archived sessions only (loaded of archived). */
  selections: { kinds: string[]; loaded: number; archived: number }[];
} = { fallbacks: [], selections: [] };
let archiveSelections = true;
/** Test-only: plan archive selections and favour digests (true) or always load every archived session (false). */
export function setArchiveSelectionForTests(on: boolean) {
  archiveSelections = on;
}

/**
 * The archived sessions (report IDs) a batch can read, from their lookup keys (archive-keys.mjs),
 * or null when every session must be loaded: a command other than Undo of a ledger line or a quest
 * reward link, or a session that is not completely indexed. Every session left out holds none of
 * the lines, reversals, voids, receipts or resolutions these commands look for.
 */
async function archiveSelection(room: CloudRoom, commands: { kind: string }[]): Promise<Set<string> | null> {
  const db = database();
  if (!db || !archiveSelections) return null;
  const keys: string[] = [];
  for (const command of commands) {
    const c = command as { kind: string; target?: { kind: string; id: string }; link?: { kind: string; id: string } };
    if (c.kind === "ledger-void" && c.target?.kind === "ledger") keys.push("id:" + c.target.id, "rev:" + c.target.id, "void");
    else if (c.kind === "quest-link-reward" && c.link)
      keys.push((c.link.kind === "ledger" ? "id:" : c.link.kind === "encounter-award" ? "award:" : "loot:") + c.link.id);
    else return null;
  }
  const deferred = (room.table.journal?.reports ?? []).filter((r) => isDeferredSnapshot(r.snapshot));
  if (!deferred.length) return null;
  const reference = (r: { snapshot: string }) => r.snapshot.slice(DEFERRED_REPORT_PREFIX.length);
  const { archiveReferencesWith } = await import("../../../cloudflare/archive-keys.mjs");
  const hit = await archiveReferencesWith(db, room.code, deferred.map(reference), keys);
  if (!hit) return null;
  return new Set(deferred.filter((r) => hit.has(reference(r))).map((r) => r.id));
}
/**
 * An Undo of a line linked to a market receipt reads every leg of the trade by receipt, which the
 * keys do not plan for: such a batch loads every session. (Found in the current ledger, its pages
 * or a selected session; a line in none of them is not in the campaign, as the full run finds.)
 */
function selectionSafe(room: CloudRoom, commands: { kind: string }[]): boolean {
  for (const command of commands) {
    const c = command as { kind: string; target?: { kind: string; id: string } };
    if (c.kind !== "ledger-void") continue;
    const lines = [...room.table.ledger];
    for (const report of room.table.journal?.reports ?? [])
      if (!isDeferredSnapshot(report.snapshot))
        try {
          lines.push(...((JSON.parse(report.snapshot) as Partial<CloudTable>).ledger ?? []));
        } catch {
          // Unreadable: the engine skips it, as on the whole campaign.
        }
    for (const line of lines)
      if (line.id === c.target!.id && (line.trade || receiptForLine(room.table, line))) return false;
  }
  return true;
}
/** Whether every command of the batch that reads archived sessions is "favour whoever is behind". */
function favourOnly(commands: { kind: string; changes?: { store: string; id: string }[] }[]): boolean {
  const reading = commands.filter((c) => historyNeedsSessions([c]));
  return reading.length > 0 && reading.every((c) => c.kind === "loot-resolve" && !!(c as { favour?: unknown }).favour);
}
/**
 * The fairness digest of every deferred archived session, by stored reference: each session read on
 * its own (as a whole read restores it) and released before the next, so memory holds one session
 * and the small digests, not the campaign.
 */
async function archivedDigests(room: CloudRoom): Promise<Map<string, ArchivedFairnessDigest>> {
  const digests = new Map<string, ArchivedFairnessDigest>();
  for (const report of room.table.journal?.reports ?? []) {
    if (!isDeferredSnapshot(report.snapshot)) continue;
    const reference = report.snapshot.slice(DEFERRED_REPORT_PREFIX.length);
    if (digests.has(reference)) continue;
    const [read] = await hydrateDeferredReports(room.code, [report]);
    digests.set(reference, fairnessDigestOfSnapshot(read!.snapshot));
  }
  return digests;
}
/** The snapshot an irrelevant archived session is read as in a selected run: no lines or events. */
const IRRELEVANT_ARCHIVE = JSON.stringify(emptyCloudTable());
/**
 * The room to run a selected batch on: every archived session not selected (still deferred) reads
 * as an empty archive, which is exactly what it is to these commands. Returns the stand-ins' report
 * IDs and their deferred markers, so they are put back (`restoreArchives`) before anything is kept.
 */
function stubArchives(room: CloudRoom, selection: Set<string>): { room: CloudRoom; stubbed: Map<string, string> } | null {
  const reports = room.table.journal?.reports ?? [];
  const ids = new Set<string>();
  for (const report of reports) {
    if (ids.has(report.id)) return null; // duplicate report IDs: no selection
    ids.add(report.id);
  }
  const stubbed = new Map<string, string>();
  const next = reports.map((report) => {
    if (!isDeferredSnapshot(report.snapshot) || selection.has(report.id)) return report;
    stubbed.set(report.id, report.snapshot);
    return { ...report, snapshot: IRRELEVANT_ARCHIVE };
  });
  if (!stubbed.size) return { room, stubbed };
  return {
    room: keepStoredBody(room, { ...room, table: { ...room.table, journal: { ...room.table.journal!, reports: next } } }),
    stubbed,
  };
}
/**
 * The batch's result with every stand-in archived session back as its deferred marker. Anything
 * else about those sessions changed, added or removed means the batch was not what the selection
 * planned for: it then runs again on every session.
 */
function restoreArchives(table: CloudTable, stubbed: Map<string, string>): CloudTable {
  if (!stubbed.size) return table;
  let seen = 0;
  const reports = (table.journal?.reports ?? []).map((report) => {
    const marker = stubbed.get(report.id);
    if (marker === undefined) {
      if (report.snapshot === IRRELEVANT_ARCHIVE) throw new HistoryNeeded("selection");
      return report;
    }
    seen++;
    if (report.snapshot !== IRRELEVANT_ARCHIVE) throw new HistoryNeeded("selection");
    return { ...report, snapshot: marker };
  });
  if (seen !== stubbed.size) throw new HistoryNeeded("selection");
  return { ...table, journal: { ...table.journal!, reports } };
}
/** Indexes archived sessions a batch read in full (archive-keys.mjs `backfillArchiveKeys`). */
async function indexReadArchives(working: CloudRoom, whole: CloudRoom) {
  const db = database();
  if (!db) return;
  const markers = new Map((working.table.journal?.reports ?? []).filter((r) => isDeferredSnapshot(r.snapshot)).map((r) => [r.id, r.snapshot.slice(DEFERRED_REPORT_PREFIX.length)]));
  const entries = (whole.table.journal?.reports ?? [])
    .filter((r) => markers.has(r.id) && !isDeferredSnapshot(r.snapshot))
    .map((r) => ({ reference: markers.get(r.id)!, text: r.snapshot }));
  const { backfillArchiveKeys } = await import("../../../cloudflare/archive-keys.mjs");
  await backfillArchiveKeys(db, working.code, entries);
}
const PAGE_KINDS = new Set(["ledger-void", "session", "downtime-apply"]);
function historyNeedsPages(commands: { kind: string }[]) {
  return commands.some((c) => PAGE_KINDS.has(c.kind));
}
function historyNeedsSessions(commands: { kind: string; changes?: { store: string; id: string }[] }[]) {
  return commands.some(
    (c) =>
      c.kind === "ledger-void" ||
      (c.kind === "loot-resolve" && "favour" in c && !!(c as { favour?: unknown }).favour) ||
      c.kind === "quest-link-reward" ||
      (c.kind === "patch" &&
        (c.changes ?? []).some((change) => change.store === "journal" && (change.id === "journal" || change.id.startsWith('journal:["reports"')))),
  );
}

/**
 * History on demand (tabletop protocol 12; history-pages.ts): older ledger or chat lines from the
 * cursor the view or a previous call gave, or one archived session, for this seat only. Authorized
 * exactly like a room read (open room, seat token); projected by the view's own rules
 * (`historyProjector`, `projectArchivedReport`); pages and sessions are read from this room only.
 */
export async function readRoomHistory(input: {
  code: string;
  token: string;
  tabletopProtocol?: number;
  list?: unknown;
  before?: unknown;
  report?: unknown;
  held?: unknown;
  bulk?: unknown;
}) {
  if (!historyClient(input.tabletopProtocol)) throw Error("Reload Lootsplitter to open earlier history.");
  const room = await must(input.code, { working: true });
  const seat = room.seats.find((s) => s.token === input.token);
  if (!seat) throw Error("This browser is not seated at that table.");
  return readHistory(room, seat, await historyProjector(room.table, seat, room.code), input);
}

/** NPC barter quote for one seat. Players get the public quote only: no valuation or rules. */
export async function npcBarterQuote(input: {
  code: string;
  token: string;
  [key: string]: unknown;
}): Promise<import("./npc-barter.ts").PublicBarterQuote | import("./npc-barter.ts").BarterQuote> {
  const { quoteNpcBarter, publicQuote } = await import("./npc-barter.ts");
  const { barterSideSchema } = await import("./npc-barter-schema.ts");
  const { z } = await import("zod");
  const offer = z
    .object({
      npcId: z.string().min(1).max(150),
      purseId: z.string().min(1).max(150),
      give: barterSideSchema,
      ask: barterSideSchema,
    })
    .parse({ npcId: input.npcId, purseId: input.purseId, give: input.give, ask: input.ask });
  const room = await must(input.code),
    seat = room.seats.find((s) => s.token === input.token);
  if (!seat) throw new Error("This session is no longer assigned.");
  if (seat.role !== "dm" && !seat.purseIds.includes(offer.purseId))
    throw Error("Only this character's player or the DM can see these odds.");
  const quote = quoteNpcBarter(room.table, seat, offer);
  return seat.role === "dm" ? quote : publicQuote(quote);
}

export async function manageRoom(input: {
  code: string;
  token: string;
  action: "release" | "leave" | "kick" | "ban" | "invite" | "permission" | "start" | "discard";
  seatId: string;
  allowParty?: boolean;
}): Promise<RoomView> {
  return retryRoomWrite(async () => {
    const room = await must(input.code),
      caller = room.seats.find((s) => s.token === input.token);
    if (!caller) throw new Error("Session not found.");
    if (input.action !== "discard" && input.action !== "leave" && caller.role !== "dm")
      throw new Error("Only the DM can manage participants.");
    const target =
      room.seats.find((s) => s.id === input.seatId) ||
      (input.action === "invite" ? room.departed?.find((s) => s.id === input.seatId) : undefined);
    if (!target) throw new Error("Participant not found.");
    if (input.action === "leave" && (caller.role !== "player" || target.id !== caller.id))
      throw Error("Only players can leave their own seat. The DM must close the room.");
    if (input.action === "discard" && caller.role !== "dm" && target.id !== caller.id)
      throw new Error("Only your own pending changes can be discarded.");
    const next = structuredClone(room);
    next.revision++;
    if (["release", "leave", "kick", "ban"].includes(input.action)) {
      if (target.role === "dm") throw new Error("The DM cannot be removed.");
      if (next.drafts?.[target.id]?.length)
        throw new Error(
          "This player has pending changes. Export or discard them before releasing the character.",
        );
      const current = room.seats[room.turn]?.id;
      const db = database();
      const member = db
        ? await db
            .prepare("SELECT user_id FROM library_members WHERE code=? AND seat_id=? AND token=?")
            .bind(room.code, target.id, target.token)
            .first<{ user_id: string }>()
        : null;
      // Forget removes a library listing, not the canonical account identity of
      // an assigned seat. Keep campaign restrictions attached to that identity.
      const userId = target.userId || member?.user_id;
      const finalStatus =
        input.action === "release"
          ? "dismissed"
          : input.action === "leave"
            ? "left"
            : input.action === "kick"
              ? "kicked"
              : "banned";
      next.departed = [
        ...(next.departed || []).filter((s) => s.id !== target.id),
        { ...target, status: finalStatus as "left" | "dismissed" | "kicked" | "banned", userId },
      ];
      if (userId && (input.action === "kick" || input.action === "ban"))
        (next.blockedUsers ??= {})[userId] = input.action === "ban" ? "banned" : "kicked";
      // B4 (owner decision 2026-11-11): a kick or ban replaces the invitation link, so the removed
      // person cannot come back signed out as another character with the link they had. Seated
      // players keep their seats and play session; the DM's view carries the new link at once.
      // A guest-opened room (no session) gets its first invitation session here.
      if (input.action === "kick" || input.action === "ban")
        next.invitationSession = crypto.randomUUID();
      const { applyCommand } = await import("./commands.ts");
      for (const p of next.table.purses.filter(
        (p) => target.purseIds.includes(p.id) && p.editingAllowed,
      ))
        next.table = applyCommand(
          next.table,
          caller.role === "dm" ? caller : room.seats.find((s) => s.role === "dm")!,
          { id: crypto.randomUUID(), kind: "character-editing", purseId: p.id, allowed: false },
        );
      if (next.drafts) delete next.drafts[target.id];
      next.seats = next.seats.filter((s) => s.id !== target.id);
      next.turn = Math.max(
        0,
        next.seats.findIndex((s) => s.id === current),
      );
    } else if (input.action === "invite") {
      if (target.role !== "player" || (target as { status?: string }).status === "banned")
        throw Error("Banned participants cannot be invited.");
      for (const id of target.purseIds.filter((id) =>
        room.table.purses.some((p) => p.id === id && p.kind === "character"),
      ))
        (next.invitations ??= {})[id] = crypto.randomUUID();
    } else if (input.action === "permission") {
      if (target.role === "dm") throw new Error("The DM already controls all accounts.");
      if (next.drafts?.[target.id]?.length)
        throw new Error(
          "Submit or discard this player’s pending changes before changing permissions.",
        );
      const parties = new Set(room.table.purses.filter((p) => p.kind === "party").map((p) => p.id));
      next.seats = next.seats.map((s) =>
        s.id === target.id
          ? {
              ...s,
              purseIds: [
                ...s.purseIds.filter((id) => !parties.has(id)),
                ...(input.allowParty ? [...parties] : []),
              ],
            }
          : s,
      );
    } else if (input.action === "start") {
      if (Object.values(room.drafts ?? {}).some((c) => c.length))
        throw new Error("Submit or discard pending changes before changing the turn.");
      next.turn = next.seats.findIndex((s) => s.id === target.id);
    } else {
      if (next.drafts) delete next.drafts[target.id];
    }
    await updateRoom(next, room.revision);
    return view(next, next.seats.find((s) => s.id === caller.id) ?? caller, room);
  });
}

/**
 * The bound encounter's turn for the movement check (map tokens PR 2): its status and the
 * tracker's active combatant. "unavailable" when there is no encounter store or the read fails,
 * so a player's move during combat is refused rather than let through.
 */
async function readMapCombatTurn(code: string, encounterId: string) {
  const db = database();
  if (!db) return "unavailable" as const;
  try {
    const row = await db
      .prepare(
        "SELECT status, json_extract(body,'$.activeId') AS active FROM dm_encounters WHERE id=? AND code=?",
      )
      .bind(encounterId, code)
      .first<{ status: string; active: unknown }>();
    if (!row) return "unavailable" as const;
    return {
      encounterId,
      status: row.status,
      activeId: typeof row.active === "string" ? row.active : null,
    };
  } catch {
    return "unavailable" as const;
  }
}
/**
 * The seat's projected combat map and the bound encounter's row, or null when this seat may not
 * see combat on `mapId` (map controls PR 6; audit 2026-10-28 F8). Gates: seated; an active
 * binding on this map; players only while the DM shows combat on this scene. Seats, binding,
 * scene and encounter come from one statement (`readCombatView`), so they are always consistent
 * with each other; map rasters and archived reports are not read.
 */
async function combatView(input: {code:string;token:string;mapId:string}) {
  const code=input.code.trim().toUpperCase(), read=await readCombatView(code);
  if(!read)throw new Error("No table uses that code.");
  const {room,encounter}=read;
  if(room.closed)throw new Error("This room is closed.");
  const seat=room.seats.find(s=>s.token===input.token), binding=room.table.journal?.world?.combat;
  if(!seat)throw Error("This browser is not seated at that table.");
  if(!binding || binding.phase!=="active" || binding.mapId!==input.mapId) return null;
  if(!database() || !encounter)return null;
  if(seat.role!=="dm" && (!binding.showPlayers || room.table.journal?.world?.tabletop?.presentation?.id!==binding.id))return null;
  const projected=projectRecord({ ...room.table, journal: { ...room.table.journal!, reports: [] } },seat),map=projected.journal?.world?.maps.find(m=>m.id===input.mapId);
  if(!map)return null;
  return {seat,map,encounterId:binding.encounterId,row:{status:encounter.status,body:JSON.parse(encounter.body)}};
}
/** The initiative panel for a seat: `projectMapCombatOrder` on the seat's projected map. */
export async function mapCombatOrder(input: {code:string;token:string;mapId:string}) {
  const view=await combatView(input);
  if(!view)return null;
  const {projectMapCombatOrder}=await import("./map-combat.ts");
  return projectMapCombatOrder(view.map,view.encounterId,view.row,view.seat.role==="dm"?[]:view.seat.purseIds);
}
/** Read-only, freshly authorized combat presentation (HUD) for the map being viewed. */
export async function mapCombatPresentation(input: {code:string;token:string;mapId:string}) {
  const view=await combatView(input);
  if(!view)return null;
  const {projectMapCombat}=await import("./map-combat.ts");
  return projectMapCombat(view.map,view.encounterId,view.row);
}
