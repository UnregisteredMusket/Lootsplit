import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { OPEN5E_KINDS, type OpenEdition, type OpenEntry, type OpenKind } from "./open5e.ts";

const input = z
  .object({
    query: z.string().max(100),
    kinds: z.array(z.enum(OPEN5E_KINDS.map((k) => k.value) as [OpenKind, ...OpenKind[]])).max(OPEN5E_KINDS.length),
    editions: z.array(z.enum(["srd-2014", "srd-2024"])).min(1).max(2),
    campaign: z.object({ code: z.string().min(1).max(16), token: z.string().min(1).max(200) }).strict(),
  })
  .strict();
export type EncounterLookupInput = z.infer<typeof input>;
export type EncounterLookupResult = { entries: OpenEntry[]; more: boolean; missing: { kind: OpenKind; edition: OpenEdition }[] };
/**
 * A player's look-up from the Encounter screen of a shared campaign (owner, 2026-12-22). The
 * server answers so that the creatures of the running encounter, hidden ones included, are left
 * out without their names ever being sent to the player's device.
 */
export const searchEncounterLookup = createServerFn({ method: "POST" })
  .validator((data: EncounterLookupInput) => input.parse(data))
  .handler(async ({ data }): Promise<EncounterLookupResult> => {
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "no-store");
    const { guardMemberSeat } = await import("./member-access.server.ts");
    await guardMemberSeat(data.campaign);
    const { encounterLookupScope } = await import("./cloud.server.ts");
    const scope = await encounterLookupScope(data.campaign);
    const { searchSrdEverything, loadSrdSection } = await import("./srd-reference.ts");
    const { blockedCreatureNames, withoutBlocked, LOOKUP_LIMIT } = await import("../encounters/lookup-block.ts");
    const kinds = data.kinds.filter((kind) => scope.allows(kind));
    const found = await searchSrdEverything({ query: data.query, kinds, editions: data.editions });
    let entries = found.entries;
    if (scope.combatants.length) {
      const names = new Map<string, string>();
      if (scope.combatants.some((c) => c.sourceKey))
        for (const row of await loadSrdSection("creatures-srd-2014").catch(() => []))
          if (typeof row.key === "string" && typeof row.name === "string") names.set(row.key, row.name);
      entries = withoutBlocked(entries, blockedCreatureNames([{ combatants: scope.combatants }], { srdName: (key) => names.get(key), partyIds: scope.partyIds }));
    }
    return { entries: entries.slice(0, LOOKUP_LIMIT), more: entries.length > LOOKUP_LIMIT, missing: found.missing };
  });
