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
import { openApplication, reloadApplication } from "./title-screen-navigation.mjs";
import { buildMiraFighter, goToStep, next, pickMany, stat } from "./character-builder-steps.mjs";

const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const out = (process.env.AUDIT_RESULTS_DIR || "test-results") + "/character-builder";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
const errors = [];

/**
 * The campaign's own record of a character, read from the device campaign's database: its coins,
 * its items and the sheet the campaign keeps (the specification's "campaign record", X12).
 */
const campaignRecord = (page, name) =>
  page.evaluate(async (name) => {
    const open = (db) => new Promise((res, rej) => { const r = indexedDB.open(db); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const all = (db, store) => new Promise((res, rej) => { const r = db.transaction(store).objectStore(store).getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const db = await open("quire");
    try {
      const purses = (await all(db, "purses")).filter((p) => p.kind === "character" && p.name === name);
      if (purses.length !== 1) return { found: purses.length };
      const [purse] = purses;
      const items = (await all(db, "holdings")).filter((h) => h.purseId === purse.id).map((h) => `${h.quantity} × ${h.name}`).sort();
      return { found: 1, coins: purse.coins, items, ac: purse.sheet.ac, maxHp: purse.sheet.maxHp, level: purse.sheet.level, initiative: purse.sheet.initiative, dex: purse.sheet.scores.dex };
    } finally {
      db.close();
    }
  }, name);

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
  // What Review says she carries: "Equipment: Chain Mail, …, 8 × Javelins, … · coins 18 gp".
  const [gear, purseLine] = (await dialog.getByText(/^Equipment:/).first().innerText()).replace(/^Equipment:\s*/, "").split(" · coins ");
  const reviewItems = gear.split(", ").map((item) => (/^\d+ × /.test(item) ? item : `1 × ${item}`)).sort();
  assert.equal(purseLine.trim(), "18 gp");
  // A second window on the same campaign: the Party page, as a shared display would have it.
  // While she is only being built she is in no campaign: not in its records, not on that page.
  const display = await context.newPage();
  display.on("pageerror", (e) => errors.push(e.message));
  await openApplication(display, origin + "/party");
  await expect(display.getByRole("heading", { name: "Party", exact: true })).toBeVisible({ timeout: 30000 });
  await expect(display.getByRole("heading", { name: "Mira Ashfall", exact: true })).toHaveCount(0);
  assert.deepEqual(await campaignRecord(page, "Mira Ashfall"), { found: 0 }, "a character being built is in no campaign");
  // Personal details on Review (owner, 2026-12-29): kept in the sheet's Personality & background
  // text, so Level up / Edit build shows them again and saves what is changed there.
  const details = dialog.getByRole("group", { name: "Personality & background", exact: true });
  await details.getByRole("textbox", { name: "Player name", exact: true }).fill("Sam");
  await details.getByRole("combobox", { name: "Alignment", exact: true }).selectOption("Lawful Good");
  await details.getByRole("textbox", { name: "Personality traits", exact: true }).fill("Counts everything twice.");
  await dialog.getByRole("button", { name: "Create character", exact: true }).click();
  await expect(dialog).toHaveCount(0, { timeout: 20000 });
  await expect(page.getByRole("heading", { name: "Mira Ashfall", exact: true })).toBeVisible({ timeout: 20000 });
  // Created by the DM's seat, she is in the campaign once, with what Review showed and no more:
  // her starting coins and each item once (the campaign's record against Review).
  const created = await campaignRecord(page, "Mira Ashfall");
  assert.deepEqual(created.coins, { cp: 0, sp: 0, ep: 0, gp: 18, pp: 0 }, "her starting coins, once");
  assert.deepEqual(created.items, reviewItems, "each item Review listed, once");
  assert.deepEqual([created.ac, created.maxHp, created.level], [16, 12, 1], "the campaign's sheet has Review's Armor Class and hit points");
  assert.equal(Math.floor((created.dex - 10) / 2) + created.initiative, 4, "and Review's initiative");
  await reloadApplication(display, { waitUntil: "domcontentloaded" });
  await expect(display.getByRole("heading", { name: "Mira Ashfall", exact: true })).toHaveCount(1, { timeout: 30000 });
  // The sheet rolls the initiative Review showed. (Until 2026-12-28 the builder wrote the total
  // where the sheet keeps what is added to Dexterity, and this button read +6.)
  await expect(page.getByRole("button", { name: /^Initiative [+-]\d+$/ }).first()).toHaveText("Initiative +4");
  await page.screenshot({ path: `${out}/sheet-${viewport.width}.png` });
  // Phase 3: the 2014 rules (a Hill Dwarf's fixed bonuses) and the third-party books, named by book.
  if (viewport.width > 600) {
    await page.getByRole("button", { name: "Build a new character", exact: true }).click();
    const other = page.getByRole("dialog", { name: "Build a character" });
    await other.getByRole("radio", { name: "2014 rules (SRD 5.1)" }).check();
    await other.getByRole("checkbox", { name: /third-party books/ }).check();
    await goToStep(other, "Species");
    await expect(other.getByRole("button", { name: "Choose Hill Dwarf" })).toHaveCount(0);
    await other.getByRole("button", { name: "Choose Dwarf", exact: true }).click();
    const hill = other.getByRole("listitem", { name: "Hill Dwarf", exact: true });
    await expect(hill).toContainText("Wisdom +1");
    await hill.getByRole("button", { name: "Choose Hill Dwarf" }).click();
    await expect(other.getByRole("complementary", { name: "Summary" })).toContainText("Hill Dwarf");
    await goToStep(other, "Class and level");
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
  const onSheet = edit.getByRole("group", { name: "Personality & background", exact: true });
  await expect(onSheet.getByRole("textbox", { name: "Player name", exact: true })).toHaveValue("Sam");
  await expect(onSheet.getByRole("combobox", { name: "Alignment", exact: true })).toHaveValue("Lawful Good");
  await expect(onSheet.getByRole("textbox", { name: "Personality traits", exact: true })).toHaveValue("Counts everything twice.");
  await onSheet.getByRole("combobox", { name: "Alignment", exact: true }).selectOption("Neutral Good");
  await onSheet.getByRole("textbox", { name: "Bonds", exact: true }).fill("My old unit.");
  await expect(edit.getByRole("list", { name: "Still to choose" })).toHaveCount(0);
  // 10 + 3 x 6 + Con 2 x 4.
  await expect(stat(edit, page, "HP")).toHaveText("36");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${viewport.width}: no sideways scroll in Edit build`);
  await page.screenshot({ path: `${out}/edit-${viewport.width}.png` });
  await edit.getByRole("button", { name: "Save build", exact: true }).click();
  await expect(edit).toHaveCount(0, { timeout: 20000 });
  await expect(page.getByText(/Fighter \(Champion\) 4/).first()).toBeVisible({ timeout: 20000 });
  // The level-up changed her sheet in the campaign and nothing she owns.
  const levelled = await campaignRecord(page, "Mira Ashfall");
  assert.deepEqual([levelled.level, levelled.maxHp], [4, 36], "the campaign's sheet is level 4 with Review's hit points");
  assert.deepEqual([levelled.coins, levelled.items], [created.coins, created.items], "a level-up spends nothing and adds no items");
  // The save wrote the changed details into the sheet: the builder reads them from there.
  await page.getByRole("button", { name: "Level up / Edit build", exact: true }).click();
  const reopened = page.getByRole("dialog", { name: "Edit build" });
  await expect(reopened.getByRole("region", { name: "Class and level", exact: true })).toBeVisible({ timeout: 20000 });
  await goToStep(reopened, "Review");
  const savedDetails = reopened.getByRole("group", { name: "Personality & background", exact: true });
  await expect(savedDetails.getByRole("combobox", { name: "Alignment", exact: true })).toHaveValue("Neutral Good");
  await expect(savedDetails.getByRole("textbox", { name: "Bonds", exact: true })).toHaveValue("My old unit.");
  await expect(savedDetails.getByRole("textbox", { name: "Player name", exact: true })).toHaveValue("Sam");
  await reopened.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(reopened).toHaveCount(0);
  // Phase 4 (review, 2026-12-28): the DM's seat built her into the campaign, so the save approved
  // her; a broken rule is a Rules conflict until the DM records an exception, which is kept with
  // its reason and never reads as Rules checked.
  if (viewport.width > 600) {
    await page.getByRole("button", { name: "Level up / Edit build", exact: true }).click();
    const again = page.getByRole("dialog", { name: "Edit build" });
    await expect(again.getByRole("region", { name: "Class and level", exact: true })).toBeVisible({ timeout: 20000 });
    await goToStep(again, "Review");
    const status = again.locator(".cb-status").first();
    await expect(status).toContainText("Rules checked");
    await expect(status).toContainText("Campaign approved by the DM");
    // Point buy: 15, 15, 15, 8, 8, 8 costs the whole 27; a fourth score at 9 is one point over.
    await goToStep(again, "Ability scores");
    await again.getByRole("radio", { name: "Point buy (27)", exact: true }).check();
    for (const [ability, score] of [["Strength", 15], ["Dexterity", 15], ["Constitution", 15], ["Intelligence", 8], ["Wisdom", 8], ["Charisma", 8]]) await again.getByLabel(`${ability} score`, { exact: true }).fill(String(score));
    await goToStep(again, "Review");
    await expect(status).toContainText("Rules checked");
    await goToStep(again, "Ability scores");
    await again.getByLabel("Intelligence score", { exact: true }).fill("9");
    await goToStep(again, "Review");
    await expect(status).toContainText("Rules conflict");
    const conflict = again.getByRole("list", { name: "Check these" }).getByRole("listitem").filter({ hasText: "Point buy: 28 of 27 points spent." });
    await expect(conflict).toContainText("Point buy spends 27 points on scores from 8 to 15.");
    await conflict.getByRole("button", { name: "Allow as a DM exception", exact: true }).click();
    await expect(conflict.getByRole("button", { name: "Record the exception", exact: true })).toBeDisabled();
    await conflict.getByLabel("Reason (kept with the character)").fill("Audit table: one extra point is allowed.");
    await conflict.getByRole("button", { name: "Record the exception", exact: true }).click();
    await expect(status).toContainText("DM exception");
    await expect(conflict).toContainText("DM exception by the DM");
    await expect(conflict).toContainText("Audit table: one extra point is allowed.");
    await page.screenshot({ path: `${out}/exception-${viewport.width}.png` });
    await again.getByRole("button", { name: "Save build", exact: true }).click();
    await expect(again).toHaveCount(0, { timeout: 20000 });
    // Reopened, the exception and its reason are still there; withdrawing it brings the conflict back.
    await page.getByRole("button", { name: "Level up / Edit build", exact: true }).click();
    const third = page.getByRole("dialog", { name: "Edit build" });
    await expect(third.getByRole("region", { name: "Class and level", exact: true })).toBeVisible({ timeout: 20000 });
    await goToStep(third, "Review");
    await expect(third.locator(".cb-status").first()).toContainText("DM exception");
    const kept = third.getByRole("list", { name: "Check these" }).getByRole("listitem").filter({ hasText: "Point buy: 28 of 27 points spent." });
    await expect(kept).toContainText("Audit table: one extra point is allowed.");
    await kept.getByRole("button", { name: "Withdraw", exact: true }).click();
    await expect(third.locator(".cb-status").first()).toContainText("Rules conflict");
    await third.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(third).toHaveCount(0);
    // The same build saved again, as a retry would: her coins and items are as they were, and
    // the second window still has her once.
    await page.getByRole("button", { name: "Level up / Edit build", exact: true }).click();
    const repeat = page.getByRole("dialog", { name: "Edit build" });
    await expect(repeat.getByRole("region", { name: "Class and level", exact: true })).toBeVisible({ timeout: 20000 });
    await goToStep(repeat, "Review");
    await repeat.getByRole("button", { name: "Save build", exact: true }).click();
    await expect(repeat).toHaveCount(0, { timeout: 20000 });
    const again2 = await campaignRecord(page, "Mira Ashfall");
    assert.deepEqual([again2.coins, again2.items], [created.coins, created.items], "saving again spends nothing and doubles nothing");
    await reloadApplication(display, { waitUntil: "domcontentloaded" });
    await expect(display.getByRole("heading", { name: "Mira Ashfall", exact: true })).toHaveCount(1, { timeout: 30000 });
    // A refused save (review: "Reject a save in a test account. The draft must stay visible and
    // editable"). A character the free builder page saved to this disposable account is opened in
    // Characters; the account answers one save as it does when another device saved first; the
    // builder stays open on its step with the reason and the edit, and the next save, answered,
    // goes through once.
    await page.goto(origin + "/character-builder", { waitUntil: "domcontentloaded" });
    const host = page.locator(".ls-builder-host");
    await expect(host.getByRole("region", { name: "Start", exact: true })).toBeVisible({ timeout: 60000 });
    await host.getByRole("radio", { name: "Quick character", exact: true }).check();
    await host.getByRole("combobox", { name: "Quick character level" }).selectOption("3");
    await host.getByRole("combobox", { name: "Quick character class" }).selectOption({ label: "Wizard" });
    await host.getByRole("button", { name: "Make a quick character", exact: true }).click();
    await expect(host.getByRole("region", { name: "Review", exact: true })).toBeVisible();
    await host.getByLabel("Character name", { exact: true }).fill("Refusal Example");
    await host.getByRole("button", { name: /^Finish character/ }).click();
    const card = page.getByRole("article", { name: "Refusal Example" });
    await card.getByRole("button", { name: "Save to my account", exact: true }).click();
    await expect(card).toContainText("Saved to your account", { timeout: 20000 });
    await openApplication(page, origin + "/characters");
    const library = page.locator("details").filter({ has: page.locator("summary", { hasText: "My characters" }) });
    if (!(await library.evaluate((d) => d.open))) await library.locator("summary").click();
    const list = page.getByRole("combobox", { name: "Choose character" });
    await expect(list.locator("option", { hasText: "Refusal Example" })).toHaveCount(1, { timeout: 20000 });
    await list.selectOption({ label: "Refusal Example" });
    await expect(page.getByRole("heading", { name: "Refusal Example", exact: true })).toBeVisible({ timeout: 20000 });
    await page.getByRole("button", { name: "Level up / Edit build", exact: true }).click();
    const edit = page.getByRole("dialog", { name: "Edit build" });
    await expect(edit.getByRole("region", { name: "Class and level", exact: true })).toBeVisible({ timeout: 20000 });
    await goToStep(edit, "Review");
    // Her own player is not the DM of a campaign she is in: no exception control, no approval.
    await expect(edit.locator(".cb-status").first()).not.toContainText("Campaign approved");
    await edit.getByLabel("Character name", { exact: true }).fill("Refusal Example II");
    let refusals = 0;
    await page.route("**/api/account/sheets/save", (route) => {
      refusals += 1;
      return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "This character changed on another device. Export your draft before reloading." }) });
    }, { times: 1 });
    await edit.getByRole("button", { name: "Save build", exact: true }).click();
    await expect(edit.getByRole("alert")).toContainText("Not saved. This character changed on another device.");
    // The reason is on screen, above the buttons it is about (it used to sit under the pinned row).
    await expect(edit.getByRole("alert")).toBeInViewport({ ratio: 1 });
    const [said, row] = await Promise.all([edit.getByRole("alert").boundingBox(), edit.getByRole("button", { name: "Save build", exact: true }).boundingBox()]);
    assert.ok(said.y + said.height <= row.y + 1, "the reason sits above the Save build button");
    assert.equal(refusals, 1);
    await expect(edit.getByRole("region", { name: "Review", exact: true })).toBeVisible();
    await expect(edit.getByLabel("Character name", { exact: true })).toHaveValue("Refusal Example II");
    await page.screenshot({ path: `${out}/refused-${viewport.width}.png` });
    await edit.getByRole("button", { name: "Save build", exact: true }).click();
    await expect(edit).toHaveCount(0, { timeout: 20000 });
    await expect(page.getByRole("heading", { name: "Refusal Example II", exact: true })).toBeVisible({ timeout: 20000 });
    await expect(list.locator("option", { hasText: "Refusal Example" })).toHaveCount(1);
    // The app's importer and a PDF sheet typed on by hand: the edits are listed, the character
    // as it was saved is what opens first, either version can be reviewed, and nothing is
    // imported until the player says so.
    await page.getByRole("button", { name: "Sheet tools", exact: true }).click();
    const tools = page.getByRole("dialog", { name: "Sheet tools" });
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 90000 }), tools.getByRole("button", { name: "Download PDF sheet", exact: true }).click()]);
    const { readFile } = await import("node:fs/promises");
    const { PDFDocument } = await import("pdf-lib");
    const doc = await PDFDocument.load(await readFile(await download.path()));
    const form = doc.getForm();
    form.getTextField("CharacterName").setText("Typed Over");
    form.getTextField("CharacterName 2").setText("Typed Over");
    form.getTextField("Equipment").setText("A borrowed mule");
    const typed = Buffer.from(await doc.save());
    await page.keyboard.press("Escape");
    await expect(tools).toHaveCount(0);
    await page.getByLabel("Import a new character", { exact: true }).setInputFiles({ name: "typed.pdf", mimeType: "application/pdf", buffer: typed });
    const reviewing = page.getByRole("dialog", { name: "Review imported character" });
    const choice = reviewing.getByRole("group", { name: "This PDF was changed by hand" });
    await expect(choice.getByRole("list", { name: "Changes typed onto the PDF" })).toContainText("Character name: Refusal Example II → Typed Over", { timeout: 30000 });
    await expect(choice).toContainText("can't be read back; the saved value is kept");
    await expect(choice.getByRole("radio", { name: "Open as it was saved" })).toBeChecked();
    await expect(reviewing.getByRole("heading", { name: "Refusal Example II", exact: true })).toBeVisible();
    await choice.getByRole("radio", { name: "Open with the edits" }).check();
    await expect(reviewing.getByRole("heading", { name: "Typed Over", exact: true })).toBeVisible({ timeout: 20000 });
    await choice.getByRole("radio", { name: "Open as it was saved" }).check();
    await expect(reviewing.getByRole("heading", { name: "Refusal Example II", exact: true })).toBeVisible({ timeout: 20000 });
    await page.screenshot({ path: `${out}/importer-edited-pdf-${viewport.width}.png` });
    // Closed without "Use reviewed character": no character was made from either version.
    await page.keyboard.press("Escape");
    await expect(reviewing).toHaveCount(0);
    assert.deepEqual(await campaignRecord(page, "Typed Over"), { found: 0 });
    await expect(list.locator("option", { hasText: "Typed Over" })).toHaveCount(0);
  }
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
