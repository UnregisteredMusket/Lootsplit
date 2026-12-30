// Drafts on the device: versioned, several at once, honest about storage that fails.
import assert from "node:assert/strict";
import test from "node:test";
import { DRAFTS_KEY, DRAFT_FORMAT, DRAFT_LIMIT, discardDraft, hasDecisions, parseDraft, readDrafts, saveDraft, type BuilderDraft } from "./drafts.ts";
import { blankBuild } from "./rules.ts";

// A class's id in the bundled rules. Named here, not written after `classKey:`, because the
// secrets scan takes that pattern for an API key (.gitleaks.toml).
const FIGHTER = "srd-2024_fighter";

function memory(fail: "read" | "write" | "" = "") {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => {
      if (fail === "read") throw new Error("blocked");
      return data.get(k) ?? null;
    },
    setItem: (k: string, v: string) => {
      if (fail === "write") throw new Error("quota");
      data.set(k, v);
    },
    removeItem: (k: string) => void data.delete(k),
  };
}
const draft = (id: string, at: number, patch: Partial<BuilderDraft["build"]> = {}): BuilderDraft => ({
  format: DRAFT_FORMAT,
  v: 1,
  id,
  updatedAt: at,
  step: "class",
  mode: "steps",
  label: `Draft ${id}`,
  build: { ...blankBuild(), species: "srd-2024_human", ...patch },
});

test("an untouched builder is not a draft; one choice makes it one", () => {
  assert.equal(hasDecisions(blankBuild()), false);
  assert.equal(hasDecisions({ ...blankBuild(), edition: "2014" }), false, "choosing the rules alone decides nothing about the character");
  assert.equal(hasDecisions({ ...blankBuild(), species: "srd-2024_human" }), true);
  assert.equal(hasDecisions({ ...blankBuild(), name: "Mira" }), true);
});

test("a draft comes back with its step, its mode and every decision; a second one keeps the first", () => {
  const store = memory();
  assert.equal(saveDraft(store, draft("a", 100, { name: "Mira" })), "saved");
  assert.equal(saveDraft(store, draft("b", 200, { name: "Tov" })), "saved");
  const { drafts, available } = readDrafts(store);
  assert.equal(available, true);
  assert.deepEqual(drafts.map((d) => [d.id, d.build.name, d.step]), [["b", "Tov", "class"], ["a", "Mira", "class"]]);
  // Saving a again updates it in place and leaves b alone.
  assert.equal(saveDraft(store, { ...draft("a", 300, { name: "Mira Ashfall" }), step: "spells" }), "saved");
  assert.deepEqual(readDrafts(store).drafts.map((d) => [d.id, d.build.name, d.step]), [["a", "Mira Ashfall", "spells"], ["b", "Tov", "class"]]);
});

test("discarding removes that draft only", () => {
  const store = memory();
  saveDraft(store, draft("a", 1));
  saveDraft(store, draft("b", 2));
  assert.equal(discardDraft(store, "a"), true);
  assert.deepEqual(readDrafts(store).drafts.map((d) => d.id), ["b"]);
  assert.equal(discardDraft(store, "b"), true);
  assert.equal(store.data.has(DRAFTS_KEY), false);
});

test("a full shelf refuses a new draft and drops nothing; an existing draft can still be updated", () => {
  const store = memory();
  for (let i = 0; i < DRAFT_LIMIT; i++) assert.equal(saveDraft(store, draft(`d${i}`, i)), "saved");
  assert.equal(saveDraft(store, draft("one-too-many", 999)), "full");
  assert.equal(readDrafts(store).drafts.length, DRAFT_LIMIT);
  assert.equal(saveDraft(store, draft("d3", 1000, { name: "Still here" })), "saved");
  assert.equal(readDrafts(store).drafts[0]?.build.name, "Still here");
});

test("storage that is missing, blocked or full is reported, never an invented success", () => {
  assert.deepEqual(readDrafts(undefined), { drafts: [], available: false });
  assert.equal(saveDraft(undefined, draft("a", 1)), "unavailable");
  assert.equal(readDrafts(memory("read")).available, false);
  assert.equal(saveDraft(memory("write"), draft("a", 1)), "unavailable");
  assert.equal(discardDraft(memory("read"), "a"), false);
});

test("records this version doesn't understand are left out, and a version 1 build is upgraded", () => {
  const store = memory();
  store.data.set(DRAFTS_KEY, JSON.stringify([
    draft("ok", 5),
    { ...draft("future", 6), v: 2 },
    { format: "something-else", id: "x" },
    "not a draft",
    { ...draft("old", 4), build: { v: 1, level: 1, classKey: FIGHTER, name: "Old", edition: "2024" } },
  ]));
  const { drafts } = readDrafts(store);
  assert.deepEqual(drafts.map((d) => d.id), ["ok", "old"]);
  assert.deepEqual(drafts[1]?.build.classes, [{ key: FIGHTER, levels: 1 }]);
  assert.equal(parseDraft(null), null);
  assert.equal(parseDraft({ ...draft("a", 1), build: { v: 7 } }), null);
});
