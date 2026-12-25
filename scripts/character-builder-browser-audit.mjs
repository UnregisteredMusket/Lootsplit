// Character builder phase 1 (owner, 2026-12-24: "a character builder similar in functionality to
// DND beyond with full integration with open5e"): in a disposable device campaign the DM opens
// Characters › Build a new character, builds a level 1 Human Soldier Fighter from the bundled
// SRD 5.2 rows (standard array, +2 Str / +1 Con, Perception and Survival, chain mail), sees the
// review numbers, and creates the character; the sheet opens with them. A phone fits it with no
// sideways scroll. Then Level up / Edit build takes her to Fighter 4 (Champion, +2 Strength) and
// the sheet shows it. Never touches a real campaign.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { expect } from "playwright/test";
import { openApplication } from "./title-screen-navigation.mjs";

const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const out = (process.env.AUDIT_RESULTS_DIR || "test-results") + "/character-builder";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
const errors = [];

async function build(viewport) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await openApplication(page, origin + "/characters");
  await page.getByRole("button", { name: "Build a new character", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Build a character" });
  await expect(dialog.getByRole("region", { name: "Species" })).toBeVisible({ timeout: 20000 });
  await dialog.getByLabel("Character name", { exact: true }).fill("Mira Ashfall");
  await dialog.getByRole("combobox", { name: "Species", exact: true }).selectOption({ label: "Human" });
  await dialog.getByRole("combobox", { name: "Class", exact: true }).selectOption({ label: "Fighter" });
  await dialog.getByRole("combobox", { name: "Background", exact: true }).selectOption({ label: "Soldier" });
  // Standard array: Str 15, Dex 14, Con 13, Int 8, Wis 12, Cha 10.
  for (const [ability, value] of [["Strength", 15], ["Dexterity", 14], ["Constitution", 13], ["Intelligence", 8], ["Wisdom", 12], ["Charisma", 10]])
    await dialog.getByLabel(`${ability} score`, { exact: true }).selectOption(String(value));
  const bonuses = dialog.getByRole("group", { name: /Ability bonuses/ });
  await bonuses.getByLabel("+2 to", { exact: true }).selectOption({ label: "Strength" });
  await bonuses.getByLabel("+1 to", { exact: true }).selectOption({ label: "Constitution" });
  await dialog.getByRole("checkbox", { name: "Perception", exact: true }).check();
  await dialog.getByRole("checkbox", { name: "Survival", exact: true }).check();
  await dialog.getByRole("radio", { name: /^Fighter A: Chain Mail/ }).check();
  const review = dialog.getByRole("region", { name: "Review" });
  await expect(review.getByRole("list", { name: "Still to choose" })).toHaveCount(0);
  const stat = (name) => review.locator("dl > div").filter({ has: page.getByText(name, { exact: true }) }).locator("dd");
  await expect(stat("AC")).toHaveText("16");
  await expect(stat("HP")).toHaveText("12");
  await expect(stat("Passive Perception")).toHaveText("13");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${viewport.width}: no sideways scroll`);
  await page.screenshot({ path: `${out}/builder-${viewport.width}.png` });
  await dialog.getByRole("button", { name: "Create character", exact: true }).click();
  await expect(dialog).toHaveCount(0, { timeout: 20000 });
  await expect(page.getByRole("heading", { name: "Mira Ashfall", exact: true })).toBeVisible({ timeout: 20000 });
  await page.screenshot({ path: `${out}/sheet-${viewport.width}.png` });
  // Phase 3: the 2014 rules (a Hill Dwarf's fixed bonuses) and the third-party books, named by book.
  if (viewport.width > 600) {
    await page.getByRole("button", { name: "Build a new character", exact: true }).click();
    const other = page.getByRole("dialog", { name: "Build a character" });
    await other.getByRole("radio", { name: "2014 rules (SRD 5.1)" }).check();
    await expect(other.getByRole("combobox", { name: "Species", exact: true }).locator("option", { hasText: "Hill Dwarf" })).toHaveCount(0);
    await other.getByRole("combobox", { name: "Species", exact: true }).selectOption({ label: "Dwarf" });
    await other.getByRole("combobox", { name: "Lineage or subrace" }).selectOption({ label: "Hill Dwarf" });
    await expect(other.getByRole("region", { name: "Species" })).toContainText("Constitution +2, Wisdom +1");
    await other.getByRole("checkbox", { name: /third-party books/ }).check();
    await expect(other.getByRole("combobox", { name: "Class", exact: true }).locator("option", { hasText: "Witch (Black Flag SRD)" })).toHaveCount(1, { timeout: 20000 });
    await other.getByRole("combobox", { name: "Class", exact: true }).selectOption({ label: "Witch (Black Flag SRD)" });
    await expect(other.getByRole("region", { name: "Classes" })).toContainText("Hit die d8");
    await page.screenshot({ path: `${out}/sources-${viewport.width}.png` });
    await other.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(other).toHaveCount(0);
  }
  // Phase 2: Level up / Edit build on the built sheet — Fighter 4, Champion, +2 Strength.
  await page.getByRole("button", { name: "Level up / Edit build", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Edit build" });
  await expect(edit.getByRole("region", { name: "Classes" })).toBeVisible({ timeout: 20000 });
  await edit.getByLabel("Levels", { exact: true }).fill("4");
  await edit.getByRole("combobox", { name: "Fighter subclass", exact: true }).selectOption({ label: "Champion" });
  await edit.getByLabel("Fighter 4 first ability", { exact: true }).selectOption({ label: "Strength" });
  const review2 = edit.getByRole("region", { name: "Review" });
  await expect(review2.getByRole("list", { name: "Still to choose" })).toHaveCount(0);
  // 10 + 3 x 6 + Con 2 x 4.
  await expect(review2.locator("dl > div").filter({ has: page.getByText("HP", { exact: true }) }).locator("dd")).toHaveText("36");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${viewport.width}: no sideways scroll in Edit build`);
  await page.screenshot({ path: `${out}/edit-${viewport.width}.png` });
  await edit.getByRole("button", { name: "Save build", exact: true }).click();
  await expect(edit).toHaveCount(0, { timeout: 20000 });
  await expect(page.getByText(/Fighter \(Champion\) 4/).first()).toBeVisible({ timeout: 20000 });
  await context.close();
}

try {
  await build({ width: 1280, height: 900 });
  await build({ width: 390, height: 844 });
  assert.deepEqual(errors, []);
  console.log("character-builder: passed");
} finally {
  await browser.close();
}
