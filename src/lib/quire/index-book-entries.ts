/**
 * Book entries in an index workbook (owner, 2026-12-23: "You may need to update the index to include
 * the capacity for these new categories"). Besides Places, NPCs, Shops and Quests, an index workbook
 * may carry one sheet per open5e.com category (Monsters, Magic Items, Classes, Species, Spells,
 * Backgrounds, Feats, Equipment, Rules, Conditions; "Open5e · Monsters" and the like are read too).
 * Each row becomes an entry of one resource pack ("Index workbook: book entries"): monsters are
 * creatures the encounter builder can add, magic items and equipment are items, the rest are
 * references, all with their book and page. Packs are DM-only (library-records.ts) and go through
 * the usual `resource-pack-import` command. Only what no pack in the campaign already has is added
 * (same kind and name), so applying the same workbook again adds nothing.
 */
import { canonicalJson } from "./canonical-json.ts";
import { resourcePackSchema, type ResourceEntry, type ResourceLibrary, type ResourcePack } from "./resource-packs.ts";
import type { SheetTable } from "./quest-import.ts";

export const BOOK_CATEGORIES = ["Monsters", "Magic Items", "Classes", "Species", "Spells", "Backgrounds", "Feats", "Equipment", "Rules", "Conditions"] as const;
export type BookCategory = (typeof BOOK_CATEGORIES)[number];
/** Each sheet's first heading: the entry's name. */
export const BOOK_NAME_COLUMN: Record<BookCategory, string> = {
  Monsters: "Creature",
  "Magic Items": "Item",
  Classes: "Option",
  Species: "Species",
  Spells: "Spell",
  Backgrounds: "Background",
  Feats: "Feat",
  Equipment: "Item",
  Rules: "Rule",
  Conditions: "Condition",
};
const THIS = "\u0000this workbook";
export const BOOK_PACK_ID = "index-workbook-book-entries";
export const BOOK_PACK_TITLE = "Index workbook: book entries";
const TEXT = 14000;

const squash = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
const fold = (s: string) => squash(s).normalize("NFKD").replace(/\p{M}/gu, "").replace(/[’‘]/g, "'");
const blank = (v: string | undefined) => !v || /^(none|—|–|-|n\/a)$/i.test(v.trim());
/** "Open5e · Monsters", "Monsters" and "monsters" are the same sheet. */
const sheetCategory = (name: string) => BOOK_CATEGORIES.find((c) => fold(name.replace(/^open5e\s*[·:\-–]\s*/i, "")) === fold(c));

export type BookRow = { category: BookCategory; row: Record<string, string> };
/** The category sheets of a workbook with a heading row, and their rows (a row needs a name). */
export function bookSheets(tables: readonly SheetTable[]): { sheet: string; category: BookCategory; rows: Record<string, string>[] }[] {
  const out: { sheet: string; category: BookCategory; rows: Record<string, string>[] }[] = [];
  for (const t of tables) {
    const category = sheetCategory(t.name);
    if (!category || out.some((o) => o.category === category)) continue;
    const key = BOOK_NAME_COLUMN[category];
    const head = t.rows.slice(0, 10).findIndex((r) => r.some((c) => fold(c ?? "") === fold(key)));
    if (head < 0) continue;
    const headers = t.rows[head]!.map((h) => (h ?? "").trim());
    const rows = t.rows
      .slice(head + 1)
      .map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? "").trim()])) as Record<string, string>)
      .filter((r) => !blank(r[key]));
    out.push({ sheet: t.name, category, rows });
  }
  return out.sort((a, b) => BOOK_CATEGORIES.indexOf(a.category) - BOOK_CATEGORIES.indexOf(b.category));
}

/** "Book p.12; Other Book p.40" with PDF pages "14; 42" (or none: the printed page is used). */
export function readSources(source: string, pdf: string): ResourceEntry["sources"] {
  const pdfs = (pdf ?? "").split(/[;,]/).map((p) => Number.parseInt(p.trim(), 10));
  const parts = source.split(";").map((s) => s.trim()).filter(Boolean);
  const out: ResourceEntry["sources"] = [];
  parts.forEach((part, i) => {
    const m = /^(.*?)[\s,]*(?:p\.?|page)\s*(\d+)\s*$/i.exec(part);
    const book = (m ? m[1]! : part).trim().slice(0, 200);
    const printed = m ? m[2]! : null;
    const page = Number.isInteger(pdfs[i]) && pdfs[i]! > 0 ? pdfs[i]! : printed ? Number(printed) : 1;
    if (book) out.push({ book, pdfPage: page, printedPage: printed });
  });
  return out.length ? out.slice(0, 30) : [{ book: "Index workbook", pdfPage: 1, printedPage: null }];
}

const num = (v: string | undefined) => {
  if (blank(v)) return null;
  const t = v!.replace(/,/g, "").trim();
  if (/^\d+\/\d+$/.test(t)) {
    const [a, b] = t.split("/").map(Number);
    return b ? a! / b : null;
  }
  const n = Number.parseFloat(t.replace(/^\+/, ""));
  return Number.isFinite(n) ? n : null;
};
const int = (v: string | undefined, min: number, max: number) => {
  const n = num(v);
  return n === null || !Number.isInteger(n) || n < min || n > max ? null : n;
};
/** "500 gp", "3 sp", "1,200gp" in copper; the first price in a detail line. */
export function priceCopper(text: string): number | null {
  const m = /(\d[\d,]*(?:\.\d+)?)\s?(pp|gp|ep|sp|cp)\b/i.exec(text);
  if (!m) return null;
  const rate = { pp: 1000, gp: 100, ep: 50, sp: 10, cp: 1 }[m[2]!.toLowerCase() as "gp"];
  const copper = Math.round(Number(m[1]!.replace(/,/g, "")) * rate);
  return Number.isFinite(copper) ? copper : null;
}
const RARITIES = ["very rare", "uncommon", "common", "rare", "legendary", "artifact", "varies"];
const rarityOf = (text: string) => RARITIES.find((r) => fold(text).includes(r)) ?? "";
const slug = (s: string) => fold(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "entry";

/**
 * Optional character builder columns (character builder phase 3): written into the entry's text
 * as labelled lines ("Hit die: d10"), which `campaignContent` in src/lib/character-builder/custom.ts
 * reads back. A row without them imports exactly as before. Features and Traits hold one line per
 * feature ("3: Name — text"), so they come last.
 */
export const BUILDER_COLUMNS: Partial<Record<BookCategory, readonly { name: string; about: string; block?: true }[]>> = {
  Classes: [
    { name: "Class", about: "For a subclass: the class it belongs to (Fighter, or a class on this sheet). Leave blank for a new class." },
    { name: "Hit die", about: "A new class's hit die: d6, d8, d10 or d12." },
    { name: "Primary ability", about: "Strength, or Strength or Dexterity. Used for multiclassing." },
    { name: "Saving throws", about: "Two abilities: Strength, Constitution." },
    { name: "Skills", about: "Choose 2: Athletics, Insight, Survival (or Choose any 3)." },
    { name: "Armor", about: "Light and medium armor, shields." },
    { name: "Weapons", about: "Simple and martial weapons." },
    { name: "Spellcasting", about: "Full, Half, Pact or None, and the ability: Full, Intelligence." },
    { name: "Subclass level", about: "The level a new class picks its subclass, like 3." },
    { name: "Improvements", about: "The levels with an Ability Score Improvement, like 4, 8, 12, 16, 19 (the default)." },
    { name: "Features", about: "One feature per line: 3: Grave Mark — what it does.", block: true },
  ],
  Species: [
    { name: "Size", about: "Medium or Small." },
    { name: "Speed", about: "Walking speed in feet, like 30." },
    { name: "Darkvision", about: "Range in feet, or blank." },
    { name: "Ability bonuses", about: "Fixed bonuses, like Constitution +2, Wisdom +1 (blank for 2024-style species)." },
    { name: "Subrace of", about: "For a subrace or lineage: the species it belongs to." },
    { name: "Traits", about: "One trait per line: Stone Sense — what it does.", block: true },
  ],
  Backgrounds: [
    { name: "Ability bonuses", about: "The three abilities a 2024 background raises: Strength, Dexterity, Constitution." },
    { name: "Skills", about: "Two skills: Athletics, Intimidation." },
    { name: "Tools", about: "A tool proficiency." },
    { name: "Feat", about: "The origin feat it grants." },
    { name: "Equipment", about: "Starting equipment: (A) … ; or (B) 50 GP." },
  ],
  Feats: [
    { name: "Feat type", about: "General, Origin, Fighting Style or Epic Boon." },
    { name: "Prerequisite", about: "Level 4+, Strength 13…" },
    { name: "Ability increase", about: "The abilities its +1 may go to: Strength or Dexterity (or Any)." },
    { name: "Repeatable", about: "Yes if it can be taken more than once." },
  ],
  Spells: [
    { name: "Level", about: "Cantrip or 1 to 9." },
    { name: "School", about: "Evocation, Necromancy…" },
    { name: "Classes", about: "The classes that offer it: Wizard, Warlock." },
    { name: "Tags", about: "Concentration, Ritual." },
  ],
};

function builderLines(category: BookCategory, row: Record<string, string>) {
  const cols = BUILDER_COLUMNS[category] ?? [];
  const plain = cols.filter((c) => !c.block && !blank(row[c.name])).map((c) => `${c.name}: ${row[c.name]!.replace(/\s*\n\s*/g, " ").trim()}`);
  const blocks = cols.filter((c) => c.block && !blank(row[c.name])).map((c) => `${c.name}:\n${row[c.name]!.trim()}`);
  return [plain.join("\n"), ...blocks].filter(Boolean);
}

/** One sheet row as a pack entry. */
export function bookEntry(category: BookCategory, row: Record<string, string>, id: string): ResourceEntry {
  const name = row[BOOK_NAME_COLUMN[category]]!.slice(0, 120);
  const type = row.Type ?? row.Kind ?? "";
  const detail = category === "Monsters" ? [row["Size, type, alignment"], row.CR && `CR ${row.CR}`, row.XP && `${row.XP} XP`].filter(Boolean).join(" · ") : row.Detail ?? "";
  // The builder's lines go last, so a Features block ends the text.
  const text = [detail, row.Summary, row.Source && `Source: ${row.Source}`, ...builderLines(category, row)].filter((v) => !blank(v)).join("\n\n").slice(0, TEXT);
  const common = {
    id,
    name,
    text,
    sources: readSources(row.Source ?? "", row["PDF page"] ?? ""),
    warnings: [] as string[],
    tags: [category, type].filter((t) => !blank(t)).map((t) => t.slice(0, 80)),
  };
  if (category === "Monsters") {
    const cr = num(row.CR);
    return {
      ...common,
      kind: "creature",
      stats: {
        ac: int(row.AC, 0, 100),
        hp: int(row.HP, 1, 1e6),
        cr: cr !== null && cr >= 0 && cr <= 30 ? cr : null,
        xp: int(row.XP, 0, 1e6),
        initiativeBonus: int(row.Initiative ?? row["Init"], -100, 100),
      },
    };
  }
  if (category === "Magic Items" || category === "Equipment")
    return {
      ...common,
      kind: "item",
      category: (type || category).slice(0, 80),
      rarity: category === "Magic Items" ? rarityOf(`${detail} ${type}`) : "",
      baseCopper: category === "Equipment" ? priceCopper(detail || row.Cost || "") : null,
    };
  return { ...common, kind: "reference" };
}

export type BookChange = { kind: "book-entry"; id: string; name: string; group: BookCategory; entry: ResourceEntry; lines: { field: string; was: string; now: string; players?: true }[] };
export type BookSkip = { sheet: string; name: string; reason: string };

/** What the category sheets would add: rows no pack in the campaign has (same kind and name). */
export function planBookEntries(tables: readonly SheetTable[], library: ResourceLibrary | undefined): { changes: BookChange[]; skipped: BookSkip[]; sheets: string[] } {
  const sheets = bookSheets(tables);
  const held = new Map<string, string>();
  for (const p of library?.packs ?? []) for (const e of p.entries) held.set(`${e.kind}:${fold(e.name)}`, p.title);
  const changes: BookChange[] = [];
  const skipped: BookSkip[] = [];
  const ids = new Set<string>();
  for (const { sheet, category, rows } of sheets) {
    for (const row of rows) {
      let entry: ResourceEntry;
      const base = `${slug(category)}-${slug(row[BOOK_NAME_COLUMN[category]]!)}`;
      let id = base;
      for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
      try {
        entry = bookEntry(category, row, id);
      } catch {
        skipped.push({ sheet, name: row[BOOK_NAME_COLUMN[category]]!, reason: "This row could not be read." });
        continue;
      }
      const k = `${entry.kind}:${fold(entry.name)}`;
      if (held.has(k)) {
        const from = held.get(k)!;
        const first = from === THIS ? changes.find((c) => `${c.entry.kind}:${fold(c.entry.name)}` === k) : undefined;
        if (first) {
          // The same entry in another book (a reprint): one entry citing both.
          const extra = entry.sources.filter((s) => !first.entry.sources.some((f) => f.book === s.book && f.printedPage === s.printedPage));
          first.entry.sources = [...first.entry.sources, ...extra].slice(0, 30);
          if (row.Source && !first.entry.text.includes(row.Source)) first.entry.text = `${first.entry.text}\n\nAlso in: ${row.Source}`.slice(0, TEXT);
          const src = first.lines.find((l) => l.field === "Source");
          if (src && row.Source) src.now = `${src.now}; ${row.Source}`;
          continue;
        }
        skipped.push({ sheet, name: entry.name, reason: `Already in the resource pack ${from}.` });
        continue;
      }
      held.set(k, THIS);
      ids.add(id);
      const missing = entry.kind === "creature" ? Object.entries(entry.stats).filter(([, v]) => v === null).map(([k]) => k) : [];
      changes.push({
        kind: "book-entry",
        id,
        name: entry.name,
        group: category,
        entry,
        lines: [
          { field: "Type", was: "", now: [entry.tags[1], entry.kind === "creature" && entry.stats.cr !== null ? `CR ${row.CR}` : ""].filter(Boolean).join(" · ") || category },
          { field: "Source", was: "", now: row.Source ?? "" },
          ...(missing.length ? [{ field: "Encounter use", was: "", now: `Missing ${missing.join(", ")}: add it before using it in an encounter.` }] : []),
        ].filter((l) => l.now),
      });
    }
  }
  return { changes, skipped, sheets: sheets.map((s) => s.sheet) };
}

/** A small, stable hash for a pack revision (same entries, same revision). */
function hash(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(36);
}
/** The chosen entries as packs of at most 1,200 entries and about 1 MB each (the import takes 1,500 and 1.5 MB). */
export function bookPacks(entries: readonly ResourceEntry[]): ResourcePack[] {
  const groups: ResourceEntry[][] = [];
  let bytes = 0;
  for (const e of entries) {
    const size = JSON.stringify(e).length;
    const last = groups[groups.length - 1];
    if (!last || last.length >= 1200 || bytes + size > 1_000_000) {
      groups.push([e]);
      bytes = size;
    } else {
      last.push(e);
      bytes += size;
    }
  }
  return groups.map((group, i) =>
    resourcePackSchema.parse({
      format: "lootsplit.resource-pack",
      version: 1,
      id: BOOK_PACK_ID,
      revision: `${new Date().toISOString().slice(0, 10)}-${hash(canonicalJson(group))}${groups.length > 1 ? `-${i + 1}` : ""}`,
      title: groups.length > 1 ? `${BOOK_PACK_TITLE} (${i + 1} of ${groups.length})` : BOOK_PACK_TITLE,
      description: "Monsters, magic items, classes, species, spells, backgrounds, feats, equipment, rules and conditions added from a campaign index workbook. Each entry names its book and page.",
      attribution: "From the DM's own campaign index workbook; each entry cites the book it came from. Book text stays the property of its publisher.",
      entries: group,
    }),
  );
}
