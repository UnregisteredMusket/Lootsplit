// Loot tables on the Loot & rewards tab (owner, 2026-12-18), in a disposable device campaign
// seeded with the synthetic "Wayfarers" fixture:
// - a table can name its die; results show their run of numbers and chance; a table that does
//   not cover its die is flagged and "Fit results to the die" makes it exact;
// - Save for reuse puts a copy on the campaign's "Saved loot tables" shelf, and another
//   encounter attaches it from there;
// - Regional loot table builds a table for a place from the catalog and the bundled SRD items
//   (no request leaves for Open5e), shows why each result was chosen, and attaches it covering
//   its die exactly; it is then rolled like any other table.
// Never targets a real campaign.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { expect } from "playwright/test";
import { continueIntoApp, openApplication } from "./title-screen-navigation.mjs";
import { autoAnswerThemedDialogs } from "./themed-dialogs.mjs";
import { buildWayfarers } from "./product-screenshot-fixture.mjs";

const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
if (!["localhost", "127.0.0.1"].includes(new URL(origin).hostname))
  throw Error("The loot tables audit changes a disposable campaign; run it only locally.");
const out = `${process.env.AUDIT_RESULTS_DIR || "test-results"}/loot-tables`;
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
const table = buildWayfarers();
try {
  for (const view of [
    { width: 390, height: 844 },
    { width: 1366, height: 900 },
  ]) {
    const label = `${view.width}px`;
    const context = await browser.newContext({ viewport: view, reducedMotion: "reduce", serviceWorkers: "block" });
    await context.addInitScript(() => {
      localStorage.setItem("quire.guide.offer.v3", "seen");
      if (!sessionStorage.getItem("audit.prefs")) {
        sessionStorage.setItem("audit.prefs", "1");
        const prefs = JSON.parse(localStorage.getItem("quire.prefs.v1") || "{}");
        localStorage.setItem("quire.prefs.v1", JSON.stringify({ ...prefs, compassHome: false, rollMode: "virtual" }));
      }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(45000);
    await autoAnswerThemedDialogs(page);
    const errors = [],
      open5e = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => r.url().includes("open5e.com") && open5e.push(r.url()));
    await openApplication(page, origin + "/", { waitUntil: "networkidle" });
    await page.evaluate(async (t) => {
      const { applyCloudTable } = await import("/src/lib/quire/economy.ts");
      await applyCloudTable(t);
    }, table);
    await page.goto(origin + "/encounters");
    await continueIntoApp(page);
    const lootTab = () => page.getByRole("tab", { name: /Loot & rewards/ }).or(page.getByRole("button", { name: /Loot & rewards/ })).first();
    const save = async () => {
      await page.getByRole("button", { name: "Save encounter", exact: true }).click();
      await expect(page.getByRole("button", { name: "Save encounter", exact: true })).toBeDisabled({ timeout: 20000 });
    };

    // --- A table with a die: flagged until its results cover the die.
    await page.getByRole("button", { name: "New encounter", exact: true }).click();
    await lootTab().click();
    await page.getByRole("button", { name: "Attach loot table", exact: true }).click();
    const first = page.locator("article.encounter-combatant", { has: page.getByLabel("Table name") }).first();
    await first.getByLabel("Table name").fill("Smugglers' cache");
    await first.getByLabel("Result name").first().fill("Silver flask");
    await first.getByRole("button", { name: "Add result", exact: true }).click();
    await first.getByLabel("Result name").nth(1).fill("Bolt of silk");
    await expect(first.locator(".loot-range").first()).toHaveText("1 · 50%");
    await first.locator(".loot-die select").selectOption("6");
    await expect(first.locator(".loot-die-flag")).toContainText("The results cover 1–2 of the d6: 3–6 have no result.");
    await first.getByRole("button", { name: "Fit results to the die", exact: true }).click();
    await expect(first.locator(".loot-die-flag")).toHaveCount(0);
    await expect(first.locator(".loot-range")).toHaveText(["1–3 · 50%", "4–6 · 50%"]);
    await first.getByLabel(/^Weight/).first().fill("5");
    await expect(first.locator(".loot-die-flag")).toContainText("need 8 numbers, more than a d6 has");
    await first.getByLabel(/^Weight/).first().fill("3");
    await expect(first.locator(".loot-die-flag")).toHaveCount(0);

    // --- Save for reuse: the shelf, then another encounter attaches it.
    await save();
    await first.getByRole("button", { name: "Save for reuse", exact: true }).click();
    await expect(page.getByText('"Smugglers\' cache" is saved for reuse under Saved loot tables.')).toBeVisible({ timeout: 20000 });
    await page.getByRole("button", { name: "New encounter", exact: true }).click();
    await lootTab().click();
    const saved = page.locator("label.loot-saved select");
    await expect(saved.locator("option")).toHaveText(["Choose a saved table", "Smugglers' cache (2 results, d6)"], { timeout: 20000 });
    await saved.selectOption({ index: 1 });
    const attached = page.locator("article.encounter-combatant", { has: page.getByLabel("Table name") });
    await expect(attached).toHaveCount(1);
    await expect(attached.first().getByLabel("Table name")).toHaveValue("Smugglers' cache");
    await expect(attached.first().locator(".loot-range")).toHaveText(["1–3 · 50%", "4–6 · 50%"]);

    // --- Regional loot table: built for the party's place, with reasons, from bundled data only.
    await page.getByRole("button", { name: "Regional loot table", exact: true }).click();
    const builder = page.getByRole("group", { name: "Regional loot table", exact: true });
    await expect(builder.locator("select").first()).toHaveValue("dock-ward"); // the party's place
    await builder.getByRole("button", { name: "Build table", exact: true }).click();
    const results = builder.locator(".loot-regional-results li");
    await expect(results).toHaveCount(10, { timeout: 30000 }); // a d20 holds ten results
    await expect(builder.locator(".loot-regional-basis")).toContainText("Treasure tier 1");
    await expect(builder.locator(".loot-regional-basis")).toContainText("coast");
    await expect(builder.locator(".loot-regional-basis")).toContainText("Dock Ward");
    const reasons = await results.locator("small").allInnerTexts();
    assert.ok(reasons.every((r) => /^(Common|Uncommon|Rare|Magic)/.test(r)), `${label}: each result names its rarity`);
    assert.ok(reasons.some((r) => /sold in Eastmarch|fits \w+ country|is traded here/.test(r)), `${label}: reasons are shown: ${reasons.join(" | ")}`);
    assert.ok(reasons.every((r) => !r.startsWith("Magic")), `${label}: no top-rarity items for a tier 1 table`);
    const lastRange = await results.last().locator(".loot-range").innerText();
    assert.ok(/(^|–)20$/.test(lastRange), `${label}: the results end at 20: ${lastRange}`);
    await page.screenshot({ path: `${out}/${label}-regional.png`, fullPage: true });
    await builder.getByRole("button", { name: "Attach this table", exact: true }).click();
    await expect(attached).toHaveCount(2);
    const regional = attached.nth(1);
    await expect(regional.getByLabel("Table name")).toHaveValue("Dock Ward loot");
    await expect(regional.locator(".loot-die select")).toHaveValue("20");
    await expect(regional.locator(".loot-die-flag")).toHaveCount(0);
    await expect(regional.getByLabel("Result name")).toHaveCount(10);

    // --- It rolls like any other table, on its d20.
    await save();
    await regional.getByRole("button", { name: "Roll saved loot table", exact: true }).click();
    await expect(regional.locator("select").last()).not.toHaveValue("", { timeout: 20000 });
    assert.deepEqual(open5e, [], `${label}: nothing is fetched from Open5e`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: no sideways scroll`);
    assert.deepEqual(errors, [], `${label}: page errors`);
    console.log(`loot-tables ${label}: ok`);
    await context.close();
  }
  console.log("Loot tables browser audit passed.");
} finally {
  await browser.close();
}
