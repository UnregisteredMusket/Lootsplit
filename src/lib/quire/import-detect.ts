// Import files (owner, 2026-12-11: "see what can be combined into one import menu that accepts
// multiple kinds of files"; Library › Library tools). Each chosen file is recognised here from its
// name, its JSON `format` marker, its workbook sheets or its heading row, so the DM doesn't have to
// know which screen takes it. A file that could be several things asks; a file that belongs to its
// own screen (backups, maps, character sheets, books) says where to take it.

import { bookSheets } from "./index-book-entries.ts";
import { INDEX_MARKER } from "./blank-files.ts";
import { guessRole, headerRow, type SheetTable } from "./quest-import.ts";

export type FileKind =
  | "index"
  | "quests"
  | "sessions"
  | "npcs"
  | "names"
  | "commodities"
  | "resource-pack"
  | "property"
  | "map-pins"
  | "encounter"
  | "backup"
  | "character-sheet"
  | "book"
  | "picture";
export type Detected =
  | { kind: FileKind; what: string }
  /** Several kinds fit: the DM picks one. */
  | { kind: "ask"; what: string; choices: readonly FileKind[] }
  | { kind: "unknown"; what: string };

/** The kinds the Import files menu offers as a filter, and what each takes. */
export const KIND_LABELS: Record<FileKind, string> = {
  index: "Index workbook",
  quests: "Quest list",
  sessions: "Session write-ups",
  npcs: "NPC file",
  names: "Place and shop names",
  commodities: "Commodity list",
  "resource-pack": "Resource pack",
  property: "Property operations",
  "map-pins": "Map pins",
  encounter: "Encounter",
  backup: "Campaign backup",
  "character-sheet": "Character sheet",
  book: "Rulebook or adventure",
  picture: "Picture or map",
};

const fold = (s: string) => s.trim().toLowerCase();
const INDEX_KEYS: [string, string][] = [
  ["places", "place"],
  ["npcs", "npc"],
  ["shops", "shop"],
  ["quests", "quest"],
];
/** The Market's name import: columns region, city, town, area and shop. */
const NAME_COLUMNS = ["region", "city", "town", "area", "shop"];
const COMMODITY_REQUIRED = ["id", "name", "unit", "category", "baseCopper", "weight"];

/** An .xlsx whose sheets are the index's (or that carries the blank file's marker sheet), book sheets included. */
export function indexSheets(tables: readonly SheetTable[]): string[] {
  const marker = tables.some((t) => t.rows[0]?.[0] === INDEX_MARKER);
  const found = INDEX_KEYS.filter(([sheet, key]) =>
    tables.some((t) => fold(t.name) === sheet && t.rows.slice(0, 10).some((r) => r.some((c) => fold(c ?? "") === key))),
  ).map(([sheet]) => tables.find((t) => fold(t.name) === sheet)!.name);
  const book = bookSheets(tables).map((b) => b.sheet);
  return found.length || book.length || marker ? [...found, ...book] : [];
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const dataRows = (rows: readonly string[][], head: number) => rows.slice(head + 1).filter((r) => r.some((c) => c?.trim())).length;

/** What a table of rows (a sheet, a CSV) holds: a commodity list or a quest list. */
function fromTable(t: SheetTable): Detected | undefined {
  const head = t.rows.findIndex((r) => r.some((c) => c?.trim()));
  if (head < 0) return undefined;
  const cells = t.rows[head]!.map((c) => c.trim());
  if (cells.length > 1 && cells.every((c) => NAME_COLUMNS.includes(fold(c))))
    return { kind: "names", what: `Place and shop names · ${plural(dataRows(t.rows, head), "row")}` };
  if (COMMODITY_REQUIRED.every((h) => cells.includes(h)))
    return { kind: "commodities", what: `Commodity list · ${plural(dataRows(t.rows, head), "commodity", "commodities")}` };
  const q = headerRow(t.rows);
  const heading = t.rows[q] ?? [];
  if (q >= 0 && heading.filter((c) => c.trim()).length >= 3 && heading.some((c) => c.trim() && guessRole(c) === "title"))
    return { kind: "quests", what: `Quest list · ${plural(dataRows(t.rows, q), "row")}` };
  return undefined;
}

/** Recognise an .xlsx from its sheets. */
export function detectWorkbook(tables: readonly SheetTable[]): Detected {
  const index = indexSheets(tables);
  if (index.length || tables.some((t) => t.rows[0]?.[0] === INDEX_MARKER)) {
    const books = new Map(bookSheets(tables).map((b) => [b.sheet, b]));
    const counts = index.map((name) => {
      const b = books.get(name);
      if (b) return b.rows.length ? `${b.rows.length} ${b.category.toLowerCase()}` : "";
      const t = tables.find((x) => x.name === name)!;
      const head = t.rows.findIndex((r) => r.some((c) => INDEX_KEYS.some(([, key]) => fold(c ?? "") === key)));
      return `${dataRows(t.rows, head)} ${name === "NPCs" ? "NPCs" : name.toLowerCase()}`;
    });
    return { kind: "index", what: `Index workbook · ${counts.filter(Boolean).join(", ") || "no rows yet"}` };
  }
  for (const t of tables) {
    const found = fromTable(t);
    if (found) return found;
  }
  return { kind: "unknown", what: "A workbook with no heading row Lootsplitter knows" };
}

/** Recognise a text file (JSON, CSV, TSV, TXT, Markdown) from its name and text. */
export function detectText(name: string, text: string): Detected {
  const ext = fold(name.split(".").pop() ?? "");
  const body = text.replace(/^\uFEFF/, "").trim();
  if (ext === "json" || /^[{[]/.test(body)) {
    let v: unknown;
    try {
      v = JSON.parse(body);
    } catch {
      return { kind: "unknown", what: "A JSON file that can't be read" };
    }
    const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    const format = typeof o.format === "string" ? o.format : "";
    const count = (key: string) => (Array.isArray(o[key]) ? (o[key] as unknown[]).length : 0);
    if (format === "lootsplit.npcs") return { kind: "npcs", what: `NPC file · ${plural(count("npcs"), "NPC")}` };
    if (format === "lootsplit.resource-pack-bundle") return { kind: "resource-pack", what: `Resource pack bundle · ${plural(count("packs"), "pack")}` };
    if (format === "lootsplit.resource-pack") return { kind: "resource-pack", what: "Resource pack" };
    if (format === "lootsplit.property-operations") return { kind: "property", what: "Property operations set-up" };
    if (format === "lootsplit.map-pins") return { kind: "map-pins", what: `Map pins · ${plural(count("pins"), "pin")}` };
    if (o.kind === "quire-table") return { kind: "backup", what: "Campaign backup" };
    if (o.version === 1 && Array.isArray(o.commodities)) return { kind: "commodities", what: `Commodity list · ${plural(count("commodities"), "commodity", "commodities")}` };
    const enc = (o.body && typeof o.body === "object" ? o.body : o) as Record<string, unknown>;
    if (Array.isArray(enc.loot) && Array.isArray(enc.tables)) return { kind: "encounter", what: "Encounter" };
    if (Array.isArray(v) && v.length && v.every((x) => typeof x === "string" || (x && typeof x === "object" && Object.keys(x).every((k) => NAME_COLUMNS.includes(k)))))
      return { kind: "names", what: `Place and shop names · ${plural(v.length, "name")}` };
    return { kind: "unknown", what: "A JSON file Lootsplitter doesn't recognise" };
  }
  if (["csv", "tsv", "txt", "md", "markdown"].includes(ext)) {
    const delimiter = ext === "tsv" || (body.split("\n")[0] ?? "").includes("\t") ? "\t" : ",";
    if (ext !== "md" && ext !== "markdown") {
      const rows = body.split(/\r?\n/).slice(0, 12).map((l) => l.split(delimiter));
      const found = fromTable({ name, rows });
      if (found) return found;
    }
    if (!body) return { kind: "unknown", what: "An empty file" };
    const lines = body.split(/\r?\n/).filter((l) => l.trim());
    // Short lines only: a list of names. Longer text: session write-ups or names.
    if (lines.length && lines.every((l) => l.length <= 80 && !/[.!?]\s+\S/.test(l)))
      return { kind: "ask", what: `${plural(lines.length, "line")}: names, or session write-ups?`, choices: ["names", "sessions"] };
    return { kind: "ask", what: "Text: session write-ups, or names?", choices: ["sessions", "names"] };
  }
  return { kind: "unknown", what: "A file Lootsplitter doesn't recognise" };
}

/** Recognise a file Lootsplitter reads elsewhere from its name alone (PDF, pictures, maps). */
export function detectByName(name: string): Detected | undefined {
  const ext = fold(name.split(".").pop() ?? "");
  if (ext === "pdf") return { kind: "ask", what: "A PDF: a session write-up, a character sheet or a book?", choices: ["sessions", "character-sheet", "book"] };
  if (["png", "jpg", "jpeg", "webp", "gif", "mp4", "webm", "uvtt", "dd2vtt", "df2vtt"].includes(ext)) return { kind: "picture", what: "A picture or map" };
  return undefined;
}
