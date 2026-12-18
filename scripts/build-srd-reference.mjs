// Builds src/lib/quire/srd/*.json, the bundled copy of the SRD reference that the Library
// search, the encounter creature list and the NPC and quest generators read
// (src/lib/quire/srd-reference.ts). Owner, 2026-12-17: an offline copy, loaded when the app
// starts, instead of asking Open5e while people play.
// Source: Open5e v2 (https://api.open5e.com), SRD 5.1 ("srd-2014") and SRD 5.2 ("srd-2024"),
// CC-BY-4.0 (credited in src/lib/website/resources.ts). Rows are kept exactly as Open5e returns
// them for these fields, so the same code reads a bundled row and a live one.
// Refresh with: node scripts/build-srd-reference.mjs   (then review the diff and run the tests)
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * The fields the app reads: OPEN5E_FIELDS (open5e.ts) plus the encounter index's (index.mjs).
 * @type {Record<"items" | "magicitems" | "spells" | "creatures" | "conditions", Record<string, string> & {fields: string}>}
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
};
const SRD_EDITIONS = ["srd-2014", "srd-2024"];

/** @param {keyof typeof SRD_SECTION_FIELDS} kind @param {string} document */
async function section(kind, document) {
  let url =
    `https://api.open5e.com/v2/${kind}/?` +
    new URLSearchParams({
      document__key__in: document,
      limit: "100",
      ordering: "name",
      ...SRD_SECTION_FIELDS[kind],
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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = fileURLToPath(new URL("../src/lib/quire/srd/", import.meta.url));
  /** @type {{source: string, license: string, sections: Record<string, number>}} */
  const manifest = { source: "Open5e v2", license: "CC-BY-4.0", sections: {} };
  for (const kind of /** @type {(keyof typeof SRD_SECTION_FIELDS)[]} */ (Object.keys(SRD_SECTION_FIELDS))) {
    for (const document of kind === "conditions" ? ["core"] : SRD_EDITIONS) {
      const rows = await section(kind, document);
      const name = kind === "conditions" ? "conditions" : `${kind}-${document}`;
      writeFileSync(`${dir}${name}.json`, JSON.stringify({ rows }) + "\n");
      manifest.sections[name] = rows.length;
      console.log(name, rows.length);
    }
  }
  writeFileSync(`${dir}manifest.json`, JSON.stringify(manifest, null, 2) + "\n");
}
