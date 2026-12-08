import assert from "node:assert/strict";
import test from "node:test";
import { groupNpcs } from "./npc-groups.ts";
import { readMarketLocations } from "./shop-locations.ts";
import type { Npc } from "./world-schema.ts";

const market = readMarketLocations({
  currentLocationId: "c",
  locations: [
    { id: "r", name: "Vale", kind: "region", parentId: null, description: "" },
    { id: "c", name: "Port", kind: "city", parentId: "r", description: "" },
    { id: "y", name: "Old Yard", kind: "area", parentId: "c", description: "", graveyard: true },
  ],
});
const npc = (id: string, extra: Partial<Npc> = {}): Npc => ({
  id, name: id, description: "", locationId: "c", visible: true, barterAllowed: false, controllerPurseId: null, ...extra,
});
const list = [
  npc("a", { tags: ["Guild", "Spy"] }),
  npc("b"),
  npc("c", { deceased: { graveyardId: "y" } }),
  npc("d", { deceased: {}, tags: ["Guild"] }),
];

test("tags group NPCs under each tag, the untagged last", () => {
  const g = groupNpcs(list, "tag", market);
  assert.deepEqual(g.map((x) => [x.title, x.npcs.map((n) => n.id)]), [
    ["Guild", ["a", "d"]],
    ["Spy", ["a"]],
    ["Untagged", ["b", "c"]],
  ]);
});

test("the living first, then each graveyard, then the dead with none", () => {
  const g = groupNpcs(list, "status", market);
  assert.deepEqual(g.map((x) => x.title), ["Living", `Graveyard: ${g[1]!.title!.slice(11)}`, "Deceased, no graveyard"]);
  assert.match(g[1]!.title!, /Old Yard/);
  assert.deepEqual(g[1]!.npcs.map((n) => n.id), ["c"]);
});

test("no grouping keeps the list as it is", () => {
  assert.deepEqual(groupNpcs(list, "none", market), [{ title: null, npcs: list }]);
});
