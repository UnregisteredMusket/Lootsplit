// An item's quick facts (owner, 2026-12-29: "while items are given a description, they don't have
// their quick facts at the top of the page, such as their damage die. That should all be easy to
// find and display accurate data for each item on the list").
//
// Every fact is read from the bundled SRD row's own records (its weapon, armour, rarity and
// attunement fields), never from its prose, so a number here is the book's number. Used by the
// item page (public-item-detail.ts) and by the index the item list is drawn from
// (scripts/build-public-items.mjs), so the two always agree.

/**
 * @typedef {{ label: string, value: string }} ItemFact
 * @typedef {{
 *   type: string,
 *   facts: ItemFact[],
 *   summary: string,
 *   weight: number,
 *   attunement: boolean,
 * }} ItemFacts
 *   `type` is the line under the name ("Martial ranged weapon"; "Weapon (longsword), rare (requires
 *   attunement)"), `facts` the labelled rows in reading order, `summary` the short line a list row
 *   shows ("1d8 piercing · Ammunition (150/600), Heavy, Two-Handed").
 */

/**
 * The SRD's ranged weapons that say so with no Ammunition property (the weapons tables list the
 * Dart with the Simple Ranged weapons and SRD 5.1's Net with the Martial Ranged ones).
 */
const RANGED_BY_NAME = /^(dart|net)$/i;
/**
 * Rows Open5e files under Weapon that the SRD lists in its Adventuring Gear table (they can be
 * thrown or swung, and have no weapon record).
 */
export const GEAR_FILED_AS_WEAPONS = ["Acid", "Alchemist's Fire", "Holy Water", "Net", "Oil", "Torch"];

/** @param {unknown} v */
const text = (v) => (typeof v === "string" ? v.trim() : "");
/** @param {string} s */
const sentence = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** "55.000" → 55, "0.250" → 0.25. @param {unknown} v */
const numberOf = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
/** 55 → "55 lb", 0.25 → "0.25 lb". @param {number} w @param {string} [unit] */
export const weightText = (w, unit = "lb") => (w > 0 ? `${String(Math.round(w * 1000) / 1000)} ${unit || "lb"}` : "");

/**
 * The SRD category an item is shown under. @param {any} row
 * @returns {string}
 */
export function itemGroup(row) {
  const group = text(row?.category?.name ?? row?.category);
  return group === "Weapon" && !row?.weapon && !row?.rarity && GEAR_FILED_AS_WEAPONS.includes(text(row?.name)) ? "Adventuring Gear" : group;
}

/**
 * @param {any} row a bundled `items-*` or `magicitems-*` row
 * @returns {ItemFacts}
 */
export function itemFacts(row) {
  /** @type {ItemFact[]} */
  const facts = [];
  /** @type {string[]} */
  const brief = [];
  const group = itemGroup(row);
  const rarity = text(row?.rarity?.name).toLowerCase();
  const attunement = !!row?.requires_attunement;
  const weapon = row?.weapon ?? null;
  const armor = row?.armor ?? null;
  const shield = /^shield$/i.test(text(armor?.name)) || group === "Shield";
  let kind = group ? sentence(group.toLowerCase()) : "Item";
  // The weapon's or armour's own numbers. A magic item shows them as its base item's, in one
  // row: its bonus is in its description, so "Armor class 18" beside "Plate Armor +1" would mislead.
  /** @type {ItemFact[]} */
  const base = [];

  if (weapon) {
    /** @type {{ property?: { name?: string, type?: string | null }, detail?: string | null }[]} */
    const all = Array.isArray(weapon.properties) ? weapon.properties : [];
    const has = (/** @type {string} */ name) => all.some((p) => text(p.property?.name).toLowerCase() === name);
    const mastery = all.filter((p) => text(p.property?.type) === "Mastery").map((p) => text(p.property?.name));
    const plain = all.filter((p) => text(p.property?.type) !== "Mastery");
    const ranged = has("ammunition") || RANGED_BY_NAME.test(text(weapon.name));
    if (!rarity) kind = weapon.is_improvised ? "Improvised weapon" : `${weapon.is_martial ? "Martial" : "Simple"} ${ranged ? "ranged" : "melee"} weapon`;
    // SRD 5.1's Net deals no damage (the row says 0): no Damage rows for it.
    const dice = /[1-9]/.test(text(weapon.damage_dice)) ? text(weapon.damage_dice) : "";
    const damageType = dice ? text(weapon.damage_type?.name) : "";
    if (dice) base.push({ label: "Damage", value: dice });
    if (damageType) base.push({ label: "Damage type", value: damageType });
    // The book's own wording of each property, its detail in brackets ("Versatile (1d10)").
    const named = plain.map((p) => `${text(p.property?.name)}${text(p.detail) ? ` (${text(p.detail)})` : ""}`).filter(Boolean);
    if (named.length) base.push({ label: "Properties", value: named.join(", ") });
    // Normal and long range, from the Ammunition or Thrown property.
    const reach = plain.map((p) => /(\d+)\s*\/\s*(\d+)/.exec(text(p.detail))).find(Boolean);
    const unit = text(weapon.distance_unit) === "feet" || !text(weapon.distance_unit) ? "ft" : text(weapon.distance_unit);
    if (reach) base.push({ label: "Range", value: `${reach[1]}/${reach[2]} ${unit}` });
    if (mastery.length) base.push({ label: "Mastery", value: mastery.join(", ") });
    if (dice) brief.push(`${dice}${damageType ? ` ${damageType.toLowerCase()}` : ""}`);
    // A list row keeps the range's numbers and drops the rest of a property's detail.
    const short = plain.map((p) => {
      const detail = text(p.detail);
      const numbers = /(\d+)\s*\/\s*(\d+)/.exec(detail);
      return `${text(p.property?.name)}${numbers ? ` (${numbers[1]}/${numbers[2]})` : /^\d*d\d+$/.test(detail) ? ` (${detail})` : ""}`;
    });
    if (short.length) brief.push(short.join(", "));
  }
  if (armor) {
    const ac = text(armor.ac_display) || (armor.ac_base ? String(armor.ac_base) : "");
    if (!rarity) kind = shield ? "Shield" : `${sentence(text(armor.category))} armor`.trim();
    // A shield adds to the wearer's Armor Class; armour sets it.
    const shown = shield && ac ? `+${ac}` : ac;
    if (shown) base.push({ label: "Armor class", value: shown });
    if (armor.strength_score_required) base.push({ label: "Strength", value: String(armor.strength_score_required) });
    if (armor.grants_stealth_disadvantage) base.push({ label: "Stealth", value: "Disadvantage" });
    if (shown) brief.push(`AC ${shown}`);
    if (armor.strength_score_required) brief.push(`Str ${armor.strength_score_required}`);
    if (armor.grants_stealth_disadvantage) brief.push("Stealth disadvantage");
  }
  if (rarity) {
    // As the SRD writes a magic item's line: "Weapon (longsword), rare (requires attunement)".
    const of = text(weapon?.name ?? armor?.name);
    const detail = text(row?.attunement_detail).replace(/^requires attunement\s*/i, "");
    kind = `${kind}${of && of.toLowerCase() !== text(row?.name).toLowerCase() ? ` (${of.toLowerCase()})` : ""}, ${rarity}${attunement ? ` (requires attunement${detail ? ` ${detail}` : ""})` : ""}`;
    facts.push({ label: "Rarity", value: sentence(rarity) });
    if (attunement) facts.push({ label: "Attunement", value: detail ? `Required ${detail}` : "Required" });
    if (brief.length) facts.push({ label: weapon ? "Base weapon" : "Base armor", value: `${of ? `${of}: ` : ""}${brief.join(" · ")}` });
  } else facts.push(...base);
  // SRD 5.2 tools open with the ability they use ("Ability: Dexterity. Utilize: …").
  const ability = group === "Tools" ? /^Ability:\s*([A-Z][a-z]+)\./.exec(text(row?.desc))?.[1] : "";
  if (ability) facts.push({ label: "Ability", value: ability });
  const weight = numberOf(row?.weight);
  if (weight) facts.push({ label: "Weight", value: weightText(weight, text(row?.weight_unit)) });
  return { type: kind, facts, summary: brief.join(" · "), weight, attunement };
}
