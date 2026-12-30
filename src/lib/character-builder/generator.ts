/**
 * Quick character mode (owner, 2026-12-26: "a quick character mode with a strong and intricate
 * generator"). It makes a complete, legal, game-ready character from the same rules the step by
 * step builder checks: species (and lineage), background, class and subclass, ability scores
 * placed for the class, the background's or species' bonuses, class skills, every option
 * game-ready.ts asks for (feats, languages, tools, fighting styles, invocations…), improvements at
 * each level, spells, the starting equipment and a name. Anything the player fixed (a class, a
 * species, a level…) is kept; the rest is drawn with the given random source, so a seed repeats.
 *
 * Nothing here decides a rule: it proposes a build, runs buildSheet and fills whatever
 * buildSheet still lists, until nothing is left (or a few passes have gone by).
 */
import { characterName, storySeed } from "./names.ts";
import type { ItemInfo } from "./game-ready.ts";
import {
  ABILITIES,
  CALC_VERSION,
  STANDARD_ARRAY,
  blankBuild,
  buildSheet,
  castingAbility,
  modifier,
  equipmentOptions,
  improvementSlots,
  type AbilityKey,
  type BuildData,
  type BuildResult,
  type CharacterBuild,
  type ClassRules,
  type SpellRules,
} from "./rules.ts";
import type { BuilderData } from "./load.ts";

export type Rng = () => number;
/** A small seeded random source (mulberry32), so "the same seed" gives the same character. */
export function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T>(rows: readonly T[], rng: Rng): T => rows[Math.floor(rng() * rows.length)]!;
function sample<T>(rows: readonly T[], n: number, rng: Rng): T[] {
  const pool = [...rows];
  const out: T[] = [];
  while (out.length < n && pool.length) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]!);
  return out;
}

/** What the player fixed; everything else is drawn. */
export type QuickOptions = {
  edition: "2024" | "2014";
  level?: number;
  classKey?: string;
  subclassKey?: string;
  speciesKey?: string;
  lineageKey?: string;
  backgroundKey?: string;
  name?: string;
  /** "standard" (the standard array, placed for the class) or "rolled" (4d6, drop the lowest). */
  scores?: "standard" | "rolled";
  /** Take the starting gold instead of the kit, and spend it on the class's essentials. */
  gold?: boolean;
};

/**
 * Which abilities a class wants, best first: its casting ability or primary ability, then
 * Constitution, then Dexterity (armour class and initiative), then the rest.
 */
export function abilityOrder(cls: ClassRules | undefined): AbilityKey[] {
  const first: AbilityKey[] = [];
  const add = (k?: AbilityKey) => k && !first.includes(k) && first.push(k);
  if (cls) {
    add(castingAbility(cls));
    for (const k of cls.primaryAbilities.abilities) add(k);
    // A Paladin or Ranger also wants Strength or Dexterity for their weapon.
    if (cls.caster === "HALF" && !cls.primaryAbilities.abilities.includes("str") && !cls.primaryAbilities.abilities.includes("dex")) add(cls.name === "Ranger" ? "dex" : "str");
  }
  add("con");
  add("dex");
  for (const k of ["wis", "str", "cha", "int"] as AbilityKey[]) add(k);
  return first;
}

/** Six scores rolled 4d6: each row is its four dice, lowest (the dropped one) first. Highest total first. */
export function rollDice(rng: Rng): number[][] {
  const total = (d: number[]) => d[1]! + d[2]! + d[3]!;
  return Array.from({ length: 6 }, () => Array.from({ length: 4 }, () => 1 + Math.floor(rng() * 6)).sort((a, b) => a - b)).sort((a, b) => total(b) - total(a));
}

/** The data buildSheet needs for a build (species, lineage and background looked up by key). */
export function buildDataFor(build: CharacterBuild, data: BuilderData): BuildData {
  return {
    classes: data.classes,
    subclasses: data.subclasses,
    feats: data.feats,
    spells: data.spells,
    items: data.items,
    species: data.species.find((s) => s.key === build.species),
    lineage: build.lineage ? data.species.find((s) => s.key === build.lineage) : undefined,
    lineages: build.species ? data.species.filter((s) => s.parent === build.species) : [],
    background: data.backgrounds.find((b) => b.key === build.background),
  };
}

/**
 * Fill whatever the build still has to choose: choices game-ready.ts lists, spells, bonuses and
 * improvements. Picks already made are kept. Returns the finished build and its result.
 */
export function completeBuild(start: CharacterBuild, data: BuilderData, rng: Rng): { build: CharacterBuild; result: BuildResult } {
  let build: CharacterBuild = { ...start, choices: { ...(start.choices ?? {}) }, spells: { ...start.spells } };
  let result = buildSheet(build, buildDataFor(build, data));
  for (let pass = 0; pass < 8; pass++) {
    const next: CharacterBuild = { ...build, choices: { ...build.choices }, spells: { ...build.spells } };
    let changed = false;
    // Every listed choice (a new one can appear once another is made: a Versatile feat's own).
    for (const c of result.choices) {
      const have = (next.choices![c.id] ?? []).filter((v) => c.options.some((o) => o.value === v));
      if (have.length >= c.count) continue;
      // An option whose prerequisite isn't met (an invocation without its pact) is left alone.
      const fresh = c.options.filter((o) => !have.includes(o.value) && !o.blocked);
      // Try a few draws and keep the one that leaves the fewest warnings (no chain mail for a
      // weak cleric, no heavy weapon a halfling can't swing well).
      let best: string[] = [];
      let fewest = Infinity;
      for (let attempt = 0; attempt < (c.options.length <= 3 ? c.options.length : 3); attempt++) {
        const draw = c.options.length <= 3 && c.count === 1 ? [fresh[attempt]?.value ?? ""].filter(Boolean) : sample(fresh, c.count - have.length, rng).map((o) => o.value);
        const trial = { ...next, choices: { ...next.choices, [c.id]: [...have, ...draw] } };
        const n = buildSheet(trial, buildDataFor(trial, data)).warnings.length;
        if (n < fewest) { fewest = n; best = draw; }
      }
      next.choices![c.id] = [...have, ...best];
      changed = true;
    }
    // Spells, per class: what buildSheet says the class needs, from the class's own SRD list.
    for (const need of result.spellNeeds) {
      const cls = data.classes.get(need.classKey);
      if (!cls || !need.counted) continue;
      // A pick of the generator's own that a later choice now prepares for free (a land's circle
      // spell, chosen before the land was) goes back for another; the player's own picks stay.
      const mine = new Set(start.spells[need.classKey] ?? []);
      const before = (next.spells[need.classKey] ?? []).length;
      const chosen = (next.spells[need.classKey] ?? []).map((k) => data.spells.get(k)).filter((s): s is SpellRules => !!s && (mine.has(s.key) || !result.alreadyPrepared.includes(s.key)));
      if (chosen.length !== before) {
        next.spells[need.classKey] = chosen.map((s) => s.key);
        changed = true;
      }
      // Not a spell a feature already prepares (a domain or oath spell): that would waste the pick.
      const pool = [...data.spells.values()].filter((s) => !s.book && s.classes.includes(cls.name) && !chosen.some((c) => c.key === s.key) && !result.granted.some((g) => g.spell.key === s.key));
      const cantrips = chosen.filter((s) => s.level === 0).length;
      const levelled = chosen.filter((s) => s.level > 0).length;
      // Favour the highest levels the character can cast, as a player usually would, with some
      // lower staples mixed in.
      const castable = pool.filter((s) => s.level > 0 && s.level <= need.maxLevel).sort((a, b) => b.level - a.level || (rng() < 0.5 ? -1 : 1));
      const add = [...sample(pool.filter((s) => s.level === 0), Math.max(0, need.cantrips - cantrips), rng), ...sample(castable.slice(0, Math.max(0, need.prepared - levelled) * 3), Math.max(0, need.prepared - levelled), rng)];
      if (add.length) {
        next.spells[need.classKey] = [...chosen.map((s) => s.key), ...add.map((s) => s.key)];
        changed = true;
      }
      // A spellbook: the prepared spells, then others the class can cast, up to the book's size.
      if (need.book) {
        const prepared = [...chosen, ...add].filter((s) => s.level > 0).map((s) => s.key);
        const had = (next.spellbook?.[need.classKey] ?? []).filter((k) => !prepared.includes(k));
        // Two level 3 spells first (a Wizard's Signature Spells come from the book), then the lowest levels.
        const spare = castable.filter((s) => !prepared.includes(s.key) && !had.includes(s.key)).sort((a, b) => a.level - b.level || (rng() < 0.5 ? -1 : 1));
        const thirds = spare.filter((s) => s.level === 3).slice(0, 2);
        const others = [...thirds, ...spare.filter((s) => !thirds.includes(s))];
        const book = [...prepared, ...had, ...others.map((s) => s.key)].slice(0, Math.max(need.book, prepared.length));
        const before = next.spellbook?.[need.classKey] ?? [];
        if (book.length !== before.length || book.some((k, i) => k !== before[i])) {
          next.spellbook = { ...next.spellbook, [need.classKey]: book };
          changed = true;
        }
      }
    }
    if (!changed) break;
    build = next;
    result = buildSheet(build, buildDataFor(build, data));
  }
  return { build, result };
}

/** A complete random character. */
/** The ammunition a weapon fires: bolts for a crossbow, arrows for a bow, bullets for a sling, needles for a blowgun. */
export function ammunitionFor(weapon: string, items: ItemInfo[]): ItemInfo | undefined {
  const kind = /crossbow/i.test(weapon) ? /bolt/i : /bow/i.test(weapon) ? /^arrows?\b/i : /^sling/i.test(weapon) ? /sling/i : /blowgun/i.test(weapon) ? /needle/i : null;
  return kind ? items.find((i) => !i.weapon && kind.test(i.name) && !/^case\b|quiver/i.test(i.name) && (!/sling/i.test(weapon) || /bullet/i.test(i.name))) : undefined;
}

/**
 * The spellcasting focuses a core class can use (2014 PHB class entries and p. 151; SRD 5.2.1
 * class entries): arcane for Sorcerer, Warlock and Wizard; a holy symbol for Cleric and Paladin;
 * a druidic focus for Druid and, in the 2024 rules, Ranger; a musical instrument for Bard.
 */
export function focusesFor(cls: ClassRules, items: ItemInfo[]): ItemInfo[] {
  const kind: RegExp | null = /^(Sorcerer|Warlock|Wizard)$/.test(cls.name)
    ? /^(arcane focus\b.*|crystal|orb|rod|staff|wand)$/i
    : /^(Cleric|Paladin)$/.test(cls.name)
      ? /^(holy symbol\b.*|amulet|emblem|reliquary)$/i
      : cls.name === "Druid" || (cls.name === "Ranger" && cls.rules === "2024")
        ? /^(druidic focus\b.*|sprig of mistletoe|totem|wooden staff|yew wand)$/i
        : null;
  if (kind) return items.filter((i) => !i.weapon && kind.test(i.name));
  return cls.name === "Bard" ? items.filter((i) => /musical instrument/i.test(i.category)) : [];
}

export function quickCharacter(data: BuilderData, opts: QuickOptions, rng: Rng = Math.random): { build: CharacterBuild; result: BuildResult; notes: string[] } {
  const srd = <T extends { book: string }>(rows: T[]) => rows.filter((r) => !r.book);
  const classes = srd([...data.classes.values()]);
  const cls = (opts.classKey && data.classes.get(opts.classKey)) || pick(classes, rng);
  const level = Math.max(1, Math.min(20, Math.round(opts.level ?? 1)));
  const roots = srd(data.species.filter((s) => !s.parent));
  const species = data.species.find((s) => s.key === opts.speciesKey) ?? pick(roots, rng);
  const lineages = data.species.filter((s) => s.parent === species.key);
  const lineage = data.species.find((s) => s.key === opts.lineageKey) ?? (lineages.length ? pick(lineages, rng) : undefined);
  const background = data.backgrounds.find((b) => b.key === opts.backgroundKey) ?? pick(srd(data.backgrounds), rng);
  const subclasses = srd([...data.subclasses.values()].filter((s) => s.classKey === cls.key));
  const subclass = cls.subclassLevel && level >= cls.subclassLevel ? (opts.subclassKey ?? (subclasses.length ? pick(subclasses, rng).key : undefined)) : undefined;

  // Scores: the best values in the abilities the class leans on.
  const order = abilityOrder(cls);
  const dice = opts.scores === "rolled" ? rollDice(rng) : undefined;
  const values = dice ? dice.map((d) => d[1]! + d[2]! + d[3]!) : [...STANDARD_ARRAY];
  const base = Object.fromEntries(order.map((k, i) => [k, values[i]!])) as Record<AbilityKey, number>;

  // Bonuses: 2024's background (+2 to the best of its three, +1 to the next); 2014's species choice.
  const bonuses: Partial<Record<AbilityKey, number>> = {};
  if (opts.edition === "2024") {
    // A background from an older book lists no abilities: then any two may be raised.
    const ranked = [...(background.abilities.length ? background.abilities : order)].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    bonuses[ranked[0]!] = 2;
    if (ranked[1]) bonuses[ranked[1]] = 1;
  } else {
    const choice = lineage?.bonusChoice ?? species.bonusChoice;
    const fixed = (k: AbilityKey) => (species.bonuses[k] ?? 0) + (lineage?.bonuses[k] ?? 0);
    if (choice) for (const k of order.filter((k) => !fixed(k)).slice(0, choice.count)) bonuses[k] = choice.amount;
  }

  const total = (k: AbilityKey) => base[k] + (bonuses[k] ?? 0) + (opts.edition === "2014" ? (species.bonuses[k] ?? 0) + (lineage?.bonuses[k] ?? 0) : 0);
  // Improvements: +2 to the first ability below 20, else a +1/+1 spread; an Epic Boon gets a feat.
  const build0: CharacterBuild = {
    ...blankBuild(),
    edition: opts.edition,
    name: opts.name?.trim() || characterName(species.name, rng),
    species: species.key,
    lineage: lineage?.key,
    background: background.key,
    classes: [{ key: cls.key, levels: level, subclass }],
    scores: { method: opts.scores === "rolled" ? "rolled" : "standard", base, ...(dice ? { rolls: dice } : {}) },
    bonuses,
    classSkills: sample(cls.skills.from.filter((s) => !background.skills.includes(s)), cls.skills.count, rng),
    classEquipment: opts.gold ? goldOption(cls) : "A",
    backgroundEquipment: opts.gold && opts.edition === "2024" ? "B" : "A",
  };
  const raised: Partial<Record<AbilityKey, number>> = {};
  const featPool = [...data.feats.values()].filter((f) => !f.book);
  build0.improvements = improvementSlots(build0, data.classes).map((s) => {
    const epic = featPool.filter((f) => /epic boon/i.test(f.type));
    if (s.epic && epic.length) {
      const f = pick(epic, rng);
      return { slot: s.slot, kind: "feat" as const, feat: f.key, featAbility: f.abilityChoice.find((k) => order.includes(k)) };
    }
    const now = (k: AbilityKey) => total(k) + (raised[k] ?? 0);
    const target = order.find((k) => now(k) <= 18);
    if (target) {
      raised[target] = (raised[target] ?? 0) + 2;
      return { slot: s.slot, kind: "asi" as const, asi: { [target]: 2 } };
    }
    const two = order.filter((k) => now(k) < 20).slice(0, 2);
    for (const k of two) raised[k] = (raised[k] ?? 0) + 1;
    return { slot: s.slot, kind: "asi" as const, asi: Object.fromEntries(two.map((k) => [k, 1])) };
  });
  const done = completeBuild(build0, data, rng);
  const made = opts.gold ? shopFor(done.build, data, rng) : done;
  // Why the suggestion looks the way it does, for the player to read and overrule.
  const names = (keys: AbilityKey[]) => keys.map((k) => ABILITIES.find((a) => a.key === k)!.name).join(", then ");
  const notes = [
    `Ability scores: ${opts.scores === "rolled" ? "rolled 4d6 six times, dropping the lowest die" : "the standard array"}, highest in ${names(order.slice(0, 2))}, which a ${cls.name} leans on.`,
    Object.keys(bonuses).length
      ? `${opts.edition === "2024" ? `${background.name}'s` : `${(lineage ?? species).name}'s`} ability bonuses: ${Object.entries(bonuses).map(([k, v]) => `+${v} ${ABILITIES.find((a) => a.key === k)!.name}`).join(", ")}.`
      : "",
    made.build.improvements.length ? "Improvements: +2 to the class's first ability until it reaches 20, then the next; an Epic Boon where the level grants one." : "",
    made.result.spellNeeds.length ? `Spells: from the ${cls.name} list, favouring the highest levels this character can cast.` : "",
    opts.gold ? "Equipment: the starting gold, spent on the best armor the class can wear, a weapon with its ammunition, a spellcasting focus and a pack." : "Equipment: the class's and background's first kit.",
    `Name: made to sound ${species.name}.`,
  ].filter(Boolean);
  return { ...made, notes };
}

/** The story seed as the sheet keeps it. */
export function storyText(name: string, rng: Rng = Math.random): string {
  const seed = storySeed(name, rng);
  return [`Trait: ${seed.trait}`, `Ideal: ${seed.ideal}`, `Bond: ${seed.bond}`, `Flaw: ${seed.flaw}`, `Hook: ${seed.hook}`].join("\n");
}

/** What the player fixed before asking for a quick character, in words ("Wizard", "level 5"). */
export function lockedParts(data: BuilderData, opts: QuickOptions): string[] {
  return [
    opts.classKey ? (data.classes.get(opts.classKey)?.name ?? "") : "",
    `level ${Math.max(1, Math.min(20, Math.round(opts.level ?? 1)))}`,
    opts.speciesKey ? (data.species.find((s) => s.key === opts.speciesKey)?.name ?? "") : "",
    opts.backgroundKey ? (data.backgrounds.find((b) => b.key === opts.backgroundKey)?.name ?? "") : "",
    opts.gold ? "starting gold" : "",
    opts.scores === "rolled" ? "rolled scores" : "",
  ].filter(Boolean);
}

/**
 * A quick character from a recorded seed: the build carries the seed and the fixed parts, so
 * the same suggestion can be made again and a reroll keeps what the player fixed.
 */
export function quickFromSeed(data: BuilderData, opts: QuickOptions, seed: number): { build: CharacterBuild; result: BuildResult; notes: string[] } {
  const rng = seeded(seed);
  const made = quickCharacter(data, opts, rng);
  const { edition: _edition, name: _name, ...options } = opts;
  const build: CharacterBuild = {
    ...made.build,
    story: storyText(made.build.name, rng),
    // The seed makes the same suggestion again only under the same rules, so those are named too.
    quick: { seed, rev: CALC_VERSION, locked: lockedParts(data, opts), options: { ...options, level: Math.max(1, Math.min(20, Math.round(opts.level ?? 1))) } },
  };
  return { build, result: buildSheet(build, buildDataFor(build, data)), notes: made.notes };
}

/** The class option that is all gold ("B" in 2024, "GOLD" for the 2014 rolled wealth). */
function goldOption(cls: ClassRules): string {
  if (cls.rules === "2014") return "GOLD";
  // The 2024 option that is nothing but gold: "(C) 155 GP".
  const options = equipmentOptions(cls.equipment);
  return Object.keys(options).find((k) => /^\d+\s*GP$/i.test(options[k]!.trim())) ?? "A";
}

/** "2d6" → 7. */
const average = (dice: string) => {
  const m = /(\d+)d(\d+)/.exec(dice);
  return m ? (Number(m[1]) * (Number(m[2]) + 1)) / 2 : 0;
};

/**
 * With gold instead of a kit, buy the essentials the class's kit would have given: its best
 * trained armour, a shield if it can use one, a main weapon it is proficient with, a pack, and a
 * spellcasting focus; never more than the budget.
 */
export function shopFor(build: CharacterBuild, data: BuilderData, rng: Rng): { build: CharacterBuild; result: BuildResult } {
  const first = buildSheet(build, buildDataFor(build, data));
  const cls = data.classes.get(build.classes[0]!.key);
  const items = [...(data.items?.values() ?? [])];
  let left = first.budget.copper;
  const basket: { name: string; quantity: number }[] = [];
  const buy = (name: string | undefined, quantity = 1) => {
    const it = name && items.find((i) => i.name === name);
    if (!it || it.copper * quantity > left) return;
    basket.push({ name: it.name, quantity });
    left -= it.copper * quantity;
  };
  const armorText = (cls?.armor ?? "").toLowerCase();
  const scores = first.scores;
  const dex = modifier(scores.dex);
  const armours = items
    .filter((i) => i.armor && i.armor.category !== "shield" && armorText.includes(i.armor.category))
    .filter((i) => !i.armor!.strength || scores.str >= i.armor!.strength)
    .map((i) => ({ i, ac: i.armor!.base + (i.armor!.addDex ? Math.min(dex, i.armor!.dexCap ?? 99) : 0) }))
    .sort((a, b) => b.ac - a.ac || a.i.copper - b.i.copper);
  const affordable = armours.find((a) => a.i.copper <= left * 0.6);
  buy(affordable?.i.name);
  const weaponText = (cls?.weapons ?? "").toLowerCase();
  const ranged = scores.dex > scores.str;
  const weapons = items
    .filter((i) => i.weapon && (/martial/.test(weaponText) ? true : i.weapon.simple))
    .filter((i) => (ranged ? i.weapon!.finesse || i.weapon!.ranged : !i.weapon!.ranged && !i.weapon!.finesse))
    .sort((a, b) => average(b.weapon!.dice) - average(a.weapon!.dice) || a.copper - b.copper);
  const main = weapons.find((w) => w.copper <= left);
  buy(main?.name);
  if (main && !main.weapon!.twoHanded && /shield/.test(armorText)) buy("Shield");
  // Ammunition that fits the weapon, a lot of it (or twenty loose pieces where it's sold singly).
  const ammo = main && ammunitionFor(main.name, items);
  if (ammo) buy(ammo.name, /\(\d+\)\s*$/.test(ammo.name) ? 1 : 20);
  // A spellcasting focus the class can use; a component pouch serves any of them.
  if (cls && cls.caster !== "NONE") {
    const fits = focusesFor(cls, items).filter((i) => i.copper <= left);
    buy((fits.length ? pick(fits, rng) : items.find((i) => /^component pouch$/i.test(i.name)))?.name);
  }
  buy(items.find((i) => /explorer'?s pack/i.test(i.name))?.name);
  const next = { ...build, purchases: basket };
  return completeBuild(next, data, rng);
}

