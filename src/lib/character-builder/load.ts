// The rows the character builder (and the stat block builder) read.
import { loadSrdSection } from "../quire/srd-reference.ts";
import { itemIndex, type ItemInfo } from "./game-ready.ts";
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
    p = Promise.all([...kinds.map(load), items]).then(([c, s, b, f, sp, it]) => ({
      items: itemIndex(it as Record<string, any>[]),
      classes: byKey(c.filter((r) => !r.subclass_of).map((r) => classRules(r))),
      subclasses: byKey(c.filter((r) => r.subclass_of).map((r) => subclassRules(r))),
      feats: byKey(f.map((r) => featRules(r))),
      spells: byKey(sp.map((r) => spellRules(r)).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))),
      species: s.map((r) => speciesRules(r)),
      backgrounds: b.map((r) => backgroundRules(r)),
    }));
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}
