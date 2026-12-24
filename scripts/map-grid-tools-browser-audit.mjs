// Grid tools and the table camera on the map (owner, 2026-12-24): on a map with no grid, Size
// grid from a square works out the whole map's grid from one square; a map smaller than the mat
// opens the Camera area box, which is saved on this device; on a battle map the owner's Table
// camera button and the C key open the camera over the map and snap (Chromium's fake camera).
// A disposable owner account and device campaign; never targets a real campaign.
import { chromium } from "playwright";
import { expect } from "playwright/test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { localAccountDb } from "./account-dev-db.mjs";
import { openApplication } from "./title-screen-navigation.mjs";
import { journalOf, openKeep, seatAs, seedKeep, settle } from "./map-tokens-fixture.mjs";

const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(origin)) throw Error("Disposable local development only");
const out = (process.env.AUDIT_RESULTS_DIR || "test-results") + "/map-grid-tools";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
  args: ["--no-sandbox", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
});
const DB = localAccountDb("data/account-dev.sqlite");
const errors = [];
const mapOf = async (page, id) => (await journalOf(page)).world.maps.find((m) => m.id === id);

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.grantPermissions(["camera"], { origin });
  await context.addInitScript(() => {
    localStorage.setItem("quire.guide.offer.v3", "seen");
    localStorage.setItem("lootsplit.map.toolNames.v1", "hidden");
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  const signup = await context.request.post(origin + "/api/account/auth/sign-up/email", {
    headers: { origin },
    data: { email: `grid-owner-${Date.now()}@example.com`, password: "disposable test password only", name: "Grid Owner" },
  });
  assert.equal(signup.status(), 200);
  await DB.prepare("INSERT INTO site_roles VALUES (?,'owner',?)").bind((await signup.json()).user.id, Date.now()).run();
  await openApplication(page, origin + "/maps");
  await seedKeep(page, { extraMaps: [{ id: "city", name: "City-Testville", type: "city", locationId: "testville", visible: true, anchors: [], markers: [] }] });
  await seatAs(page);

  // 1. No grid: Size grid from a square, at 44 px squares (the picture's own squares).
  await openKeep(page, origin, "city");
  const region = page.getByRole("region", { name: "Interactive campaign map", exact: true });
  const box = await region.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: "right" });
  await page.locator(".map-context-menu").getByRole("menuitem", { name: /Size grid from a square/ }).click();
  const square = page.getByRole("slider", { name: /Marker square/ });
  await expect(square).toBeVisible();
  await square.focus();
  // It starts at a twentieth of the width (1232 px image: 62 px); 18 steps of one pixel down.
  for (let i = 0; i < 18; i++) await page.keyboard.press("-");
  await expect(square).toHaveAttribute("aria-valuenow", "44");
  await page.screenshot({ path: `${out}/square.png` });
  await page.getByRole("group", { name: "Size from a square" }).getByRole("button", { name: "Apply grid", exact: true }).click();
  await expect.poll(async () => !!(await mapOf(page, "city")).grid).toBe(true);
  const grid = (await mapOf(page, "city")).grid;
  assert.ok([27, 28].includes(grid.columns) && [17, 18].includes(grid.rows), `${grid.columns} × ${grid.rows}`);
  assert.ok(Math.abs((grid.width * 1232) / grid.columns - 43.6) < 0.6, "44 px squares");
  // The new grid is shown (grid mode on, lines drawn).
  assert.equal((await mapOf(page, "city")).tabletop?.snap, true);
  await expect(page.locator(".map-tile-grid")).toBeVisible();

  // 2. The map is smaller than the 60 × 24 mat: the Camera area box opens; save it.
  const area = page.getByRole("group", { name: "Camera area", exact: true });
  await expect(area).toContainText("The map is smaller than the mat");
  await page.screenshot({ path: `${out}/camera-area.png` });
  await area.getByRole("button", { name: "Save area", exact: true }).click();
  await expect(page.getByText(new RegExp(`Camera area saved: ${grid.columns} × ${grid.rows} squares`))).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("lootsplit.table-camera.v1.city")));
  assert.deepEqual(saved.area, { column: 0, row: 0, columns: grid.columns, rows: grid.rows });

  // 3. A battle map: the Table camera button, then C snaps through the fake camera.
  await openKeep(page, origin);
  await settle(page);
  await expect(page.getByRole("button", { name: /Table camera/ }).first()).toBeVisible();
  await region.focus();
  await page.keyboard.press("c");
  const panel = page.getByRole("dialog", { name: "Table camera" });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("heading", { name: "What the camera found" })).toBeVisible({ timeout: 20000 });
  await expect(panel.getByRole("application", { name: /Camera grid/ })).toBeVisible();
  await page.screenshot({ path: `${out}/camera-panel.png` });
  await panel.getByRole("button", { name: "Close Table camera" }).click();
  await expect(panel).toHaveCount(0);

  // 4. Grid display from the menu switches the lines off and on.
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: "right" });
  const menu = page.locator(".map-context-menu");
  await expect(menu.getByRole("menuitem", { name: /Grid display/ })).toContainText("on");
  await menu.getByRole("menuitem", { name: /Grid display/ }).click();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: "right" });
  await expect(menu.getByRole("menuitem", { name: /Grid display/ })).toContainText("off");
  await page.keyboard.press("Escape");
  assert.deepEqual(errors, []);
  console.log("map-grid-tools: passed");
} finally {
  await browser.close();
}
