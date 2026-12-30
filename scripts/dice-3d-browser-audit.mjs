// 3D dice (owner request 2026-11-06) in a disposable device campaign: a guest opens the first
// party character's sheet and rolls from the dice tray and a quick roll. For d20, d100, 2d6, d4,
// d8, d10, d12 and a d20 with advantage, the dice appear, settle, and the caption shows exactly
// the recorded total (the same as the written result), with no "[dice]" mismatch warning from the
// library's own reading of the faces, or, when the library lands on other faces (audit G2), the
// dice hidden and only the caption shown. The page stays clickable while dice roll, Close dice and
// Escape clear them, "Show 3D dice" off and reduced motion show none, and a 390 px phone never
// scrolls sideways. DICE_SOAK=200 adds that many extra rolls and reports how often the library
// missed (a manual soak; CI does not set it). Never targets a real campaign.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { openApplication, continueIntoApp } from "./title-screen-navigation.mjs";
const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const out = "test-results/dice-3d";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
  // Software WebGL so the dice render on CI runners without a GPU.
  args: ["--no-sandbox", "--use-gl=swiftshader", "--enable-unsafe-swiftshader"],
});
const errors = [];
const warnings = [];
const overlay = (page, state) => page.locator(`.dice-roll-overlay[data-${state}="true"]`);
// A caption reads "Name · Roll: 22 (19 + 3)"; a written result reads "Name rolled 22 for …".
const total = (text) => Number(/(?:: | rolled | recorded )(-?\d+)/.exec(text ?? "")?.[1]);
/**
 * The caption of the next throw this page settles. Settled dice clear themselves after 2.6 s, so
 * it is armed before the click and caught even if the dice clear before it is read (audit G3).
 */
const settledCaption = (page) => {
  const seen = page
    .waitForFunction(
      () => {
        const overlay = document.querySelector('.dice-roll-overlay[data-settled="true"]');
        const text = overlay?.querySelector(".dice-roll-caption span")?.textContent;
        return text ? { text, hidden: overlay.getAttribute("data-mismatch") === "true" } : null;
      },
      null,
      { polling: 100, timeout: 45000 },
    )
    .then((handle) => handle.jsonValue());
  seen.catch(() => {}); // reported where it is awaited
  return seen;
};

async function sheet(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.text().startsWith("[dice]") && warnings.push(m.text()));
  await openApplication(page, origin + "/party");
  await page.locator(".role-chip:enabled").waitFor();
  await page.locator(".quire-dawn").waitFor({ state: "hidden" });
  await page.locator(".party-profile").first().getByRole("link", { name: "Open sheet", exact: true }).click();
  await continueIntoApp(page);
  await page.getByRole("button", { name: "Edit sheet", exact: true }).click();
  return page;
}

async function trayRoll(page, formula) {
  await page.getByLabel("Dice formula", { exact: true }).fill(formula);
  const before = warnings.length;
  const settledSaw = settledCaption(page);
  await page.getByRole("button", { name: "Roll dice", exact: true }).click();
  const { text: caption, hidden } = await settledSaw;
  const written = await page.locator("form p[role=status]").textContent();
  assert.equal(total(caption), total(written), `${formula}: caption "${caption}" vs "${written}"`);
  // Dice that landed on other faces are hidden; the caption still states the recorded roll (G2).
  const missed = warnings.length > before;
  assert.equal(hidden, missed, `${formula}: dice hidden exactly when they missed the recorded faces`);
  if (missed) misses.push(warnings.at(-1));
  return caption;
}
const misses = [];

try {
  for (const width of [1280, 390]) {
    const context = await browser.newContext({ viewport: { width, height: width < 400 ? 844 : 860 } });
    await context.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
    const page = await sheet(context);
    for (const formula of ["1d20+3", "1d100", "2d6+1", "1d4", "1d8", "1d10", "1d12"]) {
      const caption = await trayRoll(page, formula);
      // Close dice straight after the settled caption is read: a slow screenshot first could
      // outlive the 2.6 s settled state and take the button with it (audit G3, 2026-11-10).
      await page.getByRole("button", { name: "Close dice", exact: true }).click();
      await overlay(page, "open").waitFor({ state: "detached" }).catch(() => {});
      assert.equal(await overlay(page, "open").count(), 0, "Close dice clears the dice");
      if (formula === "1d100") assert.match(caption, /\(\d+\)$/);
      await page.screenshot({ path: `${out}/${width}-${formula.replace(/\W/g, "_")}.png` });
    }
    // The page stays usable while dice are in the air: a second roll replaces the first.
    await page.getByLabel("Dice formula", { exact: true }).fill("3d6");
    await page.getByRole("button", { name: "Roll dice", exact: true }).click();
    await overlay(page, "open").waitFor();
    await page.getByLabel("Dice formula", { exact: true }).fill("1d20");
    await page.getByRole("button", { name: "Roll dice", exact: true }).click();
    await overlay(page, "settled").waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await overlay(page, "open").count(), 0, "Escape clears the dice");
    // Advantage from a quick roll: two d20s, the caption brackets the one discarded.
    await page.locator(".quick-roll select").first().selectOption("advantage");
    const advantageSaw = settledCaption(page);
    await page.locator(".quick-roll button").first().click();
    const adv = (await advantageSaw)?.text;
    assert.match(adv ?? "", /\(\d+\) \+ \d+|\d+ \+ \(\d+\)/, adv);
    assert.match(adv ?? "", /advantage\)$/);
    assert.equal(total(adv), Number((await page.locator(".quick-roll output").first().textContent())?.match(/ (?:rolled|recorded) (-?\d+) for /)?.[1]));
    assert.ok(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), `${width}: no sideways scroll`);
    await page.screenshot({ path: `${out}/${width}-advantage.png` });
    await page.keyboard.press("Escape");
    await context.close();
  }
  // Show 3D dice off: the roll is recorded as before, with no dice.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    await context.addInitScript(() => {
      localStorage.setItem("quire.guide.offer.v3", "seen");
      const prefs = JSON.parse(localStorage.getItem("quire.prefs.v1") || "{}");
      localStorage.setItem("quire.prefs.v1", JSON.stringify({ ...prefs, diceAnimation: false }));
    });
    const page = await sheet(context);
    await page.getByLabel("Dice formula", { exact: true }).fill("1d20");
    await page.getByRole("button", { name: "Roll dice", exact: true }).click();
    await page.locator("form p[role=status]").waitFor();
    await page.waitForTimeout(1500);
    assert.equal(await overlay(page, "open").count(), 0, "setting off: no dice");
    await context.close();
  }
  // Reduced motion: no dice.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, reducedMotion: "reduce" });
    await context.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
    const page = await sheet(context);
    await page.getByLabel("Dice formula", { exact: true }).fill("1d20");
    await page.getByRole("button", { name: "Roll dice", exact: true }).click();
    await page.locator("form p[role=status]").waitFor();
    await page.waitForTimeout(1500);
    assert.equal(await overlay(page, "open").count(), 0, "reduced motion: no dice");
    await context.close();
  }
  const soak = Number(process.env.DICE_SOAK || 0);
  if (soak > 0) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    await context.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
    const page = await sheet(context);
    const formulas = ["1d20+3", "2d6", "1d100", "1d4", "3d8", "1d12", "4d6", "1d10"];
    const start = misses.length;
    for (let i = 0; i < soak; i++) {
      await trayRoll(page, formulas[i % formulas.length]);
      await page.keyboard.press("Escape");
    }
    console.log(`SOAK: ${misses.length - start} of ${soak} throws landed on other faces and were hidden.`);
    for (const m of misses.slice(start)) console.log(`  ${m}`);
    await context.close();
  }
  assert.deepEqual(errors, []);
  // A miss is a library display fault, handled by hiding the dice (checked per roll above). Report
  // it without failing the audit: the recorded roll and the caption are right either way.
  if (misses.length) console.log(`NOTE: ${misses.length} throw(s) landed on other faces; the dice were hidden.`);
  console.log("PASS: 3D dice for d4, d6, d8, d10, d12, d20, d100 and advantage match the recorded rolls; Close dice, Escape, setting off and reduced motion; no sideways scroll at 390 px.");
} finally {
  await browser.close();
}
