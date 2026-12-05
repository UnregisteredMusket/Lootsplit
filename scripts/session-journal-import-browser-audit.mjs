// Session journal import (session-journal-import.ts) in a disposable device campaign. The DM opens
// "Import sessions" on the Session journal, chooses a text file of invented session write-ups,
// reviews what was found (dates, the "Sessions 3-4" note and the preface unticked), renames one
// session and imports: one DM-private journal entry per chosen session, each starting with its
// played date. Opening the same file again unticks the sessions already in the journal, so a second
// import adds nothing. A PDF made by the browser from the same text is read the same way on the
// device. Players get no Import button. At 1280 and 390 px without sideways scrolling.
// Never targets a real campaign; every name is invented.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { openApplication, reloadApplication } from "./title-screen-navigation.mjs";
const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
  args: ["--no-sandbox"],
});
await mkdir("test-results/session-journal-import", { recursive: true });

const DOCUMENT = [
  "The Brass Lantern Company",
  "",
  "Odette Fenwick (played by Ana) - a lamplighter who hears ghosts.",
  "",
  "Session 1: The Lamplighters' Guild 2/6/26",
  "",
  "The company met at the guild hall in Corriden and took a contract to relight the old canal",
  "lamps. Odette heard whispering from the third lamp and refused to light it.",
  "",
  "Session 2 - Down the Canal 02/13/2026",
  "A barge of smugglers mistook the party for customs officers and fled, leaving a crate behind.",
  "",
  "Sessions 3-4 Overview (from memory)",
  "Two quiet weeks of repairs.",
  "",
  "Session 3: Repairs",
  "Nothing much happened.",
  "",
  "Session 4: The Crate March 6, 2026",
  "Inside the crate: forty lamp wicks and a map of the sewers.",
].join("\n");

const noOverflow = async (page, label) => {
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
    false,
    `${label}: the page scrolls sideways`,
  );
  const dialog = page.getByRole("dialog");
  if (await dialog.count())
    assert.equal(
      await dialog.evaluate((el) => el.scrollWidth > el.clientWidth + 1),
      false,
      `${label}: the dialog scrolls sideways`,
    );
};
const entries = (page) =>
  page.evaluate(async () => {
    const { economySnapshot } = await import("/src/lib/quire/economy.ts");
    return (await economySnapshot()).journal?.entries ?? [];
  });
const seatAs = (page, purseIds) =>
  page.evaluate(async (ids) => {
    const { setSeat, DM_SEAT } = await import("/src/lib/quire/table.ts");
    setSeat(ids ? { ...DM_SEAT, role: "player", purseIds: ids, shopIds: [], openedAt: Date.now() } : DM_SEAT);
  }, purseIds);
const chooseFile = (dialog, name, mimeType, buffer) =>
  dialog.getByLabel("Choose a session document").setInputFiles({ name, mimeType, buffer });

try {
  // A PDF of the same text, made by the browser (text layer, page breaks wherever they fall).
  const printer = await browser.newPage();
  await printer.setContent(
    `<body style="font: 14px serif; width: 560px">${DOCUMENT.split("\n\n")
      .map((block) => `<p>${block.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>")}</p>`)
      .join("")}</body>`,
  );
  const pdf = await printer.pdf({ format: "A6" });
  await printer.close();

  for (const width of [1280, 390]) {
    const context = await browser.newContext({ viewport: { width, height: width < 400 ? 780 : 900 } });
    await context.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
    const page = await context.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await openApplication(page, origin + "/features/journal");
    await page.evaluate(async () => {
      const { applyCloudTable } = await import("/src/lib/quire/economy.ts");
      const { readJournal } = await import("/src/lib/quire/journal.ts");
      const coins = () => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
      await applyCloudTable({
        purses: [
          { id: "fund", name: "Party fund", kind: "party", coins: coins() },
          { id: "odette", name: "Odette Fenwick", kind: "character", coins: coins() },
        ],
        holdings: [],
        shops: [],
        stock: [],
        ledger: [],
        listings: [],
        loans: [],
        sheets: [],
        notes: [],
        journal: readJournal({ sessions: [], requests: [], events: [] }),
      });
    });
    await reloadApplication(page, origin + "/features/journal");
    await page.getByRole("heading", { name: "Session journal", exact: true }).waitFor();

    // DM: choose the text file and review.
    await page.getByRole("button", { name: "Import sessions", exact: true }).click();
    let dialog = page.getByRole("dialog");
    await chooseFile(dialog, "brass-lantern.txt", "text/plain", Buffer.from(DOCUMENT));
    await dialog.getByText("Found 4 sessions and other notes.", { exact: false }).waitFor();
    const found = dialog.getByRole("list", { name: "Sessions found" });
    assert.equal(await found.getByRole("listitem").count(), 6, "preface, four sessions and one note");
    assert.equal(await dialog.getByRole("checkbox", { name: "Import Campaign notes" }).isChecked(), false);
    assert.equal(
      await dialog.getByRole("checkbox", { name: "Import Sessions 3-4 Overview (from memory)" }).isChecked(),
      false,
    );
    assert.equal(await dialog.getByRole("checkbox", { name: "Import Session 1: The Lamplighters' Guild" }).isChecked(), true);
    await dialog.getByText("Played February 13, 2026", { exact: false }).waitFor();
    await dialog.getByText("No date in the heading", { exact: false }).waitFor();
    await dialog.getByLabel("Title for Session 3: Repairs").fill("Session 3: Repairs and rumours");
    assert.equal(await dialog.getByLabel("Imported entries visibility").inputValue(), "dm");
    await noOverflow(page, `review ${width}`);
    await page.screenshot({ path: `test-results/session-journal-import/review-${width}.png`, fullPage: true });
    await dialog.getByRole("button", { name: "Import 4 entries", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    let saved = await entries(page);
    assert.deepEqual(
      saved.map((e) => e.title),
      [
        "Session 1: The Lamplighters' Guild",
        "Session 2: Down the Canal",
        "Session 3: Repairs and rumours",
        "Session 4: The Crate",
      ],
    );
    assert.ok(saved.every((e) => e.visibility === "dm" && e.purseId === ""));
    assert.match(saved[0].text, /^Played February 6, 2026\n\nThe company met at the guild hall in Corriden and took a contract/);
    assert.equal(saved[2].text, "Nothing much happened.");
    await page.getByText("Session 4: The Crate").first().waitFor();

    // The same file again: everything already imported is unticked; nothing is written twice.
    await page.getByRole("button", { name: "Import sessions", exact: true }).click();
    dialog = page.getByRole("dialog");
    await chooseFile(dialog, "brass-lantern.txt", "text/plain", Buffer.from(DOCUMENT));
    await dialog.getByText("Already in the journal", { exact: false }).first().waitFor();
    assert.equal(await dialog.getByRole("checkbox", { name: "Import Session 1: The Lamplighters' Guild" }).isChecked(), false);
    // Session 3 was renamed, so its generated title is new: it is the only one offered.
    await dialog.getByRole("button", { name: "Import 1 entry", exact: true }).waitFor();
    await dialog.getByRole("checkbox", { name: "Import Session 3: Repairs" }).uncheck();
    assert.equal(await dialog.getByRole("button", { name: "Import 0 entries" }).isDisabled(), true);

    // A PDF is read on this device and finds the same sessions.
    await dialog.getByRole("button", { name: "Choose another document" }).click();
    await chooseFile(dialog, "brass-lantern.pdf", "application/pdf", pdf);
    await dialog.getByText("Found 4 sessions and other notes.", { exact: false }).waitFor({ timeout: 60_000 });
    await dialog.getByText("Played March 6, 2026", { exact: false }).waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.equal((await entries(page)).length, 4);

    // Players: no import.
    await seatAs(page, ["odette"]);
    await reloadApplication(page, origin + "/features/journal");
    await page.getByRole("heading", { name: "Session journal", exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Import sessions" }).count(), 0);
    await seatAs(page, null);

    assert.deepEqual(errors, [], `page errors at ${width}`);
    await context.close();
  }
  console.log("Session journal import browser audit passed.");
} finally {
  await browser.close();
}
