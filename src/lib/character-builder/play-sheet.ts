import { blankSheet, sheetSchema, type PlaySheet } from "../characters/model.mjs";
import { ABILITIES, SKILLS, upgradeBuild, type BackgroundRules, type BuildResult, type CharacterBuild, type ClassRules } from "./rules.ts";

/** The marker a built sheet carries in `source`, followed by its build (for Edit build later). */
export const BUILD_SOURCE = "lootsplitter-build:v1:";
/** The `source` of spells the builder adds (so Edit build replaces only those). */
export const BUILDER_SPELL_SOURCE = "Character builder";
/** A spell the builder added ("Character builder", "Character builder · <book>"). */
const fromBuilder = (source: string) => source === BUILDER_SPELL_SOURCE || source.startsWith(`${BUILDER_SPELL_SOURCE} · `);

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

const spellAbilityOf = (cls?: ClassRules) => {
  const casting = cls && cls.caster !== "NONE" ? cls.primary : "";
  return ABILITIES.find((a) => casting.toLowerCase().includes(a.name.toLowerCase()))?.key;
};

/** The fields a build decides (everything else on the sheet is the player's). */
type SheetData = { cls?: ClassRules; background?: BackgroundRules; credits?: string[] };
function builtFields(build: CharacterBuild, result: BuildResult, data: SheetData) {
  const { sheet, scores } = result;
  const skills = new Set(result.skills ?? [...(data.background?.skills ?? []), ...build.classSkills]);
  const expertise = new Set(result.expertise ?? []);
  const hp = Number(sheet.hitPoints) || 1;
  // All the slots: the shared table plus Warlock Pact Magic at its level.
  const slots = result.slots.map((s) => ({ ...s }));
  if (result.pact.count) {
    const same = slots.find((s) => s.level === result.pact.level);
    if (same) same.max += result.pact.count;
    else slots.push({ level: result.pact.level, max: result.pact.count });
  }
  return {
    name: sheet.name || "New adventurer",
    species: sheet.race,
    classes: sheet.classLevel.slice(0, 120),
    background: sheet.background,
    level: result.level,
    edition: build.edition,
    scores,
    proficiency: Number(sheet.proficiency),
    saves: Object.fromEntries(ABILITIES.map((a) => [a.key, { rank: data.cls?.saves.includes(a.key) ? 1 : 0, extra: 0 }])) as PlaySheet["saves"],
    skills: Object.fromEntries(SKILLS.map((s) => [s.name, { rank: expertise.has(s.name) ? 2 : skills.has(s.name) ? 1 : 0, extra: 0 }])) as PlaySheet["skills"],
    maxHp: hp,
    speed: sheet.speed,
    // The sheet's initiative value is what is added to the Dexterity modifier (Alert), not the
    // total: the app's sheet adds Dexterity itself when it shows and rolls it (model.mjs
    // rollSpec). The total was written here until 2026-12-28, which counted Dexterity twice on
    // every built character's sheet.
    initiative: Number(sheet.initiative) - Math.floor((scores.dex - 10) / 2),
    hitDice: sheet.hitDice.slice(0, 120),
    // Third-party and campaign content is credited on the sheet it went into.
    builtFeatures: [sheet.features, sheet.proficiencies, data.credits?.length ? `Sources: ${data.credits.join(" ")}` : ""].filter(Boolean).join("\n\n"),
    spells: [
      ...result.spells.map((s) => ({ spell: s, note: "" })),
      // Species, feat and subclass spells, with where they come from.
      ...(result.granted ?? []),
    ].map(({ spell: s, note }) => ({
      name: s.name.slice(0, 120),
      level: s.level,
      prepared: true,
      description: s.desc.slice(0, 12000),
      formula: "",
      source: [BUILDER_SPELL_SOURCE, note, s.book].filter(Boolean).join(" · ").slice(0, 4000),
    })),
    resources: (result.resources ?? []).map((r) => ({ name: r.name.slice(0, 120), max: r.max, current: r.max, recovery: r.recovery })),
    slots: slots.sort((a, b) => a.level - b.level),
  };
}

/**
 * A sheet's `source`: the marker and the build. The story is left out: it is the sheet's own
 * Personality & background text from then on, where the player keeps changing it.
 */
const buildSource = (build: CharacterBuild) => (BUILD_SOURCE + JSON.stringify({ ...build, story: undefined })).slice(0, 12000);

/** The finished character sheet for a new build (the same sheet an import makes). */
export function toPlaySheet(build: CharacterBuild, result: BuildResult, data: SheetData): PlaySheet {
  const base = blankSheet();
  const f = builtFields(build, result, data);
  const { builtFeatures, slots, ...fields } = f;
  // The kit and purchases as items (SRD weight and price where known); coins are what's left.
  const items = result.items ?? kitItems(result.sheet.equipment).items.map((i) => ({ ...i, info: undefined, equipped: false }));
  const left = result.copper ?? kitItems(result.sheet.equipment).gp * 100;
  const playSheet: PlaySheet = {
    ...base,
    ...fields,
    hp: f.maxHp,
    // The Personality & background text: the personal details typed on Review (details.ts) and
    // quick character mode's story seed (trait, ideal, bond, flaw, hook), when there are any.
    ...(build.story ? { description: build.story.slice(0, 12000) } : {}),
    ac: Number(result.sheet.armorClass) || 10,
    spellAbility: spellAbilityOf(data.cls) ?? base.spellAbility,
    slots: slots.map((s) => ({ ...s, used: 0 })),
    equipment: items.map((i) => ({
      name: i.name.slice(0, 120),
      quantity: i.quantity,
      notes: "",
      weight: Math.min(9999, i.info?.weight ?? 0),
      equipped: i.equipped,
      ...(i.info?.copper ? { unitCopper: i.info.copper } : {}),
    })),
    attacks: (result.attacks ?? []).map((a) => ({ name: a.name, bonus: a.bonus, damage: a.damage, notes: a.notes })),
    inspiration: !!result.inspiration,
    coins: { ...base.coins, gp: Math.floor(left / 100), sp: Math.floor((left % 100) / 10), cp: left % 10 },
    features: builtFeatures.slice(0, 12000),
    source: buildSource(build),
  };
  return sheetSchema.parse(playSheet);
}

/**
 * Edit build / Level up: the sheet with the build's fields replaced and the player's own kept —
 * damage taken (current HP keeps its distance from the maximum), used slots, equipment, coins,
 * AC, attacks, notes, resources and spells the builder didn't add. Text the player added after
 * the builder's features is kept after the new ones.
 */
export function applyBuild(
  existing: PlaySheet,
  build: CharacterBuild,
  result: BuildResult,
  data: SheetData,
  previousFeatures = "",
): PlaySheet {
  const f = builtFields(build, result, data);
  const { builtFeatures, slots, spells, resources, ...fields } = f;
  // Resources: the builder's set their maximum (uses left are kept); the player's own stay.
  const mergedResources = [
    ...resources.map((r) => {
      const old = existing.resources.find((x) => x.name === r.name);
      return old ? { ...r, current: Math.min(old.current, r.max) } : r;
    }),
    ...existing.resources.filter((x) => !resources.some((r) => r.name === x.name)),
  ].slice(0, 50);
  const extra =
    previousFeatures && existing.features.startsWith(previousFeatures)
      ? existing.features.slice(previousFeatures.length)
      : existing.features && existing.features !== builtFeatures
        ? `\n\n${existing.features}`
        : "";
  const damage = Math.max(0, existing.maxHp - existing.hp);
  return sheetSchema.parse({
    ...existing,
    ...fields,
    hp: Math.max(0, f.maxHp - damage),
    spellAbility: spellAbilityOf(data.cls) ?? existing.spellAbility,
    slots: slots.map((s) => ({ ...s, used: Math.min(s.max, existing.slots.find((x) => x.level === s.level)?.used ?? 0) })),
    spells: [...existing.spells.filter((s) => !fromBuilder(s.source)), ...spells].slice(0, 200),
    resources: mergedResources,
    features: (builtFeatures + extra).slice(0, 12000),
    // The builder shows the sheet's own Personality & background text when it edits a sheet
    // (it puts it in `story`), so what was changed there is saved; a build without one leaves
    // the sheet's text alone.
    ...(typeof build.story === "string" ? { description: build.story.slice(0, 12000) } : {}),
    source: buildSource(build),
  });
}

/**
 * For a sheet being edited: the line that says what a save does to the initiative it shows, when
 * an earlier builder wrote the whole bonus, Dexterity included, into the sheet's initiative value
 * (the app's sheet then counted Dexterity twice). `builtBefore` is the initiative the sheet's own
 * build works out ("+3"); `result` is the build about to be saved. Nothing to say for a sheet
 * saved since, whose value is the bonus without Dexterity.
 */
export function initiativeCorrection(
  existing: { scores: { dex: number }; initiative: number },
  builtBefore: string,
  result: { sheet: { initiative: string } },
): string | undefined {
  const dexterity = Math.floor((existing.scores.dex - 10) / 2);
  if (!dexterity || existing.initiative !== Number(builtBefore)) return undefined;
  const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
  return `Initiative on the sheet ${sign(dexterity + existing.initiative)} → ${sign(Number(result.sheet.initiative))}: an earlier version of the builder counted Dexterity twice.`;
}

/** The build saved in a sheet's `source`, when the builder made it (v1 builds read as v2). */
export function readBuild(source: string): CharacterBuild | null {
  if (!source.startsWith(BUILD_SOURCE)) return null;
  try {
    const build = JSON.parse(source.slice(BUILD_SOURCE.length));
    if (build?.v !== 1 && build?.v !== 2) return null;
    // A story an earlier builder kept in the build is not read back: the sheet's own text is
    // the one the player has been changing since.
    const { story: _story, ...rest } = upgradeBuild(build);
    return rest;
  } catch {
    return null;
  }
}
