import { combatantSchema } from "./model.mjs";
import { open5eErrorMessage, readOpen5e } from "../quire/open5e-fetch.mjs";
/** @param {string} message @param {number} status @returns {never} */
const fail = (message, status = 503) => {
  throw Object.assign(new Error(message), { status });
};
const SIZES = ["tiny", "small", "medium", "large", "huge", "gargantuan"];
/**
 * The stat block's size key ("large"), from Open5e's `size` object or name.
 * @param {unknown} size
 */
export function sizeKey(size) {
  const raw = size && typeof size === "object" ? /** @type {{key?: unknown, name?: unknown}} */ (size).key ?? /** @type {{name?: unknown}} */ (size).name : size;
  const key = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return SIZES.includes(key) ? key : undefined;
}
/** @typedef {import("zod").infer<typeof combatantSchema> & {type: string, environments: string}} Creature */
/** @type {{at: number, rows: Creature[]} | null} */
let creatureCache = null;
// Only the fields the combatant conversion below reads (Open5e v2 `fields` / `<field>__fields`).
export const CREATURE_INDEX_FIELDS = {
  fields:
    "key,name,document,type,size,armor_class,hit_points,challenge_rating,experience_points,initiative_bonus,ability_scores,modifiers,traits,actions,environments",
  document__fields: "key,name",
  type__fields: "name",
  size__fields: "key,name",
  traits__fields: "name,desc",
  actions__fields: "name,desc",
  environments__fields: "name",
};
/** @param {number} page */
export function creatureIndexUrl(page) {
  const url = new URL("https://api.open5e.com/v2/creatures/");
  url.search = new URLSearchParams({
    document__key__in: "srd-2014",
    limit: "500",
    page: String(page),
    ordering: "name",
    ...CREATURE_INDEX_FIELDS,
  }).toString();
  return url.toString();
}
/**
 * The SRD 5.1 creature list for encounters, from the bundled SRD copy. Only if that file cannot
 * be read is Open5e asked: kept for an hour in this isolate, each page also cached by
 * `readOpen5e`, and if Open5e fails the last list (up to a week old) is used instead.
 * @param {import("../quire/open5e-fetch.mjs").Open5eReadOptions & {bundled?: () => Promise<{rows: any[]}>}} [options]
 */
export async function creatureIndex(options = {}) {
  if (creatureCache && Date.now() - creatureCache.at < 3600000) return creatureCache.rows;
  // The bundled SRD copy first (owner, 2026-12-17: no waiting on Open5e while people play).
  // It never goes stale within a release, so it is kept for the life of this isolate or tab.
  try {
    const rows = creatureRows((await (options.bundled ?? bundledCreatures)()).rows);
    if (rows.length) {
      creatureCache = { at: Infinity, rows };
      return rows;
    }
  } catch {
    // The bundled file could not be read here: fall back to Open5e below.
  }
  try {
    return await loadCreatureIndex(options);
  } catch (error) {
    if (creatureCache && Date.now() - creatureCache.at < 7 * 86400000) return creatureCache.rows;
    if (error && typeof error === "object" && "status" in error && !("reason" in error)) throw error;
    return fail(
      `${open5eErrorMessage(error)} Saved encounters and custom enemies remain available.`,
      503,
    );
  }
}
/** The SRD 5.1 creature file built by scripts/build-srd-reference.mjs. @returns {Promise<{rows: any[]}>} */
const bundledCreatures = () =>
  // No import attribute: the bundlers turn this JSON into a module, and a browser on the dev
  // server refuses `with { type: "json" }` for it. (Plain Node cannot import it; tests inject.)
  import("../quire/srd/creatures-srd-2014.json").then((m) => /** @type {any} */ (m).default ?? m);
/** @param {import("../quire/open5e-fetch.mjs").Open5eReadOptions} options */
async function loadCreatureIndex(options) {
  /** @type {Creature[]} */
  const rows = [];
  for (let page = 1; page <= 10; page++) {
    // The per-page list is large and the rows above are already kept in memory.
    const data = /** @type {any} */ (await readOpen5e(creatureIndexUrl(page), { memory: false, ...options }));
    if (!Array.isArray(data.results)) fail("Open5e returned an unexpected creature index.", 503);
    rows.push(...creatureRows(data.results));
    if (!data.next) {
      creatureCache = { at: Date.now(), rows };
      return rows;
    }
  }
  fail("Open5e index exceeds the supported size. Please use custom enemies for now.", 503);
}
/**
 * Open5e's six ability scores as the combatant keeps them, or null unless all six are whole
 * numbers from 1 to 40 (a row with odd scores still imports, without them).
 * @param {any} a
 */
function scoresOf(a) {
  if (!a || typeof a !== "object") return null;
  const scores = { str: a.strength, dex: a.dexterity, con: a.constitution, int: a.intelligence, wis: a.wisdom, cha: a.charisma };
  return Object.values(scores).every((n) => Number.isInteger(n) && n >= 1 && n <= 40) ? scores : null;
}
/**
 * Open5e creature rows (live or bundled) as encounter combatants.
 * @param {any[]} results
 * @returns {Creature[]}
 */
export function creatureRows(results) {
  /** @type {Creature[]} */
  const rows = [];
  {
    for (const c of results) {
      if (c.document?.key !== "srd-2014") continue;
      const r = combatantSchema.safeParse({
        id: c.key,
        name: c.name,
        side: "enemy",
        hp: c.hit_points,
        maxHp: c.hit_points,
        ac: c.armor_class,
        initiative: null,
        initiativeBonus: c.initiative_bonus ?? c.modifiers?.dexterity ?? 0,
        conditions: "",
        cr: Number(c.challenge_rating),
        xp: c.experience_points,
        sourceKey: c.key,
        // Ability scores travel with the combatant, so they show wherever it does (2026-12-21).
        ...(scoresOf(c.ability_scores) ? { scores: scoresOf(c.ability_scores) } : {}),
        ...(sizeKey(c.size) ? { size: sizeKey(c.size) } : {}),
        source:
          "SRD 5.1 by Wizards of the Coast LLC · CC BY 4.0 · via Open5e · https://www.dndbeyond.com/srd · https://creativecommons.org/licenses/by/4.0/legalcode",
        notes: [...(c.traits || []), ...(c.actions || [])]
          .map((/** @type {{name: string, desc: string}} */ a) => `${a.name}: ${a.desc}`)
          .join("\n\n")
          .slice(0, 16000),
      });
      if (r.success)
        rows.push({
          ...r.data,
          type: c.type?.name || "",
          environments: (c.environments || [])
            .map((/** @type {{name: string}} */ e) => e.name)
            .join(", "),
        });
    }
  }
  return rows;
}

/** @type {Promise<Map<string, {scores: Record<string, number>, speed: string, type: string, environments: string[], traits: string[]}>> | null} */
let statsCache = null;
/**
 * Ability scores and walking speed of the bundled SRD 5.1 creatures, by key (the current turn
 * screen reads them for combatants added from the enemy index). An empty map if the file cannot
 * be read; the next call tries again.
 * @param {{bundled?: () => Promise<{rows: any[]}>}} [options]
 */
export function creatureStats(options = {}) {
  statsCache ??= (options.bundled ?? bundledCreatures)()
    .then((file) => {
      /** @type {Map<string, {scores: Record<string, number>, speed: string, type: string, environments: string[], traits: string[]}>} */
      const map = new Map();
      for (const c of file.rows) {
        const a = c.ability_scores;
        if (!a || typeof c.key !== "string") continue;
        map.set(c.key, {
          scores: { str: a.strength, dex: a.dexterity, con: a.constitution, int: a.intelligence, wis: a.wisdom, cha: a.charisma },
          speed: Number.isFinite(c.speed?.walk) ? `${c.speed.walk} ft.` : "",
          // For regional loot tables: what kind of creature it is and where it lives.
          type: String(c.type?.name ?? c.type ?? "").toLowerCase(),
          environments: (Array.isArray(c.environments) ? c.environments : [])
            .map((/** @type {any} */ e) => String(e?.name ?? e ?? "").toLowerCase())
            .filter(Boolean),
          // Which of its entries are traits (features) and not actions: the notes do not say.
          traits: (Array.isArray(c.traits) ? c.traits : []).map((/** @type {any} */ t) => String(t?.name ?? "")).filter(Boolean),
        });
      }
      return map;
    })
    .catch(() => {
      statsCache = null;
      return new Map();
    });
  return statsCache;
}
