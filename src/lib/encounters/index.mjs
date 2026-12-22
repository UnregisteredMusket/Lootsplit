import { combatantSchema } from "./model.mjs";
import { open5eErrorMessage, readOpen5e } from "../quire/open5e-fetch.mjs";
import { thirdPartyAttribution } from "../quire/open5e.ts";
import { CREATURE_FILES } from "../quire/srd/creature-files.mjs";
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
/**
 * @typedef {import("zod").infer<typeof combatantSchema> & {type: string, environments: string, edition: Edition, book: string}} Creature
 * @typedef {"srd-2024" | "srd-2014" | "third-party"} Edition
 */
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
 * Every bundled Open5e creature for encounters: SRD 5.2, SRD 5.1 and the third-party books
 * (Tome of Beasts and the rest), from the same file list the reference search reads
 * (`CREATURE_FILES`). Only if no file can be read is Open5e asked (for SRD 5.1): kept for an hour in this isolate, each page also cached by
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
/**
 * Every bundled creature file built by scripts/build-srd-reference.mjs, as one list. A file that
 * cannot be read is left out (the others still answer); only when none can be read does this
 * fail, so the caller falls back to Open5e. Plain Node cannot import the JSON; tests inject.
 * @returns {Promise<{rows: any[]}>}
 */
async function bundledCreatures() {
  const files = await Promise.allSettled(Object.values(CREATURE_FILES).map((load) => load()));
  const rows = files.flatMap((f) => (f.status === "fulfilled" ? ((f.value.default ?? f.value).rows ?? []) : []));
  if (!rows.length) throw new Error("No bundled creature file could be read.");
  return { rows };
}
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
const SRD_SOURCE = {
  "srd-2014":
    "SRD 5.1 by Wizards of the Coast LLC · CC BY 4.0 · via Open5e · https://www.dndbeyond.com/srd · https://creativecommons.org/licenses/by/4.0/legalcode",
  "srd-2024":
    "SRD 5.2 by Wizards of the Coast LLC · CC BY 4.0 · via Open5e · https://www.dndbeyond.com/srd · https://creativecommons.org/licenses/by/4.0/legalcode",
};
/** @param {unknown} key @returns {Edition} */
export const editionOf = (key) => (key === "srd-2014" || key === "srd-2024" ? key : "third-party");
/**
 * Open5e creature rows (live or bundled, any book) as encounter combatants. Each keeps its book's
 * credit in `source`: SRD 5.1 or 5.2 under CC BY 4.0, a third-party book under its own licence.
 * @param {any[]} results
 * @returns {Creature[]}
 */
export function creatureRows(results) {
  /** @type {Creature[]} */
  const rows = [];
  for (const c of results) {
    const doc = c.document?.key;
    if (typeof doc !== "string" || !doc) continue;
    const edition = editionOf(doc);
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
      source: (edition === "third-party" ? thirdPartyAttribution(doc) : SRD_SOURCE[edition]).slice(0, 2000),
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
        edition,
        book: String(c.document?.name ?? doc),
      });
  }
  return rows;
}

const EDITION_ORDER = ["srd-2024", "srd-2014", "third-party"];
/** 0 exact, 1 starts with, 2 a word starts with, 3 contains (as srdNameRank); 4 type or book only. */
function nameRank(/** @type {string} */ name, /** @type {string} */ needle) {
  const n = name.toLowerCase();
  if (n === needle) return 0;
  if (n.startsWith(needle)) return 1;
  if (n.split(/[^a-z0-9']+/).some((word) => word.startsWith(needle))) return 2;
  return n.includes(needle) ? 3 : 4;
}
/**
 * The enemy index and generator filters, shared by the device and the Worker. `source` picks the
 * books ("all" by default, also for older apps that do not send it; "imported" is answered on
 * the device from the campaign's resource packs, so nothing here). The name or type text also
 * matches a book's name ("tome of beasts"). With text, the best name matches come first, then
 * the 2024 rules, 2014, the third-party books.
 * @param {Creature[]} rows
 * @param {{enemy: string, environment: string, source?: string}} g
 */
export function filterCreatures(rows, g) {
  const source = g.source ?? "all";
  if (source === "imported") return [];
  const enemy = g.enemy.trim().toLowerCase();
  const environment = g.environment.trim().toLowerCase();
  const out = rows.filter(
    (c) =>
      (source === "all" ||
        c.edition === source ||
        (source === "srd" && c.edition !== "third-party")) &&
      (!enemy || `${c.name} ${c.type} ${c.book}`.toLowerCase().includes(enemy)) &&
      (!environment || c.environments.toLowerCase().includes(environment)),
  );
  if (!enemy) return out;
  return out
    .map((c) => ({ c, rank: nameRank(c.name, enemy), order: EDITION_ORDER.indexOf(c.edition) }))
    .sort((a, b) => a.rank - b.rank || a.c.name.localeCompare(b.c.name) || a.order - b.order)
    .map((x) => x.c);
}

/** @typedef {{scores: Record<string, number>, speed: string, type: string, environments: string[], traits: string[]}} CreatureStats */
/** @type {Map<string, Promise<Map<string, CreatureStats>>>} */
const statsCache = new Map();
/**
 * Ability scores, walking speed, type, environments and trait names of the bundled creatures, by
 * key (the tracker and the regional loot tables read them for combatants added from the enemy
 * index). The two SRDs always; the third-party books (5.8 MB) only with `thirdParty`, which the
 * builder asks for once a combatant from one of them is in the encounter. An empty map if no file
 * can be read; the next call tries again.
 * @param {{bundled?: () => Promise<{rows: any[]}>, thirdParty?: boolean}} [options]
 * @returns {Promise<Map<string, CreatureStats>>}
 */
export function creatureStats(options = {}) {
  const variant = options.thirdParty ? "all" : "srd";
  let cached = options.bundled ? undefined : statsCache.get(variant);
  if (cached) return cached;
  const load =
    options.bundled ??
    (async () => {
      const files = await Promise.allSettled(
        Object.entries(CREATURE_FILES)
          .filter(([section]) => options.thirdParty || !section.endsWith("third-party"))
          .map(([, file]) => file()),
      );
      const rows = files.flatMap((f) => (f.status === "fulfilled" ? ((f.value.default ?? f.value).rows ?? []) : []));
      if (!rows.length) throw new Error("No bundled creature file could be read.");
      return { rows };
    });
  cached = load()
    .then((file) => {
      /** @type {Map<string, CreatureStats>} */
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
      statsCache.delete(variant);
      return new Map();
    });
  if (!options.bundled) statsCache.set(variant, cached);
  return cached;
}
