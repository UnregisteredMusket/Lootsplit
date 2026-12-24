// Map review round 2 (owner, 2026-12-24: "Go with your proposals"): on a disposable device
// campaign, the DM's title menu has This map (Edit this map…, which now holds the parent map and
// the default for its place) and New map (Import, Generate a dungeon, Build); the top bar's Show
// players says whether players see this map and shows it in one step, sharing a hidden map first.
// Phones keep the title and the buttons apart; players get none of it. Never a real campaign.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { expect } from "playwright/test";
import { openApplication } from "./title-screen-navigation.mjs";
import { journalOf, noSidewaysScroll, openKeep, seatAs, seedKeep } from "./map-tokens-fixture.mjs";

const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const out = (process.env.AUDIT_RESULTS_DIR || "test-results") + "/map-title-menu";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
const errors = [];
const seed = (page) =>
  seedKeep(page, {
    extraMaps: [
      { id: "town", name: "Testville", type: "city", locationId: "testville", visible: true, anchors: [], markers: [] },
      { id: "vault", name: "The Vault", type: "dungeon", locationId: "testville", visible: false, anchors: [], markers: [] },
    ],
  });
const world = async (page) => (await journalOf(page)).world;

async function open(viewport, mapId = "keep", player = false) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript(() => {
    localStorage.setItem("quire.guide.offer.v3", "seen");
    localStorage.setItem("lootsplit.map.toolNames.v1", "hidden");
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await openApplication(page, origin + "/maps");
  await seed(page);
  if (player) await seatAs(page, ["mira"]);
  await openKeep(page, origin, mapId);
  return { context, page };
}
const titleButton = (page) => page.getByRole("button", { name: /map navigation menu$/ });

try {
  // 1. Desktop: the title menu's This map and New map.
  {
    const { context, page } = await open({ width: 1280, height: 800 });
    await titleButton(page).click();
    const group = page.getByRole("group", { name: "Make and edit maps" });
    await expect(group).toBeVisible();
    for (const name of ["Import", "Generate a dungeon", "Build"]) await expect(group.getByRole("button", { name, exact: true })).toBeVisible();
    await page.screenshot({ path: `${out}/menu-desktop.png` });
    await group.getByRole("button", { name: /Edit this map/ }).click();
    const parent = page.getByRole("combobox", { name: "Inside map (parent)" });
    await expect(parent).toBeVisible();
    await parent.click();
    await page.getByRole("option", { name: "Testville", exact: true }).click();
    await page.getByLabel("Default map for its place").selectOption("battle");
    await page.getByRole("button", { name: "Save map", exact: true }).click();
    await expect.poll(async () => {
      const keep = (await world(page)).maps.find((m) => m.id === "keep");
      return [keep.connected?.parentMapId, keep.connected?.defaultForLocation];
    }).toEqual(["town", "battle"]);
    // New map › Build opens the map builder.
    await expect(page.getByRole("button", { name: /map navigation menu$/ })).toBeVisible();
    await titleButton(page).click();
    await page.getByRole("group", { name: "Make and edit maps" }).getByRole("button", { name: "Build", exact: true }).click();
    await expect(page).toHaveURL(/\/map-builder$/);
    await context.close();
  }

  // 2. Show players: a shared map, then a hidden one.
  {
    const { context, page } = await open({ width: 1280, height: 800 });
    const show = page.getByRole("button", { name: /^Show players:/ });
    await expect(show).toHaveAttribute("aria-label", "Show players: Players don't see this map");
    await show.click();
    await page.getByRole("button", { name: "Show The Old Keep to players" }).click();
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Players now see The Old Keep." })).toBeVisible();
    await expect.poll(async () => (await world(page)).tabletop?.activeMapId).toBe("keep");
    await expect(show).toHaveAttribute("aria-pressed", "true");
    await page.screenshot({ path: `${out}/show-players.png` });
    await show.click();
    await page.getByRole("button", { name: "Stop showing" }).click();
    await expect.poll(async () => (await world(page)).tabletop?.activeMapId ?? null).toBe(null);
    await context.close();
  }
  {
    const { context, page } = await open({ width: 1280, height: 800 }, "vault");
    const show = page.getByRole("button", { name: /^Show players:/ });
    await expect(show).toHaveAttribute("aria-label", "Show players: This map is hidden from players");
    await show.click();
    await page.getByRole("button", { name: "Share and show The Vault" }).click();
    await expect.poll(async () => {
      const w = await world(page);
      return [w.maps.find((m) => m.id === "vault").visible, w.tabletop?.activeMapId];
    }).toEqual([true, "vault"]);
    await context.close();
  }

  // 3. Phones: the title and the top bar buttons don't overlap; no sideways scroll.
  for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 700 }]) {
    const { context, page } = await open(viewport);
    const title = await page.locator(".map-title-capsule").boundingBox(),
      actions = await page.locator(".map-top-actions").boundingBox();
    assert.ok(title.x + title.width <= actions.x + 1, `${viewport.width}: title ends before the buttons (${title.x + title.width} vs ${actions.x})`);
    assert.ok(await noSidewaysScroll(page));
    await page.screenshot({ path: `${out}/phone-${viewport.width}.png` });
    await context.close();
  }

  // 4. Players: no Show players, no Make and edit maps.
  {
    const { context, page } = await open({ width: 1280, height: 800 }, "keep", true);
    await expect(page.getByRole("button", { name: /^Show players:/ })).toHaveCount(0);
    await titleButton(page).click();
    await expect(page.getByRole("region", { name: "Map and application navigation" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Make and edit maps" })).toHaveCount(0);
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log("map title menu audit passed");
} finally {
  await browser.close();
}
