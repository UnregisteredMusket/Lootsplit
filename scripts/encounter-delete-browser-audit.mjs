// Encounters back to draft and deleted (owner, 2026-12-08: "Encounters can be saved to drafts or
// deleted") in a disposable device campaign. A started encounter goes Back to draft; a draft is
// deleted from its editor; two more are deleted with Select → Delete selected; an awarded
// encounter can't be selected. Every delete asks first. At 1280 and 390 px without sideways
// scrolling. Never targets a real campaign; every name is invented.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { openApplication, reloadApplication } from "./title-screen-navigation.mjs";
const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
await mkdir("test-results/encounter-delete", { recursive: true });

const encounters = (page) =>
  page.evaluate(async () => {
    const { localEncounterRequest } = await import("/src/lib/encounters/local.ts");
    return (await localEncounterRequest("encounters", {})).encounters.map((e) => [e.name, e.status]);
  });
const noOverflow = async (page, label) =>
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${label}: sideways scroll`);

try {
  for (const width of [1280, 390]) {
    const context = await browser.newContext({ viewport: { width, height: width < 400 ? 820 : 900 } });
    await context.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
    const page = await context.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await openApplication(page, origin + "/encounters");
    await page.evaluate(async () => {
      const { applyCloudTable } = await import("/src/lib/quire/economy.ts");
      const { readJournal } = await import("/src/lib/quire/journal.ts");
      const { localEncounterRequest } = await import("/src/lib/encounters/local.ts");
      const { blankEncounter, blankLoot } = await import("/src/lib/encounters/model.mjs");
      const coins = () => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
      await applyCloudTable({
        purses: [
          { id: "fund", name: "Party fund", kind: "party", coins: coins() },
          { id: "odile", name: "Odile Marsh", kind: "character", coins: coins() },
        ],
        holdings: [], shops: [], stock: [], ledger: [], listings: [], loans: [], sheets: [], notes: [],
        journal: readJournal({}),
      });
      const make = async (name) => {
        const { id } = await localEncounterRequest("encounters/create", { id: crypto.randomUUID() });
        const e = { ...blankEncounter(), name, loot: [{ ...blankLoot(), id: "l1", name: "Lantern", quantity: 1, unitCopper: 50, purseId: "odile" }] };
        await localEncounterRequest("encounters/save", { id, revision: 0, encounter: e });
        return id;
      };
      for (const name of ["Toll Bridge Brawl", "Mill Rats", "Canal Ghosts"]) await make(name);
      const started = await make("Ferry Ambush");
      await localEncounterRequest("encounters/start", { id: started, revision: 1 });
      const awarded = await make("Old Victory");
      await localEncounterRequest("encounters/conclude", { id: awarded, revision: 1 });
      await localEncounterRequest("encounters/award", { id: awarded, revision: 2 });
    });
    await reloadApplication(page, origin + "/encounters");
    const library = page.locator(".encounter-library");
    // The workspace opens the running encounter by itself.
    await page.getByRole("heading", { name: "Ferry Ambush" }).waitFor({ timeout: 60_000 });

    // A started encounter goes back to draft.
    // On a phone the less-used actions sit behind More actions.
    {
      const more = page.getByRole("button", { name: "More actions", exact: true });
      if ((await more.isVisible()) && (await more.getAttribute("aria-expanded")) !== "true") await more.click();
    }
    await page.getByRole("button", { name: "Back to draft", exact: true }).click();
    await page.getByRole("alertdialog", { name: "Back to draft?" }).getByRole("button", { name: "Back to draft" }).click();
    await page.getByRole("button", { name: "Start encounter", exact: true }).waitFor();
    assert.deepEqual((await encounters(page)).find((e) => e[0] === "Ferry Ambush"), ["Ferry Ambush", "draft"]);

    // Deleted from its editor.
    // On a phone the less-used actions sit behind More actions.
    {
      const more = page.getByRole("button", { name: "More actions", exact: true });
      if ((await more.isVisible()) && (await more.getAttribute("aria-expanded")) !== "true") await more.click();
    }
    await page.getByRole("button", { name: "Delete encounter", exact: true }).click();
    await page.getByRole("alertdialog", { name: "Delete Ferry Ambush?" }).getByRole("button", { name: "Delete encounter" }).click();
    await page.getByText("Encounter deleted.").first().waitFor();
    assert.equal((await encounters(page)).some((e) => e[0] === "Ferry Ambush"), false);

    // Two by selecting them; the awarded one can't be chosen.
    await library.getByRole("button", { name: "Select", exact: true }).click();
    assert.equal(await page.getByLabel("Select Old Victory").isDisabled(), true);
    await page.getByLabel("Select Mill Rats").check();
    await page.getByLabel("Select Canal Ghosts").check();
    await noOverflow(page, `select ${width}`);
    await page.screenshot({ path: `test-results/encounter-delete/select-${width}.png`, fullPage: true });
    await library.getByRole("button", { name: "Delete selected (2)" }).click();
    await page.getByRole("alertdialog", { name: "Delete 2 encounters?" }).getByRole("button", { name: "Delete 2 encounters" }).click();
    await page.getByText("2 encounters deleted.").first().waitFor();
    assert.deepEqual((await encounters(page)).map((e) => e[0]).sort(), ["Old Victory", "Toll Bridge Brawl"]);

    // The awarded encounter has no Delete in its editor.
    await library.getByRole("button", { name: /Old Victory/ }).click();
    await page.getByRole("heading", { name: "Old Victory" }).waitFor();
    {
      const more = page.getByRole("button", { name: "More actions", exact: true });
      if ((await more.isVisible()) && (await more.getAttribute("aria-expanded")) !== "true") await more.click();
    }
    await page.getByText("Export draft").first().waitFor();
    assert.equal(await page.getByRole("button", { name: "Delete encounter", exact: true }).count(), 0);
    assert.deepEqual(errors, [], `page errors at ${width}`);
    await context.close();
  }
  console.log("Encounter delete browser audit passed.");
} finally {
  await browser.close();
}
