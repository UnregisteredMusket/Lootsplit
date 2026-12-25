/**
 * Character builder rules engine (phase 2: levels 1–20, subclasses, improvements, feats, spells and multiclassing; SRD 5.2 / 2024). Pure: it reads the bundled
 * Open5e rows the caller loads (`loadSrdSection`) and a build's choices, and works out the sheet.
 * Lootsplitter is a tool, not a game (owner, 2026-12-08): nothing here refuses a choice; problems
 * come back as `warnings` for the DM to accept or fix.
 */
export type AbilityKey = "str" | "dex" | "con" | "int" | "wis" | "cha";
export const ABILITIES: { key: AbilityKey; name: string }[] = [
  { key: "str", name: "Strength" },
  { key: "dex", name: "Dexterity" },
  { key: "con", name: "Constitution" },
  { key: "int", name: "Intelligence" },
  { key: "wis", name: "Wisdom" },
  { key: "cha", name: "Charisma" },
];
export const SKILLS: { name: string; ability: AbilityKey }[] = [
  { name: "Acrobatics", ability: "dex" },
  { name: "Animal Handling", ability: "wis" },
  { name: "Arcana", ability: "int" },
  { name: "Athletics", ability: "str" },
  { name: "Deception", ability: "cha" },
  { name: "History", ability: "int" },
  { name: "Insight", ability: "wis" },
  { name: "Intimidation", ability: "cha" },
  { name: "Investigation", ability: "int" },
  { name: "Medicine", ability: "wis" },
  { name: "Nature", ability: "int" },
  { name: "Perception", ability: "wis" },
  { name: "Performance", ability: "cha" },
  { name: "Persuasion", ability: "cha" },
  { name: "Religion", ability: "int" },
  { name: "Sleight of Hand", ability: "dex" },
  { name: "Stealth", ability: "dex" },
  { name: "Survival", ability: "wis" },
];
export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;
/** Point buy (27 points): the cost of each score from 8 to 15. */
export const POINT_COST: Record<number, number> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
export const POINT_BUDGET = 27;

const squash = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const abilityByName = (name: string) => ABILITIES.find((a) => squash(a.name) === squash(name))?.key;
/** Skill names in the source text, tolerating its stray spaces ("In sight", "Na ture"). */
const skillsIn = (text: string) => SKILLS.filter((s) => squash(text).includes(squash(s.name))).map((s) => s.name);
export const modifier = (score: number) => Math.floor((score - 10) / 2);
export const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
export const proficiencyBonus = (level: number) => 2 + Math.floor((Math.max(1, level) - 1) / 4);

type Row = Record<string, unknown> & { name?: string; key?: string };

/** The class's Core Traits table as label → text. */
function coreTraits(row: Row): Record<string, string> {
  const features = (row.features as { feature_type?: string; desc?: string }[] | undefined) ?? [];
  const table = features.find((f) => f.feature_type === "CORE_TRAITS_TABLE")?.desc ?? "";
  const out: Record<string, string> = {};
  for (const line of table.split("\n")) {
    if (!line.startsWith("|") || /^\|\s*-/.test(line)) continue;
    const [label, value] = line.split("|").slice(1, -1).map((s) => s.trim());
    if (label && value) out[label] = value;
  }
  return out;
}

type Feature = { name: string; desc: string; level: number };
const levelFeatures = (row: Row): Feature[] =>
  ((row.features as { name: string; desc: string; feature_type?: string; gained_at?: { level: number }[] }[] | undefined) ?? [])
    .filter((f) => f.feature_type === "CLASS_LEVEL_FEATURE")
    .flatMap((f) => (f.gained_at?.length ? f.gained_at : [{ level: 0 }]).map((g) => ({ name: f.name, desc: f.desc, level: g.level })))
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));

export type ClassRules = {
  key: string;
  name: string;
  hitDie: number;
  saves: AbilityKey[];
  skills: { count: number; from: string[] };
  primary: string;
  /** The abilities a multiclass needs 13 in (any one of them when the text says "or"). */
  primaryAbilities: { any: boolean; abilities: AbilityKey[] };
  weapons: string;
  armor: string;
  equipment: string;
  /** FULL, HALF, PACT or NONE (Open5e's caster_type). */
  caster: string;
  /** Level-1 features (kept for phase 1 callers). */
  features: { name: string; desc: string }[];
  /** Every class feature with the level it arrives at. */
  allFeatures: Feature[];
  /** Class levels that grant Ability Score Improvement, and the Epic Boon level. */
  asiLevels: number[];
  epicBoonLevel: number | null;
  subclassLevel: number | null;
};

export function classRules(row: Row): ClassRules {
  const t = coreTraits(row);
  const die = /d(\d+)/i.exec(t["Hit Point Die"] ?? String(row.hit_dice ?? ""));
  const saveText = t["Saving Throw Proficiencies"] ?? "";
  const skillText = t["Skill Proficiencies"] ?? "";
  const count = Number(/choose (?:any )?(\d+)/i.exec(skillText)?.[1] ?? 0);
  const all = levelFeatures(row);
  const primary = t["Primary Ability"] ?? "";
  const subclass = all.filter((f) => /subclass/i.test(f.name));
  return {
    key: String(row.key ?? row.name),
    name: String(row.name ?? ""),
    hitDie: die ? Number(die[1]) : 8,
    saves: saveText.split(/,|\band\b/).map((s) => abilityByName(s.trim())).filter((k): k is AbilityKey => !!k),
    skills: { count, from: /any/i.test(skillText) ? SKILLS.map((s) => s.name) : skillsIn(skillText.replace(/^choose[^:]*:/i, "")) },
    primary,
    primaryAbilities: {
      any: /\bor\b/i.test(primary),
      abilities: primary.split(/,|\band\b|\bor\b/).map((s) => abilityByName(s.trim())).filter((k): k is AbilityKey => !!k),
    },
    weapons: t["Weapon Proficiencies"] ?? "",
    armor: t["Armor Training"] ?? "",
    equipment: t["Starting Equipment"] ?? "",
    caster: String(row.caster_type ?? "NONE"),
    features: all.filter((f) => f.level === 1).map((f) => ({ name: f.name, desc: f.desc })),
    allFeatures: all.filter((f) => f.level > 0),
    asiLevels: all.filter((f) => f.name === "Ability Score Improvement").map((f) => f.level).sort((a, b) => a - b),
    epicBoonLevel: all.find((f) => f.name === "Epic Boon")?.level ?? null,
    // Open5e leaves some subclass features without a level (Bard); every 2024 class picks at 3.
    subclassLevel: subclass.length ? Math.min(...subclass.map((f) => f.level || 3)) : null,
  };
}

export type SubclassRules = { key: string; name: string; classKey: string; features: Feature[] };
export function subclassRules(row: Row): SubclassRules {
  const parent = row.subclass_of as { key?: string } | string | undefined;
  return {
    key: String(row.key ?? row.name),
    name: String(row.name ?? ""),
    classKey: typeof parent === "string" ? parent : String(parent?.key ?? ""),
    features: levelFeatures(row),
  };
}

export type FeatRules = { key: string; name: string; type: string; prerequisite: string; abilityChoice: AbilityKey[]; repeatable: boolean; desc: string };
export function featRules(row: Row): FeatRules {
  const benefits = ((row.benefits as { desc: string }[] | undefined) ?? []).map((b) => b.desc);
  const increase = benefits.find((b) => /^Increase (?:your|one)/i.test(b)) ?? "";
  return {
    key: String(row.key ?? row.name),
    name: String(row.name ?? ""),
    type: String(row.type ?? ""),
    prerequisite: String(row.prerequisite ?? ""),
    // "Increase your Strength or Dexterity score by 1" → str, dex (one of them).
    abilityChoice: /score of your choice/i.test(increase)
      ? ABILITIES.map((a) => a.key)
      : ABILITIES.filter((a) => new RegExp(`\\b${a.name}\\b`).test(increase)).map((a) => a.key),
    repeatable: benefits.some((b) => /more than once/i.test(b)),
    desc: benefits.join(" "),
  };
}

export type SpellRules = { key: string; name: string; level: number; school: string; classes: string[]; desc: string; ritual: boolean; concentration: boolean };
export function spellRules(row: Row): SpellRules {
  return {
    key: String(row.key ?? row.name),
    name: String(row.name ?? ""),
    level: Number(row.level ?? 0),
    school: String((row.school as { name?: string } | undefined)?.name ?? ""),
    classes: ((row.classes as { name: string }[] | undefined) ?? []).map((c) => c.name),
    desc: [String(row.desc ?? ""), row.higher_level ? `At higher levels: ${String(row.higher_level)}` : ""].filter(Boolean).join("\n\n"),
    ritual: !!row.ritual,
    concentration: !!row.concentration,
  };
}

export type SpeciesRules = { key: string; name: string; size: string; speed: number; darkvision: number; traits: { name: string; desc: string }[] };
export function speciesRules(row: Row): SpeciesRules {
  const traits = (row.traits as { name: string; desc: string; type?: string | null }[] | undefined) ?? [];
  const speedText = traits.find((t) => t.type === "SPEED")?.desc ?? "30 feet";
  const dark = traits.find((t) => /darkvision/i.test(t.name))?.desc ?? "";
  return {
    key: String(row.key ?? row.name),
    name: String(row.name ?? ""),
    size: traits.find((t) => t.type === "SIZE")?.desc ?? "Medium",
    speed: Number(/(\d+)/.exec(speedText)?.[1] ?? 30),
    darkvision: Number(/(\d+)\s*feet/.exec(dark)?.[1] ?? 0),
    traits: traits.filter((t) => t.type !== "SIZE" && t.type !== "SPEED").map((t) => ({ name: t.name, desc: t.desc })),
  };
}

export type BackgroundRules = { key: string; name: string; abilities: AbilityKey[]; skills: string[]; tools: string; feat: string; equipment: string };
export function backgroundRules(row: Row): BackgroundRules {
  const benefit = (type: string) => ((row.benefits as { type?: string; desc: string }[] | undefined) ?? []).find((b) => b.type === type)?.desc ?? "";
  return {
    key: String(row.key ?? row.name),
    name: String(row.name ?? ""),
    abilities: benefit("ability_score").split(",").map((s) => abilityByName(s.trim())).filter((k): k is AbilityKey => !!k),
    skills: skillsIn(benefit("skill_proficiency")),
    tools: benefit("tool_proficiency"),
    feat: benefit("feat"),
    equipment: benefit("equipment"),
  };
}

/** One class in the build: the first is the starting class (its saves, skills and kit). */
export type BuildClass = { key: string; levels: number; subclass?: string };
/** An Ability Score Improvement or Epic Boon slot's choice. */
export type Improvement = {
  /** `${classKey}@${classLevel}`. */
  slot: string;
  kind: "asi" | "feat";
  /** +2 to one ability or +1 to two (asi). */
  asi?: Partial<Record<AbilityKey, number>>;
  feat?: string;
  /** The ability a feat's +1 goes to, when it offers a choice. */
  featAbility?: AbilityKey;
};

/** A build's choices, stored with the sheet so it can be edited and levelled later. */
export type CharacterBuild = {
  v: 2;
  edition: "2024";
  name: string;
  species: string;
  background: string;
  classes: BuildClass[];
  scores: { method: "standard" | "point-buy" | "rolled" | "manual"; base: Record<AbilityKey, number> };
  /** Background bonuses: +2 to one and +1 to another, or +1 to three (2024). */
  bonuses: Partial<Record<AbilityKey, number>>;
  classSkills: string[];
  /** "A", "B", "C"…: the starting class's equipment option; the background's likewise. */
  classEquipment: string;
  backgroundEquipment: string;
  /** Hit points after 1st level: the average, or the rolls (one per level after the first). */
  hp: { method: "average" | "rolled"; rolls: number[] };
  improvements: Improvement[];
  /** Spell keys chosen, per class key. */
  spells: Record<string, string[]>;
};

/** Phase 1's level-1 build (v1). */
type BuildV1 = Omit<CharacterBuild, "v" | "classes" | "hp" | "improvements" | "spells"> & { v: 1; level: 1; classKey: string };

export const blankBuild = (): CharacterBuild => ({
  v: 2,
  edition: "2024",
  name: "",
  species: "",
  background: "",
  classes: [{ key: "", levels: 1 }],
  scores: { method: "standard", base: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 } },
  bonuses: {},
  classSkills: [],
  classEquipment: "A",
  backgroundEquipment: "A",
  hp: { method: "average", rolls: [] },
  improvements: [],
  spells: {},
});

/** Read any saved build (v1 or v2) as the current shape. */
export function upgradeBuild(build: CharacterBuild | BuildV1): CharacterBuild {
  if (build.v === 2) return { ...blankBuild(), ...build };
  const { classKey, level: _level, v: _v, ...rest } = build;
  return { ...blankBuild(), ...rest, classes: [{ key: classKey, levels: 1 }] };
}

export const totalLevel = (build: CharacterBuild) => Math.max(1, build.classes.reduce((n, c) => n + Math.max(0, c.levels), 0));

/** Full caster spell slots by caster level (SRD 5.2, also the multiclass table). */
export const FULL_SLOTS: number[][] = [
  [],
  [2],
  [3],
  [4, 2],
  [4, 3],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 2],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
];
/** Warlock Pact Magic by Warlock level: slots and their level. */
export function pactSlots(level: number) {
  if (level <= 0) return { count: 0, level: 0 };
  const count = level === 1 ? 1 : level < 11 ? 2 : level < 17 ? 3 : 4;
  return { count, level: Math.min(5, Math.ceil(level / 2)) };
}
/** Cantrips known and spells prepared by class level (SRD 5.2 class tables). */
const SPELL_COUNTS: Record<string, { cantrips: number[]; prepared: number[] }> = {
  Bard: { cantrips: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4], prepared: [4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22] },
  Cleric: { cantrips: [3, 3, 3, 4, 4, 4, 4, 4, 4, 5], prepared: [4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22] },
  Druid: { cantrips: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4], prepared: [4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22] },
  Paladin: { cantrips: [0], prepared: [2, 3, 4, 5, 6, 6, 7, 7, 9, 9, 10, 10, 11, 11, 12, 12, 14, 14, 15, 15] },
  Ranger: { cantrips: [0], prepared: [2, 3, 4, 5, 6, 6, 7, 7, 9, 9, 10, 10, 11, 11, 12, 12, 14, 14, 15, 15] },
  Sorcerer: { cantrips: [4, 4, 4, 5, 5, 5, 5, 5, 5, 6], prepared: [2, 4, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22] },
  Warlock: { cantrips: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4], prepared: [2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15] },
  Wizard: { cantrips: [3, 3, 3, 4, 4, 4, 4, 4, 4, 5], prepared: [4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 18, 19, 21, 22, 23, 24, 25] },
};
const at = (list: number[], level: number) => list[Math.min(list.length, Math.max(1, level)) - 1] ?? 0;
/** How many cantrips and prepared spells a class has at a class level, and its highest spell level. */
export function spellAllowance(cls: ClassRules, level: number) {
  const counts = SPELL_COUNTS[cls.name];
  const maxLevel =
    cls.caster === "FULL" ? Math.min(9, Math.ceil(level / 2)) : cls.caster === "HALF" ? Math.min(5, Math.ceil(level / 4)) : cls.caster === "PACT" ? pactSlots(level).level : 0;
  return counts ? { cantrips: at(counts.cantrips, level), prepared: at(counts.prepared, level), maxLevel } : { cantrips: 0, prepared: 0, maxLevel };
}
/** Spell slots for a set of classes (2024 multiclass rule: full levels, plus half of each half caster's rounded up). */
export function spellSlots(classes: { cls: ClassRules; levels: number }[]) {
  const casterLevel = classes.reduce((n, c) => n + (c.cls.caster === "FULL" ? c.levels : c.cls.caster === "HALF" ? Math.ceil(c.levels / 2) : 0), 0);
  const slots = (FULL_SLOTS[Math.min(20, casterLevel)] ?? []).map((max, i) => ({ level: i + 1, max }));
  const warlock = classes.find((c) => c.cls.caster === "PACT");
  return { casterLevel, slots, pact: warlock ? pactSlots(warlock.levels) : { count: 0, level: 0 } };
}

export function pointBuySpent(base: Record<AbilityKey, number>) {
  return ABILITIES.reduce((sum, a) => sum + (POINT_COST[base[a.key]] ?? Infinity), 0);
}

/** "Choose A or B: (A) …, 4 GP; or (B) 155 GP" → { A: "…, 4 GP", B: "155 GP" }. */
export function equipmentOptions(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /\(([A-Z])\)\s*([^;]*?)(?=;\s*(?:or\s*)?\([A-Z]\)|$)/g;
  for (const m of text.replace(/\*/g, "").matchAll(re)) out[m[1]!] = m[2]!.replace(/^\s*or\s+/i, "").replace(/[.;]\s*$/, "").trim();
  return out;
}

/** Armour worn from the starting equipment (SRD base AC; Dex cap for medium armour). */
const ARMOR: { name: RegExp; ac: number; dexCap: number | null }[] = [
  { name: /\bplate armor\b/i, ac: 18, dexCap: 0 },
  { name: /\bsplint armor\b/i, ac: 17, dexCap: 0 },
  { name: /\bchain mail\b/i, ac: 16, dexCap: 0 },
  { name: /\bring mail\b/i, ac: 14, dexCap: 0 },
  { name: /\bhalf plate armor\b/i, ac: 15, dexCap: 2 },
  { name: /\bbreastplate\b/i, ac: 14, dexCap: 2 },
  { name: /\bscale mail\b/i, ac: 14, dexCap: 2 },
  { name: /\bchain shirt\b/i, ac: 13, dexCap: 2 },
  { name: /\bhide armor\b/i, ac: 12, dexCap: 2 },
  { name: /\bstudded leather armor\b/i, ac: 12, dexCap: null },
  { name: /\bleather armor\b/i, ac: 11, dexCap: null },
  { name: /\bpadded armor\b/i, ac: 11, dexCap: null },
];

/** Every ASI / Epic Boon slot the build's class levels grant, in character order. */
export function improvementSlots(build: CharacterBuild, classes: Map<string, ClassRules>) {
  return build.classes.flatMap((bc) => {
    const cls = classes.get(bc.key);
    if (!cls) return [];
    const slots = cls.asiLevels.filter((l) => l <= bc.levels).map((l) => ({ slot: `${cls.key}@${l}`, cls, level: l, epic: false }));
    if (cls.epicBoonLevel && cls.epicBoonLevel <= bc.levels) slots.push({ slot: `${cls.key}@${cls.epicBoonLevel}`, cls, level: cls.epicBoonLevel, epic: true });
    return slots.sort((a, b) => a.level - b.level);
  });
}

export type BuiltSheet = {
  name: string;
  race: string;
  classLevel: string;
  background: string;
  abilities: Record<AbilityKey, { score: string; modifier: string }>;
  saves: Record<AbilityKey, string>;
  skills: { name: string; bonus: string }[];
  armorClass: string;
  initiative: string;
  speed: string;
  hitPoints: string;
  hitDice: string;
  proficiency: string;
  passivePerception: string;
  features: string;
  proficiencies: string;
  equipment: string;
};

export type BuildData = {
  classes: Map<string, ClassRules>;
  subclasses?: Map<string, SubclassRules>;
  feats?: Map<string, FeatRules>;
  spells?: Map<string, SpellRules>;
  species?: SpeciesRules;
  background?: BackgroundRules;
};

export type BuildResult = {
  sheet: BuiltSheet;
  scores: Record<AbilityKey, number>;
  level: number;
  slots: { level: number; max: number }[];
  pact: { count: number; level: number };
  spells: SpellRules[];
  feats: FeatRules[];
  warnings: string[];
  todo: string[];
};

const abilityName = (k: AbilityKey) => ABILITIES.find((a) => a.key === k)!.name;

export function buildSheet(build: CharacterBuild, data: BuildData): BuildResult {
  const { species, background } = data;
  const warnings: string[] = [],
    todo: string[] = [];
  const level = totalLevel(build);
  const entries = build.classes.filter((c) => c.key).map((c) => ({ ...c, cls: data.classes.get(c.key) }));
  const first = entries[0]?.cls;
  if (!build.name.trim()) todo.push("Name the character.");
  if (!species) todo.push("Choose a species.");
  if (!first) todo.push("Choose a class.");
  if (!background) todo.push("Choose a background.");
  if (level > 20) warnings.push(`${level} levels in all: the rules stop at 20.`);
  const seen = new Set<string>();
  for (const e of entries) {
    if (seen.has(e.key)) warnings.push(`${e.cls?.name ?? "A class"} is listed twice; give it one row.`);
    seen.add(e.key);
    if (e.levels < 1) todo.push(`Give ${e.cls?.name ?? "each class"} at least one level.`);
  }
  // Ability scores: base, the background's bonuses, then improvements and feats.
  const bonusTotal = Object.values(build.bonuses).reduce((a, b) => a + (b ?? 0), 0);
  if (background && bonusTotal !== 3) todo.push("Spend the background's ability bonuses (+2 and +1, or +1 three times).");
  for (const [k, v] of Object.entries(build.bonuses) as [AbilityKey, number][])
    if (v && background && !background.abilities.includes(k)) warnings.push(`${background.name} doesn't list ${abilityName(k)} for its bonus.`);
  if (Object.values(build.bonuses).some((v) => (v ?? 0) > 2)) warnings.push("A background bonus is +2 at most.");
  if (build.scores.method === "point-buy") {
    const spent = pointBuySpent(build.scores.base);
    if (!Number.isFinite(spent)) warnings.push("Point buy scores run from 8 to 15.");
    else if (spent !== POINT_BUDGET) (spent > POINT_BUDGET ? warnings : todo).push(`Point buy: ${spent} of ${POINT_BUDGET} points spent.`);
  }
  if (build.scores.method === "standard") {
    const sorted = ABILITIES.map((a) => build.scores.base[a.key]).sort((a, b) => b - a);
    if (sorted.join() !== [...STANDARD_ARRAY].join()) todo.push("Assign the standard array (15, 14, 13, 12, 10, 8), each once.");
  }
  const scores = Object.fromEntries(ABILITIES.map((a) => [a.key, build.scores.base[a.key] + (build.bonuses[a.key] ?? 0)])) as Record<AbilityKey, number>;
  // Multiclassing needs 13 in each class's primary ability (2024), checked before improvements.
  if (entries.length > 1)
    for (const e of entries) {
      const p = e.cls?.primaryAbilities;
      if (!p?.abilities.length) continue;
      const ok = p.any ? p.abilities.some((k) => scores[k] >= 13) : p.abilities.every((k) => scores[k] >= 13);
      if (!ok) warnings.push(`Multiclassing into or out of ${e.cls!.name} needs ${p.abilities.map(abilityName).join(p.any ? " or " : " and ")} 13.`);
    }
  const slots = improvementSlots(build, data.classes);
  const feats: FeatRules[] = [];
  for (const s of slots) {
    const choice = build.improvements.find((i) => i.slot === s.slot);
    const label = `${s.cls.name} ${s.level} (${s.epic ? "Epic Boon" : "Ability Score Improvement"})`;
    if (!choice) {
      todo.push(`Choose ${label}.`);
      continue;
    }
    if (choice.kind === "asi" && !s.epic) {
      const total = Object.values(choice.asi ?? {}).reduce((a, b) => a + (b ?? 0), 0);
      if (total !== 2) todo.push(`${label}: +2 to one ability or +1 to two.`);
      for (const [k, v] of Object.entries(choice.asi ?? {}) as [AbilityKey, number][]) scores[k] += v ?? 0;
    } else {
      const feat = choice.feat ? data.feats?.get(choice.feat) : undefined;
      if (!feat) {
        todo.push(`${label}: choose a feat.`);
        continue;
      }
      if (s.epic && feat.type !== "Epic Boon") warnings.push(`${feat.name} isn't an Epic Boon.`);
      if (!s.epic && feat.type === "Epic Boon") warnings.push(`${feat.name} is an Epic Boon (level 19).`);
      if (!feat.repeatable && feats.some((f) => f.key === feat.key)) warnings.push(`${feat.name} is taken twice.`);
      feats.push(feat);
      if (feat.abilityChoice.length) {
        const k = choice.featAbility && feat.abilityChoice.includes(choice.featAbility) ? choice.featAbility : feat.abilityChoice.length === 1 ? feat.abilityChoice[0] : undefined;
        if (k) scores[k] += 1;
        else todo.push(`${label}: choose the ability ${feat.name} raises.`);
      }
    }
  }
  // 20 is the usual ceiling; an Epic Boon raises it to 30.
  const ceiling = feats.some((f) => f.type === "Epic Boon") ? 30 : 20;
  for (const a of ABILITIES) if (scores[a.key] > ceiling) warnings.push(`${a.name} ${scores[a.key]} is over ${ceiling}.`);
  const mod = (k: AbilityKey) => modifier(scores[k]);
  const prof = proficiencyBonus(level);
  // Skills: the background's two and the starting class's chosen ones.
  const skillSet = new Set([...(background?.skills ?? []), ...build.classSkills]);
  if (first) {
    if (build.classSkills.length !== first.skills.count) todo.push(`Choose ${first.skills.count} class skills (${build.classSkills.length} chosen).`);
    for (const s of build.classSkills) if (!first.skills.from.includes(s)) warnings.push(`${s} isn't on the ${first.name} skill list.`);
    for (const s of build.classSkills) if (background?.skills.includes(s)) warnings.push(`${s} comes from the background already; pick another.`);
  }
  // Subclasses.
  const subclassOf = new Map<string, SubclassRules>();
  for (const e of entries) {
    if (!e.cls?.subclassLevel || e.levels < e.cls.subclassLevel) continue;
    const sub = e.subclass ? data.subclasses?.get(e.subclass) : undefined;
    if (!sub) todo.push(`Choose a ${e.cls.name} subclass.`);
    else {
      if (sub.classKey !== e.cls.key) warnings.push(`${sub.name} belongs to another class.`);
      subclassOf.set(e.key, sub);
    }
  }
  // Equipment and armour class (starting kit of the first class).
  const classKit = first ? (equipmentOptions(first.equipment)[build.classEquipment] ?? "") : "";
  const backgroundKit = background ? (equipmentOptions(background.equipment)[build.backgroundEquipment] ?? "") : "";
  const kit = [classKit, backgroundKit].filter(Boolean).join("; ");
  const armor = ARMOR.find((a) => a.name.test(classKit));
  const shield = /\bshield\b/i.test(classKit);
  let ac = armor ? armor.ac + (armor.dexCap === null ? mod("dex") : Math.min(armor.dexCap, mod("dex"))) : 10 + mod("dex");
  const has = (name: string) => entries.some((e) => e.cls && new RegExp(name, "i").test(e.cls.name));
  if (!armor && has("barbarian")) ac += mod("con");
  else if (!armor && !shield && has("monk")) ac += mod("wis");
  if (shield) ac += 2;
  // Hit points: the first class's die in full at level 1, then the average (or the rolls), plus Con each level.
  let hp = 0;
  if (first) {
    hp = first.hitDie;
    let rolled = 0;
    for (const e of entries)
      for (let l = e === entries[0] ? 2 : 1; l <= e.levels; l++) {
        const die = e.cls?.hitDie ?? 8;
        const roll = build.hp.method === "rolled" ? build.hp.rolls[rolled] : undefined;
        if (build.hp.method === "rolled" && (roll === undefined || roll < 1 || roll > die)) todo.push(`Enter roll ${rolled + 1} (1 to ${die}).`);
        hp += build.hp.method === "rolled" && roll ? roll : die / 2 + 1;
        rolled++;
      }
    hp += mod("con") * level;
    if (species?.traits.some((t) => /dwarven toughness/i.test(t.name))) hp += level;
  }
  // Spells: each casting class's choices, counted against its allowance.
  const spells: SpellRules[] = [];
  for (const e of entries) {
    if (!e.cls) continue;
    const allowed = spellAllowance(e.cls, e.levels);
    const chosen = (build.spells[e.key] ?? []).map((k) => data.spells?.get(k)).filter((s): s is SpellRules => !!s);
    if (!allowed.maxLevel && !allowed.cantrips) {
      if (chosen.length) warnings.push(`${e.cls.name} has no spellcasting at level ${e.levels}.`);
      continue;
    }
    const cantrips = chosen.filter((s) => s.level === 0).length,
      prepared = chosen.length - cantrips;
    if (cantrips !== allowed.cantrips) (cantrips > allowed.cantrips ? warnings : todo).push(`${e.cls.name}: ${cantrips} of ${allowed.cantrips} cantrips.`);
    if (prepared !== allowed.prepared) (prepared > allowed.prepared ? warnings : todo).push(`${e.cls.name}: ${prepared} of ${allowed.prepared} prepared spells.`);
    for (const s of chosen) {
      if (!s.classes.includes(e.cls.name)) warnings.push(`${s.name} isn't on the ${e.cls.name} spell list.`);
      if (s.level > allowed.maxLevel) warnings.push(`${s.name} is level ${s.level}; ${e.cls.name} ${e.levels} casts up to level ${allowed.maxLevel}.`);
      if (!spells.some((x) => x.key === s.key)) spells.push(s);
    }
  }
  const magic = spellSlots(entries.filter((e) => e.cls).map((e) => ({ cls: e.cls!, levels: e.levels })));
  const perception = 10 + mod("wis") + (skillSet.has("Perception") ? prof : 0);
  const classFeatures = entries.flatMap((e) =>
    e.cls
      ? [
          ...e.cls.allFeatures.filter((f) => f.level <= e.levels && f.name !== "Ability Score Improvement" && f.name !== "Epic Boon" && !/subclass/i.test(f.name)),
          ...(subclassOf.get(e.key)?.features.filter((f) => f.level <= e.levels) ?? []),
        ].map((f) => `${f.name} (${subclassOf.get(e.key)?.features.includes(f) ? subclassOf.get(e.key)!.name : e.cls!.name} ${f.level || 3}). ${f.desc}`)
      : [],
  );
  const sheet: BuiltSheet = {
    name: build.name.trim(),
    race: species?.name ?? "",
    classLevel: entries.map((e) => `${e.cls?.name ?? "?"}${subclassOf.get(e.key) ? ` (${subclassOf.get(e.key)!.name})` : ""} ${e.levels}`).join(" / "),
    background: background?.name ?? "",
    abilities: Object.fromEntries(ABILITIES.map((a) => [a.key, { score: String(scores[a.key]), modifier: signed(mod(a.key)) }])) as BuiltSheet["abilities"],
    saves: Object.fromEntries(ABILITIES.map((a) => [a.key, signed(mod(a.key) + (first?.saves.includes(a.key) ? prof : 0))])) as BuiltSheet["saves"],
    skills: SKILLS.map((s) => ({ name: s.name, bonus: signed(mod(s.ability) + (skillSet.has(s.name) ? prof : 0)) })),
    armorClass: String(ac),
    initiative: signed(mod("dex")),
    speed: species ? `${species.speed} ft` : "30 ft",
    hitPoints: first ? String(Math.max(1, Math.floor(hp))) : "",
    hitDice: entries.filter((e) => e.cls).map((e) => `${e.levels}d${e.cls!.hitDie}`).join(" + "),
    proficiency: signed(prof),
    passivePerception: String(perception),
    features: [
      ...(species?.traits ?? []).map((t) => `${t.name} (${species!.name}). ${t.desc}`),
      ...classFeatures,
      ...(background?.feat ? [`Feat: ${background.feat} (${background.name}).`] : []),
      ...feats.map((f) => `Feat: ${f.name}. ${f.desc}`),
      ...(magic.pact.count ? [`Pact Magic: ${magic.pact.count} slot${magic.pact.count > 1 ? "s" : ""} of level ${magic.pact.level}, back on a short rest.`] : []),
    ].join("\n\n"),
    proficiencies: [
      first && `Saving throws: ${first.saves.map(abilityName).join(", ")}`,
      skillSet.size ? `Skills: ${[...skillSet].sort().join(", ")}` : "",
      first?.weapons && `Weapons: ${first.weapons}`,
      first?.armor && `Armor: ${first.armor}`,
      background?.tools && `Tools: ${background.tools}`,
      species?.darkvision ? `Darkvision ${species.darkvision} ft` : "",
      entries.length > 1 ? "Multiclass proficiencies: see each class's Multiclassing rules for what a new class adds." : "",
    ]
      .filter(Boolean)
      .join("\n"),
    equipment: kit,
  };
  return { sheet, scores, level, slots: magic.slots, pact: magic.pact, spells, feats, warnings, todo };
}
