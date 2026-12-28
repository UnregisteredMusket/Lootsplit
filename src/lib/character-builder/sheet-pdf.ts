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
 * here and the text uses the PDF standard fonts.
 *
 * Every box is a form field, named as the widely used fifth-edition form sheets name them
 * ("CharacterName", "ClassLevel", "STR", "STRmod", "ST Strength", "Wpn Name", "Wpn1 AtkBonus",
 * "HPMax", "ProficienciesLang", "Equipment", "CP" …), so Lootsplitter's own importer and other
 * tools that read those sheets read this one. A hidden field, "LootsplitterCharacter", carries the
 * whole character as JSON, so importing a Lootsplitter PDF back loses nothing (the portrait
 * excepted, which stays in the character file).
 */
import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb, type PDFForm } from "pdf-lib";
import type { PlaySheet } from "../characters/model.mjs";
export { EMBEDDED_FIELD, embeddedCharacter } from "./pdf-embed.ts";
import { sheetNotices, sheetNumbers } from "./printable.ts";

import { EMBEDDED_FIELD, EMBEDDED_PREFIX, toBase64 } from "./pdf-embed.ts";

const W = 612;
const H = 792;
const INK = rgb(0.13, 0.12, 0.11);
const MUTED = rgb(0.42, 0.4, 0.37);
const SHADE = rgb(0.9, 0.89, 0.87);
const PAPER = rgb(1, 1, 1);
const ACCENT = rgb(0.45, 0.17, 0.14);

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

type Ctx = { page: PDFPage; form: PDFForm; serif: PDFFont; serifBold: PDFFont; sans: PDFFont; sansBold: PDFFont; safe: (s: string) => string; blank: boolean };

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

/** A rounded rectangle, in top-down page coordinates (y from the top edge). */
function box(c: Ctx, x: number, y: number, w: number, h: number, opts: { r?: number; fill?: typeof SHADE; line?: number; color?: typeof INK } = {}) {
  const r = Math.min(opts.r ?? 6, w / 2, h / 2);
  const path = `M ${r} 0 L ${w - r} 0 Q ${w} 0 ${w} ${r} L ${w} ${h - r} Q ${w} ${h} ${w - r} ${h} L ${r} ${h} Q 0 ${h} 0 ${h - r} L 0 ${r} Q 0 0 ${r} 0 Z`;
  c.page.drawSvgPath(path, { x, y: H - y, borderColor: opts.color ?? INK, borderWidth: opts.line ?? 1, color: opts.fill });
}
/** A pill: rounded ends, a value bubble on the left and the label to its right (the familiar strip). */
function pill(c: Ctx, x: number, y: number, w: number, h: number, label: string, field: string, value: string) {
  box(c, x + h * 0.6, y + 2, w - h * 0.6, h - 4, { r: (h - 4) / 2, fill: PAPER });
  box(c, x, y, h * 1.4, h, { r: 5, fill: PAPER, line: 1.4 });
  text(c, label, x + h * 1.55, y + h / 2 + 3, 7, c.sansBold);
  field_(c, field, x + 2, y + 2, h * 1.4 - 4, h - 4, value, { size: 11, align: "center" });
}
function text(c: Ctx, s: string, x: number, yTop: number, size: number, font: PDFFont, color = INK, align: "left" | "center" | "right" = "left", width = 0) {
  const t = c.safe(s);
  const tw = font.widthOfTextAtSize(t, size);
  const dx = align === "center" ? (width - tw) / 2 : align === "right" ? width - tw : 0;
  c.page.drawText(t, { x: x + dx, y: H - yTop, size, font, color });
}
/** A small-caps label under a box, centred. */
function caption(c: Ctx, s: string, x: number, yTop: number, w: number, size = 6.5) {
  text(c, s.toUpperCase(), x, yTop, size, c.sansBold, INK, "center", w);
}
/** Break text into lines that fit `width` at `size` (word wrap; very long words are cut). */
function wrap(c: Ctx, value: string, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of c.safe(value).split("\n")) {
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
function field_(c: Ctx, name: string, x: number, y: number, w: number, h: number, value: string, opts: { size?: number; multiline?: boolean; align?: "left" | "center" } = {}) {
  const f = c.form.createTextField(name);
  if (c.blank) value = "";
  let size = opts.size ?? 9;
  let shown = c.safe(value);
  if (opts.multiline) {
    f.enableMultiline();
    // Shrink a long text to fit its box, wrapping it here so the printed lines never run over.
    let lines = wrap(c, value, size, w - 6);
    while (size > 5 && lines.length * size * 1.16 > h - 4) {
      size -= 0.5;
      lines = wrap(c, value, size, w - 6);
    }
    shown = lines.join("\n");
  } else if (value) while (size > 5 && c.sans.widthOfTextAtSize(shown, size) > w - 4) size -= 0.5;
  f.setText(shown);
  if (opts.align === "center") f.setAlignment(1);
  f.addToPage(c.page, { x, y: H - y - h, width: w, height: h, borderWidth: 0, font: c.sans });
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

/** "Trait: …\nIdeal: …" (quick character's story seed) → its parts, the rest as backstory. */
function storyParts(description: string) {
  const out: Record<"trait" | "ideal" | "bond" | "flaw" | "rest", string> = { trait: "", ideal: "", bond: "", flaw: "", rest: "" };
  const rest: string[] = [];
  for (const line of description.split("\n")) {
    const m = /^(Trait|Ideal|Bond|Flaw):\s*(.*)$/i.exec(line.trim());
    if (m) out[m[1]!.toLowerCase() as "trait"] = m[2]!;
    else rest.push(line);
  }
  out.rest = rest.join("\n").trim();
  return out;
}

/** The fillable PDF, as bytes. `playerName` is optional and never stored. */
export async function characterSheetPdf(sheet: PlaySheet, opts: { playerName?: string; blank?: boolean } = {}): Promise<Uint8Array> {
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
  const safe = safeText(sans);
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
  const story = storyParts(sheet.description);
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
  const page = doc.addPage([W, H]);
  const c: Ctx = { page, form, serif, serifBold, sans, sansBold, safe, blank };
  // Identity: a name banner (Lootsplitter's own scroll: a band with folded ends) and a panel.
  text(c, "LOOTSPLITTER", 26, 24, 7, sansBold, ACCENT);
  text(c, "Character sheet · fifth-edition compatible", 92, 24, 7, sans, MUTED);
  page.drawSvgPath("M 0 6 L 10 0 L 236 0 L 246 6 L 246 44 L 236 50 L 10 50 L 0 44 Z", { x: 24, y: H - 30, borderColor: INK, borderWidth: 1.4, color: PAPER });
  page.drawSvgPath("M 0 0 L 10 6 L 10 44 L 0 50", { x: 24, y: H - 30, borderColor: INK, borderWidth: 0.6 });
  page.drawSvgPath("M 246 0 L 236 6 L 236 44 L 246 50", { x: 24, y: H - 30, borderColor: INK, borderWidth: 0.6 });
  field_(c, "CharacterName", 38, 36, 218, 30, sheet.name, { size: 16 });
  caption(c, "Character name", 24, 90, 246);
  box(c, 280, 28, 308, 66, { r: 8, fill: PAPER, line: 1.4 });
  const info: [string, string, string, number, number][] = [
    ["ClassLevel", "Class & level", sheet.classes || `Level ${sheet.level}`, 288, 36],
    ["Background", "Background", sheet.background, 400, 36],
    ["PlayerName", "Player name", opts.playerName ?? "", 494, 36],
    ["Race", "Species", sheet.species, 288, 64],
    ["Alignment", "Alignment", "", 400, 64],
    ["XP", "Experience points", sheet.xp !== undefined ? String(sheet.xp) : "", 494, 64],
  ];
  for (const [name, label, value, x, y] of info) {
    const w = x === 288 ? 104 : x === 400 ? 88 : 88;
    field_(c, name, x, y, w, 14, value, { size: 8.5 });
    page.drawLine({ start: { x, y: H - y - 15 }, end: { x: x + w, y: H - y - 15 }, thickness: 0.5, color: MUTED });
    text(c, label.toUpperCase(), x, y + 22, 5.8, sans, MUTED);
  }

  // Left column: proficiency, inspiration, the six abilities with their saves and skills.
  box(c, 24, 102, 184, 512, { r: 8, fill: SHADE, line: 0 });
  pill(c, 30, 108, 172, 22, "Proficiency bonus", "ProfBonus", signed(sheet.proficiency));
  pill(c, 30, 134, 172, 22, "Heroic inspiration", "Inspiration", sheet.inspiration ? "Yes" : "");
  let y = 162;
  for (const [key, name, skillNames] of ABILITIES) {
    const rows = 1 + skillNames.length;
    const blockH = Math.max(58, rows * 11 + 10);
    // The ability: a tall box, the modifier large, the score in a small bubble at its foot.
    box(c, 30, y, 56, blockH - 10, { r: 7, fill: PAPER, line: 1.4 });
    caption(c, name, 30, y + 11, 56, 5.8);
    const ABBR = key.toUpperCase();
    field_(c, `${ABBR}mod`, 34, y + 16, 48, 22, signed(mod(sheet.scores[key])), { size: 15, align: "center" });
    box(c, 42, y + blockH - 22, 32, 16, { r: 8, fill: PAPER, line: 1 });
    field_(c, ABBR, 44, y + blockH - 21, 28, 14, String(sheet.scores[key]), { size: 9, align: "center" });
    // Save and skills.
    const save = n.saves.find((s) => s.key === key)!;
    const list: { label: string; field: string; check: string; bonus: number; rank: number }[] = [
      { label: "Saving throw", field: `ST ${name}`, check: `Check Box ST ${name}`, bonus: save.bonus, rank: save.proficient ? 1 : 0 },
      ...skillNames.map((sk) => {
        const s = n.skills.find((x) => x.name === sk)!;
        return { label: `${sk} (${ABBR.slice(0, 3).toLowerCase()})`.replace(/ \(.*\)$/, ""), field: sk.replace(/ /g, ""), check: `Check Box ${sk}`, bonus: s.bonus, rank: s.rank };
      }),
    ];
    list.forEach((row, i) => {
      const ry = y + 4 + i * 11;
      check(c, row.check, 92, ry + 1, 7, row.rank > 0);
      if (row.rank > 1) page.drawCircle({ x: 95.5, y: H - ry - 4.5, size: 1.8, color: INK });
      field_(c, row.field, 102, ry, 18, 10, signed(row.bonus), { size: 7.5, align: "center" });
      page.drawLine({ start: { x: 102, y: H - ry - 10 }, end: { x: 120, y: H - ry - 10 }, thickness: 0.5, color: MUTED });
      text(c, row.label, 124, ry + 8, 7, i === 0 ? sansBold : sans);
    });
    y += blockH + 3;
  }
  pill(c, 30, 586, 172, 22, "Passive Perception", "Passive", String(n.passivePerception));

  // Middle column: defences, hit points, hit dice and death saves, attacks and spellcasting.
  box(c, 214, 102, 184, 232, { r: 8, fill: SHADE, line: 0 });
  page.drawSvgPath("M 0 6 Q 26 0 52 6 L 52 34 Q 50 52 26 62 Q 2 52 0 34 Z", { x: 220, y: H - 108, borderColor: INK, borderWidth: 1.4, color: PAPER });
  field_(c, "AC", 226, 120, 40, 22, String(sheet.ac), { size: 16, align: "center" });
  caption(c, "Armor", 220, 150, 52, 5.5);
  caption(c, "class", 220, 157, 52, 5.5);
  box(c, 278, 108, 56, 56, { r: 7, fill: PAPER, line: 1.4 });
  field_(c, "Initiative", 282, 118, 48, 24, signed(sheet.initiative), { size: 15, align: "center" });
  caption(c, "Initiative", 278, 158, 56, 5.8);
  box(c, 338, 108, 54, 56, { r: 7, fill: PAPER, line: 1.4 });
  field_(c, "Speed", 340, 118, 50, 24, sheet.speed, { size: 11, align: "center" });
  caption(c, "Speed", 338, 158, 54, 5.8);
  box(c, 220, 170, 172, 66, { r: 7, fill: PAPER, line: 1.4 });
  text(c, "HIT POINT MAXIMUM", 226, 180, 6, sans, MUTED);
  field_(c, "HPMax", 300, 172, 86, 12, String(sheet.maxHp), { size: 9 });
  field_(c, "HPCurrent", 226, 188, 160, 30, String(sheet.hp), { size: 18, align: "center" });
  caption(c, "Current hit points", 220, 230, 172, 6);
  box(c, 220, 240, 172, 34, { r: 7, fill: PAPER, line: 1.4 });
  field_(c, "HPTemp", 226, 242, 160, 20, sheet.tempHp ? String(sheet.tempHp) : "", { size: 12, align: "center" });
  caption(c, "Temporary hit points", 220, 270, 172, 6);
  box(c, 220, 278, 82, 50, { r: 7, fill: PAPER, line: 1.4 });
  text(c, "TOTAL", 226, 288, 5.8, sans, MUTED);
  field_(c, "HDTotal", 250, 280, 48, 11, sheet.hitDice, { size: 7.5 });
  field_(c, "HD", 224, 294, 74, 20, sheet.hitDice.replace(/^\d+(?=d)/, "1"), { size: 11, align: "center" });
  caption(c, "Hit dice", 220, 324, 82, 5.8);
  box(c, 306, 278, 86, 50, { r: 7, fill: PAPER, line: 1.4 });
  text(c, "SUCCESSES", 310, 292, 5.6, sans, MUTED);
  text(c, "FAILURES", 310, 306, 5.6, sans, MUTED);
  for (let i = 0; i < 3; i++) {
    check(c, `Check Box Death Success ${i + 1}`, 350 + i * 12, 286, 8, i < sheet.deathSuccesses);
    check(c, `Check Box Death Failure ${i + 1}`, 350 + i * 12, 300, 8, i < sheet.deathFailures);
  }
  caption(c, "Death saves", 306, 324, 86, 5.8);

  // Attacks: the first three in the usual named rows, the rest (and cantrip notes) below.
  box(c, 214, 338, 184, 276, { r: 8, fill: PAPER, line: 1.4 });
  text(c, "NAME", 220, 348, 5.6, sans, MUTED);
  text(c, "ATK BONUS", 300, 348, 5.6, sans, MUTED);
  text(c, "DAMAGE / TYPE", 334, 348, 5.6, sans, MUTED);
  const rowNames: [string, string, string][] = [
    ["Wpn Name", "Wpn1 AtkBonus", "Wpn1 Damage"],
    ["Wpn Name 2", "Wpn2 AtkBonus", "Wpn2 Damage"],
    ["Wpn Name 3", "Wpn3 AtkBonus", "Wpn3 Damage"],
    ["Wpn Name 4", "Wpn4 AtkBonus", "Wpn4 Damage"],
    ["Wpn Name 5", "Wpn5 AtkBonus", "Wpn5 Damage"],
  ];
  rowNames.forEach(([nm, atk, dmg], i) => {
    const a = sheet.attacks[i];
    const ry = 352 + i * 17;
    box(c, 220, ry, 76, 14, { r: 3, fill: SHADE, line: 0 });
    box(c, 300, ry, 30, 14, { r: 3, fill: SHADE, line: 0 });
    box(c, 334, ry, 58, 14, { r: 3, fill: SHADE, line: 0 });
    field_(c, nm, 222, ry + 1, 72, 12, a?.name ?? "", { size: 7 });
    field_(c, atk, 301, ry + 1, 28, 12, a ? (/save DC/i.test(a.notes) ? "save" : signed(a.bonus)) : "", { size: 7, align: "center" });
    field_(c, dmg, 335, ry + 1, 56, 12, a?.damage ?? "", { size: 6.5 });
  });
  const attackNotes = [
    ...sheet.attacks.slice(0, 5).filter((a) => a.notes).map((a) => `${a.name}: ${a.notes}`),
    ...sheet.attacks.slice(5).map((a) => `${a.name} ${/save DC/i.test(a.notes) ? "" : signed(a.bonus)} · ${a.damage}${a.notes ? ` · ${a.notes}` : ""}`),
  ].join("\n");
  field_(c, "AttacksSpellcasting", 220, 440, 172, 112, attackNotes, { size: 7, multiline: true });
  // Spellcasting at a glance (the second sheet's idea: DC, attack, a concentration ring).
  const casts = sheet.spells.length > 0 || sheet.slots.length > 0;
  box(c, 220, 556, 52, 40, { r: 6, fill: PAPER });
  field_(c, "SpellSaveDC", 222, 560, 48, 20, casts ? String(n.spellDc) : "", { size: 12, align: "center" });
  caption(c, "Spell save DC", 220, 592, 52, 5);
  box(c, 276, 556, 52, 40, { r: 6, fill: PAPER });
  field_(c, "SpellAtkBonus", 278, 560, 48, 20, casts ? signed(n.spellAttack) : "", { size: 12, align: "center" });
  caption(c, "Spell attack", 276, 592, 52, 5);
  box(c, 332, 556, 60, 40, { r: 6, fill: PAPER });
  page.drawCircle({ x: 362, y: H - 573, size: 10, borderColor: INK, borderWidth: 1 });
  check(c, "Concentrating", 358, 569, 8, false);
  caption(c, "Concentrating", 332, 592, 60, 5);
  caption(c, "Attacks & spellcasting", 214, 610, 184, 6.5);

  // Right column: class resources (uses, max, recovery), then features and traits.
  box(c, 404, 102, 184, 108, { r: 8, fill: PAPER, line: 1.4 });
  text(c, "FEATURE", 410, 112, 5.6, sans, MUTED);
  text(c, "MAX", 506, 112, 5.6, sans, MUTED);
  text(c, "LEFT", 530, 112, 5.6, sans, MUTED);
  text(c, "RECOVERS", 553, 112, 5.6, sans, MUTED);
  for (let i = 0; i < 6; i++) {
    const r = sheet.resources[i];
    const ry = 116 + i * 14;
    field_(c, `Resource ${i + 1}`, 410, ry, 92, 12, r?.name ?? "", { size: 7 });
    field_(c, `Resource ${i + 1} Max`, 504, ry, 22, 12, r ? String(r.max) : "", { size: 7, align: "center" });
    field_(c, `Resource ${i + 1} Left`, 528, ry, 22, 12, r ? String(r.current) : "", { size: 7, align: "center" });
    field_(c, `Resource ${i + 1} Recovers`, 552, ry, 32, 12, r ? (r.recovery === "short" ? "Short" : r.recovery === "long" ? "Long" : "-") : "", { size: 6.5 });
    page.drawLine({ start: { x: 410, y: H - ry - 12.5 }, end: { x: 584, y: H - ry - 12.5 }, thickness: 0.3, color: MUTED });
  }
  caption(c, "Class & species resources", 404, 206, 184, 6);
  box(c, 404, 214, 184, 400, { r: 8, fill: PAPER, line: 1.4 });
  field_(c, "Features and Traits", 410, 220, 172, 380, summary + (summary !== features ? "\n(In full on page 3.)" : ""), { size: 7.5, multiline: true });
  caption(c, "Features & traits", 404, 610, 184, 6.5);

  // Bottom: proficiencies and languages; equipment with coins; attuned items.
  box(c, 24, 620, 184, 146, { r: 8, fill: PAPER, line: 1.4 });
  field_(c, "ProficienciesLang", 30, 626, 172, 122, proficiencies, { size: 7, multiline: true });
  caption(c, "Proficiencies & languages", 24, 762, 184, 6);
  box(c, 214, 620, 374, 146, { r: 8, fill: PAPER, line: 1.4 });
  (["cp", "sp", "ep", "gp", "pp"] as const).forEach((coin, i) => {
    const cy = 626 + i * 24;
    box(c, 220, cy, 40, 20, { r: 6, fill: PAPER });
    text(c, coin.toUpperCase(), 222, cy + 8, 5.5, sansBold, MUTED);
    field_(c, coin.toUpperCase(), 232, cy + 6, 26, 12, String(sheet.coins[coin] ?? 0), { size: 8, align: "center" });
  });
  const equipment = sheet.equipment
    .map((e) => `${e.quantity > 1 ? `${e.quantity} × ` : ""}${e.name}${e.equipped ? " (worn)" : ""}${e.weight ? ` · ${Math.round(e.weight * e.quantity * 10) / 10} lb` : ""}`)
    .join("\n");
  field_(c, "Equipment", 266, 626, 196, 126, equipment, { size: 7, multiline: true });
  page.drawLine({ start: { x: 466, y: H - 626 }, end: { x: 466, y: H - 760 }, thickness: 0.5, color: MUTED });
  text(c, "ATTUNED ITEMS", 472, 634, 6, sansBold);
  for (let i = 0; i < 3; i++) {
    check(c, `Attuned ${i + 1}`, 472, 642 + i * 16, 8, false, false);
    field_(c, `Attuned Item ${i + 1}`, 484, 641 + i * 16, 98, 11, "", { size: 7 });
    page.drawLine({ start: { x: 484, y: H - 653 - i * 16 }, end: { x: 582, y: H - 653 - i * 16 }, thickness: 0.4, color: MUTED });
  }
  text(c, "WEIGHT CARRIED", 472, 702, 5.8, sans, MUTED);
  const carried = Math.round(sheet.equipment.reduce((t, e) => t + e.weight * e.quantity, 0) * 10) / 10;
  field_(c, "WeightCarried", 472, 706, 110, 12, carried ? `${carried} lb` : "", { size: 8 });
  text(c, "CONDITIONS", 472, 730, 5.8, sans, MUTED);
  field_(c, "Conditions", 472, 734, 110, 22, sheet.conditions, { size: 7, multiline: true });
  caption(c, "Equipment & coins", 214, 762, 374, 6);
  text(c, "Lootsplitter character sheet · fifth-edition compatible · rules text from openly licensed sources (see page 2)", 24, 782, 5.6, sans, MUTED);

  // ── Page 2: details, story, spells ───────────────────────────────────────────────────────
  const p2 = doc.addPage([W, H]);
  const d: Ctx = { ...c, page: p2 };
  p2.drawSvgPath("M 0 6 L 10 0 L 236 0 L 246 6 L 246 44 L 236 50 L 10 50 L 0 44 Z", { x: 24, y: H - 30, borderColor: INK, borderWidth: 1.4, color: PAPER });
  field_(d, "CharacterName 2", 38, 36, 218, 30, sheet.name, { size: 16 });
  caption(d, "Character name", 24, 90, 246);
  box(d, 280, 28, 308, 66, { r: 8, fill: PAPER, line: 1.4 });
  const details: [string, string, number, number][] = [
    ["Age", "Age", 288, 36],
    ["Height", "Height", 390, 36],
    ["Weight", "Weight", 492, 36],
    ["Eyes", "Eyes", 288, 64],
    ["Skin", "Skin", 390, 64],
    ["Hair", "Hair", 492, 64],
  ];
  for (const [name, label, x, yy] of details) {
    field_(d, name, x, yy, 90, 14, "", { size: 8.5 });
    p2.drawLine({ start: { x, y: H - yy - 15 }, end: { x: x + 90, y: H - yy - 15 }, thickness: 0.5, color: MUTED });
    text(d, label.toUpperCase(), x, yy + 22, 5.8, sans, MUTED);
  }
  // Story: personality (quick character fills these), backstory and notes.
  const storyBoxes: [string, string, string, number, number][] = [
    ["PersonalityTraits", "Personality traits", story.trait, 102, 56],
    ["Ideals", "Ideals", story.ideal, 166, 46],
    ["Bonds", "Bonds", story.bond, 220, 46],
    ["Flaws", "Flaws", story.flaw, 274, 46],
  ];
  for (const [name, label, value, by, bh] of storyBoxes) {
    box(d, 24, by, 184, bh, { r: 7, fill: PAPER, line: 1.2 });
    field_(d, name, 30, by + 4, 172, bh - 16, value, { size: 7.5, multiline: true });
    caption(d, label, 24, by + bh - 4, 184, 6);
  }
  box(d, 24, 328, 184, 216, { r: 8, fill: PAPER, line: 1.4 });
  field_(d, "Backstory", 30, 334, 172, 192, story.rest, { size: 7.5, multiline: true });
  caption(d, "Character backstory", 24, 540, 184, 6);
  box(d, 24, 552, 184, 150, { r: 8, fill: PAPER, line: 1.4 });
  field_(d, "Notes", 30, 558, 172, 128, sheet.notes, { size: 7.5, multiline: true });
  caption(d, "Notes", 24, 698, 184, 6);

  // Spellcasting.
  box(d, 214, 102, 374, 54, { r: 8, fill: SHADE, line: 0 });
  const castInfo: [string, string, string, number][] = [
    ["Spellcasting Class 2", "Spellcasting class", casts ? sheet.classes.replace(/\s+\d+$/, "") : "", 220],
    ["SpellcastingAbility 2", "Ability", casts ? sheet.spellAbility.toUpperCase() : "", 340],
    ["SpellSaveDC  2", "Spell save DC", casts ? String(n.spellDc) : "", 418],
    ["SpellAtkBonus 2", "Spell attack bonus", casts ? signed(n.spellAttack) : "", 502],
  ];
  for (const [name, label, value, x] of castInfo) {
    const w = x === 220 ? 112 : x === 340 ? 70 : 78;
    box(d, x, 108, w, 30, { r: 6, fill: PAPER });
    field_(d, name, x + 3, 112, w - 6, 16, value, { size: 10, align: "center" });
    caption(d, label, x, 150, w, 5.6);
  }
  // Slots and spells by level, in two columns.
  const byLevel = new Map<number, { name: string; prepared: boolean }[]>();
  for (const s of sheet.spells) byLevel.set(s.level, [...(byLevel.get(s.level) ?? []), { name: s.name, prepared: s.prepared }]);
  const slotOf = (lv: number) => sheet.slots.find((s) => s.level === lv);
  const cols = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  cols.forEach((lv, i) => {
    const colX = i < 5 ? 214 : 404;
    const bx = colX;
    const by = 162 + (i % 5) * 108;
    const bw = i < 5 ? 184 : 184;
    box(d, bx, by, bw, 102, { r: 7, fill: PAPER, line: 1.2 });
    box(d, bx, by, 26, 22, { r: 6, fill: SHADE, line: 1 });
    text(d, String(lv), bx, by + 15, 11, serifBold, INK, "center", 26);
    text(d, lv === 0 ? "CANTRIPS" : "SLOTS", bx + 32, by + 10, 5.6, sans, MUTED);
    if (lv > 0) {
      const slot = slotOf(lv);
      field_(d, `SlotsTotal ${lv}`, bx + 32, by + 11, 24, 10, slot ? String(slot.max) : "", { size: 7.5 });
      text(d, "EXPENDED", bx + 62, by + 10, 5.6, sans, MUTED);
      field_(d, `SlotsRemaining ${lv}`, bx + 62, by + 11, 24, 10, slot && slot.used ? String(slot.used) : "", { size: 7.5 });
    }
    const list = (byLevel.get(lv) ?? []).map((s) => `${lv > 0 ? (s.prepared ? "• " : "   ") : ""}${s.name}`).join("\n");
    field_(d, `Spells ${lv}`, bx + 6, by + 26, bw - 12, 72, list, { size: 7.5, multiline: true });
  });
  // Exhaustion and the licence notices.
  text(d, "EXHAUSTION", 24, 718, 6, sansBold);
  text(d, "• prepared spell", 214, 718, 6, sans, MUTED);
  for (let i = 0; i < 6; i++) check(d, `Exhaustion ${i + 1}`, 76 + i * 12, 711, 8, false, false);
  const notices = sheetNotices(sheet).join(" ");
  const words = d.safe(notices).split(" ");
  let line = "";
  let ly = 736;
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (sans.widthOfTextAtSize(next, 5.6) > 560) {
      text(d, line, 24, ly, 5.6, sans, MUTED);
      ly += 7;
      line = w;
    } else line = next;
  }
  if (line) text(d, line, 24, ly, 5.6, sans, MUTED);
  text(d, "Lootsplitter character sheet. Lootsplitter's own design; free to print and copy.", 24, ly + 9, 5.6, sans, MUTED);

  // Page 3: every feature in full (the SRD text the builder wrote, or the player's own).
  if (features && !blank) {
    const p3 = doc.addPage([W, H]);
    const e: Ctx = { ...c, page: p3 };
    text(e, "LOOTSPLITTER", 26, 24, 7, sansBold, ACCENT);
    text(e, `${sheet.name} · features and traits in full`, 92, 24, 7, sans, MUTED);
    box(e, 24, 34, 564, 728, { r: 8, fill: PAPER, line: 1.4 });
    field_(e, "Features Full", 32, 40, 548, 712, features, { size: 8, multiline: true });
    caption(e, "Features & traits", 24, 776, 564, 6.5);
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
  form.updateFieldAppearances(sans);
  return doc.save();
}

/** A sheet with every box empty, to print and fill in by hand (or in a PDF reader). */
export function blankCharacterSheetPdf(edition: "2014" | "2024" = "2024") {
  const scores = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
  const sheet = {
    version: 1, name: "Character", species: "", classes: "", background: "", level: 1, edition, description: "", portrait: "",
    scores, proficiency: 2, saves: {}, skills: {}, hp: 0, maxHp: 0, tempHp: 0, ac: 10, speed: "", initiative: 0,
    inspiration: false, deathSuccesses: 0, deathFailures: 0, conditions: "", hitDice: "", spellAbility: "int",
    spellAttackExtra: 0, spellDcExtra: 0, attacks: [], spells: [], slots: [], resources: [], equipment: [],
    coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, features: "", notes: "", source: "",
  } as unknown as PlaySheet;
  return characterSheetPdf(sheet, { blank: true });
}

/** Save the PDF: a download in a browser, the share/save sheet in the Android app. */
export async function downloadCharacterSheetPdf(sheet: PlaySheet | null, filename: string): Promise<boolean> {
  const bytes = sheet ? await characterSheetPdf(sheet) : await blankCharacterSheetPdf();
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
