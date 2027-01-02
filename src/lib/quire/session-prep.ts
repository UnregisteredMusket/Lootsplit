/**
 * Prepare a session (owner, 2026-12-08: generators, no AI). The eight prep steps of Sly Flourish's
 * "Return of the Lazy Dungeon Master" (released in the Lazy GM's Resource Document, CC BY 4.0),
 * each with suggestions drawn from this campaign: its characters, open quests, NPCs, places,
 * catalog items ticked for generators, and SRD foes. Suggestions are text the DM edits; saving
 * writes one DM-only journal entry. Nothing else in the campaign changes.
 */
import type { CatalogItem, ItemRarity } from "./types.ts";
import type { Npc } from "./world-schema.ts";
import type { MarketLocation } from "./shop-locations.ts";
import type { Quest } from "./quests-schema.ts";
import { usableInGenerators } from "./generator-settings.ts";
import { QUEST_FOES, QUEST_TIERS, type QuestTier } from "./quest-generator.ts";
import { pick } from "./names.ts";

export const PREP_ATTRIBUTION =
  'The eight steps follow "Return of the Lazy Dungeon Master" by Michael E. Shea (Sly Flourish), from the Lazy GM\'s Resource Document (CC BY 4.0).';

export const PREP_STEPS = [
  { key: "characters", title: "Review the characters" },
  { key: "start", title: "Create a strong start" },
  { key: "scenes", title: "Outline potential scenes" },
  { key: "secrets", title: "Define secrets and clues" },
  { key: "locations", title: "Develop fantastic locations" },
  { key: "npcs", title: "Outline important NPCs" },
  { key: "monsters", title: "Choose relevant monsters" },
  { key: "treasure", title: "Select magic item rewards" },
] as const;
export type PrepKey = (typeof PREP_STEPS)[number]["key"];
export type PrepNotes = Record<PrepKey, string>;

const STARTS = [
  "An ambush on the road: {foe} burst from cover as {npc} cries for help.",
  "The party wakes to smoke: {place} is burning.",
  "{npc} stumbles in, wounded, clutching a torn map of {place}.",
  "A bell tolls the alarm in {place} and the gates slam shut.",
  "The floor gives way beneath the party, dropping them into darkness.",
  "A messenger arrives with a sealed letter bearing {npc}'s mark.",
  "Thieves cut the party's purse strings in a crowded market.",
  "A storm forces the party to shelter in {place} with strangers.",
];
const SCENES = [
  "The party questions {npc} about what they saw.",
  "A tense negotiation at {place}.",
  "A chase through crowded streets.",
  "A fight with {foe} in a cramped space.",
  "A quiet moment: a campfire, a confession, a decision.",
  "An unexpected ally appears at {place}.",
  "A trap or puzzle bars the way forward.",
  "The villain's plan is revealed, too late to stop part of it.",
];
const CLUES = [
  "{npc} was seen near {place} the night it happened.",
  "A symbol scratched at {place} matches one on {npc}'s ring.",
  "The {foe} were paid in coins minted far from here.",
  "Someone at {place} is lying about where they were.",
  "{npc} owes money to the wrong people.",
  "An old ledger names a buyer for stolen goods.",
  "The map shows a second way into {place}.",
  "A witness heard a name spoken: {npc}.",
  "The weather has been strange since the stone was taken.",
  "A dead messenger carried half of a coded letter.",
];
const ASPECTS = [
  "echoing and cold, water dripping somewhere unseen",
  "crowded, loud and smelling of spice and smoke",
  "overgrown, half swallowed by vines",
  "silent, with every door left slightly open",
  "lit by flickering green light",
  "tilted, as though the ground itself shifted",
];

const RARITY_ORDER: ItemRarity[] = ["common", "uncommon", "rare", "magic"];

export type PrepSources = {
  characters: { name: string; detail: string }[];
  quests: Quest[];
  npcs: Npc[];
  places: MarketLocation[];
  catalog: CatalogItem[];
  tier: QuestTier;
};

function words(src: PrepSources, rng: () => number) {
  const living = src.npcs.filter((n) => !n.deceased);
  const places = src.places.filter((p) => p.kind !== "region");
  return {
    npc: living.length ? pick(living, rng).name : "a stranger",
    place: places.length ? pick(places, rng).name : src.places.length ? pick(src.places, rng).name : "the old ruins",
    foe: pick(QUEST_FOES[src.tier], rng),
  };
}
const fill = (text: string, w: Record<string, string>) => text.replace(/\{(\w+)\}/g, (_, k: string) => w[k] ?? k);

/** Open, revealed quests: what the party is doing. */
export function openQuests(quests: Quest[]): Quest[] {
  return quests.filter((q) => q.status === "active" && q.audience.kind !== "none" && !q.archived);
}

/** A suggestion for one step, from this campaign. */
export function suggest(key: PrepKey, src: PrepSources, rng: () => number): string {
  const w = () => words(src, rng);
  switch (key) {
    case "characters": {
      const lines = src.characters.map((c) => `- ${c.name}${c.detail ? ` (${c.detail})` : ""}: what do they want this session?`);
      const quests = openQuests(src.quests).map((q) => `- Open quest: ${q.title}`);
      return [...lines, ...quests].join("\n") || "- No party characters yet.";
    }
    case "start":
      return fill(pick(STARTS, rng), w());
    case "scenes":
      return Array.from({ length: 3 }, () => `- ${fill(pick(SCENES, rng), w())}`).join("\n");
    case "secrets": {
      const fromQuests = openQuests(src.quests)
        .flatMap((q) => q.objectives.filter((o) => o.state === "open" && !o.hidden).map((o) => `- ${q.title}: a clue toward "${o.text}"`))
        .slice(0, 5);
      const rest = Array.from({ length: Math.max(0, 10 - fromQuests.length) }, () => `- ${fill(pick(CLUES, rng), w())}`);
      return [...fromQuests, ...rest].join("\n");
    }
    case "locations":
      return Array.from({ length: 3 }, () => `- ${w().place}: ${pick(ASPECTS, rng)}.`).join("\n");
    case "npcs": {
      const living = src.npcs.filter((n) => !n.deceased);
      const chosen = [...living].sort(() => rng() - 0.5).slice(0, 3);
      return chosen.length
        ? chosen.map((n) => `- ${n.name}${n.dmNotes ? `: ${n.dmNotes.split("\n")[0]!.slice(0, 160)}` : ""}`).join("\n")
        : "- No NPCs yet: use Generate an NPC.";
    }
    case "monsters":
      return [...new Set(Array.from({ length: 3 }, () => pick(QUEST_FOES[src.tier], rng)))].map((f) => `- ${f} (SRD)`).join("\n");
    case "treasure": {
      const tier = QUEST_TIERS.find((t) => t.value === src.tier)!;
      const rarest = RARITY_ORDER.indexOf(tier.rarest);
      const items = src.catalog.filter((i) => usableInGenerators(i) && !i.service && RARITY_ORDER.indexOf(i.rarity) <= rarest);
      const chosen = [...new Set(Array.from({ length: Math.min(3, items.length) }, () => pick(items, rng).name))];
      const gp = tier.gp[0] + Math.floor(rng() * (tier.gp[1] - tier.gp[0] + 1));
      return [`- ${gp} gp in coins`, ...chosen.map((n) => `- ${n}`)].join("\n");
    }
  }
}

/** The most a journal entry holds (the `journal-note` command's own limit). */
export const PREP_LIMIT = 12000;

/**
 * The whole prep as the one journal entry it is saved as: each step's title and answer, then the
 * attribution. Never cut: eight answers of 3,000 characters can pass the journal's limit, and a
 * save that dropped the last of them used to say it had saved (desktop review S02). Callers
 * compare `prepOver` with 0 before saving.
 */
export function prepText(notes: PrepNotes): string {
  const body = PREP_STEPS.map((s) => `${s.title}\n${notes[s.key].trim() || "-"}`).join("\n\n");
  return `${body}\n\n${PREP_ATTRIBUTION}`;
}
/** How many characters the entry is past the journal's limit (0 when it fits), counted as the
 * command counts them. */
export const prepOver = (notes: PrepNotes) => Math.max(0, prepText(notes).length - PREP_LIMIT);

/**
 * "Suggest every step": the steps a suggestion may fill. Empty steps only, so what the DM wrote is
 * never replaced unasked (desktop review S03); every step once all are written, which the screen
 * confirms first.
 */
export function stepsToSuggest(notes: PrepNotes): PrepKey[] {
  const empty = PREP_STEPS.filter((s) => !notes[s.key].trim()).map((s) => s.key);
  return empty.length ? empty : PREP_STEPS.map((s) => s.key);
}
