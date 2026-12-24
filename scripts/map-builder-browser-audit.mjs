// Map builder (owner, 2026-12-24): a DM builds a battle map in a disposable device campaign —
// a room, a door, a torch, a barrel, a label and a painted path — saves it, and the map gets the
// picture, a 12 × 8 grid, the walls and door as map walls and the torch as a light; the build is
// kept with the map and opens again for editing; a player seat can't open the builder. Also a
// world map start and the phone layout. Never targets a real campaign.
import { chromium } from "playwright";
import { expect } from "playwright/test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { continueIntoApp, openApplication, reloadApplication } from "./title-screen-navigation.mjs";
const go = async (page, url) => {
  await page.goto(url);
  await continueIntoApp(page);
};
import { journalOf, openKeep, seatAs, seedKeep } from "./map-tokens-fixture.mjs";
import { openMapSettings } from "./map-workspace-browser.mjs";

const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(origin)) throw Error("Disposable local development only");
const out = (process.env.AUDIT_RESULTS_DIR || "test-results") + "/map-builder";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined, args: ["--no-sandbox"] });
const errors = [];

/** Screen point of build pixel (x, y), from the fitted view the editor opens with. */
async function at(page, build, x, y) {
  const box = await page.getByRole("application", { name: /Map builder canvas/ }).boundingBox(),
    zoom = Math.min(box.width / build.width, box.height / build.height) * 0.92,
    ox = (box.width - build.width * zoom) / 2,
    oy = (box.height - build.height * zoom) / 2;
  return { x: box.x + ox + x * zoom, y: box.y + oy + y * zoom };
}
async function dragTo(page, build, a, b, steps = 8) {
  const p = await at(page, build, ...a),
    q = await at(page, build, ...b);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(q.x, q.y, { steps });
  await page.mouse.up();
}
async function tap(page, build, x, y) {
  const p = await at(page, build, x, y);
  await page.mouse.click(p.x, p.y);
}
const tool = (page, name) => page.getByRole("navigation", { name: "Map builder tools" }).getByRole("button", { name: new RegExp(`^${name}`) }).click();

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await openApplication(page, origin + "/maps");
  await seedKeep(page);
  await seatAs(page);

  // From Maps: Build a map.
  await openKeep(page, origin);
  await openMapSettings(page);
  await page.getByRole("button", { name: "Build a map", exact: true }).click();
  await expect(page).toHaveURL(/\/map-builder$/);
  await page.getByRole("heading", { name: "Build a map" }).waitFor();
  await page.getByLabel("Squares across").fill("12");
  await page.getByLabel("Squares down").fill("8");
  await page.getByRole("radio", { name: "Cave rock" }).click();
  await page.getByRole("button", { name: "Start building", exact: true }).click();
  const build = { width: 12 * 70, height: 8 * 70 };
  await page.getByRole("application", { name: /Map builder canvas/ }).waitFor();
  await page.waitForTimeout(400);
  await page.getByLabel("Map name").fill("Audit crypt");

  // A room from square (1, 1) to (7, 6), flagstones (the default floor).
  await expect(page.getByRole("button", { name: /^Room/ })).toHaveAttribute("aria-pressed", "true");
  await dragTo(page, build, [75, 72], [488, 418]);
  // A door in its bottom wall, squares 3–4.
  await tool(page, "Walls & doors");
  await page.getByRole("radio", { name: "Door", exact: true }).click();
  await dragTo(page, build, [212, 420], [278, 420]);
  // A torch and a barrel inside, a label above, grass painted outside.
  await tool(page, "Stamp");
  await page.getByRole("tab", { name: "Light", exact: true }).click();
  await page.getByRole("radio", { name: "Torch", exact: true }).click();
  await tap(page, build, 105, 105);
  await page.getByRole("tab", { name: "Furniture", exact: true }).click();
  await page.getByRole("radio", { name: "Barrel", exact: true }).click();
  await tap(page, build, 385, 315);
  await tool(page, "Label");
  await page.getByLabel("Label text").fill("Audit crypt");
  await tap(page, build, 280, 35);
  await tool(page, "Paint");
  await page.getByRole("radio", { name: "Grass", exact: true }).click();
  await dragTo(page, build, [600, 100], [780, 480], 12);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/editor-1280.png` });

  // Undo and redo the paint stroke.
  await page.getByRole("button", { name: /^Undo/ }).click();
  await page.getByRole("button", { name: /^Redo/ }).click();
  await page.getByText("Layers, grid and map", { exact: true }).click();
  await expect(page.getByRole("list", { name: "Layers" })).toContainText("Walls & doors (5)");
  await expect(page.getByRole("list", { name: "Layers" })).toContainText("Stamps (2)");

  // Save: the map gets the picture, the grid, walls (4 + door) and the torch's light.
  await page.getByRole("button", { name: /Save to map/ }).click();
  await expect(page.getByText(/Saved to Audit crypt/)).toBeVisible({ timeout: 20000 });
  await expect(page).toHaveURL(/\/map-builder\?map=/);

  const journal = await journalOf(page),
    map = journal.world.maps.find((m) => m.name === "Audit crypt");
  assert.ok(map, "the map was created");
  assert.equal(map.visible, false, "a new built map starts hidden");
  assert.match(map.image, /^data:image\/(webp|jpeg)/);
  assert.ok(map.image.length <= 500000);
  assert.deepEqual([map.grid.columns, map.grid.rows, map.grid.feetPerTile], [12, 8, 5]);
  const walls = map.tabletop.walls.filter((w) => w.id.startsWith("build-"));
  assert.equal(walls.length, 5);
  assert.equal(walls.filter((w) => w.kind === "door").length, 1);
  assert.equal(map.tabletop.lights.filter((l) => l.id.startsWith("build-")).length, 1);
  const saved = journal.mapBuilds.find((b) => b.mapId === map.id);
  assert.equal(saved.build.items.length, 10);

  // It opens again for editing, from the page or from Maps.
  await reloadApplication(page);
  await page.getByRole("application", { name: /Map builder canvas/ }).waitFor();
  await expect(page.getByLabel("Map name")).toHaveValue("Audit crypt");
  await openKeep(page, origin, map.id);
  await openMapSettings(page);
  await page.getByRole("button", { name: "Edit in map builder", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/map-builder\\?map=${map.id}`));
  await page.getByRole("application", { name: /Map builder canvas/ }).waitFor();

  // Select the barrel and delete it, then save again: walls stay five.
  await tool(page, "Select");
  await tap(page, build, 385, 315);
  await expect(page.getByLabel("Tool options")).toContainText("Barrel");
  await page.keyboard.press("Delete");
  await page.getByRole("button", { name: /Save to map/ }).click();
  await expect(page.getByText(/Saved to Audit crypt/)).toBeVisible({ timeout: 20000 });
  const again = await journalOf(page);
  assert.equal(again.mapBuilds.find((b) => b.mapId === map.id).build.items.length, 9);
  assert.equal(again.world.maps.find((m) => m.id === map.id).tabletop.walls.filter((w) => w.id.startsWith("build-")).length, 5);

  // A world map start, on a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  await go(page, origin + "/map-builder");
  await page.getByRole("radio", { name: "World or region map" }).click();
  await page.getByRole("button", { name: "Start building", exact: true }).click();
  await page.getByRole("application", { name: /Map builder canvas/ }).waitFor();
  await expect(page.getByRole("button", { name: /^Room/ })).toHaveCount(0);
  const world = { width: 2400, height: 1700 };
  // A landmass: drag round an island (Area, coastline edge, grassland).
  const ring = Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * Math.PI * 2;
    return [1200 + Math.cos(a) * (700 + 120 * Math.sin(a * 3)), 850 + Math.sin(a) * (480 + 90 * Math.cos(a * 2))];
  });
  const first = await at(page, world, ...ring[0]);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  for (const p of ring.slice(1)) {
    const q = await at(page, world, ...p);
    await page.mouse.move(q.x, q.y, { steps: 2 });
  }
  await page.mouse.up();
  // Mountains, a forest scattered along a stroke, a river and a name.
  await tool(page, "Stamp");
  await page.getByRole("radio", { name: "Mountain range", exact: true }).click();
  await tap(page, world, 1000, 650);
  await page.getByRole("radio", { name: "Forest", exact: true }).click();
  await dragTo(page, world, [1350, 900], [1650, 1050], 6);
  await page.getByRole("tab", { name: "Settlements", exact: true }).click();
  await page.getByRole("radio", { name: "Castle", exact: true }).click();
  await tap(page, world, 1250, 800);
  await tool(page, "River");
  await dragTo(page, world, [1000, 700], [1300, 1300], 8);
  await tool(page, "Label");
  await page.getByLabel("Label text").fill("Isle of Audits");
  await tap(page, world, 1200, 1150);
  await page.waitForTimeout(1200);
  const layers = await page.evaluate(() => JSON.parse(localStorage.getItem("lootsplit.map-builder.draft.new") ?? "{}").items?.map((i) => i.t) ?? []);
  assert.ok(layers.includes("area") && layers.includes("path") && layers.includes("text") && layers.filter((t) => t === "stamp").length >= 3, `world items ${layers}`);
  await page.screenshot({ path: `${out}/world-390.png` });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll on a phone");

  // A player seat can't open the builder.
  await seatAs(page, ["kett"]);
  await go(page, origin + "/map-builder?map=" + map.id);
  await expect(page.getByText("Open a campaign as its DM to build maps.")).toBeVisible();
  assert.deepEqual(errors, []);
  console.log("map-builder: passed");
} finally {
  await browser.close();
}
