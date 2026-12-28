// The free character builder page (owner, 2026-12-26: "add the character builder as a free to use
// option in this menu, as well as on the homepage. Users should be able to build and export their
// characters, with the option to save them if they register an account").
// 1. A guest opens it from the website menu, builds a level 1 Human Soldier Fighter, finishes,
//    downloads the character file (a valid sheet with the build), prints it (the printable sheet
//    carries the SRD 5.2 statement and no publisher trademark), reloads and still has it, levels
//    it to 2, and sees a sign-in offer instead of a save button. No sideways scroll at 1280/390.
// 2. The home page links to it.
// 3. A disposable account saves the character, sees it under "Saved to your account", and the
//    account's character library (the app's My characters) holds it.
// Uses only made-up example.com accounts; never touches a real account or campaign.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { expect } from "playwright/test";
import { buildMiraFighter, goToStep, stat as reviewStat } from "./character-builder-steps.mjs";

const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const out = (process.env.AUDIT_RESULTS_DIR || "test-results") + "/public-character-builder";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
const errors = [];
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);

async function buildFighter(page) {
  const host = page.locator(".ls-builder-host");
  await buildMiraFighter(host, page);
  // Dexterity 14 and Alert at level 1: +2 and +2.
  await expect(reviewStat(host, page, "Initiative")).toHaveText("+4");
  await host.getByRole("button", { name: "Finish character", exact: true }).click();
  const card = page.getByRole("article", { name: "Mira Ashfall" });
  await expect(card).toBeVisible({ timeout: 20000 });
  return card;
}

try {
  for (const width of [1280, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true });
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    // 1. From the website menu (the phone menu sits behind its button).
    await page.goto(origin + "/welcome", { waitUntil: "domcontentloaded" });
    if (width < 700) await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("navigation").getByRole("link", { name: "Character builder", exact: true }).first().click();
    await expect(page).toHaveURL(/\/character-builder$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Build a 5E character");
    // Step by step and Quick character are a choice, never on screen together (owner, 2026-12-28),
    // and the quick character's Level is a drop-down of 1 to 20.
    {
      const host = page.locator(".ls-builder-host");
      const next = host.getByRole("button", { name: "Next: Class and level", exact: true });
      const quick = host.getByRole("region", { name: "Quick character" });
      await expect(next).toBeVisible({ timeout: 20000 });
      await expect(quick).toHaveCount(0);
      await host.getByRole("radio", { name: "Quick character", exact: true }).check();
      await expect(quick.getByRole("button", { name: "Make a quick character", exact: true })).toBeVisible();
      await expect(next).toHaveCount(0);
      const level = quick.getByRole("combobox", { name: "Quick character level" });
      assert.deepEqual(await level.locator("option").allInnerTexts(), Array.from({ length: 20 }, (_, n) => String(n + 1)));
      await level.selectOption("5");
      assert.equal(await sideways(page), false, `${width}: quick character fits`);
      await page.screenshot({ path: `${out}/quick-${width}.png` });
      await host.getByRole("radio", { name: "Step by step", exact: true }).check();
      await expect(quick).toHaveCount(0);
    }
    // Reminders go to the step and control that settle them (review, 2026-12-28: species, class
    // and background reminders all opened Options). Routed by id, so rewording can't break it.
    if (width > 1000) {
      const host = page.locator(".ls-builder-host");
      for (const [field, step, list] of [["species", "Species", "Species to choose from"], ["class", "Class and level", "Classes to choose from"], ["background", "Background", "Backgrounds to choose from"]]) {
        await host.locator(`[data-issue-field="${field}"]`).first().click();
        await expect(host.locator(".cb-main h3")).toHaveText(step);
        assert.equal(await page.evaluate((name) => !!document.activeElement?.closest(`[aria-label="${name}"]`), list), true, `${field}: focus is in ${list}`);
      }
      await host.locator('[data-issue-field="name"]').first().click();
      await expect(host.locator(".cb-main h3")).toHaveText("Review");
      assert.equal(await page.evaluate(() => document.activeElement?.tagName === "INPUT" && !!document.activeElement.closest('[data-field="name"]')), true, "name: focus is in the name box");
      await host.getByRole("navigation", { name: "Steps" }).getByRole("button", { name: /^1 Start/ }).click();
    }
    const card = await buildFighter(page);
    const stat = (name) => card.locator(".ls-builder-stats > div").filter({ has: page.getByText(name, { exact: true }) }).locator("dd");
    await expect(stat("AC")).toHaveText("16");
    await expect(stat("HP")).toHaveText("12");
    // The card shows the initiative Review showed.
    await expect(stat("Initiative")).toHaveText("+4");
    assert.equal(await sideways(page), false, `${width}: no sideways scroll`);
    await page.screenshot({ path: `${out}/result-${width}.png` });
    // The character file is a sheet the app imports, with its build inside.
    const [download] = await Promise.all([page.waitForEvent("download"), card.getByRole("button", { name: "Download character file" }).click()]);
    assert.equal(download.suggestedFilename(), "Mira_Ashfall-character.json");
    const file = JSON.parse(await readFile(await download.path(), "utf8"));
    assert.equal(file.version, 1);
    assert.equal(file.name, "Mira Ashfall");
    assert.match(file.source, /^lootsplitter-build:v1:/);
    // The sheet's own initiative value is what is added to Dexterity (Alert's +2): the app's
    // sheet adds the Dexterity modifier itself, so the two together are Review's +4.
    assert.deepEqual([file.scores.dex, file.initiative], [14, 2]);
    // The fillable PDF sheet (2026-12-28) downloads, and Open a character file reads it back whole.
    const [pdf] = await Promise.all([page.waitForEvent("download"), card.getByRole("button", { name: "Download PDF sheet" }).click()]);
    assert.equal(pdf.suggestedFilename(), "Mira_Ashfall-character.pdf");
    const pdfPath = await pdf.path();
    assert.equal((await readFile(pdfPath)).subarray(0, 5).toString(), "%PDF-");
    if (width > 600) {
      await page.locator(".ls-builder-file input[type=file]").setInputFiles({ name: "Mira_Ashfall-character.pdf", mimeType: "application/pdf", buffer: await readFile(pdfPath) });
      await expect(page.locator(".ls-builder-result")).toContainText("Mira Ashfall", { timeout: 30000 });
      await expect(page.getByRole("alert")).toHaveCount(0);
    }
    // Print: the printable sheet credits SRD 5.2 word for word and names no publisher trademark.
    await page.evaluate(() => {
      const orig = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "contentWindow").get;
      Object.defineProperty(HTMLIFrameElement.prototype, "contentWindow", {
        get() {
          const w = orig.call(this);
          if (w) w.print = () => {};
          return w;
        },
      });
    });
    await card.getByRole("button", { name: "Print or save as PDF" }).click();
    // The sheet is written into a hidden frame that stays for a minute.
    const printed = await page.locator('iframe[title="Printable character sheet"]').last().evaluate((f) => f.contentDocument.documentElement.outerHTML);
    assert.match(printed, /<h1>Mira Ashfall<\/h1>/);
    assert.ok(printed.includes("System Reference Document 5.2 (“SRD 5.2”) by Wizards of the Coast LLC"), "SRD 5.2 statement");
    assert.doesNotMatch(printed, /Dungeons|D&amp;D|D&D/, "no publisher trademark on the sheet");
    assert.ok(printed.includes("<b>+4</b><span>Initiative</span>"), "the printed sheet shows Review's initiative");
    // A reload keeps it on this device; Level up takes it to 2.
    await page.reload({ waitUntil: "domcontentloaded" });
    const again = page.getByRole("article", { name: "Mira Ashfall" });
    await expect(again).toBeVisible({ timeout: 20000 });
    await expect(again.getByRole("link", { name: /sign in/i })).toBeVisible();
    await expect(again.getByRole("button", { name: "Save to my account" })).toHaveCount(0);
    await again.getByRole("button", { name: "Level up / edit" }).click();
    const host = page.locator(".ls-builder-host");
    await host.getByRole("spinbutton", { name: "Levels" }).fill("2");
    await goToStep(host, "Review");
    await host.getByRole("button", { name: "Save build", exact: true }).click();
    await expect(page.getByRole("article", { name: "Mira Ashfall" })).toContainText("Level 2");
    assert.equal(await sideways(page), false, `${width}: no sideways scroll after level up`);
    if (width > 600) {
      // A character the builder saved before 2026-12-28 holds the whole initiative bonus where
      // the sheet keeps what it adds to Dexterity, so it shows Dexterity twice. Opened for an
      // edit, Review says what the save will change and why, and the save puts it right.
      const build = JSON.parse(file.source.slice("lootsplitter-build:v1:".length));
      build.name = "Sheet From Before";
      const before = { ...file, name: "Sheet From Before", initiative: 4, source: `lootsplitter-build:v1:${JSON.stringify(build)}` };
      await page.locator(".ls-builder-file input[type=file]").setInputFiles({ name: "before.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(before)) });
      const old = page.getByRole("article", { name: "Sheet From Before" });
      const shown = (card) => card.locator(".ls-builder-stats > div").filter({ has: page.getByText("Initiative", { exact: true }) }).locator("dd");
      await expect(shown(old)).toHaveText("+6", { timeout: 20000 });
      await old.getByRole("button", { name: "Level up / edit" }).click();
      await goToStep(host, "Review");
      await expect(host.getByRole("region", { name: "Review" })).toContainText("Initiative on the sheet +6 → +4: an earlier version of the builder counted Dexterity twice.");
      await host.getByRole("button", { name: "Save build", exact: true }).click();
      await expect(shown(page.getByRole("article", { name: "Sheet From Before" }))).toHaveText("+4", { timeout: 20000 });
      // Saved the new way, there is nothing more to say.
      await page.getByRole("article", { name: "Sheet From Before" }).getByRole("button", { name: "Level up / edit" }).click();
      await goToStep(host, "Review");
      await expect(host.getByRole("region", { name: "Review" })).not.toContainText("Initiative on the sheet");
    }
    await context.close();
  }

  // 2. The home page links to it.
  {
    const page = await browser.newPage();
    await page.goto(origin + "/welcome", { waitUntil: "domcontentloaded" });
    const section = page.getByRole("region", { name: /Build a 5E character/ });
    await section.getByRole("link", { name: "Build a character", exact: true }).click();
    await expect(page).toHaveURL(/\/character-builder$/);
    await page.close();
  }

  // 3. A disposable account saves it.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, extraHTTPHeaders: { "cf-connecting-ip": "192.0.2.241" } });
    const r = await context.request.post(origin + "/api/account/auth/sign-up/email", {
      headers: { origin },
      data: { email: `builder-${Date.now()}@example.com`, name: "Builder", password: "disposable builder test password" },
    });
    assert.equal(r.status(), 200);
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(origin + "/character-builder", { waitUntil: "domcontentloaded" });
    const card = await buildFighter(page);
    await card.getByRole("button", { name: "Save to my account" }).click();
    await expect(card.getByRole("status")).toContainText("Mira Ashfall is in My characters");
    await expect(page.getByRole("region", { name: "Saved to your account" }).getByText("Mira Ashfall")).toBeVisible();
    const library = await (await context.request.get(origin + "/api/account/sheets", { headers: { origin } })).json();
    assert.deepEqual(library.characters.map((c) => [c.body.name, c.campaign_code]), [["Mira Ashfall", ""]]);
    await page.screenshot({ path: `${out}/saved.png` });
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log("Public character builder audit passed.");
} finally {
  await browser.close();
}
