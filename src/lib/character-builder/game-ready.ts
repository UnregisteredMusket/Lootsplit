// A complete, rules-legal, game-ready character (owner, 2026-12-26: "ensure the character builder
// can create a fully legal character for 5th edition that's game ready").
//
// Everything a fifth-edition character must decide beyond scores, class, species and background
// is listed here as a Choice: languages and tool proficiencies, the 2024 origin feat and its own
// choices (Magic Initiate's spell list, ability and spells; Skilled's skills), species options
// (Human Skillful and Versatile, Elf and Gnome lineages, Tiefling legacy, Dragonborn and Goliath
// ancestry, size), and class options at each level (Fighting Style, Weapon Mastery, Expertise,
// Divine and Primal Order, Eldritch Invocations, Pact Boon, Metamagic, Favored Enemy and Natural
// Explorer, Circle of the Land's land). It also works out what a sheet needs at the table:
// always-prepared spells (subclass tables, species and feat spells), resources with their uses,
// weapon attacks from the equipment, the armour worn, and the starting kit as items with weight
// and price.
//
// The option names below are those of the System Reference Documents 5.1 and 5.2 (CC BY 4.0);
// the rules text of each option stays in the bundled SRD data and on the sheet's features.
import type { AbilityKey, ClassRules, FeatRules, SpeciesRules, SpellRules, SubclassRules, BackgroundRules, CharacterBuild } from "./rules.ts";
import { ABILITIES, SKILLS, modifier, proficiencyBonus } from "./rules.ts";

export type ChoiceOption = { value: string; label: string; hint?: string };
export type Choice = { id: string; group: string; label: string; count: number; options: ChoiceOption[] };
export type Resource = { name: string; max: number; recovery: "short" | "long" | "manual" };
export type Attack = { name: string; bonus: number; damage: string; notes: string };
export type GrantedSpell = { spell: SpellRules; note: string };

/** An SRD item, as the builder needs it. */
export type ItemInfo = {
  key: string;
  name: string;
  copper: number;
  weight: number;
  category: string;
  weapon?: { dice: string; type: string; simple: boolean; martial: boolean; ranged: boolean; finesse: boolean; light: boolean; heavy: boolean; twoHanded: boolean; versatile: string; thrown: string; range: string; mastery: string };
  armor?: { category: "light" | "medium" | "heavy" | "shield"; base: number; dexCap: number | null; addDex: boolean; strength: number; stealth: boolean };
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
type Row = Record<string, any>;

/** The SRD items (equipment, weapons, armour) by name, ready for look-up. */
export function itemIndex(rows: Row[]): Map<string, ItemInfo> {
  const map = new Map<string, ItemInfo>();
  for (const r of rows) {
    const w = r.weapon;
    const a = r.armor;
    const props: { property?: { name?: string; type?: string | null }; detail?: string | null }[] = w?.properties ?? [];
    const has = (n: string) => props.some((p) => p.property?.name?.toLowerCase() === n);
    const detail = (n: string) => props.find((p) => p.property?.name?.toLowerCase() === n)?.detail ?? "";
    const range = /(\d+\/\d+)/.exec(detail("ammunition") || detail("thrown") || props.map((p) => p.detail ?? "").join(" "))?.[1] ?? "";
    const category = String(r.category?.name ?? "");
    const info: ItemInfo = {
      key: String(r.key),
      // Some SRD names carry their price ("Calligrapher's Supplies (10 GP)").
      name: String(r.name).replace(/\s*\(\d+\s*GP\)\s*$/i, ""),
      copper: Math.round(Number(r.cost ?? 0) * 100),
      weight: Number(r.weight ?? 0) || 0,
      category,
      weapon: w
        ? {
            dice: String(w.damage_dice ?? "1"),
            type: String(w.damage_type?.name ?? "").toLowerCase(),
            simple: !!w.is_simple,
            martial: !!w.is_martial,
            // The dart and the net are simple and martial *ranged* weapons, though thrown.
            ranged: has("ammunition") || /ranged/i.test(String(w.name ?? "")) || (!has("thrown") && !!range) || /^(dart|net)$/i.test(String(r.name)),
            finesse: has("finesse"),
            light: has("light"),
            heavy: has("heavy"),
            twoHanded: has("two-handed"),
            versatile: detail("versatile"),
            thrown: has("thrown") ? range || "20/60" : "",
            range,
            mastery: props.find((p) => p.property?.type === "Mastery")?.property?.name ?? "",
          }
        : undefined,
      armor: a
        ? {
            category: /^shield$/i.test(String(r.name)) || /shield/i.test(String(a.category)) ? "shield" : (String(a.category).toLowerCase() as "light" | "medium" | "heavy"),
            base: Number(a.ac_base ?? 10),
            dexCap: a.ac_add_dexmod === false ? 0 : a.ac_cap_dexmod == null ? null : Number(a.ac_cap_dexmod),
            addDex: a.ac_add_dexmod !== false,
            strength: Number(a.strength_score_required ?? 0) || 0,
            stealth: !!a.grants_stealth_disadvantage,
          }
        : /^shield$/i.test(String(r.name))
          ? { category: "shield", base: 2, dexCap: 0, addDex: false, strength: 0, stealth: false }
          : undefined,
    };
    map.set(norm(info.name), info);
    // The 2014 SRD files some names backwards or with a note: "Crossbow, Light", "Clothes,
    // Common", "Arrow (bow)". Kit text says "light crossbow", "common clothes", "arrows".
    const bare = info.name.replace(/\s*\(.*\)\s*$/, "");
    const turned = /^([^,]+),\s*(.+)$/.exec(bare);
    for (const alias of [bare, turned ? `${turned[2]} ${turned[1]}` : ""]) if (alias && !map.has(norm(alias))) map.set(norm(alias), info);
  }
  // Kit words the SRD lists under another name (the same item, the same price).
  for (const [alias, real] of [["bolt", "crossbow bolt"], ["bolts", "crossbow bolts"], ["holy symbol", "amulet"], ["arrows", "arrow"]] as const)
    if (!map.has(norm(alias)) && map.has(norm(real))) map.set(norm(alias), map.get(norm(real))!);
  return map;
}

/** Open5e's SRD text splits a few words ("Ar mor", "Ar rows", "Ar cane"); join them again. */
export const unsplit = (text: string) => text.replace(/\bAr (mor|rows|cane)\b/g, "Ar$1").replace(/\bNa ture\b/g, "Nature").replace(/\bIn sight\b/g, "Insight");
/** "Daggers", "Ar rows", "a light crossbow", "Arcane Focus (orb)" → the SRD item, if there is one. */
export function findItem(index: Map<string, ItemInfo> | undefined, raw: string): ItemInfo | undefined {
  if (!index) return undefined;
  const name = unsplit(raw).replace(/^(an?|the)\s+/i, "").trim();
  const tries = [name, name.replace(/\s*\(.*\)\s*$/, ""), name.replace(/s$/i, ""), name.replace(/es$/i, ""), name.replace(/ves$/i, "fe"), name.replace(/ies$/i, "y")];
  for (const t of tries) {
    const hit = index.get(norm(t));
    if (hit) return hit;
  }
  // "Arrows" is listed as "Arrows (20)" in some SRDs; "Crossbow Bolts" as "Bolts".
  for (const [k, v] of index) if (k.startsWith(norm(name)) || norm(name).startsWith(k.replace(/\d+$/, "")) && k.length > 4 && /\d+$/.test(k)) return v;
  return undefined;
}

/**
 * Ammunition is sold by the lot ("Arrows (20)": 1 gp and 1 lb for all twenty). A kit that says
 * "20 arrows" means one lot, not twenty: whole lots become lots, and a loose count is priced
 * and weighed per piece.
 */
export function lotAware<T extends { name: string; quantity: number; info?: ItemInfo }>(line: T): T {
  const lot = line.info && Number(/\((\d+)\)\s*$/.exec(line.info.name)?.[1] ?? 0);
  if (!lot || lot < 2 || /\(\d+\)\s*$/.test(line.name) || line.quantity < 2) return line;
  if (line.quantity % lot === 0) return { ...line, name: line.info!.name, quantity: line.quantity / lot };
  return { ...line, info: { ...line.info!, copper: Math.round(line.info!.copper / lot), weight: line.info!.weight / lot } };
}

const COUNT: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twenty: 20 };
/** "two handaxes" / "20 bolts" / "a set of common clothes" → { quantity, name }. */
export function countedItem(text: string): { quantity: number; name: string } {
  const t = text.trim().replace(/^and\s+/i, "");
  const m = /^(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twenty)\s+(.+)$/i.exec(t);
  if (!m) return { quantity: 1, name: t };
  const q = /^\d+$/.test(m[1]!) ? Number(m[1]) : (COUNT[m[1]!.toLowerCase()] ?? 1);
  return { quantity: q, name: m[2]!.replace(/^set of\s+/i, "").trim() };
}

/**
 * SRD 5.1's Paladin spell list. Open5e's 2014 spell rows name every class but the Paladin, so
 * the list is added from the SRD's own "Paladin Spells" table (only names the rows contain).
 */
export const PALADIN_SPELLS_2014 = [
  "Bless", "Command", "Cure Wounds", "Detect Evil and Good", "Detect Magic", "Detect Poison and Disease", "Divine Favor", "Heroism", "Protection from Evil and Good", "Purify Food and Drink", "Shield of Faith",
  "Aid", "Branding Smite", "Find Steed", "Lesser Restoration", "Locate Object", "Magic Weapon", "Protection from Poison", "Zone of Truth",
  "Create Food and Water", "Daylight", "Dispel Magic", "Magic Circle", "Remove Curse", "Revivify",
  "Banishment", "Death Ward", "Locate Creature",
  "Dispel Evil and Good", "Geas", "Raise Dead",
];

// ── Option lists (SRD names) ────────────────────────────────────────────────────────────────

export const LANGUAGES_2024 = ["Common Sign Language", "Draconic", "Dwarvish", "Elvish", "Giant", "Gnomish", "Goblin", "Halfling", "Orc", "Abyssal", "Celestial", "Deep Speech", "Infernal", "Primordial", "Sylvan", "Undercommon"];
export const LANGUAGES_2014 = ["Common", "Dwarvish", "Elvish", "Giant", "Gnomish", "Goblin", "Halfling", "Orc", "Abyssal", "Celestial", "Draconic", "Deep Speech", "Infernal", "Primordial", "Sylvan", "Undercommon"];
export const ARTISAN_TOOLS = ["Alchemist's Supplies", "Brewer's Supplies", "Calligrapher's Supplies", "Carpenter's Tools", "Cartographer's Tools", "Cobbler's Tools", "Cook's Utensils", "Glassblower's Tools", "Jeweler's Tools", "Leatherworker's Tools", "Mason's Tools", "Painter's Supplies", "Potter's Tools", "Smith's Tools", "Tinker's Tools", "Weaver's Tools", "Woodcarver's Tools"];
export const INSTRUMENTS = ["Bagpipes", "Drum", "Dulcimer", "Flute", "Horn", "Lute", "Lyre", "Pan Flute", "Shawm", "Viol"];
export const GAMING_SETS = ["Dice Set", "Dragonchess Set", "Playing Card Set", "Three-Dragon Ante Set"];
const opts = (list: readonly string[]): ChoiceOption[] => list.map((v) => ({ value: v, label: v }));

/** SRD 5.2 Eldritch Invocations, with the Warlock level each needs. */
const INVOCATIONS_2024: [string, number][] = [
  ["Agonizing Blast", 2], ["Armor of Shadows", 1], ["Ascendant Step", 5], ["Devil's Sight", 2], ["Devouring Blade", 12], ["Eldritch Mind", 1], ["Eldritch Smite", 5], ["Eldritch Spear", 2], ["Fiendish Vigor", 2], ["Gaze of Two Minds", 5], ["Gift of the Depths", 5], ["Gift of the Protectors", 9], ["Investment of the Chain Master", 5], ["Lessons of the First Ones", 2], ["Lifedrinker", 9], ["Mask of Many Faces", 2], ["Master of Myriad Forms", 5], ["Misty Visions", 2], ["One with Shadows", 5], ["Otherworldly Leap", 2], ["Pact of the Blade", 1], ["Pact of the Chain", 1], ["Pact of the Tome", 1], ["Repelling Blast", 2], ["Thirsting Blade", 5], ["Visions of Distant Realms", 9], ["Whispers of the Grave", 7], ["Witch Sight", 15],
];
/** SRD 5.1 Eldritch Invocations, with the Warlock level each needs. */
const INVOCATIONS_2014: [string, number][] = [
  ["Agonizing Blast", 2], ["Armor of Shadows", 2], ["Ascendant Step", 9], ["Beast Speech", 2], ["Beguiling Influence", 2], ["Bewitching Whispers", 7], ["Book of Ancient Secrets", 3], ["Chains of Carceri", 15], ["Devil's Sight", 2], ["Dreadful Word", 7], ["Eldritch Sight", 2], ["Eldritch Spear", 2], ["Eyes of the Rune Keeper", 2], ["Fiendish Vigor", 2], ["Gaze of Two Minds", 2], ["Lifedrinker", 12], ["Mask of Many Faces", 2], ["Master of Myriad Forms", 15], ["Minions of Chaos", 9], ["Mire the Mind", 5], ["Misty Visions", 2], ["One with Shadows", 5], ["Otherworldly Leap", 9], ["Repelling Blast", 2], ["Sculptor of Flesh", 7], ["Sign of Ill Omen", 5], ["Thief of Five Fates", 2], ["Thirsting Blade", 5], ["Visions of Distant Realms", 15], ["Voice of the Chain Master", 3], ["Whispers of the Grave", 9], ["Witch Sight", 15],
];
const METAMAGIC_2024 = ["Careful Spell", "Distant Spell", "Empowered Spell", "Extended Spell", "Heightened Spell", "Quickened Spell", "Seeking Spell", "Subtle Spell", "Transmuted Spell", "Twinned Spell"];
const METAMAGIC_2014 = ["Careful Spell", "Distant Spell", "Empowered Spell", "Extended Spell", "Heightened Spell", "Quickened Spell", "Subtle Spell", "Twinned Spell"];
const FIGHTING_STYLES_2014: Record<string, string[]> = {
  Fighter: ["Archery", "Defense", "Dueling", "Great Weapon Fighting", "Protection", "Two-Weapon Fighting"],
  Paladin: ["Defense", "Dueling", "Great Weapon Fighting", "Protection"],
  Ranger: ["Archery", "Defense", "Dueling", "Two-Weapon Fighting"],
};
const CREATURE_TYPES = ["Aberrations", "Beasts", "Celestials", "Constructs", "Dragons", "Elementals", "Fey", "Fiends", "Giants", "Monstrosities", "Oozes", "Plants", "Undead", "Two humanoid races"];
const TERRAINS = ["Arctic", "Coast", "Desert", "Forest", "Grassland", "Mountain", "Swamp", "Underdark"];
const DRAGONS: [string, string][] = [["Black", "Acid"], ["Blue", "Lightning"], ["Brass", "Fire"], ["Bronze", "Lightning"], ["Copper", "Acid"], ["Gold", "Fire"], ["Green", "Poison"], ["Red", "Fire"], ["Silver", "Cold"], ["White", "Cold"]];
const GIANTS = ["Cloud's Jaunt (Cloud Giant)", "Fire's Burn (Fire Giant)", "Frost's Chill (Frost Giant)", "Hill's Tumble (Hill Giant)", "Stone's Endurance (Stone Giant)", "Storm's Thunder (Storm Giant)"];
/** SRD 5.2 species options that grant spells: the cantrip, then the spells at levels 3 and 5. */
const SPECIES_SPELLS_2024: Record<string, Record<string, [number, string][]>> = {
  Elf: { Drow: [[1, "Dancing Lights"], [3, "Faerie Fire"], [5, "Darkness"]], "High Elf": [[1, "Prestidigitation"], [3, "Detect Magic"], [5, "Misty Step"]], "Wood Elf": [[1, "Druidcraft"], [3, "Longstrider"], [5, "Pass without Trace"]] },
  Gnome: { "Forest Gnome": [[1, "Minor Illusion"], [1, "Speak with Animals"]], "Rock Gnome": [[1, "Mending"], [1, "Prestidigitation"]] },
  Tiefling: { Abyssal: [[1, "Poison Spray"], [3, "Ray of Sickness"], [5, "Hold Person"]], Chthonic: [[1, "Chill Touch"], [3, "False Life"], [5, "Ray of Enfeeblement"]], Infernal: [[1, "Fire Bolt"], [3, "Hellish Rebuke"], [5, "Darkness"]] },
};
const at = (table: Record<number, number>, level: number) => Object.entries(table).reduce((n, [l, v]) => (level >= Number(l) ? v : n), 0);

// ── Context ─────────────────────────────────────────────────────────────────────────────────

export type ReadyContext = {
  build: CharacterBuild;
  entries: { key: string; levels: number; cls: ClassRules; sub?: SubclassRules }[];
  species?: SpeciesRules;
  lineage?: SpeciesRules;
  background?: BackgroundRules;
  feats?: Map<string, FeatRules>;
  spells?: Map<string, SpellRules>;
  items?: Map<string, ItemInfo>;
  scores: Record<AbilityKey, number>;
  /** Skills the sheet is already proficient in (background, class, species). */
  skills: Set<string>;
  level: number;
};

export type Ready = {
  choices: Choice[];
  skills: string[];
  expertise: string[];
  languages: string[];
  tools: string[];
  /** Feats the choices grant (origin feats, Fighting Style feats), with where they come from. */
  feats: { name: string; desc: string; from: string }[];
  spells: GrantedSpell[];
  resources: Resource[];
  lines: string[];
  /** Extra cantrips a class may choose (Thaumaturge, Magician), by class key. */
  extraCantrips: Record<string, number>;
  inspiration: boolean;
  speed: number;
  initiative: number;
  masteries: string[];
  styles: string[];
  /** Extra armour and weapon training (Divine Order, Primal Order). */
  armorTraining: string[];
  weaponTraining: string[];
  todo: string[];
  /** Each "still to choose" line with the id of the choice that settles it. */
  issues: { text: string; field: string }[];
  warnings: string[];
};

const picks = (build: CharacterBuild, id: string) => build.choices?.[id] ?? [];
const spellByName = (spells: Map<string, SpellRules> | undefined, name: string, edition: string) => {
  if (!spells) return undefined;
  const n = norm(name);
  let fallback: SpellRules | undefined;
  for (const s of spells.values())
    if (norm(s.name) === n) {
      if (!s.book) return s;
      fallback ??= s;
    }
  void edition;
  return fallback;
};

/** Everything a legal, game-ready character still has to choose, and what the choices give. */
export function readiness(ctx: ReadyContext): Ready {
  const { build, entries, species, lineage, background, scores, level } = ctx;
  const edition = build.edition;
  const r: Ready = { choices: [], skills: [], expertise: [], languages: [], tools: [], feats: [], spells: [], resources: [], lines: [], issues: [], extraCantrips: {}, inspiration: false, speed: 0, initiative: 0, masteries: [], styles: [], armorTraining: [], weaponTraining: [], todo: [], warnings: [] };
  const prof = proficiencyBonus(level);
  const mod = (k: AbilityKey) => modifier(scores[k]);
  // Subclass training (2014 Life Domain's heavy armour, 2024 Lore's or Valor's …).
  for (const e of entries)
    for (const f of e.sub?.features ?? [])
      if (f.level <= e.levels) {
        const sentence = /[^.]*proficiency with (?:the )?[^.]*\./i.exec(f.desc)?.[0] ?? /[^.]*training with [^.]*\./i.exec(f.desc)?.[0];
        if (!sentence) continue;
        if (/armor/i.test(sentence)) r.armorTraining.push(sentence);
        if (/weapon/i.test(sentence)) r.weaponTraining.push(sentence);
      }
  // Species weapon and armour training (2014 Dwarven Combat Training, Elf Weapon Training …).
  for (const t of [...(species?.traits ?? []), ...(lineage?.traits ?? [])]) {
    const sentence = /[^.]*proficiency with (?:the )?[^.]*\./i.exec(t.desc)?.[0];
    if (!sentence) continue;
    if (/armor/i.test(sentence)) r.armorTraining.push(sentence);
    else r.weaponTraining.push(sentence);
  }
  /** Add a choice; return what was picked (only valid options, at most `count`). */
  const ask = (c: Choice): string[] => {
    if (c.count <= 0 || !c.options.length) return [];
    r.choices.push(c);
    const got = picks(build, c.id);
    const valid = got.filter((v) => c.options.some((o) => o.value === v));
    if (valid.length < got.length) r.warnings.push(`${c.label}: ${got.filter((v) => !valid.includes(v)).join(", ")} isn't one of the options.`);
    if (valid.length < c.count) {
      r.todo.push(`${c.label}: choose ${c.count - valid.length} more.`);
      r.issues.push({ text: r.todo.at(-1)!, field: `choice:${c.id}` });
    }
    if (valid.length > c.count) r.warnings.push(`${c.label}: ${valid.length} chosen, ${c.count} allowed.`);
    return valid.slice(0, c.count);
  };
  const addSpell = (name: string, note: string) => {
    const s = spellByName(ctx.spells, name, edition);
    if (s && !r.spells.some((x) => x.spell.key === s.key)) r.spells.push({ spell: s, note });
  };
  const allSkills = SKILLS.map((s) => s.name);
  const known = new Set(ctx.skills);
  const learn = (skills: string[]) => skills.forEach((s) => (known.add(s), r.skills.push(s)));
  const classLevel = (name: string) => entries.find((e) => e.cls.name === name && !e.cls.book)?.levels ?? 0;
  const first = entries[0]?.cls;

  // ── Origin feats (2024): the background's, and a Human's Versatile ────────────────────────
  const originFeat = (featName: string, from: string, id: string) => {
    const base = featName.replace(/\s*\(.*\)\s*$/, "").trim();
    const listFixed = /\((Cleric|Druid|Wizard)\)/i.exec(featName)?.[1];
    const feat = [...(ctx.feats?.values() ?? [])].find((f) => norm(f.name) === norm(base));
    r.feats.push({ name: featName, desc: feat?.desc ?? "", from });
    if (/^magic initiate$/i.test(base)) {
      const list = listFixed ?? ask({ id: `${id}:list`, group: from, label: `${featName}: spell list`, count: 1, options: opts(["Cleric", "Druid", "Wizard"]) })[0];
      const ability = ask({ id: `${id}:ability`, group: from, label: `${featName}: spellcasting ability`, count: 1, options: [{ value: "int", label: "Intelligence" }, { value: "wis", label: "Wisdom" }, { value: "cha", label: "Charisma" }] })[0];
      if (!list) return;
      const pool = [...(ctx.spells?.values() ?? [])].filter((s) => !s.book && s.classes.includes(list));
      const cantrips = ask({ id: `${id}:cantrips`, group: from, label: `${featName}: two ${list} cantrips`, count: 2, options: pool.filter((s) => s.level === 0).map((s) => ({ value: s.name, label: s.name })) });
      const spell = ask({ id: `${id}:spell`, group: from, label: `${featName}: a level 1 ${list} spell`, count: 1, options: pool.filter((s) => s.level === 1).map((s) => ({ value: s.name, label: s.name })) });
      const abilityName = ABILITIES.find((a) => a.key === ability)?.name ?? "the chosen ability";
      for (const c of cantrips) addSpell(c, `Magic Initiate (${list}) · ${abilityName}`);
      for (const s of spell) addSpell(s, `Magic Initiate (${list}) · always prepared; once a Long Rest without a slot · ${abilityName}`);
    } else if (/^skilled$/i.test(base)) {
      learn(ask({ id: `${id}:skills`, group: from, label: `${featName}: three skills`, count: 3, options: allSkills.filter((s) => !known.has(s) || picks(build, `${id}:skills`).includes(s)).map((s) => ({ value: s, label: s })) }));
    } else if (/^alert$/i.test(base)) {
      r.initiative += prof;
    }
  };
  if (edition === "2024" && background?.feat) originFeat(background.feat, `Background · ${background.name}`, "origin");

  // ── Species ────────────────────────────────────────────────────────────────────────────────
  const sp = species && !species.book ? species.name : "";
  if (sp && edition === "2024") {
    if (sp === "Human") {
      learn(ask({ id: "human:skill", group: "Species · Human", label: "Skillful: one skill", count: 1, options: allSkills.filter((s) => !known.has(s) || picks(build, "human:skill").includes(s)).map((s) => ({ value: s, label: s })) }));
      const origin = [...(ctx.feats?.values() ?? [])].filter((f) => f.type === "Origin" && !f.book).map((f) => ({ value: f.name, label: f.name }));
      const feat = ask({ id: "human:feat", group: "Species · Human", label: "Versatile: an Origin feat", count: 1, options: origin })[0];
      if (feat) originFeat(feat, "Species · Human (Versatile)", "human:feat");
      r.inspiration = true;
    }
    if (sp === "Human" || sp === "Tiefling") ask({ id: `${sp}:size`, group: `Species · ${sp}`, label: "Size", count: 1, options: opts(["Medium", "Small"]) });
    if (sp === "Elf") learn(ask({ id: "elf:senses", group: "Species · Elf", label: "Keen Senses: one skill", count: 1, options: opts(["Insight", "Perception", "Survival"]) }));
    const table = SPECIES_SPELLS_2024[sp];
    if (table) {
      const label = sp === "Elf" ? "Elven Lineage" : sp === "Gnome" ? "Gnomish Lineage" : "Fiendish Legacy";
      const which = ask({ id: `${sp}:lineage`, group: `Species · ${sp}`, label, count: 1, options: opts(Object.keys(table)) })[0];
      const ability = ask({ id: `${sp}:ability`, group: `Species · ${sp}`, label: `${label}: spellcasting ability`, count: 1, options: [{ value: "int", label: "Intelligence" }, { value: "wis", label: "Wisdom" }, { value: "cha", label: "Charisma" }] })[0];
      if (which) {
        for (const [l, name] of table[which]!) if (level >= l) addSpell(name, `${which} · ${l > 1 ? "always prepared; once a Long Rest without a slot" : "cantrip"} · ${ABILITIES.find((a) => a.key === ability)?.name ?? "chosen ability"}`);
        r.lines.push(`${label}: ${which}.`);
        if (which === "Wood Elf") r.speed = 35;
      }
    }
    if (sp === "Dragonborn") {
      const d = ask({ id: "dragonborn:ancestry", group: "Species · Dragonborn", label: "Draconic Ancestry", count: 1, options: DRAGONS.map(([n, t]) => ({ value: n, label: `${n} (${t})` })) })[0];
      if (d) r.lines.push(`Draconic Ancestry: ${d} dragon (${DRAGONS.find(([n]) => n === d)![1]} damage for Breath Weapon and resistance).`);
      r.resources.push({ name: "Breath Weapon", max: prof, recovery: "long" });
      if (level >= 5) r.resources.push({ name: "Draconic Flight", max: 1, recovery: "long" });
    }
    if (sp === "Goliath") {
      const g = ask({ id: "goliath:ancestry", group: "Species · Goliath", label: "Giant Ancestry", count: 1, options: opts(GIANTS) })[0];
      if (g) r.lines.push(`Giant Ancestry: ${g}.`);
      r.resources.push({ name: g ? g.replace(/\s*\(.*/, "") : "Giant Ancestry", max: prof, recovery: "long" });
      if (level >= 5) r.resources.push({ name: "Large Form", max: 1, recovery: "long" });
    }
    if (sp === "Orc") r.resources.push({ name: "Adrenaline Rush", max: prof, recovery: "short" }, { name: "Relentless Endurance", max: 1, recovery: "long" });
    if (sp === "Dwarf") r.resources.push({ name: "Stonecunning", max: prof, recovery: "long" });
    if (sp === "Halfling") r.lines.push("Luck: reroll a 1 on a D20 Test.");
  }
  if (sp && edition === "2014") {
    if (sp === "Dragonborn") {
      const d = ask({ id: "dragonborn:ancestry", group: "Species · Dragonborn", label: "Draconic Ancestry", count: 1, options: DRAGONS.map(([n, t]) => ({ value: n, label: `${n} (${t})` })) })[0];
      if (d) r.lines.push(`Draconic Ancestry: ${d} dragon (${DRAGONS.find(([n]) => n === d)![1]}).`);
      r.resources.push({ name: "Breath Weapon", max: 1, recovery: "short" });
    }
    if (sp === "Half-Elf") learn(ask({ id: "halfelf:skills", group: "Species · Half-Elf", label: "Skill Versatility: two skills", count: 2, options: allSkills.filter((s) => !known.has(s) || picks(build, "halfelf:skills").includes(s)).map((s) => ({ value: s, label: s })) }));
    if (sp === "Half-Orc") {
      learn(["Intimidation"]);
      r.resources.push({ name: "Relentless Endurance", max: 1, recovery: "long" });
    }
    if (sp === "Elf") learn(["Perception"]);
    if (sp === "Dwarf") r.tools.push(...ask({ id: "dwarf:tool", group: "Species · Dwarf", label: "Tool Proficiency", count: 1, options: opts(["Smith's Tools", "Brewer's Supplies", "Mason's Tools"]) }));
    if (sp === "Tiefling") {
      addSpell("Thaumaturgy", "Infernal Legacy · cantrip · Charisma");
      if (level >= 3) addSpell("Hellish Rebuke", "Infernal Legacy · once a Long Rest as a level 2 spell · Charisma");
      if (level >= 5) addSpell("Darkness", "Infernal Legacy · once a Long Rest · Charisma");
    }
    if (lineage && !lineage.book && /high elf/i.test(lineage.name)) {
      const c = ask({ id: "highelf:cantrip", group: "Species · High Elf", label: "Cantrip: one Wizard cantrip", count: 1, options: [...(ctx.spells?.values() ?? [])].filter((s) => !s.book && s.level === 0 && s.classes.includes("Wizard")).map((s) => ({ value: s.name, label: s.name })) });
      for (const x of c) addSpell(x, "High Elf · cantrip · Intelligence");
    }
  }

  // ── Languages ──────────────────────────────────────────────────────────────────────────────
  {
    const rogue = classLevel("Rogue") >= 1 ? 1 : 0;
    const ranger = edition === "2024" && classLevel("Ranger") >= 2 ? 2 : 0;
    let count: number, fixed: string[], list: string[];
    if (edition === "2024") {
      fixed = ["Common"];
      count = 2 + rogue + ranger;
      list = LANGUAGES_2024;
    } else {
      const text = [species, lineage].flatMap((s) => s?.traits.filter((t) => /language/i.test(t.name)).map((t) => t.desc) ?? []).join(" ");
      fixed = LANGUAGES_2014.filter((l) => new RegExp(`\\b${l}\\b`).test(text));
      if (!fixed.includes("Common")) fixed.unshift("Common");
      const extra = (text.match(/one (?:extra|other) language/gi) ?? []).length;
      const bg = background ? backgroundLanguages(background) : 0;
      count = extra + bg;
      list = LANGUAGES_2014.filter((l) => !fixed.includes(l));
    }
    if (classLevel("Druid")) fixed.push("Druidic");
    if (rogue) fixed.push("Thieves' Cant");
    const chosen = ask({ id: "languages", group: "Languages", label: `Languages (${fixed.join(", ")} already)`, count, options: opts(list.filter((l) => !fixed.includes(l))) });
    r.languages.push(...fixed, ...chosen);
  }

  // ── Tools ──────────────────────────────────────────────────────────────────────────────────
  if (background?.tools) {
    if (/gaming set/i.test(background.tools) && /choose|of your choice/i.test(background.tools)) r.tools.push(...ask({ id: "bg:tool", group: `Background · ${background.name}`, label: "Tool Proficiency: a Gaming Set", count: 1, options: opts(GAMING_SETS) }));
    else if (/artisan/i.test(background.tools) && /choose|of your choice/i.test(background.tools)) r.tools.push(...ask({ id: "bg:tool", group: `Background · ${background.name}`, label: "Tool Proficiency: Artisan's Tools", count: 1, options: opts(ARTISAN_TOOLS) }));
    else if (/instrument/i.test(background.tools) && /choose|of your choice/i.test(background.tools)) r.tools.push(...ask({ id: "bg:tool", group: `Background · ${background.name}`, label: "Tool Proficiency: a Musical Instrument", count: 1, options: opts(INSTRUMENTS) }));
    else r.tools.push(background.tools);
  }
  if (first) {
    const name = first.book ? "" : first.name;
    if (name === "Bard") r.tools.push(...ask({ id: "bard:instruments", group: "Class · Bard", label: "Three Musical Instruments", count: 3, options: opts(INSTRUMENTS) }));
    if (name === "Monk") r.tools.push(...ask({ id: "monk:tool", group: "Class · Monk", label: "Artisan's Tools or a Musical Instrument", count: 1, options: opts([...ARTISAN_TOOLS, ...INSTRUMENTS]) }));
    if (name === "Druid") r.tools.push("Herbalism Kit");
    if (name === "Rogue") r.tools.push("Thieves' Tools");
  }

  // ── Class options ──────────────────────────────────────────────────────────────────────────
  const styleFeats = [...(ctx.feats?.values() ?? [])].filter((f) => f.type === "Fighting Style" && !f.book);
  const fightingStyle = (id: string, group: string, extra: ChoiceOption[] = []) => {
    const opt = edition === "2024" ? [...styleFeats.map((f) => ({ value: f.name, label: f.name })), ...extra] : opts(FIGHTING_STYLES_2014[group.replace(/^Class · /, "")] ?? FIGHTING_STYLES_2014.Fighter!);
    const got = ask({ id, group, label: "Fighting Style", count: 1, options: opt })[0];
    if (!got) return;
    r.styles.push(got);
    const feat = styleFeats.find((f) => f.name === got);
    if (feat) r.feats.push({ name: `${got} (Fighting Style)`, desc: feat.desc, from: group });
    else r.lines.push(`Fighting Style: ${got}.`);
    if (got === "Blessed Warrior" || got === "Druidic Warrior") {
      const list = got === "Blessed Warrior" ? "Cleric" : "Druid";
      const c = ask({ id: `${id}:cantrips`, group, label: `${got}: two ${list} cantrips`, count: 2, options: [...(ctx.spells?.values() ?? [])].filter((s) => !s.book && s.level === 0 && s.classes.includes(list)).map((s) => ({ value: s.name, label: s.name })) });
      for (const x of c) addSpell(x, `${got} · cantrip · ${list === "Cleric" ? "Charisma" : "Wisdom"}`);
    }
  };
  const expertise = (id: string, group: string, count: number) =>
    r.expertise.push(...ask({ id, group, label: `Expertise: ${count} skill${count > 1 ? "s" : ""}`, count, options: [...known].sort().map((s) => ({ value: s, label: s })) }));
  const masteryCount: Record<string, Record<number, number>> = { Barbarian: { 1: 2, 4: 3, 10: 4 }, Fighter: { 1: 3, 4: 4, 10: 5, 16: 6 }, Paladin: { 1: 2 }, Ranger: { 1: 2 }, Rogue: { 1: 2 } };
  for (const e of entries) {
    if (e.cls.book) continue;
    const n = e.cls.name, L = e.levels, group = `Class · ${n}`;
    if (edition === "2024") {
      if ((n === "Fighter" && L >= 1) || ((n === "Paladin" || n === "Ranger") && L >= 2))
        fightingStyle(`${n}:style`, group, n === "Paladin" ? [{ value: "Blessed Warrior", label: "Blessed Warrior (two Cleric cantrips)" }] : n === "Ranger" ? [{ value: "Druidic Warrior", label: "Druidic Warrior (two Druid cantrips)" }] : []);
      if (n === "Fighter" && e.sub?.name === "Champion" && L >= 7) fightingStyle("Champion:style", `${group} (Champion)`);
      const mc = masteryCount[n] ? at(masteryCount[n]!, L) : 0;
      if (mc && e === entries[0]) {
        const weapons = [...(ctx.items?.values() ?? [])].filter((i) => i.weapon?.mastery && weaponProficient(`${first?.weapons ?? ""}`, i));
        const got = ask({ id: `${n}:mastery`, group, label: `Weapon Mastery: ${mc} kinds of weapon`, count: mc, options: weapons.map((w) => ({ value: w.name, label: `${w.name} (${w.weapon!.mastery})` })) });
        r.masteries.push(...got);
      }
      if (n === "Rogue") expertise("Rogue:expertise1", group, 2);
      if (n === "Rogue" && L >= 6) expertise("Rogue:expertise6", group, 2);
      if (n === "Bard" && L >= 2) expertise("Bard:expertise2", group, 2);
      if (n === "Bard" && L >= 9) expertise("Bard:expertise9", group, 2);
      if (n === "Ranger" && L >= 2) expertise("Ranger:expertise2", group, 1);
      if (n === "Ranger" && L >= 9) expertise("Ranger:expertise9", group, 2);
      if (n === "Cleric") {
        const o = ask({ id: "Cleric:order", group, label: "Divine Order", count: 1, options: [{ value: "Protector", label: "Protector (Martial weapons, Heavy armor)" }, { value: "Thaumaturge", label: "Thaumaturge (one more cantrip; Wisdom to Arcana and Religion)" }] })[0];
        if (o === "Protector") { r.armorTraining.push("Heavy armor"); r.weaponTraining.push("Martial weapons"); }
        if (o === "Thaumaturge") r.extraCantrips[e.key] = 1;
        if (o) r.lines.push(`Divine Order: ${o}.`);
      }
      if (n === "Druid") {
        const o = ask({ id: "Druid:order", group, label: "Primal Order", count: 1, options: [{ value: "Magician", label: "Magician (one more cantrip; Wisdom to Arcana and Nature)" }, { value: "Warden", label: "Warden (Martial weapons, Medium armor)" }] })[0];
        if (o === "Warden") { r.armorTraining.push("Medium armor"); r.weaponTraining.push("Martial weapons"); }
        if (o === "Magician") r.extraCantrips[e.key] = 1;
        if (o) r.lines.push(`Primal Order: ${o}.`);
      }
      if (n === "Warlock") {
        const count = at({ 1: 1, 2: 3, 5: 5, 7: 6, 9: 7, 12: 8, 15: 9, 18: 10 }, L);
        const got = ask({ id: "Warlock:invocations", group, label: `Eldritch Invocations: ${count}`, count, options: INVOCATIONS_2024.filter(([, l]) => l <= L).map(([v, l]) => ({ value: v, label: l > 1 ? `${v} (level ${l}+)` : v })) });
        if (got.length) r.lines.push(`Eldritch Invocations: ${got.join(", ")}.`);
      }
      if (n === "Sorcerer" && L >= 2) {
        const count = at({ 2: 2, 10: 4, 17: 6 }, L);
        const got = ask({ id: "Sorcerer:metamagic", group, label: `Metamagic: ${count} options`, count, options: opts(METAMAGIC_2024) });
        if (got.length) r.lines.push(`Metamagic: ${got.join(", ")}.`);
      }
      if (n === "Ranger") addSpell("Hunter's Mark", "Favored Enemy · always prepared");
      if (n === "Paladin" && L >= 2) addSpell("Divine Smite", "Paladin's Smite · always prepared");
    } else {
      if ((n === "Fighter" && L >= 1) || ((n === "Paladin" || n === "Ranger") && L >= 2)) fightingStyle(`${n}:style`, group);
      if (n === "Fighter" && e.sub?.name === "Champion" && L >= 10) fightingStyle("Champion:style", "Class · Fighter");
      if (n === "Rogue") expertise("Rogue:expertise1", group, 2);
      if (n === "Rogue" && L >= 6) expertise("Rogue:expertise6", group, 2);
      if (n === "Bard" && L >= 3) expertise("Bard:expertise3", group, 2);
      if (n === "Bard" && L >= 10) expertise("Bard:expertise10", group, 2);
      if (n === "Warlock" && L >= 2) {
        const count = at({ 2: 2, 5: 3, 7: 4, 9: 5, 12: 6, 15: 7, 18: 8 }, L);
        const got = ask({ id: "Warlock:invocations", group, label: `Eldritch Invocations: ${count}`, count, options: INVOCATIONS_2014.filter(([, l]) => l <= L).map(([v, l]) => ({ value: v, label: l > 2 ? `${v} (level ${l}+)` : v })) });
        if (got.length) r.lines.push(`Eldritch Invocations: ${got.join(", ")}.`);
      }
      if (n === "Warlock" && L >= 3) {
        const b = ask({ id: "Warlock:pact", group, label: "Pact Boon", count: 1, options: opts(["Pact of the Chain", "Pact of the Blade", "Pact of the Tome"]) })[0];
        if (b) r.lines.push(`Pact Boon: ${b}.`);
      }
      if (n === "Sorcerer" && L >= 3) {
        const count = at({ 3: 2, 10: 3, 17: 4 }, L);
        const got = ask({ id: "Sorcerer:metamagic", group, label: `Metamagic: ${count} options`, count, options: opts(METAMAGIC_2014) });
        if (got.length) r.lines.push(`Metamagic: ${got.join(", ")}.`);
      }
      if (n === "Ranger") {
        const fe = ask({ id: "Ranger:enemy", group, label: "Favored Enemy", count: at({ 1: 1, 6: 2, 14: 3 }, L), options: opts(CREATURE_TYPES) });
        const ne = ask({ id: "Ranger:terrain", group, label: "Natural Explorer: favored terrain", count: at({ 1: 1, 6: 2, 10: 3 }, L), options: opts(TERRAINS) });
        if (fe.length) r.lines.push(`Favored Enemy: ${fe.join(", ")}.`);
        if (ne.length) r.lines.push(`Favored Terrain: ${ne.join(", ")}.`);
      }
    }
    // Subclass spells: "Table: X Spells" rows of "|level|Spell, Spell|" up to this class level.
    if (e.sub) {
      for (const f of e.sub.features) {
        if (!/spells|spell list/i.test(f.name) || !/\|/.test(f.desc)) continue;
        const tables = [...f.desc.matchAll(/Table:\s*([^\n]+)\n+([\s\S]*?)(?=\n\s*Table:|$)/g)].map((m) => ({ title: m[1]!.trim(), body: m[2]! }));
        let body = tables.length === 1 ? tables[0]!.body : f.desc;
        if (tables.length > 1) {
          const land = ask({ id: `${e.sub.key}:table`, group: `${group} (${e.sub.name})`, label: `${f.name}: type of land`, count: 1, options: tables.map((t) => ({ value: t.title, label: t.title.replace(/\s*Land$/i, "") })) })[0];
          body = tables.find((t) => t.title === land)?.body ?? "";
        }
        for (const row of body.matchAll(/^\|\s*(\d+)\w*\s*\|\s*([^|]+)\|/gm))
          if (Number(row[1]) <= L) for (const name of row[2]!.split(",")) addSpell(name.trim(), `${e.sub.name} · always prepared`);
      }
    }
    // Resources.
    r.resources.push(...classResources(n, L, edition, scores));
  }
  if (r.styles.includes("Defense")) r.lines.push("Defense: +1 AC while wearing armor (included).");
  for (const k of Object.keys(r.extraCantrips)) void k;
  void mod;
  return r;
}

function backgroundLanguages(bg: BackgroundRules & { languages?: string }) {
  const t = (bg as { languages?: string }).languages ?? "";
  const m = /(one|two|three)/i.exec(t);
  return m ? (COUNT[m[1]!.toLowerCase()] ?? 0) : 0;
}

/** Each class's limited-use features at a class level (SRD 5.2 and 5.1). */
export function classResources(name: string, L: number, edition: "2024" | "2014", scores: Record<AbilityKey, number>): Resource[] {
  const out: Resource[] = [];
  const add = (n: string, max: number, recovery: Resource["recovery"]) => max > 0 && out.push({ name: n, max, recovery });
  const cha = Math.max(1, modifier(scores.cha));
  if (edition === "2024") {
    if (name === "Barbarian") { add("Rage", at({ 1: 2, 3: 3, 6: 4, 12: 5, 17: 6 }, L), "long"); }
    if (name === "Bard") add("Bardic Inspiration", cha, L >= 5 ? "short" : "long");
    if (name === "Cleric") { add("Channel Divinity", at({ 2: 2, 6: 3, 18: 4 }, L), "short"); }
    if (name === "Druid") { add("Wild Shape", at({ 2: 2, 6: 3, 17: 4 }, L), "long"); }
    if (name === "Fighter") { add("Second Wind", at({ 1: 2, 4: 3, 10: 4 }, L), "short"); add("Action Surge", at({ 2: 1, 17: 2 }, L), "short"); add("Indomitable", at({ 9: 1, 13: 2, 17: 3 }, L), "long"); }
    if (name === "Monk") add("Focus Points", L >= 2 ? L : 0, "short");
    if (name === "Paladin") { add("Lay on Hands (HP pool)", 5 * L, "long"); add("Channel Divinity", at({ 3: 2, 11: 3 }, L), "short"); }
    if (name === "Ranger") { add("Favored Enemy (Hunter's Mark without a slot)", at({ 1: 2, 5: 3, 9: 4, 13: 5, 17: 6 }, L), "long"); }
    if (name === "Sorcerer") { add("Sorcery Points", L >= 2 ? L : 0, "long"); add("Innate Sorcery", 2, "long"); }
    if (name === "Warlock") add("Magical Cunning", L >= 2 ? 1 : 0, "long");
    if (name === "Wizard") add("Arcane Recovery", 1, "long");
  } else {
    if (name === "Barbarian") { add("Rage", at({ 1: 2, 3: 3, 6: 4, 12: 5, 17: 6, 20: 99 }, L), "long"); }
    if (name === "Bard") add("Bardic Inspiration", cha, L >= 5 ? "short" : "long");
    if (name === "Cleric") { add("Channel Divinity", at({ 2: 1, 6: 2, 18: 3 }, L), "short"); }
    if (name === "Druid") add("Wild Shape", L >= 2 ? 2 : 0, "short");
    if (name === "Fighter") { add("Second Wind", 1, "short"); add("Action Surge", at({ 2: 1, 17: 2 }, L), "short"); add("Indomitable", at({ 9: 1, 13: 2, 17: 3 }, L), "long"); }
    if (name === "Monk") add("Ki Points", L >= 2 ? L : 0, "short");
    if (name === "Paladin") { add("Lay on Hands (HP pool)", 5 * L, "long"); add("Channel Divinity", L >= 3 ? 1 : 0, "short"); }
    if (name === "Sorcerer") add("Sorcery Points", L >= 2 ? L : 0, "long");
    if (name === "Wizard") add("Arcane Recovery", 1, "long");
  }
  return out;
}

/** Whether a class's weapon proficiency text covers a weapon. */
export function weaponProficient(text: string, item: ItemInfo): boolean {
  if (!item.weapon) return false;
  // "You have proficiency with the battleaxe, handaxe, … and warhammer." → the list.
  const t = text.toLowerCase().replace(/[^,.]*proficiency with (?:the )?/g, "");
  const w = item.weapon;
  if (/martial weapons that have the ([a-z ]+) property/.test(t)) {
    const props = /martial weapons that have the ([a-z ]+) property/.exec(t)![1]!;
    if (w.martial && ((/finesse/.test(props) && w.finesse) || (/light/.test(props) && w.light))) return true;
  } else if ((/\bmartial\b/.test(t) || /all weapons/.test(t)) && w.martial) return true;
  if ((/\bsimple\b/.test(t) || /all weapons/.test(t)) && w.simple) return true;
  const n = item.name.toLowerCase().replace(/,.*$/, "");
  return t.split(/,|\band\b/).some((x) => {
    const p = x.trim().replace(/[.;:]+$/, "").replace(/s$/, "");
    return !!p && (n === p || n.startsWith(p) || p.startsWith(n));
  });
}

const DIE_UP = (dice: string, steps: number) => dice.replace(/^(\d+)d/, (_m, n) => `${Number(n) * steps}d`);
/**
 * Attacks from the weapons carried: the better of Strength and Dexterity for a Finesse weapon,
 * Dexterity for a ranged one, Strength otherwise; proficiency where the training covers it;
 * Archery and Dueling; the mastery property when it is one of the character's masteries. Plus an
 * Unarmed Strike (Martial Arts for a Monk) and the cantrips that make attacks or force a save.
 */
export function attacksFor(opts: {
  items: { name: string; info?: ItemInfo }[];
  scores: Record<AbilityKey, number>;
  prof: number;
  weapons: string;
  extraTraining: string[];
  styles: string[];
  masteries: string[];
  monkLevel: number;
  edition: "2024" | "2014";
  cantrips: SpellRules[];
  spellAttack: number;
  spellDc: number;
  level: number;
}): Attack[] {
  const m = (k: AbilityKey) => modifier(opts.scores[k]);
  const signedN = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
  const out: Attack[] = [];
  const seen = new Set<string>();
  const martialArts = martialArtsDie(opts.edition, opts.monkLevel);
  for (const it of opts.items) {
    const w = it.info?.weapon;
    if (!w || seen.has(it.info!.key)) continue;
    seen.add(it.info!.key);
    const proficient = [opts.weapons, ...opts.extraTraining].some((t) => weaponProficient(t, it.info!));
    // Monk weapons are melee weapons: simple ones without heavy or two-handed, plus the
    // shortsword (2014) or any light martial melee weapon (2024). A dart or a shortbow is not one.
    const melee = !w.ranged;
    const monkWeapon =
      !!opts.monkLevel && melee && !w.heavy && !w.twoHanded && (w.simple || (opts.edition === "2024" ? w.martial && w.light : /^shortsword$/i.test(it.info!.name)));
    const ability: AbilityKey = w.ranged && !w.thrown ? "dex" : w.finesse || monkWeapon ? (m("dex") >= m("str") ? "dex" : "str") : "str";
    let bonus = m(ability) + (proficient ? opts.prof : 0);
    if (w.ranged && opts.styles.includes("Archery")) bonus += 2;
    let dice = w.dice;
    if (monkWeapon && martialArts && Number(/d(\d+)/.exec(martialArts)![1]) > Number(/d(\d+)/.exec(dice)?.[1] ?? 0)) dice = martialArts;
    const dmgBonus = m(ability) + (!w.ranged && !w.twoHanded && opts.styles.includes("Dueling") ? 2 : 0);
    const notes = [
      w.range && (w.ranged || w.thrown) ? `${w.thrown && !w.ranged ? "thrown " : ""}${w.range} ft` : "reach 5 ft",
      w.versatile ? `versatile ${w.versatile}` : "",
      w.finesse ? "finesse" : "",
      w.light ? "light" : "",
      w.heavy ? "heavy" : "",
      w.twoHanded ? "two-handed" : "",
      w.mastery && opts.masteries.includes(it.info!.name) ? `mastery: ${w.mastery}` : "",
      proficient ? "" : "not proficient",
    ].filter(Boolean);
    out.push({ name: it.info!.name.slice(0, 120), bonus, damage: `${dice}${dmgBonus ? ` ${dmgBonus > 0 ? "+" : "−"} ${Math.abs(dmgBonus)}` : ""} ${w.type}`.trim().slice(0, 120), notes: notes.join(", ") });
  }
  // Unarmed Strike: 1 + Strength (2024 and 2014), or the Martial Arts die.
  const ua = martialArts ? (m("dex") >= m("str") ? "dex" : "str") : "str";
  out.push({ name: "Unarmed Strike", bonus: m(ua) + opts.prof, damage: martialArts ? `${martialArts} ${signedN(m(ua))} bludgeoning` : `${Math.max(1, 1 + m("str"))} bludgeoning`, notes: martialArts ? "Martial Arts" : "" });
  // Cantrips that attack or force a save, with their damage at this character level.
  const steps = opts.level >= 17 ? 4 : opts.level >= 11 ? 3 : opts.level >= 5 ? 2 : 1;
  for (const c of opts.cantrips) {
    const dmg = /(\d+d\d+)\s+(\w+)\s+damage/i.exec(c.desc);
    if (!dmg) continue;
    const attack = /spell attack/i.test(c.desc);
    const save = /(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw/i.exec(c.desc)?.[1];
    if (!attack && !save) continue;
    out.push({ name: c.name.slice(0, 120), bonus: attack ? opts.spellAttack : 0, damage: `${DIE_UP(dmg[1]!, steps)} ${dmg[2]!.toLowerCase()}`, notes: attack ? "spell attack" : `${save} save DC ${opts.spellDc}` });
  }
  return out.slice(0, 50);
}

/**
 * The Martial Arts die by Monk level. 2014 PHB p. 72: d4, d6 at 5, d8 at 11, d10 at 17.
 * 2024 (SRD 5.2.1 p. 50): d6, d8 at 5, d10 at 11, d12 at 17. "" for no Monk levels.
 */
export function martialArtsDie(edition: "2024" | "2014", monkLevel: number): string {
  if (!monkLevel) return "";
  const step = monkLevel >= 17 ? 3 : monkLevel >= 11 ? 2 : monkLevel >= 5 ? 1 : 0;
  return (edition === "2024" ? ["1d6", "1d8", "1d10", "1d12"] : ["1d4", "1d6", "1d8", "1d10"])[step]!;
}

/** The armour worn and shield carried, from the items, and the AC they give. */
export function armorClass(opts: { items: (ItemInfo | undefined)[]; scores: Record<AbilityKey, number>; armorText: string; extraTraining: string[]; unarmored: "barbarian" | "monk" | ""; styles: string[] }): { ac: number; worn?: ItemInfo; shield?: ItemInfo; warnings: string[]; parts: string[] } {
  const dex = modifier(opts.scores.dex);
  const t = `${opts.armorText} ${opts.extraTraining.join(" ")}`.toLowerCase();
  const trained = (c: string) => /all armor/.test(t) || new RegExp(`\\b${c}\\b`).test(t);
  const warnings: string[] = [];
  const armors = opts.items.filter((i): i is ItemInfo => !!i?.armor && i.armor.category !== "shield");
  const worn = armors
    .filter((a) => trained(a.armor!.category))
    .map((a) => ({ a, ac: a.armor!.base + (a.armor!.addDex ? (a.armor!.dexCap == null ? dex : Math.min(a.armor!.dexCap, dex)) : 0) }))
    .sort((x, y) => y.ac - x.ac)[0];
  for (const a of armors) if (!trained(a.armor!.category)) warnings.push(`${a.name}: no ${a.armor!.category} armor training, so it isn't worn.`);
  const shield = opts.items.find((i): i is ItemInfo => !!i?.armor && i.armor.category === "shield");
  const shieldOk = !!shield && (/shield/.test(t) || /all armor/.test(t));
  if (shield && !shieldOk) warnings.push("Shield: no shield training, so it isn't carried.");
  let ac = worn ? worn.ac : 10 + dex;
  // How the number is made up, part by part, for "explain this number".
  const plus = (n: number) => (n >= 0 ? `+ ${n}` : `− ${Math.abs(n)}`);
  const parts: string[] = worn
    ? [`${worn.a.armor!.base} (${worn.a.name})`, ...(worn.a.armor!.addDex ? [`${plus(worn.ac - worn.a.armor!.base)} (Dexterity${worn.a.armor!.dexCap != null ? `, at most ${worn.a.armor!.dexCap}` : ""})`] : [])]
    : ["10", `${plus(dex)} (Dexterity)`];
  if (!worn && opts.unarmored === "barbarian") {
    ac += modifier(opts.scores.con);
    parts.push(`${plus(modifier(opts.scores.con))} (Constitution, Unarmored Defense)`);
  }
  if (!worn && !shieldOk && opts.unarmored === "monk") {
    ac += modifier(opts.scores.wis);
    parts.push(`${plus(modifier(opts.scores.wis))} (Wisdom, Unarmored Defense)`);
  }
  if (shieldOk) {
    ac += 2;
    parts.push("+ 2 (Shield)");
  }
  if (worn && opts.styles.includes("Defense")) {
    ac += 1;
    parts.push("+ 1 (Defense)");
  }
  if (worn && worn.a.armor!.strength && opts.scores.str < worn.a.armor!.strength) warnings.push(`${worn.a.name} needs Strength ${worn.a.armor!.strength}: speed −10 ft while worn.`);
  return { ac, worn: worn?.a, shield: shieldOk ? shield : undefined, warnings, parts };
}

/** SRD 5.1's starting wealth by class (dice of 4 × multiplier), taken as the average. */
export const STARTING_WEALTH_2014: Record<string, number> = { Barbarian: 50, Bard: 125, Cleric: 125, Druid: 50, Fighter: 125, Monk: 13, Paladin: 125, Ranger: 125, Rogue: 100, Sorcerer: 75, Warlock: 100, Wizard: 100 };

/**
 * SRD 5.1's starting equipment ("(a) a greataxe or (b) any martial melee weapon"), as one choice
 * per line; "any … weapon" options ask which weapon.
 */
export function kit2014(text: string, items: Map<string, ItemInfo> | undefined, build: CharacterBuild, className: string): { choices: Choice[]; items: { name: string; quantity: number }[]; todo: string[]; issues: { text: string; field: string }[] } {
  const choices: Choice[] = [];
  const out: { name: string; quantity: number }[] = [];
  const todo: string[] = [];
  const issues: { text: string; field: string }[] = [];
  // "(if proficient)" is dropped: the attack list already says when a weapon isn't proficient.
  const lines = text
    .split(/\n+/)
    .map((l) => l.replace(/^[\s*•-]+/, "").replace(/\s*\(if proficient\)/gi, "").trim())
    .filter((l) => l && !/^you start with/i.test(l));
  const weaponsOf = (kind: string) =>
    [...(items?.values() ?? [])].filter((i) => {
      const w = i.weapon;
      if (!w) return false;
      const cat = /martial/.test(kind) ? w.martial : /simple/.test(kind) ? w.simple : true;
      const melee = /melee/.test(kind) ? !w.ranged : /ranged/.test(kind) ? w.ranged : true;
      return cat && melee;
    });
  const addText = (t: string, id: string) => {
    for (const part of t.split(/,|\band\b/)) {
      const p = part.trim().replace(/\.$/, "");
      if (!p) continue;
      if (/\bany\b/i.test(p) && /weapon/i.test(p)) {
        const n = /\btwo\b/i.test(p) ? 2 : 1;
        const kind = p.toLowerCase();
        const c: Choice = { id: `${id}:weapon`, group: `Starting equipment · ${className}`, label: `Starting equipment: ${p}`, count: n, options: weaponsOf(kind).map((w) => ({ value: w.name, label: w.name })) };
        choices.push(c);
        const got = (build.choices?.[c.id] ?? []).slice(0, n);
        if (got.length < n) {
          todo.push(`${c.label}: choose ${n - got.length}.`);
          issues.push({ text: todo.at(-1)!, field: `choice:${c.id}` });
        }
        for (const g of got) out.push({ name: g, quantity: 1 });
        continue;
      }
      if (/\bany\b|of your choice/i.test(p)) {
        out.push({ name: p.slice(0, 120), quantity: 1 });
        continue;
      }
      out.push(countedItem(p));
    }
  };
  lines.forEach((line, i) => {
    const parts = [...line.matchAll(/\(([a-c])\)\s*([^()]*?)(?=\s*(?:,?\s*or\s*)?\([a-c]\)|$)/gi)].map((m) => ({ key: m[1]!.toLowerCase(), text: m[2]!.replace(/,?\s*or\s*$/i, "").trim() }));
    if (parts.length < 2) {
      addText(line, `kit2014:${i}`);
      return;
    }
    const c: Choice = { id: `kit2014:${i}`, group: `Starting equipment · ${className}`, label: `Starting equipment ${i + 1}`, count: 1, options: parts.map((p) => ({ value: p.key, label: `(${p.key}) ${p.text}` })) };
    choices.push(c);
    const got = build.choices?.[c.id]?.[0];
    const chosen = parts.find((p) => p.key === got);
    if (!chosen) {
      todo.push(`${c.label}: choose (a)${parts.length > 2 ? ", (b) or (c)" : " or (b)"}.`);
      issues.push({ text: todo.at(-1)!, field: `choice:${c.id}` });
    } else addText(chosen.text, `kit2014:${i}`);
  });
  return { choices, items: out, todo, issues };
}
