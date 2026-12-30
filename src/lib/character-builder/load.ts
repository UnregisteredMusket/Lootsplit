// The rows the character builder (and the stat block builder) read.
import { loadSrdSection } from "../quire/srd-reference.ts";
import { PALADIN_SPELLS_2014, itemIndex, type ItemInfo } from "./game-ready.ts";
import { backgroundRules, classRules, featRules, speciesRules, spellRules, subclassRules, type BackgroundRules, type ClassRules, type FeatRules, type SpeciesRules, type SpellRules, type SubclassRules } from "./rules.ts";

export type BuilderData = {
  classes: Map<string, ClassRules>;
  subclasses: Map<string, SubclassRules>;
  feats: Map<string, FeatRules>;
  spells: Map<string, SpellRules>;
  species: SpeciesRules[];
  backgrounds: BackgroundRules[];
  /** The edition's SRD equipment (starting kits, purchases, armour, attacks). */
  items: Map<string, ItemInfo>;
};
type Row = Record<string, unknown>;
const byKey = <T extends { key: string }>(list: T[]) => new Map(list.map((x) => [x.key, x]));

/**
 * The third-party books wrote their subclasses for the 2014 classes (`srd_fighter`). With the 2024
 * rules loaded, such a subclass joins the 2024 class of the same name (`srd-2024_fighter`) and
 * says which rules it was written for, so the 2024 classes have more than the SRD's one subclass
 * (owner, 2026-12-29: "Only 1 subclass is available for each class."). The 2024 rules take older
 * subclasses this way: what one gives at level 1 or 2 arrives when the class picks its subclass.
 */
function withOlderSubclass(sub: SubclassRules, classes: Map<string, ClassRules>): SubclassRules {
  if (classes.has(sub.classKey) || !sub.classKey.startsWith("srd_")) return sub;
  const newer = `srd-2024_${sub.classKey.slice("srd_".length)}`;
  return classes.has(newer) ? { ...sub, classKey: newer, writtenFor: "2014" } : sub;
}

/** The builder's data from raw SRD rows (also how the tests build it). */
export function builderDataFrom(rows: Record<"classes" | "species" | "backgrounds" | "feats" | "spells" | "items", Row[]>): BuilderData {
  const c = rows.classes;
  const classes = byKey(c.filter((r) => !r.subclass_of).map((r) => classRules(r)));
  return {
    items: itemIndex(rows.items as Record<string, any>[]),
    classes,
    subclasses: byKey(c.filter((r) => r.subclass_of).map((r) => withOlderSubclass(subclassRules(r), classes))),
    feats: byKey(rows.feats.map((r) => featRules(r))),
    spells: byKey(
      rows.spells
        .map((r) => spellRules(r))
        .map((s) => (s.key.startsWith("srd_") && PALADIN_SPELLS_2014.includes(s.name) && !s.classes.includes("Paladin") ? { ...s, classes: [...s.classes, "Paladin"] } : s))
        .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)),
    ),
    species: rows.species.map((r) => speciesRules(r)),
    backgrounds: rows.backgrounds.map((r) => backgroundRules(r)),
  };
}

/**
 * The rows the builder reads, loaded once per visit from the bundle (offline): one edition's SRD,
 * plus the third-party books when asked for.
 */
const cache = new Map<string, Promise<BuilderData>>();
export function loadBuilderData(edition: "2024" | "2014", thirdParty: boolean): Promise<BuilderData> {
  const id = `${edition}:${thirdParty}`;
  let p = cache.get(id);
  if (!p) {
    const kinds = ["classes", "species", "backgrounds", "feats", "spells"] as const;
    const load = (kind: (typeof kinds)[number]) =>
      Promise.all([
        loadSrdSection(`${kind}-srd-${edition}` as never) as Promise<Row[]>,
        thirdParty ? (loadSrdSection(`${kind}-third-party` as never) as Promise<Row[]>).catch(() => [] as Row[]) : Promise.resolve([] as Row[]),
      ]).then(([a, b]) => [...a, ...b]);
    const items = loadSrdSection(`items-srd-${edition}` as never) as Promise<Row[]>;
    p = Promise.all([...kinds.map(load), items]).then(([c, s, b, f, sp, it]) => builderDataFrom({ classes: c, species: s, backgrounds: b, feats: f, spells: sp, items: it }));
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}
