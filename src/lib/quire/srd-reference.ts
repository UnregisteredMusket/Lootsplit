// The bundled SRD reference (owner, 2026-12-17: an offline copy loaded when the app starts,
// instead of asking Open5e while people play). The files in ./srd are built from Open5e by
// scripts/build-srd-reference.mjs and hold rows exactly as Open5e returns them, so
// `normalizeOpenPage` reads a bundled row and a live one the same way. Each section is its own
// lazily loaded file: the app fetches them in the background from the title screen on
// (app-preload.tsx), the Worker bundles them, and the Android app ships them, so a search needs
// no connection and no outside service. SRD 5.1 and 5.2, CC-BY-4.0 (credited in resources.ts).
import {
  normalizeOpenPage,
  openQuery,
  type OpenEdition,
  type OpenEntry,
  type OpenKind,
  type OpenPage,
  type OpenQuery,
} from "./open5e.ts";
import { CREATURE_FILES } from "./srd/creature-files.mjs";

export type SrdRow = Record<string, unknown> & { name?: string };
type SectionFile = { rows: SrdRow[] } | { default: { rows: SrdRow[] } };
export type SrdSection =
  | `${Exclude<OpenKind, "conditions">}-${"srd-2014" | "srd-2024"}`
  | "conditions"
  | `${OpenKind}-third-party`;

const FILES: Partial<Record<SrdSection, () => Promise<SectionFile>>> = {
  "items-srd-2014": () => import("./srd/items-srd-2014.json"),
  "items-srd-2024": () => import("./srd/items-srd-2024.json"),
  "magicitems-srd-2014": () => import("./srd/magicitems-srd-2014.json"),
  "magicitems-srd-2024": () => import("./srd/magicitems-srd-2024.json"),
  "spells-srd-2014": () => import("./srd/spells-srd-2014.json"),
  "spells-srd-2024": () => import("./srd/spells-srd-2024.json"),
  "creatures-srd-2014": CREATURE_FILES["creatures-srd-2014"],
  "creatures-srd-2024": CREATURE_FILES["creatures-srd-2024"],
  conditions: () => import("./srd/conditions.json"),
  "classes-srd-2014": () => import("./srd/classes-srd-2014.json"),
  "classes-srd-2024": () => import("./srd/classes-srd-2024.json"),
  "species-srd-2014": () => import("./srd/species-srd-2014.json"),
  "species-srd-2024": () => import("./srd/species-srd-2024.json"),
  "backgrounds-srd-2014": () => import("./srd/backgrounds-srd-2014.json"),
  "backgrounds-srd-2024": () => import("./srd/backgrounds-srd-2024.json"),
  "feats-srd-2014": () => import("./srd/feats-srd-2014.json"),
  "feats-srd-2024": () => import("./srd/feats-srd-2024.json"),
  "rules-srd-2014": () => import("./srd/rules-srd-2014.json"),
  "rules-srd-2024": () => import("./srd/rules-srd-2024.json"),
};
/**
 * The third-party books (owner, 2026-12-22), one file per section with every book in it. They
 * have no equipment and no rules, so those sections answer empty. About 10 MB (2 MB compressed),
 * so they are not preloaded: a section loads the first time it is searched.
 */
const THIRD_PARTY_FILES: Partial<Record<SrdSection, () => Promise<SectionFile>>> = {
  "creatures-third-party": CREATURE_FILES["creatures-third-party"],
  "spells-third-party": () => import("./srd/spells-third-party.json"),
  "magicitems-third-party": () => import("./srd/magicitems-third-party.json"),
  "conditions-third-party": () => import("./srd/conditions-third-party.json"),
  "classes-third-party": () => import("./srd/classes-third-party.json"),
  "species-third-party": () => import("./srd/species-third-party.json"),
  "backgrounds-third-party": () => import("./srd/backgrounds-third-party.json"),
  "feats-third-party": () => import("./srd/feats-third-party.json"),
};
/** The two SRDs' sections (preloaded). */
export const SRD_SECTIONS = Object.keys(FILES) as SrdSection[];
export const THIRD_PARTY_SECTIONS = Object.keys(THIRD_PARTY_FILES) as SrdSection[];
export const PAGE_SIZE = 12;

const loaded = new Map<SrdSection, Promise<SrdRow[]>>();
/** One section's rows, loaded once. A failed load is forgotten so the next call tries again. */
export function loadSrdSection(section: SrdSection): Promise<SrdRow[]> {
  let rows = loaded.get(section);
  if (!rows) {
    const file = FILES[section] ?? THIRD_PARTY_FILES[section];
    // A third-party section no book fills (equipment, rules) is simply empty.
    if (!file) return Promise.resolve([]);
    rows = file().then((file) => {
      const data = "default" in file ? file.default : file;
      if (!Array.isArray(data.rows) || !data.rows.length) throw new Error("Empty SRD section.");
      return data.rows;
    });
    rows.catch(() => loaded.delete(section));
    loaded.set(section, rows);
  }
  return rows;
}
export const sectionFor = (q: Pick<OpenQuery, "kind" | "edition">): SrdSection =>
  q.edition === "third-party"
    ? `${q.kind}-third-party`
    : q.kind === "conditions"
      ? "conditions"
      : `${q.kind}-${q.edition}`;

/**
 * The page Open5e would return for this query, from a section's rows: the same name filter
 * (contains, any case), name order and page size as `openUrl`. Conditions come whole, as there.
 */
export function localOpenPayload(rows: SrdRow[], input: OpenQuery) {
  const q = openQuery(input);
  const needle = q.query.toLowerCase();
  const matches = rows
    .filter((row) => String(row.name ?? "").toLowerCase().includes(needle))
    .sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? ""), "en"));
  const size = q.kind === "conditions" ? 100 : PAGE_SIZE;
  const start = (q.page - 1) * size;
  return {
    count: matches.length,
    next: start + size < matches.length ? "more" : null,
    results: matches.slice(start, start + size),
  };
}
/** A reference search answered from the bundled SRD. Rejects only if the section cannot load. */
export async function searchSrdReference(input: OpenQuery): Promise<OpenPage> {
  const q = openQuery(input);
  return normalizeOpenPage(localOpenPayload(await loadSrdSection(sectionFor(q)), q), q);
}
/** Fetches every section in the background (title screen on), one at a time. */
export async function preloadSrdReference() {
  for (const section of SRD_SECTIONS) {
    try {
      await loadSrdSection(section);
    } catch {
      // Offline before the first full load: that section loads when it is first searched.
    }
  }
}

/** Ties on name sort the 2024 rules first, then 2014, then the third-party books. */
const EDITION_ORDER: OpenEdition[] = ["srd-2024", "srd-2014", "third-party"];

/** How well a name matches: 0 exact, 1 starts with, 2 a word starts with, 3 contains; -1 none. */
export function srdNameRank(name: string, needle: string): number {
  const n = name.toLowerCase();
  if (!needle || !n.includes(needle)) return -1;
  if (n === needle) return 0;
  if (n.startsWith(needle)) return 1;
  return n.split(/[^a-z0-9']+/).some((word) => word.startsWith(needle)) ? 2 : 3;
}
export type SrdSearchKind = OpenKind;
export type SrdSearchResult = {
  entries: OpenEntry[];
  /** Sections that could not be loaded (offline before their first load). */
  missing: { kind: OpenKind; edition: OpenEdition }[];
};
/**
 * The Library search over the whole bundled reference (owner, 2026-12-22: "Open5e entirely
 * searchable within the index search bar"): every given section of every given edition, matched
 * by name, best match first, then by name and the 2024 rules before 2014. Runs on the device
 * only; no request reaches the Worker or Open5e.
 */
export async function searchSrdEverything(input: {
  query: string;
  kinds: readonly OpenKind[];
  editions: readonly OpenEdition[];
  /** Loads one section's rows; tests pass a reader. */
  load?: (section: SrdSection) => Promise<SrdRow[]>;
}): Promise<SrdSearchResult> {
  const load = input.load ?? loadSrdSection;
  const needle = input.query.trim().toLowerCase().slice(0, 100);
  const found: { entry: OpenEntry; rank: number }[] = [];
  const missing: SrdSearchResult["missing"] = [];
  if (needle.length < 2) return { entries: [], missing };
  await Promise.all(
    input.kinds.flatMap((kind) =>
      input.editions.map(async (edition) => {
        let rows: SrdRow[];
        try {
          rows = await load(sectionFor({ kind, edition }));
        } catch {
          missing.push({ kind, edition });
          return;
        }
        const ranked = rows
          .map((row) => ({ row, rank: srdNameRank(String(row.name ?? ""), needle) }))
          .filter((x) => x.rank >= 0);
        if (!ranked.length) return;
        const q: OpenQuery = { kind, edition, query: "", page: 1 };
        const page = normalizeOpenPage({ count: ranked.length, next: null, results: ranked.map((x) => x.row) }, q);
        for (const entry of page.entries)
          found.push({ entry, rank: srdNameRank(entry.name, needle) });
      }),
    ),
  );
  found.sort(
    (a, b) =>
      a.rank - b.rank ||
      a.entry.name.localeCompare(b.entry.name, "en") ||
      EDITION_ORDER.indexOf(a.entry.edition) - EDITION_ORDER.indexOf(b.entry.edition) ||
      a.entry.kind.localeCompare(b.entry.kind),
  );
  return { entries: found.map((x) => x.entry), missing };
}
