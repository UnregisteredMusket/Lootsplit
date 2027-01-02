import assert from "node:assert/strict";
import test from "node:test";
import {
  dropQuestDraft,
  forgetQuestDraftMemory,
  keepQuestDraft,
  keptQuestDrafts,
  NEW_QUEST_DRAFT,
  QUEST_DRAFT_LIMIT,
  questDraftsKey,
  subscribeQuestDrafts,
  type KeptQuestDraft,
} from "./quest-drafts.ts";
import type { QuestDraft } from "./quests-schema.ts";

const fakeStore = () => {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
    removeItem: (k: string) => void items.delete(k),
  };
};
const draft = (title: string, objective = ""): QuestDraft => ({
  title,
  summary: "",
  category: "",
  arc: "",
  after: [],
  locationIds: [],
  markers: [],
  areas: [],
  objectives: objective ? [{ id: "o1", text: objective, hidden: true }] : [],
});
const kept = (title: string, objective = "", at = 1, revision: number | null = null): KeptQuestDraft => ({ draft: draft(title, objective), revision, at });

// Desktop review Q01: write a title and a private objective, go to Connections and back, open
// another quest, return, reload: both fields are still there, and no other campaign or seat sees them.
test("an unsaved quest comes back after the editor is removed and after a reload", () => {
  forgetQuestDraftMemory();
  const store = fakeStore();
  const key = questDraftsKey("campaign-a");
  assert.equal(key, "quire.quest-drafts.v1.campaign-a.dm");
  assert.deepEqual(keptQuestDrafts(key, store), {});

  keepQuestDraft(key, NEW_QUEST_DRAFT, kept("The Drowned Bell", "The abbot is the thief"), store);
  // The editor is removed and made again (List to Connections and back, another quest opened).
  assert.equal(keptQuestDrafts(key, store)[NEW_QUEST_DRAFT]?.draft.title, "The Drowned Bell");
  // A reload: memory is gone, the tab's storage is not.
  forgetQuestDraftMemory();
  const back = keptQuestDrafts(key, store)[NEW_QUEST_DRAFT];
  assert.equal(back?.draft.title, "The Drowned Bell");
  assert.deepEqual(back?.draft.objectives, [{ id: "o1", text: "The abbot is the thief", hidden: true }]);

  // Another campaign in the same tab reads nothing of it, and the key names the DM role.
  assert.deepEqual(keptQuestDrafts(questDraftsKey("campaign-b"), store), {});
  assert.equal([...store.items.keys()].every((k) => k.endsWith(".dm")), true);

  // Saved or deliberately discarded: only that draft goes.
  keepQuestDraft(key, "quest-1", kept("Edited title", "", 2, 4), store);
  dropQuestDraft(key, NEW_QUEST_DRAFT, store);
  assert.deepEqual(Object.keys(keptQuestDrafts(key, store)), ["quest-1"]);
  assert.equal(keptQuestDrafts(key, store)["quest-1"]?.revision, 4);
  dropQuestDraft(key, "quest-1", store);
  assert.deepEqual(keptQuestDrafts(key, store), {});
  assert.equal(store.items.has(key), false, "nothing is left in storage once nothing is kept");
});

test("kept drafts tell their listeners, keep a stable snapshot and survive a device that refuses the write", () => {
  forgetQuestDraftMemory();
  const store = fakeStore();
  const key = questDraftsKey("campaign-c");
  let told = 0;
  const stop = subscribeQuestDrafts(() => told++);
  keepQuestDraft(key, "q", kept("One"), store);
  const first = keptQuestDrafts(key, store);
  keepQuestDraft(key, "q", kept("One", "", 99), store); // the same edits again: nothing changes
  assert.equal(keptQuestDrafts(key, store), first, "the same object until something changes");
  assert.equal(told, 1);
  keepQuestDraft(key, "q", kept("Two"), store);
  assert.equal(told, 2);
  stop();
  keepQuestDraft(key, "q", kept("Three"), store);
  assert.equal(told, 2);

  // A device that refuses the write keeps the draft in memory for this visit.
  forgetQuestDraftMemory();
  const refusing = { getItem: () => null, setItem: () => { throw new Error("quota"); }, removeItem: () => undefined };
  keepQuestDraft(key, "q", kept("Kept anyway"), refusing);
  assert.equal(keptQuestDrafts(key, refusing)["q"]?.draft.title, "Kept anyway");

  // Unreadable or misshapen storage is left out, never thrown at the screen.
  forgetQuestDraftMemory();
  const odd = fakeStore();
  odd.items.set(key, JSON.stringify({ good: kept("Good"), bad: { draft: { title: 5 } }, worse: "text" }));
  assert.deepEqual(Object.keys(keptQuestDrafts(key, odd)), ["good"]);
  forgetQuestDraftMemory();
  odd.items.set(key, "{not json");
  assert.deepEqual(keptQuestDrafts(key, odd), {});
});

test("storage holds the newest drafts up to the limit; older ones stay in memory for the visit", () => {
  forgetQuestDraftMemory();
  const store = fakeStore();
  const key = questDraftsKey("campaign-d");
  for (let i = 0; i < QUEST_DRAFT_LIMIT + 3; i++) keepQuestDraft(key, `q${i}`, kept(`Quest ${i}`, "", i + 1), store);
  assert.equal(Object.keys(keptQuestDrafts(key, store)).length, QUEST_DRAFT_LIMIT + 3, "all are kept for this visit");
  const stored = Object.keys(JSON.parse(store.items.get(key) ?? "{}"));
  assert.equal(stored.length, QUEST_DRAFT_LIMIT);
  assert.equal(stored.includes("q0"), false, "the oldest are the ones not stored");
  assert.equal(stored.includes(`q${QUEST_DRAFT_LIMIT + 2}`), true);
});
