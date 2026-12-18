/**
 * The encounter as players see it (owner, 2026-12-18): a small record the DM's Battle tracker
 * shares while an encounter runs, so players get a turn order with or without a battle map.
 *
 * It lives in `journal.encounterView`, outside every strict room schema, like quests: older
 * clients' journal parser drops the key, `preserveJournalMetadata` keeps the stored copy, and no
 * tabletop protocol bump is needed. It changes only through the commands below, which the room
 * and a device campaign run identically. Nothing here moves coins or items.
 *
 * Privacy. The stored record is the DM's: it holds every listed combatant's HP. A player's copy
 * is `projectEncounterView`: enemies by name only unless the DM chose a rough state or HP
 * numbers; allies by name; HP numbers only for the seat's own characters; initiative rolls only
 * for the seat's own characters. Combatants the DM hides never leave the DM's device (the
 * tracker leaves them out of what it shares). Encounter names, notes, loot, AC and conditions
 * are never part of it.
 *
 * Current turn (owner, 2026-12-18: "players can see the screen if it's their turn, just can't
 * interact with it"): the record may carry what the creature whose turn it is has used (`turn`)
 * and each combatant's initiative. A seat reads `turn` only while the turn belongs to one of its
 * own characters, and an initiative only for its own characters.
 */
import { z } from "zod";
import type { CloudSeat, CloudTable } from "./cloud.ts";

const id = z.string().min(1).max(150);
const hp = z.number().int().min(0).max(1000000);
/** What players are shown of enemies: the name only (default), a rough state, or HP numbers. */
export const ENEMY_DETAILS = ["name", "state", "hp"] as const;
export type EnemyDetail = (typeof ENEMY_DETAILS)[number];

const entrySchema = z.object({
  id,
  name: z.string().min(1).max(120),
  side: z.enum(["ally", "enemy"]),
  /** Neutral: neither the party's ally nor an enemy (stored beside `side`, as in the encounter). */
  neutral: z.boolean().optional(),
  /** The party character this combatant is, when it is one. */
  purseId: id.optional(),
  hp,
  maxHp: hp,
  /** The initiative total; a player's copy keeps it for the seat's own characters only. */
  initiative: z.number().int().min(-1000).max(1000).optional(),
  /** When this combatant last took damage: players see its name shake once. */
  hitAt: z.number().int().nonnegative().optional(),
  /**
   * Set only on a player's copy (`projectEncounterView`): "hp" when the numbers are theirs to
   * see, a rough state when the DM shows that, absent for a name only. A player's copy carries
   * 0 / 0 wherever the numbers are not theirs, so 0 HP alone never means "defeated".
   */
  shown: z.enum(["hp", "Healthy", "Bloodied", "Defeated"]).optional(),
});
/** What the creature whose turn it is has used: the rules that count it and the points spent. */
const turnSchema = z
  .object({
    rules: z.enum(["5e", "pathfinder", "custom"]),
    spent: z.array(z.string().min(1).max(20)).max(8),
    attacks: z.number().int().min(0).max(99),
  })
  .strict();
const callSchema = z.object({
  id,
  at: z.number().int().nonnegative(),
  /** Initiative totals players entered, by character. */
  rolls: z.record(id, z.number().int().min(-1000).max(1000)),
});
export const encounterViewSchema = z.object({
  /** The encounter's ID (never its name). */
  id,
  round: z.number().int().min(1).max(100000),
  activeId: z.string().max(150),
  enemies: z.enum(ENEMY_DETAILS),
  entries: z.array(entrySchema).max(100),
  turn: turnSchema.optional(),
  /** Open while the DM asks the players for initiative. */
  call: callSchema.optional(),
  at: z.number().int().nonnegative(),
});
export type EncounterView = z.infer<typeof encounterViewSchema>;
export type EncounterViewEntry = z.infer<typeof entrySchema>;

/** A stored shape this version cannot read shows no encounter instead of breaking the journal. */
export function readEncounterView(value: unknown): EncounterView | null {
  const parsed = encounterViewSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

const shared = z.object({
  id,
  round: z.number().int().min(1).max(100000),
  activeId: z.string().max(150),
  enemies: z.enum(ENEMY_DETAILS),
  entries: z.array(entrySchema.omit({ hitAt: true, shown: true }).strict()).max(100),
  turn: turnSchema.optional(),
});
export const encounterViewCommands = [
  /** DM: share the running encounter (or `null` to stop sharing). */
  z.object({ id, kind: z.literal("encounter-view"), view: shared.strict().nullable() }).strict(),
  /** DM: ask the players for initiative, or stop asking. */
  z.object({ id, kind: z.literal("encounter-initiative-call"), open: z.boolean() }).strict(),
  /** A player (or the DM): one character's initiative total, while the DM is asking. */
  z
    .object({
      id,
      kind: z.literal("encounter-initiative"),
      purseId: id,
      initiative: z.number().int().min(-1000).max(1000),
    })
    .strict(),
] as const;
export type EncounterViewCommand = z.infer<(typeof encounterViewCommands)[number]>;
export const encounterViewKinds: ReadonlySet<string> = new Set(
  encounterViewCommands.map((c) => c.shape.kind.value),
);

type WithView = { encounterView?: unknown };
export function applyEncounterViewCommand(
  t: CloudTable,
  seat: Pick<CloudSeat, "role" | "purseIds">,
  cmd: EncounterViewCommand,
  at: number,
) {
  const journal = t.journal as unknown as WithView;
  const current = readEncounterView(journal.encounterView);
  if (cmd.kind === "encounter-view") {
    if (seat.role !== "dm") throw Error("Only the DM can share an encounter.");
    if (cmd.view === null) {
      delete journal.encounterView;
      return;
    }
    const view = cmd.view;
    if (new Set(view.entries.map((e) => e.id)).size !== view.entries.length)
      throw Error("Each combatant can be listed once.");
    if (view.activeId && !view.entries.some((e) => e.id === view.activeId))
      throw Error("The active combatant is not in the shared order.");
    const characters = new Set(t.purses.filter((p) => p.kind === "character").map((p) => p.id));
    const before = new Map(current?.id === view.id ? current.entries.map((e) => [e.id, e]) : []);
    journal.encounterView = encounterViewSchema.parse({
      ...view,
      entries: view.entries.map((e) => {
        if (e.maxHp < 1) throw Error("Maximum HP is at least 1.");
        if (e.hp > e.maxHp) throw Error("HP cannot exceed maximum HP.");
        if (e.purseId && !characters.has(e.purseId)) throw Error("That character is not in this campaign.");
        const was = before.get(e.id);
        // Damage since the last share stamps the moment; anything else keeps the earlier stamp.
        const hitAt = was && e.hp < was.hp ? at : was?.hitAt;
        return { ...e, shown: undefined, ...(hitAt ? { hitAt } : {}) };
      }),
      // An initiative call stays open across updates of the same encounter.
      ...(current?.id === view.id && current.call ? { call: current.call } : {}),
      at,
    });
    return;
  }
  if (!current) throw Error("No encounter is being shared.");
  if (cmd.kind === "encounter-initiative-call") {
    if (seat.role !== "dm") throw Error("Only the DM can ask for initiative.");
    const next = { ...current };
    if (cmd.open) next.call = { id: cmd.id, at, rolls: {} };
    else delete next.call;
    journal.encounterView = next;
    return;
  }
  if (!current.call) throw Error("The DM is not asking for initiative.");
  if (seat.role !== "dm" && !seat.purseIds.includes(cmd.purseId))
    throw Error("You do not control this character.");
  if (!current.entries.some((e) => e.purseId === cmd.purseId))
    throw Error("That character is not in this encounter.");
  journal.encounterView = {
    ...current,
    call: { ...current.call, rolls: { ...current.call.rolls, [cmd.purseId]: cmd.initiative } },
  };
}

/** What one seat may read of the shared encounter. The DM reads it whole. */
export function projectEncounterView(
  value: unknown,
  seat: Pick<CloudSeat, "role" | "purseIds">,
): unknown {
  const view = readEncounterView(value);
  if (!view) return undefined;
  if (seat.role === "dm") return view;
  const own = new Set(seat.purseIds);
  // The DM's record always has a positive maximum; 0 / 0 everywhere else marks a player's copy.
  const seatCopy = view.entries.some((e) => e.maxHp === 0);
  const state = (e: EncounterViewEntry) =>
    e.hp <= 0 ? "Defeated" : e.hp * 2 <= e.maxHp ? "Bloodied" : "Healthy";
  // The current turn's count is for the player whose character has the turn, and nobody else.
  const myTurn = view.entries.some((e) => e.id === view.activeId && !!e.purseId && own.has(e.purseId));
  const { turn, ...rest } = view;
  return encounterViewSchema.parse({
    ...rest,
    ...(turn && myTurn ? { turn } : {}),
    entries: view.entries.map((e) => {
      // Already a player's copy (projections may run twice): nothing more to take away, and
      // the rough state must not be worked out again from numbers that are no longer there.
      if (e.shown || (seatCopy && !e.purseId)) return e;
      const mine = !!e.purseId && own.has(e.purseId);
      const numbers = mine || (e.side === "enemy" && view.enemies === "hp");
      return {
        id: e.id,
        name: e.name,
        side: e.side,
        ...(e.neutral ? { neutral: true } : {}),
        ...(mine ? { purseId: e.purseId } : {}),
        ...(mine && e.initiative !== undefined ? { initiative: e.initiative } : {}),
        hp: numbers ? e.hp : 0,
        maxHp: numbers ? e.maxHp : 0,
        ...(e.side === "enemy" && e.hitAt ? { hitAt: e.hitAt } : {}),
        ...(numbers ? { shown: "hp" } : e.side === "enemy" && view.enemies === "state" ? { shown: state(e) } : {}),
      };
    }),
    ...(view.call
      ? {
          call: {
            ...view.call,
            rolls: Object.fromEntries(Object.entries(view.call.rolls).filter(([purseId]) => own.has(purseId))),
          },
        }
      : {}),
  });
}
