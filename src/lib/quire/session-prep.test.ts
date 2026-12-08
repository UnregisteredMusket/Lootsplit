// Prepare a session (owner, 2026-12-08: generators, no AI): suggestions come from this campaign,
// hidden objectives and unticked items stay out, and the prep is one DM-only journal entry.
import assert from "node:assert/strict";
import test from "node:test";
import { openQuests, PREP_STEPS, prepText, suggest, type PrepNotes } from "./session-prep.ts";
import { rngFrom } from "./names.ts";
import { emptyCloudTable, type CloudSeat } from "./cloud.ts";
import { applyCommand } from "./commands.ts";
import { projectRecord } from "./session-records.ts";
import type { Quest } from "./quests-schema.ts";

const quest = (extra: Partial<Quest>): Quest =>
  ({
    id: "q", title: "The Jade Idol", status: "active", audience: { kind: "party" }, summary: "", locationIds: [], markers: [], areas: [],
    objectives: [
      { id: "o1", text: "Find the idol", state: "open" },
      { id: "o2", text: "Secret: the priest lies", state: "open", hidden: true },
    ],
    rewardLinks: [], log: [], createdAt: 1, updatedAt: 1, revision: 1, ...extra,
  }) as Quest;
const src = {
  characters: [{ name: "Alwen", detail: "" }],
  quests: [quest({}), quest({ id: "d", title: "Draft quest", audience: { kind: "none" } })],
  npcs: [
    { id: "n", name: "Oda Brand", description: "", locationId: "town", visible: true, barterAllowed: false, controllerPurseId: null, dmNotes: "Wants revenge.\nMore" },
    { id: "x", name: "Old Mara", description: "", locationId: "town", visible: true, barterAllowed: false, controllerPurseId: null, deceased: {} },
  ],
  places: [{ id: "town", name: "Reedholm", kind: "town" as const, parentId: null, description: "" }],
  catalog: [
    { id: "a", name: "Jade charm", category: "curios" as const, rarity: "common" as const, baseCopper: 10, notes: "", origin: "hand" as const, service: false },
    { id: "b", name: "Secret relic", category: "curios" as const, rarity: "common" as const, baseCopper: 10, notes: "", origin: "hand" as const, service: false, generator: false as const },
  ],
  tier: 1 as const,
};

test("suggestions come from the campaign; drafts, hidden objectives, the dead and unticked items stay out", () => {
  assert.deepEqual(openQuests(src.quests).map((q) => q.title), ["The Jade Idol"]);
  for (let seed = 0; seed < 20; seed += 1) {
    const all = PREP_STEPS.map((s) => suggest(s.key, src, rngFrom(seed))).join("\n");
    assert.ok(all.includes("Alwen"));
    assert.ok(all.includes('a clue toward "Find the idol"'));
    assert.ok(!all.includes("Secret: the priest lies"));
    assert.ok(!all.includes("Draft quest"));
    assert.ok(!all.includes("Old Mara"));
    assert.ok(!all.includes("Secret relic"));
    assert.equal(suggest("secrets", src, rngFrom(seed)).split("\n").length, 10);
  }
  assert.match(suggest("npcs", src, rngFrom(1)), /Oda Brand: Wants revenge\./);
});

test("the prep saves as one DM-only journal entry, with the attribution", () => {
  const notes = Object.fromEntries(PREP_STEPS.map((s) => [s.key, `notes for ${s.key}`])) as PrepNotes;
  const text = prepText(notes);
  assert.ok(text.includes("Create a strong start\nnotes for start"));
  assert.match(text, /CC BY 4\.0/);
  const dm: CloudSeat = { id: "dm", token: "dm", name: "DM", role: "dm", purseIds: [] };
  const hero: CloudSeat = { id: "h", token: "h", name: "Hero", role: "player", purseIds: ["hero"] };
  const t0 = { ...emptyCloudTable(), purses: [{ id: "hero", name: "Alwen", kind: "character" as const, coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } }] };
  const cmd = { id: "prep", kind: "journal-note" as const, title: "Session prep", text, visibility: "dm" as const, purseId: "", reportIds: [] };
  const t = applyCommand(t0, dm, cmd);
  assert.equal(t.journal!.entries!.length, 1);
  assert.equal(projectRecord(t, hero).journal!.entries?.length ?? 0, 0);
  assert.throws(() => applyCommand(t0, hero, cmd));
});
