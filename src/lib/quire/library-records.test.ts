import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { emptyCloudTable } from "./cloud.ts";
import { readJournal } from "./journal.ts";
import {
  arrangeLibraryRecords,
  libraryConnections,
  libraryGraph,
  libraryKeyFromHref,
  recordSummary,
  libraryRecords,
  libraryRecordKey,
  libraryRecordHref,
  searchLibraryRecords,
} from "./library-records.ts";
import { readResourcePack } from "./resource-packs.ts";
const dm = { role: "dm" as const, purseIds: [] },
  player = { role: "player" as const, purseIds: ["hero"] };
function fixture() {
  const table = emptyCloudTable();
  const pack = readResourcePack(
    readFileSync(new URL("../../../docs/examples/resource-pack.json", import.meta.url), "utf8"),
  );
  table.journal = readJournal({
    market: {
      currentLocationId: "city",
      locations: [
        { id: "region", kind: "region", parentId: null, name: "Valika", description: "North" },
        {
          id: "city",
          kind: "city",
          parentId: "region",
          name: "Erlefurt",
          description: "A trading town",
        },
      ],
    },
    resourceLibrary: {
      packs: [pack, { ...pack, id: "second-pack", title: "Other source", revision: "2" }],
    },
    world: {
      npcs: [
        {
          id: "npc",
          name: "Jarl Birger",
          description: "Summerhelm's ruler",
          locationId: "city",
          visible: true,
          barterAllowed: true,
          controllerPurseId: null,
        },
        {
          id: "hidden",
          name: "Hidden NPC",
          description: "Secret plot",
          locationId: "city",
          visible: false,
          barterAllowed: false,
          controllerPurseId: null,
        },
      ],
      maps: [
        {
          id: "map",
          name: "Atlas",
          image: "data:image/png;base64,AAAA",
          visible: true,
          locationId: "region",
          anchors: [],
          markers: [
            {
              id: "marker",
              label: "Secret marker",
              description: "Secret passage",
              x: 0.5,
              y: 0.5,
              visibility: "dm",
            },
          ],
        },
      ],
    },
  });
  return table;
}
test("Library identities distinguish imported packs/revisions and duplicate names", () => {
  const rows = libraryRecords(fixture(), dm);
  const creatures = rows.filter((r) => r.name === "Reed Guardian");
  assert.equal(creatures.length, 2);
  assert.notEqual(creatures[0].key, creatures[1].key);
  assert.ok(creatures[0].description.includes("Reed Lash"));
  assert.ok(
    creatures[0].fields.some(
      ([label, value]) => label === "Sources" && value.includes("PDF p. 12"),
    ),
  );
  const key = libraryRecordKey("resource", "pack/[1]", "revision & 2", "entry?quoted");
  assert.equal(
    new URL(
      libraryRecordHref("resource", "pack/[1]", "revision & 2", "entry?quoted"),
      "https://lootsplit.invalid",
    ).searchParams.get("record"),
    key,
  );
});
test("Library exposes only permitted live records and keeps source packs/catalog private", () => {
  const rows = libraryRecords(fixture(), player, [
    {
      id: "secret-item",
      name: "Secret catalog item",
      category: "general",
      rarity: "common",
      baseCopper: 1,
      notes: "DM only",
      origin: "hand",
      service: false,
    },
  ]);
  assert.ok(rows.some((r) => r.key === libraryRecordKey("npc", "npc")));
  assert.ok(
    !rows.some(
      (r) => r.name.includes("Hidden") || r.name.includes("Secret") || r.kind === "Monster",
    ),
  );
  const table = fixture();
  table.journal!.market!.currentLocationId = null;
  assert.ok(!libraryRecords(table, player).some((r) => r.kind === "NPC"));
});
test("Library search finds names, descriptions, hierarchy and types with accents and separate words", () => {
  const rows = libraryRecords(fixture(), dm);
  assert.equal(searchLibraryRecords(rows, "  Valika   Erlefurt ", "Location").length, 1);
  assert.equal(searchLibraryRecords(rows, "SUMMERHELM")[0].name, "Jarl Birger");
  assert.equal(searchLibraryRecords([{ ...rows[0], name: "Dämmerich" }], "dammerich").length, 1);
  assert.equal(searchLibraryRecords(rows, "marsh", "Monster").length, 2);
});
test("Entries reflect saved edits without mutating or duplicating source data", () => {
  const table = fixture(),
    before = JSON.stringify(table);
  libraryRecords(table, dm);
  assert.equal(JSON.stringify(table), before);
  table.journal!.world!.npcs[0].description = "Updated lore";
  assert.equal(
    libraryRecords(table, dm).find((r) => r.key === libraryRecordKey("npc", "npc"))!.description,
    "Updated lore",
  );
  const entry = libraryRecords(table, dm).find((r) => r.key === libraryRecordKey("npc", "npc"))!;
  assert.equal(
    new URL(
      entry.links.find((l) => l.name === "Interact with this NPC")!.href,
      "https://lootsplit.invalid",
    ).searchParams.get("npc"),
    "npc",
  );
});

/** The fixture with a shop, a quest, a pack-named place without a description, and a hidden keeper. */
function connected() {
  const table = fixture();
  table.journal!.market!.locations.push(
    { id: "marsh", kind: "region", parentId: null, name: "Synthetic Marsh", description: "" },
    { id: "dock", kind: "area", parentId: "city", name: "Erlefurt Docks", description: "Wet planks." },
  );
  table.shops = [
    { id: "smith", name: "Birger's Forge", keeper: "Jarl Birger", place: "", category: "smith", notes: "Hot iron.", locationId: "dock", closed: false } as never,
    { id: "den", name: "Quiet Den", keeper: "Hidden NPC", place: "", category: "general", notes: "", locationId: "dock", closed: false } as never,
  ];
  (table.journal as { quests?: unknown }).quests = {
    quests: [
      {
        id: "q-open", title: "Birger's Errand", status: "active", audience: { kind: "party" }, summary: "Fetch iron for the Jarl.", giverNpcId: "npc",
        locationIds: ["dock"], markers: [], areas: [], objectives: [], rewardLinks: [], log: [], createdAt: 1, updatedAt: 1, editedAt: 1, revision: 0,
      },
    ],
  };
  return table;
}

test("Connections: each entry links its place, keeper, giver and parent; both ways; only readable entries", () => {
  const rows = libraryRecords(connected(), dm);
  const forge = rows.find((r) => r.key === libraryRecordKey("shop", "smith"))!;
  assert.deepEqual(forge.relations.map((x) => [x.label, x.key]), [
    ["In", libraryRecordKey("location", "dock")],
    ["Kept by", libraryRecordKey("npc", "npc")],
  ]);
  const quest = rows.find((r) => r.kind === "Quest")!;
  assert.deepEqual(quest.relations.map((x) => x.label), ["Given by", "Where"]);
  // The Jarl: the forge he keeps and the quest he gives point at him.
  const { into } = libraryConnections(rows, libraryRecordKey("npc", "npc"));
  assert.deepEqual(into.map((i) => i.record.name).sort(), ["Birger's Errand", "Birger's Forge"]);
  // A player never sees the hidden keeper, nor a link to them.
  const seen = libraryRecords(connected(), player);
  const den = seen.find((r) => r.key === libraryRecordKey("shop", "den"));
  assert.ok(!den || den.relations.every((x) => !x.key.includes("hidden")));
  assert.ok(seen.every((r) => r.relations.every((x) => seen.some((y) => y.key === x.key))), "links only between readable entries");
  // A draft quest never reaches a player, even from a table that wasn't projected.
  const withDraft = connected();
  (withDraft.journal as { quests: { quests: { audience: unknown }[] } }).quests.quests[0]!.audience = { kind: "none" };
  assert.ok(!libraryRecords(withDraft, player).some((r) => r.kind === "Quest"));
  assert.ok(libraryRecords(withDraft, dm).some((r) => r.kind === "Quest"));
  assert.ok(!JSON.stringify(seen).includes("Hidden NPC\",\"kind\":\"NPC"));
});

test("A place without a description shows its pack's text to the DM only", () => {
  const marsh = (rows: ReturnType<typeof libraryRecords>) => rows.find((r) => r.key === libraryRecordKey("location", "marsh"))!;
  const forDm = marsh(libraryRecords(connected(), dm));
  assert.ok(forDm.description.length > 0);
  assert.ok(forDm.fields.some(([label, value]) => label === "Description" && value.includes("DM only")));
  assert.ok(forDm.relations.some((x) => x.label === "Source text"));
  assert.equal(marsh(libraryRecords(connected(), player))?.description ?? "", "");
});

test("Summaries, sorting by place, In a place and the connections graph", () => {
  assert.equal(recordSummary({ description: "Short." }), "Short.");
  const long = `${"The tide is high. ".repeat(10)}And then the long part goes on and on without stopping anywhere soon at all.`;
  assert.ok(recordSummary({ description: long }, 120).length <= 120);
  assert.ok(recordSummary({ description: long }, 120).endsWith("."));
  const table = connected();
  const rows = libraryRecords(table, dm);
  const market = table.journal!.market as never;
  const inCity = arrangeLibraryRecords(rows, { within: "city", market });
  assert.ok(inCity.some((r) => r.name === "Birger's Forge"), "a shop in a district of the city");
  assert.ok(!inCity.some((r) => r.name === "Synthetic Marsh"));
  const byPlace = arrangeLibraryRecords(rows, { sort: "place", market });
  assert.ok(byPlace.findIndex((r) => r.name === "Birger's Forge") < byPlace.findIndex((r) => r.kind === "Item" || r.kind === "Monster"), "no place sorts last");
  const graph = libraryGraph(rows, libraryRecordKey("npc", "npc"));
  assert.equal(graph.nodes.find((n) => n.ring === 0)!.record.name, "Jarl Birger");
  assert.deepEqual(graph.nodes.filter((n) => n.ring === 1).map((n) => n.record.name).sort(), ["Birger's Errand", "Birger's Forge", "Erlefurt"]);
  const two = libraryGraph(rows, libraryRecordKey("npc", "npc"), { depth: 2 });
  assert.ok(two.nodes.some((n) => n.ring === 2 && n.record.name === "Erlefurt Docks"));
  const hidden = libraryGraph(rows, libraryRecordKey("npc", "npc"), { hiddenKinds: new Set(["Quest"]) });
  assert.ok(!hidden.nodes.some((n) => n.record.kind === "Quest"));
  const capped = libraryGraph(rows, libraryRecordKey("location", "dock"), { limit: 1 });
  assert.equal(capped.nodes.length, 2);
  assert.ok(capped.more > 0);
  assert.equal(libraryKeyFromHref(libraryRecordHref("npc", "npc")), libraryRecordKey("npc", "npc"));
  assert.equal(libraryKeyFromHref("/maps?map=x"), undefined);
});
