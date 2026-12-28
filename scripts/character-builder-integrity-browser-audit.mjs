// The builder's promises about drafts, changes and saves (review, 2026-12-28), walked in a
// browser on the free builder page with a made-up account answered by this script (no real
// account, campaign or production data is touched):
//  1. A draft survives a reload and resumes at its step; a second character keeps the first.
//  2. Changing class names what it clears, Cancel changes nothing, Undo gives everything back.
//  3. Changing the rules edition carries the character over by name and can be undone.
//  4. A reminder clears a typed filter, opens its step and focuses the control (phone width).
//  5. A Quick character is a "Suggested build" with what was fixed, and can be drawn again.
//  6. A PDF sheet edited by hand shows its edits and opens either way, replacing nothing.
//  7. A rejected account save keeps the editor and the edit; a stale one offers both ways out
//     and never overwrites or duplicates silently.
//  8. Phones: one bottom strip, the summary opens from it, no sideways scroll at 320 to 1440,
//     every control at least 44 px each way, and the first choice on the first screen at 200% zoom.
//  9. The standard array: picking a value another ability holds trades the two, the six values
//     stay the set, and only those two totals move; a closed dialog gives the focus back.
// 10. The starting gold spent to exactly zero: the list's Buy, an item's details and the
//     basket's "one more" all stop together; removing an item frees them together; going back
//     to the kit keeps what was bought and reports the overspend as a rules conflict.
// 11. A character saved by the builder before 2026-12-28 has Dexterity twice in its sheet's
//     initiative: opened, Review says what the save will change and why, and the save puts it right.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { expect } from "playwright/test";
import { goToStep, next, stat } from "./character-builder-steps.mjs";

const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const out = (process.env.AUDIT_RESULTS_DIR || "test-results") + "/character-builder-integrity";
await mkdir(out, { recursive: true });

const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
/** Controls in the builder a finger would find smaller than 44 px in either direction. */
const smallTargets = (page) =>
  page.evaluate(() => {
    const host = document.querySelector(".ls-builder-host");
    const shown = (n) => {
      const r = n.getBoundingClientRect();
      const cs = getComputedStyle(n);
      return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none";
    };
    return [...host.querySelectorAll("button, a[href], select, input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, label:has(input[type=checkbox]), label:has(input[type=radio]), summary")]
      .filter(shown)
      .filter((n) => n.getBoundingClientRect().height < 44 || n.getBoundingClientRect().width < 44)
      .map((n) => `${(n.getAttribute("aria-label") || n.textContent || n.tagName).trim().replace(/\s+/g, " ").slice(0, 30)} ${Math.round(n.getBoundingClientRect().width)}×${Math.round(n.getBoundingClientRect().height)}`);
  });

/** The page with the account API answered here: signed in, with a list this script controls. */
async function fakeAccount(context, state) {
  await context.route("**/api/account/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace("/api/account/", "");
    const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "auth/get-session") return json(200, state.signedIn ? { user: { id: "user-example", email: "player@example.com" } } : null);
    if (path === "sheets") return json(200, { userId: "user-example", characters: state.characters, campaigns: [] });
    if (path === "sheets/save") {
      const body = route.request().postDataJSON();
      state.saves.push(body);
      if (state.fail === "offline") return route.abort("internetdisconnected");
      if (state.fail === "server") return json(500, { error: "The account service is unavailable. Try again when online." });
      const existing = state.characters.find((c) => c.id === body.id);
      if (body.id && (!existing || existing.revision !== body.revision)) return json(409, { error: "This character changed on another device. Export your draft before reloading." });
      if (existing) {
        existing.revision += 1;
        existing.body = body.sheet;
        return json(200, { id: existing.id, revision: existing.revision });
      }
      const made = { id: `char-${state.characters.length + 1}`, revision: 1, campaign_code: "", body: body.sheet };
      state.characters.push(made);
      return json(200, { id: made.id, revision: made.revision });
    }
    return json(404, { error: "not found" });
  });
}

async function open(browser, origin, viewport, state = { signedIn: false, characters: [], saves: [], fail: "" }) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  await fakeAccount(context, state);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(origin + "/character-builder", { waitUntil: "domcontentloaded" });
  const host = page.locator(".ls-builder-host");
  await expect(host.getByRole("region", { name: "Start", exact: true })).toBeVisible({ timeout: 60000 });
  return { context, page, host, errors, state };
}

/** A finished level 3 Wizard through Quick, on Review; named when a name is given. */
async function quickWizard(page, host, name) {
  await host.getByRole("radio", { name: "Quick character", exact: true }).check();
  await host.getByRole("combobox", { name: "Quick character level" }).selectOption("3");
  await host.getByRole("combobox", { name: "Quick character class" }).selectOption({ label: "Wizard" });
  await host.getByRole("button", { name: "Make a quick character", exact: true }).click();
  await expect(host.getByRole("region", { name: "Review", exact: true })).toBeVisible();
  if (name) await host.getByLabel("Character name", { exact: true }).fill(name);
}

async function integrityChecks(browser) {
  // ── 1. Drafts ────────────────────────────────────────────────────────────────────────────
  {
    const { context, page, host, errors } = await open(browser, origin, { width: 1280, height: 900 });
    await next(host, "Class and level");
    await host.getByRole("button", { name: "Choose Fighter", exact: true }).click();
    await next(host, "Species");
    await host.getByRole("button", { name: "Choose Human", exact: true }).click();
    await expect(host.getByRole("status").filter({ hasText: "Draft saved on this device" })).toBeVisible();
    await page.reload({ waitUntil: "domcontentloaded" });
    const drafts = host.getByRole("region", { name: "Drafts on this device" });
    await expect(drafts).toContainText("Human · Fighter 1 · 2024 rules", { timeout: 60000 });
    await drafts.getByRole("button", { name: /^Resume / }).click();
    await expect(host.getByRole("region", { name: "Species", exact: true })).toBeVisible();
    await expect(host.getByRole("button", { name: "Human ✓" })).toHaveAttribute("aria-pressed", "true");
    // A second character keeps the first on the shelf.
    await goToStep(host, "Start");
    await host.getByRole("button", { name: "Start another character", exact: true }).click();
    await next(host, "Class and level");
    await host.getByRole("button", { name: "Choose Wizard", exact: true }).click();
    await goToStep(host, "Start");
    await expect(host.getByRole("region", { name: "Drafts on this device" })).toContainText("Human · Fighter 1");
    await expect(host.getByRole("region", { name: "Start", exact: true })).toContainText("In progress: Unnamed · Wizard 1");
    // Discarding asks first, and Keep it keeps it.
    const row = host.getByRole("region", { name: "Drafts on this device" }).getByRole("listitem").filter({ hasText: "Fighter 1" });
    await row.getByRole("button", { name: /^Discard / }).click();
    await row.getByRole("button", { name: "Keep it", exact: true }).click();
    await expect(row).toContainText("Fighter 1");
    await row.getByRole("button", { name: /^Discard / }).click();
    await row.getByRole("button", { name: "Discard draft", exact: true }).click();
    await expect(host.getByRole("region", { name: "Drafts on this device" })).toHaveCount(0);
    assert.deepEqual(errors, [], "drafts");
    await context.close();
  }

  // ── 2 and 3. Changing class and edition: named first, cancellable, undoable ──────────────
  {
    const { context, page, host, errors } = await open(browser, origin, { width: 1280, height: 900 });
    await quickWizard(page, host, "Tess Example");
    await goToStep(host, "Class and level");
    await host.getByRole("button", { name: "Change class", exact: true }).click();
    await host.getByRole("button", { name: "Choose Fighter", exact: true }).click();
    const ask = page.getByRole("dialog", { name: "Change Wizard to Fighter?" });
    await expect(ask.getByRole("list", { name: "This clears" })).toContainText("Wizard spell:");
    await expect(ask.getByRole("list", { name: "This keeps" })).toContainText("Name, ability scores and story");
    await ask.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(host.getByRole("group", { name: "Starting class" })).toContainText("Wizard");
    // Cancelled, the dialog hands the focus back to the button that opened it.
    await expect(host.getByRole("button", { name: "Choose Fighter", exact: true })).toBeFocused();
    await host.getByRole("button", { name: "Choose Fighter", exact: true }).click();
    await page.getByRole("dialog", { name: "Change Wizard to Fighter?" }).getByRole("button", { name: "Change class", exact: true }).click();
    await expect(host.getByRole("group", { name: "Starting class" })).toContainText("Fighter");
    await expect(host.getByRole("status").filter({ hasText: "Changed Wizard to Fighter." })).toBeVisible();
    await host.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(host.getByRole("group", { name: "Starting class" })).toContainText("Wizard");
    await goToStep(host, "Review");
    await expect(host.getByRole("list", { name: "Still to choose" })).toHaveCount(0);
    // The rules edition.
    await goToStep(host, "Start");
    // The radio only moves once the change is confirmed, so this is a click, not a check.
    await host.getByRole("radio", { name: "2014 rules (SRD 5.1)" }).click();
    const rules = page.getByRole("dialog", { name: "Change to the 2014 rules?" });
    await expect(rules.getByRole("list", { name: "This keeps" })).toContainText("Class: Wizard 3", { timeout: 30000 });
    await rules.getByRole("button", { name: "Change the rules", exact: true }).click();
    await expect(host.getByRole("radio", { name: "2014 rules (SRD 5.1)" })).toBeChecked({ timeout: 30000 });
    await goToStep(host, "Class and level");
    await expect(host.getByRole("group", { name: "Starting class" })).toContainText("Wizard");
    await goToStep(host, "Start");
    await host.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(host.getByRole("radio", { name: "2024 rules (SRD 5.2)" })).toBeChecked({ timeout: 30000 });
    await goToStep(host, "Review");
    await expect(host.getByRole("list", { name: "Still to choose" })).toHaveCount(0);
    assert.deepEqual(errors, [], "changes");
    await page.screenshot({ path: `${out}/integrity-changes.png` });
    await context.close();
  }

  // ── 4, 5 and 8. Phone: reminders, the summary, the strip; a Quick character is a suggestion
  {
    const { context, page, host, errors } = await open(browser, origin, { width: 390, height: 844 });
    const strip = host.locator(".cb-actions").first();
    // One strip, pinned once: nothing else in the builder is sticky on a phone.
    assert.equal(await host.locator(".cb-summary").first().isVisible(), false, "the summary is not pinned over the page");
    await expect(strip.getByRole("button", { name: /Your character/ })).toBeVisible();
    // Reminders: type a filter that hides everything, then follow the species reminder.
    await next(host, "Class and level");
    await host.getByRole("button", { name: "Choose Wizard", exact: true }).click();
    await next(host, "Species");
    await host.getByRole("searchbox").first().fill("zzzz no such species");
    await expect(host.getByRole("button", { name: "Choose Human", exact: true })).toHaveCount(0);
    await strip.getByRole("button", { name: /to choose/ }).click();
    const sheet = page.getByRole("dialog", { name: "Summary" });
    await expect(sheet).toContainText("Draft");
    await sheet.locator('[data-issue-field="species"]').click();
    await expect(sheet).toHaveCount(0);
    await expect(host.getByRole("button", { name: "Choose Human", exact: true })).toBeVisible();
    assert.equal(await page.evaluate(() => !!document.activeElement?.closest('[aria-label="Species to choose from"]')), true, "focus is on a species card, not the reminder");
    // The focused control is not under the strip.
    const clear = await page.evaluate(() => {
      const el = document.activeElement.getBoundingClientRect();
      const bar = document.querySelector(".ls-builder-host .cb-actions").getBoundingClientRect();
      return el.bottom <= bar.top + 1 || el.top >= bar.bottom;
    });
    assert.equal(clear, true, "the strip does not cover the focused control");
    // Spell and improvement reminders reach their own controls.
    await host.getByRole("button", { name: "Choose Human", exact: true }).click();
    await goToStep(host, "Start");
    await host.getByRole("combobox", { name: "Starting level" }).selectOption("4");
    for (const [field, region] of [["spells:", "Spells"], ["improvement:", "Improvements and feats"]]) {
      await strip.getByRole("button", { name: /to choose/ }).click();
      const list = page.getByRole("dialog", { name: "Summary" });
      const link = list.locator(`[data-issue-field^="${field}"]`).first();
      if (!(await link.count())) {
        await page.keyboard.press("Escape");
        await goToStep(host, "Review");
        await host.getByRole("list", { name: "Still to choose" }).locator(`[data-issue-field^="${field}"]`).first().click();
      } else await link.click();
      await expect(host.getByRole("region", { name: region, exact: true })).toBeVisible();
      assert.equal(await page.evaluate((f) => !!document.activeElement?.closest(`[data-field^="${f}"]`), field), true, `${region}: focus is in its control`);
    }
    // The step menu names every step.
    await host.getByRole("button", { name: /^Step \d+ of \d+ · / }).click();
    const menu = page.getByRole("dialog", { name: "Jump to a step" });
    await expect(menu.getByRole("button", { name: /Class and level/ })).toBeVisible();
    await expect(menu.getByRole("button", { name: /Spells/ })).toContainText("to choose");
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    assert.equal(await sideways(page), false, "390: no sideways scroll");
    assert.deepEqual(await smallTargets(page), [], "390: every control on this step is at least 44 px each way");
    await page.screenshot({ path: `${out}/integrity-phone.png` });
    // A Quick character says what it is.
    await goToStep(host, "Start");
    await host.getByRole("button", { name: "Start another character", exact: true }).click();
    await quickWizard(page, host);
    const suggested = host.getByRole("region", { name: "Suggested build" });
    await expect(suggested).toContainText("Kept as you set it: Wizard, level 3");
    // Touch sizes on the fuller steps of a finished character.
    assert.deepEqual(await smallTargets(page), [], "390, Review: touch sizes");
    for (const step of ["Spells", "Options", "Class and level"]) {
      await goToStep(host, step);
      assert.deepEqual(await smallTargets(page), [], `390, ${step}: touch sizes`);
      assert.equal(await sideways(page), false, `390, ${step}: no sideways scroll`);
    }
    await goToStep(host, "Review");
    await expect(suggested.getByRole("list", { name: "Why these choices" })).toContainText("Ability scores: the standard array, highest in Intelligence");
    await expect(host.getByRole("status").filter({ hasText: /^(Rules checked|Manual review)/ })).toBeVisible();
    const before = await host.getByLabel("Character name", { exact: true }).inputValue();
    await suggested.getByRole("button", { name: "New suggestion (keeps what you set)" }).click();
    await expect(host.getByRole("region", { name: "Suggested build" })).toContainText("Kept as you set it: Wizard, level 3");
    await expect(host.getByRole("list", { name: "Still to choose" })).toHaveCount(0);
    await host.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(host.getByLabel("Character name", { exact: true })).toHaveValue(before);
    assert.deepEqual(errors, [], "phone");
    await context.close();
  }
  for (const width of [320, 768, 1440]) {
    const { context, page, host } = await open(browser, origin, { width, height: width === 320 ? 720 : 900 });
    assert.equal(await sideways(page), false, `${width}: no sideways scroll on Start`);
    const mode = await host.locator('[data-field="mode"]').evaluate((n) => n.getBoundingClientRect().top + scrollY);
    assert.ok(mode < (width === 320 ? 720 : 900), `${width}: the build mode is on the first screen (${Math.round(mode)} px)`);
    await next(host, "Class and level");
    assert.equal(await sideways(page), false, `${width}: no sideways scroll on Class and level`);
    await page.screenshot({ path: `${out}/integrity-${width}.png` });
    await context.close();
  }

  // 200% zoom of a 1440×900 window and of a 768×1024 tablet: half the CSS width, twice the density.
  for (const [name, viewport] of [["1440×900 at 200%", { width: 720, height: 450 }], ["768×1024 at 200%", { width: 384, height: 512 }]]) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 2 });
    const page = await context.newPage();
    await page.goto(origin + "/character-builder", { waitUntil: "domcontentloaded" });
    const host = page.locator(".ls-builder-host");
    await expect(host.getByRole("region", { name: "Start", exact: true })).toBeVisible({ timeout: 60000 });
    assert.equal(await sideways(page), false, `${name}: no sideways scroll`);
    const mode = await host.locator('[data-field="mode"]').evaluate((n) => n.getBoundingClientRect().top + scrollY);
    assert.ok(mode < viewport.height, `${name}: the build mode is on the first screen (${Math.round(mode)} of ${viewport.height} px)`);
    await context.close();
  }

  // ── 6. A PDF sheet edited by hand ────────────────────────────────────────────────────────
  {
    const { context, page, host, errors } = await open(browser, origin, { width: 1280, height: 900 });
    await quickWizard(page, host, "Pdf Example");
    await host.getByRole("button", { name: /^Finish character/ }).click();
    const card = page.getByRole("article", { name: "Pdf Example" });
    await expect(card).toBeVisible({ timeout: 20000 });
    await expect(card).toContainText("On this device only");
    // The first PDF of a session loads the PDF writer, which a cold development server builds on demand.
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 90000 }), card.getByRole("button", { name: "Download PDF sheet" }).click()]);
    const { readFile } = await import("node:fs/promises");
    const { PDFDocument } = await import("pdf-lib");
    const doc = await PDFDocument.load(await readFile(await download.path()));
    const form = doc.getForm();
    form.getTextField("CharacterName").setText("Renamed By Hand");
    form.getTextField("CharacterName 2").setText("Renamed By Hand");
    form.getTextField("Equipment").setText("A borrowed mule");
    const bytes = Buffer.from(await doc.save());
    const choose = () => page.locator(".ls-builder-file input[type=file]").setInputFiles({ name: "edited.pdf", mimeType: "application/pdf", buffer: bytes });
    await choose();
    const conflict = page.getByRole("article", { name: "This PDF was changed by hand" });
    await expect(conflict.getByRole("list", { name: "Changes typed onto the PDF" })).toContainText("Character name: Pdf Example → Renamed By Hand", { timeout: 30000 });
    await expect(conflict).toContainText("can't be read back");
    // Cancel opens nothing.
    await conflict.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("article", { name: "Renamed By Hand" })).toHaveCount(0);
    // With the edits: a new entry; the original is still on the device.
    await choose();
    await page.getByRole("article", { name: "This PDF was changed by hand" }).getByRole("button", { name: "Open with the edits", exact: true }).click();
    await expect(page.getByRole("article", { name: "Renamed By Hand" })).toBeVisible();
    const shelf = page.getByRole("region", { name: "On this device" });
    await expect(shelf).toContainText("Pdf Example");
    await expect(shelf).toContainText("Renamed By Hand");
    // As it was saved: the old name, again without replacing anything.
    await choose();
    await page.getByRole("article", { name: "This PDF was changed by hand" }).getByRole("button", { name: "Open as it was saved", exact: true }).click();
    await expect(page.getByRole("article", { name: "Pdf Example" })).toBeVisible();
    assert.equal(await shelf.getByRole("listitem").count(), 3);
    // After a reload all three are still there.
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByRole("region", { name: "On this device" }).getByRole("listitem")).toHaveCount(3, { timeout: 60000 });
    assert.deepEqual(errors, [], "pdf");
    await page.screenshot({ path: `${out}/integrity-pdf.png`, fullPage: false });
    await context.close();
  }

  // ── 7. Account saves that fail or go stale ───────────────────────────────────────────────
  {
    const state = { signedIn: true, characters: [], saves: [], fail: "" };
    const { context, page, host, errors } = await open(browser, origin, { width: 1280, height: 900 }, state);
    await quickWizard(page, host, "Save Example");
    await host.getByRole("button", { name: /^Finish character/ }).click();
    const card = page.getByRole("article", { name: "Save Example" });
    await card.getByRole("button", { name: "Save to my account", exact: true }).click();
    await expect(card).toContainText("Saved to your account", { timeout: 20000 });
    assert.equal(state.characters.length, 1);
    // After a reload it is still the same account character (no second copy on save).
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByRole("article", { name: "Save Example" })).toContainText("Saved to your account", { timeout: 60000 });
    // A rejected save keeps the editor open with the edit, and says what happened.
    await page.getByRole("article", { name: "Save Example" }).getByRole("button", { name: "Level up / edit", exact: true }).click();
    await expect(host.getByRole("region", { name: "Class and level", exact: true })).toBeVisible({ timeout: 60000 });
    await goToStep(host, "Review");
    await host.getByLabel("Character name", { exact: true }).fill("Save Example II");
    state.fail = "server";
    await host.getByRole("button", { name: "Save build", exact: true }).click();
    await expect(host.getByRole("alert")).toContainText("Not saved to your account.");
    await expect(host.getByRole("alert")).toContainText("Your changes are kept on this device.");
    await expect(host.getByLabel("Character name", { exact: true })).toHaveValue("Save Example II");
    // The message is on screen with the buttons it is about, at the desk and on a phone.
    await expect(host.getByRole("alert")).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(host.getByRole("alert")).toBeInViewport({ ratio: 1 });
    assert.equal(await sideways(page), false, "a refused save at 390 px: no sideways scroll");
    await page.screenshot({ path: `${out}/integrity-refused-390.png` });
    await page.setViewportSize({ width: 1280, height: 900 });
    assert.equal(state.characters[0].body.name, "Save Example", "the account still has the old version");
    // Leaving the editor shows the changed copy, marked, with a way to try again.
    await host.getByRole("button", { name: "Cancel", exact: true }).click();
    const changed = page.getByRole("article", { name: "Save Example II" });
    await expect(changed).toContainText("Changed on this device, not saved to your account yet");
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByRole("article", { name: "Save Example II" })).toContainText("Changed on this device, not saved to your account yet", { timeout: 60000 });
    // Meanwhile the account's copy moves on somewhere else: the save is refused as stale.
    state.fail = "";
    state.characters[0].revision += 1;
    state.characters[0].body = { ...state.characters[0].body, name: "Save Example (other device)" };
    await page.getByRole("article", { name: "Save Example II" }).getByRole("button", { name: "Save these changes to my account", exact: true }).click();
    const stale = page.getByRole("article", { name: "Save Example II" }).getByRole("alert");
    await expect(stale).toContainText("Your account has a newer version of this character");
    assert.equal(state.characters.length, 1, "nothing was duplicated");
    assert.equal(state.characters[0].body.name, "Save Example (other device)", "nothing was overwritten");
    // One way out: keep mine as a new character.
    await stale.getByRole("button", { name: "Save mine as a new character", exact: true }).click();
    await expect(page.getByRole("article", { name: "Save Example II" })).toContainText("Saved to your account", { timeout: 20000 });
    assert.deepEqual(state.characters.map((c) => c.body.name), ["Save Example (other device)", "Save Example II"]);
    // Offline: the same promise.
    await page.getByRole("article", { name: "Save Example II" }).getByRole("button", { name: "Level up / edit", exact: true }).click();
    await expect(host.getByRole("region", { name: "Class and level", exact: true })).toBeVisible({ timeout: 60000 });
    await goToStep(host, "Review");
    await host.getByLabel("Character name", { exact: true }).fill("Save Example III");
    state.fail = "offline";
    await host.getByRole("button", { name: "Save build", exact: true }).click();
    // No answer from the account: the save can't be confirmed either way, and the page says so.
    await expect(host.getByRole("alert")).toContainText("We couldn’t confirm the account save.");
    await expect(host.getByRole("alert")).toContainText("Your changes are kept on this device.");
    state.fail = "";
    await host.getByRole("button", { name: "Save build", exact: true }).click();
    await expect(page.getByRole("article", { name: "Save Example III" })).toContainText("Saved to your account", { timeout: 20000 });
    assert.equal(state.characters.length, 2, "the retry updated the same character");
    assert.deepEqual(errors, [], "saves");
    await page.screenshot({ path: `${out}/integrity-saves.png` });
    await context.close();
  }

  // ── 9. The standard array trades; a closed dialog gives the focus back ───────────────────
  {
    const { context, page, host, errors } = await open(browser, origin, { width: 390, height: 844 });
    await next(host, "Class and level");
    await host.getByRole("button", { name: "Choose Fighter", exact: true }).click();
    await goToStep(host, "Ability scores");
    await host.getByRole("radio", { name: "Standard array", exact: true }).check();
    const abilities = ["Strength", "Dexterity", "Constitution", "Intelligence", "Wisdom", "Charisma"];
    const read = async () => {
      const out = {};
      for (const a of abilities) {
        const score = host.locator("label.cb-score").filter({ has: page.getByLabel(`${a} score`, { exact: true }) });
        out[a] = { base: Number(await host.getByLabel(`${a} score`, { exact: true }).inputValue()), total: (await score.locator("strong").first().innerText()).trim() };
      }
      return out;
    };
    const before = await read();
    assert.deepEqual(abilities.map((a) => before[a].base).sort((x, y) => y - x), [15, 14, 13, 12, 10, 8], "the standard array, each value once");
    // Strength takes the value Charisma holds: the two trade.
    await host.getByLabel("Strength score", { exact: true }).selectOption(String(before.Charisma.base));
    const after = await read();
    assert.equal(after.Strength.base, before.Charisma.base);
    assert.equal(after.Charisma.base, before.Strength.base, "Charisma takes what Strength held");
    assert.deepEqual(abilities.map((a) => after[a].base).sort((x, y) => y - x), [15, 14, 13, 12, 10, 8], "still the set");
    for (const a of ["Dexterity", "Constitution", "Intelligence", "Wisdom"]) assert.deepEqual(after[a], before[a], `${a} did not move`);
    assert.notEqual(after.Strength.total, before.Strength.total, "the traded totals moved");
    // The summary opens from the strip and, closed, hands the focus back to the button that opened it.
    await host.locator(".cb-actions .cb-preview").click();
    await expect(page.getByRole("dialog", { name: "Summary" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Summary" })).toHaveCount(0);
    assert.equal(await page.evaluate(() => !!document.activeElement?.classList.contains("cb-preview")), true, "focus is back on the summary button");
    // So does the step menu.
    const menu = host.getByRole("navigation", { name: "Steps" }).getByRole("button", { name: /^Step \d+ of \d+ · / });
    await menu.click();
    await expect(page.getByRole("dialog", { name: "Jump to a step" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Jump to a step" })).toHaveCount(0);
    assert.equal(await menu.evaluate((n) => n === document.activeElement), true, "focus is back on the step menu button");
    // And Read more, to its own link.
    await goToStep(host, "Class and level");
    const readMore = host.getByRole("button", { name: "Read more about Fighter", exact: true }).first();
    await readMore.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(readMore).toBeFocused();
    assert.deepEqual(errors, [], "standard array");
    await context.close();
  }

  // ── 10. The starting gold, spent to exactly zero ─────────────────────────────────────────
  {
    const { context, page, host, errors } = await open(browser, origin, { width: 1280, height: 900 });
    await next(host, "Class and level");
    await host.getByRole("button", { name: "Choose Fighter", exact: true }).click();
    await goToStep(host, "Starting equipment");
    const shop = host.getByRole("region", { name: "Buy equipment" });
    const gold = shop.getByRole("status");
    const search = shop.getByRole("searchbox", { name: "Search equipment" });
    const buy = async (name) => {
      await search.fill(name);
      await shop.getByRole("button", { name: `Buy ${name}`, exact: true }).click();
    };
    /** The three ways to add one of an item: the list's Buy, its details, and the basket's "one more". */
    const ways = async (listed, inBasket) => {
      await search.fill(listed);
      const list = await shop.getByRole("button", { name: `Buy ${listed}`, exact: true }).isEnabled();
      await shop.getByRole("list", { name: "Equipment for sale" }).getByRole("button", { name: listed, exact: true }).click();
      const details = page.getByRole("dialog").getByRole("button", { name: /^(Buy a |Not enough gold left)/ });
      const detail = (await details.isEnabled()) && (await details.innerText()).trim() === `Buy a ${listed}`;
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      const more = shop.getByRole("button", { name: `One more ${inBasket}`, exact: true });
      return { list, detail, more: await more.isEnabled(), why: await more.getAttribute("title") };
    };
    // The gold instead of the kit: 155 gp for a 2024 Fighter (SRD 5.2.1).
    await host.getByRole("radio", { name: /^Fighter C/ }).check();
    await expect(gold).toHaveText("Gold to spend: 155 gp · spent 0 cp · left 155 gp");
    // 75 + 50 + 15 + 10 + 5 = 155: every coin.
    for (const name of ["Chain Mail", "Greatsword", "Longsword", "Shield", "Handaxe"]) await buy(name);
    await expect(gold).toHaveText("Gold to spend: 155 gp · spent 155 gp · left 0 cp");
    // A 2 gp Dagger and a second 5 gp Handaxe: all three ways refuse, with the reason.
    assert.deepEqual(await ways("Dagger", "Handaxe"), { list: false, detail: false, more: false, why: "Not enough gold left" }, "nothing more can be bought at zero");
    // Spent to the copper is legal: no conflict for the equipment.
    await goToStep(host, "Review");
    await expect(host.getByRole("region", { name: "Review", exact: true })).not.toContainText("The purchases cost");
    await goToStep(host, "Starting equipment");
    // One Handaxe fewer: 5 gp back, and all three ways open together.
    await shop.getByRole("button", { name: "One fewer Handaxe", exact: true }).click();
    await expect(gold).toHaveText("Gold to spend: 155 gp · spent 150 gp · left 5 gp");
    await buy("Dagger");
    await expect(gold).toHaveText("Gold to spend: 155 gp · spent 152 gp · left 3 gp");
    assert.deepEqual(await ways("Dagger", "Dagger"), { list: true, detail: true, more: true, why: null }, "3 gp left covers a 2 gp Dagger every way");
    await shop.getByRole("button", { name: "One more Dagger", exact: true }).click();
    await expect(gold).toHaveText("Gold to spend: 155 gp · spent 154 gp · left 1 gp");
    assert.deepEqual(await ways("Dagger", "Dagger"), { list: false, detail: false, more: false, why: "Not enough gold left" }, "1 gp left does not cover a 2 gp Dagger any way");
    // Back to the kit: its 4 gp is the budget now. What was bought is kept, the overspend is
    // said here and is a rules conflict on Review, with the way back to this step.
    await host.getByRole("radio", { name: /^Fighter A/ }).check();
    await expect(gold).toHaveText("Gold to spend: 4 gp · spent 154 gp · over by 150 gp");
    await expect(shop.getByRole("list", { name: "Bought" }).getByRole("listitem")).toHaveCount(5);
    await goToStep(host, "Review");
    const over = host.getByRole("list", { name: "Check these" }).getByRole("listitem").filter({ hasText: "The purchases cost 154 gp; the starting gold is 4 gp." });
    await expect(over).toContainText("Starting gold buys starting equipment; it cannot be overspent.");
    await over.getByRole("button", { name: "Go to Starting equipment", exact: true }).click();
    await expect(host.getByRole("region", { name: "Starting equipment", exact: true })).toBeVisible();
    // The gold again: the same purchases fit, and the conflict is gone.
    await host.getByRole("radio", { name: /^Fighter C/ }).check();
    await expect(gold).toHaveText("Gold to spend: 155 gp · spent 154 gp · left 1 gp");
    await goToStep(host, "Review");
    await expect(host.getByRole("region", { name: "Review", exact: true })).not.toContainText("The purchases cost");
    assert.deepEqual(errors, [], "starting gold");
    await page.screenshot({ path: `${out}/integrity-gold.png` });
    await context.close();
  }

  // ── 11. An older character: Dexterity twice in the sheet's initiative ────────────────────
  {
    const { context, page, host, errors } = await open(browser, origin, { width: 1280, height: 900 });
    // A Rogue, for a Dexterity modifier that is certainly not zero.
    await host.getByRole("radio", { name: "Quick character", exact: true }).check();
    await host.getByRole("combobox", { name: "Quick character level" }).selectOption("3");
    await host.getByRole("combobox", { name: "Quick character class" }).selectOption({ label: "Rogue" });
    await host.getByRole("button", { name: "Make a quick character", exact: true }).click();
    await expect(host.getByRole("region", { name: "Review", exact: true })).toBeVisible();
    await host.getByLabel("Character name", { exact: true }).fill("Made Today");
    const total = (await stat(host, page, "Initiative").innerText()).trim();
    await host.getByRole("button", { name: /^Finish character/ }).click();
    const today = page.getByRole("article", { name: "Made Today" });
    const shown = (card) => card.locator(".ls-builder-stats > div").filter({ has: page.getByText("Initiative", { exact: true }) }).locator("dd");
    // The finished character's card shows what Review showed.
    await expect(shown(today)).toHaveText(total, { timeout: 20000 });
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 90000 }), today.getByRole("button", { name: "Download character file", exact: true }).click()]);
    const { readFile } = await import("node:fs/promises");
    const sheet = JSON.parse(await readFile(await download.path(), "utf8"));
    const prefix = "lootsplitter-build:v1:";
    const build = JSON.parse(sheet.source.slice(prefix.length));
    const dex = Math.floor((sheet.scores.dex - 10) / 2);
    const sign = (n) => (n >= 0 ? `+${n}` : `${n}`);
    assert.ok(dex > 0, "the Rogue has a Dexterity modifier");
    assert.equal(sign(dex + sheet.initiative), total, "the file's sheet holds what is added to Dexterity");
    assert.ok(build.calc, "a character saved today records the builder rules that checked it");
    // The same character as the builder saved it before: no record of the builder rules, and
    // the whole bonus where the sheet keeps what it adds to Dexterity.
    delete build.calc;
    build.name = "Sheet From Before";
    const before = { ...sheet, name: "Sheet From Before", initiative: dex + sheet.initiative, source: prefix + JSON.stringify(build) };
    await page.locator(".ls-builder-file input[type=file]").setInputFiles({ name: "before.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(before)) });
    const old = page.getByRole("article", { name: "Sheet From Before" });
    const doubled = sign(dex + dex + sheet.initiative);
    await expect(shown(old)).toHaveText(doubled, { timeout: 20000 });
    await old.getByRole("button", { name: "Level up / edit", exact: true }).click();
    await expect(host.getByRole("region", { name: "Class and level", exact: true })).toBeVisible({ timeout: 60000 });
    await goToStep(host, "Review");
    await expect(host.getByRole("list", { name: "Happens by itself" })).toContainText(`Initiative on the sheet ${doubled} → ${total}: an earlier version of the builder counted Dexterity twice.`);
    await expect(stat(host, page, "Initiative")).toHaveText(total);
    await host.getByRole("button", { name: "Save build", exact: true }).click();
    await expect(shown(page.getByRole("article", { name: "Sheet From Before" }))).toHaveText(total, { timeout: 20000 });
    assert.deepEqual(errors, [], "an older character");
    await context.close();
  }
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
try {
  await integrityChecks(browser);
  console.log("Character builder integrity audit passed.");
} finally {
  await browser.close();
}
