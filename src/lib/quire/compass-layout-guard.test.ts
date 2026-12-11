// Desktop and mobile layouts stay apart (owner, 2026-12-11: "The desktop and mobile versions need
// hard coding to ensure they remain separate from each other and are not overwritten or changed
// with future updates. I didn't mind the previous Lootsplitter formatting/ UI for the desktop
// version of the application." and 02:03 ET: "The desktop version should get those updates, just
// not the new overall design for now.").
//
// What is split is the overall layout only: the compass Home and Desk, the die button and the
// bottom tab bar versus the sidebar. Each menu's own screen is shared code and reaches both.
// If one of these tests fails, the change breaks that rule: ask the owner before changing the test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_COMPASS_PREFS, DESKTOP_MIN_WIDTH, DESKTOP_QUERY, compassLayout } from "./compass-prefs.ts";

const root = new URL("../../../", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(root, path), "utf8");

test("desktop never shows the compass layout, whatever the device setting", () => {
  assert.equal(compassLayout({ compassHome: true }, true), false);
  assert.equal(compassLayout({ compassHome: false }, true), false);
  assert.equal(compassLayout(DEFAULT_COMPASS_PREFS, true), false);
});

test("narrower screens keep the compass by default and follow Classic UI mode", () => {
  assert.equal(compassLayout(DEFAULT_COMPASS_PREFS, false), true);
  assert.equal(compassLayout({ compassHome: true }, false), true);
  assert.equal(compassLayout({ compassHome: false }, false), false);
});

test("the desktop line is the app's own desktop breakpoint (sidebar instead of tab bar)", () => {
  assert.equal(DESKTOP_MIN_WIDTH, 1024);
  assert.equal(DESKTOP_QUERY, "(min-width: 1024px)");
  assert.match(read("src/styles.css"), /--bp-wide:\s*1024px;/, "styles.css --bp-wide must match DESKTOP_MIN_WIDTH");
  assert.match(read("src/lib/quire/use-desktop.ts"), /DESKTOP_QUERY/, "useDesktop must use the shared breakpoint");
});

test("every layout choice goes through compassLayout", () => {
  // Only the setting itself and its control may read `compassHome`; everything else asks
  // compassLayout, so no screen can bring the compass back to desktop by reading the setting.
  const allowed = new Set(["src/lib/quire/compass-prefs.ts", "src/components/compass/settings.tsx"]);
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(join(root, dir))) {
      const path = `${dir}/${name}`;
      if (statSync(join(root, path)).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(name) && !/\.test\.ts$/.test(name) && !allowed.has(path) && /(?<!\w)compassHome(?!\w)/.test(read(path)))
        offenders.push(path);
    }
  };
  walk("src");
  assert.deepEqual(offenders, [], "read the layout with compassLayout(prefs, useDesktop()) instead of prefs.compassHome");
  for (const path of ["src/components/shell.tsx", "src/routes/index.tsx"])
    assert.match(read(path), /compassLayout\(\w+, desktop\)/, `${path} must choose its layout with compassLayout`);
});
