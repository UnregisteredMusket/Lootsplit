// NPC lifecycle (owner, 2026-12-08) in a disposable device campaign: the DM tags NPCs and sorts
// the list by tag and by the living and each graveyard (a graveyard that is on no map), ticks
// Deceased (never automatic) with a resting place, chooses an heir and deletes an NPC after a
// warning that names the heir; the heir receives its coins and goods. At 1280 and 390 px without
// sideways scrolling. Never targets a real campaign; every name is invented.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { openApplication, reloadApplication } from "./title-screen-navigation.mjs";
const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
await mkdir("test-results/npc-lifecycle", { recursive: true });

const noOverflow = async (page, label) =>
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${label}: sideways scroll`);
const snapshot = (page) =>
  page.evaluate(async () => {
    const { economySnapshot } = await import("/src/lib/quire/economy.ts");
    return JSON.parse(JSON.stringify(await economySnapshot()));
  });
const npcCard = (page, name) =>
  page.locator("article.world-card").filter({ has: page.getByRole("heading", { level: 2, name: new RegExp(`^${name}`) }) });
async function configure(page, name) {
  const card = npcCard(page, name).first();
  await card.getByText("Details & actions").click();
  await card.getByRole("button", { name: "Configure NPC" }).click();
  return page.getByRole("region", { name: "NPC editor" });
}

try {
  for (const width of [1280, 390]) {
    const context = await browser.newContext({ viewport: { width, height: width < 400 ? 800 : 900 } });
    await context.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
    const page = await context.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await openApplication(page, origin + "/features/npcs");
    await page.evaluate(async () => {
      const { applyCloudTable } = await import("/src/lib/quire/economy.ts");
      const { readJournal } = await import("/src/lib/quire/journal.ts");
      const coins = (gp = 0) => ({ cp: 0, sp: 0, ep: 0, gp, pp: 0 });
      const npc = (id, name, extra = {}) => ({
        id, name, description: `${name} keeps to the river.`, locationId: "town", visible: true,
        barterAllowed: false, controllerPurseId: null, ...extra,
      });
      await applyCloudTable({
        purses: [
          { id: "fund", name: "Party fund", kind: "party", coins: coins() },
          { id: "odile", name: "Odile Marsh", kind: "character", coins: coins(1) },
          ...["brann", "cressa", "dunmore"].map((id) => ({
            id, name: id[0].toUpperCase() + id.slice(1), kind: "character", control: "npc", nonParty: true, coins: coins(25),
          })),
        ],
        holdings: [{ id: "brann-lute", purseId: "brann", name: "River lute", kind: "item", quantity: 1, unitCopper: 900, notes: "" }],
        shops: [], stock: [], ledger: [], listings: [], loans: [], sheets: [], notes: [],
        journal: readJournal({
          sessions: [], requests: [], events: [],
          market: {
            currentLocationId: "town",
            locations: [
              { id: "vale", name: "Fernvale", kind: "region", parentId: null, description: "" },
              { id: "town", name: "Reedholm", kind: "town", parentId: "vale", description: "" },
              { id: "yard", name: "Willow Yard", kind: "area", parentId: "town", description: "", graveyard: true },
            ],
          },
          world: { npcs: [npc("brann", "Brann"), npc("cressa", "Cressa"), npc("dunmore", "Dunmore")] },
        }),
      });
    });
    await reloadApplication(page, origin + "/features/npcs");
    await npcCard(page, "Brann").first().waitFor();

    // Tags, then Deceased with a resting place and an heir.
    let editor = await configure(page, "Brann");
    await editor.getByLabel("NPC tags").fill("Ferry guild, Bard");
    await editor.getByLabel("This NPC has died").check();
    await editor.getByText("Only you set this; nothing marks an NPC deceased on its own").waitFor();
    assert.equal(await editor.getByLabel("Graveyard").inputValue(), "yard");
    await editor.getByLabel("NPC heir").selectOption("odile");
    await noOverflow(page, `editor ${width}`);
    await editor.getByRole("button", { name: "Save NPC configuration" }).click();
    await editor.waitFor({ state: "detached" });
    editor = await configure(page, "Cressa");
    await editor.getByLabel("NPC tags").fill("Ferry guild");
    await editor.getByRole("button", { name: "Save NPC configuration" }).click();
    await editor.waitFor({ state: "detached" });
    const stored = (await snapshot(page)).journal.world.npcs.find((n) => n.id === "brann");
    assert.deepEqual(stored.tags, ["Ferry guild", "Bard"]);
    assert.deepEqual(stored.deceased, { graveyardId: "yard" });
    assert.equal(stored.heirPurseId, "odile");

    // Sorted by tag (the default once tags exist), filtered by one, then by graveyard.
    await page.getByRole("region", { name: "Ferry guild" }).getByRole("heading", { level: 2, name: /^Brann/ }).waitFor();
    await page.getByRole("region", { name: "Untagged" }).getByRole("heading", { level: 2, name: /^Dunmore/ }).waitFor();
    await page.getByRole("group", { name: "Show NPCs with a tag" }).getByRole("button", { name: "Bard" }).click();
    assert.equal(await npcCard(page, "Cressa").count(), 0, "filtered out");
    await page.getByRole("group", { name: "Show NPCs with a tag" }).getByRole("button", { name: "All tags" }).click();
    await page.getByLabel("Group NPCs by").selectOption("status");
    const yard = page.getByRole("region", { name: /Graveyard: .*Willow Yard/ });
    await yard.getByRole("heading", { level: 2, name: /^Brann/ }).waitFor();
    await yard.getByText(/Deceased · rests at .*Willow Yard/).waitFor();
    await page.getByRole("region", { name: "Living" }).getByRole("heading", { level: 2, name: /^Cressa/ }).waitFor();
    await noOverflow(page, `list ${width}`);
    await page.screenshot({ path: `test-results/npc-lifecycle/list-${width}.png`, fullPage: true });

    // Delete after a warning that names the heir; Cancel first changes nothing.
    editor = await configure(page, "Brann");
    await editor.getByRole("button", { name: "Delete NPC" }).click();
    let warning = page.getByRole("alertdialog", { name: "Delete Brann?" });
    await warning.getByText("go to Odile Marsh, the heir", { exact: false }).waitFor();
    await warning.getByRole("button", { name: "Cancel" }).click();
    assert.ok((await snapshot(page)).journal.world.npcs.some((n) => n.id === "brann"));
    await editor.getByRole("button", { name: "Delete NPC" }).click();
    warning = page.getByRole("alertdialog", { name: "Delete Brann?" });
    await warning.getByRole("button", { name: "Delete NPC" }).click();
    await page.waitForFunction(async () => {
      const { economySnapshot } = await import("/src/lib/quire/economy.ts");
      return !(await economySnapshot()).journal?.world?.npcs.some((n) => n.id === "brann");
    });
    const after = await snapshot(page);
    const odile = after.purses.find((p) => p.id === "odile");
    assert.equal(odile.coins.gp * 100 + odile.coins.cp + odile.coins.sp * 10 + odile.coins.ep * 50 + odile.coins.pp * 1000, 2600);
    assert.equal(after.holdings.find((h) => h.name === "River lute").purseId, "odile");
    assert.ok(!after.purses.some((p) => p.id === "brann"));
    await npcCard(page, "Brann").first().waitFor({ state: "detached", timeout: 10000 });
    await page.screenshot({ path: `test-results/npc-lifecycle/deleted-${width}.png`, fullPage: true });
    assert.deepEqual(errors, [], `page errors at ${width}`);
    await context.close();
  }
  console.log("NPC lifecycle browser audit passed.");
} finally {
  await browser.close();
}
