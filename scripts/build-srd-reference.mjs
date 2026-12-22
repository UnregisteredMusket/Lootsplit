// Builds src/lib/quire/srd/*.json, the bundled copy of the SRD reference that the Library
// search, the encounter creature list and the NPC and quest generators read
// (src/lib/quire/srd-reference.ts). Owner, 2026-12-17: an offline copy, loaded when the app
// starts, instead of asking Open5e while people play.
// Source: Open5e v2 (https://api.open5e.com), SRD 5.1 ("srd-2014") and SRD 5.2 ("srd-2024"),
// CC-BY-4.0 (credited in src/lib/website/resources.ts). Rows are kept exactly as Open5e returns
// them for these fields, so the same code reads a bundled row and a live one.
// Refresh with: node scripts/build-srd-reference.mjs [section…]   (then review the diff and run the tests)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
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

/**
 * Every other document on Open5e's Data Sources page (owner, 2026-12-22: "Yes" to the
 * third-party books), bundled together as the "third-party" source. Left out: `core` (shared
 * condition names, already in conditions.json), `elderberry-inn-icons` (pictures only) and the
 * two SRDs. Mostly OGL 1.0a; see `src/lib/quire/open5e-sources.ts` for the licence notices.
 */
export const THIRD_PARTY_DOCUMENTS = [
  "a5e-ag", "a5e-ddg", "a5e-gpg", "a5e-mm", "bfrd", "ccdx", "deepm", "deepmx", "kp", "open5e",
  "open5e-2024", "spells-that-dont-suck", "tdcs", "tob", "tob-2023", "tob2", "tob3", "toh", "vom", "wz",
];

/** @param {keyof typeof SRD_SECTION_FIELDS | "rulesets"} kind @param {string} document @param {{allowEmpty?: boolean}} [options] */
async function section(kind, document, options = {}) {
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
  if (rows.length !== count || (!rows.length && !options.allowEmpty))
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
  // `--third-party` builds only the third-party files of the named (or all) sections.
  const thirdPartyOnly = process.argv.includes("--third-party");
  const only = process.argv.slice(2).filter((a) => a !== "--third-party");
  for (const kind of only) if (!all.includes(/** @type {any} */ (kind))) throw new Error(`Unknown section ${kind}`);
  /** @type {{source: string, license: string, sections: Record<string, number>}} */
  const manifest = only.length || thirdPartyOnly
    ? JSON.parse(readFileSync(`${dir}manifest.json`, "utf8"))
    : { source: "Open5e v2", license: "CC-BY-4.0", sections: {} };
  for (const kind of only.length ? /** @type {typeof all} */ (only) : all) {
    for (const document of thirdPartyOnly ? [] : kind === "conditions" ? ["core"] : SRD_EDITIONS) {
      let rows = await section(kind, document);
      if (kind === "rules") rows = await withChapters(rows, document);
      if (["classes", "species", "backgrounds", "feats", "rules"].includes(kind)) rows = rows.map(trim);
      const name = kind === "conditions" ? "conditions" : `${kind}-${document}`;
      writeFileSync(`${dir}${name}.json`, JSON.stringify({ rows }) + "\n");
      manifest.sections[name] = rows.length;
      console.log(name, rows.length);
    }
    // The third-party books, all documents in one file per section; sections they don't fill
    // (equipment, rules) get no file.
    if (kind === "rules") continue;
    let extra = await section(kind, THIRD_PARTY_DOCUMENTS.join(","), { allowEmpty: true });
    if (["classes", "species", "backgrounds", "feats", "creatures", "spells", "magicitems", "conditions"].includes(kind))
      extra = extra.map(trim);
    const name = `${kind}-third-party`;
    if (!extra.length) {
      delete manifest.sections[name];
      continue;
    }
    writeFileSync(`${dir}${name}.json`, JSON.stringify({ rows: extra }) + "\n");
    manifest.sections[name] = extra.length;
    console.log(name, extra.length);
  }
  if (thirdPartyOnly || !only.length) await writeThirdPartySources(dir);
  writeFileSync(`${dir}manifest.json`, JSON.stringify(manifest, null, 2) + "\n");
}

/**
 * Who made each third-party book and under which licence: `third-party-sources.json` (read by
 * the app for each entry's credit, as `third-party-sources.ts`) and `public/licenses/ogl-1.0a.txt`, the Open Game License
 * with a Section 15 that repeats every book's copyright notice, as the OGL requires. Notices come
 * from Open5e's v1 documents (v2 has none); a book v1 does not list gets one built from v2's
 * title, date, publisher and authors.
 * @param {string} dir
 */
async function writeThirdPartySources(dir) {
  const get = async (/** @type {string} */ url) => {
    const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return response.json();
  };
  const v1 = (await get("https://api.open5e.com/v1/documents/?limit=100")).results;
  /** @type {Record<string, any>} */
  const documents = {};
  for (const key of THIRD_PARTY_DOCUMENTS) {
    const d = await get(`https://api.open5e.com/v2/documents/${key}/`);
    const old = v1.find((/** @type {any} */ r) => r.v2_related_key === key);
    const year = String(d.publication_date ?? "").slice(0, 4);
    const publisher = d.publisher?.name ?? "";
    const given = String(old?.copyright ?? "").trim();
    // Some v1 notices are just "© Open Design LLC": the title goes in front, as Section 15 asks.
    const notice = given
      ? given.toLowerCase().includes(String(d.name).toLowerCase().slice(0, 12)) || /^ORC NOTICE/.test(given) || /^This work includes/.test(given)
        ? given
        : `${d.name} ${given}`
      : `${d.name}. Copyright ${year ? `${year} ` : ""}${publisher}${d.author ? `; Authors ${d.author}` : ""}.`;
    documents[key] = {
      name: d.name,
      publisher,
      author: d.author ?? "",
      licenses: (d.licenses ?? []).map((/** @type {any} */ l) => l.name),
      // Black Flag's own notice names the ORC License; Open5e's v2 record says CC BY 4.0.
      orc: /ORC License/i.test(notice),
      permalink: d.permalink ?? "",
      notice,
    };
  }
  // A module, not JSON: Node's test runner cannot import JSON without import attributes.
  writeFileSync(
    `${dir}third-party-sources.ts`,
    `// Generated by scripts/build-srd-reference.mjs --third-party. Do not edit by hand.\nexport const THIRD_PARTY_SOURCES: Record<\n  string,\n  { name: string; publisher: string; author: string; licenses: string[]; orc: boolean; permalink: string; notice: string }\n> = ${JSON.stringify(documents, null, 2)};\n`,
  );
  const ogl = await get("https://api.open5e.com/v2/licenses/ogl-10a/");
  const section15 = [
    "Open Game License v 1.0a Copyright 2000, Wizards of the Coast, LLC.",
    "System Reference Document 5.1 Copyright 2016, Wizards of the Coast, Inc.; Authors Mike Mearls, Jeremy Crawford, Chris Perkins, Rodney Thompson, Peter Lee, James Wyatt, Robert J. Schwalb, Bruce R. Cordell, Chris Sims, and Steve Townshend, based on original material by E. Gary Gygax and Dave Arneson.",
    ...Object.values(documents)
      .filter((d) => d.licenses.some((/** @type {string} */ l) => /open game/i.test(l)))
      .map((d) => d.notice),
    "Lootsplitter Copyright 2026, UnregisteredMusket.",
  ];
  const publicDir = fileURLToPath(new URL("../public/licenses/", import.meta.url));
  mkdirSync(publicDir, { recursive: true });
  writeFileSync(
    `${publicDir}ogl-1.0a.txt`,
    [
      "Open Game Content in Lootsplitter",
      "",
      "Lootsplitter bundles monsters, spells, magic items, classes, species, backgrounds, feats and conditions from the third-party books on Open5e (https://open5e.com). Everything taken from those books is Open Game Content, used under the Open Game License v1.0a below. Book titles, product names, publishers' names and trademarks are Product Identity of their owners and are named only to credit the source; Lootsplitter claims no affiliation. Content from the Black Flag SRD is used under the ORC License (Library of Congress TX 9-307-067), and content released under CC BY 4.0 under that licence; see Lootsplitter's Credits page.",
      "",
      String(ogl.desc).trim().replace(/\n*15\.?\s*COPYRIGHT NOTICE[\s\S]*$/i, ""),
      "",
      "15. COPYRIGHT NOTICE",
      ...section15,
      "",
    ].join("\n"),
  );
}
