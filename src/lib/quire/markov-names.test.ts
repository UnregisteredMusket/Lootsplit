import assert from "node:assert/strict";
import test from "node:test";
import { MARKOV_CULTURES, markovName, markovWord, trainMarkov, type MarkovCulture } from "./markov-names.ts";
import { rngFrom } from "./names.ts";
import { generateNpc } from "./npc-generator.ts";

test("Markov names: new, readable names for every species, never a training name", () => {
  const rng = rngFrom(11);
  for (const culture of Object.keys(MARKOV_CULTURES) as MarkovCulture[]) {
    const training = new Set([...MARKOV_CULTURES[culture].given, ...MARKOV_CULTURES[culture].family].map((n) => n.toLowerCase()));
    const names = Array.from({ length: 40 }, () => markovName(culture, rng));
    for (const n of names) {
      const [given, ...family] = n.split(" ");
      assert.match(n, /^\p{Lu}[\p{L}'-]+ \p{Lu}[\p{L}' -]+$/u, `${culture}: ${n}`);
      assert.ok(!training.has(given!.toLowerCase()), `${culture}: ${given} is a training name`);
      assert.ok(given!.length >= 4 && given!.length <= 10, n);
      assert.ok(family.join(" ").length >= 5, n);
    }
    assert.ok(new Set(names).size >= 30, `${culture}: varied`);
  }
});

test("the same seed gives the same names; a model with no data gives up cleanly", () => {
  assert.equal(markovName("elf", rngFrom(3)), markovName("elf", rngFrom(3)));
  assert.equal(markovWord(trainMarkov([]), new Set(), rngFrom(1)), null);
});

test("the NPC generator: a sound makes species names; without one the classic names stay", () => {
  const catalog: never[] = [];
  const dwarf = generateNpc({ goods: 0, sound: "dwarf" }, { lexicon: [], catalog }, rngFrom(5));
  const classic = generateNpc({ goods: 0 }, { lexicon: [], catalog }, rngFrom(5));
  assert.match(dwarf.name, /^\p{Lu}\p{L}+ \p{Lu}/u);
  assert.notEqual(dwarf.name, classic.name);
});
