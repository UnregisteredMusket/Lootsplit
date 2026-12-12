// Blank files (owner, 2026-12-11: "a blank file generator that generates a blank document with the
// right header and formatting so the user can import it as an index after filling out the
// information. This way there is less of a chance for importing errors."). Each file carries the
// exact headings its importer reads: the index workbook (index-workbook-update.ts), the quest list
// (quest-import.ts) and the commodity list (commodity-import.ts). Made on the device; nothing is
// stored.

import { NPC_LINE_COLUMNS } from "./index-workbook-update.ts";
import { columnRoleLabels as ROLE_LABELS } from "./quest-import.ts";
import { writeXlsx, type XlsxSheet, type XlsxValidation } from "./xlsx-write.ts";

export const INDEX_MARKER = "lootsplit.index-workbook";
export const INDEX_SHEETS = ["Places", "NPCs", "Shops", "Quests"] as const;
export type IndexSheet = (typeof INDEX_SHEETS)[number];

type Column = { name: string; width: number; about: string; players?: true; list?: readonly string[]; names?: IndexSheet; strict?: boolean; max?: number; wrap?: true };
const PLACE_TYPES = ["Region", "City", "Town", "Area", "Room"];
const STATUSES = ["Not started", "Active", "Completed", "Failed"];

export const INDEX_COLUMNS: Record<IndexSheet, readonly Column[]> = {
  Places: [
    { name: "Place", width: 28, about: "The place's name." },
    { name: "Type", width: 12, about: "Region, City, Town, Area or Room. Left empty: a region at the top, a town in a region, an area in a city or town, otherwise a room.", list: PLACE_TYPES },
    { name: "Inside", width: 28, about: "The place it sits in: a name from the Place column or a place already in the campaign. Empty for a region.", names: "Places", strict: false },
    { name: "Description", width: 70, about: "What players read about it once they can see it.", players: true, max: 4000, wrap: true },
  ],
  NPCs: [
    { name: "NPC", width: 26, about: "The NPC's name." },
    { name: "Where", width: 26, about: "Where they are found. A new NPC needs one.", names: "Places", strict: false },
    { name: "Description (summary)", width: 50, about: "Who they are. Players read it once you reveal the NPC.", players: true, max: 4000, wrap: true },
    { name: "DM notes", width: 50, about: "Only you see these.", max: 2000, wrap: true },
    { name: "Sources", width: 30, about: "Book and page, for your reference. Only you see these." },
    { name: "Barter stance", width: 14, about: "generous, fair or shrewd. It changes barter odds as well as wording.", list: ["generous", "fair", "shrewd"] },
    ...NPC_LINE_COLUMNS.map(([name]) => ({
      name,
      width: 34,
      about: `What players hear.${name === "Line: counter-offer" ? " {coins} is the extra asked." : name === "Line: no interest" ? " {item} is the item offered." : name === "Line: come back later" ? " {time} is when to come back." : ""}`,
      players: true as const,
      max: 500,
    })),
  ],
  Shops: [
    { name: "Shop", width: 28, about: "The shop's name." },
    { name: "Where", width: 26, about: "The place it stands in.", names: "Places", strict: false, players: true },
    { name: "Keeper", width: 24, about: "Who runs it: an NPC or any name.", names: "NPCs", strict: false, players: true },
    { name: "Type", width: 18, about: "Smith, General, Alchemist… any word. Added to the shop's notes.", players: true },
    { name: "Notes", width: 60, about: "What players read about the shop.", players: true, max: 4000, wrap: true },
  ],
  Quests: [
    { name: "Quest", width: 30, about: "The quest's title (up to 100 characters)." },
    { name: "Arc", width: 16, about: "Arc, chapter or act." },
    { name: "Type", width: 14, about: "Main, Side, Faction… any word." },
    { name: "Status", width: 14, about: "Completed and Failed close a new quest; others stay open.", list: STATUSES },
    { name: "Quest giver", width: 24, about: "An NPC from the NPCs sheet or the campaign.", names: "NPCs", strict: false },
    { name: "Where", width: 26, about: "Places it happens, separated by commas.", players: true },
    { name: "What players read", width: 50, about: "Shown once you share the quest.", players: true, max: 2000, wrap: true },
    { name: "Objective (DM summary)", width: 40, about: "DM notes.", wrap: true },
    { name: "Prerequisite / trigger", width: 30, about: "DM notes." },
    { name: "Comes after", width: 28, about: "An earlier quest, by its title.", names: "Quests", strict: false },
    { name: "Outcome / follow-up", width: 36, about: "DM notes." },
    { name: "Downtime", width: 14, about: "DM notes, e.g. 1 week." },
    { name: "Book page", width: 14, about: "DM notes." },
    { name: "Promised reward", width: 30, about: "What players were promised.", players: true, max: 1000 },
  ],
};

/** Names already in the campaign, to start from ("Start from this campaign"). */
export type CampaignNames = Partial<Record<IndexSheet, readonly (readonly string[])[]>>;

const READ_ME: readonly (readonly string[])[] = [
  ["Lootsplitter campaign index"],
  [],
  ["How to use it", "Fill in one row per place, NPC, shop or quest and save the file as .xlsx. In Lootsplitter open Library › Library tools › Import files and choose it. You see every change before anything is saved."],
  ["Keep the headings", "Lootsplitter finds each column by its heading, so leave the heading row as it is. A column you don't need can stay empty."],
  ["Use the same names", "Write each name the same way everywhere: a quest giver as on the NPCs sheet, a Where or Inside as on the Places sheet. Drop-down lists offer the names you have typed. A place can also be written with the places above it, like Grey Coast › Saltmere."],
  ["New and existing", "A name the campaign doesn't have is added: new NPCs stay hidden from players and new quests stay with you until you share them. A name it has only gets what it is missing; nothing you wrote in Lootsplitter is replaced."],
  ["Empty cells", "Empty, None and a dash all count as empty."],
];
const EXAMPLES: readonly (readonly string[])[] = [
  [],
  ["Examples (write rows like these on the sheets)"],
  ["Places", "Grey Coast · Region · (no Inside) · A cold shore of fishing villages."],
  ["Places", "Saltmere · Town · Grey Coast · Netmakers and smugglers share the harbour."],
  ["NPCs", "Ida Brack · Saltmere · A netmaker · fair · Line: greeting: Mind the nets."],
  ["Shops", "Netmakers' Hall · Saltmere · Ida Brack · General · Rope, tar and nets."],
  ["Quests", "Mend the Wall · Act 1 · Side · Active · Ida Brack · Saltmere · The sea wall is failing."],
];

/** The blank index workbook (.xlsx): a Read me, the chosen sheets, and a hidden marker sheet. */
export function blankIndexWorkbook(sheets: readonly IndexSheet[] = INDEX_SHEETS, start: CampaignNames = {}): Uint8Array {
  const chosen = INDEX_SHEETS.filter((s) => sheets.includes(s));
  if (!chosen.length) throw Error("Choose at least one sheet.");
  const rows: string[][] = READ_ME.map((r) => [...r]);
  const titles = [1];
  for (const s of chosen) {
    rows.push([]);
    titles.push(rows.push([`${s} sheet`]));
    rows.push(["Column", "What goes here", "Players read it"]);
    for (const c of INDEX_COLUMNS[s]) rows.push([c.name, c.about, c.players ? "Yes" : ""]);
  }
  rows.push(...EXAMPLES.map((r) => [...r]));
  titles.push(rows.length - EXAMPLES.length + 2);
  const out: XlsxSheet[] = [{ name: "Read me", rows, widths: [26, 90, 16], titleRows: titles, boldColumn: 0, wrapColumns: [1] }];
  for (const s of chosen) {
    const cols = INDEX_COLUMNS[s];
    const validations: XlsxValidation[] = [];
    cols.forEach((c, i) => {
      if (c.list) validations.push({ column: i, list: c.list, prompt: c.about });
      else if (c.names && chosen.includes(c.names)) validations.push({ column: i, list: `${c.names}!$A$2:$A$2000`, strict: c.strict, prompt: c.about });
      if (c.max) validations.push({ column: i, maxLength: c.max });
    });
    out.push({
      name: s,
      header: true,
      rows: [cols.map((c) => c.name), ...(start[s] ?? []).map((r) => r.slice(0, cols.length))],
      widths: cols.map((c) => c.width),
      wrapColumns: cols.flatMap((c, i) => (c.wrap ? [i] : [])),
      validations,
    });
  }
  out.push({ name: "Lootsplitter", rows: [[INDEX_MARKER], ["1"], ["Lootsplitter reads this sheet to recognise the file."]], hidden: true });
  return writeXlsx(out);
}

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** The quest list headings, as the quest import names its columns. */
export const QUEST_LIST_COLUMNS = [
  ROLE_LABELS.title,
  ROLE_LABELS.category,
  ROLE_LABELS.arc,
  ROLE_LABELS.giver,
  ROLE_LABELS.summary,
  ROLE_LABELS.after,
  ROLE_LABELS.leadsTo,
  ROLE_LABELS.objectives,
  ROLE_LABELS.reward,
  ROLE_LABELS.location,
  ROLE_LABELS.status,
  ROLE_LABELS.outcome,
  ROLE_LABELS.notes,
];
/** A blank quest list (.csv): one heading row. */
export const blankQuestList = () => `${QUEST_LIST_COLUMNS.map(csvCell).join(",")}\r\n`;

/** The commodity import's columns, in its own order. */
export const COMMODITY_COLUMNS = ["id", "name", "unit", "category", "baseCopper", "weight", "description", "active", "materialKey"] as const;
/** A blank commodity list (.csv): one heading row. */
export const blankCommodities = () => `${COMMODITY_COLUMNS.join(",")}\r\n`;
