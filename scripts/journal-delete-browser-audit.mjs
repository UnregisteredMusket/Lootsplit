// Deleting journal entries (owner, 2026-12-08: "Journal entries can be deleted by the DM or whoever
// makes the entry") in a disposable device campaign. The DM deletes one entry from its page and
// two more by selecting them; a player sees Delete only on the entry they wrote, deletes it, and
// can't select the DM's party entry. Every delete asks first. At 1280 and 390 px without sideways
// scrolling. Never targets a real campaign; every name is invented.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { openApplication, reloadApplication } from "./title-screen-navigation.mjs";
const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
await mkdir("test-results/journal-delete", { recursive: true });

const noOverflow = async (page, label) =>
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${label}: sideways scroll`);
const titles = (page) =>
  page.evaluate(async () => {
    const { economySnapshot } = await import("/src/lib/quire/economy.ts");
    return ((await economySnapshot()).journal?.entries ?? []).map((e) => e.title);
  });
const seatAs = (page, purseIds) =>
  page.evaluate(async (ids) => {
    const { setSeat, DM_SEAT } = await import("/src/lib/quire/table.ts");
    setSeat(ids ? { ...DM_SEAT, role: "player", purseIds: ids, shopIds: [], openedAt: Date.now() } : DM_SEAT);
  }, purseIds);
const write = (page, entry) =>
  page.evaluate(async (entry) => {
    const { executeLocalCommand } = await import("/src/lib/quire/economy.ts");
    await executeLocalCommand({ kind: "journal-note", reportIds: [], text: "The lamps went out at the mill.", ...entry });
  }, entry);

try {
  for (const width of [1280, 390]) {
    const context = await browser.newContext({ viewport: { width, height: width < 400 ? 800 : 900 } });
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
          { id: "odile", name: "Odile Marsh", kind: "character", coins: coins() },
        ],
        holdings: [], shops: [], stock: [], ledger: [], listings: [], loans: [], sheets: [], notes: [],
        journal: readJournal({ sessions: [], requests: [], events: [] }),
      });
    });
    for (const [title, visibility] of [["Lantern Road", "party"], ["Mill Secrets", "dm"], ["Canal Ghost", "party"], ["Smugglers", "dm"]])
      await write(page, { title, visibility, purseId: "" });
    await reloadApplication(page, origin + "/features/journal");
    await page.getByRole("heading", { name: "Session journal", exact: true }).waitFor();

    // One entry from its page.
    await page.getByRole("navigation", { name: "Journal contents" }).getByRole("button", { name: /Lantern Road/ }).click();
    await page.getByRole("button", { name: "Delete entry", exact: true }).click();
    const confirm = page.getByRole("alertdialog", { name: "Delete “Lantern Road”?" });
    await confirm.getByText("Archived session reports keep their own copies", { exact: false }).waitFor();
    await confirm.getByRole("button", { name: "Delete entry" }).click();
    await page.waitForFunction(async () => {
      const { economySnapshot } = await import("/src/lib/quire/economy.ts");
      return !((await economySnapshot()).journal?.entries ?? []).some((e) => e.title === "Lantern Road");
    });

    // Two by selecting them.
    await page.getByRole("button", { name: "Select entries" }).click();
    await page.getByLabel("Select Mill Secrets").check();
    await page.getByLabel("Select Smugglers").check();
    await noOverflow(page, `select ${width}`);
    await page.screenshot({ path: `test-results/journal-delete/select-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: "Delete selected (2)" }).click();
    await page.getByRole("alertdialog", { name: "Delete 2 journal entries?" }).getByRole("button", { name: "Delete 2 entries" }).click();
    await page.waitForFunction(async () => {
      const { economySnapshot } = await import("/src/lib/quire/economy.ts");
      return ((await economySnapshot()).journal?.entries ?? []).length === 1;
    });
    assert.deepEqual(await titles(page), ["Canal Ghost"]);

    // A player: Delete only on what they wrote.
    await seatAs(page, ["odile"]);
    await write(page, { title: "Odile's Diary", visibility: "player", purseId: "odile" });
    await reloadApplication(page, origin + "/features/journal");
    await page.getByRole("heading", { name: "Session journal", exact: true }).waitFor();
    const contents = page.getByRole("navigation", { name: "Journal contents" });
    await contents.getByRole("button", { name: /Canal Ghost/ }).click();
    assert.equal(await page.getByRole("button", { name: "Delete entry", exact: true }).count(), 0, "not on the DM's entry");
    await page.getByRole("button", { name: "Select entries" }).click();
    assert.equal(await page.getByLabel("Select Canal Ghost").isDisabled(), true);
    await page.getByRole("button", { name: "Done selecting" }).click();
    await contents.getByRole("button", { name: /Odile's Diary/ }).click();
    await page.getByRole("button", { name: "Delete entry", exact: true }).click();
    await page.getByRole("alertdialog", { name: "Delete “Odile's Diary”?" }).getByRole("button", { name: "Delete entry" }).click();
    await page.waitForFunction(async () => {
      const { economySnapshot } = await import("/src/lib/quire/economy.ts");
      return !((await economySnapshot()).journal?.entries ?? []).some((e) => e.title === "Odile's Diary");
    });
    assert.deepEqual(await titles(page), ["Canal Ghost"]);
    await seatAs(page, null);
    assert.deepEqual(errors, [], `page errors at ${width}`);
    await context.close();
  }
  console.log("Journal delete browser audit passed.");
} finally {
  await browser.close();
}
