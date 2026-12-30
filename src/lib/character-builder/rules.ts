/**
 * Character builder rules engine (phase 2: levels 1–20, subclasses, improvements, feats, spells and multiclassing; SRD 5.2 / 2024). Pure: it reads the bundled
 * Open5e rows the caller loads (`loadSrdSection`) and a build's choices, and works out the sheet.
 * Lootsplitter is a tool, not a game (owner, 2026-12-08): nothing here refuses a choice; problems
 * come back as `warnings` for the DM to accept or fix.
 */
import { STARTING_WEALTH_2014, armorClass, attacksFor, findItem, kit2014, lotAware, readiness, unsplit, type Attack, type Choice, type GrantedSpell, type ItemInfo, type Resource } from "./game-ready.ts";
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
/** Level 20 class features that add 4 to two scores, and the limit they set for them, by the class's rules. */
const CAPSTONES: Record<string, { keys: AbilityKey[]; limit: Record<"2014" | "2024", number> }> = {
  "Primal Champion": { keys: ["str", "con"], limit: { "2014": 24, "2024": 25 } },
  "Body and Mind": { keys: ["dex", "wis"], limit: { "2014": 25, "2024": 25 } },
};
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
  /** FULL, HALF, PACT or NONE (Open5e's caster_type, or the SRD 5.1 class's). */
  caster: string;
  /** Which rules the class follows: 2024 tables, or 2014 (SRD 5.1 and the third-party books). */
  rules: "2024" | "2014";
  /** The book it comes from, for anything that isn't an SRD (credited on the sheet). */
  book: string;
  bookKey: string;
  /** Starting equipment as written, when it isn't a list of A/B options. */
  equipmentText: string;
  /** Level-1 features (kept for phase 1 callers). */
  features: { name: string; desc: string }[];
  /** Every class feature with the level it arrives at. */
  allFeatures: Feature[];
  /** Class levels that grant Ability Score Improvement, and the Epic Boon level. */
  asiLevels: number[];
  epicBoonLevel: number | null;
  subclassLevel: number | null;
};

const COUNT_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };
/** SRD 5.1 leaves caster_type empty; these are its spellcasting classes. */
const CASTER_2014: Record<string, string> = { Bard: "FULL", Cleric: "FULL", Druid: "FULL", Sorcerer: "FULL", Wizard: "FULL", Paladin: "HALF", Ranger: "HALF", Warlock: "PACT" };
const ABBREVIATIONS: Record<string, AbilityKey> = { STR: "str", DEX: "dex", CON: "con", INT: "int", WIS: "wis", CHA: "cha" };
const abilityFrom = (text: string) => abilityByName(text) ?? ABBREVIATIONS[text.trim().toUpperCase()];
/** "**Armor:** All armor, shields\r\n**Skills:** Choose two …" → label → text. */
function labelled(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.replace(/\*\*/g, "").split(/\r?\n+/)) {
    const m = /^\s*([A-Za-z][A-Za-z ]{1,30}):\s*(.+)$/.exec(line);
    if (m) out[m[1]!.trim().toLowerCase()] = m[2]!.trim();
  }
  return out;
}
const featureText = (row: Row, type: string) =>
  ((row.features as { feature_type?: string; desc?: string }[] | undefined) ?? []).find((f) => f.feature_type === type)?.desc ?? "";
const documentOf = (row: Row) => (row.document as { key?: string; name?: string } | undefined) ?? {};
/**
 * Class levels that grant an Ability Score Improvement in the core class tables (2014 PHB class
 * tables; SRD 5.2.1 pp. 28–80, where level 19 is the Epic Boon and is tracked on its own).
 * "" is every class without extra improvements.
 */
export const CORE_IMPROVEMENT_LEVELS: Record<string, number[]> = {
  "": [4, 8, 12, 16, 19],
  Fighter: [4, 6, 8, 12, 14, 16, 19],
  Rogue: [4, 8, 10, 12, 16, 19],
};
/** The SRD documents; anything else is a third-party book and is credited. */
const SRD_DOCUMENTS = new Set(["srd-2024", "srd-2014", "srd"]);
const isSubclassFeature = (name: string) =>
  /subclass|archetype|primal path|bard college|divine domain|druid circle|monastic tradition|sacred oath|sorcerous origin|otherworldly patron|arcane tradition/i.test(name);
const isImprovement = (name: string) => /^(ability score improvement|improvement)$/i.test(name.trim());

/** "Choose two skills from Acrobatics, …" or "choose 2: Athletics, Survival" → count and skills. */
function skillChoice(text: string) {
  const n = /choose (?:any )?(\d+|one|two|three|four|five)/i.exec(text)?.[1]?.toLowerCase();
  const count = n ? (COUNT_WORDS[n] ?? Number(n)) : 0;
  return { count, from: /choose any/i.test(text) ? SKILLS.map((s) => s.name) : skillsIn(text.replace(/^[^:]*choose[^:]*?(from|:)/i, "")) };
}

export function classRules(row: Row): ClassRules {
  const t = coreTraits(row);
  const doc = documentOf(row);
  const rules = doc.key === "srd-2024" ? "2024" : "2014";
  const profs = labelled(featureText(row, "PROFICIENCIES"));
  const die = /d(\d+)/i.exec(t["Hit Point Die"] ?? String(row.hit_dice ?? ""));
  const saves = t["Saving Throw Proficiencies"]
    ? t["Saving Throw Proficiencies"].split(/,|\band\b/).map((x) => abilityFrom(x.trim()))
    : ((row.saving_throws as { name: string }[] | undefined)?.map((x) => abilityFrom(x.name)) ?? (profs["saving throws"] ?? "").split(",").map((x) => abilityFrom(x)));
  const skillText = t["Skill Proficiencies"] ?? profs.skills ?? "";
  const all = levelFeatures(row);
  const primaryList = ((row.primary_abilities as { name: string }[] | undefined) ?? []).map((a) => a.name).join(" or ");
  const primary = t["Primary Ability"] ?? primaryList;
  const subclass = all.filter((f) => isSubclassFeature(f.name));
  const name = String(row.name ?? "");
  const equipment = t["Starting Equipment"] ?? "";
  const caster = String(row.caster_type ?? "").toUpperCase();
  return {
    key: String(row.key ?? row.name),
    name,
    hitDie: die ? Number(die[1]) : 8,
    saves: [...new Set(saves.filter((k): k is AbilityKey => !!k))],
    skills: skillChoice(skillText),
    primary,
    primaryAbilities: {
      any: /\bor\b/i.test(primary),
      abilities: primary.split(/,|\band\b|\bor\b/).map((x) => abilityByName(x.trim())).filter((k): k is AbilityKey => !!k),
    },
    weapons: t["Weapon Proficiencies"] ?? profs.weapons ?? "",
    armor: t["Armor Training"] ?? profs.armor ?? "",
    equipment,
    equipmentText: equipment ? "" : featureText(row, "STARTING_EQUIPMENT").replace(/\*/g, "").replace(/\r/g, "").trim(),
    caster: ["FULL", "HALF", "PACT"].includes(caster) ? caster : caster === "NONE" ? "NONE" : (CASTER_2014[name] ?? "NONE"),
    rules,
    book: SRD_DOCUMENTS.has(doc.key ?? "") ? "" : String(doc.name ?? ""),
    bookKey: SRD_DOCUMENTS.has(doc.key ?? "") ? "" : String(doc.key ?? ""),
    features: all.filter((f) => f.level === 1).map((f) => ({ name: f.name, desc: f.desc })),
    allFeatures: all.filter((f) => f.level > 0),
    asiLevels: [
      ...new Set([
        ...all.filter((f) => isImprovement(f.name)).map((f) => f.level),
        // Correction layer: the bundled SRD records miss some class-table rows (2014 Cleric 12,
        // Warlock 16), so a core class always has its handbook schedule as well.
        ...(SRD_DOCUMENTS.has(doc.key ?? "") ? (CORE_IMPROVEMENT_LEVELS[name] ?? CORE_IMPROVEMENT_LEVELS[""]!).filter((l) => rules === "2014" || l !== 19) : []),
      ]),
    ].sort((a, b) => a - b),
    epicBoonLevel: all.find((f) => /^Epic Boon$/i.test(f.name))?.level ?? null,
    // Open5e leaves some subclass features without a level (2024 Bard); those classes pick at 3.
    subclassLevel: subclass.length ? Math.min(...subclass.map((f) => f.level || 3)) : null,
  };
}

export type SubclassRules = {
  key: string;
  name: string;
  classKey: string;
  features: Feature[];
  book: string;
  bookKey: string;
  /**
   * Set when a third-party book wrote the subclass for the other rules' class of the same name
   * and the builder offers it with this one (a 2014 subclass with a 2024 class).
   */
  writtenFor?: "2014";
  /** Named and written by the player (`BuildClass.own`): the builder can't check it. */
  own?: boolean;
};
/** How long a player's own subclass may be: a name, and what it gives. */
export const OWN_SUBCLASS_NAME_MAX = 60;
export const OWN_SUBCLASS_TEXT_MAX = 3000;
/** The id a player's own subclass goes by in a class's list of cards. */
export const ownSubclassKey = (classKey: string) => `own:${classKey}`;
/** A player's own subclass as the engine reads one: its text is a single feature at the class's subclass level. */
export function ownSubclassRules(cls: Pick<ClassRules, "key" | "subclassLevel">, own: { name: string; text: string }): SubclassRules {
  const name = own.name.trim().slice(0, OWN_SUBCLASS_NAME_MAX);
  return {
    key: ownSubclassKey(cls.key),
    name,
    classKey: cls.key,
    features: [{ name, desc: own.text.trim().slice(0, OWN_SUBCLASS_TEXT_MAX), level: cls.subclassLevel ?? 3 }],
    book: "",
    bookKey: "",
    own: true,
  };
}
export function subclassRules(row: Row): SubclassRules {
  const parent = row.subclass_of as { key?: string } | string | undefined;
  return {
    key: String(row.key ?? row.name),
    name: String(row.name ?? ""),
    classKey: typeof parent === "string" ? parent : String(parent?.key ?? ""),
    features: levelFeatures(row),
    book: SRD_DOCUMENTS.has(documentOf(row).key ?? "") ? "" : String(documentOf(row).name ?? ""),
    bookKey: SRD_DOCUMENTS.has(documentOf(row).key ?? "") ? "" : String(documentOf(row).key ?? ""),
  };
}

export type FeatRules = { key: string; name: string; type: string; prerequisite: string; abilityChoice: AbilityKey[]; repeatable: boolean; desc: string; book: string; bookKey: string };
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
    desc: benefits.join(" ") || String(row.desc ?? ""),
    book: SRD_DOCUMENTS.has(documentOf(row).key ?? "") ? "" : String(documentOf(row).name ?? ""),
    bookKey: SRD_DOCUMENTS.has(documentOf(row).key ?? "") ? "" : String(documentOf(row).key ?? ""),
  };
}

export type SpellRules = { key: string; name: string; level: number; school: string; classes: string[]; desc: string; ritual: boolean; concentration: boolean; book: string; bookKey: string };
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
    book: SRD_DOCUMENTS.has(documentOf(row).key ?? "") ? "" : String(documentOf(row).name ?? ""),
    bookKey: SRD_DOCUMENTS.has(documentOf(row).key ?? "") ? "" : String(documentOf(row).key ?? ""),
  };
}

export type SpeciesRules = {
  key: string;
  name: string;
  size: string;
  speed: number;
  darkvision: number;
  traits: { name: string; desc: string }[];
  /** SRD 5.1 and older books: the species' own ability score increases. */
  bonuses: Partial<Record<AbilityKey, number>>;
  /** "two other ability scores of your choice increase by 1": how many, and by how much. */
  bonusChoice: { count: number; amount: number } | null;
  /** A lineage or subrace belongs to this species key. */
  parent: string;
  book: string;
  bookKey: string;
};
/** "Your Constitution score increases by 2" (and "Your ability scores each increase by 1"). */
function speciesBonuses(text: string) {
  const bonuses: Partial<Record<AbilityKey, number>> = {};
  if (/ability scores each increase by (\d)/i.test(text)) for (const a of ABILITIES) bonuses[a.key] = Number(/each increase by (\d)/i.exec(text)![1]);
  for (const m of text.matchAll(/(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)(?: score)? (?:increases )?by (\d)/gi)) {
    const k = abilityByName(m[1]!);
    if (k) bonuses[k] = Number(m[2]);
  }
  const choice = /(one|two|three) (?:other )?ability scores? of your choice (?:each )?increases? by (\d)/i.exec(text);
  return { bonuses, bonusChoice: choice ? { count: COUNT_WORDS[choice[1]!.toLowerCase()] ?? 1, amount: Number(choice[2]) } : null };
}
export function speciesRules(row: Row): SpeciesRules {
  const traits = (row.traits as { name: string; desc: string; type?: string | null }[] | undefined) ?? [];
  const trait = (type: string, name: RegExp) => traits.find((t) => t.type === type || name.test(t.name));
  const speedText = trait("SPEED", /^speed$/i)?.desc ?? "30 feet";
  const sizeText = trait("SIZE", /^size$/i)?.desc ?? "Medium";
  const dark = traits.find((t) => /darkvision/i.test(t.name))?.desc ?? "";
  const increase = traits.find((t) => /ability score increase/i.test(t.name))?.desc ?? "";
  const doc = documentOf(row);
  return {
    key: String(row.key ?? row.name),
    name: String(row.name ?? ""),
    size: /small/i.test(sizeText) && !/medium/i.test(sizeText) ? "Small" : /^(Medium|Small)/.test(sizeText) ? sizeText : /medium/i.test(sizeText) ? "Medium" : sizeText,
    speed: Number(/(\d+)/.exec(speedText)?.[1] ?? 30),
    darkvision: Number(/(\d+)\s*feet/.exec(dark)?.[1] ?? 0),
    traits: traits
      .filter((t) => t.type !== "SIZE" && t.type !== "SPEED" && !/^(speed|size|age|alignment|ability score increase)$/i.test(t.name))
      .map((t) => ({ name: t.name, desc: t.desc })),
    ...speciesBonuses(increase),
    parent: row.is_subspecies ? String((row.subspecies_of as { key?: string } | string | undefined) && typeof row.subspecies_of === "object" ? (row.subspecies_of as { key?: string }).key : (row.subspecies_of ?? "")) : "",
    book: SRD_DOCUMENTS.has(doc.key ?? "") ? "" : String(doc.name ?? ""),
    bookKey: SRD_DOCUMENTS.has(doc.key ?? "") ? "" : String(doc.key ?? ""),
  };
}

export type BackgroundRules = { key: string; name: string; abilities: AbilityKey[]; skills: string[]; tools: string; feat: string; equipment: string; languages: string; book: string; bookKey: string };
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
    languages: benefit("language"),
    book: SRD_DOCUMENTS.has(documentOf(row).key ?? "") ? "" : String(documentOf(row).name ?? ""),
    bookKey: SRD_DOCUMENTS.has(documentOf(row).key ?? "") ? "" : String(documentOf(row).key ?? ""),
  };
}

/** One class in the build: the first is the starting class (its saves, skills and kit). */
export type BuildClass = {
  key: string;
  levels: number;
  subclass?: string;
  /** A subclass the player named and wrote, in place of one from a book (`subclass` is then unset). */
  own?: { name: string; text: string };
};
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
/**
 * The version of the builder's own rules (this file and game-ready.ts), as the date they last
 * changed what a build works out to. A saved build records it, so a character checked by older
 * rules can be told apart and what changed can be shown before anything is saved again.
 */
export const CALC_VERSION = "2026-12-28";

export type CharacterBuild = {
  v: 2;
  /** 2024 (SRD 5.2) or 2014 (SRD 5.1) rules; third-party and campaign options can join either. */
  edition: "2024" | "2014";
  /** Also offer the third-party books, and the campaign's own index entries. */
  sources?: { thirdParty?: boolean; campaign?: boolean };
  name: string;
  species: string;
  /** A lineage or subrace of the species (SRD 5.1 and older books). */
  lineage?: string;
  background: string;
  classes: BuildClass[];
  scores: {
    method: "standard" | "point-buy" | "rolled" | "manual";
    base: Record<AbilityKey, number>;
    /**
     * Rolled by the builder: the four d6 of each of the six scores, lowest first (the first die
     * of each is the one dropped). With these the six base scores must be exactly the six
     * totals, each used once; typed-in scores carry none and go to Manual review.
     */
    rolls?: number[][];
  };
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
  /**
   * A Wizard's spellbook, by class key: every levelled spell in the book, prepared or not
   * (cantrips are not book entries). Absent on builds made before 2026-12-28, where the prepared
   * spells stand in for the book until the player fills it.
   */
  spellbook?: Record<string, string[]>;
  /** The builder rules (CALC_VERSION) that last checked this build, set when it is saved. */
  calc?: string;
  /** A DM's recorded exceptions to rules conflicts (see BuildException). */
  exceptions?: BuildException[];
  /** Recorded when a DM saves the character into their campaign. */
  approval?: { by: string; at: string };
  /**
   * Made by Quick character: the seed and what the player fixed, so the same suggestion can be
   * made again and "reroll" keeps the fixed parts.
   */
  quick?: { seed: number; rev?: string; locked: string[]; options: { level: number; classKey?: string; speciesKey?: string; lineageKey?: string; backgroundKey?: string; subclassKey?: string; gold?: boolean; scores?: "standard" | "rolled" } };
  /** Every other choice a legal character makes (game-ready.ts `Choice.id` → values). */
  choices?: Record<string, string[]>;
  /**
   * The sheet's Personality & background text: the personal details typed on Review as labelled
   * lines (details.ts) and quick character mode's story seed. Written into the sheet's
   * description; when a sheet is edited the builder starts from the sheet's own text.
   */
  story?: string;
  /** Equipment bought with the starting gold (SRD item names and how many). */
  purchases?: { name: string; quantity: number }[];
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

/**
 * A class row as it was saved. A player's own subclass comes from a sheet, a draft or a character
 * file, so it is read as a name and a text within their limits, and dropped when it is neither.
 */
function savedClass(c: BuildClass): BuildClass {
  if (!("own" in c)) return c;
  const { own, ...rest } = c as BuildClass & { own?: unknown };
  if (!own || typeof own !== "object") return rest;
  const { name, text } = own as { name?: unknown; text?: unknown };
  return {
    ...rest,
    own: {
      name: (typeof name === "string" ? name : "").slice(0, OWN_SUBCLASS_NAME_MAX),
      text: (typeof text === "string" ? text : "").slice(0, OWN_SUBCLASS_TEXT_MAX),
    },
  };
}

/** Read any saved build (v1 or v2) as the current shape. */
export function upgradeBuild(build: CharacterBuild | BuildV1): CharacterBuild {
  if (build.v === 2) return { ...blankBuild(), ...build, ...(Array.isArray(build.classes) ? { classes: build.classes.map(savedClass) } : {}) };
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
/** SRD 5.1 (2014): cantrips known, and spells known for the classes that learn a fixed number. */
const SPELL_COUNTS_2014: Record<string, { cantrips: number[]; known?: number[]; prepared?: "full" | "half" }> = {
  Bard: { cantrips: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4], known: [4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 15, 16, 18, 19, 19, 20, 22, 22, 22] },
  Cleric: { cantrips: [3, 3, 3, 4, 4, 4, 4, 4, 4, 5], prepared: "full" },
  Druid: { cantrips: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4], prepared: "full" },
  Paladin: { cantrips: [0], prepared: "half" },
  Ranger: { cantrips: [0], known: [0, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11] },
  Sorcerer: { cantrips: [4, 4, 4, 5, 5, 5, 5, 5, 5, 6], known: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 13, 13, 14, 14, 15, 15, 15, 15] },
  Warlock: { cantrips: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4], known: [2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15] },
  Wizard: { cantrips: [3, 3, 3, 4, 4, 4, 4, 4, 4, 5], prepared: "full" },
};
const at = (list: number[], level: number) => list[Math.min(list.length, Math.max(1, level)) - 1] ?? 0;
/**
 * How many cantrips and prepared (or known) spells a class has at a class level, and its highest
 * spell level. `counted` is false for a class with no table (a third-party or campaign class):
 * the builder then lists its spells without counting them. 2014 prepared casters prepare their
 * level (half of it for Paladins) plus the casting modifier, at least one.
 */
export function spellAllowance(cls: ClassRules, level: number, castingModifier = 0) {
  const half2014 = cls.rules === "2014" && cls.caster === "HALF";
  const maxLevel =
    cls.caster === "FULL"
      ? Math.min(9, Math.ceil(level / 2))
      : cls.caster === "HALF"
        ? half2014
          ? level < 2
            ? 0
            : Math.min(5, Math.ceil(level / 4))
          : Math.min(5, Math.ceil(level / 4))
        : cls.caster === "PACT"
          ? pactSlots(level).level
          : 0;
  if (cls.rules === "2014" && !cls.book) {
    const t = SPELL_COUNTS_2014[cls.name];
    if (t) {
      const prepared = t.known
        ? at(t.known, level)
        : t.prepared === "half"
          ? level < 2
            ? 0
            : Math.max(1, Math.floor(level / 2) + castingModifier)
          : Math.max(1, level + castingModifier);
      return { cantrips: at(t.cantrips, level), prepared, maxLevel, counted: true };
    }
  }
  const counts = cls.rules === "2024" && !cls.book ? SPELL_COUNTS[cls.name] : undefined;
  return counts
    ? { cantrips: at(counts.cantrips, level), prepared: at(counts.prepared, level), maxLevel, counted: true }
    : { cantrips: 0, prepared: 0, maxLevel, counted: false };
}
/**
 * Spell slots for a set of classes. A character with the Spellcasting feature from one class
 * follows that class's own table, whatever else it has levels in; with it from more than one,
 * the shared table: every full caster level, and half of each Paladin's or Ranger's, rounded
 * down in the 2014 rules and up in the 2024 rules (2014 PHB p. 164; 2024 Free Rules,
 * "Multiclassing"). A 2014 Paladin or Ranger has the feature from level 2.
 */
export function spellSlots(classes: { cls: ClassRules; levels: number }[]) {
  const casts = (c: { cls: ClassRules; levels: number }) => c.cls.caster === "FULL" || (c.cls.caster === "HALF" && (c.cls.rules === "2024" || c.levels >= 2));
  const casters = classes.filter(casts);
  // A half caster's own table is the full-caster table at half its level, rounded up.
  const own = (c: { cls: ClassRules; levels: number }) => (c.cls.caster === "FULL" ? c.levels : Math.ceil(c.levels / 2));
  const shared = (c: { cls: ClassRules; levels: number }) => (c.cls.caster === "FULL" ? c.levels : c.cls.rules === "2024" ? Math.ceil(c.levels / 2) : Math.floor(c.levels / 2));
  const casterLevel = casters.length === 1 ? own(casters[0]!) : casters.reduce((n, c) => n + shared(c), 0);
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
  /**
   * The same features one by one: `head` is the name and where it comes from ("Rage (Barbarian
   * 1)."), `body` its text. The sheet's features box is fitted from these (play-sheet.ts), so a
   * long character is shortened feature by feature and never cut mid-sentence.
   */
  featureParts: { head: string; body: string }[];
  proficiencies: string;
  equipment: string;
};

export type BuildData = {
  classes: Map<string, ClassRules>;
  subclasses?: Map<string, SubclassRules>;
  feats?: Map<string, FeatRules>;
  spells?: Map<string, SpellRules>;
  species?: SpeciesRules;
  lineage?: SpeciesRules;
  /** The lineages or subraces the chosen species has (to know whether one must be chosen). */
  lineages?: SpeciesRules[];
  background?: BackgroundRules;
  /** SRD equipment, for the starting kit, purchases, armour and attacks. */
  items?: Map<string, ItemInfo>;
};

export type BuildResult = {
  /** Per casting class: how many cantrips and prepared/known spells it needs, and up to what level. */
  /** `book`: how many levelled spells the class keeps in a spellbook (Wizard), when it has one. */
  spellNeeds: { classKey: string; cantrips: number; prepared: number; maxLevel: number; counted: boolean; book?: number }[];
  /** Spells in a spellbook that are not prepared today. */
  bookOnly: SpellRules[];
  /** The ability the first casting class casts with; undefined for a character without spells. */
  spellAbility?: AbilityKey;
  /** Every casting class with its own ability, save DC and attack bonus. */
  casting: { classKey: string; className: string; ability: AbilityKey; dc: number; attack: number }[];
  sheet: BuiltSheet;
  scores: Record<AbilityKey, number>;
  level: number;
  slots: { level: number; max: number }[];
  pact: { count: number; level: number };
  spells: SpellRules[];
  feats: FeatRules[];
  /** Third-party document keys the build uses (credited on the sheet). */
  books: string[];
  warnings: string[];
  todo: string[];
  /**
   * Every `todo` line again, with the step and the field that settle it. The builder routes a
   * reminder by these ids, never by reading the English text (which may be reworded).
   */
  issues: BuildIssue[];
  /** Conflicts, things only a person can check, and advice: each with its rule and where to fix it. */
  findings: BuildFinding[];
  /** How the main numbers are made up, for "explain this number" in the summary. */
  explain: { ac: string; hp: string; speed: string; initiative: string; spells: string[]; scores: Record<AbilityKey, string> };
  /** Game-ready parts (game-ready.ts). */
  choices: Choice[];
  attacks: Attack[];
  resources: Resource[];
  /** The starting kit and purchases, with SRD weight and price where known. */
  items: { name: string; quantity: number; info?: ItemInfo; equipped: boolean }[];
  /** Coins left after purchases, in copper. */
  copper: number;
  /** Gold the kit gave before purchases, in copper, and what the purchases cost. */
  budget: { copper: number; spent: number };
  skills: string[];
  expertise: string[];
  saves: AbilityKey[];
  /** Spells granted by species, feats and subclasses, with where each comes from. */
  granted: GrantedSpell[];
  inspiration: boolean;
  /**
   * What each casting class may choose beyond its own list, by class key: spells a subclass adds
   * to the list (`expanded`, spell keys), and spells from other lists (`offList`: how many, and
   * from which classes; null is any).
   */
  spellLists: Record<string, SpellList>;
  /** What is added to a skill on top of the ability and proficiency (half proficiency, a Divine Order's bonus). */
  skillExtras: Record<string, number>;
  /** Chosen spells (keys) that a feature already always prepares: each is a pick that could go elsewhere. */
  alreadyPrepared: string[];
};
export type SpellList = { expanded: string[]; offList?: { count: number | null; lists: string[] | null; from: string } };
/** Whether a class may choose this spell: from its own list, one a subclass adds to it, or another list a feature opens. */
export function choosable(spell: SpellRules, cls: ClassRules, list?: SpellList): boolean {
  if (spell.classes.includes(cls.name) || list?.expanded.includes(spell.key)) return true;
  return !!list?.offList && (!list.offList.lists || spell.classes.some((c) => list.offList!.lists!.includes(c)));
}

/**
 * Whether the starting gold still covers a purchase. Every way of buying in the builder (the
 * list's Buy, an item's details, the basket's "one more") asks this one question.
 */
export const affordable = (budget: { copper: number; spent: number }, unitCopper: number, quantity = 1): boolean =>
  unitCopper * quantity <= budget.copper - budget.spent;

/**
 * Something Review reports about a finished-looking build, beyond a choice still to make.
 * - conflict: a rule is broken; the character is not legal as it stands.
 * - manual: the builder cannot check this itself; a person has to (the DM, or the book).
 * - advisory: legal, but unusual or a poor fit; never blocks anything.
 */
export type FindingKind = "conflict" | "manual" | "advisory";
export type BuildFinding = {
  kind: FindingKind;
  text: string;
  /** The rule behind it, in a sentence. */
  rule: string;
  step: IssueStep;
  field: string;
};

/** A DM's recorded decision to allow a conflict at their table. The finding itself stays listed. */
export type BuildException = { finding: string; reason: string; by: string; at: string };

/**
 * Where a build stands. The order is strict: a choice still to make is a Draft whatever else is
 * true; a broken rule is a Rules conflict unless a DM exception covers every one; anything the
 * builder could not check keeps it at Manual review; only a build with none of these is Rules
 * checked. A DM exception never turns an unchecked rule into a checked one.
 */
export type BuildStatus = "draft" | "conflict" | "manual" | "exception" | "checked";
export const STATUS_LABEL: Record<BuildStatus, string> = {
  draft: "Draft",
  conflict: "Rules conflict",
  manual: "Manual review",
  exception: "DM exception",
  checked: "Rules checked",
};
export function buildStatus(result: Pick<BuildResult, "issues" | "findings">, exceptions: BuildException[] = []): { status: BuildStatus; waived: BuildFinding[]; conflicts: BuildFinding[]; manual: BuildFinding[]; advisory: BuildFinding[] } {
  const allowed = new Set(exceptions.map((e) => e.finding));
  const all = result.findings.filter((f) => f.kind === "conflict");
  const waived = all.filter((f) => allowed.has(f.text));
  const conflicts = all.filter((f) => !allowed.has(f.text));
  const manual = result.findings.filter((f) => f.kind === "manual");
  const advisory = result.findings.filter((f) => f.kind === "advisory");
  const status: BuildStatus = result.issues.length ? "draft" : conflicts.length ? "conflict" : manual.length ? "manual" : waived.length ? "exception" : "checked";
  return { status, waived, conflicts, manual, advisory };
}

/**
 * The abilities a core class needs at 13 to multiclass into or out of it (2014 PHB p. 163; the
 * 2024 rules use each class's primary abilities, which are the same). The bundled 2014 records
 * carry no primary ability, so the check never ran for them.
 */
export const CORE_MULTICLASS: Record<string, { any: boolean; abilities: AbilityKey[] }> = {
  Barbarian: { any: false, abilities: ["str"] },
  Bard: { any: false, abilities: ["cha"] },
  Cleric: { any: false, abilities: ["wis"] },
  Druid: { any: false, abilities: ["wis"] },
  Fighter: { any: true, abilities: ["str", "dex"] },
  Monk: { any: false, abilities: ["dex", "wis"] },
  Paladin: { any: false, abilities: ["str", "cha"] },
  Ranger: { any: false, abilities: ["dex", "wis"] },
  Rogue: { any: false, abilities: ["dex"] },
  Sorcerer: { any: false, abilities: ["cha"] },
  Warlock: { any: false, abilities: ["cha"] },
  Wizard: { any: false, abilities: ["int"] },
};

/** The six totals of rolled scores (4d6, lowest dropped), or null when the dice aren't a valid record. */
export function rolledTotals(rolls: number[][] | undefined): number[] | null {
  if (!rolls || rolls.length !== 6) return null;
  const totals: number[] = [];
  for (const dice of rolls) {
    if (dice.length !== 4 || dice.some((d) => !Number.isInteger(d) || d < 1 || d > 6)) return null;
    const sorted = [...dice].sort((a, b) => a - b);
    totals.push(sorted[1]! + sorted[2]! + sorted[3]!);
  }
  return totals;
}

/** The builder step a reminder belongs to. */
export type IssueStep = "review" | "species" | "class" | "background" | "scores" | "choices" | "improvements" | "hp" | "spells" | "equipment";
/** A "still to choose" line: `field` names the control (`data-field` in the builder) that settles it. */
export type BuildIssue = { text: string; step: IssueStep; field: string };

/**
 * Levelled spells in a core Wizard's spellbook: six at level 1 and two more for each Wizard
 * level after it (2014 PHB p. 107; SRD 5.2.1 p. 78). Copied spells are the player's to add on
 * the sheet. 0 for every other class.
 */
export const spellbookSize = (cls: ClassRules, levels: number): number => (cls.name === "Wizard" && !cls.book && levels >= 1 ? 6 + 2 * (levels - 1) : 0);

/**
 * Speed a class adds. Unarmored Movement (Monk, no armor or shield): +10 ft at level 2, +15 at 6,
 * +20 at 10, +25 at 14, +30 at 18. Fast Movement (Barbarian, no heavy armor): +10 ft at level 5.
 * The same in the 2014 and 2024 rules; the larger of the two applies, they are not added.
 */
export function classSpeedBonus(o: { monkLevel: number; barbarianLevel: number; armor?: string; shield: boolean }): number {
  const monk = o.monkLevel >= 2 && !o.armor && !o.shield ? (o.monkLevel >= 18 ? 30 : o.monkLevel >= 14 ? 25 : o.monkLevel >= 10 ? 20 : o.monkLevel >= 6 ? 15 : 10) : 0;
  const barbarian = o.barbarianLevel >= 5 && o.armor !== "heavy" ? 10 : 0;
  return Math.max(monk, barbarian);
}

/** The ability each SRD class casts with (Open5e doesn't say; primary ability otherwise). */
const CASTING_ABILITY: Record<string, AbilityKey> = { Bard: "cha", Cleric: "wis", Druid: "wis", Paladin: "cha", Ranger: "wis", Sorcerer: "cha", Warlock: "cha", Wizard: "int" };
export const castingAbility = (cls: ClassRules): AbilityKey | undefined => (cls.caster === "NONE" ? undefined : (CASTING_ABILITY[cls.name] ?? cls.primaryAbilities.abilities[0]));

const abilityName = (k: AbilityKey) => ABILITIES.find((a) => a.key === k)!.name;

export function buildSheet(build: CharacterBuild, data: BuildData): BuildResult {
  const { species, background, lineage } = data;
  const warnings: string[] = [],
    todo: string[] = [],
    issues: BuildIssue[] = [];
  const findings: BuildFinding[] = [];
  /** A broken rule (also listed under Check these, as before) with the rule behind it. */
  const conflict = (text: string, step: IssueStep, field: string, rule: string) => {
    warnings.push(text);
    findings.push({ kind: "conflict", text, rule, step, field });
  };
  /** Legal but worth a look: listed under Check these, never a conflict. */
  const advise = (text: string, step: IssueStep, field: string, rule: string) => {
    warnings.push(text);
    findings.push({ kind: "advisory", text, rule, step, field });
  };
  /** Something only a person can check. Not a warning: it limits the claim, not the character. */
  const manual = (text: string, step: IssueStep, field: string, rule: string) => findings.push({ kind: "manual", text, rule, step, field });
  /** A missing decision: the line the player reads, and where it is settled. */
  const need = (text: string, step: IssueStep, field: string) => {
    todo.push(text);
    issues.push({ text, step, field });
  };
  const level = totalLevel(build);
  const entries = build.classes.filter((c) => c.key).map((c) => ({ ...c, cls: data.classes.get(c.key) }));
  const first = entries[0]?.cls;
  if (!build.name.trim()) need("Name the character.", "review", "name");
  if (!species) need("Choose a species.", "species", "species");
  if (!first) need("Choose a class.", "class", "class");
  if (!background) need("Choose a background.", "background", "background");
  if (level > 20) conflict(`${level} levels in all: the rules stop at 20.`, "class", "class", 'A character has at most 20 levels across all classes.');
  const seen = new Set<string>();
  for (const e of entries) {
    if (seen.has(e.key)) conflict(`${e.cls?.name ?? "A class"} is listed twice; give it one row.`, "class", `class:${e.key}`, "Levels in one class are counted together.");
    seen.add(e.key);
    if (e.levels < 1) need(`Give ${e.cls?.name ?? "each class"} at least one level.`, "class", `class:${e.key}`);
  }
  // Ability scores: base, the background's bonuses (2024) or the species' own (2014), then
  // improvements and feats.
  // Under the 2024 rules the increases always come with the background. One from an older book
  // lists no abilities: then any may be raised, +2 and +1 or +1 three times (Free Rules,
  // "Backgrounds and Species from Older Books"), and a species' own increases are left out.
  const backgroundBonuses = build.edition === "2024" && !!background;
  const anyAbility = backgroundBonuses && !background!.abilities.length;
  const choice = build.edition === "2024" ? null : (lineage?.bonusChoice ?? species?.bonusChoice ?? null);
  const bonusTotal = Object.values(build.bonuses).reduce((a, b) => a + (b ?? 0), 0);
  if (backgroundBonuses) {
    if (bonusTotal !== 3) need("Spend the background's ability bonuses (+2 and +1, or +1 three times).", "scores", "bonuses");
    for (const [k, v] of Object.entries(build.bonuses) as [AbilityKey, number][])
      if (v && background && !anyAbility && !background.abilities.includes(k)) conflict(`${background.name} doesn't list ${abilityName(k)} for its bonus.`, "scores", "bonuses", 'Under the 2024 rules a background raises only the three abilities it lists: +2 and +1, or +1 to all three.');
    if (Object.values(build.bonuses).some((v) => (v ?? 0) > 2)) conflict("A background bonus is +2 at most.", "scores", "bonuses", 'Under the 2024 rules a background raises only the three abilities it lists: +2 and +1, or +1 to all three.');
  } else if (choice) {
    if (bonusTotal !== choice.count * choice.amount) need(`Choose ${choice.count} ability score${choice.count > 1 ? "s" : ""} for +${choice.amount} (${(lineage ?? species)!.name}).`, "species", "species-bonuses");
    if (Object.values(build.bonuses).some((v) => (v ?? 0) > choice.amount)) conflict(`Each chosen ability gets +${choice.amount}.`, "species", "species-bonuses", 'Under the 2014 rules the species sets which abilities rise and by how much.');
    // "Two other ability scores of your choice": not one the species already raises.
    for (const [k, v] of Object.entries(build.bonuses) as [AbilityKey, number][])
      if (v && ((species?.bonuses[k] ?? 0) || (lineage?.bonuses[k] ?? 0))) conflict(`${abilityName(k)} already rises with ${(lineage ?? species)!.name}; choose another ability.`, "species", "species-bonuses", 'Under the 2014 rules the species sets which abilities rise and by how much.');
  } else if (bonusTotal) conflict("These ability bonuses aren't offered by this species or background.", "scores", "bonuses", "Ability bonuses at creation come from the background (2024) or the species (2014).");
  // A species whose own book divides it into lineages or subraces is one of them (2014 PHB:
  // "Choose one of these subraces" for dwarves, elves, gnomes and halflings).
  if (species && !lineage && data.lineages?.some((l) => l.bookKey === species.bookKey)) need(`Choose a lineage or subrace (${species.name}).`, "species", "lineage");
  if (species && lineage && lineage.parent !== species.key) conflict(`${lineage.name} is a lineage of another species.`, "species", "species", "A lineage belongs to one species.");
  if (build.scores.method === "point-buy") {
    const spent = pointBuySpent(build.scores.base);
    if (!Number.isFinite(spent)) conflict("Point buy scores run from 8 to 15.", "scores", "scores", 'Point buy spends 27 points on scores from 8 to 15.');
    else if (spent > POINT_BUDGET) conflict(`Point buy: ${spent} of ${POINT_BUDGET} points spent.`, "scores", "scores", 'Point buy spends 27 points on scores from 8 to 15.');
    else if (spent < POINT_BUDGET) need(`Point buy: ${spent} of ${POINT_BUDGET} points spent.`, "scores", "scores");
  }
  if (build.scores.method === "standard") {
    const sorted = ABILITIES.map((a) => build.scores.base[a.key]).sort((a, b) => b - a);
    if (sorted.join() !== [...STANDARD_ARRAY].join()) need("Assign the standard array (15, 14, 13, 12, 10, 8), each once.", "scores", "scores");
  }
  const ownIncreases = (k: AbilityKey) => (species?.bonuses[k] ?? 0) + (lineage?.bonuses[k] ?? 0);
  const fixed = (k: AbilityKey) => (build.edition === "2024" ? 0 : ownIncreases(k));
  if (build.edition === "2024" && species) {
    const left = ABILITIES.filter((a) => ownIncreases(a.key)).map((a) => `${signed(ownIncreases(a.key))} ${a.name}`);
    const picked = lineage?.bonusChoice ?? species.bonusChoice;
    if (left.length || picked)
      advise(
        `${(lineage ?? species).name}'s own ability increases are left out${left.length ? ` (${left.join(", ")})` : ""}: with the 2024 rules they come from the background.`,
        "species",
        "species",
        "With the 2024 rules a species from an older book gives no ability score increases; the background gives them.",
      );
  }
  const scores = Object.fromEntries(ABILITIES.map((a) => [a.key, build.scores.base[a.key] + fixed(a.key) + (build.bonuses[a.key] ?? 0)])) as Record<AbilityKey, number>;
  // Multiclassing: judged once the improvements are in (below), against both sets of scores.
  const scoresAtCreation = { ...scores };
  // Where each score comes from, for "explain this number".
  const scoreParts = Object.fromEntries(
    ABILITIES.map((a) => [
      a.key,
      [
        `${build.scores.base[a.key]} base`,
        fixed(a.key) ? `${signed(fixed(a.key))} ${(lineage?.bonuses[a.key] ? lineage : species)?.name ?? "species"}` : "",
        build.bonuses[a.key] ? `${signed(build.bonuses[a.key]!)} ${build.edition === "2024" ? (background?.name ?? "background") : ((lineage ?? species)?.name ?? "species")}` : "",
      ].filter(Boolean),
    ]),
  ) as Record<AbilityKey, string[]>;
  const slots = improvementSlots(build, data.classes);
  const feats: FeatRules[] = [];
  const taken: { feat: FeatRules; slot: (typeof slots)[number] }[] = [];
  for (const s of slots) {
    const choice = build.improvements.find((i) => i.slot === s.slot);
    const label = `${s.cls.name} ${s.level} (${s.epic ? "Epic Boon" : "Ability Score Improvement"})`;
    if (!choice) {
      need(`Choose ${label}.`, "improvements", `improvement:${s.slot}`);
      continue;
    }
    if (choice.kind === "asi" && !s.epic) {
      const total = Object.values(choice.asi ?? {}).reduce((a, b) => a + (b ?? 0), 0);
      if (total !== 2) need(`${label}: +2 to one ability or +1 to two.`, "improvements", `improvement:${s.slot}`);
      for (const [k, v] of Object.entries(choice.asi ?? {}) as [AbilityKey, number][]) {
        scores[k] += v ?? 0;
        if (v) scoreParts[k].push(`${signed(v)} ${s.cls.name} ${s.level}`);
      }
    } else {
      const feat = choice.feat ? data.feats?.get(choice.feat) : undefined;
      if (!feat) {
        need(`${label}: choose a feat.`, "improvements", `improvement:${s.slot}`);
        continue;
      }
      if (s.epic && feat.type !== "Epic Boon") conflict(`${feat.name} isn't an Epic Boon.`, "improvements", `improvement:${s.slot}`, 'A feat must match its slot (an Epic Boon only at level 19), and most can be taken once.');
      if (!s.epic && feat.type === "Epic Boon") conflict(`${feat.name} is an Epic Boon (level 19).`, "improvements", `improvement:${s.slot}`, 'A feat must match its slot (an Epic Boon only at level 19), and most can be taken once.');
      if (!feat.repeatable && feats.some((f) => f.key === feat.key)) conflict(`${feat.name} is taken twice.`, "improvements", `improvement:${s.slot}`, 'A feat must match its slot (an Epic Boon only at level 19), and most can be taken once.');
      feats.push(feat);
      taken.push({ feat, slot: s });
      if (feat.abilityChoice.length) {
        const k = choice.featAbility && feat.abilityChoice.includes(choice.featAbility) ? choice.featAbility : feat.abilityChoice.length === 1 ? feat.abilityChoice[0] : undefined;
        if (k) {
          scores[k] += 1;
          scoreParts[k].push(`+1 ${feat.name}`);
        } else need(`${label}: choose the ability ${feat.name} raises.`, "improvements", `improvement:${s.slot}`);
      }
    }
  }
  // Feat prerequisites, clause by clause. What the builder can read it checks; a clause it
  // can't read goes to a person rather than passing unseen.
  for (const { feat, slot } of taken) {
    if (!feat.prerequisite.trim()) continue;
    const where = [`improvement:${slot.slot}`, "A feat can be taken only by a character who meets its prerequisite."] as const;
    let unknown = false;
    for (const clause of feat.prerequisite.split(/,\s*/)) {
      const lv = /^Level (\d+)\+$/i.exec(clause);
      const ab = /^((?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)(?:\s+or\s+(?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma))*)\s+(\d+)(?:\+| or higher)$/i.exec(clause);
      if (lv) {
        // The slot's class level is the least the character level can be when the feat is taken.
        if (slot.level < Number(lv[1])) {
          if (entries.length > 1) unknown = true;
          else conflict(`${feat.name} needs character level ${lv[1]}; it is taken at level ${slot.level}.`, "improvements", ...where);
        }
      } else if (ab) {
        const keys = ab[1]!.split(/\s+or\s+/i).map((n) => abilityByName(n)).filter((k): k is AbilityKey => !!k);
        if (!keys.some((k) => scores[k] >= Number(ab[2]))) conflict(`${feat.name} needs ${ab[1]} ${ab[2]} or higher.`, "improvements", ...where);
      } else if (/^Fighting Style Feature$/i.test(clause)) {
        if (!entries.some((e) => e.cls?.allFeatures.some((f) => f.level <= e.levels && /^Fighting Style$/i.test(f.name)))) conflict(`${feat.name} needs the Fighting Style feature.`, "improvements", ...where);
      } else if (/^Spellcasting Feature$/i.test(clause)) {
        if (!entries.some((e) => e.cls && (e.cls.caster === "FULL" || e.cls.caster === "HALF") && spellAllowance(e.cls, e.levels, 0).maxLevel > 0)) conflict(`${feat.name} needs the Spellcasting feature.`, "improvements", ...where);
      } else unknown = true;
    }
    if (unknown) manual(`${feat.name} has a prerequisite the builder can't check for this character: ${feat.prerequisite}.`, "improvements", ...where);
  }
  // Multiclassing needs 13 in the listed abilities of every class involved, at the time the
  // second class is entered. The build doesn't record the order levels were taken in, so: scores
  // that fall short even now are a conflict; scores that only reach 13 through a later
  // improvement can't be judged here and go to a person.
  if (entries.length > 1)
    for (const e of entries) {
      const p = e.cls && !e.cls.book ? (CORE_MULTICLASS[e.cls.name] ?? e.cls.primaryAbilities) : e.cls?.primaryAbilities;
      if (!e.cls || !p?.abilities.length) continue;
      const met = (set: Record<AbilityKey, number>) => (p.any ? p.abilities.some((k) => set[k] >= 13) : p.abilities.every((k) => set[k] >= 13));
      const needs = `${p.abilities.map(abilityName).join(p.any ? " or " : " and ")} 13`;
      const rule = "To multiclass you need 13 in the listed abilities of the class you leave and of the class you enter.";
      if (!met(scores)) conflict(`Multiclassing into or out of ${e.cls.name} needs ${needs}.`, "class", `class:${e.key}`, rule);
      else if (!met(scoresAtCreation)) manual(`${e.cls.name} needs ${needs} when the second class is taken: these scores reach it only with a later improvement, so check the level it was met.`, "class", `class:${e.key}`, rule);
    }
  // Level 20 features that raise two scores by 4 and their limit with them: Primal Champion
  // (2014 PHB p. 49: to 24; SRD 5.2.1 p. 30: to 25) and Body and Mind (SRD 5.2.1 p. 52: to 25).
  const raised: Partial<Record<AbilityKey, number>> = {};
  for (const e of entries)
    for (const f of e.cls && !e.cls.book ? e.cls.allFeatures : []) {
      const top = f.level <= e.levels ? CAPSTONES[f.name] : undefined;
      if (!top) continue;
      for (const k of top.keys) {
        const limit = top.limit[e.cls!.rules];
        const gain = Math.max(0, Math.min(limit, scores[k] + 4) - scores[k]);
        scores[k] += gain;
        raised[k] = Math.max(raised[k] ?? 0, limit);
        if (gain) scoreParts[k].push(`${signed(gain)} ${f.name}`);
      }
    }
  // 20 is the usual ceiling; an Epic Boon raises it to 30.
  const ceiling = feats.some((f) => f.type === "Epic Boon") ? 30 : 20;
  for (const a of ABILITIES) {
    const top = Math.max(ceiling, raised[a.key] ?? 0);
    if (scores[a.key] > top) conflict(`${a.name} ${scores[a.key]} is over ${top}.`, "scores", "scores", 'An ability score stops at 20 unless a feature raises the limit.');
  }
  const mod = (k: AbilityKey) => modifier(scores[k]);
  const prof = proficiencyBonus(level);
  // Skills: the background's two and the starting class's chosen ones.
  const skillSet = new Set([...(background?.skills ?? []), ...build.classSkills]);
  if (first) {
    if (build.classSkills.length !== first.skills.count) need(`Choose ${first.skills.count} class skills (${build.classSkills.length} chosen).`, "class", "class-skills");
    for (const s of build.classSkills) if (!first.skills.from.includes(s)) conflict(`${s} isn't on the ${first.name} skill list.`, "class", "class-skills", "Class skills come from the class's list, and a skill already given by the background is replaced by another.");
    for (const s of build.classSkills) if (background?.skills.includes(s)) conflict(`${s} comes from the background already; pick another.`, "class", "class-skills", "Class skills come from the class's list, and a skill already given by the background is replaced by another.");
  }
  // Subclasses.
  const subclassOf = new Map<string, SubclassRules>();
  for (const e of entries) {
    if (!e.cls?.subclassLevel || e.levels < e.cls.subclassLevel) continue;
    if (e.own) {
      // The player's own subclass: named and written by them, kept as they wrote it.
      const sub = ownSubclassRules(e.cls, e.own);
      if (!sub.name) need(`Name your own ${e.cls.name} subclass.`, "class", `subclass:${e.key}`);
      else {
        if (!sub.features[0]?.desc) need(`Write what ${sub.name} gives.`, "class", `subclass:${e.key}`);
        manual(`${sub.name} is the player's own ${e.cls.name} subclass: the builder can't check it.`, "class", `subclass:${e.key}`, "The DM decides whether a subclass from outside the rules is allowed.");
        subclassOf.set(e.key, sub);
      }
      continue;
    }
    const sub = e.subclass ? data.subclasses?.get(e.subclass) : undefined;
    if (!sub) need(`Choose a ${e.cls.name} subclass.`, "class", `subclass:${e.key}`);
    else {
      if (sub.classKey !== e.cls.key) conflict(`${sub.name} belongs to another class.`, "class", `subclass:${e.key}`, 'A subclass belongs to one class.');
      if (sub.writtenFor)
        manual(
          `${sub.name} was written for the ${sub.writtenFor} rules' ${e.cls.name}. Here it is taken at level ${e.cls.subclassLevel}, with everything it gives before then; where it repeats something this ${e.cls.name} already has, the DM decides.`,
          "class",
          `subclass:${e.key}`,
          "A subclass written for the older rules gives its level 1 and 2 features when the class chooses its subclass.",
        );
      subclassOf.set(e.key, sub);
    }
  }
  // Everything else a legal character decides (game-ready.ts): languages, tools, origin feat,
  // species and class options, always-prepared spells, resources.
  const ready = readiness({
    build,
    entries: entries.filter((e) => e.cls).map((e) => ({ key: e.key, levels: e.levels, cls: e.cls!, sub: subclassOf.get(e.key) })),
    species,
    lineage,
    background,
    feats: data.feats,
    spells: data.spells,
    items: data.items,
    scores,
    skills: skillSet,
    level,
  });
  for (const i of ready.issues) need(i.text, i.field.startsWith("choice:kit") || /^Starting equipment/.test(i.text) ? "equipment" : i.field.startsWith("spells:") ? "spells" : "choices", i.field);
  // Anything readiness listed without an id still shows, under Options.
  for (const t of ready.todo) if (!todo.includes(t)) need(t, "choices", "choices");
  // Options picked that the rules don't offer here (game-ready.ts raises only these).
  for (const w of ready.warnings) conflict(w, "choices", "choices", "An option must be one the feature offers, and no more of them than it allows.");
  for (const c of ready.conflicts) conflict(c.text, "choices", c.field, c.rule);
  for (const s of ready.skills) skillSet.add(s);
  const expertise = new Set(ready.expertise.filter((s) => skillSet.has(s)));
  // Starting equipment: the first class's kit (2024: option A/B/C; 2014: its lines, or its
  // starting wealth) and the background's, then anything bought with the gold.
  const classOptions = first ? equipmentOptions(first.equipment) : {};
  const classKit = first ? (classOptions[build.classEquipment] ?? "") : "";
  const backgroundKit = background ? (equipmentOptions(background.equipment)[build.backgroundEquipment] ?? (build.edition === "2014" ? background.equipment : "")) : "";
  const kitLines: { name: string; quantity: number }[] = [];
  let kitCopper = 0;
  const readKit = (text: string) => {
    for (const raw of text.split(/[;,]|\band\b/)) {
      const part = raw.trim().replace(/^(?:a pouch containing|containing)\s+/i, "");
      if (!part) continue;
      const coins = /^(\d+)\s*(gp|sp|cp)$/i.exec(part);
      if (coins) {
        kitCopper += Number(coins[1]) * (coins[2]!.toLowerCase() === "gp" ? 100 : coins[2]!.toLowerCase() === "sp" ? 10 : 1);
        continue;
      }
      const counted = /^(\d+)\s+(.+)$/.exec(unsplit(part));
      kitLines.push(counted ? { name: counted[2]!.slice(0, 120), quantity: Number(counted[1]) } : { name: unsplit(part).slice(0, 120), quantity: 1 });
    }
  };
  let kitChoices: Choice[] = [];
  if (first?.equipmentText) {
    if (build.classEquipment === "GOLD") kitCopper += (STARTING_WEALTH_2014[first.name] ?? 100) * 100;
    else {
      const k = kit2014(first.equipmentText, data.items, build, first.name);
      kitChoices = k.choices;
      for (const i of k.issues) need(i.text, "equipment", i.field);
      kitLines.push(...k.items);
    }
  } else readKit(classKit);
  readKit(backgroundKit);
  // A Wizard has the class spellbook whatever was done with the starting gold.
  if (entries.some((e) => e.cls && spellbookSize(e.cls, e.levels)) && !kitLines.some((l) => /spellbook/i.test(l.name))) kitLines.push({ name: "Spellbook", quantity: 1 });
  const purchases = (build.purchases ?? []).filter((p) => p.quantity > 0);
  let spent = 0;
  for (const p of purchases) {
    const info = findItem(data.items, p.name);
    if (!info) {
      manual(`${p.name} isn't in the equipment list, so its price and weight are not checked.`, "equipment", "equipment", "Starting purchases are priced from the rules' equipment lists.");
      warnings.push(`${p.name} isn't in the equipment list.`);
      continue;
    }
    spent += info.copper * p.quantity;
    kitLines.push({ name: info.name, quantity: p.quantity });
  }
  if (spent > kitCopper) conflict(`The purchases cost ${spent / 100} gp; the starting gold is ${kitCopper / 100} gp.`, "equipment", "equipment", 'Starting gold buys starting equipment; it cannot be overspent.');
  // "Musical Instrument of your choice" / "Artisan's Tools or Musical Instrument chosen …": the
  // tool chosen for the proficiency; first letters capitalised for the sheet.
  const instrument = (build.choices?.["monk:tool"] ?? build.choices?.["bard:instruments"] ?? [])[0];
  // "Gaming Set (same as above)": the kind chosen for the background's tool proficiency.
  const bgTool = (build.choices?.["bg:tool"] ?? [])[0];
  const items = kitLines.map((l) => {
    const name =
      instrument && /(musical instrument|artisan's tools).*(choice|chosen)/i.test(l.name)
        ? instrument
        : bgTool && /\(same as above\)/i.test(l.name)
          ? bgTool
          : l.name.charAt(0).toUpperCase() + l.name.slice(1);
    return lotAware({ ...l, name, info: findItem(data.items, name) });
  });
  const has = (name: string) => entries.some((e) => e.cls && new RegExp(name, "i").test(e.cls.name));
  const coreLevel = (name: string) => entries.find((e) => e.cls?.name === name && !e.cls.book)?.levels ?? 0;
  // Armour class from the armour and shield actually carried (with the training to use them).
  const armorText = [first?.armor ?? "", ...entries.slice(1).map(() => "")].join(" ");
  const worn = armorClass({ items: items.map((i) => i.info), scores, armorText, extraTraining: ready.armorTraining, unarmored: [...new Set([...ready.unarmored, ...(has("barbarian") ? (["barbarian"] as const) : []), ...(has("monk") ? (["monk"] as const) : [])])], styles: ready.styles });
  // Armor carried without the training or the Strength for it: allowed, and worth knowing.
  for (const w of worn.warnings) advise(w, "equipment", "equipment", "Anyone may carry armor; wearing it well takes the training, and heavy armor a Strength score.");
  const ac = worn.ac;
  // Hit points: the first class's die in full at level 1, then the average (or the rolls), plus Con each level.
  let hp = 0;
  const hpParts: string[] = [];
  if (first) {
    hp = first.hitDie;
    let rolled = 0;
    // A level never adds less than 1 hit point, however low the roll and the Constitution
    // modifier (2014 PHB p. 15, "minimum of 1"); what that floor adds is counted apart.
    let floored = 0;
    for (const e of entries)
      for (let l = e === entries[0] ? 2 : 1; l <= e.levels; l++) {
        const die = e.cls?.hitDie ?? 8;
        const roll = build.hp.method === "rolled" ? build.hp.rolls[rolled] : undefined;
        if (build.hp.method === "rolled" && (roll === undefined || roll < 1 || roll > die)) need(`Enter roll ${rolled + 1} (1 to ${die}).`, "hp", `hp:${rolled}`);
        const gained = build.hp.method === "rolled" && roll ? roll : die / 2 + 1;
        hp += gained;
        floored += Math.max(0, 1 - (gained + modifier(scores.con)));
        rolled++;
      }
    hpParts.push(`${first.hitDie} (the whole d${first.hitDie} at level 1)`);
    if (level > 1) hpParts.push(`${hp - first.hitDie} (${build.hp.method === "rolled" ? "rolled" : "the average of each Hit Die"} for ${level - 1} more level${level > 2 ? "s" : ""})`);
    hp += mod("con") * level;
    if (mod("con")) hpParts.push(`${signed(mod("con") * level)} (Constitution ${signed(mod("con"))} × ${level} level${level > 1 ? "s" : ""})`);
    if (species?.traits.some((t) => /dwarven toughness/i.test(t.name)) || lineage?.traits.some((t) => /dwarven toughness/i.test(t.name))) {
      hp += level;
      hpParts.push(`+${level} (Dwarven Toughness)`);
    }
    if (floored) {
      hp += floored;
      hpParts.push(`+${floored} (a level adds at least 1 hit point)`);
    }
    for (const b of ready.hitPoints) {
      hp += b.bonus;
      hpParts.push(`+${b.bonus} (${b.from})`);
    }
    if (build.hp.method === "rolled" && level > 1) manual("Hit points were rolled and typed in: the builder can't confirm the dice.", "hp", "hp", "Rolled hit points are rolled in front of the table, or as the DM allows.");
  }
  // Scores the builder rolled itself are evidence: the six totals, each used once.
  const rolledHere = build.scores.method === "rolled" && rolledTotals(build.scores.rolls);
  if (rolledHere) {
    const have = ABILITIES.map((a) => build.scores.base[a.key]).sort((a, b) => b - a);
    if (have.join() !== [...rolledHere].sort((a, b) => b - a).join()) conflict("The ability scores aren't the six rolled totals, each used once.", "scores", "scores", "Rolled scores are assigned one to each ability.");
  } else if (build.scores.method === "manual" || build.scores.method === "rolled")
    manual("Ability scores were rolled or entered by hand: the builder can't confirm how they were made.", "scores", "scores", "The DM decides which ways of generating ability scores the table allows.");
  // Spells: each casting class's choices, counted against its allowance.
  const spells: SpellRules[] = [];
  const spellLists: BuildResult["spellLists"] = {};
  const chosenBy = new Map<string, string>();
  const spellNeeds: BuildResult["spellNeeds"] = [];
  const bookOnly: SpellRules[] = [];
  for (const e of entries) {
    if (!e.cls) continue;
    const cast = castingAbility(e.cls);
    const base = spellAllowance(e.cls, e.levels, cast ? modifier(scores[cast]) : 0);
    const allowed = { ...base, cantrips: base.cantrips + (ready.extraCantrips[e.key] ?? 0), prepared: base.prepared + (ready.extraPrepared[e.key] ?? 0) };
    const list: SpellList = { expanded: ready.expanded[e.key] ?? [], offList: ready.offList[e.key] };
    spellLists[e.key] = list;
    const ownList = (s: SpellRules) => s.classes.includes(e.cls!.name) || list.expanded.includes(s.key);
    const bookSize = spellbookSize(e.cls, e.levels);
    if (allowed.maxLevel || allowed.cantrips) spellNeeds.push({ classKey: e.key, ...allowed, ...(bookSize ? { book: bookSize } : {}) });
    const chosen = (build.spells[e.key] ?? []).map((k) => data.spells?.get(k)).filter((s): s is SpellRules => !!s);
    if (!allowed.maxLevel && !allowed.cantrips) {
      if (chosen.length) conflict(`${e.cls.name} has no spellcasting at level ${e.levels}.`, "spells", `spells:${e.key}`, 'A class prepares only its own spells, up to the level it can cast, and no more than its table allows.');
      continue;
    }
    const cantrips = chosen.filter((s) => s.level === 0).length,
      prepared = chosen.length - cantrips;
    if (!allowed.counted && (allowed.maxLevel || chosen.length))
      manual(`${e.cls.name} has no spell table here: count its cantrips and spells against its own book.`, "spells", `spells:${e.key}`, "A class knows or prepares as many spells as its own table gives.");
    if (allowed.counted) {
      if (cantrips > allowed.cantrips) conflict(`${e.cls.name}: ${cantrips} of ${allowed.cantrips} cantrips.`, "spells", `spells:${e.key}`, 'A class prepares only its own spells, up to the level it can cast, and no more than its table allows.');
      else if (cantrips < allowed.cantrips) need(`${e.cls.name}: ${cantrips} of ${allowed.cantrips} cantrips.`, "spells", `spells:${e.key}`);
      if (prepared > allowed.prepared) conflict(`${e.cls.name}: ${prepared} of ${allowed.prepared} prepared spells.`, "spells", `spells:${e.key}`, 'A class prepares only its own spells, up to the level it can cast, and no more than its table allows.');
      else if (prepared < allowed.prepared) need(`${e.cls.name}: ${prepared} of ${allowed.prepared} prepared spells.`, "spells", `spells:${e.key}`);
    }
    // Spells from other lists: only where a feature opens them (a Bard's Magical Secrets), and
    // only as many as it gives.
    let borrowed = 0;
    for (const s of chosen) {
      if (!ownList(s)) {
        if (choosable(s, e.cls, list)) borrowed++;
        else conflict(`${s.name} isn't on the ${e.cls.name} spell list.`, "spells", `spells:${e.key}`, 'A class prepares only its own spells, up to the level it can cast, and no more than its table allows.');
      }
      chosenBy.set(s.key, e.key);
      if (s.level > allowed.maxLevel && s.level > 0) conflict(`${s.name} is level ${s.level}; ${e.cls.name} ${e.levels} casts up to level ${allowed.maxLevel}.`, "spells", `spells:${e.key}`, 'A class prepares only its own spells, up to the level it can cast, and no more than its table allows.');
      if (!spells.some((x) => x.key === s.key)) spells.push(s);
    }
    if (list.offList && list.offList.count !== null && borrowed > list.offList.count)
      conflict(`${e.cls.name}: ${borrowed} spells from other spell lists; ${list.offList.from} allows ${list.offList.count}.`, "spells", `spells:${e.key}`, 'A class prepares only its own spells, up to the level it can cast, and no more than its table allows.');
    if (bookSize) {
      // The book holds levelled spells only. An older build has no book yet: its prepared
      // spells stand in for it, and the rest of the book is still to choose.
      const written = build.spellbook?.[e.key];
      const book = (written ?? chosen.filter((s) => s.level > 0).map((s) => s.key)).map((k) => data.spells?.get(k)).filter((s): s is SpellRules => !!s && s.level > 0);
      if (book.length > bookSize) conflict(`${e.cls.name}: ${book.length} of ${bookSize} spells in the spellbook.`, "spells", `spells:${e.key}`, 'A Wizard prepares spells from the spellbook, which holds six level 1 spells at level 1 and two more for each level after.');
      else if (book.length < bookSize) need(`${e.cls.name}: ${book.length} of ${bookSize} spells in the spellbook.`, "spells", `spells:${e.key}`);
      for (const s of book) {
        if (!s.classes.includes(e.cls.name)) conflict(`${s.name} isn't on the ${e.cls.name} spell list.`, "spells", `spells:${e.key}`, 'A class prepares only its own spells, up to the level it can cast, and no more than its table allows.');
        else if (s.level > allowed.maxLevel) conflict(`${s.name} is level ${s.level}; ${e.cls.name} ${e.levels} casts up to level ${allowed.maxLevel}.`, "spells", `spells:${e.key}`, 'A class prepares only its own spells, up to the level it can cast, and no more than its table allows.');
        if (!chosen.some((c) => c.key === s.key) && !bookOnly.some((x) => x.key === s.key)) bookOnly.push(s);
      }
      if (written) for (const s of chosen) if (s.level > 0 && !book.some((b) => b.key === s.key)) conflict(`${s.name} is prepared but isn't in the spellbook.`, "spells", `spells:${e.key}`, 'A Wizard prepares spells from the spellbook, which holds six level 1 spells at level 1 and two more for each level after.');
    }
  }
  const granted = ready.spells.filter((g) => !spells.some((s) => s.key === g.spell.key));
  // A spell a feature always prepares needs none of the class's own picks: say so, don't block.
  const alreadyPrepared: string[] = [];
  for (const g of ready.spells)
    if (chosenBy.has(g.spell.key) && /always prepared|cantrip/.test(g.note)) {
      alreadyPrepared.push(g.spell.key);
      advise(`${g.spell.name} is always prepared (${g.note.split(" · ")[0]}): it doesn't need one of the spells you choose.`, "spells", `spells:${chosenBy.get(g.spell.key)}`, "A spell a feature always prepares doesn't count against the spells a class chooses.");
    }
  const magic = spellSlots(entries.filter((e) => e.cls).map((e) => ({ cls: e.cls!, levels: e.levels })));
  // On top of the ability and proficiency: a choice's own bonus (Thaumaturge), and half
  // proficiency on a check made without it (Jack of All Trades; 2014 Remarkable Athlete, rounded up).
  const half = (ability: AbilityKey) => Math.max(0, ...ready.halfProficiency.filter((h) => !h.abilities || h.abilities.includes(ability)).map((h) => (h.round === "up" ? Math.ceil(prof / 2) : Math.floor(prof / 2))));
  // Initiative is a Dexterity check (SRD 5.1, "Initiative"), so under the 2014 rules half
  // proficiency applies to it: Jack of All Trades (any ability check without proficiency) and
  // Remarkable Athlete (Strength, Dexterity and Constitution checks). SRD 5.2.1's Jack of All
  // Trades is for checks that use a skill, so it adds nothing here.
  const initiativeHalf =
    build.edition === "2014"
      ? ready.halfProficiency
          .filter((h) => !h.abilities || h.abilities.includes("dex"))
          .map((h) => ({ from: h.from, add: h.round === "up" ? Math.ceil(prof / 2) : Math.floor(prof / 2) }))
          .sort((a, b) => b.add - a.add)[0]
      : undefined;
  const skillExtra = (name: string, ability: AbilityKey) => ready.skillBonuses.filter((b) => b.skill === name).reduce((n, b) => n + b.bonus, 0) + (skillSet.has(name) ? 0 : half(ability));
  const skillExtras = Object.fromEntries(SKILLS.map((s) => [s.name, skillExtra(s.name, s.ability)] as const).filter(([, n]) => n));
  const skillBonus = (name: string, ability: AbilityKey) => mod(ability) + (expertise.has(name) ? 2 * prof : skillSet.has(name) ? prof : 0) + skillExtra(name, ability);
  const perception = 10 + skillBonus("Perception", "wis");
  const castFirst = entries.map((e) => e.cls && castingAbility(e.cls)).find(Boolean) as AbilityKey | undefined;
  const spellMod = castFirst ? mod(castFirst) : 0;
  const attacks = attacksFor({
    items: items.filter((i) => i.info?.weapon),
    scores,
    prof,
    weapons: [first?.weapons ?? "", ...entries.slice(1).map((e) => (e.cls?.weapons ?? "").replace(/.*/, ""))].join(", "),
    extraTraining: ready.weaponTraining,
    styles: ready.styles,
    masteries: ready.masteries,
    monkLevel: entries.find((e) => e.cls?.name === "Monk" && !e.cls.book)?.levels ?? 0,
    edition: build.edition,
    cantrips: [...spells, ...granted.map((g) => g.spell)].filter((s) => s.level === 0),
    spellAttack: prof + spellMod,
    spellDc: 8 + prof + spellMod,
    level,
  });
  const classFeatures = entries.flatMap((e) =>
    e.cls
      ? [
          ...e.cls.allFeatures.filter((f) => f.level <= e.levels && f.name !== "Ability Score Improvement" && f.name !== "Epic Boon" && !/subclass/i.test(f.name)),
          ...(subclassOf.get(e.key)?.features.filter((f) => f.level <= e.levels) ?? []),
        ].map((f) => {
          const sub = subclassOf.get(e.key);
          if (!sub?.features.includes(f)) return { head: `${f.name} (${e.cls!.name} ${f.level || 3}).`, body: f.desc };
          if (sub.own) return { head: `${sub.name} (${e.cls!.name} subclass, written by the player).`, body: f.desc };
          // A subclass written for the older rules gives its early features when this class takes its subclass.
          return { head: `${f.name} (${sub.name} ${sub.writtenFor ? Math.max(f.level || 3, e.cls!.subclassLevel ?? 3) : f.level || 3}).`, body: f.desc };
        })
      : [],
  );
  // Each casting class casts with its own ability (2014 PHB p. 164; SRD 5.2.1 p. 25): one line
  // per class, so a multiclass sheet shows every save DC and attack bonus, not only the first.
  const casting: BuildResult["casting"] = entries.flatMap((e) => {
    const ability = e.cls && castingAbility(e.cls);
    return e.cls && ability && spellAllowance(e.cls, e.levels, 0).maxLevel + spellAllowance(e.cls, e.levels, 0).cantrips > 0
      ? [{ classKey: e.key, className: e.cls.name, ability, dc: 8 + prof + mod(ability), attack: prof + mod(ability) }]
      : [];
  });
  const featureParts: BuiltSheet["featureParts"] = [
    ...(species?.traits ?? []).map((t) => ({ head: `${t.name} (${species!.name}).`, body: t.desc })),
    ...(lineage?.traits ?? []).map((t) => ({ head: `${t.name} (${lineage!.name}).`, body: t.desc })),
    ...classFeatures,
    ...ready.feats.map((f) => ({ head: `Feat: ${f.name} (${f.from}).`, body: f.desc ?? "" })),
    ...feats.map((f) => ({ head: `Feat: ${f.name}.`, body: f.desc })),
    ...ready.lines.map((l) => ({ head: l, body: "" })),
    ...(magic.pact.count ? [{ head: `Pact Magic: ${magic.pact.count} slot${magic.pact.count > 1 ? "s" : ""} of level ${magic.pact.level}, back on a short rest.`, body: "" }] : []),
    ...(casting.length > 1 ? casting.map((c) => ({ head: `Spellcasting (${c.className}): ${abilityName(c.ability)}, spell save DC ${c.dc}, spell attack ${signed(c.attack)}.`, body: "" })) : []),
  ];
  const proficientSaves = first?.saves ?? [];
  const speedBase = (ready.speed || (lineage?.speed && lineage.speed !== 30 ? lineage.speed : (species?.speed ?? 30))) + classSpeedBonus({
    monkLevel: coreLevel("Monk"),
    barbarianLevel: coreLevel("Barbarian"),
    armor: worn.worn?.armor?.category,
    shield: !!worn.shield,
  });
  const sheet: BuiltSheet = {
    name: build.name.trim(),
    // "Hill Dwarf" already names its species; "Lightfoot" becomes "Lightfoot Halfling".
    race: lineage && species && !lineage.name.includes(species.name) ? `${lineage.name} ${species.name}` : (lineage?.name ?? species?.name ?? ""),
    classLevel: entries.map((e) => `${e.cls?.name ?? "?"}${subclassOf.get(e.key) ? ` (${subclassOf.get(e.key)!.name})` : ""} ${e.levels}`).join(" / "),
    background: background?.name ?? "",
    abilities: Object.fromEntries(ABILITIES.map((a) => [a.key, { score: String(scores[a.key]), modifier: signed(mod(a.key)) }])) as BuiltSheet["abilities"],
    saves: Object.fromEntries(ABILITIES.map((a) => [a.key, signed(mod(a.key) + (proficientSaves.includes(a.key) ? prof : 0))])) as BuiltSheet["saves"],
    skills: SKILLS.map((s) => ({ name: s.name, bonus: signed(skillBonus(s.name, s.ability)) })),
    armorClass: String(ac),
    initiative: signed(mod("dex") + ready.initiative + (initiativeHalf?.add ?? 0)),
    speed: `${speedBase} ft`,
    hitPoints: first ? String(Math.max(1, Math.floor(hp))) : "",
    hitDice: entries.filter((e) => e.cls).map((e) => `${e.levels}d${e.cls!.hitDie}`).join(" + "),
    proficiency: signed(prof),
    passivePerception: String(perception),
    features: featureParts.map((p) => (p.body ? `${p.head} ${p.body}` : p.head)).join("\n\n"),
    featureParts,
    proficiencies: [
      first && `Saving throws: ${first.saves.map(abilityName).join(", ")}`,
      skillSet.size ? `Skills: ${[...skillSet].sort().map((s) => (expertise.has(s) ? `${s} (Expertise)` : s)).join(", ")}` : "",
      first?.weapons && `Weapons: ${[first.weapons, ...ready.weaponTraining].join("; ")}`,
      first?.armor && `Armor: ${[first.armor, ...ready.armorTraining].join("; ")}`,
      ready.tools.length ? `Tools: ${[...new Set(ready.tools)].join(", ")}` : "",
      ready.languages.length ? `Languages: ${[...new Set(ready.languages)].join(", ")}` : "",
      species?.darkvision ? `Darkvision ${species.darkvision} ft` : "",
      ready.masteries.length ? `Weapon Mastery: ${ready.masteries.join(", ")}` : "",
      entries.length > 1 ? "Multiclass proficiencies: see each class's Multiclassing rules for what a new class adds." : "",
    ]
      .filter(Boolean)
      .join("\n"),
    equipment: [classKit, backgroundKit].filter(Boolean).join("; "),
  };
  const books = [
    ...new Set(
      [species, lineage, background, ...entries.map((e) => e.cls), ...[...subclassOf.values()], ...feats, ...spells]
        .map((x) => (x as { bookKey?: string } | undefined)?.bookKey ?? "")
        .filter(Boolean),
    ),
  ];
  // Content from outside the SRDs is used as its own book wrote it; those rules aren't checked here.
  const outside = new Set(
    [species, lineage, background, ...entries.map((e) => e.cls), ...[...subclassOf.values()], ...feats, ...spells].map((x) => (x as { book?: string } | undefined)?.book ?? "").filter(Boolean),
  );
  for (const book of outside) manual(`Options from ${book} are used as that book gives them; its own rules are not checked here.`, "review", "review", "Only the System Reference Documents' rules are checked by the builder.");
  const speedParts = [`${ready.speed || (lineage?.speed && lineage.speed !== 30 ? lineage.speed : (species?.speed ?? 30))} ft (${lineage?.speed && lineage.speed !== 30 ? lineage.name : (species?.name ?? "base")})`];
  const speedBonus = classSpeedBonus({ monkLevel: coreLevel("Monk"), barbarianLevel: coreLevel("Barbarian"), armor: worn.worn?.armor?.category, shield: !!worn.shield });
  if (speedBonus) speedParts.push(`+${speedBonus} ft (${coreLevel("Monk") >= 2 && !worn.worn && !worn.shield ? "Unarmored Movement" : "Fast Movement"})`);
  const explain: BuildResult["explain"] = {
    ac: worn.parts.join(" "),
    hp: hpParts.join(" "),
    speed: speedParts.join(" "),
    initiative: [`${signed(mod("dex"))} (Dexterity)`, ready.initiative ? `${signed(ready.initiative)} (Alert)` : "", initiativeHalf?.add ? `${signed(initiativeHalf.add)} (${initiativeHalf.from})` : ""].filter(Boolean).join(" "),
    scores: Object.fromEntries(ABILITIES.map((a) => [a.key, scoreParts[a.key].join(" ")])) as Record<AbilityKey, string>,
    spells: casting.map((c) => `${c.className}: spell save DC ${c.dc} = 8 + ${prof} proficiency ${signed(mod(c.ability))} ${abilityName(c.ability)}; spell attack ${signed(c.attack)}.`),
  };
  const equipped = new Set([worn.worn?.key, worn.shield?.key].filter(Boolean));
  return {
    spellNeeds,
    sheet,
    scores,
    level,
    slots: magic.slots,
    pact: magic.pact,
    spells,
    feats,
    books,
    warnings,
    todo,
    choices: [...kitChoices, ...ready.choices],
    attacks,
    resources: ready.resources,
    items: items.map((i) => ({ ...i, equipped: !!i.info && equipped.has(i.info.key) })),
    copper: Math.max(0, kitCopper - spent),
    budget: { copper: kitCopper, spent },
    skills: [...skillSet],
    expertise: [...expertise],
    saves: proficientSaves,
    granted,
    spellLists,
    skillExtras,
    alreadyPrepared,
    bookOnly,
    issues,
    casting,
    findings,
    explain,
    spellAbility: castFirst,
    inspiration: ready.inspiration,
  };
}
