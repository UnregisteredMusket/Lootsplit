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
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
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
  // Review takes the personal details (owner, 2026-12-29: "The builder doesn't allow the user to
  // fill out alignment, ideals, bonds, player name, flaws, or personality traits").
  const details = host.getByRole("group", { name: "Personality & background", exact: true });
  await details.getByRole("textbox", { name: "Player name", exact: true }).fill("Sam");
  await details.getByRole("combobox", { name: "Alignment", exact: true }).selectOption("Lawful Good");
  await details.getByRole("textbox", { name: "Personality traits", exact: true }).fill("Counts everything twice.\nHums while working.");
  await details.getByRole("textbox", { name: "Ideals", exact: true }).fill("The watch keeps its word.");
  await details.getByRole("textbox", { name: "Bonds", exact: true }).fill("My old unit.");
  await details.getByRole("textbox", { name: "Flaws", exact: true }).fill("Can’t leave a door unlocked…");
  // What was typed stays as typed, a space at the end included (the next word needs it).
  await details.getByRole("textbox", { name: "Ideals", exact: true }).press("End");
  await details.getByRole("textbox", { name: "Ideals", exact: true }).pressSequentially(" Always.");
  await expect(details.getByRole("textbox", { name: "Ideals", exact: true })).toHaveValue("The watch keeps its word. Always.");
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
    // The personal details are labelled lines of the sheet's Personality & background text.
    assert.equal(file.description, "Player: Sam\nAlignment: Lawful Good\nTrait: Counts everything twice.\nTrait: Hums while working.\nIdeal: The watch keeps its word. Always.\nBond: My old unit.\nFlaw: Can’t leave a door unlocked…");
    assert.equal(file.source.includes("Counts everything"), false, "the saved build doesn't keep a second copy");
    // The fillable PDF sheet (2026-12-28) downloads, and Open a character file reads it back whole.
    const [pdf] = await Promise.all([page.waitForEvent("download"), card.getByRole("button", { name: "Download PDF sheet" }).click()]);
    assert.equal(pdf.suggestedFilename(), "Mira_Ashfall-character.pdf");
    const pdfPath = await pdf.path();
    assert.equal((await readFile(pdfPath)).subarray(0, 5).toString(), "%PDF-");
    {
      // The PDF's own boxes hold them, in characters every reader draws, and its emblem is the
      // kobold mark (owner, 2026-12-29: "should use this logo").
      const bytes = await readFile(pdfPath);
      assert.equal(bytes.toString("latin1").split("/Subtype /Image").length - 1, 2, `${width}: the kobold mark and its mask`);
      const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
      const box = {};
      for (const [name, entries] of await doc.getFieldObjects()) box[name] = entries.find((e) => typeof e.value === "string" && e.value)?.value;
      assert.deepEqual(
        [box.PlayerName, box.Alignment, box.PersonalityTraits, box.Ideals, box.Bonds, box.Flaws],
        ["Sam", "Lawful Good", "Counts everything twice.\nHums while working.", "The watch keeps its word. Always.", "My old unit.", "Can't leave a door unlocked..."],
      );
    }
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
    assert.ok(printed.includes(" · Lawful Good · Player: Sam</p>"), "alignment and player on the printed sheet");
    assert.ok(printed.includes("<h2>Personality &amp; background</h2>") && printed.includes("<th>Bonds</th>"), "personal details on the printed sheet");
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
  {
    // 4. A Wizard on a phone (owner, 2026-12-29: "You can select more than you are supposed to
    //    and in this example I can't easily differentiate between a cantrip and spell"): a list
    //    stops at its number, and cantrips sit in their own box apart from the levelled spells.
    const context = await browser.newContext({ viewport: { width: 390, height: 900 } });
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(origin + "/character-builder", { waitUntil: "domcontentloaded" });
    const host = page.locator(".ls-builder-host");
    await expect(host.getByRole("button", { name: "Next: Class and level", exact: true })).toBeVisible({ timeout: 20000 });
    await goToStep(host, "Class and level");
    await host.getByRole("button", { name: "Choose Wizard", exact: true }).click();
    // Class skills: two, then the others close until one is unticked.
    const skills = host.getByRole("group", { name: /^Wizard skills: choose 2/ });
    await skills.getByRole("checkbox", { name: "Arcana", exact: true }).check();
    await skills.getByRole("checkbox", { name: "History", exact: true }).check();
    await expect(skills.getByRole("checkbox", { name: "Insight", exact: true })).toBeDisabled();
    await skills.getByRole("checkbox", { name: "History", exact: true }).uncheck();
    await skills.getByRole("checkbox", { name: "Insight", exact: true }).check();
    await expect(skills.getByRole("checkbox", { name: "History", exact: true })).toBeDisabled();
    await goToStep(host, "Spells");
    const cantrips = host.getByRole("group", { name: "Wizard cantrips", exact: true });
    await expect(cantrips.getByRole("heading")).toHaveText("Cantrips 0 of 3 chosen");
    for (const name of ["Fire Bolt", "Light", "Mage Hand"]) await cantrips.getByRole("checkbox", { name: new RegExp(`^${name}`) }).check();
    await expect(cantrips.getByRole("heading")).toHaveText("Cantrips 3 of 3 chosen");
    await expect(cantrips.getByRole("status")).toHaveText("Untick one to choose another.");
    const mending = cantrips.getByRole("checkbox", { name: /^Mending/ });
    await expect(mending).toBeDisabled();
    // Its full text can still be read; it can't be chosen from there either.
    await cantrips.getByRole("button", { name: "Read more about Mending", exact: true }).click();
    const more = page.getByRole("dialog", { name: "Mending", exact: true });
    await expect(more).toBeVisible();
    await expect(more.getByRole("button", { name: "Choose Mending", exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(more).toHaveCount(0);
    // Levelled spells are counted on their own and aren't closed by the cantrips. A Wizard writes
    // them in the spellbook (six at level 1) and prepares from it (four): each stops at its number.
    const book = host.getByRole("heading", { name: /^Spellbook/ });
    const prepared = host.getByRole("heading", { name: /^Prepared spells/ });
    await expect(book).toHaveText("Spellbook 0 of 6 chosen");
    await expect(prepared).toHaveText("Prepared spells 0 of 4 chosen");
    const level1 = host.getByRole("group", { name: "Wizard level 1", exact: true });
    const inBook = (name) => level1.getByRole("checkbox", { name: `${name}, in the spellbook`, exact: true });
    const isPrepared = (name) => level1.getByRole("checkbox", { name: `${name}, prepared`, exact: true });
    const written = ["Alarm", "Burning Hands", "Charm Person", "Detect Magic", "Mage Armor", "Magic Missile"];
    for (const name of written) await inBook(name).check();
    await expect(book).toHaveText("Spellbook 6 of 6 chosen");
    await expect(inBook("Shield")).toBeDisabled();
    // Writing a spell in prepares nothing, and a spell outside the book has no Prepared tick.
    await expect(prepared).toHaveText("Prepared spells 0 of 4 chosen");
    await expect(isPrepared("Shield")).toHaveCount(0);
    for (const name of written.slice(0, 4)) await isPrepared(name).check();
    await expect(prepared).toHaveText("Prepared spells 4 of 4 chosen");
    await expect(isPrepared("Mage Armor")).toBeDisabled();
    await expect(level1.locator("..").getByRole("status")).toHaveText(["Untick one to choose another.", "Untick one to choose another."]);
    // A spell that would have to be written into a full book can't be chosen from Read more.
    await level1.getByRole("button", { name: "Read more about Shield", exact: true }).click();
    const shield = page.getByRole("dialog", { name: "Shield", exact: true });
    await expect(shield).toBeVisible();
    await expect(shield.getByRole("button", { name: "Choose Shield", exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(shield).toHaveCount(0);
    await expect(host.getByRole("group", { name: /^Wizard 1: 3 of 3 cantrips · 4 of 4 prepared spells · 6 of 6 in the spellbook/ })).toBeVisible();
    // A spell taken out of the book is no longer prepared, and both lists open again.
    await inBook("Alarm").uncheck();
    await expect(book).toHaveText("Spellbook 5 of 6 chosen");
    await expect(prepared).toHaveText("Prepared spells 3 of 4 chosen");
    await expect(inBook("Shield")).toBeEnabled();
    await expect(isPrepared("Mage Armor")).toBeEnabled();
    await inBook("Shield").check();
    await isPrepared("Shield").check();
    await expect(host.getByRole("group", { name: /^Wizard 1: 3 of 3 cantrips · 4 of 4 prepared spells · 6 of 6 in the spellbook/ })).toBeVisible();
    await cantrips.getByRole("checkbox", { name: /^Light/ }).uncheck();
    await expect(mending).toBeEnabled();
    await expect(cantrips.getByRole("status")).toHaveCount(0);
    // Told apart at a glance: cantrip chips are squared, in a tinted box; spells are pills.
    const shape = (chip) => chip.evaluate((e) => [getComputedStyle(e).borderTopLeftRadius, getComputedStyle(e.closest(".cb-spells")).backgroundColor]);
    const [cantripChip, spellChip] = [await shape(cantrips.locator(".cb-chip").first()), await shape(level1.locator(".cb-chip").first())];
    assert.notEqual(cantripChip[0], spellChip[0], "cantrip and spell chips differ in shape");
    assert.notEqual(cantripChip[1], spellChip[1], "the cantrips' box is tinted");
    assert.equal(await sideways(page), false, "390: the Spells step fits");
    await cantrips.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${out}/spells-390.png` });
    await context.close();
  }
  {
    // 5. Subclasses on a phone (owner, 2026-12-29: "Only 1 subclass is available for each
    //    class."): the SRD's one, the third-party books' with the 2024 class, and one the player
    //    names and writes.
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(origin + "/character-builder", { waitUntil: "domcontentloaded" });
    const host = page.locator(".ls-builder-host");
    await expect(host.getByRole("button", { name: "Next: Class and level", exact: true })).toBeVisible({ timeout: 20000 });
    await goToStep(host, "Class and level");
    await host.getByRole("button", { name: "Choose Fighter", exact: true }).click();
    // A 2024 class chooses its subclass at level 3: nothing to choose before then.
    await expect(host.getByRole("list", { name: "Fighter subclass", exact: true })).toHaveCount(0);
    await host.getByRole("spinbutton", { name: "Levels" }).fill("3");
    const subs = host.getByRole("list", { name: "Fighter subclass", exact: true });
    await expect(subs.getByRole("listitem")).toHaveText([/^Champion/, /^Your own subclass/]);
    await expect(host.getByText("The System Reference Document has one Fighter subclass.")).toBeVisible();
    // The books are one tap away, and their subclasses say which rules they were written for.
    await host.getByRole("button", { name: "Also offer the third-party books", exact: true }).click();
    const legionary = subs.getByRole("listitem", { name: "Legionary (Tome of Heroes)", exact: true });
    await expect(legionary).toBeVisible({ timeout: 20000 });
    await expect(legionary).toContainText("Written for the 2014 rules");
    assert.ok((await subs.getByRole("listitem").count()) >= 8, "the books add Fighter subclasses");
    await expect(host.getByText("The System Reference Document has one Fighter subclass.")).toHaveCount(0);
    await legionary.getByRole("button", { name: "Read more about Legionary (Tome of Heroes)", exact: true }).click();
    const more = page.getByRole("dialog", { name: "Legionary (Tome of Heroes)", exact: true });
    await expect(more).toContainText("Fighter subclass · written for the 2014 rules");
    await expect(more).toContainText("With the 2024 rules");
    await more.getByRole("button", { name: "Choose Legionary", exact: true }).click();
    await expect(legionary.getByRole("button", { name: "Legionary (Tome of Heroes) ✓", exact: true })).toHaveAttribute("aria-pressed", "true");
    await goToStep(host, "Review");
    const review = host.getByRole("region", { name: "Review", exact: true });
    await expect(review).toContainText("Legionary was written for the 2014 rules' Fighter. Here it is taken at level 3, with everything it gives before then; where it repeats something this Fighter already has, the DM decides.");
    // Your own subclass: named and written here, on the sheet as written, and never called checked.
    await goToStep(host, "Class and level");
    await subs.getByRole("button", { name: "Choose Your own subclass", exact: true }).click();
    const own = host.getByRole("group", { name: "Your own Fighter subclass", exact: true });
    await expect(legionary.getByRole("button", { name: "Choose Legionary (Tome of Heroes)", exact: true })).toHaveAttribute("aria-pressed", "false");
    await own.getByRole("textbox", { name: "Subclass name", exact: true }).fill("Battle Dancer");
    await own.getByRole("textbox", { name: "Subclass features", exact: true }).fill("Level 3, Rhythm: add your Charisma modifier to initiative.");
    assert.equal(await sideways(page), false, "390: the subclass choices fit");
    await own.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${out}/own-subclass-390.png` });
    await goToStep(host, "Review");
    await expect(review).toContainText("Battle Dancer is the player's own Fighter subclass: the builder can't check it.");
    await expect(review).not.toContainText("Legionary was written for");
    // The summary names the class with the player's subclass.
    await expect(host.getByText(/Fighter \(Battle Dancer\) 3/).first()).toBeAttached();
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log("Public character builder audit passed.");
} finally {
  await browser.close();
}
