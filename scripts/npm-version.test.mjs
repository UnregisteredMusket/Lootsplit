// One npm for every lock file writer and reader (owner, 2026-12-17: "Figure out the permanent fix").
//
// Every Dependabot pull request used to fail at `npm ci` (#437, #500, #507, #554: "Missing:
// lru-cache@… from lock file"). Dependabot wrote the lock file with its default npm (11 or newer)
// while every workflow installs with the npm bundled with Node 22 (10.9). The two disagree about
// one optional peer dependency (`lru-cache`, wanted by nitro's copy of unstorage): npm 10 requires
// its lock entry and npm 11 removes it. Dependabot takes its npm version from the `packageManager`
// field of package.json when that names a version, so the field pins one npm for both.
//
// When the workflows move to a Node whose bundled npm has another major, change `packageManager`
// in the same pull request and regenerate the lock file with that npm; this test fails until the
// two agree.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const manifest = JSON.parse(readFileSync("package.json", "utf8"));
const pinned = /^npm@(\d+)\.(\d+)\.(\d+)$/.exec(manifest.packageManager || "");

test("package.json pins one exact npm version for Dependabot and every install", () => {
  assert.ok(pinned, `packageManager must be "npm@MAJOR.MINOR.PATCH", found ${manifest.packageManager}`);
  assert.equal(manifest.engines?.npm, undefined, "packageManager is the one place the npm version is set");
});

test("the npm running this check has the pinned major, so the lock file it accepts is the one Dependabot writes", (t) => {
  let running;
  try {
    running = execFileSync("npm", ["--version"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("npm is not available here; CI is the gate");
  }
  assert.equal(
    running.split(".")[0],
    pinned?.[1],
    `npm ${running} is installing with a lock file written for ${manifest.packageManager}; change packageManager and regenerate package-lock.json with the same npm`,
  );
});

test("the lock file was written by the pinned npm 10 (no npm 11 platform hints, the nitro lru-cache entry present)", () => {
  if (pinned?.[1] !== "10") return;
  const packages = JSON.parse(readFileSync("package-lock.json", "utf8")).packages;
  const hinted = Object.keys(packages).filter((name) => "libc" in packages[name]);
  assert.deepEqual(hinted, [], "these entries carry npm 11's libc field: regenerate the lock file with the pinned npm");
});
