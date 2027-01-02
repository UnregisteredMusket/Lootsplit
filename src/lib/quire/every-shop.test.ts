import assert from "node:assert/strict";
import test from "node:test";
import { everyShopLines, everyShopPlaces, schedulesTurnedOff } from "./every-shop.ts";
import { readMarketLocations } from "./shop-locations.ts";

// Desktop review A03: two towns, a split party, a campaign-wide shop and a shop on a schedule.
test("Every shop names each shop with its place and the schedules a manual change turns off", () => {
  const market = readMarketLocations({
    currentLocationId: "brackenport",
    locations: [
      { id: "eastmarch", name: "Eastmarch", kind: "region", parentId: null, description: "" },
      { id: "brackenport", name: "Brackenport", kind: "town", parentId: "eastmarch", description: "" },
      { id: "gullhaven", name: "Gullhaven", kind: "town", parentId: "eastmarch", description: "" },
    ],
  });
  assert.equal(market.locations.length, 3, "the fixture's places are read");
  const shops = [
    { id: "lantern", name: "The Brass Lantern", locationId: "brackenport", closed: false },
    { id: "forge", name: "Ironroot Forge", locationId: "brackenport", closed: true, schedule: { openDays: [1, 2, 3] } },
    { id: "hall", name: "Gullhaven Market Hall", locationId: "gullhaven", closed: false, schedule: { openDays: [5] } },
    { id: "pedlar", name: "A travelling pedlar", locationId: null, closed: false },
  ] as Parameters<typeof everyShopLines>[0];
  const lines = everyShopLines(shops, market);
  assert.deepEqual(
    lines.map((l) => `${l.name} · ${l.place}`),
    [
      "A travelling pedlar · Campaignwide",
      "Ironroot Forge · Eastmarch / Brackenport",
      "The Brass Lantern · Eastmarch / Brackenport",
      "Gullhaven Market Hall · Eastmarch / Gullhaven",
    ],
  );
  assert.equal(everyShopPlaces(lines), "Campaignwide 1 · Eastmarch / Brackenport 2 · Eastmarch / Gullhaven 1");
  // Close all: the open shop on a schedule changes, so its schedule goes; the closed one does not change.
  assert.deepEqual(schedulesTurnedOff(lines, true).map((l) => l.id), ["hall"]);
  // Open all: only the closed scheduled shop changes.
  assert.deepEqual(schedulesTurnedOff(lines, false).map((l) => l.id), ["forge"]);
  assert.equal(everyShopPlaces([]), "");
});
