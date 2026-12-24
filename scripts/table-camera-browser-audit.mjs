// Table camera prototype (owner, 2026-12-24; design https://claude.ai/artifact/K7tXcx45NMh5W7cF8NXpLn).
// A disposable owner account and device campaign ("The Old Keep" fixture). Synthetic photos of a
// hand-drawn 6 × 4 grid on paper, taken at a slant, stand in for the phone camera: an empty sheet,
// then the party's four minis with one moved. The audit taps the four corners, checks the found
// squares and the proposed move, approves it and reads the token's new square from the campaign.
// Also: a signed-in account that is not the owner sees only the owner-only notice.
// Never targets a real campaign.
import { chromium } from "playwright";
import { expect } from "playwright/test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { localAccountDb } from "./account-dev-db.mjs";
import { openApplication } from "./title-screen-navigation.mjs";
import { journalOf, seedKeep, seatAs } from "./map-tokens-fixture.mjs";

const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(origin)) throw Error("Disposable local development only");
const out = (process.env.AUDIT_RESULTS_DIR || "test-results") + "/table-camera";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
  args: ["--no-sandbox"],
});
const DB = localAccountDb("data/account-dev.sqlite");
const errors = [];
// The photo's corners of the drawn grid (a slanted, skewed sheet), and its size.
const PHOTO = { width: 1200, height: 900 };
const CORNERS = [
  [210, 160],
  [1010, 120],
  [1080, 760],
  [150, 720],
];
// The sheet covers map squares 10–15 × 5–8; the party stands at 12–13 × 7–8.
const SHEET = { columns: 6, rows: 4, column: 10, row: 5 };

/** A PNG of white paper with a hand-drawn grid and dark round minis on the given sheet squares. */
async function photo(page, minis) {
  const url = await page.evaluate(
    ({ PHOTO, CORNERS, SHEET, minis }) => {
      const c = document.createElement("canvas");
      c.width = PHOTO.width;
      c.height = PHOTO.height;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#6b5a48"; // the table
      ctx.fillRect(0, 0, c.width, c.height);
      // Grid point (u, v) in squares → photo point, by bilinear blend of the four corners.
      const at = (u, v) => {
        const s = u / SHEET.columns,
          t = v / SHEET.rows,
          [a, b, d, e] = CORNERS;
        return [
          (1 - s) * (1 - t) * a[0] + s * (1 - t) * b[0] + s * t * d[0] + (1 - s) * t * e[0],
          (1 - s) * (1 - t) * a[1] + s * (1 - t) * b[1] + s * t * d[1] + (1 - s) * t * e[1],
        ];
      };
      ctx.fillStyle = "#f4f1ea"; // the paper, a little larger than the grid
      ctx.beginPath();
      [at(-0.4, -0.4), at(SHEET.columns + 0.4, -0.4), at(SHEET.columns + 0.4, SHEET.rows + 0.4), at(-0.4, SHEET.rows + 0.4)].forEach(([x, y], i) =>
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y),
      );
      ctx.fill();
      ctx.strokeStyle = "#2b2b2b";
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let u = 0; u <= SHEET.columns; u++) {
        ctx.moveTo(...at(u, 0));
        ctx.lineTo(...at(u, SHEET.rows));
      }
      for (let v = 0; v <= SHEET.rows; v++) {
        ctx.moveTo(...at(0, v));
        ctx.lineTo(...at(SHEET.columns, v));
      }
      ctx.stroke();
      for (const [u, v] of minis) {
        const [x, y] = at(u + 0.5, v + 0.5);
        ctx.fillStyle = "#3a2f6b";
        ctx.beginPath();
        ctx.arc(x, y, 38, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#b03a2e";
        ctx.beginPath();
        ctx.arc(x - 6, y - 8, 16, 0, Math.PI * 2);
        ctx.fill();
      }
      return c.toDataURL("image/png");
    },
    { PHOTO, CORNERS, SHEET, minis },
  );
  return Buffer.from(url.split(",")[1], "base64");
}
async function upload(page, name, minis) {
  await page.locator('input[type="file"]').setInputFiles({ name, mimeType: "image/png", buffer: await photo(page, minis) });
}
async function tapCorners(page) {
  const canvas = page.getByLabel("Photo of the table: tap the four corners of the squares", { exact: true });
  await canvas.waitFor();
  // The canvas takes the photo's size once the picture has loaded.
  await expect.poll(() => canvas.evaluate((c) => c.width)).toBe(PHOTO.width);
  for (const [x, y] of CORNERS) {
    const box = await canvas.boundingBox();
    await canvas.click({ position: { x: (x / PHOTO.width) * box.width, y: (y / PHOTO.height) * box.height } });
  }
}

try {
  // Not the owner: only the notice.
  const visitor = await browser.newContext();
  const other = await visitor.newPage();
  other.on("pageerror", (e) => errors.push(e.message));
  await openApplication(other, origin + "/table-camera");
  await expect(other.getByText("Table camera is being tested and is open only to the site owner for now.", { exact: true })).toBeVisible();
  await expect(other.getByText("1. The sheet", { exact: true })).toHaveCount(0);
  await visitor.close();

  // The owner, as DM of a disposable device campaign.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  const signup = await context.request.post(origin + "/api/account/auth/sign-up/email", {
    headers: { origin },
    data: { email: `camera-owner-${Date.now()}@example.com`, password: "disposable test password only", name: "Camera Owner" },
  });
  assert.equal(signup.status(), 200);
  await DB.prepare("INSERT INTO site_roles VALUES (?,'owner',?)").bind((await signup.json()).user.id, Date.now()).run();
  await openApplication(page, origin + "/");
  await seedKeep(page);
  await seatAs(page);
  await openApplication(page, origin + "/table-camera");
  await page.getByRole("heading", { name: "1. The sheet", exact: true }).waitFor();
  await page.getByLabel("Columns", { exact: true }).fill(String(SHEET.columns));
  await page.getByLabel("Rows", { exact: true }).fill(String(SHEET.rows));
  await page.getByLabel("Map column", { exact: true }).fill(String(SHEET.column));
  await page.getByLabel("Map row", { exact: true }).fill(String(SHEET.row));

  // The empty sheet.
  await upload(page, "empty.png", []);
  await expect(page.getByText("Tap the top-left corner of the squares (1 of 4).", { exact: true })).toBeVisible();
  await tapCorners(page);
  await expect(page.getByText(/The grid drawn over the photo should sit on your squares/)).toBeVisible();
  await page.getByRole("button", { name: "This is the empty sheet", exact: true }).click();
  await expect(page.getByText("Comparing with the empty sheet you saved.", { exact: true })).toBeVisible();

  // The party, with Bram moved from map square 13, 8 to 15, 5 (sheet squares 3, 3 → 5, 0).
  await upload(page, "party.png", [
    [2, 2],
    [3, 2],
    [2, 3],
    [5, 0],
  ]);
  await page.getByRole("heading", { name: "4. What the camera found", exact: true }).waitFor();
  await expect(page.getByText("4 squares with something on them. 3 tokens haven't moved.", { exact: true })).toBeVisible();
  const proposed = page.getByRole("listitem").filter({ hasText: "Bram: column 13, row 8 → column 15, row 5" });
  await expect(proposed).toHaveCount(1);
  await page.screenshot({ path: `${out}/proposed.png`, fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no sideways scroll at 390 px");
  await proposed.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByText("Token moved.", { exact: true })).toBeVisible();
  const bram = (await journalOf(page)).world.maps.find((m) => m.id === "keep").tokens.find((t) => t.id === "bram-token");
  assert.deepEqual([bram.column, bram.row], [15, 5]);
  // The same photo again: everything is where the camera sees it, nothing more to propose.
  await upload(page, "party-again.png", [
    [2, 2],
    [3, 2],
    [2, 3],
    [5, 0],
  ]);
  await expect(page.getByText("4 squares with something on them. 4 tokens haven't moved.", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Proposed moves", exact: true })).toHaveCount(0);

  // A mini nobody accounts for is offered as a new mini, and can be given a token.
  await upload(page, "extra.png", [
    [2, 2],
    [3, 2],
    [2, 3],
    [5, 0],
    [0, 3],
  ]);
  await page.getByRole("heading", { name: "New minis", exact: true }).waitFor();
  await page.getByLabel("Token for column 10, row 8", { exact: true }).selectOption({ label: "Sela" });
  await page.getByRole("button", { name: "Move it here", exact: true }).click();
  await expect(page.getByText("Token moved.", { exact: true })).toBeVisible();
  const sela = (await journalOf(page)).world.maps.find((m) => m.id === "keep").tokens.find((t) => t.id === "sela-token");
  assert.deepEqual([sela.column, sela.row], [10, 8]);
  await page.screenshot({ path: `${out}/assigned.png`, fullPage: true });
  assert.deepEqual(errors, []);
  console.log("Table camera audit passed");
} finally {
  await browser.close();
}
