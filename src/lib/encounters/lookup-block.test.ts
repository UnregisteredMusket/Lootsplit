import assert from "node:assert/strict";
import test from "node:test";
import type { OpenEntry } from "../quire/open5e.ts";

const entry = (name: string, kind: OpenEntry["kind"] = "creatures", edition: OpenEntry["edition"] = "srd-2014"): OpenEntry => ({
  key: name.toLowerCase(), name, description: "", facts: [], copper: null, category: "other" as OpenEntry["category"], kind, edition, source: "", attribution: "", url: "",
});

test("a player cannot look up a creature that is in the running encounter", async () => {
  const { blockedCreatureNames, withoutBlocked, lookupName } = await import("./lookup-block.ts");
  assert.equal(lookupName("  Goblin   2 "), "goblin");
  assert.equal(lookupName("Goblin #3"), "goblin");
  assert.equal(lookupName("Adult Red Dragon"), "adult red dragon");
  const blocked = blockedCreatureNames(
    [
      {
        combatants: [
          { id: "a", name: "Goblin 2", sourceKey: "srd_goblin" },
          { id: "b", name: "The masked stranger", sourceKey: "srd_vampire" }, // renamed by the DM
          { id: "c", name: "Bandit Captain" }, // a pasted stat block: no source key
          { id: "party:1", name: "Mira Ashfall" },
        ],
      },
      {},
    ],
    { srdName: (key) => ({ srd_goblin: "Goblin", srd_vampire: "Vampire" })[key], partyIds: new Set(["party:1"]) },
  );
  assert.deepEqual([...blocked].sort(), ["bandit captain", "goblin", "the masked stranger", "vampire"]);
  const results = [
    entry("Goblin"),
    entry("Goblin", "creatures", "srd-2024"), // both rules editions
    entry("Goblin Boss"), // a different creature stays
    entry("Vampire"),
    entry("Vampire Spawn"),
    entry("Bandit Captain"),
    entry("Fireball", "spells"),
    entry("Goblin", "items"), // only creatures are held back
  ];
  assert.deepEqual(
    withoutBlocked(results, blocked).map((e) => `${e.name}/${e.kind}`),
    ["Goblin Boss/creatures", "Vampire Spawn/creatures", "Fireball/spells", "Goblin/items"],
  );
  // No encounter: everything.
  assert.equal(withoutBlocked(results, blockedCreatureNames([])).length, results.length);
});
