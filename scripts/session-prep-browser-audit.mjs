// Prepare a session (owner, 2026-12-08: generators, no AI) in a disposable device campaign: the DM
// fills all eight steps from the campaign, re-rolls one, edits one and saves the prep as a
// DM-only journal entry. 1280 and 390 px. Invented names only.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { openApplication, reloadApplication } from "./title-screen-navigation.mjs";
import { answerThemedDialog } from "./themed-dialogs.mjs";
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
    // Suggest every step fills only the steps left empty: an answer the DM wrote stays, and with
    // all eight written it asks before replacing them (desktop review S03).
    const start = prep.getByLabel("Create a strong start", { exact: true });
    const monsters = prep.getByLabel("Choose relevant monsters", { exact: true });
    await start.fill("My own opening at the ford");
    await monsters.fill("");
    await prep.getByRole("button", { name: "Suggest every step" }).click();
    assert.equal(await start.inputValue(), "My own opening at the ford");
    assert.ok((await monsters.inputValue()).length > 0, `${width}: the empty step was filled`);
    await prep.getByRole("button", { name: "Suggest every step" }).click();
    assert.match(await answerThemedDialog(page, { accept: false }), /Replace all eight answers\?/);
    assert.equal(await start.inputValue(), "My own opening at the ford");
    // A journal entry holds 12,000 characters and a step 3,000. A prep that is over is refused
    // whole, never cut short (desktop review S02); shortened again, it saves below.
    const long = ["Outline potential scenes", "Define secrets and clues", "Develop fantastic locations", "Outline important NPCs", "Select magic item rewards"];
    const written = [];
    for (const label of long) {
      const box = prep.getByLabel(label, { exact: true });
      written.push(await box.inputValue());
      await box.fill("x".repeat(3000));
    }
    assert.match(await prep.getByTestId("prep-length").innerText(), /^1\d,\d{3} of 12,000 characters, step titles and the closing line included\.$/);
    await prep.getByRole("button", { name: "Save prep to the journal" }).click();
    assert.match(await prep.getByRole("alert").innerText(), /^[\d,]+ characters over the journal's limit of 12,000\. Nothing was saved\. Shorten an answer, then save\.$/);
    const kept = await page.evaluate(async () => {
      const { economySnapshot } = await import("/src/lib/quire/economy.ts");
      return ((await economySnapshot()).journal.entries ?? []).length;
    });
    assert.equal(kept, 0, `${width}: nothing was saved while over the limit`);
    for (const [i, label] of long.entries()) await prep.getByLabel(label, { exact: true }).fill(written[i]);
    assert.equal(await prep.getByRole("alert").count(), 0);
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
