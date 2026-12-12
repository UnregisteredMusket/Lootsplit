import { test } from "node:test";
import assert from "node:assert/strict";
import { planIndexUpdate, type IndexCampaign } from "./index-workbook-update.ts";
import type { SheetTable } from "./quest-import.ts";

const now = 1;
/** An invented campaign: a region with a town, a region that is really a building, a hidden NPC. */
function campaign(over: Partial<IndexCampaign> = {}): IndexCampaign {
  return {
    market: {
      currentLocationId: null,
      locations: [
        { id: "coast", kind: "region", parentId: null, name: "Grey Coast", description: "" },
        { id: "salt", kind: "town", parentId: "coast", name: "Saltmere", description: "My own words." },
        { id: "inn", kind: "region", parentId: null, name: "The Gull Inn", description: "" },
        { id: "attic", kind: "region", parentId: null, name: "Gull Inn Attic", description: "" },
        { id: "docks", kind: "region", parentId: null, name: "Saltmere Docks", description: "" },
      ],
    },
    npcs: [{ id: "ida", name: "Ida Brack", description: "Netmaker.\n\nSources:\nBook A, p. 3", locationId: "salt", visible: false, barterAllowed: false, controllerPurseId: null }],
    shops: [{ id: "nets", name: "Netmakers' Hall", keeper: "", place: "", category: "general", notes: "", sellRate: 1, buyRate: 0.5 } as never],
    quests: [
      { id: "q1", title: "Mend the Wall", status: "active", audience: { kind: "none" }, summary: "", giverNpcId: undefined, locationIds: [], markers: [], areas: [], objectives: [], rewardLinks: [], log: [], dmNotes: "ID: SP-01", createdAt: now, updatedAt: now, editedAt: now, revision: 3 } as never,
      { id: "q0", title: "Find the Tar", status: "active", audience: { kind: "none" }, summary: "Kept summary.", locationIds: [], markers: [], areas: [], objectives: [], rewardLinks: [], log: [], createdAt: now, updatedAt: now, editedAt: now, revision: 0 } as never,
    ],
    draftOf: (q) => ({ title: q.title, summary: q.summary, ...(q.rewardText ? { rewardText: q.rewardText } : {}), ...(q.giverNpcId ? { giverNpcId: q.giverNpcId } : {}), locationIds: [...q.locationIds], markers: [], areas: [], objectives: [], after: [...(q.after ?? [])], ...(q.dmNotes ? { dmNotes: q.dmNotes } : {}) }),
    ...over,
  };
}
const book: SheetTable[] = [
  {
    name: "Places",
    rows: [
      ["Place", "Type", "Inside", "Places inside", "NPCs here", "Shops here", "Party is here", "Description"],
      ["Grey Coast", "Region", "", "1", "0", "0", "", "A cold shore."],
      ["Saltmere", "Town", "Grey Coast", "0", "1", "0", "", "A different description."],
      ["Gull Inn Attic", "Area", "The Gull Inn", "0", "0", "0", "", "Dusty."],
      ["Saltmere Docks", "Area", "Grey Coast › Saltmere", "0", "0", "0", "", "Boats."],
      ["Nowhere", "Region", "", "", "", "", "", "Not here."],
    ],
  },
  { name: "NPCs", rows: [["NPC", "Where", "Players", "Tags", "Coins", "Description (summary)", "DM notes", "Sources", "Deceased"], ["Ida Brack", "", "", "", "", "", "Owes the guild.", "Book A, p. 3", ""]] },
  { name: "Shops", rows: [["Shop", "Where", "Keeper", "Category", "Wealth", "Sell rate", "Buy rate", "Status", "Type", "Stock lines", "Notes"], ["Netmakers' Hall", "", "Ida Brack", "", "", "", "", "", "Netmaker", "0", "Rope and tar."]] },
  {
    name: "Quests",
    rows: [
      ["Quest", "ID", "Arc", "Type", "Status", "Players", "Quest giver", "What players read", "Objective (DM summary)", "Prerequisite / trigger", "Comes after", "Outcome / follow-up", "Downtime", "Book page", "Promised reward"],
      ["Mend the Wall", "SP-01", "", "", "", "", "Ida Brack", "Ida needs hands.", "", "None", "Find the Tar", "The wall holds.", "1 week", "", "Ten gold."],
      ["Find the Tar", "", "", "", "", "", "None", "Another summary.", "", "", "", "", "None", "", ""],
    ],
  },
  { name: "Index", rows: [["Name", "Type", "Detail", "Where", "Players", "Summary", "Source", "Open"], ["Mend the Wall", "Quest", "", "Saltmere Docks (area 3)", "", "", "", ""]] },
];

test("an index workbook adds only what the campaign is missing", () => {
  const plan = planIndexUpdate(book, campaign());
  const by = (kind: string, id: string) => plan.changes.find((c) => c.kind === kind && c.id === id)!;
  // An empty description is filled; a written one is kept.
  assert.equal((by("place", "coast") as { after: { description: string } }).after.description, "A cold shore.");
  assert.ok(!plan.changes.some((c) => c.id === "salt"));
  assert.ok(plan.skipped.some((s) => s.name === "Saltmere" && /kept/.test(s.reason)));
  // A move the rules allow happens (an area into a town); one they don't stays, noted in its text.
  const docks = by("place", "docks") as { after: { kind: string; parentId: string } };
  assert.deepEqual([docks.after.kind, docks.after.parentId], ["area", "salt"]);
  // An area inside a region isn't allowed: it becomes a room inside that place (protocol 39).
  const attic = by("place", "attic") as { after: { kind: string; parentId: string | null; description: string } };
  assert.deepEqual([attic.after.kind, attic.after.parentId, attic.after.description], ["room", "inn", "Dusty."]);
  assert.ok(!plan.skipped.some((s) => s.name === "Gull Inn Attic"));
  // What players will read is marked.
  assert.ok((by("shop", "nets") as { lines: { players?: true }[] }).lines.every((l) => l.players));
  assert.ok(!(by("npc", "ida") as { lines: { players?: true }[] }).lines.some((l) => l.players));
  // A name the campaign doesn't have is added (blank file generator, owner 2026-12-11).
  const nowhere = plan.changes.find((c) => c.kind === "new-place" && c.name === "Nowhere") as { after: { kind: string; parentId: null; description: string } };
  assert.deepEqual([nowhere.after.kind, nowhere.after.parentId, nowhere.after.description], ["region", null, "Not here."]);
  // NPC: new DM notes added; sources already in the description are not repeated.
  const ida = by("npc", "ida") as { after: { dmNotes: string; description: string } };
  assert.equal(ida.after.dmNotes, "Owes the guild.");
  assert.equal(ida.after.description, "Netmaker.\n\nSources:\nBook A, p. 3");
  // Shop: keeper filled, type and notes added.
  const shop = by("shop", "nets") as { after: { keeper: string; notes: string } };
  assert.deepEqual([shop.after.keeper, shop.after.notes], ["Ida Brack", "Type: Netmaker\n\nRope and tar."]);
  // Quest: text filled, giver and earlier quest linked, place matched, details into DM notes; "None" ignored.
  const q = by("quest", "q1") as { revision: number; draft: Record<string, unknown> };
  assert.equal(q.revision, 3);
  assert.equal(q.draft.summary, "Ida needs hands.");
  assert.equal(q.draft.rewardText, "Ten gold.");
  assert.equal(q.draft.giverNpcId, "ida");
  assert.deepEqual(q.draft.after, [{ questId: "q0" }]);
  assert.deepEqual(q.draft.locationIds, ["docks"]);
  assert.equal(q.draft.dmNotes, "ID: SP-01\n\nWhere: Saltmere Docks (area 3)\n\nOutcome / follow-up: The wall holds.\n\nDowntime: 1 week");
  assert.ok(!plan.changes.some((c) => c.id === "q0"), "a written summary is kept");
});

test("planning again after applying finds nothing left to add", () => {
  const first = planIndexUpdate(book, campaign());
  const c = campaign();
  for (const ch of first.changes) {
    if (ch.kind === "place") c.market.locations = c.market.locations.map((l) => (l.id === ch.id ? ch.after : l));
    if (ch.kind === "new-place") c.market.locations = [...c.market.locations, ch.after];
    if (ch.kind === "npc") c.npcs = [ch.after];
    if (ch.kind === "shop") c.shops = [ch.after];
    if (ch.kind === "quest")
      c.quests = c.quests.map((q) => (q.id === ch.id ? ({ ...q, ...ch.draft, revision: q.revision + 1 } as never) : q));
  }
  assert.deepEqual(planIndexUpdate(book, c).changes, []);
});

test("an NPC's barter stance and lines fill only what the NPC doesn't set itself", () => {
  const head = ["NPC", "DM notes", "Barter stance", "Line: greeting", "Line: counter-offer", "Line: farewell", "Line: refuses"];
  const sheet: SheetTable[] = [
    {
      name: "NPCs",
      rows: [
        head,
        ["Ida Brack", "", "Shrewd", "Mind the nets.", "Another {coins} and it's yours.", "None", "No."],
        ["Oskar Vane", "", "stingy", "Hello.", "", "", ""],
      ],
    },
  ];
  const c = campaign({
    npcs: [
      { id: "ida", name: "Ida Brack", description: "", locationId: null, visible: true, barterAllowed: true, controllerPurseId: null, barter: { lines: { refuse: "My own refusal." } } },
      { id: "osk", name: "Oskar Vane", description: "", locationId: null, visible: true, barterAllowed: false, controllerPurseId: null, barter: { stance: "fair" } },
    ] as never,
  });
  const plan = planIndexUpdate(sheet, c);
  const ida = plan.changes.find((ch) => ch.id === "ida") as { after: { barter: unknown }; lines: { field: string; players?: true }[] };
  assert.deepEqual(ida.after.barter, { stance: "shrewd", lines: { refuse: "My own refusal.", greet: "Mind the nets.", counter: "Another {coins} and it's yours." } });
  assert.ok(ida.lines.filter((l) => l.field.startsWith("Line:")).every((l) => l.players), "players hear the lines");
  assert.ok(plan.skipped.some((s) => s.name === "Ida Brack" && /Line: refuses kept/.test(s.reason)));
  // An NPC with its own stance keeps it; an unknown stance is reported, not saved.
  const osk = plan.changes.find((ch) => ch.id === "osk") as { after: { barter: unknown } };
  assert.deepEqual(osk.after.barter, { stance: "fair", lines: { greet: "Hello." } });
  assert.ok(!plan.skipped.some((s) => s.name === "Oskar Vane" && /stance/.test(s.reason)), "its own stance wins quietly");
  // Applying, then planning again, finds nothing left.
  const next = campaign({ npcs: plan.changes.map((ch) => (ch as { after: unknown }).after) as never });
  assert.deepEqual(planIndexUpdate(sheet, next).changes, []);
});

test("a filled-in blank file adds new places, NPCs, shops and quests that point at each other", () => {
  let n = 0;
  const blank: SheetTable[] = [
    {
      name: "Places",
      rows: [
        ["Place", "Type", "Inside", "Description"],
        // A child before its parent: it waits for the parent.
        ["Tar Pits", "Area", "Fenwick", "Sticky."],
        ["Fenwick", "Town", "Grey Coast", ""],
        ["Lighthouse Stair", "", "Tar Pits", ""],
        ["Lost Isle", "", "Atlantis", ""],
      ],
    },
    {
      name: "NPCs",
      rows: [
        ["NPC", "Where", "Description (summary)", "DM notes", "Sources", "Barter stance", "Line: greeting"],
        ["Old Marrow", "Fenwick", "A tar boiler.", "Knows the smugglers.", "Book B, p. 9", "shrewd", "Mind the pitch."],
        ["Nobody", "", "", "", "", "", ""],
      ],
    },
    { name: "Shops", rows: [["Shop", "Where", "Keeper", "Type", "Notes"], ["Pitch & Pine", "Grey Coast › Fenwick", "Old Marrow", "General", "Tar by the barrel."]] },
    {
      name: "Quests",
      rows: [
        ["Quest", "Arc", "Type", "Status", "Quest giver", "Where", "What players read", "Objective (DM summary)", "Comes after", "Promised reward"],
        ["Seal the Hull", "Act 1", "Side", "Completed", "Old Marrow", "Tar Pits", "The boat leaks.", "Find pitch.", "Boil the Tar", "5 gp"],
        ["Boil the Tar", "Act 1", "Side", "Active", "Ida Brack", "Fenwick", "", "", "", ""],
      ],
    },
  ];
  const plan = planIndexUpdate(blank, campaign({ newId: () => `new-${++n}` }));
  const of = <K extends string>(kind: K, name: string) => plan.changes.find((c) => c.kind === kind && c.name === name) as never as Record<string, any>;
  const fenwick = of("new-place", "Fenwick"), pits = of("new-place", "Tar Pits"), stair = of("new-place", "Lighthouse Stair");
  assert.deepEqual([fenwick.after.kind, fenwick.after.parentId], ["town", "coast"]);
  assert.deepEqual([pits.after.kind, pits.after.parentId, pits.after.description], ["area", fenwick.id, "Sticky."]);
  // No Type: inside an area it is a room.
  assert.deepEqual([stair.after.kind, stair.after.parentId], ["room", pits.id]);
  // Parents are created before the places inside them.
  const order = plan.changes.map((c) => c.name);
  assert.ok(order.indexOf("Fenwick") < order.indexOf("Tar Pits") && order.indexOf("Tar Pits") < order.indexOf("Lighthouse Stair"));
  assert.ok(plan.skipped.some((s) => s.name === "Lost Isle" && /Atlantis/.test(s.reason)));
  // A new NPC: hidden, at its place, notes and sources DM-only, stance and line kept.
  const marrow = of("new-npc", "Old Marrow");
  assert.deepEqual(
    [marrow.npc.locationId, marrow.npc.visible, marrow.npc.dmNotes, marrow.npc.barter],
    [fenwick.id, false, "Knows the smugglers.\n\nSources: Book B, p. 9", { stance: "shrewd", lines: { greet: "Mind the pitch." } }],
  );
  assert.ok(plan.skipped.some((s) => s.name === "Nobody" && /needs a Where/.test(s.reason)));
  // A new shop at a new place, named by its path.
  const shop = of("new-shop", "Pitch & Pine");
  assert.deepEqual(shop.shop, { name: "Pitch & Pine", keeper: "Old Marrow", notes: "Type: General\n\nTar by the barrel.", place: "Fenwick", locationId: fenwick.id });
  // New quests: a giver who is new too, a place that is new, an earlier quest further down the sheet.
  const seal = of("new-quest", "Seal the Hull"), boil = of("new-quest", "Boil the Tar");
  assert.equal(seal.draft.giverNpcId, marrow.id);
  assert.deepEqual(seal.draft.locationIds, [pits.id]);
  assert.deepEqual(seal.draft.after, [{ questId: boil.id }]);
  assert.deepEqual([seal.draft.category, seal.draft.arc, seal.draft.rewardText, seal.draft.dmNotes, seal.close], ["Side", "Act 1", "5 gp", "Objective (DM summary): Find pitch.", "completed"]);
  assert.equal(boil.draft.giverNpcId, "ida");
  assert.equal(boil.close, undefined);
  // Planning again once they exist adds nothing.
  const c = campaign();
  for (const ch of plan.changes) {
    if (ch.kind === "new-place") c.market.locations = [...c.market.locations, ch.after];
    if (ch.kind === "new-npc") c.npcs = [...c.npcs, ch.npc];
    if (ch.kind === "new-shop") c.shops = [...c.shops, { ...ch.shop, id: ch.id } as never];
    if (ch.kind === "new-quest") c.quests = [...c.quests, { ...ch.draft, id: ch.id, revision: 0, status: "active", audience: { kind: "none" } } as never];
  }
  assert.deepEqual(planIndexUpdate(blank, c).changes.filter((ch) => ch.kind.startsWith("new-")), []);
});
