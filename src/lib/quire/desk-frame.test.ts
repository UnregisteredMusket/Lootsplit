import assert from "node:assert/strict";
import test from "node:test";
import { dmOnlyFeatures, extraSidebarLinks } from "./compass.ts";
import { DEFAULT_DESK_FRAME_PREFS, deskFrame, deskFramePrefsFrom, openGroupsFrom, stewardCurrent, stewardGroups } from "./desk-frame.ts";
import { featureScreens, featureTitle, type Feature } from "./feature-navigation.ts";

test("Steward's Desk is off until this device switches it on, and never on a narrow screen", () => {
  assert.equal(DEFAULT_DESK_FRAME_PREFS.stewardDesk, false);
  assert.equal(deskFrame(DEFAULT_DESK_FRAME_PREFS, true), "classic");
  assert.equal(deskFrame({ stewardDesk: true }, true), "steward");
  // Phones and tablets keep their own layout whatever the switch says.
  assert.equal(deskFrame({ stewardDesk: true }, false), "classic");
  assert.equal(deskFrame({ stewardDesk: false }, false), "classic");
  // A saved value that is missing or not a plain yes is off.
  assert.deepEqual(deskFramePrefsFrom(undefined), { stewardDesk: false });
  assert.deepEqual(deskFramePrefsFrom({}), { stewardDesk: false });
  assert.deepEqual(deskFramePrefsFrom({ stewardDesk: "yes" }), { stewardDesk: false });
  assert.deepEqual(deskFramePrefsFrom({ stewardDesk: true }), { stewardDesk: true });
});

/** The classic sidebar's links below its seven main screens (feature-navigation.tsx, FeatureCards desktop). */
function classicSidebar(dm: boolean) {
  const features = (Object.keys(featureScreens) as Feature[])
    .filter((id) => (!featureScreens[id].dm || dm) && !(dm && id === "finances"))
    .map((id) => ({ label: featureTitle(id, dm), href: `/features/${id}` }));
  return [...features, ...extraSidebarLinks(dm).map(({ label, href }) => ({ label, href }))];
}

for (const dm of [true, false])
  test(`every classic sidebar link has one row in the rail's groups (${dm ? "DM" : "player"})`, () => {
    const groups = stewardGroups(dm);
    assert.deepEqual(groups.map((g) => g.label), ["World", "Trade", "Records", "Table"]);
    const rows = groups.flatMap((g) => g.links);
    assert.equal(new Set(rows.map((r) => r.href)).size, rows.length, "no address twice");
    assert.equal(new Set(rows.map((r) => r.label)).size, rows.length, "no name twice");
    for (const old of classicSidebar(dm)) {
      // Quests (Quest log for players) is one of the seven main screens; the classic sidebar
      // listed it twice. It keeps its main row and gets no second one.
      if (old.href === "/features/quests") {
        assert.equal(rows.some((r) => r.href === old.href), false, "Quests is not listed a second time");
        continue;
      }
      const row = rows.filter((r) => r.href === old.href);
      assert.equal(row.length, 1, `${old.label} (${old.href}) has exactly one row`);
      assert.equal(row[0].label, old.label, `${old.href} keeps its current name`);
    }
    // What the groups add to the classic sidebar: screens that already exist and had no link there.
    const added = rows.filter((r) => !classicSidebar(dm).some((old) => old.href === r.href)).map((r) => r.label);
    assert.deepEqual(added, dm ? ["Campaign", "Player display"] : []);
  });

test("a player's rail never names a DM-only screen", () => {
  const hrefs = stewardGroups(false).flatMap((g) => g.links.map((l) => l.href));
  for (const id of dmOnlyFeatures) assert.equal(hrefs.includes(`/features/${id}`), false, id);
  for (const href of ["/player-display", "/encounters", "/table-camera"]) assert.equal(hrefs.includes(href), false, href);
});

test("one row is the current screen: the closest match", () => {
  const at = (pathname: string, search: Record<string, unknown> = {}, hash = "") => ({ pathname, search, hash });
  const dm = stewardGroups(true);
  assert.equal(stewardCurrent(dm, at("/features/properties"))?.link.label, "Property Management");
  assert.equal(stewardCurrent(dm, at("/features/properties", {}, "ships"))?.link.label, "Ships");
  assert.equal(stewardCurrent(dm, at("/features/properties", { from: "/?view=home" }))?.link.label, "Property Management");
  assert.equal(stewardCurrent(dm, at("/market", { view: "settings" }, "market-locations"))?.link.label, "Places");
  assert.equal(stewardCurrent(dm, at("/market", { view: "settings" })), undefined, "Market settings itself is Market's");
  assert.equal(stewardCurrent(dm, at("/market")), undefined);
  assert.deepEqual(stewardCurrent(dm, at("/features/review")), { group: "records", link: { id: "review", label: "Review Inbox", href: "/features/review" } });
  assert.equal(stewardCurrent(dm, at("/share"))?.group, "table");
  assert.equal(stewardCurrent(dm, at("/")), undefined);
  const player = stewardGroups(false);
  assert.equal(stewardCurrent(player, at("/maps", { here: "services" }))?.link.label, "Services");
  assert.equal(stewardCurrent(player, at("/maps")), undefined);
  assert.equal(stewardCurrent(player, at("/share")), undefined, "Campaign is one of a player's seven main screens");
  assert.equal(stewardCurrent(player, at("/encounter"))?.link.label, "Encounter");
  assert.equal(stewardCurrent(player, at("/features/finances"))?.group, "trade");
});

test("the groups a person left open are read back; anything else is ignored", () => {
  assert.deepEqual(openGroupsFrom('["trade","world"]'), ["world", "trade"]);
  assert.deepEqual(openGroupsFrom('["nope", 3, "table"]'), ["table"]);
  assert.deepEqual(openGroupsFrom("{not json"), []);
  assert.deepEqual(openGroupsFrom('{"world":true}'), []);
  assert.deepEqual(openGroupsFrom(null), []);
});
