// Prepare a session (owner, 2026-12-08: generators, no AI) in a disposable device campaign: the DM
// fills all eight steps from the campaign, re-rolls one, edits one and saves the prep as a
// DM-only journal entry. 1280 and 390 px. Invented names only.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { openApplication, reloadApplication } from "./title-screen-navigation.mjs";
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
    await openApplication(page, origin + "/features/journal");
    await page.evaluate(async () => {
      const { applyCloudTable } = await import("/src/lib/quire/economy.ts");
      const { readJournal } = await import("/src/lib/quire/journal.ts");
      const coins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
      await applyCloudTable({
        purses: [
          { id: "hero", name: "Odile Marsh", kind: "character", coins },
          { id: "oda", name: "Oda Brand", kind: "character", control: "npc", nonParty: true, coins },
        ],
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
          world: { npcs: [{ id: "oda", name: "Oda Brand", description: "", locationId: "town", visible: true, barterAllowed: false, controllerPurseId: null }] },
        }),
      });
    });
    await reloadApplication(page, origin + "/features/journal");
    await page.getByRole("button", { name: /^Prepare a session/ }).click();
    const prep = page.getByRole("region", { name: "Prepare a session" });
    await prep.getByRole("button", { name: "Suggest every step" }).click();
    assert.match(await prep.getByLabel("Review the characters", { exact: true }).inputValue(), /Odile Marsh/);
    assert.equal((await prep.getByLabel("Define secrets and clues", { exact: true }).inputValue()).split("\n").length, 10);
    const before = await prep.getByLabel("Create a strong start", { exact: true }).inputValue();
    assert.ok(before.length > 10);
    await prep.getByRole("button", { name: "Suggest: Outline potential scenes" }).click();
    await prep.getByLabel("Choose relevant monsters", { exact: true }).fill("- Goblin ambush at the ford");
    await prep.getByLabel("Prep title").fill(`Prep for the ford ${width}`);
    await noOverflow(page, `prep ${width}`);
    await prep.getByRole("button", { name: "Save prep to the journal" }).click();
    await prep.getByText("Prep saved to the journal. Only you can read it.").waitFor();
    const entries = await page.evaluate(async () => {
      const { economySnapshot } = await import("/src/lib/quire/economy.ts");
      return JSON.parse(JSON.stringify((await economySnapshot()).journal.entries ?? []));
    });
    const entry = entries.find((e) => e.title === `Prep for the ford ${width}`);
    assert.equal(entry.visibility, "dm");
    assert.match(entry.text, /Choose relevant monsters\n- Goblin ambush at the ford/);
    assert.match(entry.text, /CC BY 4\.0/);
    assert.deepEqual(errors, [], `page errors at ${width}`);
    await context.close();
  }
  console.log("Session prep browser audit passed.");
} finally {
  await browser.close();
}
