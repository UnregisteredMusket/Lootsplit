// The Encounters start screen (proposal 6, owner 2026-12-22: "You may go ahead with 1 through 6"),
// on a device campaign at phone and computer widths:
// - with nothing saved it offers Quick encounter and New encounter, and says how to begin;
// - a saved draft is listed with its own Start encounter, which starts it and opens its tracker;
// - Back to saved encounters returns to the start screen, where a running encounter comes first,
//   with Open the Battle tracker (the tracker alone) and Encounter tools (everything open);
// - nothing is removed: the tabs, Save encounter and the rest are in the opened encounter.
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
  throw Error("The encounter start screen audit changes a disposable campaign; run it only locally.");
const out = `${process.env.AUDIT_RESULTS_DIR || "test-results"}/encounter-start`;
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
const table = buildWayfarers();
const party = table.purses.filter((p) => p.kind === "character" && p.sheet);
const hero = party[0];

try {
  for (const view of [
    { width: 390, height: 844 },
    { width: 1366, height: 900 },
  ]) {
    const label = `${view.width}px`;
    const phone = view.width < 1000;
    const context = await browser.newContext({ viewport: view, isMobile: phone, hasTouch: phone, reducedMotion: "reduce", serviceWorkers: "block" });
    await context.addInitScript(() => {
      localStorage.setItem("quire.guide.offer.v3", "seen");
      localStorage.setItem("lootsplit.audit.run-view-default", "1"); // the untouched default: the tracker alone
      if (!sessionStorage.getItem("audit.prefs")) {
        sessionStorage.setItem("audit.prefs", "1");
        const prefs = JSON.parse(localStorage.getItem("quire.prefs.v1") || "{}");
        localStorage.setItem("quire.prefs.v1", JSON.stringify({ ...prefs, compassHome: false }));
      }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(45000);
    await autoAnswerThemedDialogs(page);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await openApplication(page, origin + "/", { waitUntil: "networkidle" });
    await page.evaluate(async (t) => {
      const { applyCloudTable } = await import("/src/lib/quire/economy.ts");
      await applyCloudTable(t);
    }, table);
    await page.goto(origin + "/encounters");
    await continueIntoApp(page);

    const start = page.locator(".encounter-start");
    await expect(start.getByRole("button", { name: "Quick encounter", exact: true })).toBeVisible();
    await expect(start.getByRole("button", { name: "New encounter", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Set the scene", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Start encounter", exact: true })).toHaveCount(0);

    // A draft with the party in it, saved, then back to the start screen.
    await start.getByRole("button", { name: "New encounter", exact: true }).click();
    await page.getByRole("button", { name: "Import party members to encounter", exact: true }).first().click();
    await page.getByRole("group", { name: "Import party members to encounter", exact: true }).getByRole("button", { name: "Import", exact: true }).click();
    await page.getByRole("button", { name: "Save encounter", exact: true }).click();
    await page.getByText("Encounter saved.", { exact: true }).waitFor();
    // The four tabs are where they were, inside the opened encounter.
    await expect(page.getByRole("navigation", { name: "Encounter sections", exact: true }).getByRole("button")).toHaveText(["Battle tracker", "Builder & generator", "Loot & rewards", "Roll history"]);
    const back = page.getByRole("button", { name: "Back to saved encounters", exact: true });
    if (phone && !(await back.isVisible())) await page.getByRole("button", { name: /Save in/ }).click();
    await back.click();
    await expect(page.locator(".encounter-editor")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Set the scene", exact: true })).toHaveCount(0); // something is saved now
    const rows = page.locator(".encounter-layout.is-start .encounter-library-row");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("draft");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: the start screen fits the screen`);

    // Start encounter from the list: it starts as it stands and its tracker opens.
    await page.getByRole("button", { name: "Start encounter", exact: true }).click();
    const tracker = page.locator(".run-tracker");
    await tracker.waitFor();
    await expect(tracker.locator(".run-row")).toHaveCount(party.length);
    await tracker.getByRole("button", { name: "Next turn", exact: true }).click();

    // Back on the start screen the running encounter comes first.
    await page.locator(".run-strip").getByRole("button", { name: "Encounter tools", exact: true }).click();
    if (phone && !(await back.isVisible())) await page.getByRole("button", { name: /Save in/ }).click();
    await back.click();
    const running = page.getByRole("group", { name: /^Running: / });
    await expect(running).toHaveCount(1);
    await expect(running).toContainText("active");
    await expect(page.getByRole("button", { name: "Start encounter", exact: true })).toHaveCount(0); // it is running, not a draft
    await page.screenshot({ path: `${out}/${label}-start.png` });
    // Open the Battle tracker: the tracker alone.
    await running.getByRole("button", { name: "Open the Battle tracker", exact: true }).click();
    await tracker.waitFor();
    await expect(tracker.locator(".run-row.is-active")).toHaveCount(1); // where it was left
    await expect(page.getByRole("button", { name: "Save encounter", exact: true })).toBeHidden();
    // Encounter tools from the start screen: everything open.
    await page.locator(".run-strip").getByRole("button", { name: "Encounter tools", exact: true }).click();
    if (phone && !(await back.isVisible())) await page.getByRole("button", { name: /Save in/ }).click();
    await back.click();
    await running.getByRole("button", { name: "Encounter tools", exact: true }).click();
    await tracker.waitFor();
    await expect(page.getByRole("button", { name: "Save encounter", exact: true })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Encounter sections", exact: true }).getByRole("button")).toHaveText(["Battle tracker", "Builder & generator", "Loot & rewards", "Roll history"]);

    assert.deepEqual(errors, [], `${label}: no page errors`);
    await context.close();
    console.log(`encounter-start ${label}: ok`);
  }
  console.log("Encounter start screen browser audit passed.");
} finally {
  await browser.close();
}
