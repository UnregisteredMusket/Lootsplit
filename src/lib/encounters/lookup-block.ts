// The Encounters look-up (owner, 2026-12-22): "For the players include everything but hide data
// relative to that current combat to block metagaming. For example if a goblin is currently in
// the encounter, block the goblin from being searchable." This is the rule, shared by the server
// (rooms) and the device (campaigns kept on one device).
import type { OpenEntry } from "../quire/open5e.ts";

/** A creature's name as it is compared: lower case, one space, without the tracker's number ("Goblin 2"). */
export const lookupName = (name: string) =>
  String(name ?? "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s+#?\d+$/, "");

export type LookupCombatant = { id?: string; name?: string; sourceKey?: string };
/**
 * The creature names a player may not look up while these encounters run: every combatant's own
 * name and, for one added from the enemy index or Open5e, the creature it was added as (so a
 * renamed goblin is still a goblin). Party characters (`partyIds`) are not creatures to look up.
 */
export function blockedCreatureNames(
  encounters: readonly { combatants?: readonly LookupCombatant[] }[],
  options: { srdName?: (key: string) => string | undefined; partyIds?: ReadonlySet<string> } = {},
): Set<string> {
  const blocked = new Set<string>();
  for (const encounter of encounters)
    for (const c of encounter.combatants ?? []) {
      if (c.id && options.partyIds?.has(c.id)) continue;
      const own = lookupName(c.name ?? "");
      if (own) blocked.add(own);
      const srd = c.sourceKey ? options.srdName?.(c.sourceKey) : undefined;
      if (srd && lookupName(srd)) blocked.add(lookupName(srd));
    }
  return blocked;
}
/** The results without the creatures in the fight, in both rules editions. Nothing else is touched. */
export function withoutBlocked(entries: readonly OpenEntry[], blocked: ReadonlySet<string>): OpenEntry[] {
  if (!blocked.size) return [...entries];
  return entries.filter((entry) => entry.kind !== "creatures" || !blocked.has(lookupName(entry.name)));
}
/** The most results one look-up shows. */
export const LOOKUP_LIMIT = 40;

/**
 * The bundled creature files that hold these combatants' source keys: SRD 5.1 keys start "srd_",
 * SRD 5.2 keys "srd-2024_", anything else is a third-party book's (2026-12-22: the enemy index
 * reads every book). Only the files needed are named, so the 5.8 MB third-party file loads only
 * when one of its creatures is in the fight.
 */
export function creatureSectionsFor(
  combatants: readonly LookupCombatant[],
): ("creatures-srd-2014" | "creatures-srd-2024" | "creatures-third-party")[] {
  const sections = new Set<"creatures-srd-2014" | "creatures-srd-2024" | "creatures-third-party">();
  for (const c of combatants) {
    const key = c.sourceKey ?? "";
    if (!key) continue;
    if (key.startsWith("srd-2024_")) sections.add("creatures-srd-2024");
    else if (key.startsWith("srd_")) sections.add("creatures-srd-2014");
    else sections.add("creatures-third-party");
  }
  return [...sections];
}
/** Source key → creature name, from the files `creatureSectionsFor` names. */
export async function creatureNamesFor(
  combatants: readonly LookupCombatant[],
  load: (section: ReturnType<typeof creatureSectionsFor>[number]) => Promise<Record<string, unknown>[]>,
): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  for (const section of creatureSectionsFor(combatants))
    for (const row of await load(section).catch(() => []))
      if (typeof row.key === "string" && typeof row.name === "string") names.set(row.key, row.name);
  return names;
}
