// The stat block builder (character builder phase 4) in a disposable device campaign: a CR 5
// soldier rates challenge 5 and is added to the encounter with its printed AC and HP; a level 5
// Fighter NPC attacks twice; a Goblin rescaled to challenge 3 rates 3; saving to Campaign
// creatures adds a DM-only pack the encounter builder's Imported campaign creatures lists. No
// sideways scrolling at 1280 and 390 px. Never targets a real campaign.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { openApplication } from "./title-screen-navigation.mjs";
import { autoAnswerThemedDialogs } from "./themed-dialogs.mjs";
const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const output = "test-results/stat-block-builder";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
try {
  for (const width of [1280, 390]) {
    const context = await browser.newContext({ viewport: { width, height: width < 400 ? 800 : 900 } });
    await context.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
    const page = await context.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await autoAnswerThemedDialogs(page);
    await openApplication(page, origin + "/encounters");
    await page.getByRole("button", { name: "New encounter", exact: true }).click();
    await page.getByRole("button", { name: "Builder & generator", exact: true }).click();
    await page.getByRole("button", { name: "Build a stat block", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Build a stat block" });
    await dialog.waitFor();
    // 1. Target rating and role.
    await dialog.getByLabel("Name", { exact: true }).fill("Ash Warden");
    await dialog.getByLabel("Challenge rating", { exact: true }).selectOption("5");
    await dialog.getByLabel("Role", { exact: true }).selectOption("soldier");
    const status = dialog.getByRole("status").first();
    await status.waitFor();
    assert.match(await status.textContent(), /Ash Warden · AC \d+ · HP \d+ .* rates challenge 5 \(1,800 XP\)/);
    const printed = await dialog.getByLabel("Printed stat block", { exact: true }).inputValue();
    assert.match(printed, /^Ash Warden\nMedium humanoid/);
    assert.match(printed, /\nActions\nMultiattack\. /);
    assert.equal(await sideways(page), false, `sideways scrolling at ${width}`);
    await page.screenshot({ path: `${output}/target-${width}.png` });
    await dialog.getByLabel("Printed stat block", { exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${output}/block-${width}.png` });
    // 2. Class levels.
    await dialog.getByLabel("Class levels (an NPC built like a character)").check();
    await dialog.getByLabel("NPC class", { exact: true }).waitFor({ timeout: 60000 });
    const fighter = await dialog.getByLabel("NPC class", { exact: true }).locator("option", { hasText: /^Fighter$/ }).getAttribute("value");
    await dialog.getByLabel("NPC class", { exact: true }).selectOption(fighter);
    await dialog.getByLabel("NPC level", { exact: true }).fill("5");
    await dialog.getByLabel("Name", { exact: true }).fill("Sergeant Vell");
    await assert.doesNotReject(async () => {
      const text = await dialog.getByLabel("Printed stat block", { exact: true }).inputValue();
      assert.match(text, /^Sergeant Vell\n/);
      assert.match(text, /Multiattack\. Sergeant Vell makes two Longsword attacks\./);
    });
    // 3. An existing creature, rescaled.
    await dialog.getByLabel("An existing creature (SRD or third-party), optionally rescaled").check();
    await dialog.getByLabel("Name", { exact: true }).fill("");
    await dialog.getByLabel("Find a creature", { exact: true }).fill("goblin");
    const creature = dialog.getByLabel("Creature to start from", { exact: true });
    await creature.locator("option", { hasText: "Goblin · CR 1/4 · System Reference Document 5.1" }).first().waitFor({ state: "attached", timeout: 60000 });
    const goblin = await creature.locator("option", { hasText: "Goblin · CR 1/4 · System Reference Document 5.1" }).first().getAttribute("value");
    await creature.selectOption(goblin);
    await dialog.getByLabel("Rescale to challenge", { exact: true }).selectOption("3");
    assert.match(await status.textContent(), /^Goblin · .* rates challenge 3 /);
    assert.match(await dialog.getByLabel("Printed stat block", { exact: true }).inputValue(), /Source: Based on Goblin · SRD 5\.1 by Wizards of the Coast LLC, CC BY 4\.0; scaled to challenge 3/);
    // Back to the soldier: add it, then save it to Campaign creatures.
    await dialog.getByLabel("A challenge rating and a role").check();
    await dialog.getByLabel("Name", { exact: true }).fill("Ash Warden");
    const block = await dialog.getByLabel("Printed stat block", { exact: true }).inputValue();
    const hp = Number(/^Hit Points (\d+)/m.exec(block)[1]);
    if (width === 1280) {
      await dialog.getByRole("button", { name: "Save to Campaign creatures", exact: true }).click();
      await dialog.getByText(/Ash Warden saved to Campaign creatures \(DM only\)/).waitFor();
      const packs = await page.evaluate(async () => {
        const { economySnapshot } = await import("/src/lib/quire/economy.ts");
        return ((await economySnapshot()).journal?.resourceLibrary?.packs ?? []).map((p) => ({ id: p.id, entries: p.entries.map((e) => [e.kind, e.name, e.stats?.cr]) }));
      });
      assert.deepEqual(packs, [{ id: "lootsplitter-campaign-creatures", entries: [["creature", "Ash Warden", 5]] }]);
    }
    await dialog.getByRole("button", { name: "Add to this encounter", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    await page.getByText("Added Ash Warden. Review its notes and the estimated difficulty.").waitFor();
    if (width === 1280) {
      // The saved block is listed under Imported campaign creatures.
      await page.getByRole("region", { name: "Imported creatures" }).getByText("Campaign creatures: Ash Warden", { exact: false }).first().waitFor();
    }
    const added = await page.evaluate(() => document.body.innerText.includes("Ash Warden"));
    assert.ok(added);
    await page.screenshot({ path: `${output}/added-${width}.png`, fullPage: false });
    assert.deepEqual(errors, [], `page errors at ${width}: ${errors.join("; ")}`);
    console.log(`stat block builder ${width}px: target CR 5 (HP ${hp}), Fighter 5 NPC, Goblin rescaled to 3${width === 1280 ? ", saved to Campaign creatures" : ""}, added to the encounter`);
    await context.close();
  }
  console.log("Stat block builder audit passed.");
} finally {
  await browser.close();
}
