// Read-only in production: no accounts, campaigns, room fixtures or database writes.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { verifyArtifact } from "./release-artifact.mjs";
import { settleReleaseAssets, waitForRelease } from "./release-readiness.mjs";
import {
  grokScriptAssetReferences,
  grokScriptReferences,
  isGrokScriptUrl,
} from "./grok-script-check.mjs";
import { SCRIPT_POLICY } from "../cloudflare/release-assets.mjs";
import { markAppVisitor, TITLE_SCREEN } from "./title-screen-navigation.mjs";
const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8082";
// Additional audited origins (scripts/live-audit-origins.mjs) write to their own folder.
const results = process.env.LIVE_RELEASE_RESULTS || "test-results/live-release";
// Disposable Worker audits share a server with gameplay fixtures. Anonymous
// title clients need their own quota too; real production requests stay unchanged.
const fixtureHeaders = () =>
  ["127.0.0.1", "localhost"].includes(new URL(origin).hostname)
    ? {
        "cf-connecting-ip": `2001:db8:${crypto.randomUUID().slice(0, 4)}:${crypto.randomUUID().slice(0, 4)}::1`,
      }
    : undefined;
const expected = process.env.EXPECTED_RELEASE_SHA;
assert.match(expected || "", /^[a-f0-9]{40}$/);
await mkdir(results, { recursive: true });
const manifest = verifyArtifact("dist/website-release", expected);
const readiness = await waitForRelease({
  origin,
  manifest,
  onReport: (report) => writeFile(`${results}/readiness.json`, JSON.stringify(report, null, 2)),
});
console.log(
  `Release assets ready: ${readiness.attempts.at(-1).assetCount} matching JavaScript/CSS files in ${readiness.durationMs}ms (${readiness.attempts.length} probes).`,
);
// The Grok App Builder extension script must never ship: not in the verified
// client assets, not in any served HTML (the runtime head injector reads
// VITE_GROK_EXTENSIONS), and never requested by the browser (checked below).
assert.deepEqual(
  grokScriptAssetReferences("dist/website-release/assets"),
  [],
  "Release assets reference the Grok extension script",
);
// First visit: the bare address opens the public home page; a browser that has opened the app,
// and every address with a query (invitations, the installed web app), goes to the app.
{
  const first = await fetch(`${origin}/`, {
    headers: { ...fixtureHeaders(), accept: "text/html" },
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
  assert.equal(first.status, 302, "A first visit to / must open the home page");
  assert.equal(first.headers.get("location"), "/welcome");
  for (const [path, cookie] of [
    ["/", "lootsplit-app=1"],
    ["/?view=home", ""],
  ]) {
    const app = await fetch(`${origin}${path}`, {
      headers: { ...fixtureHeaders(), accept: "text/html", ...(cookie ? { cookie } : {}) },
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
    });
    // The app may normalise its own search (/ → /?view=home); it must never send this visitor home.
    assert.ok(app.status < 400, `${path} ${cookie} must serve the app (${app.status})`);
    assert.notEqual(app.headers.get("location"), "/welcome", `${path} ${cookie} must serve the app`);
  }
}
for (const path of ["/", "/?install=1"]) {
  const html = await fetch(`${origin}${path}`, {
    // The app document itself (a returning browser), not the first-visit home page redirect.
    headers: { ...fixtureHeaders(), cookie: "lootsplit-app=1" },
    signal: AbortSignal.timeout(15000),
  });
  assert.deepEqual(
    grokScriptReferences(await html.text()),
    [],
    `${path} serves a Grok extension script tag`,
  );
  // The script policy (audit S04) is served on every page.
  assert.ok(
    html.headers.get("content-security-policy")?.includes(SCRIPT_POLICY),
    `${path} lacks the script Content-Security-Policy`,
  );
}
// Script policy violations would mean a blocked script the app needs. String-eval probes
// (Zod, pdf.js) are expected to be refused and fall back, so they are reported, not failed.
const recordViolations = () => {
  window.__lootsplitCsp = [];
  document.addEventListener("securitypolicyviolation", (event) =>
    window.__lootsplitCsp.push({
      directive: event.effectiveDirective,
      blocked: event.blockedURI,
      source: event.sourceFile,
      line: event.lineNumber,
    }),
  );
};
const evalProbes = [];
const checkViolations = async (page, label) => {
  for (const violation of await page.evaluate(() => window.__lootsplitCsp || [])) {
    if (violation.blocked === "eval") evalProbes.push({ label, ...violation });
    else errors.push(`CSP ${label}: ${JSON.stringify(violation)}`);
  }
};
// Confirm the account service is configured and private data remains protected.
const session = await fetch(`${origin}/api/account/auth/get-session`, {
  headers: fixtureHeaders(),
  signal: AbortSignal.timeout(15000),
});
assert.equal(session.status, 200);
assert.equal(await session.json(), null);
const privateLibrary = await fetch(`${origin}/api/account/library`, {
  headers: fixtureHeaders(),
  signal: AbortSignal.timeout(15000),
});
assert.equal(privateLibrary.status, 401);
const privateSheets = await fetch(`${origin}/api/account/sheets`, {
  headers: fixtureHeaders(),
  signal: AbortSignal.timeout(15000),
});
assert.equal(privateSheets.status, 401);
// The human check on sign-up, sign-in and password reset (cloudflare/turnstile.mjs) stays
// configured on the deployed site (audit 2026-11-10 H10): a lost TURNSTILE_SECRET_KEY turns it
// off silently. Read-only: the public form config, never the secret. The disposable packaged
// Worker in CI has no secret, so there the check is only that the config is served.
const captcha = await fetch(`${origin}/api/account/captcha`, {
  headers: fixtureHeaders(),
  signal: AbortSignal.timeout(15000),
});
assert.equal(captcha.status, 200);
const captchaSettings = await captcha.json();
assert.equal(typeof captchaSettings.required, "boolean");
if (!fixtureHeaders()) {
  assert.equal(captchaSettings.required, true, `${origin} must require the Turnstile human check`);
  assert.match(captchaSettings.siteKey, /^0x[\w-]+$/, `${origin} must serve the Turnstile site key`);
}
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
  args: ["--no-sandbox"],
});
const errors = [];
await mkdir(results, { recursive: true });
try {
  for (const width of [1280, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      extraHTTPHeaders: fixtureHeaders(),
    });
    await context.addInitScript(recordViolations);
    await markAppVisitor(context, origin);
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (isGrokScriptUrl(request.url())) errors.push(`Grok script request ${request.url()}`);
    });
    page.on("response", (response) => {
      const path = new URL(response.url()).pathname;
      // Anonymous app startup probes account sheets; denial is the required policy.
      if (response.status() === 401 && path === "/api/account/sheets") return;
      if (response.url().startsWith(origin) && response.status() >= 400)
        errors.push(`${response.status()} ${path}`);
    });
    await page.goto(origin, { waitUntil: "networkidle" });
    const title = page.getByRole("button", { name: TITLE_SCREEN });
    await title.waitFor();
    await page.waitForFunction(() => {
      const button = document.querySelector(".loot-opening");
      const traveler = document.querySelector(".loot-loader-traveler");
      return button && !button.disabled && traveler?.style.transform;
    });
    const sceneBox = await page.locator(".loot-opening-scene").boundingBox();
    const nameBox = await page.locator(".quire-dawn-name").boundingBox();
    assert.ok(sceneBox && nameBox);
    assert.ok(Math.abs(sceneBox.width - sceneBox.height) < 1, "Landscape stays square");
    assert.ok(nameBox.y + nameBox.height < sceneBox.y, "Title sits above landscape");
    if (width === 390)
      assert.ok(
        Math.abs(sceneBox.width - width) < 1,
        "Mobile landscape is flush with viewport edges",
      );

    assert.equal(
      await title.evaluate((el) => getComputedStyle(el).backgroundColor),
      "rgb(232, 212, 165)",
    );
    assert.equal(
      await page
        .locator(".quire-dawn-name")
        .evaluate((el) => getComputedStyle(el).animationIterationCount),
      "1",
    );
    await page.locator(".loot-loader-traveler").waitFor();
    await page.locator(".loot-loader-rogue").waitFor();
    const start = await page.locator(".loot-loader-traveler").evaluate((el) => el.style.transform);
    await page.waitForTimeout(3000);
    assert.notEqual(
      await page.locator(".loot-loader-traveler").evaluate((el) => el.style.transform),
      start,
    );
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    await page.screenshot({ path: `${results}/title-${width}.png` });
    await page.waitForFunction(() => {
      const time = Number(
        document.querySelector(".loot-loader-track")?.getAttribute("data-loop-time"),
      );
      return time >= 10.4 && time <= 11.2;
    });
    const rider = page.locator(".loot-mounted-hunter");
    assert.equal(await rider.evaluate((el) => getComputedStyle(el).visibility), "visible");
    const riderBox = await rider.boundingBox();
    const rogueBox = await page.locator(".loot-loader-rogue").boundingBox();
    assert.ok(
      riderBox && rogueBox && riderBox.x + riderBox.width < rogueBox.x,
      "Mounted hunter follows at a distance behind the rogue",
    );
    await page.locator(".hunter-map").waitFor();
    await page.screenshot({ path: `${results}/mounted-hunter-${width}.png` });
    await title.click();
    await title.waitFor({ state: "detached" });
    await page.getByRole("link", { name: "Create an account or sign in", exact: true }).waitFor();
    assert.equal(await page.evaluate(async () => (await indexedDB.databases()).length), 0);
    await checkViolations(page, `title ${width}`);
    await page.screenshot({ path: `${results}/app-${width}.png` });
    await context.close();
  }
  const reduced = await browser.newContext({
    reducedMotion: "reduce",
    extraHTTPHeaders: fixtureHeaders(),
  });
  await reduced.addInitScript(recordViolations);
  await markAppVisitor(reduced, origin);
  const page = await reduced.newPage();
  await page.goto(origin, { waitUntil: "networkidle" });
  const title = page.getByRole("button", { name: TITLE_SCREEN });
  await title.waitFor();
  assert.equal(
    await page.locator(".quire-dawn-name").evaluate((el) => getComputedStyle(el).animationName),
    "none",
  );
  await title.focus();
  await page.keyboard.press("Enter");
  await title.waitFor({ state: "detached" });
  await page.getByRole("link", { name: "Create an account or sign in", exact: true }).waitFor();
  assert.equal(await page.evaluate(async () => (await indexedDB.databases()).length), 0);
  await checkViolations(page, "reduced motion");
  await reduced.close();
  if (evalProbes.length)
    console.log(`Refused string-eval probes (expected fallback): ${JSON.stringify(evalProbes)}`);
  // A 404 for one of this release's own files that then answers with its verified bytes is late
  // spreading between Cloudflare's machines, not a broken release (run 51000375635); it is
  // reported and kept in the results. Anything else, or a file that never settles, still fails.
  const assetMiss = /^404 (\/assets\/[^\s?#]+\.(?:m?js|css))$/;
  const misses = [...new Set(errors.map((e) => assetMiss.exec(e)?.[1]).filter(Boolean))];
  if (misses.length) {
    const settle = await settleReleaseAssets({ origin, manifest, paths: misses });
    await writeFile(`${results}/late-assets.json`, JSON.stringify(settle, null, 2));
    console.log(
      `Late release files: ${settle.settled.length} of ${misses.length} answered 404 in the browser and then their verified bytes (${settle.durationMs}ms): ${settle.settled.join(", ")}`,
    );
    const settled = new Set(settle.settled.map((path) => `404 ${path}`));
    errors.splice(0, errors.length, ...errors.filter((e) => !settled.has(e)));
  }
  assert.deepEqual(errors, []);
  console.log(
    `PASS live commit ${expected}: parchment, single title fade, moving carrier/rogue, click and keyboard entry, reduced motion, desktop/mobile, script policy served with no blocked scripts, no app errors.`,
  );
} catch (error) {
  await writeFile(
    `${results}/failure.json`,
    JSON.stringify(
      {
        message: error instanceof Error ? error.message : "Live release check failed",
        errors,
      },
      null,
      2,
    ),
  );
  for (const [index, context] of browser.contexts().entries()) {
    for (const [pageIndex, page] of context.pages().entries()) {
      await page
        .screenshot({ path: `${results}/failure-${index}-${pageIndex}.png` })
        .catch(() => undefined);
    }
  }
  throw error;
} finally {
  await browser.close();
}
