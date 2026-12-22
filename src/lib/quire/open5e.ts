import type { CatalogItem, ItemCategory } from "./types.ts";
import { THIRD_PARTY_SOURCES } from "./srd/third-party-sources.ts";
export const OPEN5E_KINDS = [
  { value: "creatures", label: "Creatures" },
  { value: "items", label: "Equipment" },
  { value: "magicitems", label: "Magic items" },
  { value: "spells", label: "Spells" },
  { value: "conditions", label: "Conditions" },
  // Every other category on open5e.com (owner, 2026-12-22: "all categories listed on the website").
  { value: "classes", label: "Classes" },
  { value: "species", label: "Species" },
  { value: "backgrounds", label: "Backgrounds" },
  { value: "feats", label: "Feats" },
  { value: "rules", label: "Rules" },
] as const;
export type OpenKind = (typeof OPEN5E_KINDS)[number]["value"];
/**
 * Where an entry comes from: one of the two SRDs, or "third-party", every other book on Open5e's
 * Data Sources page (owner, 2026-12-22), searched together and credited book by book.
 */
export type OpenEdition = "srd-2014" | "srd-2024" | "third-party";
export const OPEN5E_SOURCES: { value: OpenEdition; label: string }[] = [
  { value: "srd-2024", label: "2024 · SRD 5.2" },
  { value: "srd-2014", label: "2014 · SRD 5.1" },
  { value: "third-party", label: "Third-party books" },
];
/** Open5e documents in the third-party source (the same list as the SRD build's). */
export const THIRD_PARTY_DOCUMENTS = [
  "a5e-ag", "a5e-ddg", "a5e-gpg", "a5e-mm", "bfrd", "ccdx", "deepm", "deepmx", "kp", "open5e",
  "open5e-2024", "spells-that-dont-suck", "tdcs", "tob", "tob-2023", "tob2", "tob3", "toh", "vom", "wz",
] as const;
const SOURCES = THIRD_PARTY_SOURCES;
/** The credit an entry from a third-party book carries: its licence and the book's own notice. */
export function thirdPartyAttribution(documentKey: string): string {
  const d = SOURCES[documentKey];
  if (!d) return "Third-party content retrieved through Open5e (https://open5e.com).";
  const ogl = d.licenses.some((l) => /open game/i.test(l));
  const licence = d.orc
    ? "the ORC License (Library of Congress TX 9-307-067)"
    : ogl
      ? "the Open Game License v1.0a (full text and Section 15: https://lootsplitter.com/licenses/ogl-1.0a.txt)"
      : "the Creative Commons Attribution 4.0 International License (https://creativecommons.org/licenses/by/4.0/legalcode)";
  return `Open Game Content from ${d.name} by ${d.publisher || "its publisher"}, used under ${licence}. ${d.notice} Retrieved through Open5e; formatting adapted. Lootsplitter is not affiliated with ${d.publisher || "the publisher"}.`;
}
/** One line naming a third-party book and its licence, for item notes where the full notice does not fit. */
export function thirdPartyCredit(documentKey: string): string {
  const d = SOURCES[documentKey];
  if (!d) return "Third-party content retrieved through Open5e (https://open5e.com).";
  const licence = d.orc ? "ORC License" : d.licenses.some((l) => /open game/i.test(l)) ? "Open Game License v1.0a, https://lootsplitter.com/licenses/ogl-1.0a.txt" : "CC BY 4.0";
  return `From ${d.name}${d.publisher ? ` by ${d.publisher}` : ""} (${licence}), via Open5e.`;
}
export type OpenQuery = {
  kind: OpenKind;
  edition: OpenEdition;
  query: string;
  page: number;
};
export type OpenEntry = {
  key: string;
  name: string;
  description: string;
  facts: string[];
  copper: number | null;
  category: ItemCategory;
  kind: OpenKind;
  edition: OpenEdition;
  source: string;
  attribution: string;
  url: string;
};
export type OpenPage = { entries: OpenEntry[]; count: number; more: boolean };
export function openQuery(input: OpenQuery): OpenQuery {
  if (
    !OPEN5E_KINDS.some((k) => k.value === input.kind) ||
    !OPEN5E_SOURCES.some((source) => source.value === input.edition)
  )
    throw new Error("Choose a supported source and section.");
  if (
    typeof input.query !== "string" ||
    input.query.length > 100 ||
    !Number.isInteger(input.page) ||
    input.page < 1 ||
    input.page > 1000
  )
    throw new Error("Invalid search.");
  return { ...input, query: input.query.trim() };
}
/**
 * Only the fields `normalizeOpenPage` reads. Open5e v2 prunes its serializer and its eager
 * loading to `fields` (GameContentSerializer.remove_unwanted_fields, EagerLoadingMixin), and a
 * nested `<field>__fields` prunes a related object. Unknown names are ignored by Open5e, so a
 * field missing on one section is harmless. Leaving out crossreferences, casting options,
 * creature ability blocks and similar heavy relations keeps each search small and quick.
 */
export const OPEN5E_FIELDS: Record<OpenKind, Record<string, string>> = {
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
      "key,name,desc,type,size,armor_class,hit_points,challenge_rating,experience_points,traits,actions,document",
    type__fields: "name",
    size__fields: "key,name",
    traits__fields: "name,desc",
    actions__fields: "name,desc",
    document__fields: "key,name",
  },
  conditions: {
    fields: "key,name,document,descriptions",
    document__fields: "key,name",
  },
  // Open5e answers 500 to other nested `__fields` on classes, and to any on rules (whose
  // document and chapter are bare keys).
  classes: {
    fields:
      "key,name,desc,hit_dice,hit_points,saving_throws,caster_type,primary_abilities,subclass_of,features,document",
    document__fields: "key,name",
  },
  species: {
    fields: "key,name,desc,is_subspecies,subspecies_of,traits,document",
    document__fields: "key,name",
  },
  backgrounds: { fields: "key,name,desc,benefits,document", document__fields: "key,name" },
  feats: {
    fields: "key,name,desc,type,prerequisite,benefits,document",
    document__fields: "key,name",
  },
  rules: { fields: "key,name,desc,index,ruleset,document" },
};
/** The exact Open5e request for a query; the same query always yields the same URL (cache key). */
export function openUrl(input: OpenQuery) {
  const q = openQuery(input);
  const url = new URL(`https://api.open5e.com/v2/${q.kind}/`);
  url.search = new URLSearchParams({
    document__key__in:
      q.edition === "third-party"
        ? THIRD_PARTY_DOCUMENTS.join(",")
        : q.kind === "conditions"
          ? "core"
          : q.edition,
    name__icontains: q.query,
    limit: q.kind === "conditions" ? "100" : "12",
    page: String(q.page),
    // Server-side name order keeps pages stable; it is a cheap sort over the filtered rows.
    ordering: "name",
    ...OPEN5E_FIELDS[q.kind],
  }).toString();
  return url.toString();
}
const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const text = (v: unknown) => (typeof v === "string" ? v : "");
const name = (v: unknown) => text(record(v).name) || text(v);
export function normalizeOpenPage(payload: unknown, q: OpenQuery): OpenPage {
  const data = record(payload);
  if (!Array.isArray(data.results) || typeof data.count !== "number")
    throw new Error("Open5e returned an unexpected response. Try again later.");
  const entries = data.results.flatMap((value): OpenEntry[] => {
    const r = { ...record(value) };
    // Rules name their document by key alone ("srd-2024"); the bundled copy gives it a name.
    let doc =
      typeof r.document === "string"
        ? {
            key: r.document,
            name: `System Reference Document ${r.document === "srd-2014" ? "5.1" : "5.2"}`,
          }
        : record(r.document);
    if (q.kind === "conditions" && !text(r.name).toLowerCase().includes(q.query.toLowerCase()))
      return [];
    // Conditions are shared concepts; only their per-source descriptions belong to an edition.
    if (q.kind === "conditions" && doc.key === "core") {
      const description = Array.isArray(r.descriptions)
        ? r.descriptions.map(record).find((d) => d.document === q.edition)
        : undefined;
      if (!description) return [];
      r.desc = text(description.desc);
      doc = {
        key: q.edition,
        name: `System Reference Document ${q.edition === "srd-2014" ? "5.1" : "5.2"}`,
      };
    }
    const thirdParty = q.edition === "third-party";
    if (thirdParty && q.kind === "conditions" && !text(r.desc) && Array.isArray(r.descriptions)) {
      const own = r.descriptions.map(record);
      r.desc = text((own.find((d) => d.document === doc.key) ?? own[0])?.desc);
    }
    if (
      !(thirdParty ? (THIRD_PARTY_DOCUMENTS as readonly string[]).includes(text(doc.key)) : doc.key === q.edition) ||
      !text(r.key) ||
      !text(r.name)
    )
      return [];
    const version = q.edition === "srd-2014" ? "5.1" : "5.2";
    const attribution = thirdParty ? thirdPartyAttribution(text(doc.key)) : `This work includes material from the System Reference Document ${version} (“SRD ${version}”) by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD ${version} is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode. Retrieved through Open5e; formatting adapted. Prices and categories may be customized in Lootsplitter.`;
    const categoryName = name(r.category).toLowerCase();
    const category: ItemCategory = /weapon|armor/.test(categoryName)
      ? "smith"
      : /potion/.test(categoryName)
        ? "apothecary"
        : /ring|gem|jewel/.test(categoryName)
          ? "jewels"
          : /scroll/.test(categoryName)
            ? "scribe"
            : q.kind === "magicitems"
              ? "curios"
              : "general";
    const cost =
      (typeof r.cost === "string" && r.cost.trim() !== "") || typeof r.cost === "number"
        ? Number(r.cost)
        : NaN;
    // Magic-item zeroes are often placeholders rather than an actual selling price.
    const copper =
      Number.isFinite(cost) &&
      cost >= 0 &&
      Number.isSafeInteger(Math.round(cost * 100)) &&
      !(q.kind === "magicitems" && cost === 0)
        ? Math.round(cost * 100)
        : null;
    const facts: string[] = [];
    for (const [label, v] of [
      ["Type", name(r.category)],
      ["Rarity", name(r.rarity)],
      ["Weight", r.weight == null ? "" : `${r.weight} ${text(r.weight_unit)}`],
      ["School", name(r.school)],
      ["Casting time", name(r.casting_time)],
      ["Range", text(r.range_text) || name(r.range)],
      ["Duration", name(r.duration)],
    ] as const)
      if (v) facts.push(`${label}: ${v}`);
    if (typeof r.level === "number") facts.push(`Spell level: ${r.level}`);
    if (q.kind === "spells") {
      const components = [r.verbal ? "V" : "", r.somatic ? "S" : "", r.material ? "M" : ""]
        .filter(Boolean)
        .join(", ");
      if (components)
        facts.push(
          `Components: ${components}${text(r.material_specified) ? ` (${r.material_specified})` : ""}`,
        );
      if (r.concentration) facts.push("Concentration required");
      if (r.ritual) facts.push("Can be cast as a ritual");
      if (Array.isArray(r.classes)) facts.push(`Classes: ${r.classes.map(name).join(", ")}`);
      if (text(r.reaction_condition)) facts.push(`Reaction: ${r.reaction_condition}`);
    }
    let creatureText = "";
    if (q.kind === "creatures") {
      for (const [label, value] of [
        ["Type", name(r.type)],
        ["Size", name(r.size)],
        ["Armor class", r.armor_class],
        ["Hit points", r.hit_points],
        ["Challenge rating", r.challenge_rating],
        ["XP", r.experience_points],
      ] as const) {
        if (value !== undefined && value !== null && value !== "") facts.push(`${label}: ${value}`);
      }
      creatureText = ["traits", "actions", "bonus_actions", "reactions", "legendary_actions"]
        .flatMap((key) =>
          Array.isArray(r[key])
            ? r[key].map((value: unknown) => {
                const action = record(value);
                return `${text(action.name)}: ${text(action.desc)}`;
              })
            : [],
        )
        .join("\n\n");
    }
    const lines = (key: string) =>
      Array.isArray(r[key])
        ? r[key]
            .map(record)
            .filter((x) => text(x.desc).trim())
            .map((x) => (text(x.name) ? `${text(x.name)}: ${text(x.desc)}` : text(x.desc)))
        : [];
    let optionText = "";
    if (q.kind === "classes") {
      const hp = record(r.hit_points);
      const saves = Array.isArray(r.saving_throws) ? r.saving_throws.map(name).filter(Boolean) : [];
      const parent = name(r.subclass_of);
      for (const [label, v] of [
        ["Subclass of", parent],
        ["Hit die", text(r.hit_dice)],
        ["Hit points at 1st level", text(hp.hit_points_at_1st_level)],
        ["Hit points at higher levels", text(hp.hit_points_at_higher_levels)],
        ["Saving throws", saves.join(", ")],
        ["Spellcasting", text(r.caster_type) && r.caster_type !== "NONE" ? text(r.caster_type).toLowerCase() : ""],
      ] as const)
        if (v) facts.push(`${label}: ${v}`);
      // Class features in the order they are gained.
      const level = (f: Record<string, unknown>) =>
        Math.min(
          ...(Array.isArray(f.gained_at) ? f.gained_at.map((g) => Number(record(g).level) || 99) : [99]),
        );
      // "[Column data]" marks a class-table column in Open5e, not text to read.
      optionText = (Array.isArray(r.features) ? r.features.map(record) : [])
        .filter((f) => text(f.desc).trim() && !/^\[column data\]$/i.test(text(f.desc).trim()))
        .sort((a, b) => level(a) - level(b))
        .map((f) => `${text(f.name)}${level(f) < 99 ? ` (level ${level(f)})` : ""}: ${text(f.desc)}`)
        .join("\n\n");
    }
    if (q.kind === "species") {
      if (name(r.subspecies_of)) facts.push(`Subspecies of: ${name(r.subspecies_of)}`);
      optionText = lines("traits").join("\n\n");
    }
    if (q.kind === "backgrounds") optionText = lines("benefits").join("\n\n");
    if (q.kind === "feats") {
      if (text(r.type)) facts.push(`Type: ${text(r.type)} feat`);
      if (text(r.prerequisite)) facts.push(`Prerequisite: ${text(r.prerequisite)}`);
      optionText = lines("benefits").join("\n\n");
    }
    // The bundled copy names a rule's chapter; a live answer has only its key, which is left out.
    const chapter = text(record(r.ruleset).name);
    if (q.kind === "rules" && chapter && chapter !== text(r.name)) facts.push(`Chapter: ${chapter}`);
    if (r.requires_attunement)
      facts.push(
        `Requires attunement${text(r.attunement_detail) ? `: ${r.attunement_detail}` : ""}`,
      );
    const weapon = record(r.weapon),
      armor = record(r.armor);
    if (weapon.damage_dice)
      facts.push(`Damage: ${text(weapon.damage_dice)} ${name(weapon.damage_type)}`);
    if (armor.ac_display) facts.push(`Armor class: ${text(armor.ac_display)}`);
    const propertyText = Array.isArray(weapon.properties)
      ? weapon.properties
          .map((p) => {
            const prop = record(p),
              detail = record(prop.property);
            return `${name(detail)}${prop.detail ? ` (${prop.detail})` : ""}: ${text(detail.desc)}`;
          })
          .join("\n\n")
      : "";
    return [
      {
        key: text(r.key),
        name: text(r.name),
        description: [text(r.desc), text(r.higher_level), propertyText, creatureText, optionText]
          .filter(Boolean)
          .join("\n\n"),
        facts,
        copper,
        category,
        kind: q.kind,
        edition: q.edition,
        source: text(doc.name),
        attribution,
        url: `https://api.open5e.com/v2/${q.kind}/${encodeURIComponent(text(r.key))}/`,
      },
    ];
  });
  return {
    entries,
    count: q.kind === "conditions" ? entries.length : data.count,
    more: q.kind !== "conditions" && typeof data.next === "string",
  };
}
export function openCatalogItem(
  entry: OpenEntry,
  price: number,
  category: ItemCategory,
): CatalogItem {
  if (!["items", "magicitems"].includes(entry.kind) || !Number.isSafeInteger(price) || price < 0)
    throw new Error("Enter a valid item price.");
  const edition =
    entry.edition === "third-party" ? entry.source : entry.edition === "srd-2014" ? "2014" : "2024";
  return {
    id: `open5e:${entry.kind}:${entry.key}`,
    name: `${entry.name} (${edition})`,
    category,
    rarity: entry.kind === "magicitems" ? "magic" : "common",
    baseCopper: price,
    origin: "open5e",
    service: false,
    notes: [
      entry.description,
      ...entry.facts,
      `Source: ${entry.source}`,
      entry.url,
      entry.attribution,
    ].join("\n\n"),
  };
}
