import { test } from "node:test";
import assert from "node:assert/strict";
import { campaignResourcePacks, readPackFile, describe, CAMPAIGN_BUNDLE_FORMAT } from "./campaign-pack-export.ts";
import { previewResourcePack, resourcePackSchema } from "./resource-packs.ts";
import { readJournal } from "./journal.ts";
import type { CloudTable } from "./cloud.ts";

const coins = (gp = 0) => ({ cp: 0, sp: 0, ep: 0, gp, pp: 0 });
const now = Date.UTC(2026, 11, 8, 12);

/** An invented campaign with one of everything (and a picture that must not be packed). */
function campaign(extra: { places?: number; ledger?: number; stock?: number } = {}): CloudTable {
  const places = [
    { id: "coast", name: "Grey Coast", kind: "region" as const, parentId: null, description: "Cold shore." },
    { id: "salt", name: "Saltmere", kind: "town" as const, parentId: "coast", description: "A fishing town." },
    { id: "harbour", name: "Saltmere Harbour", kind: "area" as const, parentId: "salt", description: "Boats." },
    ...Array.from({ length: extra.places ?? 0 }, (_, i) => ({ id: `r${i}`, name: `Region ${i}`, kind: "region" as const, parentId: null, description: `Region number ${i}.` })),
  ];
  return {
    purses: [
      { id: "fund", name: "Party fund", kind: "party", coins: coins(12) },
      { id: "wren", name: "Wren Alder", kind: "character", coins: coins(3), portrait: "data:image/png;base64,AAAA" },
      { id: "ida", name: "Ida Brack", kind: "character", control: "npc", nonParty: true, coins: coins(40) },
    ],
    holdings: [{ id: "h1", purseId: "wren", name: "Silver lantern", quantity: 1, copper: 2500, notes: "Dented." } as never],
    shops: [{ id: "nets", name: "Netmakers' Hall", keeper: "Ida Brack", place: "", category: "general", notes: "Rope and tar.", locationId: "harbour", sellRate: 1, buyRate: 0.5, wealth: "modest", priceScale: 1 } as never],
    stock: [
      { id: "st1", shopId: "nets", name: "Tarred rope", copper: 150, quantity: 12, notes: "", baseCopper: 100, rarity: "common", category: "general" } as never,
      ...Array.from({ length: extra.stock ?? 0 }, (_, i) => ({ id: `sx${i}`, shopId: "nets", name: `Net of the deep number ${i}`, copper: 10 + i, quantity: 1, notes: "Knotted by hand in the old style.", baseCopper: 10, rarity: "common", category: "general" }) as never),
    ],
    ledger: Array.from({ length: Math.max(2, extra.ledger ?? 0) }, (_, i) => ({ id: `l${i}`, at: now - (1000 - i) * 60000, purseId: i % 2 ? "wren" : "fund", shopId: i === 0 ? "nets" : null, summary: `Line ${i}: bought tar`, copper: -(i + 1) * 10 })),
    listings: [],
    loans: [],
    sheets: [],
    notes: [],
    journal: readJournal({
      sessions: [{ id: "s1", name: "Session 1", startedAt: now - 3600000, endedAt: now }],
      market: { currentLocationId: "salt", locations: places },
      world: {
        npcs: [
          { id: "ida", name: "Ida Brack", description: "Head netmaker.", locationId: "harbour", visible: true, barterAllowed: false, controllerPurseId: null },
          { id: "whisper", name: "The Whisper", description: "Smuggler.", locationId: "harbour", visible: false, barterAllowed: false, controllerPurseId: null },
        ],
        maps: [{ id: "chart", name: "Coast chart", image: "data:image/png;base64,AAAA", visible: true, locationId: "coast", type: "regional", anchors: [{ locationId: "salt", x: 0.4, y: 0.5 }], markers: [] }],
      },
      quests: {
        quests: [
          { id: "q1", title: "Mend the Sea Wall", status: "active", audience: { kind: "party" }, summary: "Ida needs hands.", giverNpcId: "ida", locationIds: ["harbour"], markers: [], areas: [], objectives: [{ id: "o1", text: "Find tar", state: "open" }], rewardText: "Ten gold", dmNotes: "Secret: the wall is cursed.", rewardLinks: [], log: [], createdAt: now, updatedAt: now, editedAt: now, revision: 0 },
        ],
      },
      entries: [{ id: "e1", at: now, authorId: "wren", purseId: "wren", visibility: "party", title: "Arrival", text: "We came to Saltmere.", reportIds: [] }],
      downtimePrompt: { enabled: true, days: 7 },
    }),
  } as unknown as CloudTable;
}

test("the whole campaign becomes valid resource packs another campaign can import", () => {
  const bundle = campaignResourcePacks({
    name: "Saltmere Saga",
    exportedAt: now,
    table: campaign(),
    catalog: [{ id: "c1", name: "Whale oil", category: "general", rarity: "common", baseCopper: 40, notes: "Burns bright.", origin: "hand", service: false }],
    lexicon: [{ id: "n1", name: "Brannoc", kind: "person", bookId: "b", notes: "", list: "Coast names" } as never],
    encounters: [{ id: "enc1", name: "Gulls at dusk", status: "draft", body: { combatants: [{ name: "Giant gull", ac: 12, hp: 9 }] } }],
  });
  assert.equal(bundle.format, CAMPAIGN_BUNDLE_FORMAT);
  assert.equal(bundle.packs.length, 1);
  const pack = bundle.packs[0]!;
  assert.ok(resourcePackSchema.safeParse(pack).success);
  // It imports like any pack.
  assert.equal(previewResourcePack(undefined, pack).status, "Import");
  const byName = (name: string) => pack.entries.find((e) => e.name === name)!;
  // Places keep their tree; shops and NPCs sit in their place.
  assert.equal(byName("Saltmere Harbour").kind, "location");
  assert.equal((byName("Saltmere Harbour") as { parentId: string }).parentId, "place-salt");
  assert.deepEqual([byName("Netmakers' Hall").kind, (byName("Netmakers' Hall") as { parentId: string }).parentId], ["shop", "place-harbour"]);
  assert.match(byName("Netmakers' Hall").text, /Tarred rope: 12 at 1 gp, 5 sp/);
  assert.equal(byName("The Whisper").kind, "npc");
  assert.ok(byName("The Whisper").tags.includes("hidden from players"));
  assert.match(byName("Ida Brack").text, /Account:[\s\S]*40 gp/);
  // Ida's account is her NPC entry, not a second character.
  assert.equal(pack.entries.filter((e) => e.name.startsWith("Ida Brack")).length, 1);
  assert.match(byName("Wren Alder (character)").text, /3 gp[\s\S]*Silver lantern/);
  assert.match(byName("Wren Alder (character)").text, /picture, not included/);
  assert.equal(byName("Whale oil").kind, "item");
  assert.match(byName("Quest: Mend the Sea Wall").text, /Secret: the wall is cursed\./);
  assert.match(byName("Quest: Mend the Sea Wall").text, /Giver npc: Ida Brack|Giver: Ida Brack|Ida Brack/);
  assert.deepEqual(byName("Quest: Mend the Sea Wall").relatedIds?.sort(), ["npc-ida", "place-harbour"]);
  assert.match(byName("Journal: Arrival").text, /by Wren Alder · visible to party/);
  assert.match(byName("Activity, part 1").text, /Party fund · −1 sp · Line 0: bought tar · Netmakers' Hall/);
  assert.ok(byName("Map: Coast chart"));
  assert.match(byName("Encounter: Gulls at dusk").text, /Giant gull/);
  assert.match(byName("Names: Coast names · person").text, /Brannoc/);
  assert.match(byName("Campaign data: Downtime prompt").text, /Days: 7/);
  assert.ok(!JSON.stringify(pack).includes("base64"), "pictures are never packed");
});

test("a large campaign is split into parts that each import, with the place tree together", () => {
  const bundle = campaignResourcePacks({ name: "Big Saga", exportedAt: now, table: campaign({ places: 1600, ledger: 6000, stock: 600 }) });
  assert.ok(bundle.packs.length >= 2);
  for (const p of bundle.packs) {
    assert.ok(resourcePackSchema.safeParse(p).success, p.id);
    assert.ok(p.entries.length <= 1500);
    assert.ok(new TextEncoder().encode(JSON.stringify(p)).length < 1_500_000);
  }
  assert.equal(new Set(bundle.packs.map((p) => p.id)).size, bundle.packs.length);
  // Every place made it; a long note continues in more entries.
  const all = bundle.packs.flatMap((p) => p.entries);
  assert.equal(all.filter((e) => e.tags.includes("place")).length, 1603);
  assert.ok(all.some((e) => e.name === "Netmakers' Hall (continued 2)"));
  assert.ok(all.filter((e) => e.name.startsWith("Activity, part")).length > 1);
  // The bundle reads back for import.
  assert.equal(readPackFile(JSON.stringify(bundle)).length, bundle.packs.length);
  assert.equal(readPackFile(JSON.stringify(bundle.packs[0])).length, 1);
});

test("readable text: names for IDs, money, dates", () => {
  const names = new Map([["salt", "Saltmere"]]);
  assert.equal(describe({ locationId: "salt", baseCopper: 250, at: now, coins: coins(2) }, names), "Location: Saltmere\nBase copper: 2 gp, 5 sp\nAt: 2026-12-08 12:00 UTC\nCoins: 2 gp");
});

test("what the DM's own screens never show stays out: private player notes, whispers, accounts", () => {
  const table = campaign();
  table.journal!.entries!.push({ id: "e2", at: now, authorId: "wren", purseId: "wren", visibility: "player", title: "My secret", text: "Wren hides the key.", reportIds: [] });
  table.notes.push({ id: "n1", at: now, from: "player", to: "player", purseId: "wren", recipientId: "fund", text: "Psst, between us." } as never, { id: "n2", at: now, from: "dm", to: "party", purseId: "", text: "Welcome all." } as never);
  (table.journal!.world as unknown as Record<string, unknown>).npcBarter = { attempts: [{ npcId: "ida", account: "account:user_abc123", at: now }] };
  const text = JSON.stringify(campaignResourcePacks({ name: "Saltmere Saga", exportedAt: now, table }));
  for (const secret of ["Wren hides the key", "Psst, between us", "user_abc123"]) assert.equal(text.includes(secret), false, secret);
  assert.ok(text.includes("Welcome all."));
});
