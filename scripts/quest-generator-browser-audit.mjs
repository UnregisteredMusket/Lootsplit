// Quest generator (owner, 2026-12-08: no AI) in a disposable device campaign: the DM generates a
// quest given by a chosen NPC, leading to a chosen place, and saves it as a draft only the DM sees;
// it opens in the editor. The Open5e foe lookup may or may not be reachable; either answer shows.
// 1280 and 390 px. Invented names only.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { openApplication, reloadApplication } from "./title-screen-navigation.mjs";
import { chooseOption } from "./search-select-browser.mjs";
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
    await openApplication(page, origin + "/features/quests");
    await page.evaluate(async () => {
      const { applyCloudTable } = await import("/src/lib/quire/economy.ts");
      const { readJournal } = await import("/src/lib/quire/journal.ts");
      const coins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
      const npc = (id, name) => ({ id, name, description: "", locationId: "town", visible: true, barterAllowed: false, controllerPurseId: null });
      await applyCloudTable({
        purses: [
          { id: "hero", name: "Odile Marsh", kind: "character", coins },
          { id: "oda", name: "Oda Brand", kind: "character", control: "npc", nonParty: true, coins },
          { id: "brann", name: "Brann Reed", kind: "character", control: "npc", nonParty: true, coins },
        ],
        holdings: [], shops: [], stock: [], ledger: [], listings: [], loans: [], sheets: [], notes: [],
        journal: readJournal({
          sessions: [], requests: [], events: [],
          market: {
            currentLocationId: "town",
            locations: [
              { id: "vale", name: "Fernvale", kind: "region", parentId: null, description: "" },
              { id: "town", name: "Reedholm", kind: "town", parentId: "vale", description: "" },
              { id: "caves", name: "Weeping Caves", kind: "area", parentId: "town", description: "" },
            ],
          },
          world: { npcs: [npc("oda", "Oda Brand"), npc("brann", "Brann Reed")] },
        }),
      });
    });
    await reloadApplication(page, origin + "/features/quests");
    await page.getByRole("button", { name: "Generate a quest" }).click();
    const panel = page.getByRole("region", { name: "Quest generator" });
    await chooseOption(panel.getByLabel("Generated quest giver", { exact: true }), "oda");
    await chooseOption(panel.getByLabel("Generated quest place", { exact: true }), "caves");
    await panel.getByLabel("Party level").selectOption("2");
    await panel.getByRole("button", { name: "Generate a quest" }).click();
    const draft = panel.getByRole("region", { name: "Generated quest draft" });
    await draft.getByText("given by Oda Brand", { exact: false }).waitFor();
    // The bundled SRD copy answers (owner, 2026-12-17): always found, no outside service.
    await draft.getByText(/found on Open5e/).waitFor({ timeout: 20000 });
    const title = await draft.getByRole("heading").innerText();
    await noOverflow(page, `generator ${width}`);
    await draft.getByRole("button", { name: "Save as a draft" }).click();
    await page.getByRole("article", { name: `Edit ${title}` }).waitFor();
    const saved = await page.evaluate(async () => {
      const { economySnapshot } = await import("/src/lib/quire/economy.ts");
      return JSON.parse(JSON.stringify((await economySnapshot()).journal.quests.quests));
    });
    const quest = saved.find((q) => q.title === title);
    assert.equal(quest.audience.kind, "none");
    assert.equal(quest.giverNpcId, "oda");
    assert.deepEqual(quest.locationIds, ["caves"]);
    assert.equal(quest.category, "Generated");
    assert.match(quest.dmNotes, /Motivation: /);
    assert.deepEqual(errors, [], `page errors at ${width}`);
    await context.close();
  }
  console.log("Quest generator browser audit passed.");
} finally {
  await browser.close();
}
