/**
 * NPC generator (owner, 2026-12-08: no AI; Open5e and Lootsplitter's own database). A seeded,
 * table-driven draft the DM reviews before creating it with the ordinary `npc-create` command:
 * - the name comes from the campaign's saved names (one name list when chosen) or the built-in
 *   name generator;
 * - occupation, look, manner, want and secret come from the original tables below;
 * - coins follow a wealth tier, in whole copper; goods are drawn only from catalog items with
 *   "Use in generators" ticked, in the occupation's categories, within the tier's rarity;
 * - the stat block is a reference to an SRD creature, looked up on Open5e by the screen (never
 *   copied in full).
 * Public parts go in the description; the want, secret and stat reference go in `dmNotes`, which
 * players never see. The draft starts hidden. Nothing happens until the DM creates it.
 */
import type { CatalogItem, ItemCategory, ItemRarity, Lexeme } from "./types.ts";
import { generatedName, usableInGenerators } from "./generator-settings.ts";
import { pick, randomPerson } from "./names.ts";
import { markovName, type MarkovCulture } from "./markov-names.ts";

export type NpcRole = {
  id: string;
  label: string;
  /** The SRD creature whose stat block fits (looked up on Open5e). */
  statBlock: string;
  /** Catalog categories its goods come from. */
  goods: ItemCategory[];
  wealth: NpcWealth;
};
export type NpcWealth = "poor" | "modest" | "rich" | "princely";

export const NPC_ROLES: NpcRole[] = [
  { id: "commoner", label: "Commoner", statBlock: "Commoner", goods: ["provisions", "general"], wealth: "poor" },
  { id: "farmer", label: "Farmer", statBlock: "Commoner", goods: ["provisions", "stable"], wealth: "poor" },
  { id: "merchant", label: "Merchant", statBlock: "Commoner", goods: ["general", "cloth", "curios"], wealth: "modest" },
  { id: "innkeeper", label: "Innkeeper", statBlock: "Commoner", goods: ["inn", "provisions"], wealth: "modest" },
  { id: "smith", label: "Smith", statBlock: "Commoner", goods: ["smith"], wealth: "modest" },
  { id: "healer", label: "Healer", statBlock: "Acolyte", goods: ["apothecary"], wealth: "modest" },
  { id: "priest", label: "Priest", statBlock: "Priest", goods: ["apothecary", "curios"], wealth: "modest" },
  { id: "scholar", label: "Scholar", statBlock: "Commoner", goods: ["scribe", "curios"], wealth: "modest" },
  { id: "guard", label: "Guard", statBlock: "Guard", goods: ["smith", "provisions"], wealth: "poor" },
  { id: "scout", label: "Scout", statBlock: "Scout", goods: ["provisions", "general"], wealth: "poor" },
  { id: "knight", label: "Knight", statBlock: "Knight", goods: ["smith", "stable"], wealth: "rich" },
  { id: "noble", label: "Noble", statBlock: "Noble", goods: ["jewels", "cloth"], wealth: "rich" },
  { id: "mage", label: "Mage", statBlock: "Mage", goods: ["scribe", "curios"], wealth: "rich" },
  { id: "spy", label: "Spy", statBlock: "Spy", goods: ["curios", "general"], wealth: "modest" },
  { id: "bandit", label: "Bandit", statBlock: "Bandit", goods: ["smith", "provisions"], wealth: "poor" },
  { id: "thug", label: "Thug", statBlock: "Thug", goods: ["smith", "inn"], wealth: "poor" },
  { id: "cultist", label: "Cultist", statBlock: "Cultist", goods: ["curios", "apothecary"], wealth: "poor" },
  { id: "veteran", label: "Veteran", statBlock: "Veteran", goods: ["smith", "provisions"], wealth: "modest" },
];

export const NPC_WEALTHS: { value: NpcWealth; label: string; min: number; max: number; rarest: ItemRarity }[] = [
  { value: "poor", label: "Poor", min: 10, max: 200, rarest: "common" },
  { value: "modest", label: "Modest", min: 200, max: 2_000, rarest: "uncommon" },
  { value: "rich", label: "Rich", min: 2_000, max: 20_000, rarest: "rare" },
  { value: "princely", label: "Princely", min: 20_000, max: 200_000, rarest: "magic" },
];
const RARITY_ORDER: ItemRarity[] = ["common", "uncommon", "rare", "magic"];

const LOOKS = [
  "weathered hands and a sun-browned face",
  "a neatly trimmed beard threaded with grey",
  "ink-stained fingers",
  "a scar across one eyebrow",
  "a patched but spotless coat",
  "bright, restless eyes",
  "a heavy silver earring",
  "close-cropped hair and a soldier's stance",
  "a limp they never mention",
  "freckles and a gap-toothed smile",
  "a faded tattoo of a ship on one wrist",
  "rings on every finger",
  "a voice far louder than their size",
  "a hood they rarely lower",
  "callused palms and broad shoulders",
  "a carefully mended pair of spectacles",
  "a sprig of herbs tucked behind one ear",
  "an expensive cloak worn thin at the hem",
  "a missing front tooth",
  "braids bound with copper wire",
];
const MANNERS = [
  "speaks in short, careful sentences",
  "laughs at their own jokes before the punchline",
  "never quite meets anyone's eye",
  "haggles over everything, even gifts",
  "is warm and curious about strangers",
  "quotes old proverbs, often wrongly",
  "taps their fingers when impatient",
  "is unfailingly polite, even when refusing",
  "asks more questions than they answer",
  "is suspicious of anyone with a weapon",
  "hums tunelessly while working",
  "treats everyone like an old friend",
  "is blunt to the point of rudeness",
  "speaks softly so others lean in",
  "keeps a running tally of favours owed",
  "is easily flattered",
  "changes the subject when the past comes up",
  "loves a wager on anything",
  "is slow to trust and slower to forget",
  "worries aloud about the weather",
];
const WANTS = [
  "to clear a debt before the season turns",
  "news of a sibling who went missing on the road",
  "a rare ingredient for a cure",
  "to be taken seriously by the local guild",
  "revenge on a rival who ruined them",
  "to leave town quietly and start over",
  "proof that a family heirloom is genuine",
  "an escort through dangerous country",
  "to win back a lost love",
  "a buyer for something they shouldn't own",
  "to protect their apprentice from a bad crowd",
  "a seat on the town council",
  "to recover a stolen ledger",
  "a cure for a sick animal they love",
  "to see the sea before they die",
  "to keep their shop open one more year",
  "the name of whoever is threatening them",
  "an introduction to someone powerful",
  "a map to a place their grandmother spoke of",
  "to pay for a proper burial for a friend",
];
const SECRETS = [
  "they informed on a friend to the watch years ago",
  "they are deeply in debt to a criminal gang",
  "they are not who they claim to be",
  "they hide a cursed object under the floorboards",
  "they witnessed a murder and said nothing",
  "they are a spy for a rival town",
  "they forged the papers that give them their home",
  "they owe their life to a monster",
  "they are secretly very wealthy",
  "they belong to a forbidden faith",
  "they sold out a caravan to bandits",
  "they know a hidden way into the old keep",
  "they are slowly being poisoned",
  "they are the heir to a fallen noble house",
  "they started the fire everyone blames on someone else",
  "they can't read, and hide it well",
  "they are planning to betray their employer",
  "they keep a stolen relic for its rightful owner",
  "they have a child no one knows about",
  "they made a bargain with a fey creature",
];

export type NpcGeneratorInput = {
  roleId?: string;
  wealth?: NpcWealth;
  nameList?: string;
  /**
   * How a built-in name sounds (2026-12-26): a species whose Markov name model makes it. Without
   * one, the built-in name is the classic syllable name (unchanged for older drafts and tests).
   */
  sound?: MarkovCulture;
  /** How many goods lots to draw from the catalog (0-6). */
  goods: number;
  /** Extra tags the DM wants on every generated NPC. */
  tags?: string[];
};

export type NpcDraft = {
  name: string;
  role: NpcRole;
  wealth: NpcWealth;
  look: string;
  manner: string;
  want: string;
  secret: string;
  description: string;
  dmNotes: string;
  tags: string[];
  copper: number;
  inventory: { name: string; quantity: number; unitCopper: number; notes: string; category: string }[];
};

/** The stat-block line in DM notes, with Open5e facts (AC, HP, CR) when the lookup found them. */
export function statLine(role: NpcRole, facts?: string[]): string {
  return `Stat block: ${role.statBlock} (SRD${facts?.length ? `; Open5e: ${facts.slice(0, 4).join(", ")}` : ""}).`;
}

export function generateNpc(
  input: NpcGeneratorInput,
  sources: { lexicon: Lexeme[]; catalog: CatalogItem[] },
  rng: () => number,
): NpcDraft {
  const role = NPC_ROLES.find((r) => r.id === input.roleId) ?? pick(NPC_ROLES, rng);
  const wealth = input.wealth ?? role.wealth;
  const tier = NPC_WEALTHS.find((w) => w.value === wealth)!;
  const builtIn = input.sound ? (r: () => number) => markovName(input.sound!, r) : randomPerson;
  const name = generatedName(sources.lexicon, "person", input.nameList, builtIn, rng);
  const look = pick(LOOKS, rng),
    manner = pick(MANNERS, rng),
    want = pick(WANTS, rng),
    secret = pick(SECRETS, rng);
  const copper = tier.min + Math.floor(rng() * (tier.max - tier.min + 1));
  const rarest = RARITY_ORDER.indexOf(tier.rarest);
  const pool = sources.catalog.filter(
    (item) =>
      usableInGenerators(item) &&
      !item.service &&
      role.goods.includes(item.category) &&
      RARITY_ORDER.indexOf(item.rarity) <= rarest,
  );
  const inventory: NpcDraft["inventory"] = [];
  const lots = Math.max(0, Math.min(6, Math.floor(input.goods)));
  const remaining = [...pool];
  for (let i = 0; i < lots && remaining.length; i += 1) {
    const [item] = remaining.splice(Math.floor(rng() * remaining.length), 1);
    inventory.push({
      name: item!.name,
      quantity: item!.rarity === "common" ? 1 + Math.floor(rng() * 3) : 1,
      unitCopper: item!.baseCopper,
      notes: "",
      category: item!.category,
    });
  }
  const tags = [...new Set([role.label, ...(input.tags ?? []).map((t) => t.trim().slice(0, 32)).filter(Boolean)])].slice(0, 12);
  const article = /^[aeiou]/i.test(role.label) ? "An" : "A";
  return {
    name,
    role,
    wealth,
    look,
    manner,
    want,
    secret,
    description: `${article} ${role.label.toLowerCase()} with ${look}; ${manner}.`,
    dmNotes: `Wants ${want}. Secret: ${secret}. ${statLine(role)}`,
    tags,
    copper,
    inventory,
  };
}
