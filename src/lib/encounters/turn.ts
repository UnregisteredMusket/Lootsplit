// The "current turn" screen's rules (owner's design document, 2026-12-18): action points per
// turn under three sets of rules, the multi-attack penalty, attacks read from a stat block or a
// character sheet, and an attack roll against a target's AC. Pure functions; the DM stays in
// control ("a tool, not a game"): nothing here refuses an action, it only counts and notes.
/**
 * Virtual Mode is off for encounters (owner, 2026-12-18 22:02 ET: "Turn off virtual mode for the
 * encounter system for now. It is not ready for use. For future development treat this feature as
 * a pen and paper DM encounter manager only."). While false, combat never rolls: no attack or
 * spell rolls on the current turn screen, no Roll enemy initiative, no Roll button on a player's
 * initiative request, whatever the person's roll mode is elsewhere in the app. The code behind it
 * is kept; turning it back on is the owner's decision.
 */
export const ENCOUNTER_VIRTUAL_MODE: boolean = false;
export const TURN_RULES = ["5e", "pathfinder", "custom"] as const;
export type TurnRules = (typeof TURN_RULES)[number];
export const TURN_RULES_LABEL: Record<TurnRules, string> = {
  "5e": "5e",
  pathfinder: "Pathfinder",
  custom: "Custom",
};
/** What is counted during one creature's turn. Cleared when the turn ends. */
export type TurnState = { spent: string[]; attacks: number };
export const EMPTY_TURN: TurnState = { spent: [], attacks: 0 };
export type TurnPoint = { id: string; label: string };

/**
 * The action points of one turn.
 * - 5e: an Action, a Bonus action, Movement and a Reaction.
 * - Pathfinder: three Actions and a Reaction.
 * - Custom (the owner's system): four in all, one of them the dedicated Movement action.
 */
export function turnPoints(rules: TurnRules): TurnPoint[] {
  if (rules === "5e")
    return [
      { id: "action", label: "Action" },
      { id: "bonus", label: "Bonus action" },
      { id: "move", label: "Movement" },
      { id: "reaction", label: "Reaction" },
    ];
  const actions = ["a1", "a2", "a3"].map((id) => ({ id, label: "Action" }));
  return rules === "pathfinder"
    ? [...actions, { id: "reaction", label: "Reaction" }]
    : [{ id: "move", label: "Movement" }, ...actions];
}

/** Custom allows three attacks in a turn. The others set no number. */
export const CUSTOM_MAX_ATTACKS = 3;
const PENALTIES = [0, -5, -10];
/**
 * The multi-attack penalty for the next attack. 5e has none. Pathfinder: -0, -5, then -10.
 * Custom: -0, -5, -10, and each extra attack feature removes the following penalty in order
 * (one feature: -0, -0, -10; two: none).
 */
export function attackPenalty(rules: TurnRules, attacksMade: number, extraAttacks = 0): number {
  if (rules === "5e") return 0;
  const at = Math.min(Math.max(0, attacksMade), 2);
  if (rules === "custom" && at >= 1 && at <= Math.max(0, extraAttacks)) return 0;
  return PENALTIES[at];
}

export type TurnUse = "attack" | "action" | "item" | "move";
const firstFree = (state: TurnState, ids: readonly string[]) => ids.find((id) => !state.spent.includes(id)) ?? null;
/**
 * Records one use. Returns the new count, the point it used (if any) and a note for the DM when
 * the rules would not allow it. It never refuses: the DM decides.
 */
export function spend(rules: TurnRules, state: TurnState, use: TurnUse): { state: TurnState; point: string | null; note: string } {
  const attacks = state.attacks + (use === "attack" ? 1 : 0);
  let point: string | null,
    note = "";
  if (rules === "5e") {
    if (use === "move") point = firstFree(state, ["move"]);
    else point = firstFree(state, ["action"]);
    // Further attacks in a turn are part of the same Action (Extra Attack, Multiattack).
    if (!point && use !== "attack") note = use === "move" ? "Movement is already used this turn." : "The Action is already used this turn.";
  } else {
    const general = ["a1", "a2", "a3"];
    point = rules === "custom" && use === "move" ? firstFree(state, ["move", ...general]) : firstFree(state, general);
    if (!point) note = "No action points are left this turn.";
    else if (rules === "custom" && use === "attack" && attacks > CUSTOM_MAX_ATTACKS)
      note = `That is attack ${attacks} this turn; Custom allows ${CUSTOM_MAX_ATTACKS}.`;
    if (!point && rules === "custom" && use === "attack" && attacks > CUSTOM_MAX_ATTACKS)
      note = `No action points are left, and that is attack ${attacks} this turn; Custom allows ${CUSTOM_MAX_ATTACKS}.`;
  }
  return { state: { spent: point ? [...state.spent, point] : state.spent, attacks }, point, note };
}
/** The DM marks one point used or not used by hand. */
export function togglePoint(state: TurnState, id: string): TurnState {
  return { ...state, spent: state.spent.includes(id) ? state.spent.filter((p) => p !== id) : [...state.spent, id] };
}

export type TurnAttack = {
  name: string;
  /** The bonus to hit; null when the text gives none (the DM rolls or types the damage). */
  toHit: number | null;
  /** Each damage part as a dice formula ("1d6+2") or a fixed number ("1"), with its type. */
  damage: { dice: string; type: string }[];
};
const DICE = /^(\d{1,2})?d(\d{1,4})([+-]\d{1,4})?$|^\d{1,4}$/i;
const clean = (dice: string) => dice.replace(/\s/g, "").replace(/−/g, "-");
/**
 * Attacks in a stat block's text, as the enemy index and the stat block import write it: one
 * "Name: description" paragraph per trait or action. Reads SRD 5.1 ("+4 to hit … Hit: 5 (1d6 + 2)
 * slashing damage") and SRD 5.2 ("Attack Roll: +4 … Hit: 5 (1d6 + 2) Slashing damage") wording.
 */
export function attacksFromText(text: string): TurnAttack[] {
  const attacks: TurnAttack[] = [];
  for (const paragraph of text.split(/\n\s*\n|\n(?=[^\n:]{1,80}: )/)) {
    const m = /^\s*([^:\n]{1,80}):\s*([\s\S]+)$/.exec(paragraph);
    if (!m) continue;
    const body = m[2];
    const hit = /([+-−]\s?\d{1,3})\s+to hit/i.exec(body) ?? /Attack Roll:\s*([+-−]\s?\d{1,3})/i.exec(body);
    if (!hit) continue;
    const after = body.slice(body.search(/\bHit:/i) >= 0 ? body.search(/\bHit:/i) : body.length);
    const damage: TurnAttack["damage"] = [];
    for (const part of after.matchAll(/(\d{1,4})\s*(?:\(([^)]{1,30})\))?\s+([A-Za-z]{3,20})\s+damage/g)) {
      const dice = clean(part[2] ?? part[1]);
      if (DICE.test(dice)) damage.push({ dice, type: part[3].toLowerCase() });
      if (damage.length >= 4) break;
    }
    attacks.push({ name: m[1].trim(), toHit: Number(clean(hit[1])), damage });
    if (attacks.length >= 20) break;
  }
  return attacks;
}
/** A character sheet's attacks. Damage the sheet writes another way is left for the DM to type. */
export function attacksFromSheet(rows: readonly { name: string; bonus: number; damage: string }[]): TurnAttack[] {
  return rows.slice(0, 50).map((a) => {
    const m = /^\s*((?:\d{1,2})?d\d{1,4}\s*(?:[+-−]\s*\d{1,4})?|\d{1,4})\s*([A-Za-z]{3,20})?/.exec(a.damage);
    const dice = m ? clean(m[1]) : "";
    return {
      name: a.name,
      toHit: Number.isSafeInteger(a.bonus) ? a.bonus : null,
      damage: dice && DICE.test(dice) ? [{ dice, type: (m![2] ?? "").toLowerCase() }] : [],
    };
  });
}

/** The six ability scores written in a stat block ("STR 8 (-1) DEX 14 (+2) …"), when present. */
export function scoresFromText(text: string): Record<string, number> | null {
  const scores: Record<string, number> = {};
  for (const key of ["str", "dex", "con", "int", "wis", "cha"]) {
    const m = new RegExp(`\\b${key}\\w*\\s*:?\\s*(\\d{1,2})\\b`, "i").exec(text);
    if (!m) return null;
    scores[key] = Number(m[1]);
  }
  return scores;
}

export type AttackResult = {
  d20: number;
  total: number;
  outcome: "miss" | "hit" | "critical";
  damage: number;
  parts: { amount: number; type: string }[];
};
/**
 * One attack against a target's AC (Virtual Mode). `roll(sides)` returns 1 to `sides`.
 * - 5e and Custom: a natural 1 misses, a natural 20 is a critical hit (damage dice rolled twice).
 * - Pathfinder: 10 or more above the AC is a critical hit, a natural 20 makes the result one
 *   step better and a natural 1 one step worse; a critical hit doubles the damage.
 */
export function resolveAttack(
  rules: TurnRules,
  attack: TurnAttack,
  penalty: number,
  ac: number,
  roll: (sides: number) => number,
): AttackResult {
  const d20 = roll(20);
  const total = d20 + (attack.toHit ?? 0) + penalty;
  let outcome: AttackResult["outcome"];
  if (rules === "pathfinder") {
    let degree = total >= ac + 10 ? 2 : total >= ac ? 1 : 0;
    if (d20 === 20) degree = Math.min(2, degree + 1);
    if (d20 === 1) degree = Math.max(0, degree - 1);
    outcome = degree === 2 ? "critical" : degree === 1 ? "hit" : "miss";
  } else outcome = d20 === 1 ? "miss" : d20 === 20 ? "critical" : total >= ac ? "hit" : "miss";
  const parts: AttackResult["parts"] = [];
  if (outcome !== "miss")
    for (const part of attack.damage) {
      const m = /^(\d{1,2})?d(\d{1,4})([+-]\d{1,4})?$/i.exec(part.dice);
      let amount: number;
      if (!m) amount = Number(part.dice) * (outcome === "critical" && rules === "pathfinder" ? 2 : 1);
      else {
        const count = Math.min(40, Number(m[1] || 1)),
          sides = Number(m[2]),
          bonus = Number(m[3] || 0);
        const dice = count * (outcome === "critical" && rules !== "pathfinder" ? 2 : 1);
        amount = bonus;
        for (let i = 0; i < dice; i++) amount += roll(sides);
        if (outcome === "critical" && rules === "pathfinder") amount *= 2;
      }
      parts.push({ amount: Math.max(0, amount), type: part.type });
    }
  return { d20, total, outcome, damage: parts.reduce((sum, p) => sum + p.amount, 0), parts };
}

/** Spell slots of one level, as a character sheet keeps them. */
export type SpellSlot = { level: number; max: number; used: number };
/**
 * Spell slots written in a stat block: "1st level (4 slots)" (SRD 5.1 and 5.2 Spellcasting) or
 * "(2 5th-level slots)". None used yet. One row per level, lowest first.
 */
export function slotsFromText(text: string): SpellSlot[] {
  const byLevel = new Map<number, number>();
  for (const m of text.matchAll(/\b([1-9])(?:st|nd|rd|th)[- ]level\s*\((\d{1,2})\s+slots?\)/gi))
    if (!byLevel.has(Number(m[1]))) byLevel.set(Number(m[1]), Number(m[2]));
  for (const m of text.matchAll(/\((\d{1,2})\s+([1-9])(?:st|nd|rd|th)[- ]level\s+slots?\)/gi))
    if (!byLevel.has(Number(m[2]))) byLevel.set(Number(m[2]), Number(m[1]));
  return [...byLevel]
    .filter(([, max]) => max >= 1 && max <= 99)
    .sort((a, b) => a[0] - b[0])
    .map(([level, max]) => ({ level, max, used: 0 }));
}
/** One slot of a level used (+1) or given back (-1), kept between none and the maximum. */
export function changeSlot(slots: readonly SpellSlot[], level: number, delta: 1 | -1): SpellSlot[] {
  return slots.map((s) => (s.level === level ? { ...s, used: Math.max(0, Math.min(s.max, s.used + delta)) } : s));
}

/** What the current turn screen reads from a party character's sheet beyond scores and attacks. */
export type SheetDetails = {
  /** "Level 5 Wood Elf Ranger". */
  summary: string;
  proficiency: number;
  tempHp: number;
  inspiration: boolean;
  /** Saving throw bonuses, STR to CHA; `trained` marks the proficient ones. */
  saves: { key: string; bonus: number; trained: boolean }[];
  /** Spell attack bonus and save DC; null when the sheet has no spells. */
  spellAttack: number | null;
  spellDc: number | null;
  passivePerception: number;
  spells: { name: string; level: number; prepared: boolean; formula: string; description: string }[];
  resources: { name: string; max: number; current: number }[];
  features: string;
  /** Each attack's notes, by attack name. */
  attackNotes: Record<string, string>;
};
type SheetLike = {
  species: string;
  classes: string;
  level: number;
  scores: Record<string, number>;
  proficiency: number;
  saves: Record<string, { rank: number; extra: number }>;
  skills: Record<string, { rank: number; extra: number }>;
  tempHp: number;
  inspiration: boolean;
  spellAbility: string;
  spellAttackExtra: number;
  spellDcExtra: number;
  attacks: readonly { name: string; notes: string }[];
  spells: readonly { name: string; level: number; prepared: boolean; formula: string; description: string }[];
  resources: readonly { name: string; max: number; current: number }[];
  features: string;
};
const mod = (score: number) => Math.floor(((score ?? 10) - 10) / 2);
/** A party character's sheet as the current turn screen shows it. The sheet is the source. */
export function sheetDetails(s: SheetLike): SheetDetails {
  const casting = mod(s.scores[s.spellAbility]) + s.proficiency;
  const perception = s.skills.Perception ?? s.skills.perception ?? { rank: 0, extra: 0 };
  // Cantrips and prepared spells first, by level then name; unprepared ones stay listed after.
  const spells = [...s.spells].sort(
    (a, b) => Number(b.prepared || b.level === 0) - Number(a.prepared || a.level === 0) || a.level - b.level || a.name.localeCompare(b.name),
  );
  return {
    summary: [`Level ${s.level}`, s.species, s.classes].filter((part) => String(part).trim()).join(" "),
    proficiency: s.proficiency,
    tempHp: s.tempHp,
    inspiration: s.inspiration,
    saves: ["str", "dex", "con", "int", "wis", "cha"].map((key) => {
      const t = s.saves[key] ?? { rank: 0, extra: 0 };
      return { key, bonus: mod(s.scores[key]) + t.rank * s.proficiency + t.extra, trained: t.rank > 0 };
    }),
    spellAttack: s.spells.length ? casting + s.spellAttackExtra : null,
    spellDc: s.spells.length ? 8 + casting + s.spellDcExtra : null,
    passivePerception: 10 + mod(s.scores.wis) + perception.rank * s.proficiency + perception.extra,
    spells,
    resources: s.resources.filter((r) => r.max > 0),
    features: s.features,
    attackNotes: Object.fromEntries(s.attacks.filter((a) => a.notes.trim()).map((a) => [a.name, a.notes])),
  };
}

/** One named trait or action of a stat block, as written. */
export type StatEntry = {
  name: string;
  text: string;
  /** "Bonus action", "Reaction" or "Legendary action", when the stat block lists it under that heading. */
  note?: string;
};
/** A stat block's attack with where it reaches ("reach 5 ft.", "range 80/320 ft."), when written. */
export type StatAttack = TurnAttack & { detail: string };
/**
 * What a creature's stat block text says it can do, for reading while the DM runs the fight:
 * attacks (anything with a bonus to hit), its other actions, and its features (traits).
 */
export type StatReference = { attacks: StatAttack[]; actions: StatEntry[]; features: StatEntry[] };

const SECTION = /^(traits|features|special traits|actions|bonus actions|reactions|legendary actions|mythic actions|lair actions)\s*:?$/i;
// Lines of a pasted stat block's heading: never a trait or an action.
const HEADER =
  /^(armor class|ac|hit points|hp|speed|str|dex|con|int|wis|cha|saving throws|saves|skills|senses|languages|challenge|cr|proficiency bonus|initiative|gear|damage (resistances|immunities|vulnerabilities)|condition immunities|resistances|immunities|vulnerabilities)\b/i;
// Sentence openers inside a description that a wrapped line can start with: not a new entry.
const NOT_A_NAME =
  /^(hit|miss|hit or miss|failure|success|failure or success|first failure|second failure|trigger|response|melee|ranged|melee or ranged|at will|cantrips? \(|constant|\d+\s*\/\s*day|\d+(st|nd|rd|th)[ -]level|the |it |each |if |on a |a |an )/i;
const ENTRY = /^([A-Z][^.:\n]{0,70}?(?:\([^)\n]{0,40}\))?)\s*[.:]\s+(\S.*)$/;

/**
 * Reads the notes of a combatant from any of the three ways a creature arrives (owner,
 * 2026-12-22: imported statblocks and creatures from the index and Open5e must all show):
 * - the enemy index and Open5e write one "Name: description" paragraph per trait, then per action;
 * - a pasted or imported stat block is the printed text: heading lines, then "Name. Description"
 *   entries, often under "Actions", "Reactions" and similar headings (SRD 5.1 and 5.2 wording).
 * `traitNames` (the bundled SRD entry's traits) settles which entries are features when the text
 * has no headings. Nothing is guessed into numbers: an entry without a bonus to hit is shown as
 * written.
 */
export function referenceFromText(text: string, traitNames?: readonly string[]): StatReference {
  const out: StatReference = { attacks: [], actions: [], features: [] };
  const lines = String(text ?? "").replace(/\r/g, "").split("\n").map((line) => line.trim());
  // A printed stat block has its own "Armor Class" and "Hit Points" lines; a description that only
  // mentions hit points is not one.
  const printed = lines.some((line) => /^(armor\s+class|ac)\b\s*:?\s*\d/i.test(line)) && lines.some((line) => /^(hit\s+points|hp)\b\s*:?\s*\d/i.test(line));
  const entries: { name: string; text: string; section: string }[] = [];
  let section = "";
  let current: { name: string; text: string; section: string } | null = null;
  // In index notes every entry is its own paragraph, so a line inside one (a spell list, a
  // vampire's separate weaknesses) stays with its entry; printed text has an entry per line.
  let fresh = true;
  lines.forEach((line, index) => {
    if (!line) {
      fresh = true;
      return;
    }
    const starts = printed || fresh;
    fresh = false;
    if (SECTION.test(line)) {
      section = line.replace(/:$/, "").toLowerCase();
      current = null;
      return;
    }
    // A printed stat block opens with its name, then its size and kind, then its numbers.
    if (printed && !section && !entries.length) {
      if (index === 0 || HEADER.test(line) || /^\d+\s*\(/.test(line) || /^(tiny|small|medium|large|huge|gargantuan)\b/i.test(line)) return;
      if (/^(str\s+dex|[+-]?\d+\s)/i.test(line)) return;
    }
    const m = ENTRY.exec(line);
    if (starts && m && !NOT_A_NAME.test(m[1]) && m[1].replace(/\([^)]*\)/g, "").trim().split(/\s+/).length <= 7 && !HEADER.test(m[1])) {
      current = { name: m[1].trim(), text: m[2].trim(), section };
      entries.push(current);
    } else if (current) current.text = `${current.text} ${line}`;
  });
  const known = traitNames ? new Set(traitNames.map((name) => name.toLowerCase())) : null;
  let actionsBegun = false;
  for (const entry of entries.slice(0, 60)) {
    const attack = attacksFromText(`${entry.name}: ${entry.text}`)[0];
    const sectionSays = entry.section ? (/trait|feature/.test(entry.section) ? "feature" : "action") : "";
    const multi = /^multiattack\b/i.test(entry.name) || /\(recharge/i.test(entry.name);
    if (attack || multi) actionsBegun = true;
    const kind = sectionSays || (known ? (known.has(entry.name.toLowerCase()) || [...known].some((name) => name.startsWith(`${entry.name.toLowerCase()}:`)) ? "feature" : "action") : actionsBegun ? "action" : "feature");
    const note = /bonus/.test(entry.section) ? "Bonus action" : /reaction/.test(entry.section) ? "Reaction" : /legendary/.test(entry.section) ? "Legendary action" : "";
    const cut: StatEntry = { name: entry.name.slice(0, 80), text: entry.text.slice(0, 2000), ...(note ? { note } : {}) };
    if (attack && kind !== "feature") {
      const reach = /(reach\s+\d+\s*ft\.?(?:\s+or\s+range\s+[\d/]+\s*ft\.?)?|range\s+[\d/]+\s*ft\.?)/i.exec(entry.text);
      out.attacks.push({ ...attack, name: cut.name, detail: [note, reach ? reach[1].replace(/\s+/g, " ") : ""].filter(Boolean).join(", ") });
    } else if (kind === "feature") out.features.push(cut);
    else out.actions.push(cut);
  }
  return out;
}
