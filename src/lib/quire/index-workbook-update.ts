/**
 * Update from an index workbook (owner, 2026-12-09: "Review this document and add any missing
 * information in the current jungle saga campaign"). A DM fills in an index of the campaign in a
 * spreadsheet (sheets Places, NPCs, Shops, Quests and Index, as the campaign index workbook lays
 * them out) and brings it back; this plans what it adds to the campaign.
 *
 * Names the campaign doesn't have yet are created (owner, 2026-12-11, blank file generator): a place
 * where its Inside allows, an NPC (hidden from players) at its Where, a shop, a DM-only quest.
 *
 * It only adds what is missing: an empty description, keeper or quest text is filled; notes,
 * sources and quest details the campaign doesn't already hold are added to the DM notes; nothing
 * the DM wrote is replaced, and a cell that differs from text already there is listed as kept.
 * A place moves under another as the workbook says where Lootsplitter's region › city/town › area
 * rules allow it, and otherwise as a room inside that place (protocol 39); only a move into a place
 * the campaign doesn't have, or into itself, stays undone, and the review says why. An NPC's barter
 * stance and lines (greeting, counter-offer, farewell…) fill only what the NPC doesn't set itself. Lines players will
 * read (descriptions, keepers, shop notes, quest text, a quest's places) are marked as such. Changes are
 * sent through the usual DM saves (`market-location`, `npc-save`, the shop save, `quest-save`), so
 * the server checks each one, and planning again afterwards finds nothing left to add.
 */
import { marketLocationsSchema, type MarketLocation, type MarketLocations } from "./shop-locations.ts";
import { MAX_QUEST_AFTER, MAX_QUEST_LOCATIONS, MAX_QUESTS, QUEST_TEXT, type Quest, type QuestDraft } from "./quests-schema.ts";
import { closingStatus } from "./quest-import.ts";
import type { Npc } from "./world-schema.ts";
import { barterStances, type BarterLineKey, type BarterStance } from "./npc-barter-schema.ts";
import type { Shop } from "./types.ts";
import type { SheetTable } from "./quest-import.ts";
import { planBookEntries, type BookChange } from "./index-book-entries.ts";
import type { ResourceLibrary } from "./resource-packs.ts";

/** `players`: text players read once they can see the place, shop or quest. */
export type IndexLine = { field: string; was: string; now: string; players?: true };
export type IndexChange =
  | { kind: "place"; id: string; name: string; lines: IndexLine[]; before: MarketLocation; after: MarketLocation }
  | { kind: "npc"; id: string; name: string; lines: IndexLine[]; before: Npc; after: Npc }
  | { kind: "shop"; id: string; name: string; lines: IndexLine[]; before: Shop; after: Shop }
  | { kind: "quest"; id: string; name: string; lines: IndexLine[]; revision: number; draft: QuestDraft }
  // Names the campaign doesn't have yet (blank file generator, owner 2026-12-11: "import it as an
  // index after filling out the information"). Created through the usual DM saves.
  | { kind: "new-place"; id: string; name: string; lines: IndexLine[]; after: MarketLocation }
  | { kind: "new-npc"; id: string; name: string; lines: IndexLine[]; npc: Npc }
  | { kind: "new-shop"; id: string; name: string; lines: IndexLine[]; shop: Pick<Shop, "name" | "keeper" | "notes" | "place"> & { locationId?: string } }
  | { kind: "new-quest"; id: string; name: string; lines: IndexLine[]; draft: QuestDraft; close?: "completed" | "failed" }
  // A row of a category sheet (Monsters, Spells, Magic Items…; index-book-entries.ts, owner
  // 2026-12-23). The chosen ones go into one DM-only resource pack.
  | BookChange;
export type IndexSkip = { sheet: string; name: string; reason: string };
export type IndexPlan = { changes: IndexChange[]; skipped: IndexSkip[]; sheets: string[] };
export type IndexCampaign = {
  market: MarketLocations;
  npcs: readonly Npc[];
  shops: readonly Shop[];
  quests: readonly Quest[];
  /** The quest editor's draft of a quest (quest-view.ts `questDraft`). */
  draftOf: (q: Quest) => QuestDraft;
  /** A new record's ID (tests pass a counter). */
  newId?: () => string;
  /** The campaign's resource packs: category-sheet rows a pack already holds are not added again. */
  library?: ResourceLibrary;
};

const NPC_NOTES = 2000;
/** NPCs sheet columns for the barter and conversation lines (`Npc.barter.lines`), in the editor's order. */
export const NPC_LINE_COLUMNS: readonly (readonly [string, BarterLineKey])[] = [
  ["Line: greeting", "greet"],
  ["Line: opens a trade", "barter"],
  ["Line: accepts", "accept"],
  ["Line: counter-offer", "counter"],
  ["Line: refuses", "refuse"],
  ["Line: offer too low", "tooLow"],
  ["Line: no interest", "noInterest"],
  ["Line: come back later", "cooldown"],
  ["Line: asks the DM", "dm"],
  ["Line: farewell", "bye"],
];
const BARTER_LINE = 500;
const PLACE_TEXT = 4000;
const SHOP_NOTES = 4000;
/** "None", a dash or nothing: an empty cell. */
const blank = (v: string | undefined) => !v || /^(none|—|–|-|n\/a)$/i.test(v.trim());
const squash = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
const fold = (s: string) => squash(s).normalize("NFKD").replace(/\p{M}/gu, "");
/** Whether `text` already says `part` (spacing, quotes and case aside). */
const holds = (text: string | undefined, part: string) => !!text && squash(text).includes(squash(part));
const add = (notes: string | undefined, line: string) => (notes?.trim() ? `${notes.trim()}\n\n${line}` : line);

/** Rows of one sheet as header → cell, from the first row that has `key` as a heading. */
function sheetRows(tables: readonly SheetTable[], sheet: string, key: string) {
  const t = tables.find((x) => fold(x.name) === fold(sheet));
  if (!t) return undefined;
  const head = t.rows.findIndex((r) => r.some((c) => fold(c ?? "") === fold(key)));
  if (head < 0) return undefined;
  const headers = t.rows[head]!.map((h) => (h ?? "").trim());
  return t.rows
    .slice(head + 1)
    .map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? "").trim()])) as Record<string, string>)
    .filter((r) => !blank(r[key]));
}

/** "Abendland › Altenheim": a place's path, its own name last. */
function pathOf(market: MarketLocations, id: string | null | undefined): string {
  const names: string[] = [];
  const seen = new Set<string>();
  for (let at = id ? market.locations.find((l) => l.id === id) : undefined; at && !seen.has(at.id); at = market.locations.find((l) => l.id === at!.parentId)) {
    seen.add(at.id);
    names.unshift(at.name);
  }
  return names.join(" › ");
}

/** Places named in the text, by their names in this campaign (whole words, longest first). */
function placesIn(text: string, market: MarketLocations) {
  const t = ` ${fold(text)} `;
  const found: { id: string; at: number; end: number }[] = [];
  for (const l of [...market.locations].sort((a, b) => b.name.length - a.name.length)) {
    if (l.name.trim().length < 4) continue;
    const name = fold(l.name);
    const re = new RegExp(`[^\\p{L}\\p{N}]${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=[^\\p{L}\\p{N}])`, "gu");
    // "Saltmere" inside "Saltmere Docks" is the docks, not the town.
    for (const m of t.matchAll(re)) {
      const at = m.index! + 1;
      if (found.some((f) => at >= f.at && at < f.end)) continue;
      if (!found.some((f) => f.id === l.id)) found.push({ id: l.id, at, end: at + name.length });
      break;
    }
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.id);
}

export function planIndexUpdate(tables: readonly SheetTable[], c: IndexCampaign): IndexPlan {
  const changes: IndexChange[] = [];
  const skipped: IndexSkip[] = [];
  const sheets: string[] = [];
  const newId = c.newId ?? (() => crypto.randomUUID());
  /** Records this plan adds (their rows are not also planned as updates). */
  const created = new Set<string>();
  /** New NPCs by folded name, for quest givers. */
  const newNpcs = new Map<string, string>();
  /** The places as they will be once new places are added (NPCs, shops and quests may name them). */
  let world: MarketLocations = c.market;
  /** A place named by its path ("Grey Coast › Saltmere") or by a name only one place has. */
  const placeNamed = (text: string | undefined): MarketLocation | undefined => {
    if (blank(text)) return undefined;
    const exact = world.locations.filter((l) => fold(pathOf(world, l.id)) === fold(text!));
    if (exact.length === 1) return exact[0];
    const named = world.locations.filter((l) => fold(l.name) === fold(text!.split("›").pop()!.trim()));
    return named.length === 1 ? named[0] : undefined;
  };

  // --- Places ---
  const placeRows = sheetRows(tables, "Places", "Place");
  if (placeRows) {
    sheets.push("Places");
    const market: MarketLocations = { ...c.market, locations: c.market.locations.map((l) => ({ ...l })) };
    const byName = new Map<string, MarketLocation[]>();
    for (const l of market.locations) byName.set(fold(l.name), [...(byName.get(fold(l.name)) ?? []), l]);
    const parentOf = (inside: string): MarketLocation | undefined => {
      if (blank(inside)) return undefined;
      const exact = market.locations.filter((l) => fold(pathOf(market, l.id)) === fold(inside));
      if (exact.length === 1) return exact[0];
      const last = inside.split("›").pop()!.trim();
      const named = byName.get(fold(last)) ?? [];
      return named.length === 1 ? named[0] : undefined;
    };
    const valid = (m: MarketLocations) => marketLocationsSchema.safeParse(m).success;
    // New places first, a parent before the places inside it, so the rows below (and NPCs, shops
    // and quests) can name them. A row whose Inside names a place still to come waits a round.
    let waiting = placeRows.filter((row, i) => !(byName.get(fold(row.Place)) ?? []).length && placeRows.findIndex((r) => fold(r.Place) === fold(row.Place) && fold(r.Inside ?? "") === fold(row.Inside ?? "")) === i);
    for (let progress = true; progress && waiting.length; ) {
      progress = false;
      for (const row of waiting) {
        const inside = row.Inside ?? "";
        const parent = parentOf(inside);
        if (!blank(inside) && !parent) continue;
        if (blank(inside) && (byName.get(fold(row.Place)) ?? []).length) continue;
        const asked = (row.Type ?? "").trim().toLowerCase();
        const kind: MarketLocation["kind"] = (["region", "city", "town", "area", "room"] as const).find((k) => k === asked) ??
          (!parent ? "region" : parent.kind === "region" ? "town" : parent.kind === "city" || parent.kind === "town" ? "area" : "room");
        const place: MarketLocation = { id: newId(), kind, parentId: parent?.id ?? null, name: row.Place.slice(0, 160), description: blank(row.Description) ? "" : row.Description!.slice(0, PLACE_TEXT) };
        let trial: MarketLocations = { ...market, locations: [...market.locations, place] };
        if (!valid(trial) && parent) {
          place.kind = "room";
          trial = { ...market, locations: [...market.locations, place] };
        }
        progress = true;
        waiting = waiting.filter((r) => r !== row);
        if (!valid(trial)) {
          skipped.push({ sheet: "Places", name: row.Place, reason: `Not added: a ${kind} can't sit ${parent ? `inside ${parent.name}` : "at the top"} (a region is at the top, a city or town in a region, an area in a city or town).` });
          continue;
        }
        market.locations = trial.locations;
        byName.set(fold(place.name), [...(byName.get(fold(place.name)) ?? []), place]);
        const lines: IndexLine[] = [{ field: "Type", was: "", now: place.kind === "room" ? "room (inside any place)" : place.kind }];
        if (parent) lines.push({ field: "Inside", was: "", now: pathOf(market, parent.id) });
        if (place.description) lines.push({ field: "Description", was: "", now: place.description, players: true });
        changes.push({ kind: "new-place", id: place.id, name: place.name, lines, after: { ...place } });
        created.add(place.id);
      }
    }
    for (const row of waiting) skipped.push({ sheet: "Places", name: row.Place, reason: `Not added: no single place called "${row.Inside}" to put it inside.` });
    const planned = new Map<string, { before: MarketLocation; after: MarketLocation; lines: IndexLine[]; move?: { kind: MarketLocation["kind"]; parentId: string | null; inside: string } }>();
    for (const row of placeRows) {
      const candidates = byName.get(fold(row.Place)) ?? [];
      const here =
        candidates.length === 1
          ? candidates[0]
          : candidates.find((l) => fold(pathOf(market, l.parentId)) === fold(row.Inside ?? "")) ?? undefined;
      if (!here) {
        if (candidates.length && !candidates.some((l) => created.has(l.id)))
          skipped.push({ sheet: "Places", name: row.Place, reason: "Several places have this name; none is inside the place the row names." });
        continue;
      }
      if (planned.has(here.id) || created.has(here.id)) continue;
      const before = c.market.locations.find((l) => l.id === here.id)!;
      const after = { ...before };
      const lines: IndexLine[] = [];
      const desc = row.Description ?? "";
      if (!blank(desc) && !holds(before.description, desc)) {
        if (!before.description.trim()) {
          after.description = desc.slice(0, PLACE_TEXT);
          lines.push({ field: "Description", was: "", now: after.description, players: true });
        } else skipped.push({ sheet: "Places", name: before.name, reason: "Already has a description; yours is kept." });
      }
      const kind = (row.Type ?? "").trim().toLowerCase() as MarketLocation["kind"];
      const inside = row.Inside ?? "";
      const nowInside = pathOf(c.market, before.parentId);
      const kindChange = ["region", "city", "town", "area", "room"].includes(kind) && kind !== before.kind;
      const insideChange = !blank(inside) && fold(inside) !== fold(nowInside);
      let move: { kind: MarketLocation["kind"]; parentId: string | null; inside: string } | undefined;
      if (kindChange || insideChange) {
        const parent = insideChange ? parentOf(inside) : before.parentId ? market.locations.find((l) => l.id === before.parentId) : undefined;
        if (insideChange && !parent) skipped.push({ sheet: "Places", name: before.name, reason: `No single place called "${inside}" to put it inside.` });
        else move = { kind: kindChange ? kind : before.kind, parentId: parent?.id ?? null, inside };
      }
      planned.set(here.id, { before, after, lines, move });
    }
    // Moves: applied one at a time where the region › city/town › area rules hold after each.
    let pending = [...planned.entries()].filter(([, p]) => p.move);
    for (let progress = true; progress && pending.length; ) {
      progress = false;
      for (const [id, p] of pending) {
        const at = market.locations.findIndex((l) => l.id === id);
        const tryAs = (kind: MarketLocation["kind"]) => ({ ...market, locations: market.locations.map((l, i) => (i === at ? { ...l, kind, parentId: p.move!.parentId } : l)) });
        let trial = tryAs(p.move!.kind);
        // Where the region › city/town › area rules don't allow it, a place inside another is a
        // room (protocol 39): a tavern's rooms, a cave's halls, a wreck on a reef.
        if (!valid(trial) && p.move!.parentId) {
          trial = tryAs("room");
          if (valid(trial)) p.move!.kind = "room";
        }
        if (!valid(trial)) continue;
        market.locations = trial.locations;
        if (p.after.kind !== p.move!.kind) p.lines.push({ field: "Type", was: p.before.kind, now: p.move!.kind === "room" ? "room (inside any place)" : p.move!.kind });
        if (p.after.parentId !== p.move!.parentId) p.lines.push({ field: "Inside", was: pathOf(c.market, p.before.parentId), now: p.move!.inside });
        p.after.kind = p.move!.kind;
        p.after.parentId = p.move!.parentId;
        p.move = undefined;
        progress = true;
      }
      pending = pending.filter(([, p]) => p.move);
    }
    for (const [, p] of pending) {
      const parent = p.move!.parentId ? market.locations.find((l) => l.id === p.move!.parentId) : undefined;
      const why = parent
        ? `Lootsplitter puts a region at the top, a city or town in a region and an area in a city or town; ${parent.name} is a ${parent.kind}, so ${p.before.name} can't be a ${p.move!.kind} inside it.`
        : `Lootsplitter's ${p.move!.kind === "region" ? "regions sit at the top" : "places need a region, city or town above them"}.`;
      skipped.push({ sheet: "Places", name: p.before.name, reason: `Kept where it is. ${why} The workbook puts it inside ${p.move!.inside}.` });
    }
    // Moves go first (in the order found), then the rest.
    for (const [id, p] of planned) if (p.lines.length) changes.push({ kind: "place", id, name: p.before.name, lines: p.lines, before: p.before, after: p.after });
    const order = (ch: IndexChange) => (ch.kind === "new-place" ? 0 : ch.kind === "place" && ch.lines.some((l) => l.field !== "Description") ? 1 : 2);
    changes.sort((a, b) => order(a) - order(b));
    world = market;
  }

  // --- NPCs ---
  const npcRows = sheetRows(tables, "NPCs", "NPC");
  if (npcRows) {
    sheets.push("NPCs");
    for (const row of npcRows) {
      const found = c.npcs.filter((n) => fold(n.name) === fold(row.NPC));
      if (!found.length) {
        if (newNpcs.has(fold(row.NPC))) continue;
        const place = placeNamed(row.Where);
        if (!place) {
          skipped.push({ sheet: "NPCs", name: row.NPC, reason: blank(row.Where) ? "Not added: a new NPC needs a Where (a place in the campaign or on the Places sheet)." : `Not added: no single place called "${row.Where}".` });
          continue;
        }
        const npc: Npc = { id: newId(), name: row.NPC.slice(0, 160), description: blank(row["Description (summary)"]) ? "" : row["Description (summary)"]!.slice(0, 4000), locationId: place.id, visible: false, barterAllowed: false, controllerPurseId: null };
        const lines: IndexLine[] = [{ field: "Where", was: "", now: pathOf(world, place.id) }];
        if (npc.description) lines.push({ field: "Description", was: "", now: npc.description, players: true });
        const notes = [blank(row["DM notes"]) ? "" : row["DM notes"]!, blank(row.Sources) ? "" : `Sources: ${row.Sources}`].filter(Boolean).join("\n\n");
        if (notes) {
          npc.dmNotes = notes.slice(0, NPC_NOTES);
          lines.push({ field: "DM notes", was: "", now: npc.dmNotes });
        }
        const stance = row["Barter stance"]?.trim().toLowerCase();
        if (!blank(stance)) {
          if ((barterStances as readonly string[]).includes(stance!)) {
            npc.barter = { stance: stance as BarterStance };
            lines.push({ field: "Barter stance", was: "", now: stance! });
          } else skipped.push({ sheet: "NPCs", name: npc.name, reason: `Barter stance "${row["Barter stance"]}" isn't generous, fair or shrewd.` });
        }
        for (const [column, key] of NPC_LINE_COLUMNS) {
          const value = row[column];
          if (blank(value)) continue;
          if (value!.length > BARTER_LINE) {
            skipped.push({ sheet: "NPCs", name: npc.name, reason: `${column} is longer than 500 characters.` });
            continue;
          }
          npc.barter = { ...npc.barter, lines: { ...npc.barter?.lines, [key]: value } };
          lines.push({ field: column, was: "", now: value!, players: true });
        }
        newNpcs.set(fold(npc.name), npc.id);
        changes.push({ kind: "new-npc", id: npc.id, name: npc.name, lines, npc });
        continue;
      }
      if (found.length !== 1) {
        skipped.push({ sheet: "NPCs", name: row.NPC, reason: "Several NPCs have this name." });
        continue;
      }
      const before = found[0]!;
      const after = { ...before };
      const lines: IndexLine[] = [];
      const summary = row["Description (summary)"];
      if (!blank(summary) && !before.description.trim()) {
        after.description = summary!.slice(0, 4000);
        lines.push({ field: "Description", was: "", now: after.description, players: true });
      }
      const known = () => `${after.description}\n${after.dmNotes ?? ""}`;
      for (const [label, value] of [["DM notes", row["DM notes"]], ["Sources", row.Sources]] as const) {
        if (blank(value) || holds(known(), value!)) continue;
        const line = label === "Sources" ? `Sources: ${value}` : value!;
        const next = add(after.dmNotes, line);
        if (next.length > NPC_NOTES) {
          skipped.push({ sheet: "NPCs", name: before.name, reason: `${label} don't fit in its DM notes (2,000 characters).` });
          continue;
        }
        lines.push({ field: label === "Sources" ? "DM notes: sources" : "DM notes", was: after.dmNotes ?? "", now: next });
        after.dmNotes = next;
      }
      // Barter stance and lines: only what the NPC doesn't set itself (its own lines are kept).
      const stance = row["Barter stance"]?.trim().toLowerCase();
      if (!blank(stance) && !before.barter?.stance) {
        if ((barterStances as readonly string[]).includes(stance!)) {
          after.barter = { ...after.barter, stance: stance as BarterStance };
          lines.push({ field: "Barter stance", was: "", now: stance! });
        } else skipped.push({ sheet: "NPCs", name: before.name, reason: `Barter stance "${row["Barter stance"]}" isn't generous, fair or shrewd.` });
      }
      for (const [column, key] of NPC_LINE_COLUMNS) {
        const value = row[column];
        if (blank(value)) continue;
        const own = before.barter?.lines?.[key];
        if (own) {
          if (squash(own) !== squash(value!)) skipped.push({ sheet: "NPCs", name: before.name, reason: `${column} kept as it is.` });
          continue;
        }
        if (value!.length > BARTER_LINE) {
          skipped.push({ sheet: "NPCs", name: before.name, reason: `${column} is longer than 500 characters.` });
          continue;
        }
        after.barter = { ...after.barter, lines: { ...after.barter?.lines, [key]: value } };
        lines.push({ field: column, was: "", now: value!, players: true });
      }
      if (lines.length) changes.push({ kind: "npc", id: before.id, name: before.name, lines, before, after });
    }
  }

  // --- Shops ---
  const shopRows = sheetRows(tables, "Shops", "Shop");
  if (shopRows) {
    sheets.push("Shops");
    const newShops = new Set<string>();
    for (const row of shopRows) {
      const found = c.shops.filter((s) => fold(s.name) === fold(row.Shop));
      if (!found.length) {
        if (newShops.has(fold(row.Shop))) continue;
        newShops.add(fold(row.Shop));
        const place = placeNamed(row.Where);
        const notes = [!blank(row.Type) && !/^(black market|open|closed)$/i.test(row.Type!) ? `Type: ${row.Type}` : "", blank(row.Notes) ? "" : row.Notes!].filter(Boolean).join("\n\n").slice(0, SHOP_NOTES);
        const shop = { name: row.Shop.slice(0, 160), keeper: blank(row.Keeper) ? "" : row.Keeper!.slice(0, 160), notes, place: place ? place.name : blank(row.Where) ? "" : row.Where!.slice(0, 160), ...(place ? { locationId: place.id } : {}) };
        const lines: IndexLine[] = [];
        if (shop.place) lines.push({ field: "Where", was: "", now: place ? pathOf(world, place.id) : shop.place, players: true });
        if (shop.keeper) lines.push({ field: "Keeper", was: "", now: shop.keeper, players: true });
        if (shop.notes) lines.push({ field: "Notes", was: "", now: shop.notes, players: true });
        changes.push({ kind: "new-shop", id: newId(), name: shop.name, lines, shop });
        continue;
      }
      if (found.length !== 1) {
        skipped.push({ sheet: "Shops", name: row.Shop, reason: "Several shops have this name." });
        continue;
      }
      const before = found[0]!;
      const after = { ...before };
      const lines: IndexLine[] = [];
      if (!blank(row.Keeper) && !before.keeper.trim()) {
        after.keeper = row.Keeper!.slice(0, 160);
        lines.push({ field: "Keeper", was: "", now: after.keeper, players: true });
      } else if (!blank(row.Keeper) && fold(row.Keeper!) !== fold(before.keeper)) skipped.push({ sheet: "Shops", name: before.name, reason: `Keeper kept as ${before.keeper}.` });
      for (const value of [!blank(row.Type) && !/^(black market|open|closed)$/i.test(row.Type!) ? `Type: ${row.Type}` : "", row.Notes ?? ""]) {
        if (blank(value) || holds(after.notes, value)) continue;
        const next = add(after.notes, value);
        if (next.length > SHOP_NOTES) {
          skipped.push({ sheet: "Shops", name: before.name, reason: "Notes don't fit (4,000 characters)." });
          continue;
        }
        lines.push({ field: "Notes", was: after.notes, now: next, players: true });
        after.notes = next;
      }
      if (lines.length) changes.push({ kind: "shop", id: before.id, name: before.name, lines, before, after });
    }
  }

  // --- Quests (with each quest's "Where" from the Index sheet) ---
  const questRows = sheetRows(tables, "Quests", "Quest");
  if (questRows) {
    sheets.push("Quests");
    const where = new Map((sheetRows(tables, "Index", "Name") ?? []).filter((r) => fold(r.Type ?? "") === "quest" && !blank(r.Where)).map((r) => [fold(r.Name), r.Where]));
    const titled = (t: string) => c.quests.filter((q) => fold(q.title) === fold(t));
    // New quests get their IDs first, so "Comes after" can name a quest further down the sheet.
    const newQuests = new Map<string, { id: string; title: string }>();
    let room = MAX_QUESTS - c.quests.length;
    for (const row of questRows) {
      const t = row.Quest.trim().slice(0, 100);
      if (!t || titled(t).length || newQuests.has(fold(t))) continue;
      if (room-- <= 0) {
        skipped.push({ sheet: "Quests", name: t, reason: `Not added: a campaign holds ${MAX_QUESTS} quests.` });
        continue;
      }
      newQuests.set(fold(t), { id: newId(), title: t });
    }
    const npcId = (name: string) => {
      const found = c.npcs.filter((n) => fold(n.name) === fold(name));
      return found.length === 1 ? found[0]!.id : newNpcs.get(fold(name));
    };
    const npcName = (id: string) => c.npcs.find((n) => n.id === id)?.name ?? [...newNpcs].find(([, v]) => v === id)?.[0] ?? id;
    const done = new Set<string>();
    for (const row of questRows) {
      const fresh = newQuests.get(fold(row.Quest.trim().slice(0, 100)));
      if (fresh) {
        if (done.has(fresh.id)) continue;
        done.add(fresh.id);
        const lines: IndexLine[] = [];
        const draft: QuestDraft = { title: fresh.title, summary: blank(row["What players read"]) ? "" : row["What players read"]!.slice(0, 2000), locationIds: [], markers: [], areas: [], objectives: [] };
        if (draft.summary) lines.push({ field: "What players read", was: "", now: draft.summary, players: true });
        if (!blank(row.Type)) {
          draft.category = row.Type!.trim().slice(0, 40);
          lines.push({ field: "Type", was: "", now: draft.category });
        }
        if (!blank(row.Arc)) {
          draft.arc = row.Arc!.trim().slice(0, 60);
          lines.push({ field: "Arc", was: "", now: draft.arc });
        }
        if (!blank(row["Promised reward"])) {
          draft.rewardText = row["Promised reward"]!.slice(0, QUEST_TEXT.reward);
          lines.push({ field: "Promised reward", was: "", now: draft.rewardText, players: true });
        }
        const givers = (row["Quest giver"] ?? "").split(/\s*,\s*/).filter((g) => !blank(g)).map(npcId).filter((id): id is string => !!id);
        if (givers.length) {
          draft.giverNpcId = givers[0];
          lines.push({ field: "Given by", was: "", now: npcName(givers[0]!) });
        }
        for (const title of (row["Comes after"] ?? "").split(/\s*,\s*/).filter((t) => !blank(t))) {
          const earlier = titled(title)[0]?.id ?? newQuests.get(fold(title))?.id;
          if (!earlier || earlier === fresh.id || draft.after?.some((a) => a.questId === earlier) || (draft.after?.length ?? 0) >= MAX_QUEST_AFTER) continue;
          draft.after = [...(draft.after ?? []), { questId: earlier }];
          lines.push({ field: "Comes after", was: "", now: titled(title)[0]?.title ?? newQuests.get(fold(title))!.title });
        }
        const place = !blank(row.Where) ? row.Where! : where.get(fold(fresh.title));
        if (place) {
          draft.locationIds = placesIn(place, world).slice(0, MAX_QUEST_LOCATIONS);
          if (draft.locationIds.length) lines.push({ field: "Where (places)", was: "", now: draft.locationIds.map((id) => world.locations.find((l) => l.id === id)!.name).join(", "), players: true });
        }
        const notes: string[] = [];
        for (const [label, value] of [
          ["Objective (DM summary)", row["Objective (DM summary)"]],
          ["Prerequisite / trigger", row["Prerequisite / trigger"]],
          ["Outcome / follow-up", row["Outcome / follow-up"]],
          ["Downtime", row.Downtime],
          ["Book page", row["Book page"]],
        ] as const) {
          if (blank(value)) continue;
          notes.push(`${label}: ${value}`);
          lines.push({ field: `DM notes: ${label}`, was: "", now: value! });
        }
        const close = closingStatus(row.Status ?? "");
        if (!close && !blank(row.Status) && !/^(not started|active|open)$/i.test(row.Status!.trim())) notes.push(`Status: ${row.Status}`);
        if (notes.length) draft.dmNotes = notes.join("\n\n").slice(0, QUEST_TEXT.dmNotes);
        if (close) lines.push({ field: "Status", was: "", now: close === "completed" ? "Completed" : "Failed" });
        changes.push({ kind: "new-quest", id: fresh.id, name: fresh.title, lines, draft, ...(close ? { close } : {}) });
        continue;
      }
      const found = titled(row.Quest).filter((q) => !q.archived);
      if (found.length !== 1) {
        if (found.length > 1) skipped.push({ sheet: "Quests", name: row.Quest, reason: "Several quests have this title." });
        else if (titled(row.Quest).length) skipped.push({ sheet: "Quests", name: row.Quest, reason: "This quest is archived; it was kept as it is." });
        continue;
      }
      const q = found[0]!;
      const draft = c.draftOf(q);
      const lines: IndexLine[] = [];
      const text = (field: "summary" | "rewardText", label: string, value: string | undefined, max: number) => {
        if (blank(value)) return;
        const now = (draft[field] ?? "").trim();
        if (!now) {
          (draft as Record<string, unknown>)[field] = value!.slice(0, max);
          lines.push({ field: label, was: "", now: value!.slice(0, max), players: true });
        } else if (!holds(now, value!)) skipped.push({ sheet: "Quests", name: q.title, reason: `${label} kept as written in the campaign.` });
      };
      text("summary", "What players read", row["What players read"], 2000);
      text("rewardText", "Promised reward", row["Promised reward"], QUEST_TEXT.reward);
      if (!blank(row["Quest giver"]) && !draft.giverNpcId) {
        const giver = npcId(row["Quest giver"]!.split(/\s*,\s*/)[0]!);
        if (giver) {
          draft.giverNpcId = giver;
          lines.push({ field: "Given by", was: "", now: npcName(giver) });
        }
      }
      const after = (row["Comes after"] ?? "").split(/\s*,\s*/).filter((t) => !blank(t));
      for (const title of after) {
        const earlier = titled(title)[0] ?? newQuests.get(fold(title));
        if (!earlier || earlier.id === q.id || draft.after?.some((a) => a.questId === earlier.id) || (draft.after?.length ?? 0) >= MAX_QUEST_AFTER) continue;
        draft.after = [...(draft.after ?? []), { questId: earlier.id }];
        lines.push({ field: "Comes after", was: "", now: earlier.title });
      }
      const place = !blank(row.Where) ? row.Where! : where.get(fold(q.title));
      if (place) {
        const ids = placesIn(place, world).filter((id) => !draft.locationIds.includes(id));
        const room = MAX_QUEST_LOCATIONS - draft.locationIds.length;
        if (ids.length && room > 0) {
          draft.locationIds = [...draft.locationIds, ...ids.slice(0, room)];
          lines.push({ field: "Where (places)", was: "", now: ids.slice(0, room).map((id) => world.locations.find((l) => l.id === id)!.name).join(", "), players: true });
        }
      }
      for (const [label, value] of [
        ["Where", place],
        ["Objective (DM summary)", row["Objective (DM summary)"]],
        ["Prerequisite / trigger", row["Prerequisite / trigger"]],
        ["Outcome / follow-up", row["Outcome / follow-up"]],
        ["Downtime", row.Downtime],
        ["Book page", row["Book page"]],
      ] as const) {
        if (blank(value) || holds(draft.dmNotes, value!)) continue;
        const next = add(draft.dmNotes, `${label}: ${value}`);
        if (next.length > QUEST_TEXT.dmNotes) {
          skipped.push({ sheet: "Quests", name: q.title, reason: `${label} doesn't fit in its DM notes.` });
          continue;
        }
        lines.push({ field: `DM notes: ${label}`, was: "", now: value! });
        draft.dmNotes = next;
      }
      if (lines.length) changes.push({ kind: "quest", id: q.id, name: q.title, lines, revision: q.revision, draft });
    }
  }
  // --- Category sheets (Monsters, Spells, Magic Items…) ---
  const book = planBookEntries(tables, c.library);
  changes.push(...book.changes);
  skipped.push(...book.skipped);
  sheets.push(...book.sheets);
  return { changes, skipped, sheets };
}
