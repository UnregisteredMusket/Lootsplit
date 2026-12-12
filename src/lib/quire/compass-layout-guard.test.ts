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
import { DEFAULT_COMPASS_PREFS, DESKTOP_MIN_WIDTH, DESKTOP_QUERY, browserSaysDesktop, compassLayout } from "./compass-prefs.ts";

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

test("a browser that says it is a computer is a computer, even on a phone's Desktop site (owner, 2026-12-12)", () => {
  // Chrome on a phone with Desktop site ticked; a Windows and a Mac browser; iPad Safari's default desktop site.
  for (const ua of [
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  ])
    assert.equal(browserSaysDesktop(ua), true, ua);
  // Phones and tablets in their usual mode, and the Android app's web view.
  for (const ua of [
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36",
  ])
    assert.equal(browserSaysDesktop(ua), false, ua);
  assert.equal(browserSaysDesktop(undefined), false);
  const hook = read("src/lib/quire/use-desktop.ts");
  assert.match(hook, /export function useDesktopLayout/);
  assert.match(hook, /VITE_MOBILE !== "true"/, "the Android app goes by width only");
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
  for (const path of ["src/components/shell.tsx", "src/routes/index.tsx"]) {
    assert.match(read(path), /compassLayout\(\w+, desktop\)/, `${path} must choose its layout with compassLayout`);
    assert.match(read(path), /const desktop = useDesktopLayout\(\)/, `${path} must ask useDesktopLayout whether this is a computer`);
  }
});
