/**
 * NPC lifecycle (owner, 2026-12-08; tabletop protocol 36): tags, Deceased and graveyards, the heir,
 * and deleting an NPC.
 *
 * Lootsplitter is a tool that facilitates a game, not a game: nothing here happens on its own. An
 * NPC is deceased only when the DM ticks Deceased (never at 0 HP), and death changes nothing but
 * what the NPC can do in Lootsplitter (no trade, barter, services, messages or training). Its coins
 * and goods stay with it until the DM deletes the NPC.
 */
import type { CloudSeat, CloudTable } from "./cloud.ts";
import type { Npc, WorldCommand } from "./world-schema.ts";
import { readWorld } from "./world-schema.ts";
import { readMarketLocations } from "./shop-locations.ts";
import { canonicalJson } from "./canonical-json.ts";
import { fromCopper, toCopper } from "./money.ts";
import { assertCarried, assertEstateDisposable, applyEstateCommand, removeEstateSite } from "./estate.ts";
import { readEstate } from "./estate-schema.ts";
import { assertFinanceAccountRemovable, readFinance } from "./finance.ts";
import { readServices, serviceOrderOpen } from "./services-schema.ts";
import { readDowntimeActivities } from "./downtime-activities-schema.ts";
import { readBlacksmith } from "./blacksmith-schema.ts";
import { readTradeEconomy } from "./trade-economy-schema.ts";
import { readFleet } from "./ships-schema.ts";
import { readNpcBarter } from "./npc-barter.ts";
import { readQuests } from "./quests-schema.ts";
import { dropDeletedClaims } from "./loot-claims.ts";
import { characterVisible } from "./character-position.ts";

/** Barter attempts still waiting on someone (npc-barter-schema.ts statuses). */
const OPEN_BARTER = ["countered", "queued", "confirm"];
const CLOSED_VOYAGE = ["arrived", "cancelled", "denied", "dm-overridden"];

/** A deceased NPC can't take part (trade, barter, services, messages, training). */
export const NPC_DECEASED = (name: string) => `${name} has died.`;

/** Checks the lifecycle fields an NPC save or create carries. */
export function validateNpcLifecycle(t: CloudTable, npc: Npc) {
  if (npc.tags) {
    const seen = new Set(npc.tags.map((tag) => tag.toLocaleLowerCase()));
    if (seen.size !== npc.tags.length) throw Error("Each NPC tag can be used once.");
  }
  if (npc.heirPurseId !== undefined) {
    if (npc.heirPurseId === npc.id) throw Error("An NPC can't be its own heir.");
    if (!t.purses.some((p) => p.id === npc.heirPurseId && p.kind === "character"))
      throw Error("Choose a character or NPC as the heir.");
  }
  const graveyard = npc.deceased?.graveyardId;
  if (graveyard !== undefined) {
    const place = readMarketLocations(t.journal?.market).locations.find((l) => l.id === graveyard);
    if (!place?.graveyard) throw Error("Choose a place marked as a graveyard.");
  }
}

/** Why an NPC can't be deleted yet: the things that still need the DM's attention. */
export function npcDeleteBlockers(t: CloudTable, npcId: string): string[] {
  const journal = t.journal ?? ({} as NonNullable<CloudTable["journal"]>);
  const w = readWorld(journal.world);
  const reasons: string[] = [];
  const add = (when: boolean, reason: string) => {
    if (when) reasons.push(reason);
  };
  try {
    assertFinanceAccountRemovable(journal.finance, npcId);
  } catch (error) {
    reasons.push((error as Error).message);
  }
  add(
    w.trades.some((o) => o.status === "pending" && [o.left.purseId, o.right.purseId].includes(npcId)),
    "Cancel or answer its open trade offers.",
  );
  add(
    readNpcBarter(w).attempts.some(
      (a) => (a.npcId === npcId || a.purseId === npcId) && OPEN_BARTER.includes(a.status),
    ),
    "Answer its open barter offers.",
  );
  const services = readServices(journal.services);
  add(
    services.providers.some((p) => p.npcId === npcId || p.link?.roles?.some((r) => r.npcId === npcId)),
    "Remove the services it provides or is named in (Services).",
  );
  add(
    services.orders.some(
      (o) =>
        serviceOrderOpen(o) &&
        (o.purseId === npcId || o.terms.npcId === npcId || o.terms.letter?.recipientNpcId === npcId),
    ),
    "Resolve its open service orders and letters.",
  );
  add(
    readDowntimeActivities(journal.downtimeActivities).requests.some(
      (r) => r.status === "pending" && [r.trainerId, r.npcId].includes(npcId),
    ),
    "Resolve its pending training.",
  );
  const smith = readBlacksmith(journal.blacksmith);
  add(smith.profiles.some((p) => p.npcId === npcId), "Remove its forge configuration (Blacksmith).");
  add(
    smith.orders.some((o) => o.purseId === npcId && ["active", "paused", "ready"].includes(o.status)),
    "Resolve its blacksmith commissions.",
  );
  add(
    readTradeEconomy(journal.tradeEconomy).exchanges.some((e) => e.purseId === npcId),
    "It holds an exchange treasury; close the exchange instead.",
  );
  const fleet = readFleet(journal.fleet);
  add(
    fleet.aboard.some((a) => a.purseId === npcId) ||
      fleet.voyages.some(
        (v) => !CLOSED_VOYAGE.includes(v.status) && (v.payerId === npcId || v.crewPurseIds.includes(npcId)),
      ),
    "Take it off ships and out of voyages.",
  );
  add(
    w.characterPositions.some((s) => s.purseId === npcId && s.downtime),
    "Cancel its downtime.",
  );
  add(
    w.npcs.some((n) => n.controllerPurseId === npcId),
    "Unassign it as another NPC's controller.",
  );
  const estate = readEstate(journal.propertyOperations);
  add(
    estate.jobs.some(
      (j) =>
        ["active", "paused", "blocked", "draft"].includes(j.status) &&
        (j.purseId === npcId || j.assignments.some((a) => a.purseId === npcId)),
    ),
    "Resolve its property projects.",
  );
  add(
    estate.staff.some((s) => s.npcId === npcId && ["proposed", "active", "paused"].includes(s.status)),
    "Dismiss it from property staff.",
  );
  add(
    t.loans.some((l) => l.purseId === npcId && l.status === "pending"),
    "Answer its pending loan request.",
  );
  add(
    w.combat?.phase === "active" &&
      w.maps.some(
        (m) => m.id === w.combat?.mapId && m.tokens?.some((k) => k.entityId === npcId && k.combatantId),
      ),
    "Finish the combat it is in.",
  );
  return reasons;
}

/**
 * Deletes an NPC (DM only, after a warning in the app). Its coins and goods go to its heir when it
 * has one (properties by the normal property handover), otherwise they are deleted with it.
 * Transaction history, conversations and quest chronicles stay; the history keeps its name.
 */
export function deleteNpc(
  t: CloudTable,
  seat: CloudSeat,
  cmd: Extract<WorldCommand, { kind: "npc-delete" }>,
  at: number,
) {
  const journal = t.journal!;
  const w = (journal.world = readWorld(journal.world));
  const npc = w.npcs.find((n) => n.id === cmd.npcId);
  if (!npc) throw Error("NPC no longer exists.");
  if (canonicalJson(npc) !== canonicalJson(cmd.before)) throw Error("NPC configuration changed. Reload before deleting.");
  const purse = t.purses.find((p) => p.id === npc.id);
  if (!purse) throw Error("NPC no longer exists.");
  const blockers = npcDeleteBlockers(t, npc.id);
  if (blockers.length)
    throw Error(`${npc.name} can't be deleted yet. Nothing was deleted. ${blockers.join(" ")}`.slice(0, 1000));
  const heir = npc.heirPurseId ? t.purses.find((p) => p.id === npc.heirPurseId && p.kind === "character") : undefined;
  if (npc.heirPurseId && !heir) throw Error("The heir no longer exists. Choose another heir or none.");
  // Hidden NPCs stay unnamed in what the heir's player can read.
  const shown = npc.visible && characterVisible(t, purse);
  const from = shown ? `Inheritance from ${npc.name}` : "Inheritance";

  // Properties: handed over to the heir, or removed with the NPC.
  const properties = t.holdings.filter((h) => h.purseId === npc.id && h.kind === "property");
  if (heir) {
    journal.finance = readFinance(journal.finance);
    properties.forEach((h, i) =>
      applyEstateCommand(
        t,
        seat,
        { id: `${cmd.id}-property-${i}`, kind: "estate-handover", propertyId: h.id, toId: heir.id, reason: from },
        at,
      ),
    );
    // A hidden NPC's name stays off the deeds its heir now holds (privacy review 2026-12-08).
    if (!shown)
      for (const h of t.holdings)
        if (h.purseId === heir.id && h.deed?.buyerId === npc.id) h.deed = { ...h.deed, buyerName: "Unknown" };
  } else {
    for (const h of properties) assertEstateDisposable(t, h.id);
    for (const h of properties) removeEstateSite(t, h.id);
  }
  // Items (handover already moved the goods stored in its properties).
  const items = t.holdings.filter((h) => h.purseId === npc.id);
  for (const h of items) assertCarried(h, true);
  if (heir)
    for (const h of items) {
      h.purseId = heir.id;
      h.equipped = false;
      delete h.attuned;
    }
  else {
    const gone = new Set(items.map((h) => h.id));
    t.holdings = t.holdings.filter((h) => !gone.has(h.id));
  }
  const pruned = dropDeletedClaims(journal, {
    holdingIds: heir ? [] : items.map((h) => h.id),
    purseId: npc.id,
  });
  if (pruned) Object.assign(journal, pruned);

  // Coins, with history on both sides.
  const copper = toCopper(purse.coins);
  if (copper > 0) {
    t.ledger.push({
      id: `${cmd.id}-${npc.id}`,
      at,
      purseId: npc.id,
      shopId: null,
      summary: heir ? `Estate passed to ${heir.name}` : "NPC deleted; coins removed",
      copper: -copper,
      transactionType: heir ? "transfer" : "adjustment",
    });
    if (heir) {
      const balance = toCopper(heir.coins) + copper;
      if (!Number.isSafeInteger(balance) || balance > 1e12) throw Error("The heir's coin balance would be too large.");
      heir.coins = fromCopper(balance);
      t.ledger.push({
        id: `${cmd.id}-${heir.id}`,
        at,
        purseId: heir.id,
        shopId: null,
        summary: from,
        copper,
        transactionType: "transfer",
      });
    }
  }

  // References that would point at nothing.
  for (const other of w.npcs) if (other.heirPurseId === npc.id) delete other.heirPurseId;
  w.characterPositions = w.characterPositions.filter((s) => s.purseId !== npc.id);
  for (const map of w.maps) {
    let changed = false;
    for (const token of map.tokens ?? [])
      if (token.entityId === npc.id) {
        // The token stays on the map (a body, a memory) as a plain token with the same label.
        token.kind = "other";
        delete token.entityId;
        // A hidden NPC's token was kept from players by its NPC; as a plain token it is DM only.
        if (!shown) token.visibility = "dm";
        changed = true;
      }
    if (changed && map.tabletop) map.tabletop.revision += 1;
  }
  if (journal.quests) {
    const quests = readQuests(journal.quests);
    for (const quest of quests.quests)
      if (quest.giverNpcId === npc.id || quest.otherGiverNpcIds?.includes(npc.id)) {
        if (quest.giverNpcId === npc.id) delete quest.giverNpcId;
        const others = quest.otherGiverNpcIds?.filter((id) => id !== npc.id);
        if (others?.length) quest.otherGiverNpcIds = others;
        else delete quest.otherGiverNpcIds;
        quest.revision += 1;
        quest.editedAt = at;
      }
    journal.quests = quests;
  }
  w.npcs = w.npcs.filter((n) => n.id !== npc.id);
  t.purses = t.purses.filter((p) => p.id !== npc.id);
  journal.events.push({
    id: cmd.id + "-event",
    at,
    summary: `NPC deleted: ${npc.name}${heir ? ` (coins and goods to ${heir.name})` : " with its coins and goods"}`.slice(0, 500),
    kind: "management",
    // Tagged with the deleted NPC, which no player can read any more: DM only (session-records.ts).
    npcId: npc.id,
  });
}
