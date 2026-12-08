/**
 * Quest log engine (docs/QUESTS.md). One implementation serves the shared room (commands.ts)
 * and, through executeLocalCommand, the device. Every command is DM only, checks the quest's
 * revision and writes one DM-only Activity event. Quests never move coins or items.
 *
 * Renown rewards (factions PR C; owner decision 2026-11-05 22:35 ET): a quest may carry
 * `renownRewards` (faction, change, the party or named characters) and a `giverFactionId`, set by
 * `quest-renown` until the quest is completed. Completing it applies them automatically in the
 * same `quest-close` command, all or nothing, through the factions engine (so a gain earns Favor
 * and each character gets the normal renown history line, the quest named as the reason).
 * Reopening never undoes them and completing again never repeats them (`renownAppliedAt`), as
 * with other quest rewards. A quest without them leaves renown to the DM (the screen offers it).
 *
 * Players receive a projection (`projectQuests`, called from `projectRecord`, which also covers
 * archived session reports): only quests revealed to them, without DM notes, hidden objectives,
 * DM-only chronicle lines, revision internals, links to NPCs they cannot read, places of hidden
 * groups they are not in, map pins they cannot see, or receipts they could not already read.
 */
import type { CloudSeat, CloudTable } from "./cloud.ts";
import { characterVisible, inParty, seatInParty } from "./character-position.ts";
import { isNpc } from "./coin-split.ts";
import { readFinance } from "./finance.ts";
import { formatCopper } from "./money.ts";
import { readMarketLocations } from "./shop-locations.ts";
import { mapAccessible, mapPointVisibleTo } from "./tabletop.ts";
import type { Purse } from "./types.ts";
import { applyFactionCommand, factionCharacter, factionParty, readFactions, type Faction } from "./factions.ts";
import {
  MAX_QUEST_LOG,
  MAX_QUEST_REWARD_LINKS,
  MAX_QUESTS,
  QUEST_TEXT_BEFORE_38,
  shortenQuestText,
  readQuests,
  type Quest,
  type QuestAudience,
  type QuestCommand,
  type QuestDraft,
  type QuestLogEntry,
  type QuestRenownReward,
  type QuestRewardLink,
  type Quests,
} from "./quests-schema.ts";

type Seat = Pick<CloudSeat, "role" | "purseIds">;
type Journal = NonNullable<CloudTable["journal"]>;

export const STALE_QUEST = "Quest changed on another device. Nothing was saved.";
const FULL_LOG = `This quest has ${MAX_QUEST_LOG} chronicle entries. Close it and start a follow-up quest.`;

export function questsOf(t: Pick<CloudTable, "journal">): Quest[] {
  return readQuests((t.journal as { quests?: unknown } | undefined)?.quests).quests;
}

/** A player character a quest can be addressed to (not an NPC, not a fund). */
export function questCharacter(t: Pick<CloudTable, "purses" | "journal">, p: Purse | undefined) {
  return !!p && p.kind === "character" && p.control !== "npc" && !isNpc(t, p);
}
/**
 * A party quest reaches every party player character: those travelling with the party and those
 * who walked off (knowledge is not lost by leaving), but not characters the DM made non-party.
 */
function partyMember(t: Pick<CloudTable, "purses" | "journal">, p: Purse) {
  return questCharacter(t, p) && characterVisible(t, p) && (inParty(t, p) || !p.nonParty);
}

/**
 * The characters a quest reaches: party members for a party quest (and for a draft, as a preview
 * of a party reveal), or the listed visible characters.
 */
export function questAudienceCharacters(t: Pick<CloudTable, "purses" | "journal">, quest: Pick<Quest, "audience">): Purse[] {
  if (quest.audience.kind === "characters") {
    const listed = new Set(quest.audience.purseIds);
    return t.purses.filter((p) => listed.has(p.id) && questCharacter(t, p) && characterVisible(t, p));
  }
  return t.purses.filter((p) => partyMember(t, p));
}
/** True when this seat may read the quest. The DM always can. */
export function questReadable(table: Pick<CloudTable, "purses" | "journal">, quest: Pick<Quest, "audience">, seat: Seat) {
  if (seat.role === "dm") return true;
  const mine = table.purses.filter((p) => seat.purseIds.includes(p.id) && characterVisible(table, p));
  if (quest.audience.kind === "party") return mine.some((p) => partyMember(table, p));
  if (quest.audience.kind === "characters") {
    const listed = new Set(quest.audience.purseIds);
    return mine.some((p) => listed.has(p.id) && questCharacter(table, p));
  }
  return false;
}

/** The active session and campaign day, stamped on every chronicle line and objective change. */
function stamp(journal: Journal): { sessionId?: string; day?: number } {
  const session = [...(journal.sessions ?? [])].reverse().find((s) => !s.endedAt);
  const day = journal.finance ? readFinance(journal.finance).day : undefined;
  return {
    ...(session ? { sessionId: session.id } : {}),
    ...(typeof day === "number" ? { day } : {}),
  };
}

export type ReceiptLine = { purseId: string; copper: number; summary: string };
/** Where a reward receipt lives in this campaign (current records, then archived sessions). */
export function findReceipt(
  t: Pick<CloudTable, "ledger" | "journal">,
  link: Pick<QuestRewardLink, "kind" | "id">,
): ReceiptLine[] | null {
  const tables: { ledger: CloudTable["ledger"]; events: Journal["events"] }[] = [
    { ledger: t.ledger, events: t.journal?.events ?? [] },
  ];
  for (const report of t.journal?.reports ?? []) {
    try {
      const raw = JSON.parse(report.snapshot) as Partial<CloudTable>;
      tables.push({ ledger: raw.ledger ?? [], events: raw.journal?.events ?? [] });
    } catch {
      // An unreadable archive cannot hold a linkable receipt; the others are still searched.
    }
  }
  const line = (l: CloudTable["ledger"][number]): ReceiptLine => ({ purseId: l.purseId, copper: l.copper, summary: l.summary });
  for (const { ledger, events } of tables) {
    if (link.kind === "ledger") {
      const found = ledger.find((l) => l.id === link.id);
      if (found) return [line(found)];
    } else if (link.kind === "encounter-award") {
      const lines = ledger.filter((l) => l.award?.receiptId === link.id);
      if (lines.length) return lines.map(line);
    } else {
      const event = events.find((e) => e.lootResolution?.id === link.id);
      if (event)
        return event.lootResolution!.lots.flatMap((l) =>
          l.awards.map((a) => ({ purseId: a.purseId, copper: 0, summary: "Treasure-pool resolution" })),
        );
    }
  }
  return null;
}
/**
 * A receipt's label from the given lines only: the DM's stored label uses every line; a player's
 * is rebuilt at projection from the lines that seat can read, so no other purse's amount leaks.
 */
function receiptLabel(kind: QuestRewardLink["kind"], lines: ReceiptLine[]): string {
  if (kind === "loot-resolution") return "Treasure-pool resolution";
  const words =
    kind === "ledger"
      ? lines[0]!.summary.slice(0, 120)
      : (lines[0]!.summary.replace(/:.*$/, "") || "Encounter award").slice(0, 120);
  const copper =
    kind === "ledger" ? Math.abs(lines[0]!.copper) : lines.reduce((n, l) => n + Math.max(0, l.copper), 0);
  return copper ? `${words} · ${formatCopper(copper)}` : words;
}

/**
 * Apps on protocols 0-37 read long quest texts shortened (tabletop-protocol.ts). When such an app
 * saves a text exactly as it was shortened, the stored full text stays (the draft is mutated).
 */
function keepFullText(quest: Quest, draft: QuestDraft) {
  const old = QUEST_TEXT_BEFORE_38;
  const same = (full: string | undefined, sent: string | undefined, max: number) =>
    !!full && full.length > max && sent === shortenQuestText(full, max);
  if (same(quest.rewardText, draft.rewardText, old.reward)) draft.rewardText = quest.rewardText;
  if (same(quest.dmNotes, draft.dmNotes, old.dmNotes)) draft.dmNotes = quest.dmNotes;
  for (const o of draft.objectives) {
    const stored = quest.objectives.find((x) => x.id === o.id);
    if (stored && same(stored.text, o.text, old.objective)) o.text = stored.text;
  }
}

/** Referenced records must exist when the DM saves; later deletions are skipped when shown. */
function assertDraft(t: CloudTable, draft: QuestDraft, questId: string) {
  // Connections may name a quest saved later in the same import, so only their shape is checked
  // here; links to quests that don't exist are not shown (quest-view.ts `questConnections`).
  const after = (draft.after ?? []).map((a) => a.questId);
  if (after.includes(questId)) throw Error("A quest can't come after itself.");
  if (new Set(after).size !== after.length) throw Error("Each connected quest can be linked once.");
  const world = t.journal?.world;
  if (draft.giverNpcId && !world?.npcs.some((n) => n.id === draft.giverNpcId))
    throw Error("Choose an existing NPC as the quest giver.");
  const others = draft.otherGiverNpcIds ?? [];
  if (others.some((id) => !world?.npcs.some((n) => n.id === id)))
    throw Error("Choose existing NPCs as the other quest givers.");
  if (new Set(others).size !== others.length || (draft.giverNpcId && others.includes(draft.giverNpcId)))
    throw Error("Each quest giver can be named once.");
  const locations = new Set(readMarketLocations(t.journal?.market).locations.map((l) => l.id));
  const places = [...draft.locationIds, ...draft.objectives.flatMap((o) => (o.locationId ? [o.locationId] : []))];
  if (places.some((id) => !locations.has(id))) throw Error("Choose existing locations for this quest.");
  if (new Set(draft.locationIds).size !== draft.locationIds.length)
    throw Error("Each location can be linked once.");
  const maps = world?.maps ?? [];
  const pin = (m: { mapId: string; markerId: string }) => {
    const map = maps.find((x) => x.id === m.mapId);
    return (
      !!map &&
      (map.markers.some((x) => x.id === m.markerId) ||
        (map.connected?.placements ?? []).some((x) => x.id === m.markerId))
    );
  };
  const markers = [...draft.markers, ...draft.objectives.flatMap((o) => (o.marker ? [o.marker] : []))];
  if (markers.some((m) => !pin(m))) throw Error("Choose existing map pins for this quest.");
  const objectiveIds = new Set(draft.objectives.map((o) => o.id));
  if (objectiveIds.size !== draft.objectives.length) throw Error("Each objective needs its own ID.");
  const areaIds = new Set(draft.areas.map((a) => a.id));
  if (areaIds.size !== draft.areas.length) throw Error("Each radius marker needs its own ID.");
  for (const area of draft.areas) {
    if (!maps.some((m) => m.id === area.mapId)) throw Error("Choose an existing map for each radius marker.");
    if (area.objectiveId && !objectiveIds.has(area.objectiveId))
      throw Error("A radius marker belongs to an objective that is not in this quest.");
  }
}

/**
 * Existing chat notes for the players who can read the quest: one private DM message per
 * character. A party quest is not posted to party chat, which every seat (including seats whose
 * characters are hidden or not in the party) can read.
 */
function notify(
  t: CloudTable,
  quest: Quest,
  cmdId: string,
  at: number,
  text: string,
) {
  const line = `Quest · ${quest.title}: ${text}`.slice(0, 500);
  const recipients =
    quest.audience.kind === "party"
      ? t.purses.filter((p) => partyMember(t, p)).map((p) => p.id)
      : quest.audience.kind === "characters"
        ? quest.audience.purseIds.filter((id) => {
            const p = t.purses.find((x) => x.id === id);
            return !!p && characterVisible(t, p);
          })
        : [];
  for (const purseId of recipients)
    t.notes.push({ id: `${cmdId}-quest-note-${purseId}`, at, from: "dm", to: "dm", purseId, text: line });
}

function audienceText(t: CloudTable, audience: QuestAudience) {
  if (audience.kind === "none") return "nobody (draft)";
  if (audience.kind === "party") return "the party";
  return audience.purseIds.map((id) => t.purses.find((p) => p.id === id)?.name ?? "a character").join(", ");
}

function safeFactions(t: Pick<CloudTable, "journal">): Faction[] {
  try {
    return readFactions((t.journal as { factions?: unknown } | undefined)?.factions);
  } catch {
    return [];
  }
}
/** The characters a renown reward reaches now: the party's current characters, or the named ones. */
export function questRenownCharacters(t: Pick<CloudTable, "purses" | "journal">, reward: Pick<QuestRenownReward, "target">): Purse[] {
  if (reward.target.kind === "party") return factionParty(t);
  const named = new Set(reward.target.purseIds);
  return t.purses.filter((p) => named.has(p.id) && factionCharacter(t, p));
}
function assertRenownRewards(t: CloudTable, giverFactionId: string | null, rewards: QuestRenownReward[]) {
  const factions = safeFactions(t);
  const live = (id: string) => factions.some((f) => f.id === id && !f.deleted);
  if (giverFactionId && !live(giverFactionId)) throw Error("Choose an existing faction as the quest giver.");
  for (const r of rewards) {
    if (!live(r.factionId)) throw Error("Choose existing factions for the renown rewards.");
    if (r.target.kind === "characters") {
      if (new Set(r.target.purseIds).size !== r.target.purseIds.length) throw Error("Each character can be listed once.");
      for (const id of r.target.purseIds)
        if (!factionCharacter(t, t.purses.find((p) => p.id === id))) throw Error("Choose player characters for renown rewards.");
    }
  }
}
/**
 * Completion: every configured reward through `applyFactionCommand` (the same rules and history as
 * a DM's renown change). Any refusal refuses the whole quest-close; a reward whose faction was
 * deleted since, or that reaches nobody now, is skipped with a DM-only note.
 */
function applyRenownRewards(t: CloudTable, seat: CloudSeat, quest: Quest, cmdId: string, at: number, note: (text: string) => void): number[] {
  const journal = t.journal!;
  const skipped: number[] = [];
  (quest.renownRewards ?? []).forEach((reward, i) => {
    const faction = safeFactions(t).find((f) => f.id === reward.factionId);
    const characters = questRenownCharacters(t, reward);
    if (!faction || faction.deleted || !characters.length) {
      skipped.push(i);
      note(`Quest renown reward skipped (${!faction || faction.deleted ? "its faction was deleted" : "it reaches nobody now"}): ${quest.title}`);
      return;
    }
    // Each rewarded character's player reads the line, so the quest is named only when all of
    // them can read the quest (privacy review: a secret quest's title never reaches the others).
    const readable = characters.every((p) => questReadable(t, quest, { role: "player", purseIds: [p.id] }));
    const reason = readable ? `Quest: ${quest.title}`.slice(0, 200) : "Quest reward";
    if (!readable) note(`Quest renown reward applied as "Quest reward" (not every rewarded character knows the quest): ${quest.title}`);
    const id = `${cmdId}-renown-${i}`;
    applyFactionCommand(
      t,
      seat,
      { id, kind: "faction-renown", factionId: faction.id, characters: characters.map((p) => ({ characterId: p.id, delta: reward.delta })), reason },
      (summary, options) =>
        journal.events.push({
          id: `${id}-event-${journal.events.length}`,
          at,
          summary,
          kind: "management",
          ...(options.purseId ? { purseId: options.purseId } : {}),
          ...(options.dmOnly ? { dmOnly: true } : {}),
          ...(options.factionId ? { factionId: options.factionId } : {}),
        }),
    );
  });
  return skipped;
}

export function applyQuestCommand(t: CloudTable, seat: CloudSeat, cmd: QuestCommand, at: number) {
  if (seat.role !== "dm") throw Error("Only the DM can change quests.");
  const journal = t.journal!;
  const state: Quests = readQuests((journal as { quests?: unknown }).quests);
  const save = () => ((journal as { quests?: Quests }).quests = state);
  const activity = (summary: string) =>
    journal.events.push({
      id: `${cmd.id}-event-${journal.events.length}`,
      at,
      summary: summary.slice(0, 500),
      kind: "management",
      dmOnly: true,
    });
  const when = stamp(journal);
  const addLog = (quest: Quest, entry: Omit<QuestLogEntry, "id" | "at" | "sessionId" | "day">, suffix = "") => {
    if (quest.log.length >= MAX_QUEST_LOG) throw Error(FULL_LOG);
    quest.log.push({ id: `${cmd.id}${suffix}`, at, ...when, ...entry });
  };
  const revealed = (quest: Quest) => quest.audience.kind !== "none";

  if (cmd.kind === "quest-save") {
    assertDraft(t, cmd.quest, cmd.questId ?? cmd.id);
    const draft = cmd.quest;
    if (cmd.questId === null) {
      if (cmd.revision !== null) throw Error(STALE_QUEST);
      if (state.quests.some((q) => q.id === cmd.id)) throw Error("This quest already exists.");
      if (state.quests.length >= MAX_QUESTS)
        throw Error(`This campaign has ${MAX_QUESTS} quests. Archive is kept; nothing was saved.`);
      state.quests.push({
        id: cmd.id,
        title: draft.title,
        ...(draft.main ? { main: true } : {}),
        status: "active",
        audience: { kind: "none" },
        summary: draft.summary,
        ...(draft.category ? { category: draft.category } : {}),
        ...(draft.arc ? { arc: draft.arc } : {}),
        ...(draft.after?.length ? { after: draft.after } : {}),
        ...(draft.giverNpcId ? { giverNpcId: draft.giverNpcId } : {}),
        ...(draft.otherGiverNpcIds?.length ? { otherGiverNpcIds: draft.otherGiverNpcIds } : {}),
        locationIds: draft.locationIds,
        markers: draft.markers,
        areas: draft.areas,
        objectives: draft.objectives.map((o) => ({ ...o, state: "open" as const })),
        ...(draft.rewardText ? { rewardText: draft.rewardText } : {}),
        rewardLinks: [],
        log: [],
        ...(draft.dmNotes ? { dmNotes: draft.dmNotes } : {}),
        createdAt: at,
        updatedAt: at,
        editedAt: at,
        revision: 0,
      });
      save();
      activity(`Quest drafted: ${draft.title}`);
      return;
    }
    const quest = state.quests.find((q) => q.id === cmd.questId);
    if (!quest || quest.revision !== cmd.revision) throw Error(STALE_QUEST);
    keepFullText(quest, draft);
    const before = new Map(quest.objectives.map((o) => [o.id, o]));
    const known = (o: { hidden?: boolean }) => revealed(quest) && !o.hidden;
    for (const old of quest.objectives)
      if (known(old) && !draft.objectives.some((o) => o.id === old.id))
        throw Error(`Players know "${old.text}". Mark it done or failed instead of removing it.`);
    let shared = draft.title !== quest.title || draft.summary !== quest.summary || !!draft.main !== !!quest.main;
    // Type and arc are shown to players who know the quest; connections only between quests they know.
    if ((draft.category !== undefined && draft.category !== (quest.category ?? "")) || (draft.arc !== undefined && draft.arc !== (quest.arc ?? "")))
      shared = true;
    const objectives = draft.objectives.map((o) => {
      const old = before.get(o.id);
      const next = {
        ...o,
        state: old?.state ?? ("open" as const),
        ...(old?.changedAt !== undefined ? { changedAt: old.changedAt } : {}),
        ...(old?.sessionId ? { sessionId: old.sessionId } : {}),
      };
      if (known(next) && (!old || !known(old))) {
        // A new or newly revealed objective is news for the players who know the quest.
        addLog(quest, { text: `New objective: ${o.text}`, shared: true, kind: "objective", objectiveId: o.id }, `-objective-${o.id}`);
        shared = true;
      } else if (known(next) && old && (old.text !== o.text || !!old.optional !== !!o.optional)) shared = true;
      return next;
    });
    Object.assign(quest, {
      title: draft.title,
      summary: draft.summary,
      locationIds: draft.locationIds,
      markers: draft.markers,
      areas: draft.areas,
      objectives,
    });
    for (const [key, value] of [
      ["main", draft.main || undefined],
      ["giverNpcId", draft.giverNpcId],
      ["rewardText", draft.rewardText || undefined],
      ["dmNotes", draft.dmNotes || undefined],
    ] as const) {
      if (value === undefined) delete quest[key];
      else (quest as Record<string, unknown>)[key] = value;
    }
    // Older apps leave these out: keep what is stored. An empty value clears it.
    for (const [key, value] of [
      ["category", draft.category],
      ["arc", draft.arc],
      ["after", draft.after],
      ["otherGiverNpcIds", draft.otherGiverNpcIds],
    ] as const) {
      if (value === undefined) continue;
      if (!value.length) delete quest[key];
      else (quest as Record<string, unknown>)[key] = value;
    }
    // An older app that made a kept other giver the giver: name them once.
    if (quest.otherGiverNpcIds && quest.giverNpcId && quest.otherGiverNpcIds.includes(quest.giverNpcId)) {
      quest.otherGiverNpcIds = quest.otherGiverNpcIds.filter((id) => id !== quest.giverNpcId);
      if (!quest.otherGiverNpcIds.length) delete quest.otherGiverNpcIds;
    }
    quest.revision += 1;
    quest.editedAt = at;
    if (shared && revealed(quest)) quest.updatedAt = at;
    save();
    activity(`Quest saved: ${quest.title}`);
    return;
  }

  if (cmd.kind === "quest-delete-drafts") {
    const ids = new Set(cmd.drafts.map((d) => d.questId));
    if (ids.size !== cmd.drafts.length) throw Error("Each draft can be listed once.");
    for (const d of cmd.drafts) {
      const quest = state.quests.find((q) => q.id === d.questId);
      if (!quest || quest.revision !== d.revision) throw Error(STALE_QUEST);
      if (quest.revealedAt !== undefined || revealed(quest))
        throw Error(`Players have seen "${quest.title}". Archive it instead; its history is kept. Nothing was deleted.`);
    }
    state.quests = state.quests.filter((q) => !ids.has(q.id));
    save();
    activity(cmd.drafts.length === 1 ? "Quest draft deleted." : `${cmd.drafts.length} quest drafts deleted.`);
    return;
  }

  const quest = state.quests.find((q) => q.id === cmd.questId);
  if (!quest || quest.revision !== cmd.revision) throw Error(STALE_QUEST);
  const finish = (summary: string, shared: boolean) => {
    quest.revision += 1;
    quest.editedAt = at;
    if (shared) quest.updatedAt = at;
    save();
    activity(summary);
  };

  if (cmd.kind === "quest-reveal") {
    if (cmd.audience.kind === "characters") {
      const ids = new Set(cmd.audience.purseIds);
      if (ids.size !== cmd.audience.purseIds.length) throw Error("Each character can be listed once.");
      for (const purseId of ids)
        if (!questCharacter(t, t.purses.find((p) => p.id === purseId)))
          throw Error("Choose player characters to tell about this quest.");
    }
    const wasRevealed = revealed(quest);
    quest.audience = cmd.audience;
    const nowRevealed = revealed(quest);
    if (nowRevealed) {
      quest.revealedAt ??= at;
      addLog(quest, {
        text: cmd.text || (wasRevealed ? "More of the party learned of this quest." : "The party learned of this quest."),
        shared: true,
        kind: "revealed",
      });
      if (cmd.message) notify(t, quest, cmd.id, at, cmd.text || "New quest in your quest log.");
    }
    finish(`Quest ${nowRevealed ? "revealed" : "hidden again"}: ${quest.title} · ${audienceText(t, quest.audience)}`, nowRevealed);
    return;
  }
  if (cmd.kind === "quest-objective") {
    const objective = quest.objectives.find((o) => o.id === cmd.objectiveId);
    if (!objective) throw Error(STALE_QUEST);
    let shared = false;
    if (cmd.action === "reveal" || cmd.action === "hide") {
      const hide = cmd.action === "hide";
      if (!!objective.hidden === hide) return;
      if (hide) objective.hidden = true;
      else delete objective.hidden;
      if (!hide && revealed(quest)) {
        addLog(quest, { text: cmd.text || `New objective: ${objective.text}`, shared: true, kind: "objective", objectiveId: objective.id });
        shared = true;
      }
      finish(`Quest objective ${hide ? "hidden" : "revealed"}: ${quest.title} · ${objective.text}`, shared);
    } else {
      if (objective.state === cmd.action) return;
      objective.state = cmd.action;
      objective.changedAt = at;
      if (when.sessionId) objective.sessionId = when.sessionId;
      else delete objective.sessionId;
      shared = revealed(quest) && !objective.hidden;
      const words = cmd.action === "done" ? "Done" : cmd.action === "failed" ? "Failed" : "Reopened";
      // A hidden objective's progress stays a DM-only line until the objective is revealed.
      addLog(quest, { text: cmd.text || `${words}: ${objective.text}`, shared, kind: "objective", objectiveId: objective.id });
      finish(`Quest objective ${words.toLowerCase()}: ${quest.title} · ${objective.text}`, shared);
    }
    if (shared && cmd.message) notify(t, quest, cmd.id, at, cmd.text || objective.text);
    return;
  }
  if (cmd.kind === "quest-log") {
    addLog(quest, { text: cmd.text, shared: cmd.shared, kind: "entry" });
    const shared = cmd.shared && revealed(quest);
    if (shared && cmd.message) notify(t, quest, cmd.id, at, cmd.text);
    finish(`Quest chronicle ${cmd.shared ? "entry" : "DM note"}: ${quest.title}`, shared);
    return;
  }
  if (cmd.kind === "quest-close") {
    if (quest.status === cmd.status) return;
    quest.status = cmd.status;
    if (cmd.status === "active") delete quest.closedAt;
    else quest.closedAt = at;
    const words = cmd.status === "completed" ? "Completed" : cmd.status === "failed" ? "Failed" : "Reopened";
    addLog(quest, { text: cmd.text || `${words}.`, shared: true, kind: "status" });
    // Renown rewards: applied once, on the first completion, in this same command.
    if (cmd.status === "completed" && quest.renownRewards?.length && quest.renownAppliedAt === undefined) {
      const skipped = applyRenownRewards(t, seat, quest, cmd.id, at, activity);
      quest.renownAppliedAt = at;
      if (skipped.length) quest.renownSkipped = skipped;
    }
    const shared = revealed(quest);
    if (shared && cmd.message) notify(t, quest, cmd.id, at, cmd.text || words);
    finish(`Quest ${words.toLowerCase()}: ${quest.title}`, shared);
    return;
  }
  if (cmd.kind === "quest-link-reward") {
    const same = (l: QuestRewardLink) => l.kind === cmd.link.kind && l.id === cmd.link.id;
    if (cmd.remove) {
      if (!quest.rewardLinks.some(same)) return;
      quest.rewardLinks = quest.rewardLinks.filter((l) => !same(l));
      finish(`Quest reward link removed: ${quest.title}`, false);
      return;
    }
    if (quest.rewardLinks.some(same)) return;
    if (quest.rewardLinks.length >= MAX_QUEST_REWARD_LINKS)
      throw Error(`A quest can link ${MAX_QUEST_REWARD_LINKS} receipts.`);
    const lines = findReceipt(t, cmd.link);
    if (!lines?.length) throw Error("That receipt is not in this campaign.");
    // The stored label is the DM's (every line); players get one rebuilt from what they can read.
    const label = receiptLabel(cmd.link.kind, lines);
    quest.rewardLinks.push({ ...cmd.link, label, at });
    // Not counted as a player-visible update: some seats cannot read the receipt at all.
    finish(`Quest reward linked: ${quest.title} · ${label}`, false);
    return;
  }
  if (cmd.kind === "quest-renown") {
    const same =
      JSON.stringify(quest.renownRewards ?? []) === JSON.stringify(cmd.rewards) && (quest.giverFactionId ?? null) === cmd.giverFactionId;
    if (same) return;
    const rewardsChanged = JSON.stringify(quest.renownRewards ?? []) !== JSON.stringify(cmd.rewards);
    if (rewardsChanged && quest.renownAppliedAt !== undefined)
      throw Error("This quest's renown rewards were applied when it was completed. Change renown on Factions instead.");
    if (rewardsChanged && quest.status === "completed")
      throw Error("This quest is completed. Change renown on Factions instead.");
    assertRenownRewards(t, cmd.giverFactionId, rewardsChanged ? cmd.rewards : []);
    if (cmd.giverFactionId) quest.giverFactionId = cmd.giverFactionId;
    else delete quest.giverFactionId;
    if (rewardsChanged) {
      if (cmd.rewards.length) quest.renownRewards = cmd.rewards;
      else delete quest.renownRewards;
    }
    // Not counted as a player-visible update: what players see depends on the factions.
    finish(`Quest renown rewards saved: ${quest.title}`, false);
    return;
  }
  if (cmd.kind === "quest-archive") {
    if (!!quest.archived === cmd.archived) return;
    if (cmd.archived) quest.archived = true;
    else delete quest.archived;
    finish(`Quest ${cmd.archived ? "archived" : "restored"}: ${quest.title}`, false);
    return;
  }
  if (cmd.kind === "quest-delete") {
    if (quest.revealedAt !== undefined || revealed(quest))
      throw Error("Players have seen this quest. Archive it instead; its history is kept.");
    state.quests = state.quests.filter((q) => q !== quest);
    save();
    activity(`Quest draft deleted: ${quest.title}`);
  }
}

export type QuestProjectionContext = {
  /** NPC IDs this seat may read (`projectRecord`). */
  readableNpcs: Set<string>;
  /** Places of hidden groups this seat is not in. */
  hiddenPlaces: Set<string>;
  /** Factions hidden now (an archived session is projected with today's hidden factions too). */
  hiddenFactions?: ReadonlySet<string>;
  /**
   * The maps were already projected for this seat (a joined player's device): the server applied
   * fog and vision, so the redacted geometry must not be used to judge sight again.
   */
  tabletopProjected?: boolean;
  /**
   * History on demand (step 4): the Worker projects a room read without its older ledger pages and
   * archived sessions, so it resolves reward receipts against the whole campaign beforehand
   * (`findReceipt` over the full history) and passes the result here. Absent: `findReceipt(table)`.
   */
  receipt?: (link: QuestRewardLink) => ReceiptLine[] | null;
};
/**
 * A player's copy of the quest log. Runs on the unprojected `table` (audiences and receipts are
 * decided there) and writes into the projected `journal`. Returns the location IDs the projected
 * quests name, so their names reach the player's market projection.
 */
export function projectQuests(
  table: CloudTable,
  journal: Journal,
  seat: Seat,
  context: QuestProjectionContext,
): string[] {
  const raw = (journal as { quests?: unknown }).quests;
  if (seat.role === "dm" || raw === undefined) return [];
  const own = new Set(seat.purseIds);
  const party = seatInParty(table, seat);
  const treasuries = new Set((table.journal?.tradeEconomy?.exchanges ?? []).map((e) => e.purseId));
  // The lines this seat could already read (cloud.server.ts playerTable): its own purses, and party
  // balances (player characters and party funds travelling with the party) for seats with the party.
  const lineReadable = (purseId: string) => {
    if (own.has(purseId)) return true;
    const p = table.purses.find((x) => x.id === purseId);
    return (
      !!p &&
      party &&
      !isNpc(table, p) &&
      !p.nonParty &&
      !treasuries.has(p.id) &&
      characterVisible(table, p) &&
      (p.kind === "party" || p.control !== "npc") &&
      inParty(table, p)
    );
  };
  const projectLink = (link: QuestRewardLink): QuestRewardLink[] => {
    const lines = context.receipt ? context.receipt(link) : findReceipt(table, link);
    if (!lines?.length) return [];
    // A pool resolution is party-visible (projectLoot); its label carries no amounts.
    const readable = link.kind === "loot-resolution" ? (party || lines.some((l) => own.has(l.purseId)) ? lines : []) : lines.filter((l) => lineReadable(l.purseId));
    return readable.length ? [{ kind: link.kind, id: link.id, label: receiptLabel(link.kind, readable) }] : [];
  };
  const place = (id: string | undefined) => !!id && !context.hiddenPlaces.has(id);
  // Renown rewards and the giver faction: only visible factions, and only rewards reaching this seat.
  const factions = safeFactions(table);
  const factionShown = (id: string) =>
    factions.some((f) => f.id === id && !f.hidden && !f.deleted) && !context.hiddenFactions?.has(id);
  const projectRenown = (r: QuestRenownReward): QuestRenownReward[] => {
    if (!factionShown(r.factionId)) return [];
    if (r.target.kind === "party") return party ? [r] : [];
    const mine = r.target.purseIds.filter((id) => own.has(id));
    return mine.length ? [{ ...r, target: { kind: "characters", purseIds: mine } }] : [];
  };
  const visibleOn = new Map<string, (p: { x: number; y: number }) => boolean>();
  const pointVisible = (map: NonNullable<Journal["world"]>["maps"][number]) => {
    if (!visibleOn.has(map.id)) visibleOn.set(map.id, mapPointVisibleTo(table, map, seat));
    return visibleOn.get(map.id)!;
  };
  // A pin link (map + marker ID) reaches a player only when that pin would: a map they can open,
  // a party-visible marker or placement, and its point outside concealed fog and within vision.
  const pinVisible = (link: { mapId: string; markerId: string }) => {
    const map = table.journal?.world?.maps.find((m) => m.id === link.mapId);
    if (!map || !mapAccessible(table, map, seat)) return false;
    const pin =
      map.markers.find((m) => m.id === link.markerId) ??
      map.connected?.placements.find((p) => p.id === link.markerId);
    return !!pin && pin.visibility === "party" && (context.tabletopProjected || pointVisible(map)(pin));
  };
  const readable = readQuests(raw).quests.filter((q) => questReadable(table, q, seat));
  const known = new Set(readable.map((q) => q.id));
  const quests = readable
    .map((q): Quest => {
      const objectives = q.objectives
        .filter((o) => !o.hidden)
        .map((o) => {
          const projected = { ...o };
          if (!place(o.locationId)) delete projected.locationId;
          if (o.marker && !pinVisible(o.marker)) delete projected.marker;
          return projected;
        });
      const visibleObjectives = new Set(objectives.map((o) => o.id));
      const projected: Quest = {
        ...q,
        audience:
          q.audience.kind === "characters"
            ? {
                kind: "characters",
                // Owner decision D3: co-recipients' names are shown (they share the secret).
                purseIds: q.audience.purseIds.filter((id) => {
                  const p = table.purses.find((x) => x.id === id);
                  return !!p && characterVisible(table, p);
                }),
              }
            : q.audience,
        locationIds: q.locationIds.filter(place),
        markers: q.markers.filter(pinVisible),
        // A radius marker reaches a player only on a map they can open, with its centre outside
        // concealed fog and within vision: the rule pins and templates follow (docs/MAP-TILES.md).
        areas: q.areas.filter((a) => {
          if (a.objectiveId && !visibleObjectives.has(a.objectiveId)) return false;
          const map = table.journal?.world?.maps.find((m) => m.id === a.mapId);
          return !!map && mapAccessible(table, map, seat) && (context.tabletopProjected || pointVisible(map)(a));
        }),
        objectives,
        log: q.log
          .filter((l) => l.shared && (!l.objectiveId || visibleObjectives.has(l.objectiveId)))
          .map((l) => ({ ...l })),
        rewardLinks: q.rewardLinks.flatMap(projectLink),
        revision: 0,
      };
      // Permission chaining: a giver the seat cannot read is dropped, never named.
      if (!q.giverNpcId || !context.readableNpcs.has(q.giverNpcId)) delete projected.giverNpcId;
      if (q.otherGiverNpcIds) {
        const known = q.otherGiverNpcIds.filter((id) => context.readableNpcs.has(id));
        if (known.length) projected.otherGiverNpcIds = known;
        else delete projected.otherGiverNpcIds;
      }
      if (!q.giverFactionId || !factionShown(q.giverFactionId)) delete projected.giverFactionId;
      // A reward completion skipped is not shown as applied.
      const skipped = new Set(q.renownSkipped ?? []);
      const renown = (q.renownRewards ?? []).filter((_, i) => !skipped.has(i)).flatMap(projectRenown);
      delete projected.renownSkipped;
      if (renown.length) projected.renownRewards = renown;
      else {
        delete projected.renownRewards;
        delete projected.renownAppliedAt;
      }
      delete projected.dmNotes;
      delete projected.editedAt;
      // Connections only between quests this seat can read, and never the DM's note on them.
      const after = (q.after ?? []).filter((a) => known.has(a.questId)).map((a) => ({ questId: a.questId }));
      if (after.length) projected.after = after;
      else delete projected.after;
      if (projected.audience.kind === "characters" && !projected.audience.purseIds.length)
        projected.audience = { kind: "party" };
      return projected;
    });
  if (quests.length) (journal as { quests?: Quests }).quests = { quests };
  else delete (journal as { quests?: Quests }).quests;
  return quests.flatMap((q) => [
    ...q.locationIds,
    ...q.objectives.flatMap((o) => (o.locationId ? [o.locationId] : [])),
  ]);
}

/**
 * After the maps are projected: keep only map pins and radius markers on maps (and pins) the
 * player can see. Hidden objectives' markers never reach this point (`projectQuests`).
 */
export function projectQuestMapLinks(journal: Journal) {
  const store = (journal as { quests?: Quests }).quests;
  if (!store) return;
  const maps = journal.world?.maps ?? [];
  const pin = (m: { mapId: string; markerId: string }) => {
    const map = maps.find((x) => x.id === m.mapId);
    return (
      !!map &&
      (map.markers.some((x) => x.id === m.markerId) ||
        (map.connected?.placements ?? []).some((x) => x.id === m.markerId))
    );
  };
  for (const quest of store.quests) {
    quest.markers = quest.markers.filter(pin);
    quest.areas = quest.areas.filter((a) => maps.some((m) => m.id === a.mapId));
    for (const o of quest.objectives) if (o.marker && !pin(o.marker)) delete o.marker;
  }
}

/** Purse IDs a projected quest names (for the player's character name list). */
export function questNamedPurses(journal: Journal): string[] {
  const store = (journal as { quests?: Quests }).quests;
  return (store?.quests ?? []).flatMap((q) => (q.audience.kind === "characters" ? q.audience.purseIds : []));
}
