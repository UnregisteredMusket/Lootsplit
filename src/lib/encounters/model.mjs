import { z } from "zod";
import { unidentifiedSchema } from "../quire/item-identity.ts";
import { holdingUsesSchema } from "../quire/item-uses.ts";
import { requiresAttunementSchema } from "../quire/attunement.ts";
const label = z.string().trim().min(1).max(120);
const note = z.string().max(16000);
const integer = z.number().int().min(0).max(1000000);
export const combatantSchema = z
  .object({
    id: label,
    name: label,
    side: z.enum(["enemy", "ally"]),
    hp: integer,
    maxHp: integer.min(1),
    ac: integer.max(100),
    initiative: z.number().int().min(-1000).max(1000).nullable(),
    initiativeBonus: z.number().int().min(-100).max(100),
    conditions: z.string().max(500),
    notes: note,
    cr: z.number().min(0).max(30),
    xp: integer,
    source: z.string().max(2000),
    sourceKey: z.string().max(120),
    /**
     * Optional creature size (map tokens, 2026-10-29): SRD creatures keep their stat-block size, so
     * their map tokens start at the right footprint. Absent means Medium.
     */
    size: z.enum(["tiny", "small", "medium", "large", "huge", "gargantuan"]).optional(),
    /**
     * Optional (player encounter view, 2026-12-18): leave this combatant out of what players are
     * shown. Absent: shown once the encounter runs and the DM shares it.
     */
    hidden: z.boolean().optional(),
    /**
     * Optional (current turn screen, 2026-12-18): how many extra attack features this creature
     * has. Under the Custom rules each one removes the following multi-attack penalty in order.
     */
    extraAttacks: z.number().int().min(0).max(2).optional(),
    /**
     * Optional (owner, 2026-12-18: allied, neutral or enemy): this creature is neutral. It is
     * kept beside `side` instead of as a third value there, so an app that does not know it
     * still opens the encounter; such an app shows the creature as an ally and drops the flag
     * when it saves. Neutral creatures count for no enemy XP.
     */
    neutral: z.boolean().optional(),
    /**
     * Optional (2026-12-21): the six ability scores, kept on the combatant so they show wherever
     * it does (a creature from the index brings its own; the DM can type them for anyone else).
     */
    scores: z
      .object({
        str: z.number().int().min(1).max(40),
        dex: z.number().int().min(1).max(40),
        con: z.number().int().min(1).max(40),
        int: z.number().int().min(1).max(40),
        wis: z.number().int().min(1).max(40),
        cha: z.number().int().min(1).max(40),
      })
      .optional(),
    /**
     * Optional (owner, 2026-12-21: "set conditions and turn based damage such as "1d6 burning for
     * 2 turns""): effects that last a number of rounds. `dice` is what the DM rolls each round
     * (absent: a condition with nothing to roll); `rounds` is how many are left (absent: until
     * removed); `due` is set at the start of each round and cleared when the DM has dealt with it.
     */
    effects: z
      .array(
        z.object({
          id: z.string().min(1).max(80),
          name: z.string().trim().min(1).max(60),
          dice: z.string().trim().max(20).optional(),
          rounds: z.number().int().min(1).max(999).optional(),
          due: z.boolean().optional(),
        }),
      )
      .max(12)
      .optional(),
    /**
     * Optional (current turn screen, 2026-12-18): this creature's spell slots, once one has been
     * used or given back. Absent: read from its notes. A party character's are its sheet's.
     */
    slots: z
      .array(
        z.object({
          level: z.number().int().min(1).max(9),
          max: z.number().int().min(0).max(99),
          used: z.number().int().min(0).max(99),
        }),
      )
      .max(9)
      .optional(),
  })
  .refine((c) => c.hp <= c.maxHp, "HP cannot exceed maximum HP.");
export const lootSchema = z.object({
  id: label,
  name: label,
  quantity: integer.min(1).max(100000),
  unitCopper: integer,
  notes: note,
  catalogId: z.string().max(120),
  sourceTableId: z.string().max(120).default(""),
  purseId: z.string().max(120),
  /**
   * Optional (prompt 2, phase 2): send this item to the party treasure pool. Saved with an empty
   * `purseId`, so an older client that drops the flag asks for a recipient instead of silently
   * sending the item somewhere else.
   */
  pool: z.boolean().optional(),
  /**
   * Optional (item identification, phase 5): award the item unidentified. Players are told this
   * presented record instead of the item's name, notes and value until the DM reveals it.
   */
  unidentified: unidentifiedSchema.optional(),
  /**
   * Optional (award item details, item-details.ts): the holding's charges and attunement
   * requirement, set on the new holding in the award's one write. Absent: as before.
   */
  uses: holdingUsesSchema.optional(),
  requiresAttunement: requiresAttunementSchema.optional(),
});
export const tableSchema = z
  .object({
    id: label,
    name: label,
    entries: z
      .array(z.object({ weight: integer.min(1).max(1000), loot: lootSchema }))
      .min(1)
      .max(100),
    selected: z.number().int().min(0).max(99).nullable(),
    /**
     * Optional (owner, 2026-12-18: "Pick a die (d6, d20, d100)"): the die this table is rolled
     * on. Each result takes `weight` numbers in order from 1, and the table is rolled only when
     * they cover the die exactly. Absent: the total of the weights is the die, as before. An
     * older client drops the field and rolls by weight, which gives the same chances.
     */
    die: z.union([z.literal(4), z.literal(6), z.literal(8), z.literal(10), z.literal(12), z.literal(20), z.literal(100)]).optional(),
  })
  .refine(
    (t) => t.selected === null || t.selected < t.entries.length,
    "Choose an existing loot result.",
  );
/**
 * Optional even split of the award's coins (prompt 2, phase 1). When present, the coins are
 * split among `purseIds` at transfer time and `coinPurseId` is left empty, so an older client
 * that drops this field cannot silently send every coin to one purse.
 */
export const encounterCoinSplitSchema = z
  .object({
    purseIds: z.array(z.string().min(1).max(120)).min(1).max(20),
    remainderRule: z.enum(["party-fund", "recipient", "rotate"]),
    remainderPurseId: z.string().min(1).max(120).optional(),
  })
  .strict()
  .refine((s) => new Set(s.purseIds).size === s.purseIds.length, "Tick each character once.");
/** What a split award stores on its receipt; `copper` converts to coins with fromCopper. */
export const awardSplitReceiptSchema = {
  coinShares: z
    .array(z.object({ purseId: z.string().min(1).max(120), copper: z.number().int().positive() }))
    .max(20)
    .optional(),
  coinRemainder: z
    .object({
      purseId: z.string().min(1).max(120),
      copper: z.number().int().positive(),
      rule: z.enum(["party-fund", "source", "recipient", "rotate"]),
    })
    .optional(),
  coinSplitId: z.string().max(120).optional(),
};
export const encounterSchema = z
  .object({
    version: z.literal(1),
    name: label,
    notes: note,
    partySize: z.number().int().min(1).max(20),
    level: z.number().int().min(1).max(20),
    difficulty: z.enum(["easy", "medium", "hard", "deadly"]),
    round: integer.min(1),
    activeId: z.string().max(120),
    combatants: z.array(combatantSchema).max(100),
    loot: z.array(lootSchema).max(200),
    tables: z.array(tableSchema).max(20),
    coins: z.object({ cp: integer, sp: integer, ep: integer, gp: integer, pp: integer }),
    coinPurseId: z.string().max(120),
    coinSplit: encounterCoinSplitSchema.optional(),
    /** The party fund that holds this award's treasure-pool items (default: the designated fund). */
    poolFundId: z.string().max(120).optional(),
    /**
     * Optional (battle tracker, 2026-12-18): Next turn passes over enemies at 0 HP. Absent or
     * false: every combatant keeps its turn, as before. An older client drops it on save.
     */
    skipDefeated: z.boolean().optional(),
    /**
     * Optional (quick encounter, 2026-12-18): started on the fly from "Quick encounter". It is
     * kept only while it runs (so a reload or a lost connection loses nothing) and is discarded
     * when the DM ends it, unless the DM chooses to keep it. Absent: an ordinary saved encounter.
     */
    quick: z.boolean().optional(),
    /**
     * Optional (owner, 2026-12-18: "Saved, reusable tables"): this encounter is the campaign's
     * shelf of saved loot tables, named "Saved loot tables". Its tables are copied into other
     * encounters from their Loot & rewards tab. It is an ordinary draft otherwise.
     */
    tableLibrary: z.boolean().optional(),
    /**
     * Optional (player encounter view, 2026-12-18): whether the running encounter is shown to
     * players (absent: yes) and how enemies appear (absent: by name only).
     */
    playerView: z
      .object({ share: z.boolean(), enemies: z.enum(["name", "state", "hp"]) })
      .optional(),
    /**
     * Optional (current turn screen, 2026-12-18): which rules count the action points (absent:
     * 5e), and what the creature whose turn it is has used so far (cleared when its turn ends).
     * An older client drops both on save; nothing else depends on them.
     */
    turnRules: z.enum(["5e", "pathfinder", "custom"]).optional(),
    turn: z
      .object({
        spent: z.array(z.string().min(1).max(20)).max(8),
        attacks: z.number().int().min(0).max(99),
      })
      .optional(),
  })
  .superRefine((e, ctx) => {
    if (e.loot.some((item) => item.pool && item.purseId))
      ctx.addIssue({ code: "custom", message: "A treasure-pool item has no other recipient." });
    for (const rows of [e.combatants, e.loot, e.tables])
      if (new Set(rows.map((r) => r.id)).size !== rows.length)
        ctx.addIssue({ code: "custom", message: "Each row needs a unique ID." });
    if (e.activeId && !e.combatants.some((c) => c.id === e.activeId))
      ctx.addIssue({ code: "custom", message: "Select an existing active combatant." });
  });
export function blankEncounter() {
  return encounterSchema.parse({
    version: 1,
    name: "New encounter",
    notes: "",
    partySize: 4,
    level: 1,
    difficulty: "medium",
    round: 1,
    activeId: "",
    combatants: [],
    loot: [],
    tables: [],
    coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    coinPurseId: "",
  });
}
export function blankCombatant() {
  return combatantSchema.parse({
    id: crypto.randomUUID(),
    name: "Custom enemy",
    side: "enemy",
    hp: 10,
    maxHp: 10,
    ac: 10,
    initiative: null,
    initiativeBonus: 0,
    conditions: "",
    notes: "",
    cr: 0,
    xp: 0,
    source: "Custom content",
    sourceKey: "",
  });
}
export function blankLoot() {
  return lootSchema.parse({
    id: crypto.randomUUID(),
    name: "Treasure",
    quantity: 1,
    unitCopper: 0,
    notes: "",
    catalogId: "",
    purseId: "",
  });
}
// D&D 2014 Basic Rules: encounter XP thresholds and party-size multipliers.
export const thresholds = [
  [25, 50, 75, 100],
  [50, 100, 150, 200],
  [75, 150, 225, 400],
  [125, 250, 375, 500],
  [250, 500, 750, 1100],
  [300, 600, 900, 1400],
  [350, 750, 1100, 1700],
  [450, 900, 1400, 2100],
  [550, 1100, 1600, 2400],
  [600, 1200, 1900, 2800],
  [800, 1600, 2400, 3600],
  [1000, 2000, 3000, 4500],
  [1100, 2200, 3400, 5100],
  [1250, 2500, 3800, 5700],
  [1400, 2800, 4300, 6400],
  [1600, 3200, 4800, 7200],
  [2000, 3900, 5900, 8800],
  [2100, 4200, 6300, 9500],
  [2400, 4900, 7300, 10900],
  [2800, 5700, 8500, 12700],
];
/** @param {number} count @param {number} partySize */
export function multiplier(count, partySize) {
  if (!count) return 0;
  let i =
    count === 1 ? 1 : count === 2 ? 2 : count <= 6 ? 3 : count <= 10 ? 4 : count <= 14 ? 5 : 6;
  i += partySize < 3 ? 1 : partySize >= 6 ? -1 : 0;
  return [0.5, 1, 1.5, 2, 2.5, 3, 4, 5][i];
}
/** @param {z.infer<typeof encounterSchema>} e */
export function estimate(e) {
  const enemies = e.combatants.filter((c) => c.side === "enemy");
  const raw = enemies.reduce((s, c) => s + c.xp, 0),
    adjusted = raw * multiplier(enemies.length, e.partySize);
  const limits = thresholds[Math.max(0, Math.min(19, e.level - 1))].map((n) => n * e.partySize);
  const tier = limits.reduce((n, v, i) => (adjusted >= v ? i : n), -1);
  return {
    raw,
    adjusted,
    limits,
    label: ["trivial", "easy", "medium", "hard", "deadly"][tier + 1],
  };
}
/** The enemy index's Source choices, in the order the builder offers them. */
export const ENEMY_SOURCES = /** @type {const} */ (["all", "srd", "srd-2024", "srd-2014", "third-party", "imported"]);
export const generatorSchema = z.object({
  partySize: z.number().int().min(1).max(20),
  level: z.number().int().min(1).max(20),
  difficulty: z.enum(["easy", "medium", "hard", "deadly"]),
  mode: z.enum(["difficulty", "cr"]),
  cr: z.number().min(0).max(30),
  count: z.number().int().min(1).max(30),
  enemy: z.string().max(100),
  environment: z.string().max(80),
  // Which books the enemy index and generator read (2026-12-22). Absent means all of them, so
  // older apps get every source too. "imported" is the campaign's resource packs, on the device.
  source: z.enum(ENEMY_SOURCES).optional(),
});
/** @param {z.infer<typeof combatantSchema>[]} creatures @param {z.infer<typeof generatorSchema>} input @param {()=>number} random */
export function generateEncounter(creatures, input, random = Math.random) {
  const g = generatorSchema.parse(input);
  const candidates = creatures.filter((c) => g.mode !== "cr" || c.cr === g.cr);
  if (!candidates.length)
    throw new Error("No enemies match these filters. Broaden the filters or add a custom enemy.");
  let chosen = [];
  if (g.mode === "cr")
    chosen = Array.from(
      { length: g.count },
      () => candidates[Math.floor(random() * candidates.length)],
    );
  else {
    const target =
      thresholds[g.level - 1][["easy", "medium", "hard", "deadly"].indexOf(g.difficulty)] *
      g.partySize;
    /** @type {{c: z.infer<typeof combatantSchema>, count: number, score: number}[]} */
    const options = [];
    // Compare groups against the selected threshold; never silently pretend an exact match.
    for (const c of candidates)
      for (let count = 1; count <= Math.min(30, g.partySize * 3); count++) {
        if (c.xp === 0) continue;
        const value = c.xp * count * multiplier(count, g.partySize);
        options.push({ c, count, score: Math.abs(Math.log(value / target)) });
      }
    options.sort((a, b) => a.score - b.score);
    if (!options.length)
      throw new Error(
        "No creatures with XP match these filters. Use CR mode or broaden the filters.",
      );
    const near = options.filter((o) => o.score <= options[0].score + 0.12);
    const pick = near[Math.floor(random() * near.length)];
    chosen = Array.from({ length: pick.count }, () => pick.c);
  }
  return chosen.map((c, i) => ({
    ...c,
    id: crypto.randomUUID(),
    name: chosen.length > 1 ? `${c.name} ${i + 1}` : c.name,
  }));
}
/** @param {z.infer<typeof encounterSchema>} e */
export function sortInitiative(e) {
  return {
    ...e,
    combatants: [...e.combatants].sort((a, b) => (b.initiative ?? -1001) - (a.initiative ?? -1001)),
  };
}
/**
 * The previous combatant's turn (map controls: DM Previous turn). Stepping back from the first
 * combatant wraps to the last one and goes back a round (never below round 1).
 * @param {z.infer<typeof encounterSchema>} e
 */
export function previousTurn(e) {
  const order = e.combatants;
  if (!order.length) return e;
  const current = order.findIndex((c) => c.id === e.activeId);
  if (current < 0) return { ...e, activeId: order[order.length - 1].id };
  const previous = (current - 1 + order.length) % order.length;
  return {
    ...e,
    activeId: order[previous].id,
    round: current === 0 ? Math.max(1, e.round - 1) : e.round,
  };
}
/** @param {z.infer<typeof encounterSchema>} e */
export function nextTurn(e) {
  const order = e.combatants;
  if (!order.length) return e;
  const current = order.findIndex((c) => c.id === e.activeId),
    next = (current + 1) % order.length;
  return { ...e, activeId: order[next].id, round: e.round + (current >= 0 && next === 0 ? 1 : 0) };
}
