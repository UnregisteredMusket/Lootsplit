// Character builder (step by step since 2026-12-26; phase 1 (owner, 2026-12-24: "a character builder similar in functionality to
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
import { buildMiraFighter, goToStep, next, pickMany, stat } from "./character-builder-steps.mjs";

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
  await buildMiraFighter(dialog, page);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${viewport.width}: no sideways scroll`);
  await page.screenshot({ path: `${out}/builder-${viewport.width}.png` });
  // Dexterity 14 and Alert at level 1: +2 and +2.
  await expect(stat(dialog, page, "Initiative")).toHaveText("+4");
  // Personal details on Review (owner, 2026-12-29): kept in the sheet's Personality & background
  // text, so Level up / Edit build shows them again and saves what is changed there.
  const details = dialog.getByRole("group", { name: "Personality & background", exact: true });
  await details.getByRole("textbox", { name: "Player name", exact: true }).fill("Sam");
  await details.getByRole("combobox", { name: "Alignment", exact: true }).selectOption("Lawful Good");
  await details.getByRole("textbox", { name: "Personality traits", exact: true }).fill("Counts everything twice.");
  await dialog.getByRole("button", { name: "Create character", exact: true }).click();
  await expect(dialog).toHaveCount(0, { timeout: 20000 });
  await expect(page.getByRole("heading", { name: "Mira Ashfall", exact: true })).toBeVisible({ timeout: 20000 });
  // The sheet rolls the initiative Review showed. (Until 2026-12-28 the builder wrote the whole
  // bonus where the sheet keeps what it adds to Dexterity, and this button read +6.)
  await expect(page.getByRole("button", { name: /^Initiative [+-]\d+$/ }).first()).toHaveText("Initiative +4");
  await page.screenshot({ path: `${out}/sheet-${viewport.width}.png` });
  // Phase 3: the 2014 rules (a Hill Dwarf's fixed bonuses) and the third-party books, named by book.
  if (viewport.width > 600) {
    await page.getByRole("button", { name: "Build a new character", exact: true }).click();
    const other = page.getByRole("dialog", { name: "Build a character" });
    await other.getByRole("radio", { name: "2014 rules (SRD 5.1)" }).check();
    await other.getByRole("checkbox", { name: /third-party books/ }).check();
    await next(other, "Species");
    await expect(other.getByRole("button", { name: "Choose Hill Dwarf" })).toHaveCount(0);
    await other.getByRole("button", { name: "Choose Dwarf", exact: true }).click();
    const hill = other.getByRole("listitem", { name: "Hill Dwarf", exact: true });
    await expect(hill).toContainText("Wisdom +1");
    await hill.getByRole("button", { name: "Choose Hill Dwarf" }).click();
    await expect(other.getByRole("complementary", { name: "Summary" })).toContainText("Hill Dwarf");
    await next(other, "Class and level");
    await other.getByRole("button", { name: "Choose Witch (Black Flag SRD)", exact: true }).click({ timeout: 20000 });
    await expect(other.getByRole("group", { name: "Starting class" })).toContainText("Hit die d8");
    await page.screenshot({ path: `${out}/sources-${viewport.width}.png` });
    await other.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(other).toHaveCount(0);
  }
  // Phase 2: Level up / Edit build on the built sheet — Fighter 4, Champion, +2 Strength.
  await page.getByRole("button", { name: "Level up / Edit build", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Edit build" });
  await expect(edit.getByRole("region", { name: "Class and level", exact: true })).toBeVisible({ timeout: 20000 });
  await edit.getByLabel("Levels", { exact: true }).fill("4");
  await edit.getByRole("button", { name: "Choose Champion", exact: true }).click();
  // Fighter 4 masters a fourth weapon.
  await goToStep(edit, "Options");
  await pickMany(edit, "Weapon Mastery: 4 kinds of weapon", [/^Flail/]);
  await goToStep(edit, "Improvements and feats");
  await edit.getByLabel("Fighter 4 first ability", { exact: true }).selectOption({ label: "Strength" });
  await goToStep(edit, "Review");
  const kept = edit.getByRole("group", { name: "Personality & background", exact: true });
  await expect(kept.getByRole("textbox", { name: "Player name", exact: true })).toHaveValue("Sam");
  await expect(kept.getByRole("combobox", { name: "Alignment", exact: true })).toHaveValue("Lawful Good");
  await expect(kept.getByRole("textbox", { name: "Personality traits", exact: true })).toHaveValue("Counts everything twice.");
  await kept.getByRole("combobox", { name: "Alignment", exact: true }).selectOption("Neutral Good");
  await kept.getByRole("textbox", { name: "Bonds", exact: true }).fill("My old unit.");
  await expect(edit.getByRole("list", { name: "Still to choose" })).toHaveCount(0);
  // 10 + 3 x 6 + Con 2 x 4.
  await expect(stat(edit, page, "HP")).toHaveText("36");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${viewport.width}: no sideways scroll in Edit build`);
  await page.screenshot({ path: `${out}/edit-${viewport.width}.png` });
  await edit.getByRole("button", { name: "Save build", exact: true }).click();
  await expect(edit).toHaveCount(0, { timeout: 20000 });
  await expect(page.getByText(/Fighter \(Champion\) 4/).first()).toBeVisible({ timeout: 20000 });
  // The save wrote the changed details into the sheet: the builder reads them from there.
  await page.getByRole("button", { name: "Level up / Edit build", exact: true }).click();
  const again = page.getByRole("dialog", { name: "Edit build" });
  await expect(again.getByRole("region", { name: "Class and level", exact: true })).toBeVisible({ timeout: 20000 });
  await goToStep(again, "Review");
  const saved = again.getByRole("group", { name: "Personality & background", exact: true });
  await expect(saved.getByRole("combobox", { name: "Alignment", exact: true })).toHaveValue("Neutral Good");
  await expect(saved.getByRole("textbox", { name: "Bonds", exact: true })).toHaveValue("My old unit.");
  await expect(saved.getByRole("textbox", { name: "Player name", exact: true })).toHaveValue("Sam");
  await again.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(again).toHaveCount(0);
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
