// The compass (owner-approved design, 2026-12-09): the registry lists only existing routes and
// never a DM-only screen for players; the rings, the fan and the dial agree on what is where.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import test from "node:test";
import {
  SHIPS_HREF,
  PLACES_HREF,
  SERVICES_HREF,
  extraSidebarLinks,
  COMPASS,
  DIAL_SLOTS,
  DIE_REACH,
  angleBetween,
  areaAngle,
  areaAt,
  compassAreas,
  compassScreens,
  defaultDial,
  dialRotation,
  dialSlot,
  dialSlotAt,
  diePosition,
  dmOnlyFeatures,
  dragTarget,
  fanAngle,
  fanAt,
  findScreen,
  normalizeDial,
  pinToDial,
  screenAt,
  sectorPath,
} from "./compass.ts";
import { featureScreens } from "./feature-navigation.ts";

const routes = new Set(readdirSync(new URL("../../routes/", import.meta.url)).map((f) => f.replace(/\.tsx$/, "")));
const at = (r: number, deg: number) => [r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180)] as const;

test("nine DM areas and six player areas; IDs are unique per seat", () => {
  for (const [dm, areas] of [[true, 9], [false, 6]] as const) {
    const list = compassAreas(dm);
    assert.equal(list.length, areas);
    const ids = compassScreens(dm).map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(new Set(list.map((a) => a.id)).size, list.length);
    // Six at most: a fan of six spans half the ring (FAN_STEP 30°), the widest that stays on it.
    for (const area of list) assert.ok(area.screens.length >= 1 && area.screens.length <= 6, area.id);
  }
});

test("every screen is an existing route or feature screen", () => {
  for (const dm of [true, false])
    for (const s of compassScreens(dm)) {
      const path = new URL(s.href, "https://x.invalid").pathname;
      if (path.startsWith("/features/")) assert.ok(path.slice(10) in featureScreens, s.id);
      else if (path === "/") assert.ok(s.sheet, s.id);
      else assert.ok(routes.has(path.slice(1)), `${s.id}: ${path}`);
    }
});

test("a player's compass never lists a DM-only screen", () => {
  const player = compassScreens(false);
  for (const id of dmOnlyFeatures) assert.ok(!player.some((s) => s.href === `/features/${id}`), id);
  // Encounters is the DM's tab; players have no entry for it today.
  for (const s of player) assert.notEqual(s.href, "/encounters", s.id);
  // Players do get the feature screens that are theirs today.
  for (const id of ["finances", "bank", "properties", "trading", "economy", "journal", "factions", "npcs", "downtime", "quests"])
    assert.ok(player.some((s) => s.href === `/features/${id}`), id);
  assert.equal(player.find((s) => s.id === "quests")?.title, "Quest log");
});

test("every DM feature screen is on the DM compass", () => {
  const dm = compassScreens(true);
  for (const id of Object.keys(featureScreens))
    if (id !== "finances") assert.ok(dm.some((s) => s.href === `/features/${id}`), id);
});

test("the four sheet sections stay on Home", () => {
  const sheet = compassScreens(false).filter((s) => s.sheet);
  assert.deepEqual(sheet.map((s) => s.sheet), ["actions", "skills", "spells", "features"]);
  assert.equal(compassScreens(true).filter((s) => s.sheet).length, 0);
});

test("the dial defaults are the old tabs, and bad slots fall back", () => {
  for (const dm of [true, false]) {
    const d = defaultDial(dm);
    assert.equal(d.length, DIAL_SLOTS);
    for (const id of d) assert.ok(findScreen(compassAreas(dm), id), id);
    assert.deepEqual(normalizeDial(null, dm), d);
    assert.deepEqual(normalizeDial(d, dm), d);
  }
  // A DM-only ID, a repeat and junk are replaced; known IDs keep their slots.
  const fixed = normalizeDial(["review", "bank", "bank", 7, "maps"], false);
  assert.equal(fixed.length, DIAL_SLOTS);
  assert.equal(new Set(fixed).size, DIAL_SLOTS);
  assert.equal(fixed[1], "bank");
  assert.equal(fixed[4], "maps");
  assert.ok(!fixed.includes("review"));
});

test("pinning puts a screen first and keeps six", () => {
  const start = defaultDial(true);
  const pinned = pinToDial(start, "bank", true);
  assert.equal(pinned[0], "bank");
  assert.equal(pinned.length, DIAL_SLOTS);
  assert.ok(!pinned.includes(start[5]));
  assert.equal(pinToDial(pinned, "bank", true), pinned);
  assert.equal(pinToDial(start, "review", false), start);
});

test("areas: area 0 is at the top and angles map back to their area", () => {
  for (const count of [6, 9]) {
    assert.equal(areaAngle(0, count), -90);
    for (let i = 0; i < count; i++) {
      assert.equal(areaAt(areaAngle(i, count), count), i);
      assert.equal(areaAt(areaAngle(i, count) + 360 / count / 2 - 1, count), i);
      assert.equal(areaAt(areaAngle(i, count) - 360 / count / 2 + 1, count), i);
    }
  }
  assert.equal(angleBetween(170, -170), -20);
  assert.equal(angleBetween(-170, 170), 20);
});

test("fan: centred on its area, clamps at the ends, lets go when well clear", () => {
  const areas = compassAreas(true);
  const treasury = areas.findIndex((a) => a.id === "treasury"),
    n = areas[treasury].screens.length;
  for (let k = 0; k < n; k++) assert.equal(fanAt(fanAngle(treasury, areas.length, k, n), treasury, areas.length, n), k);
  const first = fanAngle(treasury, areas.length, 0, n),
    last = fanAngle(treasury, areas.length, n - 1, n);
  assert.equal(fanAt(first - 20, treasury, areas.length, n), 0);
  assert.equal(fanAt(last + 20, treasury, areas.length, n), n - 1);
  assert.equal(fanAt(last + 60, treasury, areas.length, n), "left");
});

test("dragging: nothing near the centre, an area in the inner ring, a screen in the outer ring", () => {
  const areas = compassAreas(true);
  const treasury = areas.findIndex((a) => a.id === "treasury"),
    bank = areas[treasury].screens.findIndex((s) => s.id === "bank"),
    n = areas[treasury].screens.length;
  assert.equal(dragTarget(10, 10, areas, undefined), undefined);
  const a = areaAngle(treasury, areas.length);
  assert.deepEqual(dragTarget(...at(100, a), areas, undefined), { area: treasury, screen: -1 });
  assert.deepEqual(dragTarget(...at(160, fanAngle(treasury, areas.length, bank, n)), areas, treasury), { area: treasury, screen: bank });
  // Without a held area the outer ring still only points at an area.
  assert.equal(dragTarget(...at(160, a), areas, undefined)?.screen, -1);
  // One-screen areas have no fan.
  const enc = areas.findIndex((x) => x.id === "encounters");
  assert.deepEqual(dragTarget(...at(160, areaAngle(enc, areas.length)), areas, enc), { area: enc, screen: 0 });
  // Swinging well clear of the fan goes back to pointing at whatever area is under the die.
  const far = dragTarget(...at(160, a + 150), areas, treasury);
  assert.equal(far?.screen, -1);
  assert.notEqual(far?.area, treasury);
});

test("the die stops at its reach", () => {
  assert.deepEqual(diePosition(30, 40), { x: 30, y: 40 });
  const p = diePosition(300, 400);
  assert.ok(Math.abs(Math.hypot(p.x, p.y) - DIE_REACH) < 1e-9);
});

test("dial: six slots, rotation and taps agree", () => {
  for (let k = 0; k < DIAL_SLOTS; k++) {
    assert.equal(dialSlot(dialRotation(k)), k);
    assert.equal(dialSlot(dialRotation(k) + 20), k);
    assert.equal(dialSlot(dialRotation(k) - 20), k);
    // With slot 0 at the top, a tap at slot k's place names slot k.
    assert.equal(dialSlotAt(-90 + k * 60, 0), k);
    // After turning to slot k, the name at the top is slot k.
    assert.equal(dialSlotAt(-90, dialRotation(k)), k);
  }
  assert.equal(dialSlot(-360), 0);
  assert.equal(dialSlot(360 * 3 + dialRotation(2)), 2);
});

test("sector paths stay inside the drawing", () => {
  const d = sectorPath(-110, -70, COMPASS.well, COMPASS.inner);
  assert.match(d, /^M[\d. -]+ A133 133 0 0 1 [\d. -]+ L[\d. -]+ A80 80 0 0 0 [\d. -]+Z$/);
  for (const n of d.match(/-?\d+(\.\d+)?/g)!.map(Number)) assert.ok(n >= -1 && n <= COMPASS.size, String(n));
});

test("a page knows which compass screen it is, for pinning", async () => {
  const { screenAt } = await import("./compass.ts");
  assert.equal(screenAt("/features/quests?from=%2F", true)?.id, "quests");
  assert.equal(screenAt("/party?section=funds", true)?.id, "funds");
  assert.equal(screenAt("/party", true)?.id, "party");
  assert.equal(screenAt("/share?tab=rolls", false)?.id, "rolls");
  assert.equal(screenAt("/share", false)?.id, "multiplayer");
  assert.equal(screenAt("/library#resource-packs", true)?.id, "packs");
  assert.equal(screenAt("/library", true)?.id, "library");
  assert.equal(screenAt("/?view=home", false), undefined, "Home's sheet sections are not pages");
  assert.equal(screenAt("/features/review", false), undefined, "a DM-only page is not a player screen");
  assert.equal(screenAt("/settings", true), undefined);
});

// Access audit (owner, 2026-12-17): ways in that had no name on any menu.
test("ships, places and services are named on the compass, with classic sidebar counterparts", () => {
  const dm = compassScreens(true),
    player = compassScreens(false);
  assert.equal(dm.find((s) => s.id === "ships")?.href, SHIPS_HREF);
  assert.equal(player.find((s) => s.id === "ships")?.href, SHIPS_HREF);
  assert.equal(dm.find((s) => s.id === "places")?.href, PLACES_HREF);
  assert.equal(player.find((s) => s.id === "places"), undefined, "the place editor is the DM's");
  assert.equal(player.find((s) => s.id === "services")?.href, SERVICES_HREF);
  // Ships sit beside Property in the same area for both seats.
  for (const dmSeat of [true, false]) {
    const area = compassAreas(dmSeat).find((a) => a.screens.some((s) => s.id === "ships"))!;
    const ids = area.screens.map((s) => s.id);
    assert.equal(ids.indexOf("ships"), ids.indexOf("properties") + 1);
  }
  // Every added way in is also in the classic sidebar for the same seat, and nothing else is.
  assert.deepEqual(extraSidebarLinks(true).map((l) => l.id), ["ships", "places"]);
  assert.deepEqual(extraSidebarLinks(false).map((l) => l.id), ["encounter", "ships", "services", "favorites"]);
  // Players have their own Encounter screen (owner, 2026-12-18); the DM's tracker is not theirs.
  assert.equal(compassScreens(false).find((s) => s.id === "encounter")?.href, "/encounter");
  assert.equal(compassScreens(true).some((s) => s.href === "/encounter"), false);
  for (const dmSeat of [true, false])
    for (const link of extraSidebarLinks(dmSeat))
      assert.equal(compassScreens(dmSeat).find((s) => s.id === link.id)?.href, link.href, link.id);
  // A page knows which of two selections on one route it is.
  assert.equal(screenAt("/features/properties", true)?.id, "properties");
  assert.equal(screenAt(SHIPS_HREF, true)?.id, "ships");
});
