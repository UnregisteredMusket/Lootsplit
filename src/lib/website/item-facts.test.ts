import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { GEAR_FILED_AS_WEAPONS, itemFacts, itemGroup, weightText } from "./item-facts.mjs";
import { PUBLIC_ITEMS } from "./public-items.ts";

type Row = { key: string; name: string; weapon?: { name: string } | null; armor?: unknown; rarity?: unknown; category?: { name: string } };
const rows = (section: string) => (JSON.parse(readFileSync(new URL(`../quire/srd/${section}.json`, import.meta.url), "utf8")) as { rows: Row[] }).rows;
const SECTIONS = ["items-srd-2024", "items-srd-2014", "magicitems-srd-2024", "magicitems-srd-2014"] as const;
const row = (section: string, name: string) => rows(section).find((r) => r.name === name)!;
const line = (section: string, name: string) => { const f = itemFacts(row(section, name)); return [f.type, ...f.facts.map((x) => `${x.label}: ${x.value}`)]; };

test("a weapon's facts are the weapons table's: damage, properties, range, mastery, weight", () => {
  assert.deepEqual(line("items-srd-2024", "Longbow"), ["Martial ranged weapon", "Damage: 1d8", "Damage type: Piercing", "Properties: Ammunition (Range 150/600; Arrow), Heavy, Two-Handed", "Range: 150/600 ft", "Mastery: Slow", "Weight: 2 lb"]);
  assert.equal(itemFacts(row("items-srd-2024", "Longbow")).summary, "1d8 piercing · Ammunition (150/600), Heavy, Two-Handed");
  assert.deepEqual(line("items-srd-2014", "Longbow"), ["Martial ranged weapon", "Damage: 1d8", "Damage type: Piercing", "Properties: Ammunition (range 150/600), Two-Handed, Heavy", "Range: 150/600 ft", "Weight: 2 lb"]);
  assert.deepEqual(line("items-srd-2024", "Dagger"), ["Simple melee weapon", "Damage: 1d4", "Damage type: Piercing", "Properties: Finesse, Light, Thrown (Range 20/60)", "Range: 20/60 ft", "Mastery: Nick", "Weight: 1 lb"]);
  // A quarter of a pound, and a ranged weapon that says so with no Ammunition property.
  assert.deepEqual(line("items-srd-2024", "Dart").slice(0, 1).concat(line("items-srd-2024", "Dart").slice(-1)), ["Simple ranged weapon", "Weight: 0.25 lb"]);
  // The two books differ: each page section shows its own book's numbers.
  assert.equal(line("items-srd-2024", "Lance")[1], "Damage: 1d10");
  assert.equal(line("items-srd-2014", "Lance")[1], "Damage: 1d12");
  // SRD 5.1's Net is a martial ranged weapon that deals no damage.
  assert.deepEqual(line("items-srd-2014", "Net"), ["Martial ranged weapon", "Properties: Special (Net), Thrown (range 5/15)", "Range: 5/15 ft", "Weight: 3 lb"]);
});

test("every weapon is melee or ranged as the SRD's weapons tables list it", () => {
  const RANGED = ["Blowgun", "Dart", "Hand Crossbow", "Heavy Crossbow", "Light Crossbow", "Longbow", "Musket", "Pistol", "Shortbow", "Sling", "Crossbow, Hand", "Crossbow, Heavy", "Crossbow, Light", "Net"];
  let seen = 0;
  for (const section of ["items-srd-2024", "items-srd-2014"])
    for (const r of rows(section).filter((x) => x.weapon)) {
      const type = itemFacts(r).type;
      assert.match(type, /^(Simple|Martial) (melee|ranged) weapon$/, r.name);
      assert.equal(/ranged/.test(type), RANGED.includes(r.name), `${section} ${r.name}: ${type}`);
      assert.ok(itemFacts(r).facts.some((f) => f.label === "Weight") || r.name === "Sling", `${r.name} has a weight`);
      seen++;
    }
  assert.ok(seen >= 70, "both books' weapons were read");
});

test("armour's facts are the armour table's: Armor Class, Strength, Stealth, weight", () => {
  assert.deepEqual(line("items-srd-2024", "Chain Mail"), ["Heavy armor", "Armor class: 16", "Strength: 13", "Stealth: Disadvantage", "Weight: 55 lb"]);
  assert.deepEqual(line("items-srd-2024", "Leather Armor"), ["Light armor", "Armor class: 11 + Dex modifier", "Weight: 10 lb"]);
  assert.deepEqual(line("items-srd-2024", "Half Plate Armor"), ["Medium armor", "Armor class: 15 + Dex modifier (max 2)", "Stealth: Disadvantage", "Weight: 40 lb"]);
  assert.deepEqual(line("items-srd-2024", "Plate Armor"), ["Heavy armor", "Armor class: 18", "Strength: 15", "Stealth: Disadvantage", "Weight: 65 lb"]);
  // A shield adds to Armor Class.
  assert.deepEqual(line("items-srd-2024", "Shield"), ["Shield", "Armor class: +2", "Weight: 6 lb"]);
  assert.equal(itemFacts(row("items-srd-2024", "Chain Mail")).summary, "AC 16 · Str 13 · Stealth disadvantage");
  for (const section of ["items-srd-2024", "items-srd-2014"])
    for (const r of rows(section).filter((x) => x.armor)) assert.ok(itemFacts(r).facts.some((f) => f.label === "Armor class"), `${section} ${r.name}`);
});

test("a magic item says its rarity and attunement, and its base weapon or armour in one row", () => {
  assert.deepEqual(line("magicitems-srd-2024", "Flame Tongue Longsword"), ["Weapon (longsword), rare (requires attunement)", "Rarity: Rare", "Attunement: Required", "Base weapon: Longsword: 1d8 slashing · Versatile (1d10)", "Weight: 3 lb"]);
  assert.deepEqual(line("magicitems-srd-2024", "Staff of Healing"), ["Staff, rare (requires attunement by a Bard, Cleric, or Druid)", "Rarity: Rare", "Attunement: Required by a Bard, Cleric, or Druid"]);
  assert.deepEqual(line("magicitems-srd-2024", "Bag of Holding"), ["Wondrous item, uncommon", "Rarity: Uncommon"]);
  // The base armour's Armor Class is never shown as the magic armour's own.
  for (const section of ["magicitems-srd-2024", "magicitems-srd-2014"])
    for (const r of rows(section)) {
      const f = itemFacts(r);
      assert.equal(f.facts[0]?.label, "Rarity", `${section} ${r.name}`);
      assert.ok(!f.facts.some((x) => x.label === "Armor class" || x.label === "Damage"), `${section} ${r.name}`);
      assert.match(f.type, /, (common|uncommon|rare|very rare|legendary|artifact)( \(requires attunement.*\))?$/, `${section} ${r.name}: ${f.type}`);
    }
});

test("gear, tools and the six goods filed as weapons", () => {
  assert.deepEqual(line("items-srd-2024", "Thieves' Tools"), ["Tools", "Ability: Dexterity", "Weight: 1 lb"]);
  assert.deepEqual(line("items-srd-2024", "Rope"), ["Adventuring gear", "Weight: 5 lb"]);
  assert.deepEqual(line("items-srd-2024", "Warhorse"), ["Mount"]);
  // Acid, Alchemist's Fire, Holy Water, Net, Oil and Torch are in SRD 5.2's Adventuring Gear table.
  for (const name of GEAR_FILED_AS_WEAPONS) {
    assert.equal(itemGroup(row("items-srd-2024", name)), "Adventuring Gear", name);
    assert.equal(PUBLIC_ITEMS.find((i) => i.name === name)!.group, "Adventuring Gear", name);
    assert.equal(PUBLIC_ITEMS.find((i) => i.name === name)!.shop, "general", name);
  }
  assert.equal(weightText(0), "");
  assert.equal(weightText(0.5), "0.5 lb");
});

test("every item on the list has facts that match its page: the index row is drawn from the same record", () => {
  const byKey = new Map<string, Row>(SECTIONS.flatMap((section) => rows(section).map((r): [string, Row] => [`${section}/${r.key}`, r])));
  let weapons = 0;
  for (const item of PUBLIC_ITEMS) {
    const lead = byKey.get(item.refs[0]!.join("/"))!;
    assert.ok(lead, item.slug);
    const facts = itemFacts(lead);
    assert.equal(item.group, itemGroup(lead), item.slug);
    assert.equal(!!item.attune, facts.attunement, item.slug);
    if (!item.magic) {
      assert.equal(item.facts ?? "", facts.summary, item.slug);
      assert.equal(item.weight ?? 0, facts.weight, item.slug);
      if (lead.weapon) weapons++;
    } else assert.equal(item.facts, undefined, `${item.slug}: a magic item's row says its rarity and attunement`);
    // No fact is empty, and none repeats.
    assert.ok(facts.facts.every((f) => f.label && f.value), item.slug);
    assert.equal(new Set(facts.facts.map((f) => f.label)).size, facts.facts.length, item.slug);
  }
  assert.ok(weapons >= 38);
});
