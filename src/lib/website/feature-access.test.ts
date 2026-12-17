// Access audit guard (owner, 2026-12-17): every feature in the catalog says how each role reaches
// it, and every compass selection it names still exists. See feature-access.ts.
import assert from "node:assert/strict";
import test from "node:test";
import { FEATURE_AREAS } from "./feature-catalog.ts";
import { FEATURE_ACCESS } from "./feature-access.ts";
import { compassScreens } from "../quire/compass.ts";

const catalog = FEATURE_AREAS.flatMap((area) => [...area.major, ...area.minor]);
const WAYS = /^(ring:[\w-]+|in:[\w-]+|home|gear|header|web|always|seen|none)$/;

test("every catalog feature is listed once, and nothing is listed that the catalog lacks", () => {
  const listed = FEATURE_ACCESS.map(([title]) => title);
  assert.equal(new Set(listed).size, listed.length, "a feature is listed twice");
  assert.deepEqual(
    catalog.map((f) => f.title).filter((t) => !listed.includes(t)),
    [],
    "catalog features with no way in recorded: add them to feature-access.ts",
  );
  assert.deepEqual(
    listed.filter((t) => !catalog.some((f) => f.title === t)),
    [],
    "feature-access.ts lists features the catalog no longer has",
  );
});

test("every way in names a selection that role's compass still has", () => {
  const ids = { dm: new Set(compassScreens(true).map((s) => s.id)), player: new Set(compassScreens(false).map((s) => s.id)) };
  for (const [title, dm, player] of FEATURE_ACCESS)
    for (const [role, way] of [["dm", dm], ["player", player]] as const) {
      assert.match(way, WAYS, `${title} (${role}): ${way}`);
      const id = /^(?:ring|in):(.+)$/.exec(way)?.[1];
      if (id) assert.ok(ids[role].has(id), `${title}: the ${role} compass has no "${id}" selection any more`);
    }
});

test("the DM reaches every feature, and a DM tool is never offered to players", () => {
  for (const [title, dm, player] of FEATURE_ACCESS) {
    const feature = catalog.find((f) => f.title === title)!;
    if (title !== "Player downtime" && title !== "Player encounter view")
      assert.notEqual(dm, "none", `${title}: the DM has no way in`);
    const dmTool = feature.dm === true || /\(DM\)$/.test(title);
    if (dmTool) assert.ok(["none", "seen"].includes(player), `${title} is a DM tool but players are given "${player}"`);
    else assert.notEqual(player, "none", `${title} is for players too, but they have no way in`);
  }
});
