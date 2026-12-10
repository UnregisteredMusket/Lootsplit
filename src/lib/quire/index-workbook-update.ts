/**
 * Update from an index workbook (owner, 2026-12-09: "Review this document and add any missing
 * information in the current jungle saga campaign"). A DM fills in an index of the campaign in a
 * spreadsheet (sheets Places, NPCs, Shops, Quests and Index, as the campaign index workbook lays
 * them out) and brings it back; this plans what it adds to the campaign.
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
import { MAX_QUEST_AFTER, MAX_QUEST_LOCATIONS, QUEST_TEXT, type Quest, type QuestDraft } from "./quests-schema.ts";
import type { Npc } from "./world-schema.ts";
import { barterStances, type BarterLineKey, type BarterStance } from "./npc-barter-schema.ts";
import type { Shop } from "./types.ts";
import type { SheetTable } from "./quest-import.ts";

/** `players`: text players read once they can see the place, shop or quest. */
export type IndexLine = { field: string; was: string; now: string; players?: true };
export type IndexChange =
  | { kind: "place"; id: string; name: string; lines: IndexLine[]; before: MarketLocation; after: MarketLocation }
  | { kind: "npc"; id: string; name: string; lines: IndexLine[]; before: Npc; after: Npc }
  | { kind: "shop"; id: string; name: string; lines: IndexLine[]; before: Shop; after: Shop }
  | { kind: "quest"; id: string; name: string; lines: IndexLine[]; revision: number; draft: QuestDraft };
export type IndexSkip = { sheet: string; name: string; reason: string };
export type IndexPlan = { changes: IndexChange[]; skipped: IndexSkip[]; sheets: string[] };
export type IndexCampaign = {
  market: MarketLocations;
  npcs: readonly Npc[];
  shops: readonly Shop[];
  quests: readonly Quest[];
  /** The quest editor's draft of a quest (quest-view.ts `questDraft`). */
  draftOf: (q: Quest) => QuestDraft;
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
    const planned = new Map<string, { before: MarketLocation; after: MarketLocation; lines: IndexLine[]; move?: { kind: MarketLocation["kind"]; parentId: string | null; inside: string } }>();
    for (const row of placeRows) {
      const candidates = byName.get(fold(row.Place)) ?? [];
      const here =
        candidates.length === 1
          ? candidates[0]
          : candidates.find((l) => fold(pathOf(market, l.parentId)) === fold(row.Inside ?? "")) ?? undefined;
      if (!here) {
        skipped.push({ sheet: "Places", name: row.Place, reason: candidates.length ? "Several places have this name; none is inside the place the row names." : "No place with this name in the campaign." });
        continue;
      }
      if (planned.has(here.id)) continue;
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
    const order = (ch: IndexChange) => (ch.kind === "place" && ch.lines.some((l) => l.field !== "Description") ? 0 : 1);
    changes.sort((a, b) => order(a) - order(b));
  }

  // --- NPCs ---
  const npcRows = sheetRows(tables, "NPCs", "NPC");
  if (npcRows) {
    sheets.push("NPCs");
    for (const row of npcRows) {
      const found = c.npcs.filter((n) => fold(n.name) === fold(row.NPC));
      if (found.length !== 1) {
        skipped.push({ sheet: "NPCs", name: row.NPC, reason: found.length ? "Several NPCs have this name." : "No NPC with this name in the campaign." });
        continue;
      }
      const before = found[0]!;
      const after = { ...before };
      const lines: IndexLine[] = [];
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
    for (const row of shopRows) {
      const found = c.shops.filter((s) => fold(s.name) === fold(row.Shop));
      if (found.length !== 1) {
        skipped.push({ sheet: "Shops", name: row.Shop, reason: found.length ? "Several shops have this name." : "No shop with this name in the campaign." });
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
    for (const row of questRows) {
      const found = titled(row.Quest).filter((q) => !q.archived);
      if (found.length !== 1) {
        skipped.push({ sheet: "Quests", name: row.Quest, reason: found.length ? "Several quests have this title." : "No quest with this title in the campaign." });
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
        const giver = c.npcs.filter((n) => fold(n.name) === fold(row["Quest giver"]!));
        if (giver.length === 1) {
          draft.giverNpcId = giver[0]!.id;
          lines.push({ field: "Given by", was: "", now: giver[0]!.name });
        }
      }
      const after = (row["Comes after"] ?? "").split(/\s*,\s*/).filter((t) => !blank(t));
      for (const title of after) {
        const earlier = titled(title)[0];
        if (!earlier || earlier.id === q.id || draft.after?.some((a) => a.questId === earlier.id) || (draft.after?.length ?? 0) >= MAX_QUEST_AFTER) continue;
        draft.after = [...(draft.after ?? []), { questId: earlier.id }];
        lines.push({ field: "Comes after", was: "", now: earlier.title });
      }
      const place = where.get(fold(q.title));
      if (place) {
        const ids = placesIn(place, c.market).filter((id) => !draft.locationIds.includes(id));
        const room = MAX_QUEST_LOCATIONS - draft.locationIds.length;
        if (ids.length && room > 0) {
          draft.locationIds = [...draft.locationIds, ...ids.slice(0, room)];
          lines.push({ field: "Where (places)", was: "", now: ids.slice(0, room).map((id) => c.market.locations.find((l) => l.id === id)!.name).join(", "), players: true });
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
  return { changes, skipped, sheets };
}
