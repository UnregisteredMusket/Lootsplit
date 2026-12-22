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
