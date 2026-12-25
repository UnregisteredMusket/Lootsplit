import { blankSheet, sheetSchema, type PlaySheet } from "../characters/model.mjs";
import { ABILITIES, SKILLS, type BackgroundRules, type BuildResult, type CharacterBuild, type ClassRules } from "./rules.ts";

/** The marker a built sheet carries in `source`, followed by its build (for Edit build later). */
export const BUILD_SOURCE = "lootsplitter-build:v1:";

/** "8 Javelins" → { name: "Javelins", quantity: 8 }; "4 GP" → coins. */
export function kitItems(kit: string): { items: { name: string; quantity: number }[]; gp: number } {
  let gp = 0;
  const items: { name: string; quantity: number }[] = [];
  for (const raw of kit.split(/[;,]/)) {
    const part = raw.trim().replace(/^and\s+/i, "");
    if (!part) continue;
    const coins = /^(\d+)\s*GP$/i.exec(part);
    if (coins) {
      gp += Number(coins[1]);
      continue;
    }
    const counted = /^(\d+)\s+(.+)$/.exec(part);
    items.push(counted ? { name: counted[2]!.slice(0, 120), quantity: Number(counted[1]) } : { name: part.slice(0, 120), quantity: 1 });
  }
  return { items, gp };
}

/** The finished character sheet for a level 1 build (the same sheet an import makes). */
export function toPlaySheet(build: CharacterBuild, result: BuildResult, data: { cls?: ClassRules; background?: BackgroundRules }): PlaySheet {
  const base = blankSheet();
  const { sheet, scores } = result;
  const skills = new Set([...(data.background?.skills ?? []), ...build.classSkills]);
  const { items, gp } = kitItems(sheet.equipment);
  const hp = Number(sheet.hitPoints) || 1;
  const casting = data.cls && data.cls.caster !== "NONE" ? data.cls.primary : "";
  const spellAbility = ABILITIES.find((a) => casting.toLowerCase().startsWith(a.name.toLowerCase()))?.key ?? base.spellAbility;
  const playSheet: PlaySheet = {
    ...base,
    name: sheet.name || "New adventurer",
    species: sheet.race,
    classes: sheet.classLevel,
    background: sheet.background,
    level: build.level,
    edition: build.edition,
    scores,
    proficiency: Number(sheet.proficiency),
    saves: Object.fromEntries(ABILITIES.map((a) => [a.key, { rank: data.cls?.saves.includes(a.key) ? 1 : 0, extra: 0 }])) as PlaySheet["saves"],
    skills: Object.fromEntries(SKILLS.map((s) => [s.name, { rank: skills.has(s.name) ? 1 : 0, extra: 0 }])) as PlaySheet["skills"],
    hp,
    maxHp: hp,
    ac: Number(sheet.armorClass) || 10,
    speed: sheet.speed,
    initiative: Number(sheet.initiative),
    hitDice: sheet.hitDice,
    spellAbility,
    equipment: items.map((i) => ({ name: i.name, quantity: i.quantity, notes: "", weight: 0, equipped: false })),
    coins: { ...base.coins, gp },
    features: [sheet.features, sheet.proficiencies].filter(Boolean).join("\n\n").slice(0, 12000),
    source: (BUILD_SOURCE + JSON.stringify(build)).slice(0, 12000),
  };
  return sheetSchema.parse(playSheet);
}

/** The build saved in a sheet's `source`, when the builder made it. */
export function readBuild(source: string): CharacterBuild | null {
  if (!source.startsWith(BUILD_SOURCE)) return null;
  try {
    const build = JSON.parse(source.slice(BUILD_SOURCE.length)) as CharacterBuild;
    return build?.v === 1 ? build : null;
  } catch {
    return null;
  }
}
