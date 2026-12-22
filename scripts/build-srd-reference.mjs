// Builds src/lib/quire/srd/*.json, the bundled copy of the SRD reference that the Library
// search, the encounter creature list and the NPC and quest generators read
// (src/lib/quire/srd-reference.ts). Owner, 2026-12-17: an offline copy, loaded when the app
// starts, instead of asking Open5e while people play.
// Source: Open5e v2 (https://api.open5e.com), SRD 5.1 ("srd-2014") and SRD 5.2 ("srd-2024"),
// CC-BY-4.0 (credited in src/lib/website/resources.ts). Rows are kept exactly as Open5e returns
// them for these fields, so the same code reads a bundled row and a live one.
// Refresh with: node scripts/build-srd-reference.mjs [section…]   (then review the diff and run the tests)
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * The fields the app reads: OPEN5E_FIELDS (open5e.ts) plus the encounter index's (index.mjs).
 * Classes, species, backgrounds, feats and rules (owner, 2026-12-22: "all categories listed on
 * the website") ask only top-level fields: Open5e answers 500 to nested `__fields` on classes.
 * @type {Record<"items" | "magicitems" | "spells" | "creatures" | "conditions" | "classes" | "species" | "backgrounds" | "feats" | "rules", Record<string, string> & {fields: string}>}
 */
export const SRD_SECTION_FIELDS = {
  items: {
    fields: "key,name,desc,cost,category,weight,weight_unit,weapon,armor,document",
    category__fields: "name",
    document__fields: "key,name",
  },
  magicitems: {
    fields:
      "key,name,desc,cost,category,rarity,weight,weight_unit,requires_attunement,attunement_detail,weapon,armor,document",
    category__fields: "name",
    rarity__fields: "name",
    document__fields: "key,name",
  },
  spells: {
    fields:
      "key,name,desc,higher_level,level,school,casting_time,range_text,range,duration,verbal,somatic,material,material_specified,concentration,ritual,reaction_condition,classes,document",
    school__fields: "name",
    classes__fields: "name",
    document__fields: "key,name",
  },
  creatures: {
    fields:
      "key,name,desc,type,size,armor_class,hit_points,challenge_rating,experience_points,initiative_bonus,ability_scores,modifiers,speed,traits,actions,environments,document",
    type__fields: "name",
    size__fields: "key,name",
    traits__fields: "name,desc",
    actions__fields: "name,desc",
    environments__fields: "name",
    document__fields: "key,name",
  },
  conditions: {
    fields: "key,name,document,descriptions",
    document__fields: "key,name",
  },
  classes: {
    fields: "key,name,desc,hit_dice,hit_points,saving_throws,caster_type,primary_abilities,subclass_of,features,document",
  },
  species: {
    fields: "key,name,desc,is_subspecies,subspecies_of,traits,document",
  },
  backgrounds: {
    fields: "key,name,desc,benefits,document",
  },
  feats: {
    fields: "key,name,desc,type,prerequisite,benefits,document",
  },
  rules: {
    fields: "key,name,desc,index,ruleset,document",
  },
};
/** The rule chapters ("Combat", "Spellcasting"…): each becomes a rule of its own, and names its rules' chapter. */
const RULESET_FIELDS = { fields: "key,name,desc,document", document__fields: "key,name" };
const SRD_EDITIONS = ["srd-2014", "srd-2024"];

/** @param {keyof typeof SRD_SECTION_FIELDS | "rulesets"} kind @param {string} document */
async function section(kind, document) {
  let url =
    `https://api.open5e.com/v2/${kind}/?` +
    new URLSearchParams({
      document__key__in: document,
      limit: "100",
      ordering: "name",
      ...(kind === "rulesets" ? RULESET_FIELDS : SRD_SECTION_FIELDS[kind]),
    });
  const rows = [];
  let count = -1;
  while (url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error(`${kind} ${document}: HTTP ${response.status}`);
    const data = await response.json();
    count = data.count;
    rows.push(...data.results);
    url = data.next;
  }
  // A short read must never replace a complete file.
  if (rows.length !== count || !rows.length)
    throw new Error(`${kind} ${document}: read ${rows.length} of ${count}`);
  return rows;
}

/**
 * Cross-reference lists and class-table data are not read by the app; leaving them out of the
 * new sections saves about a quarter of their size.
 * @param {any} value
 * @returns {any}
 */
function trim(value) {
  if (Array.isArray(value)) return value.map(trim);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== "crossreferences" && key !== "data_for_class_table")
      .map(([key, v]) => [key, trim(v)]),
  );
}

/**
 * Rules arrive with their chapter as a bare key and their document as a bare key. Each rule gets
 * its chapter's name and the same `{key, name}` document as every other section; each chapter
 * with its own text is added as a rule (index 0), so "Combat" is found as well as "Attack".
 * @param {any[]} rows @param {string} document
 */
async function withChapters(rows, document) {
  const chapters = await section("rulesets", document);
  const byKey = new Map(chapters.map((c) => [c.key, c]));
  const doc = chapters[0]?.document;
  if (!doc?.key) throw new Error(`rulesets ${document}: no document`);
  const shaped = rows.map((r) => ({
    ...r,
    document: doc,
    ruleset: { key: r.ruleset, name: byKey.get(r.ruleset)?.name ?? "" },
  }));
  const intros = chapters
    .filter((c) => String(c.desc ?? "").trim())
    .map((c) => ({ key: c.key, name: c.name, desc: c.desc, index: 0, ruleset: { key: c.key, name: c.name }, document: doc }));
  return [...intros, ...shaped].sort((a, b) => String(a.name).localeCompare(String(b.name), "en"));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = fileURLToPath(new URL("../src/lib/quire/srd/", import.meta.url));
  // `node scripts/build-srd-reference.mjs classes feats` rebuilds only those sections and keeps
  // the others (and their manifest counts) as they are.
  const all = /** @type {(keyof typeof SRD_SECTION_FIELDS)[]} */ (Object.keys(SRD_SECTION_FIELDS));
  const only = process.argv.slice(2);
  for (const kind of only) if (!all.includes(/** @type {any} */ (kind))) throw new Error(`Unknown section ${kind}`);
  /** @type {{source: string, license: string, sections: Record<string, number>}} */
  const manifest = only.length
    ? JSON.parse(readFileSync(`${dir}manifest.json`, "utf8"))
    : { source: "Open5e v2", license: "CC-BY-4.0", sections: {} };
  for (const kind of only.length ? /** @type {typeof all} */ (only) : all) {
    for (const document of kind === "conditions" ? ["core"] : SRD_EDITIONS) {
      let rows = await section(kind, document);
      if (kind === "rules") rows = await withChapters(rows, document);
      if (["classes", "species", "backgrounds", "feats", "rules"].includes(kind)) rows = rows.map(trim);
      const name = kind === "conditions" ? "conditions" : `${kind}-${document}`;
      writeFileSync(`${dir}${name}.json`, JSON.stringify({ rows }) + "\n");
      manifest.sections[name] = rows.length;
      console.log(name, rows.length);
    }
  }
  writeFileSync(`${dir}manifest.json`, JSON.stringify(manifest, null, 2) + "\n");
}
