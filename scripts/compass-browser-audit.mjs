// The compass Home, die button and overlay (claude/compass-home-design.md) in a disposable device
// campaign seeded with the synthetic "Wayfarers" fixture, as the DM and as a player, at 900 (a
// tablet, below the desktop line) and 390 px. At 1280 and 1920 px (desktop) it checks the opposite:
// the classic layout whatever the device setting (owner, 2026-12-11; compassLayout in compass-prefs.ts). Covers: areas fan out their screens and a tap opens one; dragging the die to a screen
// with a mouse and with touch events; the die button (tap = Home, hold = pick up, Compass = overlay); the dial;
// sheet sections opening in place for a player; players are offered no DM-only screen; and
// Classic UI mode bringing the tab bar back. Never targets a real campaign.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { expect } from "playwright/test";
import { continueIntoApp, openApplication } from "./title-screen-navigation.mjs";
import { buildWayfarers } from "./product-screenshot-fixture.mjs";

const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
if (!["localhost", "127.0.0.1"].includes(new URL(origin).hostname))
  throw Error("The compass audit changes a disposable campaign; run it only locally.");
const out = `${process.env.AUDIT_RESULTS_DIR || "test-results"}/compass`;
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
  args: ["--no-sandbox"],
});
const table = buildWayfarers();
const VIEWS = [
  { width: 900, height: 1200 },
  { width: 390, height: 844 },
];
const noOverflow = async (page, label) =>
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
    false,
    `${label}: the page scrolls sideways`,
  );
/** The screen position of a point of the 400 × 400 compass drawing. */
async function at(compass, x, y) {
  const box = await compass.boundingBox();
  return { x: box.x + (x / 400) * box.width, y: box.y + (y / 400) * box.height };
}
const polar = (r, degrees) => [200 + r * Math.cos((degrees * Math.PI) / 180), 200 + r * Math.sin((degrees * Math.PI) / 180)];
/** Drag the die out to an area (by index) and, when `screenAngle` is given, on to the outer ring. */
async function dragDie(page, compass, areaAngle, screenAngle) {
  await compass.scrollIntoViewIfNeeded();
  const start = await at(compass, 200, 200);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  const inner = await at(compass, ...polar(100, areaAngle));
  await page.mouse.move(inner.x, inner.y, { steps: 8 });
  await page.waitForTimeout(60);
  if (screenAngle !== undefined) {
    const outer = await at(compass, ...polar(160, areaAngle));
    await page.mouse.move(outer.x, outer.y, { steps: 6 });
    await page.waitForTimeout(60);
    const end = await at(compass, ...polar(160, screenAngle));
    await page.mouse.move(end.x, end.y, { steps: 6 });
    await page.waitForTimeout(60);
  }
}
/** Back on Home: the compass is there and the Desk has finished loading under it. */
async function home(page, compass) {
  await expect(compass).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(300);
}
async function open(context, role) {
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openApplication(page, origin + "/", { waitUntil: "networkidle" });
  await page.evaluate(
    async ({ t, role }) => {
      const { applyCloudTable } = await import("/src/lib/quire/economy.ts");
      await applyCloudTable(t);
      if (role === "player") {
        const { setSeat } = await import("/src/lib/quire/table.ts");
        setSeat({ role: "player", purseIds: [t.purses.find((p) => p.kind === "character").id] });
      }
    },
    { t: table, role },
  );
  return { page, errors };
}
// Phones and tablets say so in their user agent; a browser that says it is a computer (a phone's
// "Desktop site") gets the classic layout (owner, 2026-12-12), so narrow views use these.
const PHONE_UA = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const TABLET_UA = "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const deviceUa = (view) => (view.width < 600 ? { userAgent: PHONE_UA } : view.width < 1024 ? { userAgent: TABLET_UA } : {});
const newContext = (view, prefs) =>
  browser
    .newContext({
      viewport: view,
      ...deviceUa(view),
      isMobile: view.width < 600,
      hasTouch: view.width < 600,
      reducedMotion: "reduce",
      serviceWorkers: "block",
    })
    .then(async (context) => {
      await context.addInitScript((p) => {
        localStorage.setItem("quire.guide.offer.v3", "seen");
        if (!localStorage.getItem("quire.prefs.v1")) localStorage.setItem("quire.prefs.v1", JSON.stringify(p));
      }, prefs);
      return context;
    });

try {
  // ---- Desktop keeps the classic layout, even with the compass chosen on this device: the
  // sidebar, the classic Desk and Home, no compass and no die button. Only the overall layout is
  // split; each screen is shared, so a page's own content is the same on both.
  for (const view of [{ width: 1280, height: 900 }, { width: 1920, height: 1080 }]) {
    for (const role of ["dm", "player"]) {
      const label = `desktop ${view.width}px ${role}`;
      console.log(label);
      for (const prefs of [{ compassHome: true }, null]) {
        const context = prefs
          ? await newContext(view, prefs)
          : await browser.newContext({ viewport: view, reducedMotion: "reduce", serviceWorkers: "block" }).then(async (c) => {
              await c.addInitScript(() => {
                localStorage.setItem("quire.guide.offer.v3", "seen");
                localStorage.setItem("lootsplit.audit.untouched-layout", "1");
              });
              return c;
            });
        const { page, errors } = await open(context, role);
        const sidebar = page.locator("aside").filter({ has: page.getByRole("link", { name: "Lootsplitter" }) });
        await expect(sidebar).toBeVisible();
        await expect(page.locator("svg.compass")).toHaveCount(0);
        await expect(page.locator(".die-button")).toHaveCount(0);
        if (role === "dm") await expect(page.getByRole("heading", { name: "Desk", level: 1 })).toBeVisible();
        await page.goto(origin + "/market");
        await continueIntoApp(page);
        await expect(page.getByRole("heading", { name: "Market", level: 1 })).toBeVisible();
        await expect(page.locator(".die-button")).toHaveCount(0);
        await expect(sidebar).toBeVisible();
        await noOverflow(page, label);
        if (prefs) await page.screenshot({ path: `${out}/desktop-${role}-${view.width}.png` });
        assert.deepEqual(errors, [], `${label}: no page errors`);
        await context.close();
      }
    }
  }

  for (const view of VIEWS) {
    const label = `${view.width}px`;
    console.log(label);
    const phone = view.width < 600;

    // ---- Classic UI mode, once chosen, is the layout as it was: no compass, the tab bar back.
    {
      const context = await newContext(view, { compassHome: false });
      const { page, errors } = await open(context, "dm");
      await expect(page.getByRole("heading", { name: "Desk", level: 1 })).toBeVisible();
      await expect(page.locator("svg.compass")).toHaveCount(0);
      await expect(page.locator(".die-button")).toHaveCount(0);
      await expect(page.locator("nav.loot-tabbar")).toHaveCount(1);
      assert.deepEqual(errors, [], `${label} classic: no page errors`);
      await context.close();
    }
    // ---- A phone or tablet browser set to its desktop site says it is a computer: the classic
    // layout, even with the compass chosen (owner, 2026-12-12: "Go by what the browser says").
    {
      const context = await browser.newContext({ viewport: view, reducedMotion: "reduce", serviceWorkers: "block" });
      await context.addInitScript(() => {
        localStorage.setItem("quire.guide.offer.v3", "seen");
        localStorage.setItem("quire.prefs.v1", JSON.stringify({ compassHome: true }));
      });
      const { page, errors } = await open(context, "dm");
      await expect(page.getByRole("heading", { name: "Desk", level: 1 })).toBeVisible();
      await expect(page.locator("svg.compass")).toHaveCount(0);
      await expect(page.locator(".die-button")).toHaveCount(0);
      assert.deepEqual(errors, [], `${label} desktop site: no page errors`);
      await context.close();
    }
    // ---- A device that has never chosen gets the compass. The shared helpers choose Classic
    // for audits unless this marker says to leave the layout untouched.
    {
      const context = await browser.newContext({ viewport: view, ...deviceUa(view), reducedMotion: "reduce", serviceWorkers: "block" });
      await context.addInitScript(() => {
        localStorage.setItem("quire.guide.offer.v3", "seen");
        localStorage.setItem("lootsplit.audit.untouched-layout", "1");
      });
      const { page, errors } = await open(context, "dm");
      await expect(page.locator(".compass-section svg.compass")).toBeVisible();
      await expect(page.locator("nav.loot-tabbar")).toHaveCount(0);
      assert.equal(await page.evaluate(() => localStorage.getItem("quire.prefs.v1")), null, `${label}: nothing chose a layout`);
      assert.deepEqual(errors, [], `${label} default: no page errors`);
      await context.close();
    }

    // ---- The DM's Desk.
    {
      const context = await newContext(view, { compassHome: true });
      const { page, errors } = await open(context, "dm");
      const compass = page.locator(".compass-section svg.compass");
      await expect(compass).toBeVisible();
      await expect(page.locator("nav.loot-tabbar")).toHaveCount(0);
      await expect(page.locator(".die-button")).toHaveCount(0); // Home has the compass itself
      await expect(compass.locator(".compass-area")).toHaveCount(9);
      // Everything the Desk had is still below the compass.
      await expect(page.getByRole("heading", { name: "Desk", level: 1 })).toBeVisible();
      // The Desk's own menus are left out: the compass reaches every screen. Its information stays.
      await expect(page.getByRole("heading", { name: "Campaign tools" })).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Multiplayer settings", exact: true })).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Information" })).toHaveCount(1);
      await expect(page.locator(".compass-preview")).toHaveCount(0);
      await noOverflow(page, `${label} DM desk`);

      // Tapping an area fans out its screens; tapping a screen opens it.
      await compass.locator('[data-area-id="treasury"]').click();
      // Six since the access audit (owner, 2026-12-17): Ships sits beside Property.
      await expect(compass.locator(".compass-screen")).toHaveCount(6);
      await expect(compass.locator('.compass-screen[data-screen="ships"]')).toHaveCount(1);
      await page.screenshot({ path: `${out}/dm-desk-${view.width}.png` });
      // Tapping the open area again closes its fan.
      await compass.locator('[data-area-id="treasury"]').click();
      await expect(compass.locator(".compass-screen")).toHaveCount(0);
      await compass.locator('[data-area-id="treasury"]').click();
      await compass.locator('[data-screen="bank"]').click();
      await expect(page).toHaveURL(/\/features\/bank/);
      await page.locator(".die-button").click();
      await home(page, compass);

      // Keyboard: an area opens with Enter, its screens are reachable, Escape closes the fan.
      await compass.locator('[data-area-id="story"]').focus();
      await page.keyboard.press("Enter");
      await expect(compass.locator(".compass-screen")).toHaveCount(2);
      await compass.locator('[data-screen="quests"]').focus();
      await page.keyboard.press("Escape");
      await expect(compass.locator(".compass-screen")).toHaveCount(0);

      // Dragging the die to an area and out to a screen opens it. Story is area 6 of 9 (150°);
      // its two screens sit either side of that.
      await dragDie(page, compass, -90 + 6 * 40, -90 + 6 * 40 - 15);
      await expect(compass.locator(".compass-callout text")).toHaveText("Quests");
      await expect(compass.locator('[data-screen="quests"]')).toHaveClass(/is-hover/);
      await page.mouse.up();
      await expect(page).toHaveURL(/\/features\/quests/);
      // The same drag with a finger (touch events, as on a phone): the page must not take the
      // gesture as a scroll, and letting go on the screen opens it.
      if (phone) {
        await page.locator(".die-button").click();
        await home(page, compass);
        await compass.scrollIntoViewIfNeeded();
        const cdp = await context.newCDPSession(page);
        const touch = (type, at) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [{ x: at.x, y: at.y, id: 1 }] : [] });
        const angle = -90 + 6 * 40;
        const scrolled = await page.evaluate(() => scrollY);
        await touch("touchStart", await at(compass, 200, 200));
        for (let r = 10; r <= 160; r += 10) {
          await touch("touchMove", await at(compass, ...polar(r, angle)));
          await page.waitForTimeout(20);
        }
        await touch("touchMove", await at(compass, ...polar(160, angle + 15)));
        await page.waitForTimeout(60);
        await expect(compass.locator(".compass-callout text")).toHaveText("Journal");
        assert.equal(await page.evaluate(() => scrollY), scrolled, `${label}: dragging the die does not scroll the page`);
        await touch("touchEnd");
        await expect(page).toHaveURL(/\/features\/journal/);
        // Press and hold the die button with a finger, carry it, let go: the compass opens.
        const button = await page.locator(".die-button").boundingBox();
        const centre = { x: button.x + button.width / 2, y: button.y + button.height / 2 };
        await touch("touchStart", centre);
        await page.waitForTimeout(450);
        await expect(page.locator(".die-fly")).toHaveCount(1);
        for (let k = 1; k <= 6; k++) {
          await touch("touchMove", { x: centre.x, y: centre.y - k * 50 });
          await page.waitForTimeout(20);
        }
        await touch("touchEnd");
        const touched = page.getByRole("dialog", { name: "Compass" });
        await expect(touched).toBeVisible();
        await expect(page).toHaveURL(/\/features\/journal/);
        // A finger tap on a screen in the overlay opens it.
        await touched.locator('[data-area-id="story"]').tap();
        await touched.locator('[data-screen="quests"]').tap();
        await expect(page).toHaveURL(/\/features\/quests/);
        // And a finger tap on the die button goes Home.
        await page.locator(".die-button").tap();
        await home(page, compass);
        await compass.locator('[data-area-id="story"]').tap();
        await compass.locator('[data-screen="quests"]').tap();
        await expect(page).toHaveURL(/\/features\/quests/);
      }

      // On a page: the die button instead of the tab bar.
      const die = page.locator(".die-button");
      await expect(die).toBeVisible();
      await expect(page.locator("nav.loot-tabbar")).toHaveCount(0);
      await noOverflow(page, `${label} DM page`);
      // The Compass button opens the overlay; Escape closes it and nothing navigates.
      await page.getByRole("button", { name: "Compass", exact: true }).click();
      const overlay = page.getByRole("dialog", { name: "Compass" });
      await expect(overlay).toBeVisible();
      await page.screenshot({ path: `${out}/dm-overlay-${view.width}.png` });
      // Quests is already one of the six shortcuts.
      await expect(overlay.getByRole("button", { name: "★ On your dial: Quests" })).toBeDisabled();
      await page.keyboard.press("Escape");
      await expect(overlay).toHaveCount(0);
      await expect(page).toHaveURL(/\/features\/quests/);
      // Android Back closes the overlay like any other dialog.
      await page.getByRole("button", { name: "Compass", exact: true }).click();
      await expect(overlay).toBeVisible();
      assert.equal(
        await page.evaluate(async () => (await import("/src/lib/mobile/back-chain.ts")).androidBackStep()),
        true,
        `${label}: Back consumes the compass overlay`,
      );
      await expect(overlay).toHaveCount(0);
      // In the overlay a tap opens the screen (no preview there).
      await page.getByRole("button", { name: "Compass", exact: true }).click();
      await overlay.locator('[data-area-id="world"]').click();
      await overlay.locator('[data-screen="maps"]').click();
      await expect(page).toHaveURL(/\/maps/);
      await expect(overlay).toHaveCount(0);

      // Maps fills the page and keeps its own controls: no die button there, as it had no tab bar.
      await expect(page.locator(".maps-shell")).toHaveCount(1);
      await expect(page.locator(".die-button")).toHaveCount(0);

      // Press and hold picks the die up; letting go rolls it to the middle and opens the compass.
      await page.goto(origin + "/market");
      await continueIntoApp(page);
      await expect(die).toBeVisible();
      const box = await die.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(450);
      await expect(page.locator(".die-fly")).toHaveCount(1);
      await page.mouse.move(view.width / 2, 200, { steps: 5 });
      await page.mouse.up();
      await expect(overlay).toBeVisible();
      await expect(page.locator(".die-fly")).toHaveCount(0);
      await expect(page).toHaveURL(/\/market/);
      // Market is on the dial already; Journal is not, and can be pinned from its own page.
      await expect(overlay.getByRole("button", { name: "★ On your dial: Shops" })).toBeDisabled();
      await overlay.locator('[data-area-id="story"]').click();
      await overlay.locator('[data-screen="journal"]').click();
      await expect(page).toHaveURL(/\/features\/journal/);
      await page.getByRole("button", { name: "Compass", exact: true }).click();
      await overlay.getByRole("button", { name: "☆ Pin to dial: Journal" }).click();
      await expect(overlay.getByRole("button", { name: "★ On your dial: Journal" })).toBeDisabled();
      assert.equal(
        await page.evaluate(() => JSON.parse(localStorage.getItem("lootsplit.compass-dial.v1.dm"))[0]),
        "journal",
      );
      // Tapping outside closes it.
      await overlay.click({ position: { x: 5, y: 5 } });
      await expect(overlay).toHaveCount(0);
      // A tap on the die button goes Home.
      await die.click();
      await expect(page.locator(".compass-section svg.compass")).toBeVisible();
      await expect(page.locator(".die-button")).toHaveCount(0);

      // Settings: the dial can be turned off; Classic UI mode brings the old layout back.
      await page.getByRole("button", { name: /Settings & Management/ }).first().click();
      const settings = page.getByRole("dialog", { name: "Settings & Management" });
      await settings.getByLabel("Shortcut dial round the compass").uncheck();
      await expect(page.locator(".compass-dialhit")).toHaveCount(0);
      await settings.getByLabel("Shortcut dial round the compass").check();
      await settings.getByLabel("Dial shortcut 2").selectOption("review");
      assert.equal(
        await page.evaluate(() => JSON.parse(localStorage.getItem("lootsplit.compass-dial.v1.dm"))[1]),
        "review",
      );
      await settings.getByLabel("Classic UI mode").check();
      await expect(page.locator("svg.compass")).toHaveCount(0);
      await expect(page.locator("nav.loot-tabbar")).toHaveCount(1);
      await page.keyboard.press("Escape");
      await expect(settings).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Desk", level: 1 })).toBeVisible();
      assert.deepEqual(errors, [], `${label} DM: no page errors`);
      await context.close();
    }

    // ---- A player's Home.
    {
      const context = await newContext(view, { compassHome: true });
      const { page, errors } = await open(context, "player");
      const compass = page.locator(".compass-section svg.compass");
      await expect(compass).toBeVisible();
      await expect(compass.locator(".compass-area")).toHaveCount(6);
      await expect(page.locator(".compass-preview")).toHaveCount(0); // previews are the DM's
      await expect(page.locator("nav.loot-tabbar")).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Home", level: 1 })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Your services" })).toHaveCount(0); // the compass has them
      await expect(page.getByRole("heading", { name: "Your character" }).or(page.getByText("Your character", { exact: true })).first()).toBeVisible();
      await noOverflow(page, `${label} player home`);
      // No area offers a DM-only screen.
      const offered = [];
      for (const id of ["character", "gear", "money", "world", "story", "campaign"]) {
        await compass.locator(`[data-area-id="${id}"]`).click();
        offered.push(...(await compass.locator(".compass-screen").evaluateAll((list) => list.map((el) => el.dataset.screen))));
      }
      for (const dmOnly of ["time", "review", "financial", "reports", "shops", "music", "visibility", "encounters", "display"])
        assert.ok(!offered.includes(dmOnly), `${label}: a player is not offered ${dmOnly}`);
      assert.ok(offered.includes("quests") && offered.includes("sheet-skills"), `${label}: player screens ${offered}`);

      // A Character screen opens in place: the sheet on Home shows that section.
      await compass.locator('[data-area-id="character"]').click();
      await compass.locator('[data-screen="sheet-skills"]').click();
      await expect(page.getByRole("tab", { name: "Skills", exact: true }).first()).toHaveAttribute("aria-selected", "true");
      await expect(page.getByRole("tab", { name: "Skills", exact: true }).first()).toBeInViewport();
      await expect(page).toHaveURL(/\/(\?view=home)?$/);
      // The die opens the dice tray of that sheet.
      await compass.scrollIntoViewIfNeeded();
      const centre = await at(compass, 200, 200);
      await page.mouse.click(centre.x, centre.y);
      await expect(page.locator("#dice")).toBeFocused();
      await page.screenshot({ path: `${out}/player-home-${view.width}.png` });

      // The dial: tapping a name opens that shortcut. Slot 3 (Quest log) is at the bottom.
      await compass.scrollIntoViewIfNeeded();
      // Close any open fan first so the dial is showing.
      if (await compass.locator(".compass-screen").count()) await compass.locator(".compass-area.is-active").click();
      const quests = await at(compass, ...polar(163, 90));
      await page.mouse.click(quests.x, quests.y);
      await expect(page).toHaveURL(/\/features\/quests/);
      await expect(page.locator(".die-button")).toBeVisible();
      // From another page a sheet section still lands on Home with that section showing.
      await page.getByRole("button", { name: "Compass", exact: true }).click();
      const overlay = page.getByRole("dialog", { name: "Compass" });
      await overlay.locator('[data-area-id="character"]').click();
      await overlay.locator('[data-screen="sheet-spells"]').click();
      await expect(page).toHaveURL(/\/(\?view=home)?$/);
      await expect(page.getByRole("tab", { name: "Spells", exact: true }).first()).toHaveAttribute("aria-selected", "true");
      await expect(page.getByRole("tab", { name: "Spells", exact: true }).first()).toBeInViewport();
      if (phone) await page.screenshot({ path: `${out}/player-sheet-${view.width}.png` });
      assert.deepEqual(errors, [], `${label} player: no page errors`);
      await context.close();
    }
  }
  // ---- Access audit (owner, 2026-12-17): Ships, Places, Services and Favorites are named on
  // the compass with classic sidebar counterparts, and nothing new was added to a page.
  {
    const phoneView = { width: 390, height: 844 };
    const context = await newContext(phoneView, { compassHome: true });
    const { page, errors } = await open(context, "dm");
    const compass = page.locator(".compass-section svg.compass");
    await home(page, compass);
    await compass.locator('[data-area-id="treasury"]').click();
    await compass.locator('.compass-screen[data-screen="ships"]').click();
    await expect(page).toHaveURL(/\/features\/properties(\?[^#]*)?#ships$/);
    await expect(page.getByRole("heading", { name: "Ships", exact: true, level: 2 })).toBeVisible();
    // Pin to dial on a feature screen in the compass layout (Pin to Desk stays in classic).
    await expect(page.getByRole("button", { name: /^(Pin to dial|On your dial)$/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Pin to Desk/ })).toHaveCount(0);
    await noOverflow(page, "access: Ships");
    await page.screenshot({ path: `${out}/access-ships-390.png` });
    await page.getByRole("button", { name: "Compass", exact: true }).click();
    const overlay = page.getByRole("dialog", { name: "Compass" });
    await overlay.locator('[data-area-id="market"]').click();
    await overlay.locator('[data-screen="places"]').click();
    await expect(page).toHaveURL(/\/market\?view=settings[^#]*#market-locations$/);
    assert.deepEqual(errors, [], "access DM: no page errors");
    await context.close();
  }
  {
    const context = await newContext({ width: 390, height: 844 }, { compassHome: true });
    const { page, errors } = await open(context, "player");
    const compass = page.locator(".compass-section svg.compass");
    await home(page, compass);
    await compass.locator('[data-area-id="world"]').click();
    await expect(compass.locator('.compass-screen[data-screen="services"]')).toHaveCount(1);
    await compass.locator('.compass-screen[data-screen="services"]').click();
    await expect(page).toHaveURL(/\/maps\?here=services/);
    assert.deepEqual(errors, [], "access player: no page errors");
    await context.close();
  }
  for (const role of ["dm", "player"]) {
    const context = await newContext({ width: 1366, height: 900 }, { compassHome: true });
    const { page, errors } = await open(context, role);
    const side = page.locator("aside, nav").filter({ has: page.getByRole("link", { name: "Ships →", exact: true }) }).first();
    await expect(side).toBeVisible();
    for (const name of role === "dm" ? ["Ships →", "Places →"] : ["Ships →", "Services →", "Favorites →"])
      await expect(page.getByRole("link", { name, exact: true }).first()).toBeVisible();
    if (role === "player") await expect(page.getByRole("link", { name: "Places →", exact: true })).toHaveCount(0);
    await page.goto(origin + "/features/properties");
    await expect(page.getByRole("button", { name: /Pin to dial/ })).toHaveCount(0);
    await page.screenshot({ path: `${out}/access-sidebar-${role}-1366.png` });
    assert.deepEqual(errors, [], `access classic ${role}: no page errors`);
    await context.close();
  }
  console.log("Compass audit passed.");
} finally {
  await browser.close();
}
