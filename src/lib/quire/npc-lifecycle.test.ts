// NPC lifecycle (owner, 2026-12-08; tabletop protocol 36): tags, Deceased (a DM toggle, never
// automatic) with graveyards, the heir, and deleting an NPC after a warning. The rules, the
// server-side permission, refusal while in use, coin and goods conservation, history kept, the
// player projection, older apps, and the same result on this device as in a shared room.
import assert from "node:assert/strict";
import test from "node:test";
import "fake-indexeddb/auto";
import { emptyCloudTable, type CloudSeat, type CloudTable } from "./cloud.ts";
import { applyCommand, type CommandInput } from "./commands.ts";
import { readJournal } from "./journal.ts";
import { readWorld, type Npc } from "./world-schema.ts";
import { readFinance } from "./finance.ts";
import { fromCopper, toCopper } from "./money.ts";
import { canonicalJson } from "./canonical-json.ts";
import { projectRecord } from "./session-records.ts";
import { tableForProtocol, tabletopResponse } from "./tabletop-protocol.ts";
import { readQuests } from "./quests-schema.ts";
import { applyCloudTable, economySnapshot, executeLocalCommand } from "./economy.ts";
import { DM_SEAT, setSeat } from "./table.ts";

const dm: CloudSeat = { id: "dm", token: "dm", name: "DM", role: "dm", purseIds: [] };
const hero: CloudSeat = { id: "hero-seat", token: "hero", name: "Hero", role: "player", purseIds: ["hero"] };
let n = 0;
const run = (t: CloudTable, input: CommandInput, seat = dm) => applyCommand(t, seat, { ...input, id: `life-${++n}` });
const coins = (t: CloudTable, id: string) => toCopper(t.purses.find((p) => p.id === id)!.coins);
const npcOf = (t: CloudTable, id = "mara") => readWorld(t.journal?.world).npcs.find((x) => x.id === id);
const mara: Npc = {
  id: "mara",
  name: "Mara",
  description: "Dock broker",
  locationId: "city",
  visible: true,
  barterAllowed: true,
  controllerPurseId: null,
};

function fixture(): CloudTable {
  const t: CloudTable = {
    ...emptyCloudTable(),
    purses: [
      { id: "hero", name: "Alwen", kind: "character", coins: fromCopper(1000) },
      { id: "party", name: "Treasury", kind: "party", coins: fromCopper(0) },
    ],
    holdings: [{ id: "sword", purseId: "hero", name: "Sword", kind: "item", quantity: 1, unitCopper: 500, notes: "" }],
    journal: readJournal({
      market: {
        currentLocationId: "city",
        locations: [
          { id: "region", name: "Eastmarch", kind: "region", parentId: null, description: "" },
          { id: "city", name: "Port", kind: "city", parentId: "region", description: "" },
          { id: "yard", name: "Old Yard", kind: "area", parentId: "city", description: "", graveyard: true },
          { id: "dock", name: "Dock", kind: "area", parentId: "city", description: "" },
        ],
      },
      finance: readFinance(),
      sessions: [{ id: "s", name: "Adventure", startedAt: 1 }],
    }),
  };
  return run(t, {
    kind: "npc-create",
    npc: mara,
    copper: 2500,
    inventory: [{ name: "Rare gem", quantity: 2, unitCopper: 1000, notes: "" }],
  });
}
const save = (t: CloudTable, npc: Npc, seat = dm) => run(t, { kind: "npc-save", before: npcOf(t)!, npc }, seat);

test("tags, Deceased and heir are saved by the DM and checked on the server", () => {
  let t = fixture();
  t = save(t, { ...npcOf(t)!, tags: ["Guild", "Informant"], heirPurseId: "hero" });
  assert.deepEqual(npcOf(t)!.tags, ["Guild", "Informant"]);
  assert.throws(() => save(t, { ...npcOf(t)!, tags: ["Guild", "guild"] }), /once/);
  assert.throws(() => save(t, { ...npcOf(t)!, heirPurseId: "mara" }), /own heir/);
  assert.throws(() => save(t, { ...npcOf(t)!, heirPurseId: "party" }), /character or NPC/);
  assert.throws(() => save(t, { ...npcOf(t)!, deceased: { graveyardId: "dock" } }), /graveyard/);
  assert.throws(() => save(t, { ...npcOf(t)!, deceased: {} }, hero), /Only the DM/);
  t = save(t, { ...npcOf(t)!, deceased: { graveyardId: "yard", note: "Fell at the docks" } });
  assert.equal(npcOf(t)!.deceased!.graveyardId, "yard");
  // Unticking Deceased (a current app had the field, now omits it) clears it.
  const alive = { ...npcOf(t)! };
  delete alive.deceased;
  t = save(t, alive);
  assert.equal(npcOf(t)!.deceased, undefined);
  assert.deepEqual(npcOf(t)!.tags, ["Guild", "Informant"]);
});

test("Deceased is never set by the engine: only the DM's toggle", () => {
  // Coins, items and a save without the field leave it unset; there is no HP rule in the engine.
  let t = fixture();
  t = run(t, { kind: "npc-funds", npcId: "mara", before: 2500, copper: 0 });
  t = save(t, { ...npcOf(t)!, description: "Broke" });
  assert.equal(npcOf(t)!.deceased, undefined);
});

test("a deceased NPC can't be messaged or traded with; its coins and goods stay", () => {
  let t = fixture();
  t = save(t, { ...npcOf(t)!, deceased: { graveyardId: "yard" } });
  assert.throws(
    () => run(t, { kind: "npc-message", npcId: "mara", purseId: "hero", asNpc: false, text: "Hello" }, hero),
    /died/,
  );
  assert.equal(coins(t, "mara"), 2500);
  assert.equal(t.holdings.filter((h) => h.purseId === "mara").length, 1);
});

test("older apps (protocol 35 and below) read NPCs without the new fields and their saves keep them", () => {
  let t = fixture();
  t = save(t, { ...npcOf(t)!, tags: ["Guild"], heirPurseId: "hero", deceased: { graveyardId: "yard" } });
  const old = tableForProtocol(t, 35);
  const seen = readWorld(old.journal!.world).npcs[0]!;
  assert.equal(seen.tags, undefined);
  assert.equal(seen.deceased, undefined);
  assert.equal(seen.heirPurseId, undefined);
  assert.equal(npcOf(tableForProtocol(t, 36))!.deceased!.graveyardId, "yard");
  // An older app's save: its `before` lacks the fields; the stored ones are kept.
  t = run(t, { kind: "npc-save", before: seen, npc: { ...seen, description: "Renamed by an old app" } });
  assert.deepEqual(npcOf(t)!.tags, ["Guild"]);
  assert.equal(npcOf(t)!.heirPurseId, "hero");
  assert.equal(npcOf(t)!.deceased!.graveyardId, "yard");
  // A staged delete or lifecycle save asks an older app to finish on the updated website.
  for (const draft of [
    [{ id: "d", kind: "npc-delete", npcId: "mara", before: npcOf(t) }],
    [{ id: "d", kind: "npc-save", before: seen, npc: { ...seen, tags: ["X"] } }],
  ])
    assert.throws(() => tabletopResponse({ table: t, draft: JSON.stringify(draft) }, 35));
});

test("an older app's place save keeps the graveyard mark; a graveyard in use stays one", () => {
  let t = fixture();
  const yard = t.journal!.market!.locations.find((l) => l.id === "yard")!;
  const { graveyard: _mark, ...oldView } = yard;
  t = run(t, { kind: "market-location", locationId: "yard", before: oldView, after: { ...oldView, name: "Old Yard (north)" } });
  const kept = t.journal!.market!.locations.find((l) => l.id === "yard")!;
  assert.equal(kept.graveyard, true);
  assert.equal(kept.name, "Old Yard (north)");
  t = save(t, { ...npcOf(t)!, deceased: { graveyardId: "yard" } });
  const { graveyard: _g, ...unmarked } = kept;
  assert.throws(
    () => run(t, { kind: "market-location", locationId: "yard", before: kept, after: unmarked }),
    /rest in this graveyard/,
  );
});

test("players who can see the NPC see that it died and where it rests, never tags, heir or note", () => {
  let t = fixture();
  t = save(t, { ...npcOf(t)!, tags: ["Traitor"], heirPurseId: "hero", deceased: { graveyardId: "yard", note: "Poisoned" } });
  const seen = readWorld(projectRecord(t, hero).journal!.world).npcs.find((x) => x.id === "mara")!;
  assert.deepEqual(seen.deceased, { graveyardId: "yard" });
  assert.equal(seen.tags, undefined);
  assert.equal(seen.heirPurseId, undefined);
  assert.ok(!JSON.stringify(projectRecord(t, hero)).includes("Traitor"));
  assert.ok(!JSON.stringify(projectRecord(t, hero)).includes("Poisoned"));
});

test("deleting without an heir removes its coins and goods; history stays", () => {
  let t = fixture();
  const before = npcOf(t)!;
  assert.throws(() => run(t, { kind: "npc-delete", npcId: "mara", before }, hero), /Only the DM/);
  const total = t.purses.reduce((sum, p) => sum + toCopper(p.coins), 0);
  t = run(t, { kind: "npc-delete", npcId: "mara", before });
  assert.equal(npcOf(t), undefined);
  assert.ok(!t.purses.some((p) => p.id === "mara"));
  assert.ok(!t.holdings.some((h) => h.purseId === "mara"));
  // The removed coins are recorded, and every earlier line for the NPC is still there.
  const lines = t.ledger.filter((l) => l.purseId === "mara");
  assert.equal(lines.at(-1)!.copper, -2500);
  assert.equal(t.purses.reduce((sum, p) => sum + toCopper(p.coins), 0), total - 2500);
  assert.ok(t.journal!.events.some((e) => e.summary.includes("NPC deleted: Mara")));
  // The deletion event is DM only.
  assert.ok(!projectRecord(t, hero).journal!.events.some((e) => e.summary.includes("NPC deleted")));
  assert.throws(() => run(t, { kind: "npc-delete", npcId: "mara", before }), /no longer exists/);
});

test("deleting with an heir hands its coins and goods over, nothing created or lost", () => {
  let t = fixture();
  t = save(t, { ...npcOf(t)!, heirPurseId: "hero" });
  const total = t.purses.reduce((sum, p) => sum + toCopper(p.coins), 0);
  t = run(t, { kind: "npc-delete", npcId: "mara", before: npcOf(t)! });
  assert.equal(coins(t, "hero"), 3500);
  assert.equal(t.purses.reduce((sum, p) => sum + toCopper(p.coins), 0), total);
  const gem = t.holdings.find((h) => h.name === "Rare gem")!;
  assert.equal(gem.purseId, "hero");
  assert.equal(gem.quantity, 2);
  const heirLine = t.ledger.filter((l) => l.purseId === "hero").at(-1)!;
  assert.equal(heirLine.copper, 2500);
  assert.equal(heirLine.summary, "Inheritance from Mara");
});

test("a hidden NPC's heir isn't told its name", () => {
  let t = fixture();
  t = save(t, { ...npcOf(t)!, visible: false, heirPurseId: "hero" });
  t = run(t, { kind: "npc-delete", npcId: "mara", before: npcOf(t)! });
  assert.ok(!JSON.stringify(projectRecord(t, hero)).includes("Mara"));
});

test("an NPC in active use is refused with what to do, and nothing changes", () => {
  let t = fixture();
  t = run(
    t,
    {
      kind: "trade-offer",
      tradeId: "trade",
      revision: null,
      actorId: "hero",
      left: { purseId: "hero", copper: 100, items: [] },
      right: { purseId: "mara", copper: 0, items: [] },
      note: "",
    },
    hero,
  );
  const snapshot = canonicalJson(t);
  assert.throws(
    () => run(t, { kind: "npc-delete", npcId: "mara", before: npcOf(t)! }),
    /can't be deleted yet\. Nothing was deleted\. Cancel or answer its open trade offers/,
  );
  assert.equal(canonicalJson(t), snapshot);
});

test("deleting clears quest givers and other NPCs’ heir choice", () => {
  let t = fixture();
  t = run(t, {
    kind: "npc-create",
    npc: { ...mara, id: "tobin", name: "Tobin", heirPurseId: "mara" },
    copper: 0,
    inventory: [],
  });
  t = run(t, {
    kind: "quest-save",
    questId: null,
    revision: null,
    quest: { title: "Mara's ledger", summary: "", giverNpcId: "mara", locationIds: [], markers: [], areas: [], objectives: [], rewardText: "" },
  } as never);
  const questBefore = readQuests(t.journal!.quests).quests[0]!;
  t = run(t, { kind: "npc-delete", npcId: "mara", before: npcOf(t)! });
  const quest = readQuests(t.journal!.quests).quests[0]!;
  assert.equal(quest.giverNpcId, undefined);
  assert.equal(quest.revision, questBefore.revision + 1);
  assert.equal(npcOf(t, "tobin")!.heirPurseId, undefined);
});

test("this device deletes an NPC exactly as a shared room does, once", async () => {
  setSeat(DM_SEAT);
  const base = save(fixture(), { ...npcOf(fixture())!, heirPurseId: "hero" });
  const command = { id: "delete-mara", kind: "npc-delete" as const, npcId: "mara", before: npcOf(base)! };
  const shared = applyCommand(base, dm, command);
  await applyCloudTable(base);
  await executeLocalCommand(command);
  await executeLocalCommand(command); // a retry applies once
  const local = await economySnapshot();
  assert.equal(coins(local, "hero"), coins(shared, "hero"));
  assert.equal(npcOf(local), undefined);
  assert.deepEqual(
    local.holdings.filter((h) => h.purseId === "hero").map((h) => [h.name, h.quantity]).sort(),
    shared.holdings.filter((h) => h.purseId === "hero").map((h) => [h.name, h.quantity]).sort(),
  );
});

test("a hidden NPC's map token stays DM only after it is deleted (privacy review)", () => {
  let t = fixture();
  t = save(t, { ...npcOf(t)!, visible: false });
  const w = readWorld(t.journal!.world);
  w.maps = [
    {
      id: "m", name: "Map", image: "data:image/png;base64,aA==", locationId: null, anchors: [], markers: [], visible: true,
      grid: { columns: 10, rows: 10, feetPerTile: 5, diagonal: "equal", x: 0, y: 0, width: 1, height: 1 },
      tokens: [{ id: "tk", label: "Mara", kind: "character", entityId: "mara", column: 1, row: 1, visibility: "party" }],
    } as never,
  ];
  t.journal!.world = w;
  assert.ok(!JSON.stringify(projectRecord(t, hero)).includes("Mara"));
  t = run(t, { kind: "npc-delete", npcId: "mara", before: npcOf(t)! });
  const token = readWorld(t.journal!.world).maps[0]!.tokens![0]!;
  assert.equal(token.kind, "other");
  assert.equal(token.visibility, "dm");
  assert.ok(!JSON.stringify(projectRecord(t, hero)).includes("Mara"));
});
