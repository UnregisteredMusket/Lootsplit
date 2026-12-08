// NPC generator (owner, 2026-12-08: no AI; Open5e and Lootsplitter's own database) and NPC DM
// notes (tabletop protocol 37).
import assert from "node:assert/strict";
import test from "node:test";
import { generateNpc, NPC_ROLES, statLine } from "./npc-generator.ts";
import { rngFrom } from "./names.ts";
import { emptyCloudTable, type CloudSeat, type CloudTable } from "./cloud.ts";
import { applyCommand } from "./commands.ts";
import { readJournal } from "./journal.ts";
import { readWorld, type Npc } from "./world-schema.ts";
import { projectRecord } from "./session-records.ts";
import { tableForProtocol, tabletopResponse } from "./tabletop-protocol.ts";
import type { CatalogItem, Lexeme } from "./types.ts";

const item = (id: string, extra: Partial<CatalogItem> = {}): CatalogItem => ({
  id, name: id, category: "smith", rarity: "common", baseCopper: 500, notes: "", origin: "hand", service: false, ...extra,
});
const catalog = [
  item("Spear"),
  item("Shield"),
  item("Hidden blade", { generator: false }),
  item("Flame tongue", { rarity: "magic" }),
  item("Bread", { category: "provisions", baseCopper: 2 }),
];
const lexicon: Lexeme[] = [{ id: "1", name: "Itzel Vane", kind: "person", bookId: "", notes: "", list: "Canopy" }];

test("the same seed gives the same NPC; a list names it; goods are only generator items in reach", () => {
  const a = generateNpc({ roleId: "guard", goods: 6, nameList: "Canopy", tags: ["Jungle Saga"] }, { lexicon, catalog }, rngFrom(7));
  const b = generateNpc({ roleId: "guard", goods: 6, nameList: "Canopy", tags: ["Jungle Saga"] }, { lexicon, catalog }, rngFrom(7));
  assert.deepEqual(a, b);
  assert.equal(a.name, "Itzel Vane");
  assert.deepEqual(a.tags, ["Guard", "Jungle Saga"]);
  const names = a.inventory.map((l) => l.name).sort();
  assert.deepEqual(names, ["Bread", "Shield", "Spear"]);
  assert.ok(a.copper >= 10 && a.copper <= 200 && Number.isSafeInteger(a.copper));
  assert.match(a.dmNotes, /^Wants .+ Secret: .+ Stat block: Guard \(SRD\)\.$/);
  assert.ok(!a.description.includes(a.secret));
  // A princely guard may carry the magic sword; the unticked blade never appears.
  for (let seed = 0; seed < 40; seed += 1) {
    const rich = generateNpc({ roleId: "guard", wealth: "princely", goods: 6 }, { lexicon, catalog }, rngFrom(seed));
    assert.ok(!rich.inventory.some((l) => l.name === "Hidden blade"));
  }
  assert.ok(
    generateNpc({ roleId: "guard", wealth: "princely", goods: 6 }, { lexicon, catalog }, rngFrom(3)).inventory.some(
      (l) => l.name === "Flame tongue",
    ),
  );
  assert.equal(statLine(NPC_ROLES[0]!, ["AC 10", "HP 4", "CR 0"]), "Stat block: Commoner (SRD; Open5e: AC 10, HP 4, CR 0).");
});

const dm: CloudSeat = { id: "dm", token: "dm", name: "DM", role: "dm", purseIds: [] };
const hero: CloudSeat = { id: "h", token: "h", name: "Hero", role: "player", purseIds: ["hero"] };
function room(): CloudTable {
  const t: CloudTable = {
    ...emptyCloudTable(),
    purses: [{ id: "hero", name: "Alwen", kind: "character", coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } }],
    journal: readJournal({
      market: {
        currentLocationId: "town",
        locations: [
          { id: "vale", name: "Vale", kind: "region", parentId: null, description: "" },
          { id: "town", name: "Reedholm", kind: "town", parentId: "vale", description: "" },
        ],
      },
    }),
  };
  const draft = generateNpc({ roleId: "spy", goods: 0 }, { lexicon, catalog }, rngFrom(2));
  const npc: Npc = {
    id: "gen", name: draft.name, description: draft.description, locationId: "town", visible: true,
    barterAllowed: false, controllerPurseId: null, tags: draft.tags, dmNotes: draft.dmNotes,
  };
  return applyCommand(t, dm, { id: "create", kind: "npc-create", npc, copper: draft.copper, inventory: draft.inventory });
}

test("DM notes never reach players, even for a visible NPC", () => {
  const t = room();
  const npc = readWorld(t.journal!.world).npcs[0]!;
  assert.ok(npc.dmNotes?.includes("Secret:"));
  const seen = readWorld(projectRecord(t, hero).journal!.world).npcs[0]!;
  assert.equal(seen.dmNotes, undefined);
  assert.ok(!JSON.stringify(projectRecord(t, hero)).includes("Secret:"));
});

test("apps before protocol 37 read NPCs without DM notes, and their saves keep them", () => {
  let t = room();
  const old = readWorld(tableForProtocol(t, 36).journal!.world).npcs[0]!;
  assert.equal(old.dmNotes, undefined);
  assert.deepEqual(old.tags, readWorld(t.journal!.world).npcs[0]!.tags);
  t = applyCommand(t, dm, { id: "old-save", kind: "npc-save", before: old, npc: { ...old, description: "Edited by an older app" } });
  assert.match(readWorld(t.journal!.world).npcs[0]!.dmNotes ?? "", /Secret:/);
  const notes = readWorld(t.journal!.world).npcs[0]!;
  assert.throws(() =>
    tabletopResponse({ table: t, draft: JSON.stringify([{ id: "d", kind: "npc-save", before: notes, npc: notes }]) }, 36),
  );
  // A current app clears the notes by leaving them out.
  const { dmNotes: _gone, ...cleared } = notes;
  t = applyCommand(t, dm, { id: "clear", kind: "npc-save", before: notes, npc: cleared });
  assert.equal(readWorld(t.journal!.world).npcs[0]!.dmNotes, undefined);
});
