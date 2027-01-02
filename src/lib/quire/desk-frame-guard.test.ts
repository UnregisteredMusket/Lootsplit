// The Steward's Desk frame stays a switch, stays off by default and stays on computers (owner,
// 2027-01-02: "build "concept A""; reading told to him that day: "in stages, behind a switch that
// stays off, so nothing changes for anyone until you've tried it on your own computer and say to
// make it the default").
//
// These tests hold that line the way compass-layout-guard.test.ts holds the compass off desktop
// (owner, 2026-12-11: "The desktop and mobile versions need hard coding to ensure they remain
// separate from each other and are not overwritten or changed with future updates."). If one of
// them fails, the change makes the new frame the default, brings it to narrow screens, or lets it restyle
// the classic layout: ask the owner before changing the test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_COMPASS_PREFS, compassLayout } from "./compass-prefs.ts";
import { DEFAULT_DESK_FRAME_PREFS, STEWARD_BAR_HEIGHT, STEWARD_RAIL_WIDTH, deskFrame } from "./desk-frame.ts";

const root = new URL("../../../", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(root, path), "utf8");

test("the classic layout is the default on a computer; Steward's Desk is this device's own choice", () => {
  assert.equal(DEFAULT_DESK_FRAME_PREFS.stewardDesk, false);
  assert.equal(deskFrame(DEFAULT_DESK_FRAME_PREFS, true), "classic");
  assert.match(read("src/lib/quire/prefs.tsx"), /\.\.\.DEFAULT_DESK_FRAME_PREFS,/, "the app's defaults take the frame's default");
  assert.match(read("src/lib/quire/prefs.tsx"), /\.\.\.deskFramePrefsFrom\(input\),/, "a saved setting is read through deskFramePrefsFrom");
});

test("a screen narrower than the desktop line never gets the Steward's Desk frame, and the compass rule is untouched", () => {
  assert.equal(deskFrame({ stewardDesk: true }, false), "classic");
  // The compass is still never shown on a computer and still the default on a phone.
  assert.equal(compassLayout(DEFAULT_COMPASS_PREFS, true), false);
  assert.equal(compassLayout(DEFAULT_COMPASS_PREFS, false), true);
});

test("every choice of frame goes through deskFrame", () => {
  // Only the rule itself and its tick box may read `stewardDesk`; everything else asks deskFrame.
  const allowed = new Set(["src/lib/quire/desk-frame.ts", "src/components/compass/settings.tsx"]);
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(join(root, dir))) {
      const path = `${dir}/${name}`;
      if (statSync(join(root, path)).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(name) && !/\.test\.ts$/.test(name) && !allowed.has(path) && /(?<!\w)stewardDesk(?!\w)/.test(read(path))) offenders.push(path);
    }
  };
  walk("src");
  assert.deepEqual(offenders, [], "choose the frame with deskFrame(prefs, wide) instead of prefs.stewardDesk");
  const shell = read("src/components/shell.tsx");
  assert.match(shell, /const wide = useDesktop\(\)/, "the shell asks for the desktop width, where the sidebar is");
  assert.match(shell, /const frame = prefsReady \? deskFrame\(\w+, wide\) : "classic"/, "the shell chooses its frame with deskFrame, and is classic until the settings are read");
  assert.match(shell, /steward && "steward-frame"/, "the frame's class is added only in that frame");
});

test("the frame's styles cannot reach the classic layout or a phone", () => {
  const css = read("src/components/steward/steward.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const selectors = [...css.matchAll(/(?:^|[{}])\s*([^{}@]+?)\s*\{/g)].flatMap((m) => m[1].split(",").map((s) => s.trim())).filter(Boolean);
  assert.ok(selectors.length > 20, "the stylesheet was read");
  assert.deepEqual(
    selectors.filter((s) => !s.startsWith(".steward-frame ") && !s.startsWith(".steward-frame.")),
    [],
    "every rule in steward.css starts with .steward-frame",
  );
  // The concept's starting sizes are the ones the module names.
  assert.match(css, new RegExp(`grid-template-columns:\\s*${STEWARD_RAIL_WIDTH}px minmax\\(0, 1fr\\)`));
  assert.match(css, new RegExp(`\\.steward-bar \\{[^}]*min-height:\\s*${STEWARD_BAR_HEIGHT}px`));
  // No steward rule anywhere else: the app's main stylesheet stays the classic layout's.
  assert.equal(/\.steward-/.test(read("src/styles.css")), false, "src/styles.css has no Steward's Desk rules");
});
