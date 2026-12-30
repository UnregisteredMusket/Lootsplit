/**
 * The exportable character sheet as a fillable PDF (owner, 2026-12-28: "For the character sheet,
 * let's make the exportable PDF something like this, and make sure Lootsplitter is able to import/
 * read this kind of sheet … Check the license for the DnD 5e sheet and see if we can use that one.
 * Otherwise we need to find an open license alternative or create one in the same format and
 * style.").
 *
 * The publisher's sheet is "© Wizards of the Coast … Permission is granted to photocopy this
 * document for personal use" with its trademark and art on it, so it can't be redistributed in
 * the app. This sheet is Lootsplitter's own drawing in the same familiar arrangement (identity
 * across the top, abilities with saves and skills down the left, defence and attacks in the
 * middle, features on the right, proficiencies and equipment along the bottom; a second page for
 * details, resources and spells). No art, logo, wording or fonts are copied: shapes are drawn
 * here and the text uses the PDF standard fonts. The emblem is Lootsplitter's own kobold mark
 * (owner, 2026-12-29: "the Lootsplitter specific character sheet should use this logo").
 *
 * Every box is a form field, named as the widely used fifth-edition form sheets name them
 * ("CharacterName", "ClassLevel", "STR", "STRmod", "ST Strength", "Wpn Name", "Wpn1 AtkBonus",
 * "HPMax", "ProficienciesLang", "Equipment", "CP" …), so Lootsplitter's own importer and other
 * tools that read those sheets read this one. A hidden field, "LootsplitterCharacter", carries the
 * whole character as JSON, so importing a Lootsplitter PDF back loses nothing (the portrait
 * excepted, which stays in the character file).
 */
import { PDFDocument, PDFFont, PDFName, PDFPage, PDFString, StandardFonts, rgb, type PDFForm, type PDFImage } from "pdf-lib";
import type { PlaySheet } from "../characters/model.mjs";
export { EMBEDDED_FIELD, embeddedCharacter } from "./pdf-embed.ts";
import { detailsOf } from "./details.ts";
import { sheetNotices, sheetNumbers } from "./printable.ts";

import { EMBEDDED_FIELD, EMBEDDED_PREFIX, FIELDS_FIELD, FIELDS_PREFIX, toBase64 } from "./pdf-embed.ts";

const W = 612;
const H = 792;
const INK = rgb(0.13, 0.12, 0.11);
const MUTED = rgb(0.42, 0.4, 0.37);
const PAPER = rgb(1, 1, 1);
const ACCENT = rgb(0.45, 0.17, 0.14);
// Lootsplitter's colours: the website's maroon ink and the app's gold, on parchment.
const MAROON = ACCENT;
const GOLD = rgb(0.78, 0.6, 0.32);
const PARCHMENT = rgb(0.98, 0.95, 0.88);
/** The kobold mark (docs/brand/04, one colour, for dark backgrounds), as the site serves it. */
export const SHEET_LOGO_URL = "/brand/kobold-mark-parchment-384.png";
/** The mark's square on the page, in points: it sits inside the medallion (radius 24). */
const LOGO_SIZE = 36;

const ABILITIES = [
  ["str", "Strength", ["Athletics"]],
  ["dex", "Dexterity", ["Acrobatics", "Sleight of Hand", "Stealth"]],
  ["con", "Constitution", []],
  ["int", "Intelligence", ["Arcana", "History", "Investigation", "Nature", "Religion"]],
  ["wis", "Wisdom", ["Animal Handling", "Insight", "Medicine", "Perception", "Survival"]],
  ["cha", "Charisma", ["Deception", "Intimidation", "Performance", "Persuasion"]],
] as const;
const mod = (score: number) => Math.floor((score - 10) / 2);
const signed = (n: number) => (n >= 0 ? `+${n}` : `-${Math.abs(n)}`);
/** Lines of the builder's features text that are proficiencies (they go in their own box). */
const PROFICIENCY_LINE = /^(Saving throws|Skills|Weapons|Armor|Tools|Languages|Darkvision \d|Weapon Mastery|Multiclass proficiencies|Sources):?/;

type Ctx = {
  page: PDFPage;
  form: PDFForm;
  serif: PDFFont;
  serifBold: PDFFont;
  sans: PDFFont;
  sansBold: PDFFont;
  safe: (s: string) => string;
  /** Text for a form box: only characters every reader's own redraw can show (plainText). */
  boxed: (s: string) => string;
  blank: boolean;
  logo?: PDFImage;
  /** What each text field held when the sheet was made, so an import can tell a hand edit. */
  written: Record<string, string>;
};

/** pdf-lib's standard fonts speak WinAnsi only: swap or drop anything else. */
function safeText(font: PDFFont) {
  const ok = new Map<string, boolean>();
  const swap: Record<string, string> = { "−": "-", "≈": "~", "→": "->", "✓": "v", "×": "x", "\u00a0": " ", "\t": " " };
  return (s: string) =>
    [...s]
      .map((c) => {
        if (c === "\n") return c;
        if (swap[c] !== undefined) return swap[c];
        if (!ok.has(c)) {
          try {
            font.encodeText(c);
            ok.set(c, true);
          } catch {
            ok.set(c, false);
          }
        }
        return ok.get(c) ? c : "?";
      })
      .join("");
}

/**
 * What a form box may hold. A reader that redraws the boxes from their values (the phone readers
 * that let you type in them do) draws only the characters below U+0100 dependably: a "•" came
 * out as a space and a quotation mark, "…" as "&" and a curly apostrophe as a gap. So in a box
 * the typographic ones are written plainly. Text drawn on the page itself keeps them.
 */
const PLAIN: Record<string, string> = {
  "•": "·", "…": "...", "‘": "'", "’": "'", "‚": "'", "“": '"', "”": '"', "„": '"', "–": "-", "—": "-",
  "‹": "<", "›": ">", "†": "+", "‡": "++", "™": "(TM)", "€": "EUR", "Œ": "OE", "œ": "oe", "Š": "S", "š": "s",
  "Ž": "Z", "ž": "z", "Ÿ": "Y", "ƒ": "f", "ˆ": "^", "˜": "~", "‰": "%o",
};
export const plainText = (s: string) => [...s].map((ch) => PLAIN[ch] ?? (ch.codePointAt(0)! > 0xff ? "?" : ch)).join("");
/** The mark before a prepared spell in a spells box (a plain character, for the reason above). */
export const PREPARED_MARK = "*";

/** A rounded rectangle, in top-down page coordinates (y from the top edge). */
function box(c: Ctx, x: number, y: number, w: number, h: number, opts: { r?: number; fill?: typeof INK; line?: number; color?: typeof INK } = {}) {
  const r = Math.min(opts.r ?? 6, w / 2, h / 2);
  const path = `M ${r} 0 L ${w - r} 0 Q ${w} 0 ${w} ${r} L ${w} ${h - r} Q ${w} ${h} ${w - r} ${h} L ${r} ${h} Q 0 ${h} 0 ${h - r} L 0 ${r} Q 0 0 ${r} 0 Z`;
  c.page.drawSvgPath(path, { x, y: H - y, borderColor: opts.color ?? INK, borderWidth: opts.line ?? 1, color: opts.fill });
}
function text(c: Ctx, s: string, x: number, yTop: number, size: number, font: PDFFont, color = INK, align: "left" | "center" | "right" = "left", width = 0) {
  const t = c.safe(s);
  const tw = font.widthOfTextAtSize(t, size);
  const dx = align === "center" ? (width - tw) / 2 : align === "right" ? width - tw : 0;
  c.page.drawText(t, { x: x + dx, y: H - yTop, size, font, color });
}
/** A panel: a box with its title on a maroon band across the top (labels go above, not below). */
function panel(c: Ctx, x: number, y: number, w: number, h: number, title: string) {
  box(c, x, y, w, h, { r: 7, fill: PAPER, line: 1, color: MAROON });
  c.page.drawSvgPath(`M 0 7 Q 0 0 7 0 L ${w - 7} 0 Q ${w} 0 ${w} 7 L ${w} 15 L 0 15 Z`, { x, y: H - y, color: MAROON });
  text(c, title.toUpperCase(), x + 8, y + 10.5, 6.2, c.sansBold, PARCHMENT);
}
/**
 * Lootsplitter's emblem beside the wordmark: the kobold mark, parchment on a maroon medallion
 * with a gold rim. Without the mark's file (it could not be fetched) the medallion is the gold
 * coin with the letter L that the sheet first carried.
 */
function header(c: Ctx, subtitle: string) {
  c.page.drawRectangle({ x: 24, y: H - 88, width: 564, height: 66, color: PARCHMENT, borderColor: GOLD, borderWidth: 1 });
  if (c.logo) {
    c.page.drawCircle({ x: 52, y: H - 55, size: 24, color: MAROON, borderColor: GOLD, borderWidth: 1.6 });
    c.page.drawImage(c.logo, { x: 52 - LOGO_SIZE / 2, y: H - 55 - LOGO_SIZE / 2 + 0.5, width: LOGO_SIZE, height: LOGO_SIZE });
  } else {
    c.page.drawCircle({ x: 52, y: H - 55, size: 24, color: rgb(0.95, 0.85, 0.55), borderColor: MAROON, borderWidth: 1.6 });
    c.page.drawCircle({ x: 52, y: H - 55, size: 19, borderColor: GOLD, borderWidth: 0.8 });
    text(c, "L", 40, 65, 26, c.serifBold, MAROON, "center", 24);
  }
  text(c, "LOOTSPLITTER", 92, 84, 6.5, c.sansBold, MAROON);
  text(c, subtitle, 152, 84, 6.5, c.sans, MUTED);
}
function footer(c: Ctx, s: string) {
  c.page.drawLine({ start: { x: 24, y: H - 776 }, end: { x: 588, y: H - 776 }, thickness: 0.5, color: GOLD });
  text(c, s, 24, 785, 5.6, c.sans, MUTED);
}
/** Break text into lines that fit `width` at `size` (word wrap; very long words are cut). */
function wrap(c: Ctx, value: string, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of c.boxed(value).split("\n")) {
    let line = "";
    for (const word of para.split(/ +/)) {
      const next = line ? `${line} ${word}` : word;
      if (c.sans.widthOfTextAtSize(next, size) <= width || !line) line = next;
      else {
        out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}
function field_(c: Ctx, name: string, x: number, y: number, w: number, h: number, value: string, opts: { size?: number; multiline?: boolean; align?: "left" | "center"; more?: string; bg?: typeof INK } = {}) {
  const f = c.form.createTextField(name);
  if (c.blank) value = "";
  let size = opts.size ?? 9;
  let shown = c.boxed(value);
  if (opts.multiline) {
    f.enableMultiline();
    // Shrink a long text to fit its box, wrapping it here so the printed lines never run over.
    let lines = wrap(c, value, size, w - 6);
    while (size > 5 && lines.length * size * 1.16 > h - 4) {
      size -= 0.5;
      lines = wrap(c, value, size, w - 6);
    }
    // Still too long at the smallest size: keep what fits and say where the rest is.
    const fit = Math.max(1, Math.floor((h - 4) / (size * 1.16)));
    if (lines.length > fit) lines = [...lines.slice(0, fit - 1), c.boxed(opts.more ?? "…")];
    shown = lines.join("\n");
  } else if (value) while (size > 5 && c.sans.widthOfTextAtSize(shown, size) > w - 4) size -= 0.5;
  f.setText(shown);
  c.written[name] = shown;
  if (opts.align === "center") f.setAlignment(1);
  f.addToPage(c.page, { x, y: H - y - h, width: w, height: h, borderWidth: 0, backgroundColor: opts.bg ?? PAPER, font: c.sans });
  f.setFontSize(size);
  return f;
}
function check(c: Ctx, name: string, x: number, y: number, size: number, on: boolean, round = true) {
  const b = c.form.createCheckBox(name);
  if (round) {
    // A drawn ring, the tick box invisible over it (filled when ticked).
    c.page.drawCircle({ x: x + size / 2, y: H - y - size / 2, size: size / 2, borderColor: INK, borderWidth: 0.8, color: PAPER });
    b.addToPage(c.page, { x: x + 1, y: H - y - size + 1, width: size - 2, height: size - 2, borderWidth: 0 });
  } else b.addToPage(c.page, { x, y: H - y - size, width: size, height: size, borderWidth: 0.8, borderColor: INK, backgroundColor: PAPER });
  if (on && !c.blank) b.check();
}

/**
 * The fillable PDF, as bytes. The Player, Alignment, Personality traits, Ideals, Bonds and Flaws
 * boxes are filled from the labelled lines of the sheet's Personality & background text
 * (details.ts); `playerName` is used instead of the sheet's own when given. `logo` is the kobold
 * mark's PNG file (SHEET_LOGO_URL), which the caller fetches.
 */
export async function characterSheetPdf(sheet: PlaySheet, opts: { playerName?: string; blank?: boolean; logo?: Uint8Array } = {}): Promise<Uint8Array> {
  const blank = !!opts.blank;
  const doc = await PDFDocument.create();
  doc.setTitle(blank ? "Character sheet" : `${sheet.name} · character sheet`);
  doc.setCreator("Lootsplitter (lootsplitter.com)");
  doc.setProducer("Lootsplitter");
  doc.setSubject("Fifth-edition compatible character sheet");
  const [serif, serifBold, sans, sansBold] = await Promise.all([
    doc.embedFont(StandardFonts.TimesRoman),
    doc.embedFont(StandardFonts.TimesRomanBold),
    doc.embedFont(StandardFonts.Helvetica),
    doc.embedFont(StandardFonts.HelveticaBold),
  ]);
  const form = doc.getForm();
  // The form's default resources name the field font. Without them a reader that redraws the
  // boxes from their values (most phone readers do, to let you type in them) has no font to
  // encode with, and a "•" before a prepared spell came out as a space and a quotation mark.
  form.acroForm.dict.set(PDFName.of("DR"), doc.context.obj({ Font: { [sans.name]: sans.ref } }));
  form.acroForm.dict.set(PDFName.of("DA"), PDFString.of(`/${sans.name} 0 Tf 0 g`));
  const safe = safeText(sans);
  const boxed = (text: string) => plainText(safe(text));
  // A file that isn't the picture it should be leaves the first emblem; the sheet is still made.
  const logo = opts.logo ? await doc.embedPng(opts.logo).catch(() => undefined) : undefined;
  const n = sheetNumbers(sheet);
  const featureLines = sheet.features.split("\n");
  const proficiencies = featureLines.filter((l) => PROFICIENCY_LINE.test(l.trim())).join("\n");
  const features = featureLines
    .filter((l) => !PROFICIENCY_LINE.test(l.trim()))
    .filter((l) => !/^\|?[\s:|-]+\|[\s:|-]*$/.test(l))
    .map((l) => (/^\|.*\|\s*$/.test(l.trim()) ? l.trim().slice(1, -1).split("|").map((x) => x.trim()).join(" · ") : l).replace(/\*\*|__/g, "").replace(/\*([^*\n]+)\*/g, "$1").replace(/^>\s*/, "").replace(/^#+\s*/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const story = detailsOf(sheet.description);
  // Page 1 lists each feature with its first sentence; page 3 carries the full text.
  const summary = features
    .split(/\n{2,}/)
    .map((para) => {
      const flat = para.replace(/\s*\n\s*/g, " ").trim();
      const first = /^(.{12,}?[.!?])(\s|$)/.exec(flat)?.[1] ?? flat;
      return first.length > 220 ? `${first.slice(0, 217)}…` : first;
    })
    .filter((p) => p && !/^(Table:|Legacy ·|Level ·)/.test(p))
    .join("\n");

  // ── Page 1 ────────────────────────────────────────────────────────────────────────────────
  // Lootsplitter's own look (owner, 2026-12-28: make it distinctly ours): a parchment header
  // with the coin emblem, the six abilities as a row of coins, skills in one alphabetical list,
  // titled panels in the site's maroon and gold, and the purse as a row of coins.
  const page = doc.addPage([W, H]);
  const c: Ctx = { page, form, serif, serifBold, sans, sansBold, safe, boxed, blank, logo, written: {} };
  header(c, "Character sheet · fifth-edition compatible");
  field_(c, "CharacterName", 92, 34, 196, 26, sheet.name, { size: 16, bg: PARCHMENT });
  page.drawLine({ start: { x: 92, y: H - 61 }, end: { x: 288, y: H - 61 }, thickness: 0.8, color: GOLD });
  text(c, "CHARACTER NAME", 92, 70, 5.4, sansBold, MAROON);
  const info: [string, string, string, number, number, number][] = [
    ["ClassLevel", "Class & level", sheet.classes || `Level ${sheet.level}`, 300, 30, 112],
    ["Background", "Background", sheet.background, 418, 30, 84],
    ["PlayerName", "Player", opts.playerName ?? story.player, 508, 30, 80],
    ["Race", "Species", sheet.species, 300, 56, 112],
    ["Alignment", "Alignment", story.alignment, 418, 56, 84],
    ["XP", "Experience", sheet.xp !== undefined ? String(sheet.xp) : "", 508, 56, 80],
  ];
  for (const [name, label, value, x, y, w] of info) {
    field_(c, name, x, y, w - 4, 13, value, { size: 8.5, bg: PARCHMENT });
    page.drawLine({ start: { x, y: H - y - 14 }, end: { x: x + w - 6, y: H - y - 14 }, thickness: 0.5, color: GOLD });
    text(c, label.toUpperCase(), x, y + 21, 5.4, sansBold, MAROON);
  }

  // The six abilities as coins, each with its saving throw under it.
  panel(c, 24, 94, 564, 94, "Abilities and saving throws");
  ABILITIES.forEach(([key, name], i) => {
    const cx = 24 + 47 + i * 94;
    const ABBR = key.toUpperCase();
    text(c, name.toUpperCase(), cx - 40, 120, 6, sansBold, INK, "center", 80);
    page.drawCircle({ x: cx, y: H - 143, size: 19, color: PARCHMENT, borderColor: GOLD, borderWidth: 2 });
    page.drawCircle({ x: cx, y: H - 143, size: 15.5, borderColor: MAROON, borderWidth: 0.6 });
    field_(c, `${ABBR}mod`, cx - 12, 135, 24, 16, signed(mod(sheet.scores[key])), { size: 13, align: "center", bg: PARCHMENT });
    box(c, cx + 18, 136, 22, 14, { r: 7, fill: PAPER, line: 0.8 });
    field_(c, ABBR, cx + 19, 137, 20, 12, String(sheet.scores[key]), { size: 8, align: "center" });
    const save = n.saves.find((x) => x.key === key)!;
    check(c, `Check Box ST ${name}`, cx - 30, 168, 7, save.proficient);
    text(c, "SAVE", cx - 20, 174.5, 5.6, sansBold, MUTED);
    field_(c, `ST ${name}`, cx + 2, 167, 22, 10, signed(save.bonus), { size: 7.5, align: "center" });
    page.drawLine({ start: { x: cx + 2, y: H - 177 }, end: { x: cx + 24, y: H - 177 }, thickness: 0.4, color: GOLD });
  });

  // Left: quick numbers, the skills in one list, proficiencies.
  const chip = (y: number, label: string, field: string, value: string) => {
    box(c, 24, y, 160, 20, { r: 10, fill: PARCHMENT, line: 0.8, color: GOLD });
    box(c, 26, y + 2, 32, 16, { r: 8, fill: PAPER, line: 0.8 });
    field_(c, field, 27, y + 3, 30, 14, value, { size: 9, align: "center" });
    text(c, label, 64, y + 13, 7, sansBold);
  };
  chip(196, "Proficiency bonus", "ProfBonus", signed(sheet.proficiency));
  chip(220, "Heroic inspiration", "Inspiration", sheet.inspiration ? "Yes" : "");
  chip(244, "Passive Perception", "Passive", String(n.passivePerception));
  panel(c, 24, 270, 160, 228, "Skills");
  const skillRows = [...n.skills].sort((x, y) => x.name.localeCompare(y.name));
  skillRows.forEach((s, i) => {
    const ry = 290 + i * 11.4;
    check(c, `Check Box ${s.name}`, 30, ry, 7, s.rank > 0);
    if (s.rank > 1) page.drawCircle({ x: 33.5, y: H - ry - 3.5, size: 1.8, color: INK });
    field_(c, s.name.replace(/ /g, ""), 40, ry - 1.5, 20, 10, signed(s.bonus), { size: 7, align: "center" });
    page.drawLine({ start: { x: 40, y: H - ry - 8.5 }, end: { x: 60, y: H - ry - 8.5 }, thickness: 0.4, color: GOLD });
    text(c, s.name, 64, ry + 6, 7, sans);
    text(c, s.ability.toUpperCase(), 150, ry + 6, 5.8, sansBold, MUTED, "right", 28);
  });
  panel(c, 24, 504, 160, 110, "Proficiencies & languages");
  field_(c, "ProficienciesLang", 30, 522, 148, 88, proficiencies, { size: 7, multiline: true });

  // Middle: defences and hit points, then attacks and spellcasting.
  panel(c, 192, 196, 208, 156, "Defences & hit points");
  const stat = (x: number, w: number, label: string, field: string, value: string, size = 14) => {
    box(c, x, 214, w, 40, { r: 6, fill: PAPER, line: 1 });
    field_(c, field, x + 2, 217, w - 4, 20, value, { size, align: "center" });
    text(c, label.toUpperCase(), x, 250, 5.4, sansBold, MAROON, "center", w);
  };
  // Armour class in a shield of Lootsplitter's own outline.
  page.drawSvgPath("M 0 4 L 24 0 L 48 4 L 48 24 Q 46 38 24 46 Q 2 38 0 24 Z", { x: 198, y: H - 212, borderColor: MAROON, borderWidth: 1.4, color: PARCHMENT });
  field_(c, "AC", 204, 220, 36, 20, String(sheet.ac), { size: 15, align: "center", bg: PARCHMENT });
  text(c, "AC", 198, 254, 5.4, sansBold, MAROON, "center", 48);
  stat(252, 70, "Initiative", "Initiative", signed(n.initiative));
  stat(326, 68, "Speed", "Speed", sheet.speed, 11);
  box(c, 198, 262, 126, 48, { r: 6, fill: PAPER, line: 1 });
  text(c, "MAX", 204, 272, 5.4, sansBold, MAROON);
  field_(c, "HPMax", 222, 264, 40, 11, String(sheet.maxHp), { size: 8 });
  field_(c, "HPCurrent", 202, 276, 118, 22, String(sheet.hp), { size: 16, align: "center" });
  text(c, "CURRENT HIT POINTS", 198, 306, 5.4, sansBold, MAROON, "center", 126);
  box(c, 328, 262, 66, 48, { r: 6, fill: PAPER, line: 1 });
  field_(c, "HPTemp", 330, 270, 62, 22, sheet.tempHp ? String(sheet.tempHp) : "", { size: 13, align: "center" });
  text(c, "TEMPORARY", 328, 306, 5.4, sansBold, MAROON, "center", 66);
  box(c, 198, 314, 92, 32, { r: 6, fill: PAPER, line: 1 });
  text(c, "HIT DICE", 204, 323, 5.4, sansBold, MAROON);
  field_(c, "HDTotal", 238, 315, 48, 10, sheet.hitDice, { size: 7 });
  field_(c, "HD", 202, 327, 84, 16, sheet.hitDice.replace(/^\d+(?=d)/, "1"), { size: 10, align: "center" });
  box(c, 294, 314, 100, 32, { r: 6, fill: PAPER, line: 1 });
  text(c, "DEATH SAVES", 300, 323, 5.4, sansBold, MAROON);
  text(c, "PASS", 298, 336, 5, sansBold, MUTED);
  text(c, "FAIL", 346, 336, 5, sansBold, MUTED);
  for (let i = 0; i < 3; i++) {
    check(c, `Check Box Death Success ${i + 1}`, 312 + i * 10, 330, 7, i < sheet.deathSuccesses);
    check(c, `Check Box Death Failure ${i + 1}`, 360 + i * 10, 330, 7, i < sheet.deathFailures);
  }
  panel(c, 192, 358, 208, 256, "Attacks & spellcasting");
  text(c, "NAME", 198, 384, 5.4, sansBold, MUTED);
  text(c, "HIT", 282, 384, 5.4, sansBold, MUTED);
  text(c, "DAMAGE / TYPE", 316, 384, 5.4, sansBold, MUTED);
  const rowNames: [string, string, string][] = [
    ["Wpn Name", "Wpn1 AtkBonus", "Wpn1 Damage"],
    ["Wpn Name 2", "Wpn2 AtkBonus", "Wpn2 Damage"],
    ["Wpn Name 3", "Wpn3 AtkBonus", "Wpn3 Damage"],
    ["Wpn Name 4", "Wpn4 AtkBonus", "Wpn4 Damage"],
    ["Wpn Name 5", "Wpn5 AtkBonus", "Wpn5 Damage"],
  ];
  rowNames.forEach(([nm, atk, dmg], i) => {
    const a = sheet.attacks[i];
    const ry = 388 + i * 16;
    page.drawLine({ start: { x: 198, y: H - ry - 14 }, end: { x: 394, y: H - ry - 14 }, thickness: 0.5, color: GOLD });
    field_(c, nm, 198, ry + 1, 80, 12, a?.name ?? "", { size: 7 });
    field_(c, atk, 280, ry + 1, 30, 12, a ? (/save DC/i.test(a.notes) ? "save" : signed(a.bonus)) : "", { size: 7, align: "center" });
    field_(c, dmg, 314, ry + 1, 80, 12, a?.damage ?? "", { size: 6.5 });
  });
  const attackNotes = [
    ...sheet.attacks.slice(0, 5).filter((a) => a.notes).map((a) => `${a.name}: ${a.notes}`),
    ...sheet.attacks.slice(5).map((a) => `${a.name} ${/save DC/i.test(a.notes) ? "" : signed(a.bonus)} · ${a.damage}${a.notes ? ` · ${a.notes}` : ""}`),
  ].join("\n");
  field_(c, "AttacksSpellcasting", 198, 470, 196, 92, attackNotes, { size: 7, multiline: true });
  const casts = sheet.spells.length > 0 || sheet.slots.length > 0;
  const castBox = (x: number, w: number, label: string, field: string, value: string) => {
    box(c, x, 566, w, 42, { r: 6, fill: PARCHMENT, line: 0.8, color: GOLD });
    field_(c, field, x + 4, 570, w - 8, 20, value, { size: 12, align: "center", bg: PARCHMENT });
    text(c, label.toUpperCase(), x, 603, 5.2, sansBold, MAROON, "center", w);
  };
  castBox(198, 62, "Spell save DC", "SpellSaveDC", casts ? String(n.spellDc) : "");
  castBox(264, 62, "Spell attack", "SpellAtkBonus", casts ? signed(n.spellAttack) : "");
  box(c, 330, 566, 64, 42, { r: 6, fill: PARCHMENT, line: 0.8, color: GOLD });
  check(c, "Concentrating", 357, 576, 10, false);
  text(c, "CONCENTRATING", 330, 603, 5.2, sansBold, MAROON, "center", 64);

  // Right: resources, then features.
  panel(c, 408, 196, 180, 118, "Resources");
  text(c, "FEATURE", 414, 222, 5.4, sansBold, MUTED);
  text(c, "MAX", 506, 222, 5.4, sansBold, MUTED);
  text(c, "LEFT", 528, 222, 5.4, sansBold, MUTED);
  text(c, "RESETS", 552, 222, 5.4, sansBold, MUTED);
  for (let i = 0; i < 6; i++) {
    const r = sheet.resources[i];
    const ry = 226 + i * 14;
    field_(c, `Resource ${i + 1}`, 414, ry, 90, 12, r?.name ?? "", { size: 7 });
    field_(c, `Resource ${i + 1} Max`, 504, ry, 22, 12, r ? String(r.max) : "", { size: 7, align: "center" });
    field_(c, `Resource ${i + 1} Left`, 527, ry, 22, 12, r ? String(r.current) : "", { size: 7, align: "center" });
    field_(c, `Resource ${i + 1} Recovers`, 550, ry, 34, 12, r ? (r.recovery === "short" ? "Short" : r.recovery === "long" ? "Long" : "-") : "", { size: 6.5 });
    page.drawLine({ start: { x: 414, y: H - ry - 12.5 }, end: { x: 584, y: H - ry - 12.5 }, thickness: 0.4, color: GOLD });
  }
  panel(c, 408, 320, 180, 294, "Features & traits");
  field_(c, "Features and Traits", 414, 338, 168, 272, summary + (summary !== features ? "\n(In full on page 3.)" : ""), { size: 7.5, multiline: true, more: "… continued in full on page 3." });

  // Bottom: the purse as coins, equipment, attunement.
  panel(c, 24, 622, 564, 148, "Purse & equipment");
  (["pp", "gp", "ep", "sp", "cp"] as const).forEach((coin, i) => {
    const cx = 44 + i * 34;
    const cy = 660;
    const tone = { pp: rgb(0.86, 0.87, 0.9), gp: rgb(0.95, 0.85, 0.55), ep: rgb(0.88, 0.86, 0.72), sp: rgb(0.88, 0.88, 0.88), cp: rgb(0.9, 0.72, 0.58) }[coin];
    page.drawCircle({ x: cx, y: H - cy, size: 15, color: tone, borderColor: INK, borderWidth: 0.8 });
    field_(c, coin.toUpperCase(), cx - 10, cy - 6, 20, 12, String(sheet.coins[coin] ?? 0), { size: 8, align: "center", bg: tone });
    text(c, coin.toUpperCase(), cx - 15, cy + 25, 6, sansBold, MAROON, "center", 30);
  });
  text(c, "WEIGHT CARRIED", 30, 704, 5.4, sansBold, MAROON);
  const carried = Math.round(sheet.equipment.reduce((t, e) => t + e.weight * e.quantity, 0) * 10) / 10;
  field_(c, "WeightCarried", 30, 708, 150, 12, carried ? `${carried} lb` : "", { size: 8 });
  text(c, "CONDITIONS", 30, 732, 5.4, sansBold, MAROON);
  field_(c, "Conditions", 30, 736, 150, 28, sheet.conditions, { size: 7, multiline: true });
  const equipment = sheet.equipment
    .map((e) => `${e.quantity > 1 ? `${e.quantity} × ` : ""}${e.name}${e.equipped ? " (worn)" : ""}${e.weight ? ` · ${Math.round(e.weight * e.quantity * 10) / 10} lb` : ""}`)
    .join("\n");
  page.drawLine({ start: { x: 204, y: H - 646 }, end: { x: 204, y: H - 764 }, thickness: 0.5, color: GOLD });
  field_(c, "Equipment", 210, 646, 242, 118, equipment, { size: 7, multiline: true, more: "… more in the app's inventory." });
  page.drawLine({ start: { x: 458, y: H - 646 }, end: { x: 458, y: H - 764 }, thickness: 0.5, color: GOLD });
  text(c, "ATTUNED ITEMS", 464, 654, 5.8, sansBold, MAROON);
  for (let i = 0; i < 3; i++) {
    check(c, `Attuned ${i + 1}`, 464, 662 + i * 18, 8, false, false);
    field_(c, `Attuned Item ${i + 1}`, 476, 661 + i * 18, 106, 11, "", { size: 7 });
    page.drawLine({ start: { x: 476, y: H - 673 - i * 18 }, end: { x: 582, y: H - 673 - i * 18 }, thickness: 0.4, color: GOLD });
  }
  footer(c, "Lootsplitter character sheet · lootsplitter.com · fifth-edition compatible · rules text from openly licensed sources (see page 2)");

  // ── Page 2: details, story, spells ───────────────────────────────────────────────────────
  const p2 = doc.addPage([W, H]);
  const d: Ctx = { ...c, page: p2 };
  header(d, "Details, story and spells");
  field_(d, "CharacterName 2", 92, 34, 196, 26, sheet.name, { size: 16, bg: PARCHMENT });
  p2.drawLine({ start: { x: 92, y: H - 61 }, end: { x: 288, y: H - 61 }, thickness: 0.8, color: GOLD });
  text(d, "CHARACTER NAME", 92, 70, 5.8, sansBold, MAROON);
  const details: [string, number, number][] = [
    ["Age", 300, 30],
    ["Height", 398, 30],
    ["Weight", 496, 30],
    ["Eyes", 300, 56],
    ["Skin", 398, 56],
    ["Hair", 496, 56],
  ];
  for (const [name, x, yy] of details) {
    field_(d, name, x, yy, 88, 13, "", { size: 8.5, bg: PARCHMENT });
    p2.drawLine({ start: { x, y: H - yy - 14 }, end: { x: x + 88, y: H - yy - 14 }, thickness: 0.5, color: GOLD });
    text(d, name.toUpperCase(), x, yy + 21, 5.4, sansBold, MAROON);
  }
  const storyBoxes: [string, string, string, number, number][] = [
    ["PersonalityTraits", "Personality traits", story.trait, 94, 62],
    ["Ideals", "Ideals", story.ideal, 162, 52],
    ["Bonds", "Bonds", story.bond, 220, 52],
    ["Flaws", "Flaws", story.flaw, 278, 52],
  ];
  for (const [name, label, value, by, bh] of storyBoxes) {
    panel(d, 24, by, 184, bh, label);
    field_(d, name, 30, by + 18, 172, bh - 22, value, { size: 7.5, multiline: true });
  }
  panel(d, 24, 336, 184, 210, "Backstory");
  field_(d, "Backstory", 30, 354, 172, 188, story.rest, { size: 7.5, multiline: true });
  panel(d, 24, 552, 184, 150, "Notes");
  field_(d, "Notes", 30, 570, 172, 128, sheet.notes, { size: 7.5, multiline: true });

  panel(d, 214, 94, 374, 60, "Spellcasting");
  const castInfo: [string, string, string, number, number][] = [
    ["Spellcasting Class 2", "Class", casts ? sheet.classes.replace(/\s+\d+$/, "") : "", 220, 130],
    ["SpellcastingAbility 2", "Ability", casts ? sheet.spellAbility.toUpperCase() : "", 356, 60],
    ["SpellSaveDC  2", "Save DC", casts ? String(n.spellDc) : "", 422, 76],
    ["SpellAtkBonus 2", "Attack bonus", casts ? signed(n.spellAttack) : "", 504, 78],
  ];
  for (const [name, label, value, x, w] of castInfo) {
    field_(d, name, x, 114, w - 6, 16, value, { size: 10, align: "center" });
    p2.drawLine({ start: { x, y: H - 131 }, end: { x: x + w - 6, y: H - 131 }, thickness: 0.5, color: GOLD });
    text(d, label.toUpperCase(), x, 140, 5.4, sansBold, MAROON, "center", w - 6);
  }
  const byLevel = new Map<number, { name: string; prepared: boolean }[]>();
  for (const sp of sheet.spells) byLevel.set(sp.level, [...(byLevel.get(sp.level) ?? []), { name: sp.name, prepared: sp.prepared }]);
  const slotOf = (lv: number) => sheet.slots.find((sl) => sl.level === lv);
  for (let lv = 0; lv <= 9; lv++) {
    const bx = lv < 5 ? 214 : 404;
    const by = 160 + (lv % 5) * 108;
    panel(d, bx, by, 184, 102, lv === 0 ? "Cantrips" : `Level ${lv}`);
    if (lv > 0) {
      const slot = slotOf(lv);
      text(d, "SLOTS", bx + 100, by + 12, 5.4, sansBold, PARCHMENT);
      field_(d, `SlotsTotal ${lv}`, bx + 120, by + 3, 18, 11, slot ? String(slot.max) : "", { size: 7.5, align: "center" });
      text(d, "USED", bx + 142, by + 12, 5.4, sansBold, PARCHMENT);
      field_(d, `SlotsRemaining ${lv}`, bx + 160, by + 3, 18, 11, slot && slot.used ? String(slot.used) : "", { size: 7.5, align: "center" });
    }
    const list = (byLevel.get(lv) ?? []).map((sp) => `${lv > 0 && sp.prepared ? `${PREPARED_MARK} ` : ""}${sp.name}`).join("\n");
    field_(d, `Spells ${lv}`, bx + 6, by + 20, 172, 78, list, { size: 7.5, multiline: true });
  }
  text(d, "EXHAUSTION", 24, 716, 6, sansBold, MAROON);
  for (let i = 0; i < 6; i++) check(d, `Exhaustion ${i + 1}`, 76 + i * 12, 709, 8, false, false);
  text(d, `${PREPARED_MARK} prepared spell`, 214, 716, 6, sans, MUTED);
  const words = d.safe(sheetNotices(sheet).join(" ")).split(" ");
  let line = "";
  let ly = 732;
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (sans.widthOfTextAtSize(next, 5.6) > 560) {
      text(d, line, 24, ly, 5.6, sans, MUTED);
      ly += 7;
      line = w;
    } else line = next;
  }
  if (line) text(d, line, 24, ly, 5.6, sans, MUTED);
  footer(d, "Lootsplitter character sheet · Lootsplitter's own design; free to print and copy.");

  // Page 3: every feature in full (the SRD text the builder wrote, or the player's own).
  if (features && !blank) {
    const p3 = doc.addPage([W, H]);
    const e: Ctx = { ...c, page: p3 };
    header(e, `${sheet.name} · features and traits in full`);
    panel(e, 24, 94, 564, 676, "Features & traits");
    field_(e, "Features Full", 32, 112, 548, 654, features, { size: 8, multiline: true });
    footer(e, "Lootsplitter character sheet · lootsplitter.com");
  }

  // The whole character, so a Lootsplitter import gets everything back (the portrait excepted).
  if (blank) {
    form.updateFieldAppearances(sans);
    return doc.save();
  }
  const hidden = form.createTextField(EMBEDDED_FIELD);
  // Base64 of the UTF-8 JSON: the field's font only speaks WinAnsi, the character doesn't.
  hidden.setText(EMBEDDED_PREFIX + toBase64(new TextEncoder().encode(JSON.stringify({ ...sheet, portrait: "" }))));
  hidden.enableReadOnly();
  hidden.addToPage(p2, { x: 0, y: 0, width: 1, height: 1, borderWidth: 0, hidden: true, font: sans });
  hidden.setFontSize(1);
  // What the visible fields held, so a later import can find hand edits (pdf-embed.ts).
  const record = form.createTextField(FIELDS_FIELD);
  record.setText(FIELDS_PREFIX + toBase64(new TextEncoder().encode(JSON.stringify(c.written))));
  record.enableReadOnly();
  record.addToPage(p2, { x: 0, y: 0, width: 1, height: 1, borderWidth: 0, hidden: true, font: sans });
  record.setFontSize(1);
  form.updateFieldAppearances(sans);
  return doc.save();
}

/** A sheet with every box empty, to print and fill in by hand (or in a PDF reader). */
export function blankCharacterSheetPdf(edition: "2014" | "2024" = "2024", logo?: Uint8Array) {
  const scores = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
  const sheet = {
    version: 1, name: "Character", species: "", classes: "", background: "", level: 1, edition, description: "", portrait: "",
    scores, proficiency: 2, saves: {}, skills: {}, hp: 0, maxHp: 0, tempHp: 0, ac: 10, speed: "", initiative: 0,
    inspiration: false, deathSuccesses: 0, deathFailures: 0, conditions: "", hitDice: "", spellAbility: "int",
    spellAttackExtra: 0, spellDcExtra: 0, attacks: [], spells: [], slots: [], resources: [], equipment: [],
    coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, features: "", notes: "", source: "",
  } as unknown as PlaySheet;
  return characterSheetPdf(sheet, { blank: true, logo });
}

/** The kobold mark's file, fetched once (a static file: nothing is added to the app's code). */
let logoFile: Promise<Uint8Array | undefined> | undefined;
export function sheetLogo(): Promise<Uint8Array | undefined> {
  logoFile ??= fetch(SHEET_LOGO_URL)
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("no logo"))))
    .then((b) => new Uint8Array(b))
    .catch(() => {
      // Not reachable just now: this sheet gets the first emblem, and the next one tries again.
      logoFile = undefined;
      return undefined;
    });
  return logoFile;
}

/** Save the PDF: a download in a browser, the share/save sheet in the Android app. */
export async function downloadCharacterSheetPdf(sheet: PlaySheet | null, filename: string): Promise<boolean> {
  const logo = await sheetLogo();
  const bytes = sheet ? await characterSheetPdf(sheet, { logo }) : await blankCharacterSheetPdf("2024", logo);
  if (import.meta.env.VITE_MOBILE === "true") {
    const { saveBinaryFile } = await import("@/lib/mobile/files");
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return saveBinaryFile(filename, binary);
  }
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
