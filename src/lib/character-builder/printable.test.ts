import { test } from "node:test";
import assert from "node:assert/strict";
import { blankSheet } from "../characters/model.mjs";
import { INDEPENDENCE_NOTICE, SRD_ATTRIBUTION, printableSheet, sheetFileName, sheetNotices, sheetNumbers } from "./printable.ts";

const sheet = () => ({
  ...blankSheet(),
  name: `Mira <b>"Ash"</b> & Co`,
  species: "Human",
  classes: "Fighter 1",
  background: "Soldier",
  edition: "2024" as const,
  scores: { str: 17, dex: 14, con: 14, int: 8, wis: 12, cha: 10 },
  proficiency: 2,
  skills: { Perception: { rank: 1, extra: 0 }, Survival: { rank: 1, extra: 0 } },
  saves: { str: { rank: 1, extra: 0 }, con: { rank: 1, extra: 0 } },
  ac: 16,
  hp: 12,
  maxHp: 12,
});

test("the printed sheet escapes every value and carries its rules' notice, with no publisher trademark", () => {
  const html = printableSheet(sheet() as never);
  assert.match(html, /^<!DOCTYPE html>/);
  assert.ok(html.includes("Mira &lt;b&gt;&quot;Ash&quot;&lt;/b&gt; &amp; Co"));
  assert.ok(!html.includes("<b>\"Ash\"</b>"));
  assert.ok(html.includes(SRD_ATTRIBUTION["2024"].replace(/“/g, "“")));
  assert.ok(html.includes(INDEPENDENCE_NOTICE));
  assert.doesNotMatch(html, /Dungeons|D&amp;D|D&D|Beyond/);
  // 2014 sheets credit SRD 5.1 with its own preamble's wording; custom sheets only the notice.
  assert.deepEqual(sheetNotices({ ...sheet(), edition: "2014" } as never), [SRD_ATTRIBUTION["2014"], INDEPENDENCE_NOTICE]);
  assert.deepEqual(sheetNotices({ ...sheet(), edition: "custom" } as never), [INDEPENDENCE_NOTICE]);
  assert.match(SRD_ATTRIBUTION["2014"], /material taken from the System Reference Document 5\.1 .* available at https:\/\/dnd\.wizards\.com\/resources\/systems-reference-document\./);
});

test("the printed sheet shows the personal details, escaped", () => {
  const html = printableSheet({
    ...sheet(),
    description: "Player: Sam <i>\nAlignment: Lawful Neutral\nTrait: Counts everything.\nTrait: Hums.\nIdeal: Curiosity.\nBond: A mentor's notebook.\nFlaw: Trusts maps.\nHook: A letter <arrived>.",
  } as never);
  assert.ok(html.includes(" · Lawful Neutral · Player: Sam &lt;i&gt;</p>"), "alignment and player beside the class line");
  assert.ok(html.includes("<h2>Personality &amp; background</h2>"));
  assert.ok(html.includes('<tr><th>Personality traits</th><td class="pre">Counts everything.\nHums.</td></tr>'));
  assert.ok(html.includes('<tr><th>Ideals</th><td class="pre">Curiosity.</td></tr>'));
  assert.ok(html.includes('<tr><th>Bonds</th><td class="pre">A mentor&#39;s notebook.</td></tr>'));
  assert.ok(html.includes('<tr><th>Flaws</th><td class="pre">Trusts maps.</td></tr>'));
  assert.ok(html.includes('<div class="pre">Hook: A letter &lt;arrived&gt;.</div>'));
  // Nothing to show: no heading.
  assert.ok(!printableSheet(sheet() as never).includes("Personality &amp; background"));
});

test("numbers follow the sheet: saves, skills, passive Perception", () => {
  const n = sheetNumbers(sheet() as never);
  assert.equal(n.saves.find((s) => s.key === "str")!.bonus, 5);
  assert.equal(n.saves.find((s) => s.key === "dex")!.bonus, 2);
  assert.equal(n.skills.find((s) => s.name === "Perception")!.bonus, 3);
  assert.equal(n.passivePerception, 13);
  // Initiative is the Dexterity modifier and the sheet's own initiative value, as the app's
  // sheet shows it: +2 for Dexterity 14, +4 with a bonus of 2 on the sheet.
  assert.equal(n.initiative, 2);
  assert.equal(sheetNumbers({ ...sheet(), initiative: 2 } as never).initiative, 4);
  assert.ok(printableSheet(sheet() as never).includes("<b>+2</b><span>Initiative</span>"));
  assert.ok(printableSheet({ ...sheet(), initiative: 2 } as never).includes("<b>+4</b><span>Initiative</span>"));
  assert.ok(printableSheet({ ...sheet(), scores: { ...sheet().scores, dex: 8 } } as never).includes("<b>−1</b><span>Initiative</span>"));
});

test("file names are safe", () => {
  assert.equal(sheetFileName({ name: "Mira Ashfall" }, "json"), "Mira_Ashfall-character.json");
  assert.equal(sheetFileName({ name: "../../etc" }, "json"), "etc-character.json");
  assert.equal(sheetFileName({ name: "   " }, "json"), "character-character.json");
});
