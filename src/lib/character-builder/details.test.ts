import assert from "node:assert/strict";
import { test } from "node:test";
import { ALIGNMENTS, DETAILS, detailsOf, keepSetDetails, withDetail } from "./details.ts";

test("a quick character's story seed reads as its details, the hook as the rest", () => {
  const seed = "Trait: Counts everything.\nIdeal: Fairness.\nBond: Owes the guild.\nFlaw: Never backs down.\nHook: A letter arrived.";
  assert.deepEqual(detailsOf(seed), {
    player: "",
    alignment: "",
    trait: "Counts everything.",
    ideal: "Fairness.",
    bond: "Owes the guild.",
    flaw: "Never backs down.",
    rest: "Hook: A letter arrived.",
  });
});

test("labels as people write them are read; a label written twice adds a line", () => {
  const d = detailsOf("player name:  Sam \nALIGNMENT: Lawful Good\nPersonality traits: Quiet.\nTraits: Watchful.\nIdeals: Order.\nBonds: The watch.\nFlaws: Stubborn.\n\nGrew up in the docks.");
  assert.equal(d.player, "Sam");
  assert.equal(d.alignment, "Lawful Good");
  assert.equal(d.trait, "Quiet.\nWatchful.");
  assert.equal(d.ideal, "Order.");
  assert.equal(d.bond, "The watch.");
  assert.equal(d.flaw, "Stubborn.");
  assert.equal(d.rest, "Grew up in the docks.");
});

test("a line that only looks like a label stays in the rest", () => {
  const d = detailsOf("Experience: 300\nBonded to the sea: yes\nTrait:");
  assert.equal(d.rest, "Experience: 300\nBonded to the sea: yes");
  assert.equal(d.trait, "");
});

test("changing a detail writes the labelled lines first and keeps everything else", () => {
  const before = "Trait: Counts everything.\nHook: A letter arrived.\nGrew up in the docks.";
  const after = withDetail(withDetail(before, "alignment", "Neutral"), "player", "Sam");
  assert.equal(after, "Player: Sam\nAlignment: Neutral\nTrait: Counts everything.\nHook: A letter arrived.\nGrew up in the docks.");
  // Two lines in one box are two labelled lines, and come back as two lines.
  const two = withDetail(after, "trait", "Counts everything.\n  Hums while working. \n");
  assert.equal(detailsOf(two).trait, "Counts everything.\nHums while working.");
  assert.match(two, /^Player: Sam\nAlignment: Neutral\nTrait: Counts everything\.\nTrait: Hums while working\.\nHook/);
  // Emptied: its line goes, nothing else moves.
  assert.equal(withDetail(two, "trait", " "), "Player: Sam\nAlignment: Neutral\nHook: A letter arrived.\nGrew up in the docks.");
  assert.equal(withDetail("", "flaw", ""), "");
});

test("every detail has its own line label, and the alignments are the nine and Unaligned", () => {
  assert.deepEqual(DETAILS.map((d) => d.key), ["player", "alignment", "trait", "ideal", "bond", "flaw"]);
  for (const d of DETAILS) assert.equal(detailsOf(`${d.line}: x`)[d.key], "x");
  assert.equal(ALIGNMENTS.length, 10);
  assert.equal(new Set(ALIGNMENTS).size, 10);
});

test("a new story keeps the player name and alignment that were set, and nothing else of the old one", () => {
  const old = "Player: Sam\nAlignment: Neutral Good\nTrait: Counts everything.\nHook: A letter arrived.";
  const next = "Trait: Hums while working.\nIdeal: Fairness.\nBond: My old unit.\nFlaw: Never asks for help.\nHook: A debt came due.";
  assert.equal(keepSetDetails(next, old), `Player: Sam\nAlignment: Neutral Good\n${next}`);
  // Nothing was set: the new story is as it was drawn. An empty new story keeps just the two.
  assert.equal(keepSetDetails(next, "Trait: Counts everything."), next);
  assert.equal(keepSetDetails("", old), "Player: Sam\nAlignment: Neutral Good");
  assert.equal(keepSetDetails("", ""), "");
});
