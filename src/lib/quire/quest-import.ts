// Quest index import (owner, 2026-12-05: "import this quest index into my … campaign"). A DM's own
// quest list (an Excel workbook, a CSV or a table pasted from a spreadsheet) becomes DM-only draft
// quests, one per row, with their type, arc and connections. Nothing here knows any campaign or
// book: columns are recognised by their headings, every choice is shown for review first, and the
// file is read on the device (quest-import.tsx). Only the chosen rows are sent, as `quest-save`
// commands whose IDs are fixed when the review opens, so a retried import never makes a quest twice.

import {
  MAX_QUEST_AFTER,
  MAX_QUEST_LOCATIONS,
  MAX_QUEST_OBJECTIVES,
  MAX_QUEST_OTHER_GIVERS,
  MAX_QUESTS,
  QUEST_TEXT,
  shortenQuestText,
  type QuestDraft,
} from "./quests-schema.ts";

export type SheetTable = { name: string; rows: string[][] };

// --- Reading files ---

/** Minimal .xlsx reader: the first row-and-column grid of every sheet, as text. */
export async function readXlsx(data: ArrayBuffer | Uint8Array): Promise<SheetTable[]> {
  const files = await unzip(data instanceof Uint8Array ? data : new Uint8Array(data));
  const text = (name: string) => {
    const bytes = files.get(name);
    // Element prefixes ("<x:row>") are dropped so one set of patterns reads every writer's output.
    return bytes ? new TextDecoder().decode(bytes).replace(/<(\/?)[A-Za-z][\w.-]*:/g, "<$1") : undefined;
  };
  const workbook = text("xl/workbook.xml");
  if (!workbook) throw Error("This file isn't an Excel workbook (.xlsx).");
  const rels = text("xl/_rels/workbook.xml.rels") ?? "";
  const targets = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(m[0], "Id");
    const target = attr(m[0], "Target");
    if (id && target) targets.set(id, target.replace(/^\/?(xl\/)?/, "xl/"));
  }
  const shared: string[] = [];
  for (const si of (text("xl/sharedStrings.xml") ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(runs(si[1]!));
  const tables: SheetTable[] = [];
  for (const m of workbook.matchAll(/<sheet\b[^>]*>/g)) {
    const name = decode(attr(m[0], "name") ?? `Sheet ${tables.length + 1}`);
    const target = targets.get(attr(m[0], "r:id") ?? "");
    const xml = target ? text(target) : undefined;
    if (!xml) continue;
    const rows: string[][] = [];
    for (const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>|<row\b[^>]*\/>/g)) {
      const index = Number(attr(row[0], "r") ?? rows.length + 1) - 1;
      const cells: string[] = [];
      for (const c of (row[1] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(c[1]!, "r");
        const col = ref ? columnIndex(ref) : cells.length;
        const type = attr(c[1]!, "t");
        const body = c[2] ?? "";
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        let value = "";
        if (type === "s") value = shared[Number(v)] ?? "";
        else if (type === "inlineStr") value = runs(/<is>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? "");
        else if (type === "b") value = v === "1" ? "TRUE" : v === "0" ? "FALSE" : "";
        else value = decode(v ?? "");
        cells[col] = value;
      }
      rows[index] = Array.from(cells, (x) => x ?? "");
    }
    tables.push({ name, rows: Array.from(rows, (r) => r ?? []) });
  }
  return tables;
}

function attr(tag: string, name: string) {
  const m = new RegExp(`\\s${name.replace(":", "\\:")}="([^"]*)"`).exec(tag);
  return m ? m[1] : undefined;
}
function decode(s: string) {
  return s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(lt|gt|amp|quot|apos));/gi, (_, dec, hex, named) =>
    dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : ({ lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" } as Record<string, string>)[named.toLowerCase()]!,
  );
}
/** The text of a shared or inline string: its <t> runs joined (phonetic hints left out). */
function runs(xml: string) {
  return decode([...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(""));
}
function columnIndex(ref: string) {
  let n = 0;
  for (const ch of /^[A-Z]+/i.exec(ref)?.[0].toUpperCase() ?? "A") n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

/** Reads the zip container of an .xlsx (stored or deflated entries). */
async function unzip(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--)
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw Error("This file isn't an Excel workbook (.xlsx).");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw Error("This workbook is damaged.");
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true);
    const comment = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extra + comment;
    if (!/^(xl\/workbook\.xml|xl\/_rels\/workbook\.xml\.rels|xl\/sharedStrings\.xml|xl\/worksheets\/[^/]+\.xml)$/.test(name)) continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = bytes.subarray(start, start + size);
    if (method === 0) files.set(name, raw);
    else if (method === 8) files.set(name, await inflate(raw));
    else throw Error("This workbook uses a compression Lootsplitter can't read. Save it as .xlsx or CSV.");
  }
  return files;
}
async function inflate(raw: Uint8Array) {
  const stream = new Blob([raw as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** CSV, or tab-separated text pasted from a spreadsheet. */
export function readDelimited(text: string, name = "Pasted"): SheetTable {
  const clean = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const first = clean.split("\n", 1)[0] ?? "";
  const sep = (first.match(/\t/g)?.length ?? 0) >= (first.match(/,/g)?.length ?? 0) && first.includes("\t") ? "\t" : first.includes(";") && !first.includes(",") ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && !cell) quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return { name, rows };
}

// --- Columns ---

export const columnRoles = [
  "title",
  "category",
  "arc",
  "giver",
  "summary",
  "after",
  "leadsTo",
  "objectives",
  "reward",
  "location",
  "status",
  "outcome",
  "notes",
  "ignore",
] as const;
export type ColumnRole = (typeof columnRoles)[number];
export const columnRoleLabels: Record<ColumnRole, string> = {
  title: "Quest name",
  category: "Type",
  arc: "Arc or chapter",
  giver: "Quest giver",
  summary: "What players read",
  after: "Comes after",
  leadsTo: "Leads to",
  objectives: "Objectives (one per line)",
  reward: "Promised reward",
  location: "Where (places)",
  status: "Status",
  outcome: "Actual outcome",
  notes: "DM notes",
  ignore: "Leave out",
};

/** A first guess from the heading; every column can be changed in the review. */
export function guessRole(heading: string): ColumnRole {
  const h = heading.toLowerCase();
  // DM-only columns first: "Objective (DM summary)" and "DM synopsis" are notes, not objectives.
  if (/\bdm\b|synopsis|secret|\bnotes?\b/.test(h)) return "notes";
  if (/actual|result/.test(h)) return "outcome";
  if (/^(status|state|progress)\b/.test(h)) return "status";
  if (/reward|payment|bounty/.test(h)) return "reward";
  if (/objectives|steps|tasks|goals/.test(h)) return "objectives";
  if (/location|where|^place/.test(h)) return "location";
  if (/prereq|trigger|requires?|unlocked by|comes after|depends/.test(h)) return "after";
  if (/outcome|follow|unlocks|leads to|next/.test(h) && !/actual/.test(h)) return "leadsTo";
  if (/giver|given by|patron|contact/.test(h)) return "giver";
  if (/^(type|kind|category)\b|quest type/.test(h)) return "category";
  if (/^(arc|chapter|act|season|part)\b/.test(h)) return "arc";
  if (/player|hook|read aloud|public/.test(h)) return "summary";
  if (/quest|title|name|event|mission/.test(h) && !/giver|note|summary|objective/.test(h)) return "title";
  return "notes";
}

/** The heading row: the first of the top ten rows with three or more cells and a quest-name column. */
export function headerRow(rows: string[][]) {
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const cells = rows[i]!.map((c) => c.trim());
    if (cells.filter(Boolean).length >= 3 && cells.some((c) => c && guessRole(c) === "title")) return i;
  }
  return rows.findIndex((r) => r.filter((c) => c.trim()).length >= 2);
}

// --- Rows ---

export type ImportRow = {
  key: string;
  /** Sheet name, then the row's position in it. */
  sheet: string;
  line: number;
  title: string;
  category: string;
  arc: string;
  giver: string;
  summary: string;
  notes: string;
  /** Text naming earlier quests, and text naming later quests, as written. */
  afterText: string[];
  leadsToText: string[];
  /** Objective cells (one objective per line), the promised reward, the place text as written. */
  objectives: string[];
  reward: string;
  location: string;
  /** The status as written ("Completed", "Not started"…) and what actually happened. */
  status: string;
  outcome: string;
  /** Rows of the same quest merged into this one ("Spring row 14"). */
  mergedFrom?: string[];
};

export type ColumnPlan = { sheet: string; headings: string[]; roles: ColumnRole[]; header: number };

export function planColumns(tables: SheetTable[]): ColumnPlan[] {
  return tables
    .map((t) => {
      const header = headerRow(t.rows);
      const headings = header < 0 ? [] : t.rows[header]!.map((c) => c.trim());
      return { sheet: t.name, headings, roles: headings.map((h) => (h ? guessRole(h) : "ignore")), header };
    })
    .filter((p) => p.header >= 0 && p.roles.includes("title"));
}

const EMPTY = /^(?:—|–|-|none|n\/a|na|tbd)?$/i;
/** In DM notes a written "None" says something ("Downtime: None"); only a dash or blank is empty. */
const EMPTY_NOTE = /^(?:—|–|-)?$/;

export function rowsFrom(tables: SheetTable[], plans: ColumnPlan[]): ImportRow[] {
  const out: ImportRow[] = [];
  for (const plan of plans) {
    const table = tables.find((t) => t.name === plan.sheet);
    if (!table) continue;
    table.rows.slice(plan.header + 1).forEach((cells, i) => {
      const value = (role: ColumnRole) =>
        plan.roles.flatMap((r, c) => (r === role && !EMPTY.test((cells[c] ?? "").trim()) ? [(cells[c] ?? "").trim()] : []));
      const title = value("title")[0];
      if (!title) return;
      const notes = plan.roles.flatMap((r, c) => {
        const cell = (cells[c] ?? "").trim();
        // Connection columns are kept as written too: conditions like "week 7" have no link.
        // The place text too: places are linked by name, and the words ("or the Sheltering Wood
        // if…") stay with the DM.
        if (!["notes", "after", "leadsTo", "location"].includes(r) || EMPTY_NOTE.test(cell) || /^not started$/i.test(cell)) return [];
        return [`${plan.headings[c] || "Note"}: ${cell}`];
      });
      const arcColumn = value("arc")[0];
      out.push({
        key: `${plan.sheet}:${plan.header + 2 + i}`,
        sheet: plan.sheet,
        line: plan.header + 2 + i,
        title: title.slice(0, 100),
        category: (value("category")[0] ?? "").slice(0, 40),
        // Without an arc column, a workbook's sheet names are the arcs (one tab per season or act).
        arc: (arcColumn ?? (plans.length > 1 ? plan.sheet : "")).slice(0, 60),
        giver: value("giver").join(" / "),
        summary: value("summary").join("\n\n").slice(0, 2000),
        notes: notes.join("\n"),
        afterText: value("after"),
        leadsToText: value("leadsTo"),
        objectives: value("objectives"),
        reward: value("reward").join("\n"),
        location: value("location").join("; "),
        status: value("status")[0] ?? "",
        outcome: value("outcome").join("\n"),
      });
    });
  }
  return out;
}

// --- Connections ---

const fold = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/[“”]/g, '"')
    .toLowerCase();

/**
 * Titles named in a piece of text, longest first, each at most once, and never inside a longer
 * word ("Shipwreck" in "Shipwrecked" doesn't count).
 */
export function namedTitles(text: string, titles: readonly string[]) {
  let hay = fold(text);
  const found: string[] = [];
  for (const title of [...new Set(titles)].sort((a, b) => b.length - a.length)) {
    const needle = fold(title).trim();
    if (needle.length < 3) continue;
    let from = 0;
    for (;;) {
      const at = hay.indexOf(needle, from);
      if (at < 0) break;
      const before = hay[at - 1] ?? " ";
      const after = hay[at + needle.length] ?? " ";
      if (!/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after)) {
        found.push(title);
        // Masked so a shorter title inside this one isn't found again.
        hay = hay.slice(0, at) + " ".repeat(needle.length) + hay.slice(at + needle.length);
        break;
      }
      from = at + 1;
    }
  }
  return found;
}

/**
 * The parts of a cell that state a connection: split at ";", leaving out parts that name another
 * quest without leading to it ("Alternative to …", "Same quest as …", "affects …", "not …").
 */
export function clauses(texts: string[]) {
  return texts
    .flatMap((t) => t.split(";"))
    .map((c) => c.trim())
    .filter((c) => c && !/^(?:alternative|instead|same quest|unlike|affects|not\b|no\b)/i.test(c));
}

export type PlannedQuest = {
  row: ImportRow;
  /** The quest-save command ID, which is also the new quest's ID. */
  id: string;
  giverNpcId?: string;
  /** More quest-givers named in the row (protocol 38). */
  otherGiverNpcIds: string[];
  /** Giver names no NPC was chosen for: kept in DM notes. */
  giversInNotes: string[];
  after: { questId: string; title: string; note: string }[];
  /** Another row of this file is the same quest (same title): merged into that row's quest. */
  duplicateOf?: string;
  /** A quest already in the campaign has this title: updated if the DM ticks it. */
  existingId?: string;
};

/** How much a row says: the fullest row of a repeated title becomes the quest. */
const rowWeight = (r: ImportRow) =>
  [r.summary, r.notes, r.reward, r.location, r.outcome, ...r.objectives, ...r.afterText, ...r.leadsToText].join("").length;

/**
 * One row per quest: a title written on several rows (a stub pointing to the full entry, or the
 * same quest in two seasons) becomes one row, the fullest. Its empty cells are filled from the
 * others, and their other text is kept in its DM notes, so nothing written is lost.
 */
export function mergeRepeats(rows: readonly ImportRow[]): { rows: ImportRow[]; repeats: Map<string, string> } {
  const groups = new Map<string, ImportRow[]>();
  for (const r of rows) {
    const key = fold(r.title).trim();
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  /** Row key of a repeat → row key of the row it was merged into. */
  const repeats = new Map<string, string>();
  const merged = new Map<string, ImportRow>();
  for (const group of groups.values()) {
    if (group.length === 1) continue;
    const primary = group.reduce((best, r) => (rowWeight(r) > rowWeight(best) ? r : best));
    let row: ImportRow = { ...primary, mergedFrom: [] };
    for (const other of group) {
      if (other === primary) continue;
      repeats.set(other.key, primary.key);
      const where = `${other.sheet} row ${other.line}`;
      // The other row's own text where it differs ("See the autumn entry"), so nothing is lost.
      const differs = (label: string, mine: string, theirs: string) => (theirs && theirs !== mine ? [`${label}: ${theirs}`] : []);
      const extra = [
        ...differs("What players read", row.summary, other.summary),
        ...differs("Objectives", row.objectives.join("\n"), other.objectives.join("\n")),
        ...differs("Promised reward", row.reward, other.reward),
        ...differs("Actual outcome", row.outcome, other.outcome),
        ...(other.status && other.status !== row.status && !/^not started$/i.test(other.status) ? [`Status: ${other.status}`] : []),
        ...other.notes.split("\n").filter((line) => line && !row.notes.split("\n").includes(line)),
      ];
      row = {
        ...row,
        category: row.category || other.category,
        giver: row.giver || other.giver,
        summary: row.summary || other.summary,
        reward: row.reward || other.reward,
        location: row.location || other.location,
        status: row.status && !/^not started$/i.test(row.status) ? row.status : other.status || row.status,
        outcome: row.outcome || other.outcome,
        objectives: row.objectives.length ? row.objectives : other.objectives,
        afterText: [...row.afterText, ...other.afterText.filter((t) => !row.afterText.includes(t))],
        leadsToText: [...row.leadsToText, ...other.leadsToText.filter((t) => !row.leadsToText.includes(t))],
        notes: [row.notes, ...(extra.length ? [`Also listed on ${where}:`, ...extra] : [])].filter(Boolean).join("\n"),
        mergedFrom: [...(row.mergedFrom ?? []), where],
      };
    }
    merged.set(primary.key, row);
  }
  return { rows: rows.map((r) => merged.get(r.key) ?? r), repeats };
}

/**
 * Turns rows into quests: an ID each, the giver matched to an NPC by name, and connections from
 * the "Comes after" text (titles it names) and the "Leads to" text (the rows it names come after
 * this one). Connections may point to quests already in the campaign.
 */
export function planQuests(
  rows: ImportRow[],
  context: {
    importId: string;
    existing: { id: string; title: string }[];
    npcs: { id: string; name: string }[];
    /** The DM's choices from the givers step: folded giver name → NPC ID (existing or new). */
    givers?: ReadonlyMap<string, string>;
  },
): PlannedQuest[] {
  // Each quest's ID is a hash of the random import ID and the row: fixed for this review (so a retry
  // never makes a quest twice) but unrelated between rows, so players who see some imported quests
  // can't count or place the ones still hidden.
  const { rows: mergedRows, repeats } = mergeRepeats(rows);
  rows = mergedRows;
  const planned: PlannedQuest[] = rows.map((row) => ({
    row,
    id: `quest-${hashId(`${context.importId}|${row.key}`)}`,
    after: [],
    otherGiverNpcIds: [],
    giversInNotes: [],
  }));
  const byTitle = new Map<string, string>();
  const existingIds = new Set<string>();
  for (const q of context.existing)
    if (!byTitle.has(fold(q.title).trim())) {
      byTitle.set(fold(q.title).trim(), q.id);
      existingIds.add(q.id);
    }
  const idOfRow = new Map(planned.map((p) => [p.row.key, p.id]));
  for (const p of planned) {
    const key = fold(p.row.title).trim();
    const repeatOf = repeats.get(p.row.key);
    const first = byTitle.get(key);
    if (repeatOf) p.duplicateOf = idOfRow.get(repeatOf);
    else if (first && existingIds.has(first)) p.existingId = first;
    else if (!first) byTitle.set(key, p.id);
    const ids: string[] = [];
    for (const name of splitGivers(p.row.giver)) {
      const chosen = context.givers ? context.givers.get(giverKey(name)) : context.npcs.find((n) => giverKey(n.name) === giverKey(name))?.id;
      if (!chosen) p.giversInNotes.push(name);
      else if (!ids.includes(chosen)) ids.push(chosen);
    }
    if (ids[0]) p.giverNpcId = ids[0];
    p.otherGiverNpcIds = ids.slice(1, 1 + MAX_QUEST_OTHER_GIVERS);
    // More givers than a quest holds: the rest are named in DM notes.
    for (const extra of ids.slice(1 + MAX_QUEST_OTHER_GIVERS))
      p.giversInNotes.push(context.npcs.find((n) => n.id === extra)?.name ?? "");
  }
  // A row merged into another, or an existing quest's row, links through that quest.
  const linkId = (p: PlannedQuest) => p.existingId ?? p.duplicateOf ?? p.id;
  const titles = [...context.existing.map((q) => q.title), ...rows.map((r) => r.title)];
  const idOf = (title: string) => byTitle.get(fold(title).trim())!;
  const titleOf = new Map([...context.existing.map((q) => [q.id, q.title] as const), ...planned.map((p) => [p.id, p.row.title] as const)]);
  const link = (target: PlannedQuest, fromId: string, note: string) => {
    if (fromId === target.id || fromId === target.existingId || target.after.some((a) => a.questId === fromId) || target.after.length >= MAX_QUEST_AFTER) return;
    target.after.push({ questId: fromId, title: titleOf.get(fromId) ?? "", note: note.slice(0, 200) });
  };
  for (const p of planned) {
    // A repeated row's links were merged into the row it repeats.
    if (p.duplicateOf) continue;
    const self = p;
    for (const clause of clauses(p.row.afterText))
      for (const title of namedTitles(clause, titles)) link(self, idOf(title), clause);
    for (const clause of clauses(p.row.leadsToText))
      for (const title of namedTitles(clause, titles)) {
        const target = planned.find((x) => !x.duplicateOf && linkId(x) === idOf(title));
        if (target) link(target, linkId(self), clause);
      }
  }
  return planned;
}

// --- Quest givers ---

/**
 * How one giver name from the list is handled: an existing NPC, a new hidden NPC, the same NPC as
 * another name in the list ("Hrafen" and "Hrafen av Skeir"), or DM notes.
 */
export type GiverChoice =
  | { kind: "npc"; npcId: string }
  | { kind: "new"; name: string }
  | { kind: "same"; key: string }
  | { kind: "notes" };

/** The people a giver cell names: "Benna / Grindal", "Hrafen; Hlökk", "Ása & Hlökk". */
export function splitGivers(cell: string) {
  return cell
    .split(/\s*[/;,&+]\s*|\s+(?:and|or)\s+/i)
    .map((n) => n.trim())
    .filter((n) => n && !EMPTY.test(n));
}

/** A giver cell as a key: case, apostrophes and spacing don't matter. */
export const giverKey = (name: string) => fold(name).replace(/\s+/g, " ").trim();

/** Whether `short` is whole words of `long` ("Hrafen" in "Chief Hrafen av Skeir"). */
const wordsOf = (long: string, short: string) =>
  short.length >= 3 && long !== short && new RegExp(`(^|[^\\p{L}\\p{N}])${short.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "u").test(long);

/**
 * Each person the rows name as a giver, in first-seen order, with how many rows name them. A
 * name that is part of exactly one longer name in the list (a short form) says which: `aliasOf`.
 */
export function giverNames(rows: readonly ImportRow[]) {
  const out = new Map<string, { name: string; count: number }>();
  for (const r of rows)
    for (const name of splitGivers(r.giver)) {
      const key = giverKey(name);
      const seen = out.get(key);
      if (seen) seen.count++;
      else out.set(key, { name, count: 1 });
    }
  const keys = [...out.keys()];
  return [...out].map(([key, v]) => {
    const longer = keys.filter((k) => wordsOf(k, key));
    return { key, ...v, ...(longer.length === 1 ? { aliasOf: longer[0] } : {}) };
  });
}

/**
 * A first guess for a giver: the NPC with exactly that name, else the one NPC whose name contains it
 * as whole words or is contained in it ("Gunnvarr" and "Gunnvarr the Bold"), else DM notes. Nothing
 * is created unless the DM chooses it.
 */
export function suggestGiver(name: string, npcs: readonly { id: string; name: string }[]): GiverChoice {
  const key = giverKey(name);
  const exact = npcs.find((n) => giverKey(n.name) === key);
  if (exact) return { kind: "npc", npcId: exact.id };
  const near = npcs.filter((n) => wordsOf(giverKey(n.name), key) || wordsOf(key, giverKey(n.name)));
  return near.length === 1 ? { kind: "npc", npcId: near[0]!.id } : { kind: "notes" };
}

/** The ID a new giver NPC gets: fixed for this review, so a retry never makes it twice. */
export const newGiverId = (importId: string, key: string) => `npc-${hashId(`${importId}|giver|${key}`)}`;

/** The choice a name ends at, following "same as" (never round in a circle). */
function resolveGiver(choices: ReadonlyMap<string, GiverChoice>, key: string) {
  const seen = new Set<string>();
  let c = choices.get(key);
  while (c?.kind === "same" && !seen.has(c.key)) {
    seen.add(c.key);
    key = c.key;
    c = choices.get(key);
  }
  return c && c.kind !== "same" ? { key, choice: c } : undefined;
}

/** Folded giver name → NPC ID, for `planQuests`, from the DM's choices. */
export function giverMap(choices: ReadonlyMap<string, GiverChoice>, importId: string) {
  const map = new Map<string, string>();
  for (const key of choices.keys()) {
    const r = resolveGiver(choices, key);
    if (r?.choice.kind === "npc") map.set(key, r.choice.npcId);
    else if (r?.choice.kind === "new") map.set(key, newGiverId(importId, r.key));
  }
  return map;
}

/** Folded keys of the givers the chosen rows name, and the names they stand for. */
export function usedGiverKeys(rows: readonly ImportRow[], choices: ReadonlyMap<string, GiverChoice>) {
  const keys = new Set<string>();
  for (const r of rows)
    for (const name of splitGivers(r.giver)) {
      keys.add(giverKey(name));
      const resolved = resolveGiver(choices, giverKey(name));
      if (resolved) keys.add(resolved.key);
    }
  return keys;
}

/**
 * One `npc-create` per new giver: hidden from players, at the chosen place, no coins or goods. Only
 * givers named by a chosen row are created.
 */
export function giverCommands(
  choices: ReadonlyMap<string, GiverChoice>,
  context: { importId: string; locationId: string; usedKeys: ReadonlySet<string> },
) {
  return [...choices].flatMap(([key, c]) =>
    c.kind === "new" && context.usedKeys.has(key) && c.name.trim()
      ? [
          {
            // Its own hash, so the new NPC's ID never shows in the command or its activity line.
            id: `giver-${hashId(`${context.importId}|giver-command|${key}`)}`,
            kind: "npc-create" as const,
            npc: {
              id: newGiverId(context.importId, key),
              name: c.name.trim().slice(0, 160),
              description: "",
              locationId: context.locationId,
              visible: false,
              barterAllowed: false,
              controllerPurseId: null,
            },
            copper: 0,
            inventory: [],
          },
        ]
      : [],
  );
}

/** 64 bits of FNV-1a (two lanes), as hex. */
function hashId(text: string) {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c ^ (a >>> 7), 0x5bd1e995) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

/** A quest's status as a spreadsheet writes it. "Completed" and "Failed" close the quest. */
export function closingStatus(status: string): "completed" | "failed" | undefined {
  const s = status.trim().toLowerCase();
  if (/^(completed?|done|finished|succeeded|success)$/.test(s)) return "completed";
  if (/^(failed|lost|botched)$/.test(s)) return "failed";
  return undefined;
}

const NUMBERED = /^\s*(?:\d+[.)]|[-•*–—]|\(?[a-z]\)|step\s+\d+[:.)]?)\s+/i;
const OPTIONAL = /^\s*(?:\(optional\)|optional\s*[:\-–—]|\[optional\])\s*/i;

/**
 * The objectives a cell lists, one per line ("1. Find the body", "Optional: Ask Ása"): numbering
 * left out, "Optional:" ticks Optional. Lines past a quest's limit, or longer than an objective
 * holds, are kept whole in DM notes (`overflow`).
 */
export function parseObjectives(cells: readonly string[]) {
  const items: { text: string; optional: boolean }[] = [];
  const overflow: string[] = [];
  for (const raw of cells.flatMap((c) => c.split(/\n+/))) {
    let text = raw.replace(NUMBERED, "").trim();
    if (!text) continue;
    const optional = OPTIONAL.test(text);
    if (optional) text = text.replace(OPTIONAL, "").trim();
    if (!text) continue;
    if (items.length >= MAX_QUEST_OBJECTIVES) {
      overflow.push(raw.trim());
      continue;
    }
    if (text.length > QUEST_TEXT.objective) overflow.push(raw.trim());
    items.push({ text: shortenQuestText(text, QUEST_TEXT.objective), optional });
  }
  return { items, overflow };
}

/** Places named in the "Where" text, by their names in this campaign (whole words, longest first). */
export function matchPlaces(text: string, places: readonly { id: string; name: string }[]) {
  if (!text.trim()) return [];
  const byName = new Map<string, string>();
  for (const p of places) if (p.name.trim().length >= 3 && !byName.has(p.name)) byName.set(p.name, p.id);
  const found = namedTitles(text, [...byName.keys()]).map((name) => byName.get(name)!);
  // In the order the text names them.
  const at = (id: string) => fold(text).indexOf(fold(places.find((p) => p.id === id)!.name));
  return [...new Set(found)].sort((a, b) => at(a) - at(b)).slice(0, MAX_QUEST_LOCATIONS);
}

/** DM notes for an imported quest: the row's other columns, givers not linked, and anything kept whole. */
export function importNotes(p: PlannedQuest, extra: { overflow?: string[]; closed?: boolean } = {}) {
  const status = p.row.status.trim();
  const lines = [
    ...(p.giversInNotes.length ? [`Quest giver: ${p.giversInNotes.filter(Boolean).join(" / ")}`] : []),
    p.row.notes,
    // A status the quest can't hold ("Skipped", "Deferred", "In progress") stays as written.
    ...(status && !/^not started$/i.test(status) && !closingStatus(status) ? [`Status: ${status}`] : []),
    // What actually happened: the closing chronicle line when it fits, here otherwise.
    ...(p.row.outcome && !(extra.closed && p.row.outcome.length <= 1000) ? [`Actual outcome: ${p.row.outcome}`] : []),
    ...(extra.overflow?.length ? ["Objectives as written:", ...extra.overflow] : []),
    ...(p.row.reward.length > QUEST_TEXT.reward ? [`Promised reward: ${p.row.reward}`] : []),
  ].filter(Boolean);
  return shortenQuestText(lines.join("\n"), QUEST_TEXT.dmNotes);
}

/** Choices made in the review that shape every imported quest. */
export type ImportOptions = {
  importId: string;
  /** Places to match "Where" text against. */
  places: readonly { id: string; name: string }[];
  /** Imported objectives start hidden from players (reveal each in play). */
  hideObjectives: boolean;
};

/** The quest body a row describes. */
export function rowDraft(p: PlannedQuest, allIds: ReadonlySet<string>, options: ImportOptions): QuestDraft {
  const { items, overflow } = parseObjectives(p.row.objectives);
  const closing = closingStatus(p.row.status);
  const notes = importNotes(p, { overflow, closed: !!closing });
  return {
    title: p.row.title,
    summary: p.row.summary,
    ...(p.row.category ? { category: p.row.category } : {}),
    ...(p.row.arc ? { arc: p.row.arc } : {}),
    // Links to rows left out of the import are dropped; links to existing quests are kept.
    after: p.after.filter((a) => allIds.has(a.questId)).map((a) => ({ questId: a.questId, ...(a.note ? { note: a.note } : {}) })),
    ...(p.giverNpcId ? { giverNpcId: p.giverNpcId } : {}),
    ...(p.otherGiverNpcIds.length ? { otherGiverNpcIds: p.otherGiverNpcIds } : {}),
    locationIds: matchPlaces(p.row.location, options.places),
    markers: [],
    areas: [],
    objectives: items.map((o, i) => ({
      id: `objective-${hashId(`${options.importId}|${p.row.key}|${i}`)}`,
      text: o.text,
      ...(options.hideObjectives ? { hidden: true } : {}),
      ...(o.optional ? { optional: true } : {}),
    })),
    ...(p.row.reward ? { rewardText: shortenQuestText(p.row.reward, QUEST_TEXT.reward) } : {}),
    ...(notes ? { dmNotes: notes } : {}),
  };
}

/**
 * A "Completed" or "Failed" row closes its quest. What actually happened is added as a DM-only
 * chronicle line (spreadsheets often hold spoilers there); the DM can share it later.
 */
function closeCommand(p: PlannedQuest, questId: string, revision: number, importId: string) {
  const status = closingStatus(p.row.status);
  if (!status) return [];
  const text = p.row.outcome && p.row.outcome.length <= 1000 ? p.row.outcome : undefined;
  return [
    { id: `close-${hashId(`${importId}|close|${p.row.key}`)}`, kind: "quest-close" as const, questId, revision, status, message: false },
    ...(text
      ? [{ id: `outcome-${hashId(`${importId}|outcome|${p.row.key}`)}`, kind: "quest-log" as const, questId, revision: revision + 1, text, shared: false, message: false }]
      : []),
  ];
}

/**
 * One `quest-save` per chosen row: a DM-only draft whose ID is the command ID, then a
 * `quest-close` for a row whose status says it is done or failed.
 */
export function importCommands(chosen: PlannedQuest[], allIds: ReadonlySet<string>, options?: ImportOptions) {
  const opts: ImportOptions = options ?? { importId: "", places: [], hideObjectives: true };
  return chosen.flatMap((p) => [
    { id: p.id, kind: "quest-save" as const, questId: null, revision: null, quest: rowDraft(p, allIds, opts) },
    ...closeCommand(p, p.id, 0, opts.importId),
  ]);
}

/** An existing quest as the update step reads it. */
export type ExistingQuest = { id: string; revision: number; status: string; draft: QuestDraft };

/**
 * The existing quest with what the row adds: the row's text where it has some, givers, places and
 * connections joined, objectives whose text is new appended, and the row's notes added once.
 * Undefined when the row adds nothing (importing the same file again changes nothing).
 */
export function mergedDraft(existing: QuestDraft, row: QuestDraft): QuestDraft | undefined {
  const union = <T>(a: T[], b: T[], key: (x: T) => string, max: number) =>
    [...a, ...b.filter((x) => !a.some((y) => key(y) === key(x)))].slice(0, max);
  const giverNpcId = existing.giverNpcId ?? row.giverNpcId;
  const others = union(existing.otherGiverNpcIds ?? [], [...(row.giverNpcId ? [row.giverNpcId] : []), ...(row.otherGiverNpcIds ?? [])], (x) => x, 99)
    .filter((id) => id !== giverNpcId)
    .slice(0, MAX_QUEST_OTHER_GIVERS);
  const room = MAX_QUEST_OBJECTIVES - existing.objectives.length;
  const known = new Set(existing.objectives.map((o) => fold(o.text).trim()));
  const objectives = [...existing.objectives, ...row.objectives.filter((o) => !known.has(fold(o.text).trim())).slice(0, Math.max(0, room))];
  const oldNotes = existing.dmNotes ?? "";
  const newNotes = row.dmNotes ?? "";
  const dmNotes = !newNotes || oldNotes.includes(newNotes) ? oldNotes : oldNotes ? shortenQuestText(`${oldNotes}\n\n${newNotes}`, QUEST_TEXT.dmNotes) : newNotes;
  const merged: QuestDraft = {
    ...existing,
    summary: row.summary || existing.summary,
    category: row.category || existing.category || "",
    arc: row.arc || existing.arc || "",
    after: union(existing.after ?? [], row.after ?? [], (a) => a.questId, MAX_QUEST_AFTER),
    ...(giverNpcId ? { giverNpcId } : {}),
    otherGiverNpcIds: others,
    locationIds: union(existing.locationIds, row.locationIds, (x) => x, MAX_QUEST_LOCATIONS),
    objectives,
    ...(row.rewardText || existing.rewardText ? { rewardText: row.rewardText || existing.rewardText } : {}),
    ...(dmNotes ? { dmNotes } : {}),
  };
  return JSON.stringify(merged) === JSON.stringify(existing) ? undefined : merged;
}

/**
 * For ticked rows whose title is already a quest: one revision-checked `quest-save` that adds the
 * row to it (`mergedDraft`), then a `quest-close` if the row's status closes it and the quest isn't
 * already closed that way.
 */
export function updateCommands(chosen: PlannedQuest[], existing: readonly ExistingQuest[], allIds: ReadonlySet<string>, options: ImportOptions) {
  return chosen.flatMap((p) => {
    const quest = existing.find((q) => q.id === p.existingId);
    if (!quest) return [];
    // A quest that already has its giver doesn't need the row's unlinked giver names in its notes.
    const row = quest.draft.giverNpcId ? { ...p, giversInNotes: [] } : p;
    const draft = mergedDraft(quest.draft, rowDraft(row, allIds, options));
    const save = draft
      ? [{ id: `update-${hashId(`${options.importId}|update|${p.row.key}`)}`, kind: "quest-save" as const, questId: quest.id, revision: quest.revision, quest: draft }]
      : [];
    const status = closingStatus(p.row.status);
    const close = status && status !== quest.status ? closeCommand(p, quest.id, quest.revision + save.length, options.importId) : [];
    return [...save, ...close];
  });
}

export { MAX_QUESTS };
