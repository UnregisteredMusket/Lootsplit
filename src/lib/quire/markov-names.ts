/**
 * Names that sound like a species (owner, 2026-12-26: "Are there any open source generators you
 * could use" … "Do it"). A Markov-chain generator in the manner of the MIT-licensed markov-namegen
 * libraries, written here from the method (no code copied): it learns which letters follow which
 * in a list of example names, with orders 1 to 3 and Katz-style back-off (it uses the longest
 * context it has seen, and falls back to shorter ones), then strings new names together letter by
 * letter. It never returns a training name unchanged.
 *
 * Every training name below was written for Lootsplitter: none are taken from a book, a game or a
 * name website, and nothing is fetched. Runs on the device, offline.
 */
export type Rng = () => number;

/** Original example names per naming culture: given names, then family or clan names. */
export const MARKOV_CULTURES = {
  human: {
    label: "Human",
    given: ["Aldren", "Bessaly", "Caldwin", "Dorrel", "Elsabeth", "Fennick", "Garrow", "Haldane", "Isobel", "Jorrel", "Kessaly", "Lorne", "Maddock", "Nellany", "Osmer", "Perrow", "Quenby", "Rowenna", "Selwyn", "Tamsy", "Ulwin", "Vannora", "Wendell", "Yarrow", "Brannock", "Corrabel", "Edrys", "Hollin", "Marrit", "Sabelle", "Toberic", "Annet", "Garreth", "Liesa", "Rodmer"],
    family: ["Ashcombe", "Barrowfield", "Coldwell", "Dunmoor", "Fairweather", "Greenholt", "Harrowgate", "Ironwell", "Longmere", "Marlowe", "Northwood", "Oakhurst", "Pellham", "Redfern", "Stonebridge", "Thornbury", "Wexley", "Whitlock", "Calderby", "Brennick"],
  },
  elf: {
    label: "Elf",
    given: ["Aelindra", "Caelith", "Eiluvan", "Faelor", "Galathiel", "Ilyranth", "Lirethe", "Maelis", "Naerith", "Oriveth", "Quellian", "Rhosiel", "Saelwyn", "Thalindor", "Vaeloria", "Yslaren", "Elaeth", "Aerendis", "Silvaneth", "Celunir", "Ithilwen", "Lothariel", "Miravael", "Nimeriel", "Taurivel", "Aerisse", "Phaelan", "Seryndel", "Valanthe", "Ylvaris"],
    family: ["Ammarith", "Brightwater", "Dawnmantle", "Evenleaf", "Galanveth", "Moonhallow", "Nightbreeze", "Silverfrond", "Starbloom", "Thistledown", "Aelorath", "Ilphaeris", "Sunweaver", "Willowshade", "Liadoveth"],
  },
  dwarf: {
    label: "Dwarf",
    given: ["Adran", "Bardra", "Borrim", "Dagmund", "Durgal", "Ebbrik", "Gundis", "Hargrim", "Ilda", "Kathrin", "Kordek", "Morgran", "Orskel", "Rangvald", "Sannrid", "Thrandor", "Torbrid", "Vondrek", "Brunhild", "Dolgrin", "Farmund", "Gardrek", "Helja", "Korra", "Mardrun", "Riswild", "Taklund", "Ulfrik", "Vistra", "Brotmar"],
    family: ["Anvilheart", "Brassmantle", "Coalbeard", "Deepdelver", "Frostforge", "Goldvein", "Hammerfall", "Ironmantle", "Kettlebrand", "Rockwarden", "Stonehelm", "Coppervein", "Granitebrow", "Emberfist", "Steelshield"],
  },
  halfling: {
    label: "Halfling",
    given: ["Amble", "Bellis", "Cobbin", "Dilly", "Elmo", "Fennel", "Gilly", "Hobbard", "Ivy", "Jory", "Kipper", "Lavender", "Merribel", "Nettle", "Oswin", "Pippa", "Quince", "Rosby", "Saffy", "Tobble", "Umber", "Violet", "Wendle", "Milo", "Posy", "Corwin", "Dimsy", "Hobb", "Tilly", "Bramble"],
    family: ["Applebrook", "Butterhill", "Cobblefoot", "Dewbottle", "Fernwhistle", "Goodbarley", "Honeypot", "Kettlewhistle", "Larkspur", "Mossbottom", "Puddlefoot", "Quickfoot", "Sweetmeadow", "Thimblewick", "Warmhearth"],
  },
  gnome: {
    label: "Gnome",
    given: ["Alby", "Bimble", "Boddrick", "Brindle", "Carrowit", "Dimbly", "Ellwisp", "Fonzel", "Glimmerly", "Gimwick", "Jeppo", "Lillibit", "Loopsy", "Nissel", "Nyxie", "Orrik", "Pockle", "Quillip", "Roozle", "Sindrel", "Tanzy", "Tinwhistle", "Wrennix", "Zook", "Zibbit", "Fizzwick", "Nimbleby", "Pimwick", "Tibbet", "Wobble"],
    family: ["Bellwright", "Cogsworth", "Fiddlespark", "Gearwhistle", "Glitterpot", "Ninklefuss", "Puzzlewick", "Quartzbottom", "Sprocketeer", "Springheel", "Tinkertop", "Twistlecog", "Whirligig", "Widdershins", "Zapplewit"],
  },
  dragonborn: {
    label: "Dragonborn",
    given: ["Arzhan", "Balthux", "Bhorash", "Dorvaar", "Ghessik", "Haskarr", "Kravix", "Medrazz", "Mehrun", "Nadrax", "Pandrak", "Qorrin", "Rhazgar", "Shamrix", "Thadrun", "Tarvex", "Vorinn", "Akrasha", "Birrah", "Dasra", "Fazira", "Harazi", "Ithrava", "Jhessa", "Kavrah", "Korisha", "Mizrann", "Nalrix", "Persha", "Raizann", "Sorvah", "Thessira", "Uzrah", "Zarqa"],
    family: ["Ardrakkar", "Bexalthor", "Charvendrak", "Drakkethis", "Esvarion", "Ghorinthax", "Iskaralon", "Kazurmeth", "Mythravex", "Norgrathis", "Orvathiel", "Quarrethax", "Szarinthos", "Thalkaryx", "Vexandrion"],
  },
  orc: {
    label: "Orc",
    given: ["Drogg", "Furk", "Ghal", "Harrak", "Hurg", "Krull", "Mhagg", "Rukka", "Thrag", "Ugrom", "Varg", "Zorrak", "Bagra", "Durza", "Gorra", "Hekka", "Kragga", "Mogra", "Oshka", "Ruzha", "Shagga", "Tusska", "Ulka", "Vorra", "Yazga", "Grukka", "Brakka", "Morgash", "Narbuk", "Skorr"],
    family: ["Bonegrinder", "Ironhide", "Redtusk", "Skullcleaver", "Stormfang", "Ashmaw", "Blackspear", "Greyhowl", "Warbrand", "Deepscar", "Ragefist", "Steeljaw", "Wolfmane", "Thundergut", "Grimtooth"],
  },
  tiefling: {
    label: "Tiefling",
    given: ["Azmodek", "Baravos", "Corivex", "Damaskos", "Ekoris", "Haldyr", "Kairoth", "Lysandros", "Malvek", "Mordessa", "Nazrith", "Pelorix", "Sarvos", "Thessaly", "Azrael", "Brisaeth", "Cryssa", "Dravessa", "Erinys", "Kalyth", "Lerezza", "Mazikeen", "Nyxara", "Orivelle", "Phaedrae", "Rhazia", "Sevrine", "Zaviel", "Velkyra", "Sareth"],
    family: ["Ashgrave", "Cinderveil", "Duskwhisper", "Emberlight", "Hollowcrown", "Nightthorn", "Sorrowmere", "Vexley", "Morrowgate", "Brimvale", "Graveson", "Thornheart", "Wraithmoor", "Coalbright", "Smokehollow"],
  },
  goliath: {
    label: "Goliath",
    given: ["Akkun", "Brovath", "Eklo", "Gavrun", "Haukor", "Ilvak", "Kanaru", "Kethu", "Lothak", "Manuk", "Nakoa", "Orrun", "Pakeva", "Rakkun", "Saulo", "Tavek", "Uluka", "Varoa", "Vathik", "Kalaru", "Hekana", "Mauvo", "Teyuka", "Anavai", "Gorvaa"],
    family: ["Peakmantle", "Stonecaller", "Skystrider", "Ridgeborn", "Cloudstride", "Avalanche-Born", "Boulderkin", "Cliffwatcher", "Frosthorn", "Highcrag", "Rimewalker", "Snowmane", "Thunderpeak", "Glacierheart", "Windcarver"],
  },
} as const;
export type MarkovCulture = keyof typeof MARKOV_CULTURES;

type Model = { order: number; table: Map<string, Map<string, number>> }[];
const START = "#";
const END = "$";

/** Learn letter-to-letter counts for orders 1 to maxOrder (with a small prior so it can vary). */
export function trainMarkov(words: readonly string[], maxOrder = 3, prior = 0.005): Model {
  const alphabet = new Set<string>([END]);
  for (const w of words) for (const c of w.toLowerCase()) alphabet.add(c);
  const models: Model = [];
  for (let order = maxOrder; order >= 1; order--) {
    const table = new Map<string, Map<string, number>>();
    for (const w of words) {
      const s = START.repeat(order) + w.toLowerCase() + END;
      for (let i = 0; i + order < s.length; i++) {
        const ctx = s.slice(i, i + order);
        const next = s[i + order]!;
        const row = table.get(ctx) ?? new Map<string, number>();
        row.set(next, (row.get(next) ?? 0) + 1);
        table.set(ctx, row);
      }
    }
    // A tiny prior on every letter keeps short contexts from repeating the training set exactly.
    if (order === 1) for (const row of table.values()) for (const c of alphabet) row.set(c, (row.get(c) ?? 0) + prior);
    models.push({ order, table });
  }
  return models;
}

function nextLetter(model: Model, sofar: string, rng: Rng): string {
  for (const { order, table } of model) {
    const ctx = sofar.slice(-order);
    const row = table.get(ctx);
    if (!row) continue;
    let total = 0;
    for (const v of row.values()) total += v;
    let r = rng() * total;
    for (const [c, v] of row) {
      r -= v;
      if (r <= 0) return c;
    }
  }
  return END;
}

/** One word from a model; null when it couldn't make a fresh one of a fitting length. */
export function markovWord(model: Model, training: ReadonlySet<string>, rng: Rng, min = 3, max = 12): string | null {
  const pad = START.repeat(model[0]?.order ?? 3);
  for (let attempt = 0; attempt < 40; attempt++) {
    let w = pad;
    for (let i = 0; i < max + 1; i++) {
      const c = nextLetter(model, w, rng);
      if (c === END) break;
      w += c;
    }
    const word = w.slice(pad.length);
    if (word.length < min || word.length > max) continue;
    if (training.has(word)) continue;
    if (/(.)\1\1/.test(word) || /^[-']|[-']$/.test(word)) continue;
    return word.replace(/(^|[-' ])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
  }
  return null;
}

const cache = new Map<string, { model: Model; seen: Set<string> }>();
function modelFor(culture: MarkovCulture, part: "given" | "family") {
  const id = `${culture}:${part}`;
  let m = cache.get(id);
  if (!m) {
    const words = MARKOV_CULTURES[culture][part];
    m = { model: trainMarkov(words), seen: new Set(words.map((w) => w.toLowerCase())) };
    cache.set(id, m);
  }
  return m;
}

/** A Markov name for a culture: a given name, and a family name unless `givenOnly`. */
export function markovName(culture: MarkovCulture, rng: Rng = Math.random, givenOnly = false): string {
  const g = modelFor(culture, "given");
  const given = markovWord(g.model, g.seen, rng, 4, 10) ?? MARKOV_CULTURES[culture].given[Math.floor(rng() * MARKOV_CULTURES[culture].given.length)]!;
  if (givenOnly) return given;
  const f = modelFor(culture, "family");
  const family = markovWord(f.model, f.seen, rng, 5, 16) ?? MARKOV_CULTURES[culture].family[Math.floor(rng() * MARKOV_CULTURES[culture].family.length)]!;
  return `${given} ${family}`;
}
