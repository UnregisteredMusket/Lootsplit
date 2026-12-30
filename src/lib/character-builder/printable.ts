// What the public character builder page hands back (owner, 2026-12-26: "Users should be able to
// build and export their characters"): a character file the app imports, and a printable sheet
// the browser can print or save as a PDF. Both carry the licence notices the rules require.
import type { PlaySheet } from "../characters/model.mjs";
import { DETAILS, detailsOf } from "./details.ts";

/**
 * The attribution statements the two System Reference Documents ask for, word for word
 * (SRD 5.1's Creative Commons preamble; SRD 5.2's legal page). Each SRD also asks that no
 * other attribution to its publisher be added, so nothing else names it.
 */
export const SRD_ATTRIBUTION = {
  "2014":
    "This work includes material taken from the System Reference Document 5.1 (“SRD 5.1”) by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.",
  "2024":
    "This work includes material from the System Reference Document 5.2 (“SRD 5.2”) by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.",
} as const;

/** Said on the page and on every printed sheet: an independent tool, no publisher's product. */
export const INDEPENDENCE_NOTICE =
  "Lootsplitter is an independent, free tool. It is not affiliated with, endorsed or sponsored by any game publisher. Rules text comes only from openly licensed sources, credited on each sheet.";

/** Every notice a sheet needs: its rules' SRD statement and the independence line. Third-party
 * books are credited in the sheet's own Sources lines, which the builder writes. */
export function sheetNotices(sheet: Pick<PlaySheet, "edition" | "features" | "spells">): string[] {
  const out: string[] = [];
  if (sheet.edition === "2014" || sheet.edition === "2024") out.push(SRD_ATTRIBUTION[sheet.edition]);
  out.push(INDEPENDENCE_NOTICE);
  return out;
}

/** A safe file name: letters, digits, dash and underscore. */
export function sheetFileName(sheet: Pick<PlaySheet, "name">, ext: string) {
  const base = sheet.name.trim().replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "character";
  return `${base}-character.${ext}`;
}

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const ABILITY_NAMES = [
  ["str", "Strength"],
  ["dex", "Dexterity"],
  ["con", "Constitution"],
  ["int", "Intelligence"],
  ["wis", "Wisdom"],
  ["cha", "Charisma"],
] as const;
const SKILLS: Record<string, keyof PlaySheet["scores"]> = {
  Acrobatics: "dex", "Animal Handling": "wis", Arcana: "int", Athletics: "str", Deception: "cha", History: "int",
  Insight: "wis", Intimidation: "cha", Investigation: "int", Medicine: "wis", Nature: "int", Perception: "wis",
  Performance: "cha", Persuasion: "cha", Religion: "int", "Sleight of Hand": "dex", Stealth: "dex", Survival: "wis",
};
const mod = (score: number) => Math.floor((score - 10) / 2);
const signed = (n: number) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);

/** The numbers a printed sheet shows, worked out from the sheet as the app does. */
export function sheetNumbers(sheet: PlaySheet) {
  const prof = sheet.proficiency;
  const saves = ABILITY_NAMES.map(([k, name]) => {
    const t = sheet.saves[k];
    return { key: k, name, bonus: mod(sheet.scores[k]) + (t ? t.rank * prof + t.extra : 0), proficient: !!t?.rank };
  });
  const skills = Object.entries(SKILLS).map(([name, k]) => {
    const t = sheet.skills[name];
    return { name, ability: k, bonus: mod(sheet.scores[k]) + (t ? t.rank * prof + t.extra : 0), rank: t?.rank ?? 0 };
  });
  const perception = skills.find((s) => s.name === "Perception")!.bonus;
  const castMod = mod(sheet.scores[sheet.spellAbility]);
  return {
    saves,
    skills,
    passivePerception: 10 + perception,
    /** The whole initiative bonus: the Dexterity modifier and the sheet's own initiative value. */
    initiative: mod(sheet.scores.dex) + sheet.initiative,
    spellDc: 8 + prof + castMod + sheet.spellDcExtra,
    spellAttack: prof + castMod + sheet.spellAttackExtra,
  };
}

/**
 * A complete, self-contained HTML document of the sheet for printing (or "Save as PDF" in the
 * print dialog). Every value is escaped; nothing is fetched.
 */
export function printableSheet(sheet: PlaySheet): string {
  const n = sheetNumbers(sheet);
  const line = [sheet.species, sheet.classes, sheet.background].filter(Boolean).map(esc).join(" · ");
  const box = (label: string, value: unknown) => `<div class="box"><b>${esc(value)}</b><span>${esc(label)}</span></div>`;
  const spellsByLevel = new Map<number, string[]>();
  for (const s of sheet.spells) spellsByLevel.set(s.level, [...(spellsByLevel.get(s.level) ?? []), s.name]);
  const slot = (lv: number) => sheet.slots.find((s) => s.level === lv)?.max;
  // Every slot is printed, also at a level with no spell of its own (a multiclass caster's
  // higher slots are for casting lower spells at a higher level).
  for (const s of sheet.slots) if (s.max > 0 && !spellsByLevel.has(s.level)) spellsByLevel.set(s.level, []);
  const spellRows = [...spellsByLevel.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([lv, names]) => `<tr><th>${lv ? `Level ${lv}${slot(lv) ? ` (${slot(lv)} slot${slot(lv) === 1 ? "" : "s"})` : ""}` : "Cantrips"}</th><td>${names.length ? names.map(esc).join(", ") : "No spell of this level: the slots cast lower spells at a higher level."}</td></tr>`)
    .join("");
  const notices = sheetNotices(sheet).map((t) => `<p>${esc(t)}</p>`).join("");
  // Personal details, from the labelled lines of the sheet's Personality & background text.
  const details = detailsOf(sheet.description);
  const detailRows = DETAILS.filter((d) => d.key !== "player" && d.key !== "alignment" && details[d.key])
    .map((d) => `<tr><th>${esc(d.label)}</th><td class="pre">${esc(details[d.key])}</td></tr>`)
    .join("");
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(sheet.name)} · character sheet</title>
<style>
@page { margin: 14mm; }
* { box-sizing: border-box; }
body { font: 10.5pt/1.4 Georgia, "Times New Roman", serif; color: black; margin: 0; }
h1 { font-size: 20pt; margin: 0; }
h2 { font-size: 11pt; text-transform: uppercase; letter-spacing: .08em; border-bottom: 1px solid darkgray; margin: 14px 0 6px; }
.sub { margin: 2px 0 10px; color: dimgray; }
.row { display: flex; flex-wrap: wrap; gap: 6px; }
.box { border: 1px solid gray; border-radius: 6px; padding: 4px 8px; min-width: 74px; text-align: center; }
.box b { display: block; font-size: 13pt; }
.box span { font-size: 8pt; text-transform: uppercase; letter-spacing: .06em; color: dimgray; }
.cols { display: grid; grid-template-columns: 1fr 1fr; gap: 0 18px; }
table { width: 100%; border-collapse: collapse; }
th, td { text-align: left; vertical-align: top; padding: 2px 4px; border-bottom: 1px solid gainsboro; }
th { width: 34%; font-weight: 600; }
.pre { white-space: pre-wrap; }
footer { margin-top: 16px; border-top: 1px solid darkgray; font-size: 7.5pt; color: dimgray; }
footer p { margin: 4px 0; }
</style></head><body>
<h1>${esc(sheet.name)}</h1>
<p class="sub">${line}${sheet.level ? ` · Level ${esc(sheet.level)}` : ""}${details.alignment ? ` · ${esc(details.alignment)}` : ""}${details.player ? ` · Player: ${esc(details.player)}` : ""}</p>
<div class="row">${ABILITY_NAMES.map(([k, name]) => box(name, `${sheet.scores[k]} (${signed(mod(sheet.scores[k]))})`)).join("")}</div>
<div class="row" style="margin-top:6px">${box("Armor Class", sheet.ac)}${box("Hit Points", sheet.maxHp)}${box("Hit Dice", sheet.hitDice)}${box("Speed", sheet.speed)}${box("Initiative", signed(n.initiative))}${box("Proficiency", signed(sheet.proficiency))}${box("Passive Perception", n.passivePerception)}</div>
<div class="cols">
<section><h2>Saving throws</h2><table>${n.saves.map((s) => `<tr><th>${s.proficient ? "● " : "○ "}${esc(s.name)}</th><td>${signed(s.bonus)}</td></tr>`).join("")}</table></section>
<section><h2>Skills</h2><table>${n.skills.map((s) => `<tr><th>${s.rank === 2 ? "◆ " : s.rank ? "● " : "○ "}${esc(s.name)}</th><td>${signed(s.bonus)}</td></tr>`).join("")}</table></section>
</div>
${sheet.attacks.length ? `<h2>Attacks</h2><table>${sheet.attacks.map((a) => `<tr><th>${esc(a.name)}</th><td>${signed(a.bonus)} · ${esc(a.damage)}${a.notes ? ` · ${esc(a.notes)}` : ""}</td></tr>`).join("")}</table>` : ""}
${sheet.spells.length || sheet.slots.some((x) => x.max > 0) ? `<h2>Spells</h2><p class="sub">Spell save DC ${n.spellDc} · Spell attack ${signed(n.spellAttack)}</p><table>${spellRows}</table>` : ""}
${sheet.equipment.length ? `<h2>Equipment</h2><p>${sheet.equipment.map((e) => esc(e.quantity > 1 ? `${e.name} ×${e.quantity}` : e.name)).join(", ")}</p>` : ""}
${detailRows || details.rest ? `<h2>Personality &amp; background</h2>${detailRows ? `<table>${detailRows}</table>` : ""}${details.rest ? `<div class="pre">${esc(details.rest)}</div>` : ""}` : ""}
${sheet.features ? `<h2>Features and traits</h2><div class="pre">${esc(sheet.features)}</div>` : ""}
${sheet.notes ? `<h2>Notes</h2><div class="pre">${esc(sheet.notes)}</div>` : ""}
<footer>${notices}<p>Made with the Lootsplitter character builder · https://lootsplitter.com/character-builder</p></footer>
</body></html>`;
}
