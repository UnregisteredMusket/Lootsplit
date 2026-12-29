import { importedArrays } from "./import-fields.mjs";
import { canEditCharacterField } from "./permissions.mjs";
import { blankSheet, sheetSchema, abilities, skills, modifier } from "./model.mjs";
import { isUnidentified, keepIdentity, presentedHolding } from "../quire/item-identity.ts";
import { detailLines } from "../character-builder/details.ts";

/** The character ID is the purse ID. Wallet/holdings are the financial fields of
 * this same character; stored stats never contain a second spendable balance. */
/** @param {import("./model.mjs").PlaySheet} sheet
 * @returns {import("./model.mjs").PlaySheet} */
export function statsOnly(sheet) {
  return { ...sheet, coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, equipment: [] };
}
/** @param {import("../quire/sheet.ts").CharacterSheet | import("../quire/sheet.ts").SheetDraft | undefined} legacy
 * @param {string} name */
export function legacyCharacter(legacy, name) {
  const s = { ...blankSheet(), name: name || "New character", hp: 0, maxHp: 0 };
  if (!legacy) return s;
  Object.assign(s, importedArrays(legacy));
  s.species = legacy.race || "";
  s.classes = legacy.classLevel || "";
  s.level = legacyLevel(s.classes) ?? s.level;
  s.proficiency = legacyNumber(legacy.proficiency, 0, 20) ?? s.proficiency;
  if (legacy.hitDice) s.hitDice = legacy.hitDice;
  s.background = legacy.background || "";
  s.features = legacy.features || "";
  s.notes = [legacy.attacks, legacy.equipment, legacy.spells, legacy.proficiencies]
    .filter(Boolean)
    .join("\n\n");
  // Labelled lines, as the character builder writes personal details (details.ts), so a sheet
  // read from a PDF fills the same boxes when it is exported again.
  s.description = [
    legacy.alignment && `Alignment: ${legacy.alignment}`,
    legacy.experience && `Experience: ${legacy.experience}`,
    detailLines("trait", legacy.traits),
    detailLines("ideal", legacy.ideals),
    detailLines("bond", legacy.bonds),
    detailLines("flaw", legacy.flaws),
  ]
    .filter(Boolean)
    .join("\n");
  for (const a of /** @type {Array<keyof typeof s.scores>} */ (abilities)) {
    const n = Number(legacy.abilities?.[a]?.score);
    if (n >= 1 && n <= 30) s.scores[a] = n;
    const save = legacy.saves?.[a];
    if (save?.trim() && Number.isFinite(Number(save)))
      s.saves[a].extra = Number(save) - modifier(s.scores[a]);
  }
  for (const row of legacy.skills || []) {
    if (!Object.hasOwn(skills, row.name)) continue;
    const total = legacyNumber(row.bonus, -100, 100);
    const key = /** @type {keyof typeof skills} */ (row.name);
    const ability = /** @type {keyof typeof s.scores} */ (skills[key]);
    if (total !== null)
      s.skills[row.name] = { rank: 0, extra: total - modifier(s.scores[ability]) };
  }
  const initiative = legacyNumber(legacy.initiative, -100, 100);
  if (initiative !== null) s.initiative = initiative - modifier(s.scores.dex);
  const hp =
    String(legacy.hitPoints || "")
      .match(/\d+/g)
      ?.map(Number) || [];
  s.hp = Math.min(9999, hp[0] || 0);
  s.maxHp = Math.max(s.hp, Math.min(9999, hp[1] || hp[0] || 0));
  if (/^\d+$/.test(legacy.armorClass)) s.ac = Math.min(99, Number(legacy.armorClass));
  if (legacy.speed) s.speed = legacy.speed;
  return s;
}
/** Read only unambiguous class levels; retain the original class text separately.
 * @param {string} text @returns {number | null} */
export function legacyLevel(text) {
  const parts = text.trim().split(/\s*(?:\/|,|\+|;)\s*/);
  const levels = parts.map((part) => {
    const match = /(?:^|[^\d])(\d{1,2})\s*$/.exec(part);
    if (!match || /\d/.test(part.slice(0, match.index))) return null;
    const n = Number(match[1]);
    return n >= 1 && n <= 20 ? n : null;
  });
  if (levels.some((n) => n === null)) return null;
  let total = 0;
  for (const n of levels) if (n !== null) total += n;
  return total >= 1 && total <= 20 ? total : null;
}
/** @param {string} text @param {number} min @param {number} max */
function legacyNumber(text, min, max) {
  if (!/^[+-]?\d+$/.test(String(text || "").trim())) return null;
  const n = Number(text);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : null;
}
/** @param {import("../quire/types.ts").Purse} purse
 * @param {import("../quire/types.ts").Holding[]} holdings
 * @param {import("../quire/sheet.ts").CharacterSheet} [legacy] */
export function characterSheet(purse, holdings = [], legacy) {
  // Item identification (phase 5): a sheet lists what the character knows, so an unidentified
  // item appears as presented for everyone, the DM included (item-identity.ts).
  return {
    ...(purse.sheet || legacyCharacter(legacy, purse.name)),
    name: purse.name,
    portrait: purse.portrait || purse.sheet?.portrait || "",
    coins: { ...purse.coins },
    equipment: holdings
      .filter((h) => h.purseId === purse.id && !h.custody && !h.reservedFor)
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map(presentedHolding)
      .map((h) => ({
        id: h.id,
        name: h.name,
        kind: h.kind,
        unitCopper: h.unitCopper,
        quantity: h.quantity,
        weight: h.weight || 0,
        equipped: h.equipped || false,
        notes: h.notes,
      })),
  };
}

/** Keep the legacy editor as a partial view of the full character.
 * Fields absent from that view must never be reset to blank-sheet defaults.
 * @param {{purses: import('../quire/types.ts').Purse[], sheets: import('../quire/sheet.ts').CharacterSheet[]}} table
 * @param {{role: string, purseIds: string[]}} seat
 * @param {import('../quire/sheet.ts').CharacterSheet} incoming
 * @param {import('../quire/sheet.ts').CharacterSheet} [before]
 */
export function editLegacyCharacter(table, seat, incoming, before) {
  const p = table.purses.find((p) => p.id === incoming.purseId && p.kind === "character");
  if (!p || (seat.role !== "dm" && !seat.purseIds.includes(p.id)))
    throw Error("You do not control this character.");
  if (seat.role === "dm" && p.sheetReadOnlyForDm)
    throw Error("Only the profile owner can edit this character sheet.");
  if (before && before.purseId !== p.id) throw Error("Invalid character baseline.");
  const previous = table.sheets.find((s) => s.purseId === p.id);
  // The imported Experience box seeds a character's XP (quire/xp.ts): changing it is an XP
  // change, so a player needs the Level permission, as for XP on the play sheet.
  if (
    seat.role !== "dm" &&
    !canEditCharacterField(p, "level") &&
    (incoming.experience || "").trim() !== (previous?.experience || "").trim()
  )
    throw Error("Only the DM can award XP or milestones. Ask the DM to change Experience.");
  const baseline = before || previous;
  const current = statsOnly(characterSheet(p, [], previous));
  const next = structuredClone(current);
  const converted = legacyCharacter(incoming, incoming.name || p.name);
  const prior = before ? legacyCharacter(before, before.name || p.name) : null;
  const changed = (/** @type {keyof typeof incoming} */ field) =>
    baseline
      ? !same(incoming[field], baseline[field])
      : !!incoming[field] && (typeof incoming[field] !== "string" || incoming[field].trim() !== "");
  const put = (/** @type {keyof typeof next} */ field) => {
    if (prior && !same(current[field], prior[field]))
      throw Error("This character changed elsewhere. Reload before editing.");
    /** @type {any} */ (next)[field] = converted[field];
  };
  for (const [source, target] of /** @type {Array<[keyof typeof incoming, keyof typeof next]>} */ ([
    ["name", "name"],
    ["race", "species"],
    ["classLevel", "classes"],
    ["background", "background"],
    ["features", "features"],
    ["speed", "speed"],
    ["armorClass", "ac"],
    ["hitDice", "hitDice"],
  ]))
    if (changed(source)) put(target);
  if (changed("classLevel") && legacyLevel(incoming.classLevel) !== null) put("level");
  if (changed("proficiency") && legacyNumber(incoming.proficiency, 0, 20) !== null)
    put("proficiency");
  if (changed("initiative") && legacyNumber(incoming.initiative, -100, 100) !== null)
    put("initiative");
  if (changed("hitPoints")) {
    put("hp");
    put("maxHp");
  }
  for (const a of /** @type {Array<keyof typeof next.scores>} */ (abilities)) {
    if (
      baseline
        ? !same(incoming.abilities[a], baseline.abilities[a])
        : incoming.abilities[a].score.trim()
    ) {
      if (
        seat.role !== "dm" &&
        !canEditCharacterField(p, "scores") &&
        converted.scores[a] !== current.scores[a]
      )
        throw Error("Ask the DM to change ability scores.");
      if (prior && current.scores[a] !== prior.scores[a])
        throw Error("This character changed elsewhere. Reload before editing.");
      next.scores[a] = converted.scores[a];
    }
    if (baseline ? incoming.saves[a] !== baseline.saves[a] : incoming.saves[a].trim()) {
      const bonus = (/** @type {typeof current} */ sheet) =>
        modifier(sheet.scores[a]) + sheet.saves[a].rank * sheet.proficiency + sheet.saves[a].extra;
      if (prior && bonus(current) !== bonus(prior))
        throw Error("This character changed elsewhere. Reload before editing.");
      next.saves[a] = {
        rank: current.saves[a].rank,
        extra:
          bonus(converted) - modifier(next.scores[a]) - current.saves[a].rank * next.proficiency,
      };
    }
  }
  if (changed("skills")) {
    for (const row of incoming.skills) {
      if (!Object.hasOwn(skills, row.name)) continue;
      const total = legacyNumber(row.bonus, -100, 100);
      const old = baseline?.skills.find((s) => s.name === row.name);
      if (total === null || row.bonus === old?.bonus) continue;
      const a = /** @type {keyof typeof next.scores} */ (
        skills[/** @type {keyof typeof skills} */ (row.name)]
      );
      const training = next.skills[row.name] || { rank: 0, extra: 0 };
      const currentBonus =
        modifier(current.scores[a]) + training.rank * current.proficiency + training.extra;
      if (before && old && currentBonus !== legacyNumber(old.bonus, -100, 100))
        throw Error("This character changed elsewhere. Reload before editing.");
      next.skills[row.name] = {
        rank: training.rank,
        extra: total - modifier(next.scores[a]) - training.rank * next.proficiency,
      };
    }
  }
  if (
    ["traits", "ideals", "bonds", "flaws"].some((field) =>
      changed(/** @type {keyof typeof incoming} */ (field)),
    )
  )
    put("description");
  for (const field of /** @type {const} */ (["attacks", "spells", "resources"])) {
    const source = field === "resources" ? "features" : field;
    if (changed(/** @type {keyof typeof incoming} */ (source)) && converted[field].length)
      put(/** @type {keyof typeof next} */ (field));
  }
  // Preserve imported prose as well as the structured values. Retain it
  // without replacing custom notes, attacks, spells, or equipment.
  const excerpts = ["attacks", "equipment", "spells", "proficiencies"]
    .filter((field) => changed(/** @type {keyof typeof incoming} */ (field)))
    .map((field) => String(incoming[/** @type {keyof typeof incoming} */ (field)] || "").trim())
    .filter((text) => text && !next.notes.includes(text));
  if (excerpts.length) next.notes = [next.notes, ...excerpts].filter(Boolean).join("\n\n");
  assertGameplayEdit(p, seat, current, next);
  p.sheet = sheetSchema.parse(statsOnly(next));
  p.name = p.sheet.name;
  p.sheetRevision = (p.sheetRevision || 0) + 1;
  table.sheets = [...table.sheets.filter((s) => s.purseId !== p.id), incoming];
}
/** @param {unknown} a @param {unknown} b */
const same = (a, b) => JSON.stringify(a, ordered) === JSON.stringify(b, ordered);
/** @param {string} _key @param {any} value */
function ordered(_key, value) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((k) => [k, value[k]]),
      )
    : value;
}
/** @param {import("./model.mjs").PlaySheet["equipment"]} items */
const financialItems = (items) =>
  items.map(({ id, name, kind = "item", unitCopper = 0, quantity }) => ({
    id,
    name,
    kind,
    unitCopper,
    quantity,
  }));
/** @param {import("../quire/types.ts").Coins} coins */
const value = (coins) =>
  coins.cp + coins.sp * 10 + coins.ep * 50 + coins.gp * 100 + coins.pp * 1000;

/** Mutates only a private transaction snapshot. Callers commit it atomically/CAS.
 * Compare only changed groups, so saving HP never rolls back a simultaneous purchase.
 * @param {{purses: import("../quire/types.ts").Purse[], holdings: import("../quire/types.ts").Holding[], ledger: import("../quire/types.ts").LedgerLine[], sheets?: import("../quire/sheet.ts").CharacterSheet[]}} table
 * @param {{role: string, purseIds: string[]}} seat
 * @param {{purseId: string, before: import("./model.mjs").PlaySheet, sheet: import("./model.mjs").PlaySheet}} input
 * @param {string} receipt
 */
export function editCharacter(table, seat, input, receipt, at = Date.now()) {
  const p = table.purses.find((p) => p.id === input.purseId && p.kind === "character");
  if (!p || (seat.role !== "dm" && !seat.purseIds.includes(p.id)))
    throw Error("You do not control this character.");
  const before = sheetSchema.parse(input.before),
    next = sheetSchema.parse(input.sheet);
  const current = characterSheet(
    p,
    table.holdings,
    table.sheets?.find((s) => s.purseId === p.id),
  );
  keepAdvancement(before, next, current);
  assertGameplayEdit(p, seat, before, next);
  const statChange = !same(statsOnly(before), statsOnly(next));
  if (statChange && seat.role === "dm" && p.sheetReadOnlyForDm)
    throw Error(
      "Only the profile owner can edit this character sheet. The DM can manage its funds and inventory.",
    );
  const coinChange = !same(before.coins, next.coins);
  const itemChange = !same(before.equipment, next.equipment);
  const consumption =
    seat.role !== "dm" &&
    next.equipment.every((item) => {
      const old = before.equipment.find((x) => x.id === item.id);
      return (
        old &&
        item.quantity <= old.quantity &&
        same({ ...item, quantity: old.quantity, equipped: old.equipped }, old)
      );
    });
  const grant =
    coinChange ||
    (!consumption && !same(financialItems(before.equipment), financialItems(next.equipment)));
  if (
    seat.role !== "dm" &&
    ((coinChange && !canEditCharacterField(p, "coins")) ||
      (!consumption &&
        !same(financialItems(before.equipment), financialItems(next.equipment)) &&
        !canEditCharacterField(p, "equipment")))
  )
    throw Error(
      "Only the DM can add or adjust funds and items. Use purchases, transfers or a DM-approved award.",
    );
  if (
    seat.role !== "dm" &&
    !canEditCharacterField(p, "scores") &&
    before.scores.cha !== next.scores.cha
  )
    throw Error("Ask the DM to change Charisma used for campaign prices.");
  if (
    (statChange && !same(statsOnly(before), statsOnly(current))) ||
    (coinChange && !same(before.coins, current.coins)) ||
    (itemChange && !same(before.equipment, current.equipment))
  )
    throw Error("This character changed elsewhere. Export your draft, reload and retry.");
  if (statChange || !p.sheet) {
    p.sheet = statsOnly(statChange ? next : current);
    p.name = p.sheet.name;
    p.portrait = p.sheet.portrait || undefined;
  }
  if (coinChange) {
    if (!Number.isSafeInteger(value(next.coins))) throw Error("Coin total is too large.");
    p.coins = next.coins;
  }
  if (itemChange) {
    const ids = new Set();
    const owned = table.holdings.filter((h) => h.purseId === p.id && !h.custody && !h.reservedFor);
    const updated = next.equipment.map((item, i) => {
      const old = item.id ? owned.find((h) => h.id === item.id) : undefined;
      if (item.id && !old) throw Error("Unknown inventory item. Reload the sheet.");
      const id = old?.id || `${receipt}-item-${i}`;
      if (ids.has(id)) throw Error("Duplicate inventory item.");
      ids.add(id);
      // The sheet showed the presented record: keep the true item, change only what it may.
      if (old && isUnidentified(old)) return keepIdentity(old, item);
      // A value or quantity a player sets has no reference price (NPC barter,
      // docs/NPC-BARTER.md). A DM edit confirms it again.
      const valueChanged =
        !old ||
        old.name !== item.name ||
        (old.kind || "item") !== (item.kind || "item") ||
        (old.unitCopper || 0) !== (item.unitCopper || 0) ||
        item.quantity > old.quantity;
      const valueSource = valueChanged ? (seat.role === "dm" ? undefined : "player") : old?.valueSource;
      const row = {
        ...old,
        ...item,
        id,
        purseId: p.id,
        kind: item.kind || "item",
        unitCopper: item.unitCopper || 0,
      };
      if (valueSource) row.valueSource = valueSource;
      else delete row.valueSource;
      return row;
    });
    table.holdings = [...table.holdings.filter((h) => h.purseId !== p.id || h.custody || h.reservedFor), ...updated];
  }
  p.sheetRevision = (p.sheetRevision || 0) + 1;
  if (grant)
    table.ledger.push({
      id: receipt + "-adjustment",
      at,
      purseId: p.id,
      shopId: null,
      transactionType: "adjustment",
      copper: value(p.coins) - value(current.coins),
      summary:
        (seat.role === "dm"
          ? "DM character-sheet adjustment: "
          : "DM-authorized player adjustment: ") +
        (coinChange ? "funds" : "") +
        (itemChange ? " inventory" : ""),
    });
  return characterSheet(p, table.holdings);
}

/** XP and milestones (tabletop protocol 21): a client that doesn't know these fields sends
 * neither in its baseline or its sheet, so the stored values are kept rather than erased.
 * @param {import("./model.mjs").PlaySheet} before
 * @param {import("./model.mjs").PlaySheet} next
 * @param {import("./model.mjs").PlaySheet} current */
export function keepAdvancement(before, next, current) {
  for (const key of /** @type {const} */ (["xp", "milestoneLevel"]))
    if (before[key] === undefined && next[key] === undefined && current[key] !== undefined) {
      before[key] = current[key];
      next[key] = current[key];
    }
}
/** Authoritative gameplay allowlist. Permission to build a sheet never grants money/items.
 * @param {import('../quire/types.ts').Purse} purse
 * @param {{role:string}} seat
 * @param {import('./model.mjs').PlaySheet} before
 * @param {import('./model.mjs').PlaySheet} next */
export function assertGameplayEdit(purse, seat, before, next) {
  if (seat.role === "dm") return;
  const normalize = (/** @type {import('./model.mjs').PlaySheet} */ sheet) => ({
    ...sheet,
    hp: 0,
    tempHp: 0,
    inspiration: false,
    deathSuccesses: 0,
    deathFailures: 0,
    conditions: "",
    notes: "",
    coins: {},
    equipment: [],
    resources: sheet.resources.map(({ current: _current, ...r }) => r),
    slots: sheet.slots.map(({ used: _used, ...r }) => r),
    spells: sheet.spells.map(({ prepared: _prepared, ...r }) => r),
  });
  const permitted = (/** @type {import("./model.mjs").PlaySheet} */ sheet) =>
    Object.fromEntries(
      Object.entries(normalize(sheet)).map(([key, value]) => [
        key,
        canEditCharacterField(purse, key) ? null : value,
      ]),
    );
  if (!same(permitted(before), permitted(next)))
    throw Error(
      "Character editing is locked. Only the DM can approve these changes. Ask the DM to open editing; gameplay actions remain available.",
    );
  if (!canEditCharacterField(purse, "coins") && !same(before.coins, next.coins))
    throw Error("Only the DM can adjust funds.");
  // Experience is the DM's award; a player who may edit the level may also correct it.
  if (
    !canEditCharacterField(purse, "level") &&
    (before.xp !== next.xp || before.milestoneLevel !== next.milestoneLevel)
  )
    throw Error("Only the DM can award XP or milestones.");
  for (const item of canEditCharacterField(purse, "equipment") ? [] : next.equipment) {
    const old = before.equipment.find((x) => x.id === item.id);
    if (
      !old ||
      item.quantity > old.quantity ||
      !same({ ...item, quantity: old.quantity, equipped: old.equipped }, old)
    )
      throw Error(
        "Only the DM can approve item changes; players may equip or consume existing items while editing is locked.",
      );
  }
}
