import "./commands.ts";
// The encounter as players see it (encounter-view.ts; owner, 2026-12-18): the DM shares the
// running encounter, players read names and only their own HP, an initiative call takes each
// player's own total, a retry applies once, the device runs the same commands, and old
// journals without the record still load.
import assert from "node:assert/strict";
import test from "node:test";
import "fake-indexeddb/auto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { openRoom, joinRoom, roomState, submitCommands, choosePace } from "./cloud.server.ts";
import { emptyCloudTable, type CloudSeat, type CloudTable } from "./cloud.ts";
import { applyCommand, type Command } from "./commands.ts";
import { preserveJournalMetadata, readJournal } from "./journal.ts";
import { applyCloudTable, economySnapshot, executeLocalCommand } from "./economy.ts";
import { DM_SEAT, setSeat } from "./table.ts";
import { projectRecord } from "./session-records.ts";
import { projectEncounterView, readEncounterView, type EncounterView } from "./encounter-view.ts";
// Disposable in-memory D1 stand-in; never a real campaign.
const sql = new DatabaseSync(":memory:");
for (const file of [
  "0001_campaign_rooms.sql",
  "0024_campaign_room_receipts.sql",
  "0026_campaign_room_sections.sql",
  "0029_campaign_room_report_parts.sql",
  "0030_campaign_room_archive_keys.sql",
  "0003_accounts.sql",
  "0008_encounters.sql",
])
  sql.exec(readFileSync(new URL(`../../../cloudflare/migrations/${file}`, import.meta.url), "utf8"));
(globalThis as any).__env__ = {
  DB: {
    async batch(statements: { run: () => Promise<unknown> }[]) {
      sql.exec("BEGIN");
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        sql.exec("COMMIT");
        return results;
      } catch (error) {
        sql.exec("ROLLBACK");
        throw error;
      }
    },
    prepare(query: string) {
      let values: any[] = [];
      return {
        bind(...args: any[]) {
          values = args;
          return this;
        },
        async all() {
          if (query.includes("FROM play_characters")) return { results: [] };
          return { results: sql.prepare(query).all(...values) };
        },
        async first() {
          return sql.prepare(query).get(...values) ?? null;
        },
        async run() {
          return { meta: { changes: Number(sql.prepare(query).run(...values).changes) } };
        },
      };
    },
  },
};

const coins = () => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
function campaign(): CloudTable {
  return {
    ...emptyCloudTable(),
    purses: [
      { id: "hoard", name: "The Hoard", kind: "party", coins: coins() },
      { id: "aria", name: "Aria Thorne", kind: "character", coins: coins() },
      { id: "bram", name: "Bram Ironfoot", kind: "character", coins: coins() },
    ],
  };
}
const ariaSeat: CloudSeat = { id: "a", token: "a", name: "Aria", role: "player", purseIds: ["aria"] };
const dmSeat: CloudSeat = { id: "d", token: "d", name: "DM", role: "dm", purseIds: [] };
const entries = (ogreHp = 59) => [
  { id: "aria", name: "Aria Thorne", side: "ally" as const, purseId: "aria", hp: 20, maxHp: 24 },
  { id: "bram", name: "Bram Ironfoot", side: "ally" as const, purseId: "bram", hp: 9, maxHp: 30 },
  { id: "ogre", name: "Ogre", side: "enemy" as const, hp: ogreHp, maxHp: 59 },
];
const share = (id: string, over: Record<string, unknown> = {}): Command =>
  ({ id, kind: "encounter-view", view: { id: "enc-1", round: 1, activeId: "aria", enemies: "name", entries: entries(), ...over } }) as Command;
const viewOf = (t: CloudTable) => readEncounterView((t.journal as { encounterView?: unknown } | undefined)?.encounterView);

test("only the DM shares an encounter; the record is checked", () => {
  const t = campaign();
  assert.throws(() => applyCommand(t, ariaSeat, share("s0")), /Only the DM/);
  assert.throws(() => applyCommand(t, dmSeat, share("s0", { activeId: "nobody" })), /active combatant/);
  assert.throws(() => applyCommand(t, dmSeat, share("s0", { entries: [...entries(), entries()[2]] })), /once/);
  assert.throws(
    () => applyCommand(t, dmSeat, share("s0", { entries: [{ id: "x", name: "X", side: "ally", purseId: "nobody", hp: 1, maxHp: 1 }], activeId: "" })),
    /not in this campaign/,
  );
  assert.throws(
    () => applyCommand(t, dmSeat, share("s0", { entries: [{ id: "x", name: "X", side: "enemy", hp: 5, maxHp: 4 }], activeId: "" })),
    /cannot exceed/,
  );
  // Unknown keys (notes, AC, conditions) are refused, so they can never be shared by mistake.
  assert.throws(() =>
    applyCommand(t, dmSeat, share("s0", { entries: [{ id: "x", name: "X", side: "enemy", hp: 1, maxHp: 1, notes: "secret" }], activeId: "" })),
  );
  const shared = applyCommand(t, dmSeat, share("s1"));
  assert.equal(viewOf(shared)!.entries.length, 3);
  assert.equal(viewOf(shared)!.entries[2].hitAt, undefined);
  // Damage since the last share stamps the moment (the name shakes for players); healing does not.
  const hit = applyCommand(shared, dmSeat, share("s2", { entries: entries(40) }));
  const stamp = viewOf(hit)!.entries[2].hitAt!;
  assert.ok(stamp > 0);
  assert.equal(viewOf(hit)!.entries[0].hitAt, undefined);
  const healed = { ...hit, journal: { ...hit.journal!, encounterView: { ...viewOf(hit)!, entries: viewOf(hit)!.entries.map((e) => (e.id === "ogre" ? { ...e, hitAt: 5 } : e)) } } } as CloudTable;
  assert.equal(viewOf(applyCommand(healed, dmSeat, share("s3", { entries: entries(50) })))!.entries[2].hitAt, 5);
  const stopped = applyCommand(healed, dmSeat, { id: "s4", kind: "encounter-view", view: null } as Command);
  assert.equal(viewOf(stopped), null);
});

test("a player's copy: names only, own HP only, a rough state or numbers only when the DM shows them", () => {
  const stored = viewOf(applyCommand(applyCommand(campaign(), dmSeat, share("s1")), dmSeat, share("s2", { entries: entries(20) })))!;
  const copy = (enemies: string, seat = ariaSeat) => projectEncounterView({ ...stored, enemies }, seat) as EncounterView;
  const names = copy("name");
  const [aria, bram, ogre] = names.entries;
  assert.deepEqual([aria.hp, aria.maxHp, aria.shown, aria.purseId], [20, 24, "hp", "aria"]);
  assert.deepEqual([bram.hp, bram.maxHp, bram.shown, bram.purseId], [0, 0, undefined, undefined]);
  assert.deepEqual([ogre.hp, ogre.maxHp, ogre.shown], [0, 0, undefined]);
  assert.equal(ogre.hitAt, stored.entries[2].hitAt);
  assert.ok(ogre.hitAt! > 0);
  assert.ok(!JSON.stringify(names).includes('"hp":9'), "another player's HP is not sent");
  assert.equal(copy("state").entries[2].shown, "Bloodied");
  assert.deepEqual([copy("state").entries[2].hp, copy("state").entries[2].maxHp], [0, 0]);
  assert.deepEqual([copy("hp").entries[2].hp, copy("hp").entries[2].maxHp, copy("hp").entries[2].shown], [20, 59, "hp"]);
  // Projections may run twice: the second pass changes nothing.
  for (const mode of ["name", "state", "hp"]) assert.deepEqual(projectEncounterView(copy(mode), ariaSeat), copy(mode));
  // The DM reads the record whole; an unreadable record shows nothing.
  assert.deepEqual(projectEncounterView(stored, dmSeat), stored);
  assert.equal(projectEncounterView({ id: 5 }, ariaSeat), undefined);
  // Through the whole player projection too.
  const t = applyCommand(campaign(), dmSeat, share("s1"));
  const mine = viewOf(projectRecord(t, ariaSeat))!;
  assert.equal(mine.entries[1].hp, 0);
  assert.equal(mine.entries[0].hp, 20);
  assert.equal(viewOf(projectRecord(t, dmSeat))!.entries[1].hp, 9);
});

test("current turn: only the player whose character has the turn reads the count; initiative is one's own", () => {
  const bramSeat: CloudSeat = { id: "b", token: "b", name: "Bram", role: "player", purseIds: ["bram"] };
  const withInitiative = entries().map((e, at) => ({ ...e, initiative: 18 - at * 5 }));
  const turn = { rules: "custom", spent: ["move", "a1"], attacks: 1 };
  const t = applyCommand(campaign(), dmSeat, share("s1", { entries: withInitiative, turn }));
  const stored = viewOf(t)!;
  assert.deepEqual(stored.turn, turn);
  // Aria has the turn: she reads the count and her own initiative, nobody else's.
  const aria = projectEncounterView(stored, ariaSeat) as EncounterView;
  assert.deepEqual(aria.turn, turn);
  assert.deepEqual(aria.entries.map((e) => e.initiative), [18, undefined, undefined]);
  // Bram does not have the turn: no count, and only his own initiative.
  const bram = projectEncounterView(stored, bramSeat) as EncounterView;
  assert.equal(bram.turn, undefined);
  assert.deepEqual(bram.entries.map((e) => e.initiative), [undefined, 13, undefined]);
  // An enemy's turn is nobody's to read.
  const ogreTurn = viewOf(applyCommand(t, dmSeat, share("s2", { entries: withInitiative, turn, activeId: "ogre" })))!;
  assert.equal((projectEncounterView(ogreTurn, ariaSeat) as EncounterView).turn, undefined);
  assert.ok(!JSON.stringify(projectEncounterView(ogreTurn, ariaSeat)).includes("spent"));
  // Twice is the same as once, through the whole player projection too.
  assert.deepEqual(projectEncounterView(aria, ariaSeat), aria);
  assert.deepEqual(projectEncounterView(bram, bramSeat), bram);
  assert.deepEqual(viewOf(projectRecord(t, ariaSeat))!.turn, turn);
  assert.equal(viewOf(projectRecord(t, bramSeat))!.turn, undefined);
  assert.deepEqual(projectEncounterView(stored, dmSeat), stored);
  // A neutral creature is told to players as neutral, by name only, like an ally.
  const withNeutral = [...withInitiative, { id: "guide", name: "Guide", side: "ally" as const, neutral: true, hp: 7, maxHp: 9 }];
  const n = viewOf(applyCommand(campaign(), dmSeat, share("s4", { entries: withNeutral, enemies: "hp" })))!;
  const guide = (projectEncounterView(n, ariaSeat) as EncounterView).entries[3];
  assert.deepEqual([guide.neutral, guide.hp, guide.maxHp, guide.shown], [true, 0, 0, undefined]);
  // The count is checked like the rest: unknown keys and rules are refused.
  assert.throws(() => applyCommand(campaign(), dmSeat, share("s3", { turn: { ...turn, notes: "secret" } })));
  assert.throws(() => applyCommand(campaign(), dmSeat, share("s3", { turn: { ...turn, rules: "homebrew" } })));
});

test("initiative call: players enter their own, only while the DM asks", () => {
  let t = applyCommand(campaign(), dmSeat, share("s1"));
  const roll = (id: string, purseId: string, initiative: number): Command => ({ id, kind: "encounter-initiative", purseId, initiative }) as Command;
  assert.throws(() => applyCommand(t, ariaSeat, roll("r0", "aria", 14)), /not asking/);
  assert.throws(() => applyCommand(t, ariaSeat, { id: "c0", kind: "encounter-initiative-call", open: true } as Command), /Only the DM/);
  t = applyCommand(t, dmSeat, { id: "c1", kind: "encounter-initiative-call", open: true } as Command);
  assert.throws(() => applyCommand(t, ariaSeat, roll("r1", "bram", 14)), /do not control/);
  assert.throws(() => applyCommand(t, ariaSeat, roll("r1", "aria", 14.5)));
  t = applyCommand(t, ariaSeat, roll("r1", "aria", 14));
  t = applyCommand(t, dmSeat, roll("r2", "bram", 7)); // the DM may enter one for a player
  assert.deepEqual(viewOf(t)!.call!.rolls, { aria: 14, bram: 7 });
  // A player sees only their own total.
  assert.deepEqual((projectEncounterView(viewOf(t), ariaSeat) as EncounterView).call!.rolls, { aria: 14 });
  // The call stays open across updates of the same encounter and closes on the DM's word.
  t = applyCommand(t, dmSeat, share("s2", { round: 2 }));
  assert.deepEqual(viewOf(t)!.call!.rolls, { aria: 14, bram: 7 });
  t = applyCommand(t, dmSeat, { id: "c2", kind: "encounter-initiative-call", open: false } as Command);
  assert.equal(viewOf(t)!.call, undefined);
  assert.throws(() => applyCommand(campaign(), dmSeat, { id: "c3", kind: "encounter-initiative-call", open: true } as Command), /No encounter/);
});

test("old journals load, and a journal written back by an older app keeps the shared encounter", () => {
  const before = readJournal(undefined);
  assert.equal((before as { encounterView?: unknown }).encounterView, undefined);
  const t = applyCommand(campaign(), dmSeat, share("s1"));
  const { encounterView: _dropped, ...older } = t.journal as unknown as Record<string, unknown>;
  const kept = preserveJournalMetadata(older, t.journal!);
  assert.equal(readEncounterView((kept as { encounterView?: unknown }).encounterView)!.entries.length, 3);
});

test("shared rooms: a retry applies once, the server refuses other seats, players see only their own", async () => {
  const dm = await openRoom({ name: "Encounter DM", table: campaign() });
  const aria = await joinRoom({ code: dm.code, purseId: "aria", name: "Aria" });
  const bram = await joinRoom({ code: dm.code, purseId: "bram", name: "Bram" });
  const AT = { code: dm.code, token: aria.token },
    BT = { code: dm.code, token: bram.token },
    DT = { code: dm.code, token: dm.token };
  await choosePace({ ...DT, live: true });
  await assert.rejects(submitCommands({ ...AT, batchId: "v0", commands: [share("v0")] }));
  await submitCommands({ ...DT, batchId: "v1", commands: [share("v1")] });
  await submitCommands({ ...DT, batchId: "v1", commands: [share("v1")] });
  await submitCommands({ ...DT, batchId: "c1", commands: [{ id: "c1", kind: "encounter-initiative-call", open: true } as Command] });
  const roll = (id: string, purseId: string): Command => ({ id, kind: "encounter-initiative", purseId, initiative: 17 }) as Command;
  await assert.rejects(submitCommands({ ...BT, batchId: "r0", commands: [roll("r0", "aria")] }));
  await submitCommands({ ...AT, batchId: "r1", commands: [roll("r1", "aria")] });
  await submitCommands({ ...AT, batchId: "r1", commands: [roll("r1", "aria")] });
  const dmView = viewOf((await roomState(DT)).table)!;
  assert.deepEqual(dmView.call!.rolls, { aria: 17 });
  assert.equal(dmView.entries[1].hp, 9);
  const bramView = viewOf((await roomState(BT)).table)!;
  assert.deepEqual(bramView.call!.rolls, {});
  assert.deepEqual([bramView.entries[0].hp, bramView.entries[1].hp, bramView.entries[2].hp], [0, 9, 0]);
  const ariaView = viewOf((await roomState(AT)).table)!;
  assert.deepEqual([ariaView.entries[0].hp, ariaView.entries[1].hp], [20, 0]);
  assert.ok(!JSON.stringify((await roomState(AT)).table.journal).includes('"maxHp":59'));
});

test("a device campaign runs the same commands", async () => {
  setSeat(DM_SEAT);
  await applyCloudTable(campaign());
  await executeLocalCommand(share("d1"));
  await executeLocalCommand(share("d1"));
  assert.equal(viewOf(await economySnapshot() as unknown as CloudTable)!.entries.length, 3);
  await executeLocalCommand({ id: "d2", kind: "encounter-view", view: null } as Command);
  assert.equal(viewOf(await economySnapshot() as unknown as CloudTable), null);
});
