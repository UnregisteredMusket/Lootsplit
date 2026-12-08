// Quest generator (owner, 2026-12-08: no AI): structure from Doran & Parberry, slots from this
// campaign, saved as an unrevealed draft through the ordinary quest-save command.
import assert from "node:assert/strict";
import test from "node:test";
import { generateQuest, QUEST_FOES, QUEST_MOTIVATIONS } from "./quest-generator.ts";
import { rngFrom } from "./names.ts";
import { emptyCloudTable, type CloudSeat } from "./cloud.ts";
import { applyCommand } from "./commands.ts";
import { readJournal } from "./journal.ts";
import { readQuests } from "./quests-schema.ts";
import { projectRecord } from "./session-records.ts";
import type { Npc } from "./world-schema.ts";
import type { CatalogItem } from "./types.ts";

const npc = (id: string, extra: Partial<Npc> = {}): Npc => ({
  id, name: id, description: "", locationId: "town", visible: true, barterAllowed: false, controllerPurseId: null, ...extra,
});
const npcs = [npc("Oda"), npc("Brann"), npc("Old Mara", { deceased: {} })];
const places = [
  { id: "vale", name: "Fernvale", kind: "region" as const, parentId: null, description: "" },
  { id: "town", name: "Reedholm", kind: "town" as const, parentId: "vale", description: "" },
  { id: "caves", name: "Weeping Caves", kind: "area" as const, parentId: "town", description: "" },
];
const item = (id: string, extra: Partial<CatalogItem> = {}): CatalogItem => ({
  id, name: id, category: "curios", rarity: "common", baseCopper: 100, notes: "", origin: "hand", service: false, ...extra,
});
const catalog = [item("Jade idol"), item("Secret map", { generator: false }), item("Wand of sparks", { rarity: "magic" })];
let n = 0;
const ids = () => `id-${++n}`;

test("every motivation yields a quest from this campaign; the dead never give or receive one", () => {
  for (const motivation of QUEST_MOTIVATIONS)
    for (let seed = 0; seed < 12; seed += 1) {
      const plan = generateQuest({ motivation, tier: 1, rewardItem: true }, { npcs, places, catalog }, rngFrom(seed), ids);
      assert.equal(plan.motivation, motivation);
      assert.ok(["Oda", "Brann"].includes(plan.draft.giverNpcId!));
      assert.ok(!JSON.stringify(plan.draft).includes("Old Mara"));
      assert.ok(!JSON.stringify(plan.draft).includes("Secret map"), "unticked items never appear");
      assert.ok(!plan.draft.rewardText!.includes("Wand of sparks"), "tier 1 rewards stay below magic");
      assert.ok(QUEST_FOES[1].includes(plan.foe));
      assert.ok(plan.draft.objectives.length >= 2 && plan.draft.objectives.every((o) => o.text.length <= 200));
      assert.ok(plan.draft.objectives.every((o) => !o.locationId || places.some((p) => p.id === o.locationId)));
      assert.match(plan.draft.dmNotes!, /Motivation: .+\nHook: .+\nComplication: .+\nFoe: .+\(SRD\)\./);
    }
});

test("the same seed gives the same quest; a chosen giver and place are used", () => {
  const a = generateQuest({ giverNpcId: "Brann", placeId: "caves", tier: 2, rewardItem: false }, { npcs, places, catalog }, rngFrom(5), () => "x");
  const b = generateQuest({ giverNpcId: "Brann", placeId: "caves", tier: 2, rewardItem: false }, { npcs, places, catalog }, rngFrom(5), () => "x");
  assert.deepEqual(a, b);
  assert.equal(a.draft.giverNpcId, "Brann");
  assert.deepEqual(a.draft.locationIds, ["caves"]);
  assert.match(a.draft.rewardText!, /^\d+ gp$/);
});

test("a generated quest saves as a draft no player sees", () => {
  const dm: CloudSeat = { id: "dm", token: "dm", name: "DM", role: "dm", purseIds: [] };
  const hero: CloudSeat = { id: "h", token: "h", name: "Hero", role: "player", purseIds: ["hero"] };
  const t0 = {
    ...emptyCloudTable(),
    purses: [{ id: "hero", name: "Alwen", kind: "character" as const, coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } }],
    journal: readJournal({ market: { currentLocationId: "town", locations: places } }),
  };
  const plan = generateQuest({ tier: 1, rewardItem: true }, { npcs: [], places, catalog }, rngFrom(1), ids);
  assert.equal(plan.draft.giverNpcId, undefined);
  const t = applyCommand(t0, dm, { id: "gen-quest", kind: "quest-save", questId: null, revision: null, quest: plan.draft });
  const quest = readQuests(t.journal!.quests).quests[0]!;
  assert.equal(quest.title, plan.draft.title);
  assert.equal(quest.audience.kind, "none");
  assert.equal(readQuests(projectRecord(t, hero).journal!.quests).quests.length, 0);
  assert.throws(() => applyCommand(t0, hero, { id: "p", kind: "quest-save", questId: null, revision: null, quest: plan.draft }));
});
