/**
 * Quest generator (owner, 2026-12-08: no AI; Open5e and Lootsplitter's own database). A basic,
 * seeded quest draft built the way Doran and Parberry describe RPG quests (PCG 2011): a giver's
 * motivation picks a strategy, and the strategy is a short chain of actions. The wording here is
 * original. Slots are filled from this campaign: the giver and other NPCs, its places, catalog
 * items ticked for generators, and an SRD foe (looked up on Open5e by the screen). The draft is
 * saved with the ordinary `quest-save` command as an unrevealed draft the DM edits.
 */
import type { CatalogItem, ItemRarity } from "./types.ts";
import type { Npc } from "./world-schema.ts";
import type { MarketLocation } from "./shop-locations.ts";
import type { QuestDraft } from "./quests-schema.ts";
import { usableInGenerators } from "./generator-settings.ts";
import { pick } from "./names.ts";

export const QUEST_MOTIVATIONS = [
  "Knowledge",
  "Comfort",
  "Reputation",
  "Serenity",
  "Protection",
  "Conquest",
  "Wealth",
  "Ability",
  "Equipment",
] as const;
export type QuestMotivation = (typeof QUEST_MOTIVATIONS)[number];

type Action =
  | "goto"
  | "get"
  | "give"
  | "kill"
  | "report"
  | "spy"
  | "listen"
  | "capture"
  | "escort"
  | "steal"
  | "defend"
  | "gather"
  | "use"
  | "exchange"
  | "distract";

type Strategy = { motivation: QuestMotivation; name: string; actions: Action[]; pitch: string; title: string };

/** Strategies per motivation (after Doran & Parberry's analysis; wording original). */
const STRATEGIES: Strategy[] = [
  { motivation: "Knowledge", name: "Deliver an item for study", actions: ["goto", "get", "give"], pitch: "wants {item} from {place} to study", title: "The {item} Study" },
  { motivation: "Knowledge", name: "Spy", actions: ["goto", "spy", "report"], pitch: "needs someone to watch {target} at {place}", title: "Eyes on {target}" },
  { motivation: "Knowledge", name: "Interview", actions: ["goto", "listen", "report"], pitch: "wants to know what {target} saw at {place}", title: "What {target} Knows" },
  { motivation: "Comfort", name: "Obtain luxuries", actions: ["get", "give"], pitch: "longs for {item} and will pay for it", title: "A Taste of Luxury" },
  { motivation: "Comfort", name: "Drive off pests", actions: ["goto", "kill", "report"], pitch: "is plagued by {foe} near {place}", title: "Pests at {place}" },
  { motivation: "Reputation", name: "Obtain a rare item", actions: ["goto", "get", "give"], pitch: "would gain great standing with {item} from {place}", title: "A Prize from {place}" },
  { motivation: "Reputation", name: "Defeat an enemy", actions: ["goto", "kill", "report"], pitch: "wants the {foe} at {place} dealt with, publicly", title: "The {foe} of {place}" },
  { motivation: "Reputation", name: "Visit a dangerous place", actions: ["goto", "report"], pitch: "bets no one can reach {place} and return", title: "The Wager of {place}" },
  { motivation: "Serenity", name: "Recover a stolen item", actions: ["goto", "steal", "give"], pitch: "says {target} stole {item} from them", title: "Return of the {item}" },
  { motivation: "Serenity", name: "Rescue someone", actions: ["goto", "kill", "escort"], pitch: "begs for help: {target} is held by {foe} at {place}", title: "Rescue at {place}" },
  { motivation: "Serenity", name: "Check on someone", actions: ["goto", "listen", "report"], pitch: "hasn't heard from {target} at {place} in weeks", title: "Word from {place}" },
  { motivation: "Serenity", name: "Bring someone to justice", actions: ["goto", "capture", "escort"], pitch: "wants {target} brought back to answer for a wrong", title: "Justice for {giver}" },
  { motivation: "Protection", name: "Attack a threat", actions: ["goto", "kill", "report"], pitch: "fears the {foe} gathering at {place}", title: "The Threat at {place}" },
  { motivation: "Protection", name: "Guard a place", actions: ["goto", "defend", "report"], pitch: "needs {place} held against {foe}", title: "Hold {place}" },
  { motivation: "Protection", name: "Create a diversion", actions: ["goto", "distract", "report"], pitch: "needs the {foe} drawn away from {place}", title: "A Diversion at {place}" },
  { motivation: "Conquest", name: "Strike at a rival", actions: ["goto", "kill", "report"], pitch: "wants the {foe} serving {target} broken", title: "Against {target}" },
  { motivation: "Conquest", name: "Steal from a rival", actions: ["goto", "steal", "give"], pitch: "covets {item}, which {target} keeps", title: "{target}'s {item}" },
  { motivation: "Wealth", name: "Gather raw materials", actions: ["goto", "gather", "give"], pitch: "will pay well for {item} gathered around {place}", title: "Gathering at {place}" },
  { motivation: "Wealth", name: "Trade for goods", actions: ["goto", "exchange", "give"], pitch: "needs a deal struck with {target} for {item}", title: "A Deal with {target}" },
  { motivation: "Ability", name: "Obtain training materials", actions: ["get", "give"], pitch: "needs {item} to master a new craft", title: "Tools of the Trade" },
  { motivation: "Ability", name: "Use a tool in the field", actions: ["goto", "use", "report"], pitch: "wants {item} tested at {place}", title: "Trial at {place}" },
  { motivation: "Equipment", name: "Deliver supplies", actions: ["get", "goto", "give"], pitch: "must get {item} to {target} at {place}", title: "Supplies for {target}" },
  { motivation: "Equipment", name: "Recover supplies", actions: ["goto", "kill", "get", "give"], pitch: "lost a shipment of {item} to {foe} near {place}", title: "The Lost Shipment" },
];

const HOOKS = [
  "The giver approaches the party at the end of a long day.",
  "A notice nailed to the tavern door names the giver.",
  "A child brings a note and runs off before anyone can ask.",
  "The giver interrupts the party's meal, clearly desperate.",
  "A friend of the party vouches for the giver.",
  "The giver has been asking around about the party by name.",
];
const COMPLICATIONS = [
  "someone else is after the same thing",
  "the giver is hiding part of the truth",
  "a storm or flood blocks the easy road",
  "the local authorities forbid it",
  "the target is not what they seem",
  "it must be done before the next full moon",
  "a trusted ally secretly works against the party",
  "the reward is worth less than promised",
  "the foe has a reasonable grievance",
  "success angers a powerful faction",
];

/** SRD foes per tier of play (looked up on Open5e for AC, HP and CR). */
export const QUEST_FOES: Record<1 | 2 | 3 | 4, string[]> = {
  1: ["Goblin", "Bandit", "Wolf", "Kobold", "Skeleton", "Zombie", "Giant Spider", "Orc", "Bugbear", "Ghoul"],
  2: ["Ogre", "Owlbear", "Troll", "Wight", "Manticore", "Basilisk", "Hill Giant", "Young Green Dragon"],
  3: ["Stone Giant", "Young Red Dragon", "Vampire Spawn", "Chimera", "Hydra", "Frost Giant"],
  4: ["Adult Blue Dragon", "Lich", "Vampire", "Storm Giant", "Ancient Brass Dragon"],
};
export type QuestTier = 1 | 2 | 3 | 4;
export const QUEST_TIERS: { value: QuestTier; label: string; gp: [number, number]; rarest: ItemRarity }[] = [
  { value: 1, label: "Levels 1-4", gp: [25, 150], rarest: "uncommon" },
  { value: 2, label: "Levels 5-10", gp: [200, 1500], rarest: "rare" },
  { value: 3, label: "Levels 11-16", gp: [2000, 8000], rarest: "magic" },
  { value: 4, label: "Levels 17-20", gp: [10000, 40000], rarest: "magic" },
];
const RARITY_ORDER: ItemRarity[] = ["common", "uncommon", "rare", "magic"];

const ACTION_TEXT: Record<Action, string> = {
  goto: "Travel to {place}.",
  get: "Find {item}.",
  give: "Bring {item} to {giver}.",
  kill: "Defeat the {foe}.",
  report: "Report back to {giver}.",
  spy: "Watch {target} without being seen.",
  listen: "Learn what {target} knows.",
  capture: "Capture {target} alive.",
  escort: "Escort {target} safely back.",
  steal: "Take {item} from {target}.",
  defend: "Hold {place} against the {foe}.",
  gather: "Gather {item} around {place}.",
  use: "Use {item} at {place}.",
  exchange: "Strike a deal with {target} for {item}.",
  distract: "Draw the {foe} away from {place}.",
};
const AT_PLACE: Action[] = ["goto", "kill", "spy", "listen", "defend", "gather", "use", "distract", "steal", "exchange", "capture"];

export type QuestGeneratorInput = {
  motivation?: QuestMotivation;
  giverNpcId?: string;
  placeId?: string;
  tier: QuestTier;
  /** Include a catalog item in the reward. */
  rewardItem: boolean;
};

export type QuestPlan = {
  draft: QuestDraft;
  motivation: QuestMotivation;
  strategy: string;
  foe: string;
  /** Text in `dmNotes` that the screen replaces with Open5e facts. */
  foeLine: string;
};

export function foeLine(foe: string, facts?: string[]): string {
  return `Foe: ${foe} (SRD${facts?.length ? `; Open5e: ${facts.slice(0, 4).join(", ")}` : ""}).`;
}

export function generateQuest(
  input: QuestGeneratorInput,
  sources: { npcs: Npc[]; places: MarketLocation[]; catalog: CatalogItem[] },
  rng: () => number,
  makeId: () => string,
): QuestPlan {
  const living = sources.npcs.filter((n) => !n.deceased);
  const giver = living.find((n) => n.id === input.giverNpcId) ?? (living.length ? pick(living, rng) : undefined);
  const pool = STRATEGIES.filter((s) => !input.motivation || s.motivation === input.motivation);
  const strategy = pick(pool.length ? pool : STRATEGIES, rng);
  const others = living.filter((n) => n.id !== giver?.id);
  const target = others.length ? pick(others, rng) : undefined;
  const places = sources.places.filter((p) => !p.graveyard || strategy.motivation === "Knowledge");
  const place =
    sources.places.find((p) => p.id === input.placeId) ??
    (places.filter((p) => p.id !== giver?.locationId).length
      ? pick(places.filter((p) => p.id !== giver?.locationId), rng)
      : places.length
        ? pick(places, rng)
        : undefined);
  const tier = QUEST_TIERS.find((t) => t.value === input.tier) ?? QUEST_TIERS[0]!;
  const rarest = RARITY_ORDER.indexOf(tier.rarest);
  const items = sources.catalog.filter((i) => usableInGenerators(i) && !i.service);
  const questItem = items.length ? pick(items, rng) : undefined;
  const foe = pick(QUEST_FOES[tier.value], rng);
  const words: Record<string, string> = {
    giver: giver?.name ?? "the giver",
    target: target?.name ?? "a stranger",
    place: place?.name ?? "the old ruins",
    item: questItem?.name ?? "a sealed coffer",
    foe,
  };
  const fill = (text: string) => text.replace(/\{(\w+)\}/g, (_, key: string) => words[key] ?? key);
  const objectives = strategy.actions.map((action) => ({
    id: makeId(),
    text: fill(ACTION_TEXT[action]).slice(0, 200),
    ...(place && AT_PLACE.includes(action) ? { locationId: place.id } : {}),
  }));
  const gp = tier.gp[0] + Math.floor(rng() * (tier.gp[1] - tier.gp[0] + 1));
  const rewardPool = items.filter((i) => RARITY_ORDER.indexOf(i.rarity) <= rarest && i.id !== questItem?.id);
  const rewardItem = input.rewardItem && rewardPool.length ? pick(rewardPool, rng) : undefined;
  const hook = pick(HOOKS, rng),
    complication = pick(COMPLICATIONS, rng);
  const line = foeLine(foe);
  const draft: QuestDraft = {
    title: fill(strategy.title).slice(0, 100),
    summary: `${words.giver} ${fill(strategy.pitch)}.`.slice(0, 2000),
    category: "Generated",
    ...(giver ? { giverNpcId: giver.id } : {}),
    locationIds: place ? [place.id] : [],
    markers: [],
    areas: [],
    objectives,
    rewardText: `${gp} gp${rewardItem ? ` and ${rewardItem.name}` : ""}`.slice(0, 300),
    dmNotes: [
      `Motivation: ${strategy.motivation} (${strategy.name.toLowerCase()}).`,
      `Hook: ${hook}`,
      `Complication: ${complication}.`,
      line,
      "Pay the reward through the usual award or coin tools; this text only records the promise.",
    ].join("\n"),
  };
  return { draft, motivation: strategy.motivation, strategy: strategy.name, foe, foeLine: line };
}
