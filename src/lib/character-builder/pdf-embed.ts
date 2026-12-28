/**
 * The whole character inside a Lootsplitter PDF sheet (sheet-pdf.ts), kept apart from the PDF
 * writer so the importer can read it without loading pdf-lib.
 */
import type { PlaySheet } from "../characters/model.mjs";

/** The hidden form field that carries the character. */
export const EMBEDDED_FIELD = "LootsplitterCharacter";
export const EMBEDDED_PREFIX = "lootsplitter-character:v1:";

export function toBase64(bytes: Uint8Array) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/**
 * The character a Lootsplitter PDF carries, from its form fields (as `readPdfPlain` returns
 * them), or null for any other sheet. The caller validates it with the sheet schema.
 */
export function embeddedCharacter(fields: Record<string, string>): unknown {
  const raw = fields[EMBEDDED_FIELD];
  if (!raw || !raw.startsWith(EMBEDDED_PREFIX)) return null;
  try {
    const bin = atob(raw.slice(EMBEDDED_PREFIX.length));
    const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

/** The hidden field that records what every visible field held when the sheet was made. */
export const FIELDS_FIELD = "LootsplitterFields";
export const FIELDS_PREFIX = "lootsplitter-fields:v1:";

/** A visible field that no longer holds what Lootsplitter wrote into it. */
export type PdfEdit = {
  field: string;
  /** What the field is, in the sheet's own words ("Character name", "Armor Class"). */
  label: string;
  before: string;
  after: string;
  /** Whether Lootsplitter can read this change back into the character. */
  applies: boolean;
};

const tidy = (s: string) =>
  s
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trimEnd())
    .join("\n")
    .trim();
const whole = (min: number, max: number) => (v: string) => {
  const t = v.trim().replace(/^\+/, "");
  if (!/^-?\d+$/.test(t)) return undefined;
  const n = Number(t);
  return n >= min && n <= max ? n : undefined;
};
const words = (max: number) => (v: string) => (tidy(v).length <= max ? tidy(v) : undefined);
type Rule = { label: string; set: (sheet: PlaySheet, value: string) => PlaySheet | undefined };
const put = <V,>(read: (v: string) => V | undefined, write: (sheet: PlaySheet, value: V) => PlaySheet) => (sheet: PlaySheet, value: string) => {
  const parsed = read(value);
  return parsed === undefined ? undefined : write(sheet, parsed);
};
const name = put(words(120), (s, v) => (v ? { ...s, name: v } : s));
const score = (k: keyof PlaySheet["scores"]) => put(whole(1, 30), (s, v) => ({ ...s, scores: { ...s.scores, [k]: v } }));
const coin = (k: keyof PlaySheet["coins"]) => put(whole(0, 1_000_000_000), (s, v) => ({ ...s, coins: { ...s.coins, [k]: v } }));
/** The fields whose hand edits can be read back. Every other field is listed but not applied. */
const RULES: Record<string, Rule> = {
  CharacterName: { label: "Character name", set: name },
  "CharacterName 2": { label: "Character name (page 2)", set: name },
  ClassLevel: { label: "Class & level", set: put(words(120), (s, v) => ({ ...s, classes: v })) },
  Race: { label: "Species", set: put(words(120), (s, v) => ({ ...s, species: v })) },
  Background: { label: "Background", set: put(words(120), (s, v) => ({ ...s, background: v })) },
  XP: { label: "Experience", set: put(whole(0, 100_000_000), (s, v) => ({ ...s, xp: v })) },
  STR: { label: "Strength", set: score("str") },
  DEX: { label: "Dexterity", set: score("dex") },
  CON: { label: "Constitution", set: score("con") },
  INT: { label: "Intelligence", set: score("int") },
  WIS: { label: "Wisdom", set: score("wis") },
  CHA: { label: "Charisma", set: score("cha") },
  AC: { label: "Armor Class", set: put(whole(0, 99), (s, v) => ({ ...s, ac: v })) },
  HPMax: { label: "Hit point maximum", set: put(whole(1, 9999), (s, v) => ({ ...s, maxHp: v, hp: Math.min(s.hp, v) })) },
  HPCurrent: { label: "Current hit points", set: put(whole(0, 9999), (s, v) => ({ ...s, hp: v })) },
  HPTemp: { label: "Temporary hit points", set: put((v) => (v.trim() ? whole(0, 9999)(v) : 0), (s, v) => ({ ...s, tempHp: v })) },
  Speed: { label: "Speed", set: put(words(120), (s, v) => ({ ...s, speed: v })) },
  Conditions: { label: "Conditions", set: put(words(120), (s, v) => ({ ...s, conditions: v })) },
  Notes: { label: "Notes", set: put(words(12000), (s, v) => ({ ...s, notes: v })) },
  PP: { label: "Platinum", set: coin("pp") },
  GP: { label: "Gold", set: coin("gp") },
  EP: { label: "Electrum", set: coin("ep") },
  SP: { label: "Silver", set: coin("sp") },
  CP: { label: "Copper", set: coin("cp") },
};

function decoded(raw: string | undefined, prefix: string): unknown {
  if (!raw || !raw.startsWith(prefix)) return null;
  try {
    const bin = atob(raw.slice(prefix.length));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0))));
  } catch {
    return null;
  }
}

/**
 * The hand edits in a Lootsplitter PDF sheet: every visible field that differs from what the
 * sheet wrote, and the character with the readable ones applied. `sheet` is the character the
 * PDF carries (embeddedCharacter). Nothing is chosen here: the caller shows the list and lets
 * the player pick the edited character or the one as it was saved.
 *
 * null for a sheet made before 2026-12-28, which has no record of its fields: its edits can't
 * be told from its original values.
 */
export function pdfVisibleEdits(fields: Record<string, string>, sheet: PlaySheet): { edits: PdfEdit[]; edited: PlaySheet } | null {
  const record = decoded(fields[FIELDS_FIELD], FIELDS_PREFIX);
  if (!record || typeof record !== "object") return null;
  const edits: PdfEdit[] = [];
  let edited = sheet;
  for (const [field, was] of Object.entries(record as Record<string, unknown>)) {
    if (typeof was !== "string") continue;
    const before = tidy(was);
    const after = tidy(fields[field] ?? "");
    if (before === after) continue;
    const rule = RULES[field];
    const next = rule?.set(edited, after);
    if (next) edited = next;
    edits.push({ field, label: rule?.label ?? field, before, after, applies: !!next });
  }
  return { edits, edited };
}
