// The Library search covers Open5e (owner, 2026-12-22: "I want Open5e entirely searchable within
// the index search bar, with the ability to select between it, imported data/records, and all").
// In a disposable device campaign: "Search in" chooses All, Records & imported data or Open5e;
// All shows the campaign's records and the bundled SRD side by side; a record type narrows to one
// Open5e section; the rules edition narrows to SRD 5.1 or 5.2; an entry opens with its facts and
// attribution, and the DM can add an item to the catalog. A player gets only the sections the DM's
// Player reference lookup allows, and a reason when it is off. No request reaches api.open5e.com.
// At 1280, 390 and 320 px without sideways scrolling. Every campaign name is invented.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { openApplication, reloadApplication } from "./title-screen-navigation.mjs";
import { chooseOption } from "./search-select-browser.mjs";
const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
await mkdir("test-results/library-open5e", { recursive: true });

const noOverflow = async (page, label) => {
  const wide = await page.evaluate(() =>
    [...document.querySelectorAll("body *")]
      .filter((el) => el.getBoundingClientRect().right > innerWidth + 1 && el.getBoundingClientRect().width > 0)
      .slice(0, 8)
      .map((el) => `${el.tagName}.${String(el.className).slice(0, 60)} ${Math.round(el.getBoundingClientRect().right)} ${el.textContent.slice(0, 40)}`),
  );
  if (wide.length && (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1))) console.log(label, wide);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${label}: the page scrolls sideways`);
};
const seatAs = (page, purseIds) =>
  page.evaluate(async (ids) => {
    const { setSeat, DM_SEAT } = await import("/src/lib/quire/table.ts");
    setSeat(ids ? { ...DM_SEAT, role: "player", purseIds: ids, shopIds: [], openedAt: Date.now() } : DM_SEAT);
  }, purseIds);
const setPolicy = (page, policy) =>
  page.evaluate(async (referenceAccess) => {
   try {
    const { applyCloudTable } = await import("/src/lib/quire/economy.ts");
    const { readJournal } = await import("/src/lib/quire/journal.ts");
    const coins = () => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
    await applyCloudTable({
      purses: [
        { id: "fund", name: "Party fund", kind: "party", coins: coins() },
        { id: "wren", name: "Wren Alder", kind: "character", coins: coins() },
        { id: "marl", name: "Marl the Goblin-Friend", kind: "character", control: "npc", nonParty: true, coins: coins() },
      ],
      holdings: [],
      shops: [],
      stock: [], ledger: [], listings: [], loans: [], sheets: [], notes: [],
      journal: readJournal({
        ...(referenceAccess ? { referenceAccess } : {}),
        sessions: [{ id: "s1", name: "Session 1", startedAt: Date.now() - 1000 }],
        market: {
          currentLocationId: "fen",
          locations: [
            { id: "marsh", name: "The Low Marsh", kind: "region", parentId: null, description: "" },
            { id: "fen", name: "Goblin Fen", kind: "town", parentId: "marsh", description: "Reed huts above black water." },
          ],
        },
        world: {
          npcs: [{ id: "marl", name: "Marl the Goblin-Friend", description: "Trades eel skins.", locationId: "fen", visible: true, barterAllowed: false, controllerPurseId: null }],
          maps: [],
        },
      }),
    });
   } catch (e) {
    throw new Error(JSON.stringify(e.issues ?? e.message).slice(0, 1500));
   }
  }, policy);

try {
  for (const width of [1280, 390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: width < 400 ? 820 : 900 } });
    await context.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
    const outside = [];
    await context.route(/api\.open5e\.com/, (route) => {
      outside.push(route.request().url());
      return route.abort();
    });
    const page = await context.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await openApplication(page, origin + "/library");
    await setPolicy(page);
    await reloadApplication(page, origin + "/library");
    await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    const records = page.getByRole("region", { name: "Campaign library records" });
    const searchIn = records.getByRole("radiogroup", { name: "Search in" });
    const open5e = records.getByRole("region", { name: "Open5e reference results" });
    const search = page.getByLabel("Search library destinations and catalog");
    const recordNames = () => records.locator(".library-record-list a strong").allInnerTexts();
    const openNames = () => open5e.locator("li summary .fantasy-reference-title > span:last-child").allInnerTexts();

    // All (the default): the campaign's records and Open5e together, best name match first.
    assert.equal(await searchIn.getByRole("radio", { name: "All", exact: true }).getAttribute("aria-checked"), "true");
    await search.fill("goblin");
    await open5e.getByText(/^\d+ Open5e entries$/).waitFor();
    // Wren is in Goblin Fen, so the place's name finds her too.
    await records.getByText("3 matching entries").waitFor();
    assert.deepEqual((await recordNames()).sort(), ["Goblin Fen", "Marl the Goblin-Friend", "Wren Alder"]);
    const all = await openNames();
    assert.equal(all[0], "Goblin", all.join());
    // Names that start with the search come before names that only contain it (Hobgoblin is now
    // on a later page, behind the third-party books' goblins).
    assert.ok(all.indexOf("Goblin Boss") >= 0 && all.indexOf("Goblin Boss") < all.indexOf("Chaos-Spawn Goblin"), all.join());
    await open5e.locator("li").first().getByText(/^Creatures · System Reference Document/).waitFor();
    await noOverflow(page, `all ${width}`);
    await page.screenshot({ path: `test-results/library-open5e/all-${width}.png`, fullPage: true });

    // Records & imported data: no Open5e at all.
    await searchIn.getByRole("radio", { name: "Records & imported data" }).click();
    await records.getByText("3 matching entries").waitFor();
    assert.equal(await open5e.count(), 0);

    // Open5e only: the records list leaves; a record type picks a section; the edition narrows.
    await searchIn.getByRole("radio", { name: "Open5e", exact: true }).click();
    await open5e.getByText(/^\d+ Open5e entries$/).waitFor();
    assert.equal(await records.locator(".library-record-list").count(), 0);
    assert.equal(await records.getByLabel("Library place").count(), 0, "In a place is for records only");
    assert.match(await search.getAttribute("placeholder"), /Open5e/);
    // Every category on open5e.com (owner, 2026-12-22: "paladin" found nothing): classes first.
    await search.fill("paladin");
    const paladin = open5e.locator("li").filter({ hasText: /^Paladin/ });
    await paladin.first().waitFor();
    assert.equal(
      await paladin.filter({ hasText: /Classes · System Reference Document/ }).count(),
      2,
      "the Paladin class in both editions",
    );
    await paladin.first().getByText(/^Classes · System Reference Document/).waitFor();
    await paladin.first().locator("summary").click();
    await paladin.first().getByText("Hit die: D10").waitFor();
    await paladin.first().getByText(/Divine Smite/).first().waitFor();
    await search.fill("grapple");
    await open5e.locator("li").filter({ hasText: /^Grappler/ }).first().getByText(/^Feats · /).waitFor();
    await search.fill("cover");
    await open5e.locator("li").filter({ hasText: /^Cover/ }).first().getByText(/^Rules · /).waitFor();
    // The third-party books (owner, 2026-12-22): a Tome of Beasts 2 creature, credited to its book
    // under the OGL, and the Source filter keeps them apart from the SRDs.
    await search.fill("aalpamac");
    const aalpamac = open5e.locator("li").filter({ hasText: /^Aalpamac/ }).first();
    await aalpamac.getByText(/^Creatures · Tome of Beasts 2$/).waitFor();
    await aalpamac.locator("summary").click();
    await aalpamac.getByText(/Open Game Content from Tome of Beasts 2 by Kobold Press/).first().waitFor();
    await aalpamac.getByText(/Open Game License v1\.0a/).first().waitFor();
    await records.getByLabel("Open5e source").selectOption("third-party");
    await search.fill("goblin");
    await open5e.locator("li").first().waitFor();
    for (const fact of await open5e.locator("li summary .text-xs").allInnerTexts())
      assert.doesNotMatch(fact, /System Reference Document/, `the SRD in third-party books: ${fact}`);
    await records.getByLabel("Open5e source").selectOption("all");
    await search.fill("fire");
    await chooseOption(records.getByLabel("Library record type"), "open5e:spells");
    await open5e.locator("li").first().waitFor();
    await records.getByLabel("Open5e source").selectOption("srd-2014");
    await page.waitForTimeout(400);
    const spell = open5e.locator("li").filter({ hasText: /^Fireball/ }).first();
    await spell.locator("summary").click();
    await spell.getByText("School: Evocation").first().waitFor();
    await spell.getByText(/System Reference Document 5\.1/).first().waitFor();
    for (const fact of await open5e.locator("li summary small, li summary .text-xs").allInnerTexts())
      assert.match(fact, /5\.1/, `edition filter let through: ${fact}`);

    // The DM can add an Open5e item to the catalog from here, as in the Catalog's reference.
    await chooseOption(records.getByLabel("Library record type"), "open5e:items");
    await search.fill("longsword");
    const sword = open5e.locator("li").filter({ hasText: /^Longsword/ }).first();
    await sword.locator("summary").click();
    await sword.getByRole("button", { name: "Add to catalog" }).click();
    await sword.getByRole("button", { name: "Already in catalog" }).waitFor();
    await noOverflow(page, `open5e ${width}`);
    await page.screenshot({ path: `test-results/library-open5e/open5e-${width}.png`, fullPage: true });

    // The choice is remembered on this device.
    await reloadApplication(page, origin + "/library");
    assert.equal(await records.getByRole("radiogroup", { name: "Search in" }).getByRole("radio", { name: "Open5e", exact: true }).getAttribute("aria-checked"), "true");

    if (width === 1280) {
      // A player: only the sections the DM allows (spells here), then nothing when lookup is off.
      await setPolicy(page, { enabled: true, sections: ["spells"], allowDuringEncounters: false });
      await reloadApplication(page, origin + "/library");
      await seatAs(page, ["wren"]);
      await page.getByLabel("Search library destinations and catalog").fill("fire");
      await open5e.locator("li").first().waitFor();
      const kinds = await page.evaluate(async () => {
        const { searchSrdEverything } = await import("/src/lib/quire/srd-reference.ts");
        const kinds = ["spells", "classes", "species", "backgrounds", "feats", "rules"];
        return (await searchSrdEverything({ query: "fire", kinds, editions: ["srd-2024", "srd-2014", "third-party"] })).entries.length;
      });
      await open5e.getByText(`${kinds} Open5e entries`).waitFor();
      const options = await records.getByLabel("Library record type").evaluate((el) =>
        [...(el.tagName === "SELECT" ? el : el.closest(".record-select").querySelector("select")).options].map((o) => o.value),
      );
      // Spells is the only index allowed; rules text (classes … rules) follows the overall switch.
      assert.deepEqual(options.filter((v) => v.startsWith("open5e:")), [
        "open5e:spells",
        "open5e:classes",
        "open5e:species",
        "open5e:backgrounds",
        "open5e:feats",
        "open5e:rules",
      ]);
      await setPolicy(page, { enabled: false, sections: [], allowDuringEncounters: false });
      await reloadApplication(page, origin + "/library");
      await seatAs(page, ["wren"]);
      await page.getByLabel("Search library destinations and catalog").fill("fire");
      await open5e.getByText("Reference lookup is disabled by your DM.").waitFor();
      assert.equal(await open5e.locator("li").count(), 0);
      await seatAs(page);
    }
    assert.deepEqual(outside, [], "no request reaches Open5e");
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log("PASS: Library search covers Open5e: All / Records / Open5e, section and edition filters, catalog add, player lookup rules, offline, 1280/390/320.");
} finally {
  await browser.close();
}
