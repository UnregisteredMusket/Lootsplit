// The bundled SRD reference (owner, 2026-12-17: an offline copy loaded when the app starts,
// instead of asking Open5e while people play). The files in ./srd are built from Open5e by
// scripts/build-srd-reference.mjs and hold rows exactly as Open5e returns them, so
// `normalizeOpenPage` reads a bundled row and a live one the same way. Each section is its own
// lazily loaded file: the app fetches them in the background from the title screen on
// (app-preload.tsx), the Worker bundles them, and the Android app ships them, so a search needs
// no connection and no outside service. SRD 5.1 and 5.2, CC-BY-4.0 (credited in resources.ts).
import { normalizeOpenPage, openQuery, type OpenKind, type OpenPage, type OpenQuery } from "./open5e.ts";

export type SrdRow = Record<string, unknown> & { name?: string };
type SectionFile = { rows: SrdRow[] } | { default: { rows: SrdRow[] } };
export type SrdSection = `${Exclude<OpenKind, "conditions">}-${"srd-2014" | "srd-2024"}` | "conditions";

const FILES: Record<SrdSection, () => Promise<SectionFile>> = {
  "items-srd-2014": () => import("./srd/items-srd-2014.json"),
  "items-srd-2024": () => import("./srd/items-srd-2024.json"),
  "magicitems-srd-2014": () => import("./srd/magicitems-srd-2014.json"),
  "magicitems-srd-2024": () => import("./srd/magicitems-srd-2024.json"),
  "spells-srd-2014": () => import("./srd/spells-srd-2014.json"),
  "spells-srd-2024": () => import("./srd/spells-srd-2024.json"),
  "creatures-srd-2014": () => import("./srd/creatures-srd-2014.json"),
  "creatures-srd-2024": () => import("./srd/creatures-srd-2024.json"),
  conditions: () => import("./srd/conditions.json"),
};
export const SRD_SECTIONS = Object.keys(FILES) as SrdSection[];
export const PAGE_SIZE = 12;

const loaded = new Map<SrdSection, Promise<SrdRow[]>>();
/** One section's rows, loaded once. A failed load is forgotten so the next call tries again. */
export function loadSrdSection(section: SrdSection): Promise<SrdRow[]> {
  let rows = loaded.get(section);
  if (!rows) {
    rows = FILES[section]().then((file) => {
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
  q.kind === "conditions" ? "conditions" : `${q.kind}-${q.edition}`;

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
