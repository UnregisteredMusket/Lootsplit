import test from "node:test";
import assert from "node:assert/strict";
import { emptyCloudTable, type CloudTable } from "./cloud.ts";
import { readJournal } from "./journal.ts";
import {
  DISPLAY_VIEWS,
  defaultDisplaySettings,
  isDisplayView,
  playerDisplaySchema,
  projectPlayerDisplay,
} from "./player-display.ts";
import { displayLists, marketRows } from "./player-display-views.ts";
import type { HereRow } from "./place-hub.ts";

const coins = { cp: 7, sp: 0, ep: 0, gp: 4321, pp: 0 };
const shop = (id: string, name: string, locationId: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  keeper: "SECRET KEEPER",
  place: "",
  notes: "SECRET SHOP NOTES",
  sellRate: 1,
  buyRate: 0.5,
  wealth: "modest" as const,
  category: "general" as const,
  priceScale: 1,
  locationId,
  ...extra,
});
/** Harrowgate (town) › Lantern Row (street, where the party is); Fenwick Ford elsewhere. */
function fixture(market: Record<string, unknown> = {}, world: Record<string, unknown> = {}): CloudTable {
  return {
    ...emptyCloudTable(),
    purses: [
      { id: "aria", name: "Aria", kind: "character", coins },
      { id: "bram", name: "HIDDEN BRAM", kind: "character", coins },
      { id: "cass", name: "Cass Elsewhere", kind: "character", coins },
      { id: "fund", name: "Party fund", kind: "party", coins },
      { id: "tamsin", name: "Old Tamsin", kind: "character", control: "npc", nonParty: true, coins },
    ] as CloudTable["purses"],
    holdings: [
      { id: "blade", purseId: "aria", name: "SECRET BLADE", kind: "item", quantity: 1, copper: 500, notes: "" },
    ] as unknown as CloudTable["holdings"],
    shops: [
      shop("lantern", "Brass Lantern", "street"),
      shop("shut", "Shuttered Stall", "street", { closed: true }),
      shop("shade", "SHADOW VENDOR", "street", { blackMarket: true }),
      shop("ford", "Ford Store", "ford"),
    ],
    stock: [
      { id: "s1", shopId: "lantern", name: "SECRET STOCK", quantity: 3, copper: 1200, category: "gear", notes: "" },
    ] as unknown as CloudTable["stock"],
    journal: readJournal({
      market: {
        currentLocationId: "street",
        locations: [
          { id: "region", name: "Vale", kind: "region", parentId: null, description: "" },
          { id: "town", name: "Harrowgate", kind: "town", parentId: "region", description: "" },
          { id: "street", name: "Lantern Row", kind: "area", parentId: "town", description: "" },
          { id: "ford", name: "Fenwick Ford", kind: "town", parentId: "region", description: "" },
        ],
        ...market,
      },
      world: {
        maps: [],
        npcs: [
          {
            id: "tamsin",
            name: "Old Tamsin",
            description: "Herbalist",
            locationId: "street",
            visible: true,
            barterAllowed: true,
            controllerPurseId: null,
          },
        ],
        characterPositions: [
          { purseId: "bram", inParty: true, locationId: null, visible: false, sheetVisible: true },
          { purseId: "cass", inParty: false, locationId: "ford", visible: true, sheetVisible: true },
        ],
        ...world,
      },
    }),
  };
}

test("the map and tracker views ask for no lists", () => {
  for (const view of ["all", "map", "tracker"] as const)
    assert.deepEqual(displayLists(fixture(), view), {});
});

test("Party lists the visible player characters travelling with the party, by name only", () => {
  const { party, market } = displayLists(fixture(), "party");
  assert.equal(market, undefined);
  assert.deepEqual(party, { place: "Lantern Row", members: ["Aria"] });
  // No balance, item, hidden character, NPC or character elsewhere reaches the list.
  assert.doesNotMatch(JSON.stringify(party), /4321|SECRET|HIDDEN|Tamsin|Cass/);
});

test("Market lists what players can use at the party's place, without stock or prices", () => {
  const { market, party } = displayLists(fixture(), "market");
  assert.equal(party, undefined);
  assert.equal(market?.place, "Lantern Row");
  assert.equal(market?.note, "");
  assert.deepEqual(
    market?.rows.map((row) => [row.name, row.kind, row.detail]),
    [
      ["Brass Lantern", "Shop", "Open"],
      ["Shuttered Stall", "Shop", "Closed"],
    ],
  );
  // The black-market vendor, the shop in another town, people, keepers, notes and stock stay out.
  assert.doesNotMatch(JSON.stringify(market), /SHADOW|Ford|Tamsin|SECRET|1200/);
});

test("Market shows a black-market vendor only once the DM has opened the black market", () => {
  const rows = displayLists(fixture({}, { blackMarketActive: true }), "market").market?.rows ?? [];
  assert.deepEqual(
    rows.map((row) => [row.name, row.kind]),
    [
      ["Brass Lantern", "Shop"],
      ["SHADOW VENDOR", "Black market"],
      ["Shuttered Stall", "Shop"],
    ],
  );
});

test("a party with no place set shows no rows and says why", () => {
  const { market } = displayLists(fixture({ currentLocationId: null }), "market");
  assert.deepEqual(market, { place: "", note: "The party’s place isn’t set.", rows: [] });
  assert.deepEqual(displayLists(fixture({ currentLocationId: null }), "party").party, {
    place: "",
    members: ["Aria"],
  });
});

test("a frame carries only the chosen view's part", () => {
  const table = fixture();
  const frame = (view: (typeof DISPLAY_VIEWS)[number]) =>
    projectPlayerDisplay(
      table,
      null,
      { ...defaultDisplaySettings, paused: false, view },
      "device",
      displayLists(table, view),
    );
  // The default view's frame is what it was before views existed: no new key at all.
  assert.deepEqual(Object.keys(frame("all")).sort(), ["camera", "encounter", "loot", "map", "paused", "version"]);
  assert.equal(frame("map").view, "map");
  assert.equal(frame("tracker").view, "tracker");
  const party = frame("party");
  assert.deepEqual([party.view, party.party?.members, party.market, party.map, party.encounter], [
    "party",
    ["Aria"],
    undefined,
    null,
    null,
  ]);
  const market = frame("market");
  assert.deepEqual([market.view, market.market?.rows.length, market.party, market.map], ["market", 2, undefined, null]);
  // Lists handed over for another view are not sent.
  const stray = projectPlayerDisplay(table, null, { ...defaultDisplaySettings, paused: false, view: "map" }, "device", {
    ...displayLists(table, "party"),
    ...displayLists(table, "market"),
  });
  assert.deepEqual([stray.party, stray.market], [undefined, undefined]);
  // A blanked display sends nothing, whatever the view.
  const blank = projectPlayerDisplay(table, null, { ...defaultDisplaySettings, view: "party" }, "device", displayLists(table, "party"));
  assert.deepEqual([blank.paused, blank.view, blank.party], [true, undefined, undefined]);
  for (const f of [frame("all"), party, market, blank]) assert.equal(playerDisplaySchema.safeParse(f).success, true);
});

test("a frame from a controller that predates views still reads, and unknown views are refused", () => {
  const old = projectPlayerDisplay(fixture(), null, { ...defaultDisplaySettings, paused: false }, "device");
  assert.equal(playerDisplaySchema.safeParse(old).success, true);
  assert.equal(playerDisplaySchema.safeParse({ ...old, view: "dm-notes" }).success, false);
  assert.equal(playerDisplaySchema.safeParse({ ...old, secrets: "x" }).success, false);
  assert.equal(isDisplayView("market"), true);
  assert.equal(isDisplayView("dm"), false);
  assert.equal(isDisplayView(undefined), false);
});

test("a Market row keeps a name, a kind and open or closed; prices, counts, terms and people stay behind", () => {
  const row = (extra: Partial<HereRow> & Pick<HereRow, "reference" | "label" | "group" | "kind">): HereRow => ({
    detail: "",
    action: "Open",
    dmOnly: false,
    ...extra,
  });
  const rows = marketRows([
    row({ reference: { kind: "listing", id: "l" }, label: "Mill for sale", group: "services", kind: "For sale", detail: "For sale · 250 gp" }),
    row({ reference: { kind: "npc", id: "n" }, key: "service:f", label: "Fence · Back Room", group: "services", kind: "Fence", detail: "Silas Crane · buys at 40%" }),
    row({ reference: { kind: "property", id: "h" }, label: "Aria's house", group: "services", kind: "Property", detail: "Your property" }),
    row({ reference: { kind: "exchange", id: "e" }, label: "Grain exchange", group: "shops", kind: "Trade", detail: "4 goods quoted" }),
    row({ reference: { kind: "exchange", id: "c" }, label: "Ore exchange", group: "shops", kind: "Trade", detail: "2 goods quoted · closed" }),
    row({ reference: { kind: "shop", id: "s" }, label: "Brass Lantern", group: "shops", kind: "Shop", detail: "Open · Lantern Row" }),
    row({ reference: { kind: "shop", id: "p" }, label: "Post office", group: "services", kind: "Post office", detail: "Closed · Lantern Row" }),
    row({ reference: { kind: "npc", id: "t" }, label: "Old Tamsin", group: "people", kind: "Person", detail: "Herbalist" }),
    row({ reference: { kind: "shop", id: "d" }, label: "DM ONLY SHOP", group: "shops", kind: "Shop", detail: "Open", dmOnly: true }),
  ]);
  assert.deepEqual(rows, [
    { name: "Brass Lantern", kind: "Shop", detail: "Open" },
    { name: "Grain exchange", kind: "Trade", detail: "Open" },
    { name: "Ore exchange", kind: "Trade", detail: "Closed" },
    { name: "Fence · Back Room", kind: "Fence", detail: "" },
    { name: "Mill for sale", kind: "For sale", detail: "" },
    { name: "Post office", kind: "Post office", detail: "Closed" },
  ]);
  // A property someone owns is not a market, and a shop's row keeps only open or closed.
  assert.doesNotMatch(JSON.stringify(rows), /250|40%|Silas|goods|Tamsin|DM ONLY|Your property|Aria|Lantern Row/);
});

test("a kind of row the Market view does not know stays off the shared screen", () => {
  const unknown = {
    reference: { kind: "facility", id: "dock" },
    label: "HARBOUR LEDGER",
    group: "services",
    kind: "Dock",
    detail: "Berth fees 12 gp",
    action: "Open",
    dmOnly: false,
  } as unknown as HereRow;
  // A person who is not a listed service provider has no "service:" key.
  const person = { ...unknown, reference: { kind: "npc", id: "n" }, label: "PRIVATE CONTACT" } as HereRow;
  assert.deepEqual(marketRows([unknown, person]), []);
});

/** Group B (Dara) has gone to Fenwick Ford; the main group (Aria) is still in Lantern Row. */
const splitWorld = {
  groups: [
    { id: "g-ford", name: "Scouts", colour: "blue", letter: "B", status: "active", locationId: "ford", createdAt: 1 },
  ],
  characterPositions: [
    { purseId: "bram", inParty: true, locationId: null, visible: false, sheetVisible: true },
    { purseId: "cass", inParty: false, locationId: "ford", visible: true, sheetVisible: true },
    { purseId: "dara", inParty: true, locationId: null, visible: true, sheetVisible: true, groupId: "g-ford" },
  ],
};
function splitFixture(): CloudTable {
  const table = fixture({}, { ...splitWorld, blackMarketActive: true });
  return {
    ...table,
    purses: [...table.purses, { id: "dara", name: "Dara", kind: "character", coins }] as CloudTable["purses"],
  };
}

test("while the party is split, Market shows no place and no rows: each group is sent only its own", () => {
  const table = splitFixture();
  const { market } = displayLists(table, "market");
  assert.deepEqual(market, {
    place: "",
    note: "The party is split into groups. Market is empty until the groups are together again.",
    rows: [],
  });
  // Nothing from either group's place: a player in one group is not sent the other's shops.
  assert.doesNotMatch(JSON.stringify(market), /Lantern|Brass|Shuttered|SHADOW|Ford|Fenwick/);
  const frame = projectPlayerDisplay(table, null, { ...defaultDisplaySettings, paused: false, view: "market" }, "device", { market });
  assert.equal(playerDisplaySchema.safeParse(frame).success, true);
});

test("while the party is split, Party lists every group's visible characters and names no place", () => {
  const { party } = displayLists(splitFixture(), "party");
  assert.deepEqual(party, { place: "The party is split into groups.", members: ["Aria", "Dara"] });
  assert.doesNotMatch(JSON.stringify(party), /Lantern|Ford|Fenwick|HIDDEN|Cass|Tamsin/);
});

test("once the groups are merged again the views show the party's place as before", () => {
  const table = fixture(
    {},
    {
      groups: [
        { id: "g-ford", name: "Scouts", colour: "blue", letter: "B", status: "merged", locationId: "ford", createdAt: 1, mergedAt: 2, mergedInto: "main" },
      ],
    },
  );
  assert.equal(displayLists(table, "party").party?.place, "Lantern Row");
  assert.equal(displayLists(table, "market").market?.rows.length, 2);
});

test("on the road, a long description of the spot is cut to fit the frame and an empty one adds nothing", () => {
  const road = (description: string) =>
    fixture({ currentLocationId: null }, { partyPosition: { environment: "Wilderness", biome: "Forest", description } });
  const long = displayLists(road("x".repeat(200)), "market").market;
  assert.equal(long?.place, "On the road");
  assert.equal(long?.note.length, 200);
  assert.match(long?.note ?? "", /^Travelling through Wilderness · Forest · x+…$/);
  assert.deepEqual(long?.rows, []);
  // The frame is checked against its limits as the DM's window draws: it must not be refused.
  const table = road("x".repeat(200));
  const frame = projectPlayerDisplay(table, null, { ...defaultDisplaySettings, paused: false, view: "market" }, "device", displayLists(table, "market"));
  assert.equal(playerDisplaySchema.safeParse(frame).success, true);
  assert.equal(displayLists(road(""), "market").market?.note, "Travelling through Wilderness · Forest.");
});
