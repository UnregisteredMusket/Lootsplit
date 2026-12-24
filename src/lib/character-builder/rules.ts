/**
 * Character builder rules engine (phase 1: level 1, SRD 5.2 / 2024). Pure: it reads the bundled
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

export type ClassRules = {
  key: string;
  name: string;
  hitDie: number;
  saves: AbilityKey[];
  skills: { count: number; from: string[] };
  primary: string;
  weapons: string;
  armor: string;
  equipment: string;
  caster: string;
  /** Level-1 features (name and text), core tables left out. */
  features: { name: string; desc: string }[];
  subclassLevel: number | null;
};

export function classRules(row: Row): ClassRules {
  const t = coreTraits(row);
  const die = /d(\d+)/i.exec(t["Hit Point Die"] ?? String(row.hit_dice ?? ""));
  const saveText = t["Saving Throw Proficiencies"] ?? "";
  const skillText = t["Skill Proficiencies"] ?? "";
  const count = Number(/choose (?:any )?(\d+)/i.exec(skillText)?.[1] ?? 0);
  const features = ((row.features as { name: string; desc: string; feature_type?: string; gained_at?: { level: number }[] }[] | undefined) ?? [])
    .filter((f) => f.feature_type === "CLASS_LEVEL_FEATURE");
  const subclass = features.find((f) => /subclass/i.test(f.name));
  return {
    key: String(row.key ?? row.name),
    name: String(row.name ?? ""),
    hitDie: die ? Number(die[1]) : 8,
    saves: saveText.split(/,|\band\b/).map((s) => abilityByName(s.trim())).filter((k): k is AbilityKey => !!k),
    skills: { count, from: /any/i.test(skillText) ? SKILLS.map((s) => s.name) : skillsIn(skillText.replace(/^choose[^:]*:/i, "")) },
    primary: t["Primary Ability"] ?? "",
    weapons: t["Weapon Proficiencies"] ?? "",
    armor: t["Armor Training"] ?? "",
    equipment: t["Starting Equipment"] ?? "",
    caster: String(row.caster_type ?? "NONE"),
    features: features.filter((f) => (f.gained_at ?? []).some((g) => g.level === 1)).map((f) => ({ name: f.name, desc: f.desc })),
    subclassLevel: subclass ? Math.min(...(subclass.gained_at ?? [{ level: 3 }]).map((g) => g.level)) : null,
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

/** A build's choices (phase 1: level 1). Stored with the sheet so it can be edited later. */
export type CharacterBuild = {
  v: 1;
  edition: "2024";
  name: string;
  level: 1;
  species: string;
  classKey: string;
  background: string;
  scores: { method: "standard" | "point-buy" | "rolled" | "manual"; base: Record<AbilityKey, number> };
  /** Background bonuses: +2 to one and +1 to another, or +1 to three (2024). */
  bonuses: Partial<Record<AbilityKey, number>>;
  classSkills: string[];
  /** "A", "B", "C"…: the class's starting equipment option; the background's likewise. */
  classEquipment: string;
  backgroundEquipment: string;
};

export const blankBuild = (): CharacterBuild => ({
  v: 1,
  edition: "2024",
  name: "",
  level: 1,
  species: "",
  classKey: "",
  background: "",
  scores: { method: "standard", base: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 } },
  bonuses: {},
  classSkills: [],
  classEquipment: "A",
  backgroundEquipment: "A",
});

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

export type BuildResult = { sheet: BuiltSheet; scores: Record<AbilityKey, number>; warnings: string[]; todo: string[] };

export function buildSheet(build: CharacterBuild, data: { cls?: ClassRules; species?: SpeciesRules; background?: BackgroundRules }): BuildResult {
  const { cls, species, background } = data;
  const warnings: string[] = [],
    todo: string[] = [];
  if (!build.name.trim()) todo.push("Name the character.");
  if (!species) todo.push("Choose a species.");
  if (!cls) todo.push("Choose a class.");
  if (!background) todo.push("Choose a background.");
  // Ability scores: base plus the background's bonuses.
  const bonusTotal = Object.values(build.bonuses).reduce((a, b) => a + (b ?? 0), 0);
  if (background && bonusTotal !== 3) todo.push("Spend the background's ability bonuses (+2 and +1, or +1 three times).");
  for (const [k, v] of Object.entries(build.bonuses) as [AbilityKey, number][])
    if (v && background && !background.abilities.includes(k)) warnings.push(`${background.name} doesn't list ${ABILITIES.find((a) => a.key === k)!.name} for its bonus.`);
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
  if (ABILITIES.some((a) => scores[a.key] > 20)) warnings.push("A score above 20 at level 1.");
  const mod = (k: AbilityKey) => modifier(scores[k]);
  const prof = proficiencyBonus(build.level);
  // Skills: the background's two and the class's chosen ones (a repeat is a wasted pick).
  const skillSet = new Set([...(background?.skills ?? []), ...build.classSkills]);
  if (cls) {
    if (build.classSkills.length !== cls.skills.count) todo.push(`Choose ${cls.skills.count} class skills (${build.classSkills.length} chosen).`);
    for (const s of build.classSkills) if (!cls.skills.from.includes(s)) warnings.push(`${s} isn't on the ${cls.name} skill list.`);
    for (const s of build.classSkills) if (background?.skills.includes(s)) warnings.push(`${s} comes from the background already; pick another.`);
  }
  // Equipment and armour class.
  const classKit = cls ? (equipmentOptions(cls.equipment)[build.classEquipment] ?? "") : "";
  const backgroundKit = background ? (equipmentOptions(background.equipment)[build.backgroundEquipment] ?? "") : "";
  const kit = [classKit, backgroundKit].filter(Boolean).join("; ");
  const armor = ARMOR.find((a) => a.name.test(classKit));
  const shield = /\bshield\b/i.test(classKit);
  let ac = armor ? armor.ac + (armor.dexCap === null ? mod("dex") : Math.min(armor.dexCap, mod("dex"))) : 10 + mod("dex");
  // Unarmoured Defense (Barbarian: Con, Monk: Wis) when no armour is worn.
  if (!armor && cls && /barbarian/i.test(cls.name)) ac += mod("con");
  if (!armor && cls && /monk/i.test(cls.name)) ac += mod("wis");
  if (shield) ac += 2;
  const hp = cls ? cls.hitDie + mod("con") : 0;
  const perception = 10 + mod("wis") + (skillSet.has("Perception") ? prof : 0);
  const sheet: BuiltSheet = {
    name: build.name.trim(),
    race: species?.name ?? "",
    classLevel: cls ? `${cls.name} ${build.level}` : "",
    background: background?.name ?? "",
    abilities: Object.fromEntries(ABILITIES.map((a) => [a.key, { score: String(scores[a.key]), modifier: signed(mod(a.key)) }])) as BuiltSheet["abilities"],
    saves: Object.fromEntries(ABILITIES.map((a) => [a.key, signed(mod(a.key) + (cls?.saves.includes(a.key) ? prof : 0))])) as BuiltSheet["saves"],
    skills: SKILLS.map((s) => ({ name: s.name, bonus: signed(mod(s.ability) + (skillSet.has(s.name) ? prof : 0)) })),
    armorClass: String(ac),
    initiative: signed(mod("dex")),
    speed: species ? `${species.speed} ft` : "30 ft",
    hitPoints: hp ? String(Math.max(1, hp)) : "",
    hitDice: cls ? `1d${cls.hitDie}` : "",
    proficiency: signed(prof),
    passivePerception: String(perception),
    features: [
      ...(species?.traits ?? []).map((t) => `${t.name} (${species!.name}). ${t.desc}`),
      ...(cls?.features ?? []).map((f) => `${f.name} (${cls!.name} 1). ${f.desc}`),
      ...(background?.feat ? [`Feat: ${background.feat} (${background.name}).`] : []),
    ].join("\n\n"),
    proficiencies: [
      cls && `Saving throws: ${cls.saves.map((k) => ABILITIES.find((a) => a.key === k)!.name).join(", ")}`,
      skillSet.size ? `Skills: ${[...skillSet].sort().join(", ")}` : "",
      cls?.weapons && `Weapons: ${cls.weapons}`,
      cls?.armor && `Armor: ${cls.armor}`,
      background?.tools && `Tools: ${background.tools}`,
      species?.darkvision ? `Darkvision ${species.darkvision} ft` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    equipment: kit,
  };
  return { sheet, scores, warnings, todo };
}
