// Prepare a session (owner, 2026-12-08: generators, no AI): suggestions come from this campaign,
// hidden objectives and unticked items stay out, and the prep is one DM-only journal entry.
import assert from "node:assert/strict";
import test from "node:test";
import { openQuests, PREP_ATTRIBUTION, PREP_LIMIT, PREP_STEPS, prepOver, prepText, stepsToSuggest, suggest, type PrepNotes } from "./session-prep.ts";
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

// Desktop review S02: eight answers of 3,000 characters pass the journal's 12,000, and the entry
// used to be cut there while the screen said it had saved.
test("a prep past the journal's limit is never cut: it is measured, and the last line survives what fits", () => {
  const blank = Object.fromEntries(PREP_STEPS.map((s) => [s.key, ""])) as PrepNotes;
  const fixed = prepText(blank).length; // titles, separators, "-" placeholders and the attribution
  const lastKey = PREP_STEPS[PREP_STEPS.length - 1].key;
  const filled = (total: number): PrepNotes => {
    // The last step's answer replaces its one-character "-" placeholder.
    const room = total - (fixed - 1);
    return { ...blank, [lastKey]: `${"x".repeat(room - 8)}THE END.` };
  };
  for (const total of [PREP_LIMIT - 1, PREP_LIMIT]) {
    const notes = filled(total);
    assert.equal(prepText(notes).length, total);
    assert.equal(prepOver(notes), 0);
    assert.ok(prepText(notes).includes("THE END."));
    assert.ok(prepText(notes).endsWith(PREP_ATTRIBUTION));
  }
  const over = filled(PREP_LIMIT + 1);
  assert.equal(prepOver(over), 1);
  // Nothing is dropped from the text itself: the screen refuses the save instead.
  assert.equal(prepText(over).length, PREP_LIMIT + 1);
  assert.ok(prepText(over).endsWith(PREP_ATTRIBUTION));
  // Counted as the command counts: an emoji is two units, an accented letter one, a line break one.
  assert.equal(prepText({ ...blank, [lastKey]: "é\n🎲" }).length, fixed - 1 + 4);
  // Eight full answers are well past the limit.
  const full = Object.fromEntries(PREP_STEPS.map((s) => [s.key, "y".repeat(3000)])) as PrepNotes;
  assert.equal(prepOver(full), prepText(full).length - PREP_LIMIT);
  assert.ok(prepOver(full) > 11000);
});

// Desktop review S03: "Suggest every step" used to replace all eight answers at once.
test("Suggest every step fills only the steps left empty", () => {
  const blank = Object.fromEntries(PREP_STEPS.map((s) => [s.key, ""])) as PrepNotes;
  assert.deepEqual(stepsToSuggest(blank), PREP_STEPS.map((s) => s.key));
  const two = { ...blank, [PREP_STEPS[0].key]: "My own opening.", [PREP_STEPS[3].key]: "  \n" } as PrepNotes;
  const keys = stepsToSuggest(two);
  assert.ok(!keys.includes(PREP_STEPS[0].key));
  assert.ok(keys.includes(PREP_STEPS[3].key), "a step holding only spaces counts as empty");
  assert.equal(keys.length, PREP_STEPS.length - 1);
  // With every step written there is nothing empty: all eight, which the screen confirms first.
  const all = Object.fromEntries(PREP_STEPS.map((s) => [s.key, "written"])) as PrepNotes;
  assert.equal(stepsToSuggest(all).length, PREP_STEPS.length);
});
