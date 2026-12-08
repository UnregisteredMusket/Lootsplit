// Dungeon generator (owner, 2026-12-08: built in, no AI) in a disposable device campaign: the DM
// generates a rooms-and-corridors dungeon and a cave, previews them, and saves one as a hidden
// map with a 5-ft grid and DM-only key markers; the map opens. 1280 and 390 px. Invented names.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { openApplication, reloadApplication } from "./title-screen-navigation.mjs";
import { openMapSettings } from "./map-workspace-browser.mjs";
const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
const noOverflow = async (page, label) =>
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${label}: sideways scroll`);

try {
  for (const width of [1280, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    await context.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
    const page = await context.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await openApplication(page, origin + "/maps");
    await page.evaluate(async () => {
      const { applyCloudTable } = await import("/src/lib/quire/economy.ts");
      const { readJournal } = await import("/src/lib/quire/journal.ts");
      await applyCloudTable({
        purses: [{ id: "hero", name: "Odile Marsh", kind: "character", coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } }],
        holdings: [], shops: [], stock: [], ledger: [], listings: [], loans: [], sheets: [], notes: [],
        journal: readJournal({
          sessions: [], requests: [], events: [],
          market: {
            currentLocationId: "town",
            locations: [
              { id: "vale", name: "Fernvale", kind: "region", parentId: null, description: "" },
              { id: "town", name: "Reedholm", kind: "town", parentId: "vale", description: "" },
            ],
          },
        }),
      });
    });
    await reloadApplication(page, origin + "/maps");
    await openMapSettings(page);
    await page.getByRole("button", { name: "Generate a dungeon", exact: true }).click();
    const panel = page.getByRole("region", { name: "Dungeon generator" });
    await panel.getByLabel("Dungeon kind").selectOption("caves");
    await panel.getByRole("button", { name: "Generate" }).click();
    const draft = panel.getByRole("region", { name: "Generated dungeon draft" });
    await draft.getByRole("img", { name: "Dungeon preview" }).waitFor();
    assert.match(await draft.getByRole("list", { name: "Dungeon key" }).innerText(), /Cave mouth/);
    await panel.getByLabel("Dungeon kind").selectOption("rooms");
    await panel.getByLabel("Dungeon rooms").fill("9");
    await panel.getByRole("button", { name: "Generate another" }).click();
    assert.match(await draft.getByRole("list", { name: "Dungeon key" }).innerText(), /Entrance/);
    await draft.getByLabel("Dungeon map name").fill(`Sunken Vault ${width}`);
    await noOverflow(page, `generator ${width}`);
    await draft.getByRole("button", { name: "Save as a map" }).click();
    await panel.waitFor({ state: "detached" });
    const maps = await page.evaluate(async () => {
      const { economySnapshot } = await import("/src/lib/quire/economy.ts");
      return JSON.parse(JSON.stringify((await economySnapshot()).journal.world.maps));
    });
    const map = maps.find((m) => m.name === `Sunken Vault ${width}`);
    assert.equal(map.type, "dungeon");
    assert.equal(map.visible, false);
    assert.equal(map.grid.feetPerTile, 5);
    assert.equal(map.grid.columns, 40);
    assert.ok(map.markers.length >= 4 && map.markers.every((m) => m.visibility === "dm"));
    assert.match(map.image, /^data:image\/(webp|png);base64,/);
    assert.ok(map.image.length <= 500000);
    assert.deepEqual(errors, [], `page errors at ${width}`);
    await context.close();
  }
  console.log("Dungeon generator browser audit passed.");
} finally {
  await browser.close();
}
