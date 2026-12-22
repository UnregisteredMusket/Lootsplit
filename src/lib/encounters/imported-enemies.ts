// The campaign's own imported creatures (resource packs in the Library) for the encounter
// builder's enemy index, beside the bundled Open5e books (owner, 2026-12-22: "Make sure the
// encounter builder is up to date at all times with the index and open5e"). Read on the device
// from the campaign's resource library, so a pack reviewed in the Library shows here at once.
import { missingCreatureFields, resourceCombatant, type ResourceLibrary } from "../quire/resource-packs.ts";

export type ImportedEnemy = ReturnType<typeof resourceCombatant> & {
  type: string;
  environments: string;
  book: string;
  imported: true;
};

/**
 * Complete imported creatures (every stat present) matching the name-or-type text (name, tags
 * or the pack's title) and the environment text (tags), best name matches first.
 */
export function importedEnemies(
  library: ResourceLibrary | undefined,
  filters: { enemy: string; environment: string },
): ImportedEnemy[] {
  const enemy = filters.enemy.trim().toLowerCase();
  const environment = filters.environment.trim().toLowerCase();
  const out: { e: ImportedEnemy; rank: number }[] = [];
  for (const pack of library?.packs ?? [])
    for (const entry of pack.entries) {
      if (entry.kind !== "creature" || missingCreatureFields(entry).length) continue;
      const name = entry.name.toLowerCase();
      if (enemy && !`${name} ${entry.tags.join(" ")} ${pack.title}`.toLowerCase().includes(enemy)) continue;
      if (environment && !entry.tags.some((t) => t.toLowerCase().includes(environment))) continue;
      let combatant;
      try {
        combatant = resourceCombatant(pack, entry);
      } catch {
        continue; // notes too long or a missing related entry: the pack's own list explains it
      }
      out.push({
        e: { ...combatant, type: entry.tags.join(", "), environments: "", book: pack.title, imported: true },
        rank: !enemy ? 0 : name === enemy ? 0 : name.startsWith(enemy) ? 1 : name.includes(enemy) ? 2 : 3,
      });
    }
  return out.sort((a, b) => a.rank - b.rank || a.e.name.localeCompare(b.e.name)).map((x) => x.e);
}
