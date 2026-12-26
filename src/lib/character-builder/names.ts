/**
 * Character names and story seeds for quick character mode. Every syllable, word and line here
 * is original to Lootsplitter and bundled locally; no outside name service is called. (The owner
 * pointed at fantasynamegenerators.com, whose content is all rights reserved, so nothing is taken
 * from it. The approach, names built from per-culture syllable patterns, is the same idea as the
 * public-domain RinkWorks-style generators.)
 *
 * A pattern is a string of letters, each a pool to draw from:
 *   s  start syllable    m  middle syllable    e  ending
 *   f  family/clan part   g  second family part
 * Anything else is copied as is ("s'e" keeps the apostrophe).
 */
import type { Rng } from "./generator.ts";
import { MARKOV_CULTURES, markovName, type MarkovCulture } from "../quire/markov-names.ts";

type Culture = { first: string[]; family?: string[]; pools: Record<string, string[]>; title?: string[] };

const pick = <T>(rows: readonly T[], rng: Rng): T => rows[Math.floor(rng() * rows.length)]!;
const cap = (s: string) => s.replace(/(^|[\s-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());

const CULTURES: Record<string, Culture> = {
  human: {
    first: ["se", "sme", "s'e", "se"],
    family: ["fg", "fg", "f"],
    pools: {
      s: ["Al", "Bran", "Cael", "Dor", "Ed", "Fen", "Gar", "Hal", "Is", "Jor", "Ka", "Lor", "Mar", "Nel", "Os", "Per", "Ro", "Sa", "Tam", "Ul", "Ves", "Wen", "Yar", "Zan", "Bri", "Cor", "Mae", "Thea"],
      m: ["a", "e", "i", "o", "an", "el", "ar", "is"],
      e: ["a", "an", "en", "ric", "ra", "wyn", "ton", "ley", "ia", "o", "us", "ard", "eth", "ina", "or"],
      f: ["Ash", "Black", "Copper", "Dun", "Fair", "Green", "Hart", "Iron", "Long", "Marsh", "North", "Oak", "Red", "Stone", "Thorn", "West", "Wil", "Barley", "Cross"],
      g: ["wood", "ford", "well", "brook", "field", "gate", "mere", "hill", "son", "wick", "more", "by", "dale"],
    },
  },
  elf: {
    first: ["sme", "se", "smme"],
    family: ["fg"],
    pools: {
      s: ["Ae", "Ca", "Ela", "Fae", "Ila", "Le", "Mi", "Na", "Rho", "Sae", "Tha", "Va", "Ylla", "Ery", "Cyl", "Ith"],
      m: ["la", "ri", "the", "lia", "nae", "ry", "va", "si", "ndo"],
      e: ["dril", "nor", "wyn", "thas", "riel", "lis", "dras", "mar", "ra", "naia", "eth", "ion", "iel"],
      f: ["Moon", "Star", "Silver", "Dawn", "Leaf", "Mist", "Night", "Wind", "Amber", "Gold", "Willow", "Rain"],
      g: ["whisper", "song", "brook", "petal", "shade", "bloom", "fall", "glade", "weaver", "crown"],
    },
  },
  dwarf: {
    first: ["se", "se", "sme"],
    family: ["fg"],
    pools: {
      s: ["Bar", "Bru", "Dag", "Dor", "Ebb", "Gar", "Grim", "Har", "Kil", "Mor", "Orm", "Rur", "Thor", "Tor", "Vond", "Ad", "Hild", "Gun", "Ris"],
      m: ["a", "i", "u", "ga", "ru"],
      e: ["din", "dra", "gar", "grim", "hild", "in", "ka", "li", "nar", "rik", "run", "dek", "wyn", "ild", "bek"],
      f: ["Anvil", "Battle", "Bronze", "Coal", "Deep", "Fire", "Forge", "Gold", "Granite", "Iron", "Rock", "Stone", "Steel", "Ember"],
      g: ["beard", "hammer", "fist", "delver", "shield", "hand", "heart", "brow", "mantle", "breaker", "born"],
    },
  },
  halfling: {
    first: ["se", "sme"],
    family: ["fg"],
    pools: {
      s: ["An", "Bel", "Cor", "Dai", "El", "Fin", "Ger", "Kit", "Lav", "Mer", "Nor", "Os", "Per", "Ros", "Tob", "Wil", "Pip", "Bree"],
      m: ["a", "i", "o", "le"],
      e: ["by", "do", "ie", "la", "lo", "my", "na", "ric", "sy", "wise", "bell", "kin", "ly"],
      f: ["Apple", "Brush", "Butter", "Good", "Green", "Hill", "Honey", "Mild", "Quick", "Tea", "Thistle", "Under", "Warm"],
      g: ["barrel", "blossom", "bottle", "bough", "foot", "gather", "hearth", "leaf", "kettle", "toe", "hollow"],
    },
  },
  gnome: {
    first: ["sme", "se", "smme"],
    family: ["fg"],
    pools: {
      s: ["Al", "Bim", "Dim", "Ell", "Fen", "Gim", "Jeb", "Nack", "Orr", "Quil", "Roon", "Sin", "Tink", "Wrenn", "Zook", "Nyx", "Bree"],
      m: ["ble", "i", "o", "wi", "zi", "ne"],
      e: ["bo", "dle", "kin", "ni", "nock", "pip", "wick", "zy", "ra", "bell", "ster", "ston", "mink"],
      f: ["Cog", "Copper", "Fizz", "Gear", "Glitter", "Nimble", "Spark", "Tinker", "Twist", "Whistle", "Quartz", "Puzzle"],
      g: ["bottom", "button", "kettle", "pocket", "sprocket", "spring", "top", "whirl", "wit", "gadget", "lamp"],
    },
  },
  dragonborn: {
    first: ["se", "sme"],
    family: ["fg"],
    pools: {
      s: ["Ar", "Bal", "Dra", "Ghe", "Har", "Kav", "Kri", "Med", "Nad", "Rho", "Sor", "Tar", "Vyr", "Zor", "Qa", "Thav", "Iska"],
      m: ["a", "ra", "ka", "ze", "u"],
      e: ["ash", "rix", "jhan", "thar", "gar", "kas", "nar", "ros", "sha", "vex", "zith", "ara", "ess", "ul"],
      f: ["Kepesh", "Myas", "Ophin", "Turn", "Yarj", "Delm", "Kerr", "Norix", "Vath", "Zhar"],
      g: ["k", "ar", "uro", "ent", "irs", "ith", "akh", "ion"],
    },
  },
  orc: {
    first: ["se", "se", "sme"],
    family: ["fg"],
    pools: {
      s: ["Ba", "Dur", "Gar", "Gor", "Hol", "Kra", "Mog", "Nar", "Ruk", "Sha", "Thok", "Ugr", "Vol", "Yev", "Zug", "Ov", "Emm"],
      m: ["a", "o", "u", "ra"],
      e: ["ak", "ash", "dar", "ga", "gul", "ka", "mok", "nar", "rash", "tha", "uk", "zha", "ra", "ek"],
      f: ["Bone", "Blood", "Broken", "Iron", "Red", "Skull", "Storm", "Tusk", "War", "Ash", "Grey", "Black"],
      g: ["crusher", "eye", "fang", "hide", "maw", "spear", "splitter", "tooth", "hand", "howl", "brand"],
    },
  },
  tiefling: {
    first: ["se", "sme", "se"],
    pools: {
      s: ["Ak", "Bar", "Cri", "Dam", "Ek", "Ia", "Kal", "Leu", "Mor", "Nem", "Or", "Pel", "Ska", "Za", "Ves", "Rie"],
      m: ["a", "i", "e", "ro"],
      e: ["menos", "akos", "eta", "ira", "mos", "thos", "kar", "lith", "nia", "ros", "vel", "xis", "zira"],
    },
    // Many tieflings take the name of a virtue or idea.
    title: ["Ash", "Ballad", "Carrion", "Despair", "Ember", "Hope", "Mercy", "Quest", "Reverie", "Sorrow", "Temerity", "Vigil", "Wander", "Kindle", "Promise"],
  },
  goliath: {
    first: ["se", "sme"],
    family: ["f g"],
    pools: {
      s: ["Au", "Eg", "Gae", "Ili", "Kav", "Kei", "Lo", "Man", "Nal", "Orr", "Pau", "Tha", "Uth", "Vau"],
      m: ["a", "e", "la", "ri"],
      e: ["ak", "lo", "nn", "thak", "kuk", "vea", "nai", "gath", "lag", "rai", "ra"],
      f: ["Bearkiller", "Dawncaller", "Fearless", "Flintfinder", "Horncarver", "Keeneye", "Longleaper", "Rootsmasher", "Skywatcher", "Threadtwister", "Twice-Orphaned", "Wordpainter"],
      g: ["Thuliaga", "Kalagiano", "Gathakanathi", "Vaimei-laga", "Anakalathai"],
    },
  },
};
// Species that share a naming culture.
const ALIASES: Record<string, string> = { "half-elf": "elf", "half elf": "elf", "half-orc": "orc", "half orc": "orc", aasimar: "human" };

function fill(pattern: string, culture: Culture, rng: Rng): string {
  let out = "";
  for (const ch of pattern) out += culture.pools[ch] ? pick(culture.pools[ch], rng) : ch;
  return out;
}

/** The naming culture for a species name ("Hill Dwarf" → dwarf; unknown → human). */
export function cultureOf(species: string): string {
  const s = species.toLowerCase();
  for (const [alias, to] of Object.entries(ALIASES)) if (s.includes(alias)) return to;
  return Object.keys(CULTURES).find((k) => s.includes(k)) ?? "human";
}

/** A full character name for a species: a given name and, where the culture has one, a family name. */
export function characterName(species: string, rng: Rng = Math.random): string {
  const key = cultureOf(species);
  const culture = CULTURES[key]!;
  if (culture.title && rng() < 0.2) return pick(culture.title, rng);
  // Mostly Markov names learned from each species' own example names (markov-names.ts); the
  // syllable patterns below for the rest, so a batch mixes the two.
  if (key in MARKOV_CULTURES && rng() < 0.65) return markovName(key as MarkovCulture, rng);
  const first = cap(fill(pick(culture.first, rng), culture, rng).toLowerCase());
  if (!culture.family) return first;
  const family = cap(fill(pick(culture.family, rng), culture, rng).toLowerCase());
  return `${first} ${family}`;
}

/** Several different names at once, for a "pick one" list. */
export function nameBatch(species: string, count = 6, rng: Rng = Math.random): string[] {
  const names = new Set<string>();
  for (let i = 0; i < 200 && names.size < count; i++) names.add(characterName(species, rng));
  return [...names];
}

/** Original story seeds: a trait, an ideal, a bond and a flaw, plus a hook to start play. */
const SEEDS = {
  trait: [
    "Counts everything: coins, steps, stars, lies.",
    "Hums the same three notes when nervous.",
    "Keeps a pressed flower from every town visited.",
    "Speaks to animals as if they were old colleagues.",
    "Always sits facing the door.",
    "Can't resist correcting a map.",
    "Laughs loudest at their own bad luck.",
    "Writes letters that never get sent.",
    "Shares food before being asked.",
    "Polishes their gear when they should be sleeping.",
    "Remembers every face, forgets every name.",
    "Collects odd superstitions and follows all of them.",
  ],
  ideal: [
    "Debt. Every favour is repaid, every wrong too.",
    "Curiosity. A locked door is a question.",
    "Shelter. No one should face the dark alone.",
    "Craft. A thing worth doing is worth doing well.",
    "Freedom. No chain, no contract, no crown.",
    "Legacy. Something should outlast me.",
    "Balance. Too much of anything is ruin.",
    "Truth. A comfortable lie is still a lie.",
    "Kinship. Family is who stands beside you.",
    "Wonder. The world is stranger than any story.",
  ],
  bond: [
    "A sibling vanished on the old road; the trail went cold at a crossroads shrine.",
    "Owes their life to a stranger who left only a carved token.",
    "Carries a sealed letter addressed to someone they have never met.",
    "Swore to rebuild the bridge their village lost in the flood.",
    "Their mentor's notebook is half in a cipher they can't yet read.",
    "A rival from childhood is now a captain of the city watch.",
    "Keeps the key to a house that burned years ago.",
    "Is the last who remembers a song their people sang.",
  ],
  flaw: [
    "Can't walk away from a wager.",
    "Trusts maps more than people.",
    "Hoards small, useless keepsakes.",
    "Takes every insult as a challenge.",
    "Lies about their past out of habit, even when the truth would help.",
    "Freezes when someone is hurt in front of them.",
    "Believes every prophecy is about them.",
    "Will not ask for help until far too late.",
  ],
  hook: [
    "arrives in town the morning a bell rings that no one admits to ringing",
    "is hired to deliver a crate that knocks back",
    "wakes with a stranger's ring on their finger and no memory of the night",
    "finds their own name on a wanted poster for a crime not yet committed",
    "inherits a debt, a mule and a map with one place scratched out",
    "is the only witness to a theft from a temple that claims nothing was taken",
    "hears that the road home has been closed by order of no one",
    "is asked by a dying courier to finish the route",
  ],
};
export type StorySeed = { trait: string; ideal: string; bond: string; flaw: string; hook: string };
export function storySeed(name: string, rng: Rng = Math.random): StorySeed {
  return {
    trait: pick(SEEDS.trait, rng),
    ideal: pick(SEEDS.ideal, rng),
    bond: pick(SEEDS.bond, rng),
    flaw: pick(SEEDS.flaw, rng),
    hook: `${name.split(" ")[0]} ${pick(SEEDS.hook, rng)}.`,
  };
}
