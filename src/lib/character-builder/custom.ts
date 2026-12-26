/**
 * Campaign content for the character builder (phase 3). A DM's own index workbook can carry
 * classes, subclasses, species, backgrounds, feats and spells (Library › Import files, the Classes,
 * Species, Backgrounds, Feats and Spells sheets). The import keeps them as entries of the
 * campaign's own resource pack, with the builder columns written as labelled lines in the entry's
 * text ("Hit die: d10"). This reads those lines back. Nothing here is bundled with Lootsplitter:
 * it only ever reads what a DM imported into their own campaign (owner, 2026-12-24: "make sure
 * it's just the ability to import your campaign index, don't build my specific index into it").
 */
import type { ResourceLibrary } from "../quire/resource-packs.ts";
import {
  ABILITIES,
  SKILLS,
  type AbilityKey,
  type BackgroundRules,
  type ClassRules,
  type FeatRules,
  type SpeciesRules,
  type SpellRules,
  type SubclassRules,
} from "./rules.ts";

export const CAMPAIGN_BOOK = "This campaign's index";
type Entry = { id: string; name: string; text: string; tags: string[] };

const squash = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const ability = (s: string): AbilityKey | undefined => {
  const t = s.trim().slice(0, 3).toLowerCase();
  return ABILITIES.find((a) => a.key === t)?.key;
};

/** "Hit die: d10" lines, plus a block of lines under "Features:" or "Traits:". */
export function readLines(text: string) {
  const fields: Record<string, string> = {};
  const blocks: Record<string, string[]> = {};
  let block = "";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      block = "";
      continue;
    }
    const head = /^(Features|Traits):\s*(.*)$/i.exec(line);
    if (head) {
      block = head[1]!.toLowerCase();
      blocks[block] = head[2] ? [head[2]] : [];
      continue;
    }
    if (block) {
      blocks[block]!.push(line);
      continue;
    }
    const m = /^([A-Za-z][A-Za-z ]{1,30}):\s*(.+)$/.exec(line);
    if (m) fields[m[1]!.trim().toLowerCase()] = m[2]!.trim();
  }
  return { fields, blocks };
}

/** "3: Grave Mark — text" (or "3: Grave Mark - text") → a feature at level 3. */
const featureLines = (lines: string[] = []) =>
  lines.flatMap((l) => {
    const m = /^(\d{1,2})\s*[:.)-]\s*(.+?)(?:\s+[—–-]\s+(.+))?$/.exec(l);
    return m ? [{ level: Number(m[1]), name: m[2]!.trim().slice(0, 120), desc: (m[3] ?? "").trim() }] : [];
  });
/** "Constitution +2, Wisdom +1" or "+2 Con, +1 Wis" → bonuses. */
function bonusesFrom(text = "") {
  const out: Partial<Record<AbilityKey, number>> = {};
  for (const part of text.split(/[,;]/)) {
    const n = /([+-]?\d)/.exec(part)?.[1];
    const word = part.replace(/[+-]?\d/g, "").trim();
    const k = ability(word);
    if (k && n) out[k] = Number(n);
  }
  return out;
}
const skillList = (text = "") => SKILLS.filter((s) => squash(text).includes(squash(s.name))).map((s) => s.name);
const entriesOf = (library: ResourceLibrary | undefined, category: string): Entry[] =>
  (library?.packs ?? []).flatMap((p) => p.entries.filter((e) => e.kind === "reference" && e.tags[0] === category)) as Entry[];
const keyOf = (e: Entry) => `campaign:${e.id}`;
const summary = (e: Entry) => e.text.split(/\n\n/)[0] ?? "";

export type CampaignContent = {
  classes: ClassRules[];
  subclasses: SubclassRules[];
  species: SpeciesRules[];
  backgrounds: BackgroundRules[];
  feats: FeatRules[];
  spells: SpellRules[];
  /** Entries that can't be used yet, and what they lack. */
  incomplete: { name: string; category: string; missing: string }[];
};

/**
 * Everything in the campaign's resource packs the builder can use. `baseClasses` are the classes
 * a subclass may belong to (matched by name, so a campaign subclass can join an SRD class).
 */
export function campaignContent(library: ResourceLibrary | undefined, baseClasses: { key: string; name: string }[]): CampaignContent {
  const out: CampaignContent = { classes: [], subclasses: [], species: [], backgrounds: [], feats: [], spells: [], incomplete: [] };
  const common = { book: CAMPAIGN_BOOK, bookKey: "" };
  for (const e of entriesOf(library, "Classes")) {
    const { fields, blocks } = readLines(e.text);
    const features = featureLines(blocks.features);
    const parent = fields.class ?? fields["subclass of"];
    if (parent) {
      const base = [...baseClasses, ...out.classes].find((c) => squash(c.name) === squash(parent));
      if (!base) {
        out.incomplete.push({ name: e.name, category: "Classes", missing: `no class named ${parent}` });
        continue;
      }
      out.subclasses.push({ key: keyOf(e), name: e.name, classKey: base.key, features, ...common });
      continue;
    }
    const die = /d?(\d{1,2})/i.exec(fields["hit die"] ?? "");
    if (!die) {
      out.incomplete.push({ name: e.name, category: "Classes", missing: "a Hit die (a class), or a Class (a subclass)" });
      continue;
    }
    const skills = fields.skills ?? "";
    const count = Number(/(\d)/.exec(/choose[^:]*/i.exec(skills)?.[0] ?? "")?.[1] ?? 0);
    const casting = (fields.spellcasting ?? "").toLowerCase();
    const caster = /full/.test(casting) ? "FULL" : /half/.test(casting) ? "HALF" : /pact/.test(casting) ? "PACT" : "NONE";
    const castWith = ABILITIES.find((a) => casting.includes(a.name.toLowerCase()))?.key;
    const improvements = (fields.improvements ?? fields["ability score improvements"] ?? "").match(/\d+/g)?.map(Number);
    out.classes.push({
      key: keyOf(e),
      name: e.name,
      hitDie: Number(die[1]),
      saves: (fields["saving throws"] ?? "").split(/,|\band\b/).map(ability).filter((k): k is AbilityKey => !!k),
      skills: { count, from: /any/i.test(skills) ? SKILLS.map((s) => s.name) : skillList(skills.replace(/^[^:]*:/, "")) },
      primary: fields["primary ability"] ?? (castWith ? ABILITIES.find((a) => a.key === castWith)!.name : ""),
      primaryAbilities: {
        any: /\bor\b/i.test(fields["primary ability"] ?? ""),
        abilities: (fields["primary ability"] ?? (castWith ? ABILITIES.find((a) => a.key === castWith)!.name : "")).split(/,|\band\b|\bor\b/).map(ability).filter((k): k is AbilityKey => !!k),
      },
      weapons: fields.weapons ?? "",
      armor: fields.armor ?? "",
      equipment: "",
      equipmentText: fields.equipment ?? "",
      caster,
      rules: "2024",
      ...common,
      features: features.filter((f) => f.level === 1).map((f) => ({ name: f.name, desc: f.desc })),
      allFeatures: features,
      asiLevels: improvements?.length ? improvements : [4, 8, 12, 16, 19],
      epicBoonLevel: null,
      subclassLevel: Number(/(\d+)/.exec(fields["subclass level"] ?? "")?.[1] ?? 0) || null,
    });
  }
  for (const e of entriesOf(library, "Species")) {
    const { fields, blocks } = readLines(e.text);
    const traits = (blocks.traits ?? []).map((l) => {
      const [name, ...rest] = l.split(/\s+[—–-]\s+/);
      return { name: name!.trim().slice(0, 120), desc: rest.join(" — ").trim() };
    });
    const parent = fields["subrace of"] ?? fields["lineage of"];
    out.species.push({
      key: keyOf(e),
      name: e.name,
      size: fields.size ?? "Medium",
      speed: Number(/(\d+)/.exec(fields.speed ?? "")?.[1] ?? 30),
      darkvision: Number(/(\d+)/.exec(fields.darkvision ?? "")?.[1] ?? 0),
      traits: traits.length ? traits : [{ name: e.name, desc: summary(e) }],
      bonuses: bonusesFrom(fields["ability bonuses"]),
      bonusChoice: null,
      parent: parent ? (out.species.find((s) => squash(s.name) === squash(parent))?.key ?? "") : "",
      ...common,
    });
  }
  for (const e of entriesOf(library, "Backgrounds")) {
    const { fields } = readLines(e.text);
    out.backgrounds.push({
      key: keyOf(e),
      name: e.name,
      abilities: (fields["ability bonuses"] ?? fields.abilities ?? "").split(/,|\band\b|\bor\b/).map(ability).filter((k): k is AbilityKey => !!k),
      skills: skillList(fields.skills),
      tools: fields.tools ?? "",
      feat: fields.feat ?? "",
      equipment: fields.equipment ?? "",
      languages: fields.languages ?? "",
      ...common,
    });
  }
  for (const e of entriesOf(library, "Feats")) {
    const { fields } = readLines(e.text);
    const increase = fields["ability increase"] ?? "";
    out.feats.push({
      key: keyOf(e),
      name: e.name,
      type: fields["feat type"] ?? (/epic boon/i.test(e.tags[1] ?? "") ? "Epic Boon" : "General"),
      prerequisite: fields.prerequisite ?? "",
      abilityChoice: /any|choice/i.test(increase) ? ABILITIES.map((a) => a.key) : increase.split(/,|\band\b|\bor\b/).map(ability).filter((k): k is AbilityKey => !!k),
      repeatable: /^(yes|true|repeatable)/i.test(fields.repeatable ?? ""),
      desc: summary(e),
      ...common,
    });
  }
  for (const e of entriesOf(library, "Spells")) {
    const { fields } = readLines(e.text);
    const lv = /cantrip/i.test(fields.level ?? "") ? 0 : Number(/(\d)/.exec(fields.level ?? "")?.[1] ?? NaN);
    if (!Number.isFinite(lv)) {
      out.incomplete.push({ name: e.name, category: "Spells", missing: "a Level (Cantrip or 1 to 9)" });
      continue;
    }
    out.spells.push({
      key: keyOf(e),
      name: e.name,
      level: lv,
      school: fields.school ?? "",
      classes: (fields.classes ?? "").split(/,|\band\b/).map((c) => c.trim()).filter(Boolean),
      desc: summary(e),
      ritual: /ritual/i.test(fields.tags ?? ""),
      concentration: /concentration/i.test(fields.tags ?? ""),
      ...common,
    });
  }
  return out;
}
