// Map review round 1 (owner, 2026-12-24: linking maps "is done through multiple settings menus and
// can be cumbersome/ confusing. I would suggest using the radial wheel UI or a toolbar"): on a
// disposable device campaign, Link a map here from the map menu adds a door on each map and marks
// the inn as inside the keep; Pin a record here pins an NPC from one search; the door's place card
// changes its name and who sees it, then removes it; on a phone the wheel's outer ring offers both;
// a player gets neither. Never targets a real campaign.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { expect } from "playwright/test";
import { openApplication } from "./title-screen-navigation.mjs";
import { journalOf, noSidewaysScroll, openKeep, seatAs, seedKeep, settle, squarePoint } from "./map-tokens-fixture.mjs";

const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const out = (process.env.AUDIT_RESULTS_DIR || "test-results") + "/map-link-wheel";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
const errors = [];
const seed = (page) =>
  seedKeep(page, {
    npcs: [{ id: "bram-smith", name: "Bram the Smith" }],
    extraMaps: [
      { id: "inn", name: "The Gilded Tankard", type: "battle", locationId: "testville", visible: true, anchors: [], markers: [] },
      { id: "forest", name: "Whisperwood", type: "regional", locationId: "testville", visible: true, anchors: [], markers: [] },
    ],
  });
const mapOf = async (page, id) => (await journalOf(page)).world.maps.find((m) => m.id === id);

async function open(viewport, touch = false) {
  const context = await browser.newContext({ viewport, ...(touch ? { hasTouch: true, isMobile: true } : {}) });
  await context.addInitScript(() => {
    localStorage.setItem("quire.guide.offer.v3", "seen");
    localStorage.setItem("lootsplit.map.toolNames.v1", "hidden");
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await openApplication(page, origin + "/maps");
  await seed(page);
  return { context, page };
}

try {
  // 1. Desktop: right-click › Link a map here…
  {
    const { context, page } = await open({ width: 1280, height: 800 });
    await openKeep(page, origin);
    const menu = page.locator(".map-context-menu");
    const rightClick = async (column, row) => {
      await settle(page);
      const p = await squarePoint(page, column, row);
      await page.mouse.click(p.x, p.y, { button: "right" });
    };
    await rightClick(5.5, 5.5);
    await menu.getByRole("menuitem", { name: /Link a map here/ }).click();
    const panel = page.getByRole("dialog", { name: "Link a map here" });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("searchbox", { name: "Search maps" })).toBeFocused();
    await panel.getByRole("searchbox", { name: "Search maps" }).fill("tank");
    await expect(panel.getByRole("radio")).toHaveCount(1);
    await panel.getByText("The Gilded Tankard", { exact: true }).click();
    await expect(panel.getByRole("checkbox", { name: /Two-way/ })).toBeChecked();
    await panel.getByRole("checkbox", { name: "The Gilded Tankard is inside The Old Keep" }).check();
    await page.screenshot({ path: `${out}/link-desktop.png` });
    await panel.getByRole("button", { name: "Link to The Gilded Tankard" }).click();
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Linked to The Gilded Tankard" })).toBeVisible();
    await expect(panel).toHaveCount(0);
    const keep = await mapOf(page, "keep"),
      inn = await mapOf(page, "inn");
    assert.equal(keep.connected.links.length, 1);
    const door = keep.connected.links[0];
    assert.deepEqual([door.targetMapId, door.label, door.visibility], ["inn", "The Gilded Tankard", "party"]);
    assert.ok(Math.abs(door.x - 5.5 / 28) < 0.02 && Math.abs(door.y - 5.5 / 18) < 0.02, `door where it was held: ${door.x}, ${door.y}`);
    assert.deepEqual(inn.connected.links.map((l) => [l.targetMapId, l.label, l.x, l.y]), [["keep", "The Old Keep", 0.5, 0.5]]);
    assert.equal(inn.connected.parentMapId, "keep");

    // 2. Pin a record here: one search across records.
    await rightClick(20.5, 4.5);
    await menu.getByRole("menuitem", { name: /Pin a record here/ }).click();
    const pin = page.getByRole("dialog", { name: "Pin here" });
    await pin.getByRole("searchbox").fill("bram");
    await expect(pin.getByRole("region", { name: "NPCs" })).toBeVisible();
    await pin.getByText("Bram the Smith", { exact: true }).click();
    await pin.getByRole("button", { name: "Pin Bram the Smith here" }).click();
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Pinned Bram the Smith here." })).toBeVisible();
    const pinned = (await mapOf(page, "keep")).connected.placements;
    assert.deepEqual(pinned.map((p) => [p.record.kind, p.record.id, p.visibility]), [["npc", "bram-smith", "party"]]);

    // 3. The door's place card: rename, DM only, then remove.
    await settle(page);
    const frame = page.getByRole("region", { name: "Map workspace", exact: true });
    // A click goes through the door, as before; a right-click (or a hold on a phone) opens its card.
    await frame.getByRole("button", { name: /^Map: / }).first().click({ button: "right" });
    const details = frame.getByRole("region", { name: "Map record details", exact: true });
    await details.getByText("Door settings").click();
    await details.getByRole("textbox", { name: "Door name" }).fill("Tavern door");
    await details.getByRole("checkbox", { name: "DM only" }).check();
    await details.getByRole("button", { name: "Save door" }).click();
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Door saved." })).toBeVisible();
    await expect.poll(async () => (await mapOf(page, "keep")).connected.links.map((l) => [l.label, l.visibility])).toEqual([["Tavern door", "dm"]]);
    await page.screenshot({ path: `${out}/door-settings.png` });
    await details.getByRole("button", { name: "Remove door…" }).click();
    await details.getByRole("button", { name: "Confirm remove" }).click();
    await expect.poll(async () => (await mapOf(page, "keep")).connected.links.length).toBe(0);
    assert.equal((await mapOf(page, "inn")).connected.links.length, 1, "the inn keeps its own door");
    await context.close();
  }

  // 4. Phone: the wheel's outer ring has Link map and Pin here, and the panel fits.
  {
    const { context, page } = await open({ width: 390, height: 844 }, true);
    await openKeep(page, origin);
    const cdp = await context.newCDPSession(page);
    const touch = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((p) => ({ radiusX: 1, radiusY: 1, ...p })) });
    const box = await page.getByRole("region", { name: "Interactive campaign map", exact: true }).boundingBox();
    const at = { x: box.x + box.width * 0.3, y: box.y + box.height * 0.35 };
    await touch("touchStart", [at]);
    await page.waitForTimeout(700);
    await touch("touchEnd", []);
    await page.waitForTimeout(350);
    await expect(page.locator('.map-radial [data-slice="link-map"]')).toBeVisible();
    await expect(page.locator('.map-radial [data-slice="pin-here"]')).toBeVisible();
    await page.locator('.map-radial [data-slice="link-map"]').tap();
    const panel = page.getByRole("dialog", { name: "Link a map here" });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("radio")).toHaveCount(2);
    assert.ok(await noSidewaysScroll(page), "no sideways scroll on a phone");
    await page.screenshot({ path: `${out}/link-phone.png` });
    await panel.getByText("The Gilded Tankard", { exact: true }).click();
    await panel.getByRole("button", { name: "Link to The Gilded Tankard" }).click();
    await expect(panel).toHaveCount(0);
    // Holding the new door opens its card (with Door settings), not the wheel or the inn.
    await settle(page);
    const door = await page.getByRole("button", { name: /^Map: / }).first().boundingBox();
    const c = { x: door.x + door.width / 2, y: door.y + door.height / 2 };
    await touch("touchStart", [c]);
    await page.waitForTimeout(750);
    await touch("touchEnd", []);
    await page.waitForTimeout(300);
    await expect(page.locator(".map-radial")).toHaveCount(0);
    await expect(page.getByText("Door settings")).toBeVisible();
    assert.match(page.url(), /map=keep/);
    await page.screenshot({ path: `${out}/door-hold-phone.png` });
    await context.close();
  }

  // 5. A player's menu has neither.
  {
    const { context, page } = await open({ width: 1280, height: 800 });
    await seatAs(page, ["mira"]);
    await openKeep(page, origin);
    const p = await squarePoint(page, 5.5, 5.5);
    await page.mouse.click(p.x, p.y, { button: "right" });
    const menu = page.locator(".map-context-menu");
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: /Link a map|Pin a record/ })).toHaveCount(0);
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log("map link wheel audit passed");
} finally {
  await browser.close();
}
