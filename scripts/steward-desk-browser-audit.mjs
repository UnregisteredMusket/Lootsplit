// The Steward's Desk frame (Concept A of the owner's desktop design review, 2027-01-02: "build
// "concept A""), in a disposable device campaign seeded with the synthetic "Wayfarers" fixture:
// - a computer gets the classic layout until this device ticks Steward's Desk layout in
//   Settings & Management; unticked, the classic layout is back;
// - the rail is 230 px with the seven main screens one to a row, the four groups under them and
//   Settings & Management, My account and Website & downloads at its foot; the top bar is 72 px
//   with Search in words; nothing scrolls sideways at 1440, 1280 and 1024 px; the seven main
//   screens stay put, and at 1280 x 720 the four groups show under them without scrolling;
// - every link of the classic sidebar has a row in the rail (nothing is hidden by switching);
// - one row is the open screen: a group's screen takes the highlight from the main screens;
// - Search, the campaign and Settings & Management open what they open in the classic layout;
// - Split view narrows the rail to 76 px and gives both panes the same width;
// - a player's rail names no DM-only screen;
// - a phone never gets the frame, whatever the setting says.
// Never targets a real campaign.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { expect } from "playwright/test";
import { continueIntoApp, openApplication } from "./title-screen-navigation.mjs";
import { buildWayfarers } from "./product-screenshot-fixture.mjs";

const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
if (!["localhost", "127.0.0.1"].includes(new URL(origin).hostname))
  throw Error("The Steward's Desk audit changes a disposable campaign; run it only locally.");
const out = `${process.env.AUDIT_RESULTS_DIR || "test-results"}/steward-desk`;
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
const table = buildWayfarers();
const COMPUTER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const PHONE = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

/** Where a link goes, without the return address feature links carry. */
const destination = (href) => {
  const url = new URL(href, origin);
  url.searchParams.delete("from");
  url.searchParams.delete("book");
  return url.pathname + url.search + url.hash;
};
const box = (locator) => locator.evaluate((el) => (({ x, y, width, height }) => ({ x, y, width, height }))(el.getBoundingClientRect()));
const noSideways = async (page, label) =>
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: nothing scrolls sideways`);
async function start(context, path = "/") {
  await context.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openApplication(page, origin + "/", { waitUntil: "networkidle" });
  await page.evaluate(async (t) => {
    const { applyCloudTable } = await import("/src/lib/quire/economy.ts");
    await applyCloudTable(t);
  }, table);
  await page.goto(origin + path);
  await continueIntoApp(page);
  return { page, errors };
}
const go = async (page, path) => {
  await page.goto(origin + path);
  await continueIntoApp(page);
  await page.locator("#main").waitFor();
};
/** Quick settings › Steward's Desk layout, in Settings & Management. */
async function setFrame(page, on) {
  const settings = page.getByRole("button", { name: "Settings & Management", exact: true }).first();
  await settings.click();
  const quick = page.getByRole("region", { name: "Quick settings", exact: true });
  const tick = quick.getByRole("checkbox", { name: "Steward’s Desk layout", exact: true });
  if (on) await tick.check();
  else await tick.uncheck();
  await page.keyboard.press("Escape");
  await expect(quick).toHaveCount(0);
}

try {
  // --- A computer.
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, userAgent: COMPUTER, reducedMotion: "reduce", serviceWorkers: "block" });
    const { page, errors } = await start(context);
    const shell = page.locator(".loot-shell");
    const rail = page.locator(".steward-rail");
    const classic = page.locator("aside").filter({ hasText: "Your campaign companion" });

    // The classic layout is what a computer gets until this device chooses otherwise.
    await expect(page.getByRole("heading", { name: "Desk", exact: true, level: 1 })).toBeVisible();
    await expect(shell).not.toHaveClass(/steward-frame/);
    await expect(rail).toHaveCount(0);
    await expect(classic).toBeVisible();
    const classicLinks = [...new Set((await classic.locator("nav a[href]").evaluateAll((links) => links.map((a) => a.getAttribute("href")))).map(destination))];
    assert.ok(classicLinks.length >= 24, `the classic sidebar's links were read (${classicLinks.length})`);
    assert.equal((await page.evaluate(() => JSON.parse(localStorage.getItem("quire.prefs.v1") || "{}").stewardDesk)) ?? false, false, "the setting starts off");

    // Ticked in Quick settings, the frame changes at once and is kept on this device.
    await setFrame(page, true);
    await expect(shell).toHaveClass(/steward-frame/);
    await expect(rail).toBeVisible();
    await expect(classic).toHaveCount(0);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("quire.prefs.v1")).stewardDesk), true);

    // The concept's sizes: a 230 px rail and a 72 px bar (plus its rule), the page beside them.
    const railBox = await box(rail);
    assert.deepEqual([railBox.x, railBox.width, railBox.height], [0, 230, 900], "the rail is 230 px wide and as tall as the window");
    const bar = await box(page.locator(".loot-header"));
    assert.ok(bar.x === 230 && bar.height >= 72 && bar.height <= 74, `the top bar is 72 px beside the rail (${JSON.stringify(bar)})`);
    assert.equal((await box(page.locator("#main"))).x, 230);
    await noSideways(page, "Desk at 1440");

    // The seven main screens one to a row, then the four groups, then the foot.
    await expect(rail.locator(".steward-main .steward-row .loot-nav-label")).toHaveText(["Desk", "Encounters", "Party", "Market", "Quests", "Library", "Maps"]);
    const rowBoxes = await rail.locator(".steward-main .steward-row").evaluateAll((rows) => rows.map((r) => r.getBoundingClientRect()).map((b) => [Math.round(b.x), Math.round(b.width)]));
    assert.equal(new Set(rowBoxes.map((b) => b.join())).size, 1, "each main screen has a whole row of its own");
    await expect(rail.locator(".steward-group-toggle .steward-row-label")).toHaveText(["World", "Trade", "Records", "Table"]);
    await expect(rail.getByRole("button", { name: "Settings & Management", exact: true })).toBeVisible();
    await expect(rail.getByRole("link", { name: "My account", exact: true })).toHaveAttribute("href", "/account");
    await expect(rail.getByRole("link", { name: "Website & downloads ↗", exact: true })).toHaveAttribute("href", "/welcome");
    await expect(rail.locator(".steward-role")).toHaveText("Dungeon master");
    await expect(rail.getByRole("button", { name: /^Select campaign: / })).toBeVisible();
    // The Desk is the open screen: one highlighted row.
    await expect(rail.locator(".is-active, .is-current")).toHaveCount(1);
    await expect(rail.locator(".steward-row.is-active")).toContainText("Desk");
    // The top bar: Search in words; the campaign and the settings gear are in the rail, not here.
    const search = page.locator(".loot-header").getByRole("button", { name: /^Search \((Ctrl\+|⌘)K\)$/ });
    await expect(search).toContainText("Search");
    await expect(search).toContainText(/Ctrl K|⌘ K/);
    assert.ok((await box(search)).width >= 200, "Search is a wide button that says what it is");
    await expect(page.locator(".loot-header .campaign-switcher")).toHaveCount(0);
    await expect(page.locator(".loot-header .settings-trigger")).toHaveCount(0);
    await expect(page.locator(".loot-header").getByRole("link", { name: /^Messages/ })).toHaveAttribute("title", "Messages");
    await page.screenshot({ path: `${out}/dm-desk-1440.png` });

    // Nothing is hidden by switching: every link of the classic sidebar has a row in the rail.
    for (const toggle of await rail.locator(".steward-group-toggle").all()) if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
    const railLinks = (await rail.locator("a[href]").evaluateAll((links) => links.map((a) => a.getAttribute("href")))).map(destination);
    const missing = classicLinks.filter((href) => !railLinks.includes(href));
    assert.deepEqual(missing, [], "every classic sidebar link has a row in the rail");
    assert.equal(railLinks.filter((href) => href === "/features/quests").length, 1, "Quests is listed once");
    // The groups a person opened are remembered on this device; close them again.
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("lootsplit.steward.groups.v1"))), ["world", "trade", "records", "table"]);
    for (const toggle of await rail.locator(".steward-group-toggle").all()) await toggle.click();
    await expect(rail.locator(".steward-sublist:not([hidden])")).toHaveCount(0);

    // A group's screen: its group opens, it is the one highlighted row, and the page is its own.
    await rail.getByRole("button", { name: "Records", exact: true }).click();
    await rail.getByRole("link", { name: "Review Inbox", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Review Inbox", exact: true, level: 1 })).toBeVisible();
    await expect(rail.locator(".is-active, .is-current")).toHaveCount(1);
    await expect(rail.locator(".steward-sub.is-current")).toHaveText("Review Inbox");
    await expect(rail.locator('nav [aria-current="page"]')).toHaveText(["Review Inbox"]);
    await expect(rail.getByRole("button", { name: "Records", exact: true })).toHaveAttribute("aria-expanded", "true");
    await page.screenshot({ path: `${out}/dm-review-1440.png` });
    // Ships is Property Management's page at its own address: Ships is the row, not both.
    await go(page, "/features/properties#ships");
    await expect(rail.locator(".steward-sub.is-current")).toHaveText("Ships");
    await expect(rail.locator('nav [aria-current="page"]')).toHaveText(["Ships"]);
    // Places is on Market's page: Places takes the highlight from Market.
    await go(page, "/market?view=settings#market-locations");
    await expect(rail.locator(".steward-sub.is-current")).toHaveText("Places");
    await expect(rail.locator(".steward-row.is-active")).toHaveCount(0);
    await go(page, "/market");
    await expect(rail.locator(".steward-row.is-active")).toContainText("Market");
    await expect(rail.locator(".steward-sub.is-current")).toHaveCount(0);
    await noSideways(page, "Market at 1440");

    // Search, the campaign and Settings & Management open what they open in the classic layout.
    await search.click();
    await expect(page.getByRole("dialog").filter({ has: page.getByRole("combobox") }).first()).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("dialog").filter({ has: page.getByRole("combobox") }).first()).toBeVisible();
    await page.keyboard.press("Escape");
    await rail.getByRole("button", { name: /^Select campaign: / }).click();
    await expect(page.getByRole("dialog").first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await rail.getByRole("button", { name: "Settings & Management", exact: true }).click();
    await expect(page.getByRole("region", { name: "Quick settings", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");

    // A short window: at 1280 x 720 the four groups show under the seven main screens without
    // scrolling; at 1024 the frame still fits. An open group may scroll the groups, never the
    // main screens or the page.
    for (const [width, height] of [
      [1280, 720],
      [1024, 768],
    ]) {
      await page.setViewportSize({ width, height });
      await go(page, "/?view=home");
      await expect(rail).toBeVisible();
      // With its groups closed (Records was opened above and is remembered).
      for (const toggle of await rail.locator('.steward-group-toggle[aria-expanded="true"]').all()) await toggle.click();
      await expect(rail.locator(".steward-sublist:not([hidden])")).toHaveCount(0);
      const fits = await rail.locator(".steward-scroll").evaluate((el) => [el.scrollHeight, el.clientHeight]);
      assert.ok(fits[0] <= fits[1] + 1, `${width}x${height}: the groups show without scrolling (${fits})`);
      for (const row of await rail.locator(".steward-main .steward-row").all()) await expect(row).toBeInViewport({ ratio: 1 });
      const foot = await box(rail.locator(".steward-foot"));
      assert.ok(foot.y + foot.height <= height, `${width}x${height}: the foot is on screen`);
      await noSideways(page, `Desk at ${width}`);
      await go(page, "/features/review");
      await noSideways(page, `Review Inbox at ${width}`);
      await expect(rail.locator(".steward-sub.is-current")).toBeInViewport();
      for (const row of await rail.locator(".steward-main .steward-row").all()) await expect(row).toBeInViewport({ ratio: 1 }); // an open group never pushes them away
      await page.screenshot({ path: `${out}/dm-review-${width}.png` });
    }

    // Split view: the narrow rail, and two panes of the same width (they were 76 px short of
    // that in the classic layout since its rail stopped narrowing).
    await page.setViewportSize({ width: 1440, height: 900 });
    await go(page, "/market?beside=%2Fparty");
    const narrow = page.locator("aside.split-rail");
    await expect(narrow).toBeVisible();
    assert.equal(Math.round((await box(narrow)).width), 76, "Split view's rail is 76 px in this frame");
    await expect(rail).toHaveCount(0);
    await expect(page.locator(".loot-header .campaign-switcher")).toBeVisible(); // no room for it in the narrow rail
    await expect(page.locator(".loot-header .settings-trigger")).toBeVisible();
    await noSideways(page, "Split view at 1440");
    await page.screenshot({ path: `${out}/dm-split-1440.png` });
    await page.getByRole("button", { name: /^Close/ }).last().click();
    await expect(rail).toBeVisible();

    // A player's rail: their seven screens, their groups, and no DM-only screen.
    await page.evaluate(async () => {
      const { getSeat, setSeat } = await import("/src/lib/quire/table.ts");
      setSeat({ ...getSeat(), role: "player", purseIds: ["mira"], shopIds: ["lantern", "forge"], openedAt: Date.now() });
    });
    await go(page, "/?view=home");
    await expect(rail.locator(".steward-main .steward-row .loot-nav-label")).toHaveText(["Home", "Party & inventory", "Campaign", "Market", "Quests", "Library", "Maps"]);
    await expect(rail.locator(".steward-role")).toHaveText("Player");
    for (const toggle of await rail.locator(".steward-group-toggle").all()) if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
    const playerLinks = (await rail.locator("a[href]").evaluateAll((links) => links.map((a) => a.getAttribute("href")))).map(destination);
    for (const dmOnly of ["/features/review", "/features/reports", "/features/time", "/features/financial", "/features/shops", "/features/music", "/features/visibility", "/encounters", "/player-display"])
      assert.equal(playerLinks.includes(dmOnly), false, `a player's rail does not name ${dmOnly}`);
    for (const theirs of ["/features/finances", "/encounter", "/favorites", "/maps?here=services", "/features/properties#ships"])
      assert.ok(playerLinks.includes(theirs), `a player's rail has ${theirs}`);
    await page.screenshot({ path: `${out}/player-home-1440.png` });
    await page.evaluate(async () => {
      const { DM_SEAT, setSeat } = await import("/src/lib/quire/table.ts");
      setSeat(DM_SEAT);
    });
    await go(page, "/?view=home");

    // Unticked, the classic layout is back, with its own links.
    await setFrame(page, false);
    await expect(shell).not.toHaveClass(/steward-frame/);
    await expect(rail).toHaveCount(0);
    await expect(classic).toBeVisible();
    await expect(page.locator(".loot-header .campaign-switcher")).toBeVisible();
    assert.deepEqual(errors, [], "no page errors on a computer");
    await context.close();
    console.log("steward-desk computer: ok");
  }

  // --- A phone never gets the frame, whatever the setting says.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: PHONE, isMobile: true, hasTouch: true, reducedMotion: "reduce", serviceWorkers: "block" });
    await context.addInitScript(() => {
      if (sessionStorage.getItem("audit.prefs")) return;
      sessionStorage.setItem("audit.prefs", "1");
      const prefs = JSON.parse(localStorage.getItem("quire.prefs.v1") || "{}");
      localStorage.setItem("quire.prefs.v1", JSON.stringify({ ...prefs, stewardDesk: true, compassHome: true }));
      localStorage.setItem("lootsplit.audit.untouched-layout", "1");
    });
    const { page, errors } = await start(context, "/party");
    await expect(page.locator(".loot-shell")).not.toHaveClass(/steward-frame/);
    await expect(page.locator(".steward-rail")).toHaveCount(0);
    await expect(page.locator(".die-button")).toBeVisible(); // the compass layout, as before
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("quire.prefs.v1")).stewardDesk), true);
    await noSideways(page, "Party on a phone");
    assert.deepEqual(errors, [], "no page errors on a phone");
    await context.close();
    console.log("steward-desk phone: ok");
  }
  console.log("Steward's Desk browser audit passed.");
} finally {
  await browser.close();
}
