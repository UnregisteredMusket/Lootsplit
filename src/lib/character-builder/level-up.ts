/**
 * What a level-up (or any edit of a build) changes, sorted the way a player needs it (review,
 * 2026-12-28: "At level-up distinguish automatic gains, required choices and optional
 * replacements"):
 *  - gains: what simply happens (hit points, proficiency, features, slots, resources);
 *  - choices: what the rules now ask for (the build's own reminders);
 *  - optional: what the class lets the player swap on gaining a level. These sentences are the
 *    class's own rules text, quoted, never a rule the builder made up.
 */
import type { BuildResult, ClassRules } from "./rules.ts";

export type LevelUpSummary = { gains: string[]; choices: string[]; optional: string[] };

const slotsText = (r: BuildResult) => [...r.slots].sort((a, b) => a.level - b.level).map((s) => s.max).join("/") || "none";

/** The sentences of a class's features that allow a replacement when a level is gained. */
export function replacementRules(cls: ClassRules, classLevel: number): string[] {
  const out: string[] = [];
  for (const f of cls.allFeatures) {
    if (f.level > classLevel) continue;
    for (const sentence of f.desc.replace(/\s+/g, " ").split(/(?<=[.!?])\s+/)) {
      if (!/replace/i.test(sentence) || !/gain(?:s|ed)? (?:a|an|another)?\s*(?:\w+\s)?level|reach(?:es)? a new level|level in this class/i.test(sentence)) continue;
      const text = `${cls.name}, ${f.name}: ${sentence.trim()}`;
      if (!out.includes(text)) out.push(text);
    }
  }
  return out;
}

/**
 * What a save does to the initiative the sheet shows (its Dexterity modifier and its own
 * initiative value), when that changes. `earlier` marks a sheet whose build was last saved by a
 * builder from before 2026-12-28, which wrote the whole bonus into the value the sheet adds to
 * Dexterity: such a sheet showed Dexterity twice, and saving it now puts that right.
 */
export function initiativeChange(existing: { scores: { dex: number }; initiative: number }, saved: { scores: { dex: number }; initiative: number }, earlier: boolean): string | undefined {
  const shown = (s: { scores: { dex: number }; initiative: number }) => Math.floor((s.scores.dex - 10) / 2) + s.initiative;
  const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
  if (shown(existing) === shown(saved)) return undefined;
  const line = `Initiative on the sheet ${sign(shown(existing))} → ${sign(shown(saved))}`;
  return earlier ? `${line}: an earlier version of the builder counted Dexterity twice.` : line;
}

export function levelUpSummary(before: BuildResult, after: BuildResult, classes: { cls: ClassRules; levels: number }[]): LevelUpSummary {
  const gains: string[] = [];
  if (after.level !== before.level) gains.push(`Level ${before.level} → ${after.level}`);
  const num = (r: BuildResult, k: "hitPoints" | "proficiency" | "armorClass" | "speed" | "hitDice") => r.sheet[k];
  if (num(after, "hitPoints") !== num(before, "hitPoints")) gains.push(`Hit point maximum ${num(before, "hitPoints")} → ${num(after, "hitPoints")}`);
  if (num(after, "hitDice") !== num(before, "hitDice")) gains.push(`Hit Dice ${num(before, "hitDice")} → ${num(after, "hitDice")}`);
  if (num(after, "proficiency") !== num(before, "proficiency")) gains.push(`Proficiency bonus ${num(before, "proficiency")} → ${num(after, "proficiency")}`);
  if (num(after, "armorClass") !== num(before, "armorClass")) gains.push(`Armor Class (as the build works it out) ${num(before, "armorClass")} → ${num(after, "armorClass")}`);
  if (num(after, "speed") !== num(before, "speed")) gains.push(`Speed ${num(before, "speed")} → ${num(after, "speed")}`);
  if (slotsText(after) !== slotsText(before)) gains.push(`Spell slots ${slotsText(before)} → ${slotsText(after)}`);
  if (after.pact.count !== before.pact.count || after.pact.level !== before.pact.level) gains.push(`Pact Magic ${before.pact.count} × level ${before.pact.level} → ${after.pact.count} × level ${after.pact.level}`);
  for (const r of after.resources) {
    const was = before.resources.find((x) => x.name === r.name);
    if (!was) gains.push(`New: ${r.name} (${r.max >= 99 ? "unlimited" : r.max})`);
    else if (was.max !== r.max) gains.push(`${r.name} ${was.max >= 99 ? "unlimited" : was.max} → ${r.max >= 99 ? "unlimited" : r.max}`);
  }
  const had = new Set((before.sheet.featureParts ?? []).map((p) => p.head));
  for (const p of after.sheet.featureParts ?? []) if (!had.has(p.head) && !/^Spellcasting \(/.test(p.head)) gains.push(`New feature: ${p.head.replace(/\.$/, "")}`);
  const lost = (after.sheet.featureParts ?? []).length ? (before.sheet.featureParts ?? []).filter((p) => !(after.sheet.featureParts ?? []).some((q) => q.head === p.head)) : [];
  for (const p of lost) if (!/^Spellcasting \(|^Pact Magic:/.test(p.head)) gains.push(`No longer listed: ${p.head.replace(/\.$/, "")}`);
  return {
    gains,
    choices: after.issues.map((i) => i.text),
    optional: after.level > before.level ? classes.flatMap((c) => replacementRules(c.cls, c.levels)) : [],
  };
}
