// Library › Library tools › Import files and Blank files (owner, 2026-12-11) in a disposable device
// campaign. Blank files downloads an index workbook with the importer's sheets. Import files takes
// several files at once and says what each is: a filled-in index (new places, an NPC, a shop and a
// quest are added after the review), a quest list (its review opens), a names list and a PDF (it
// asks), an NPC file (sent to NPCs). At 1280 and 390 px. Every name is invented.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { openApplication } from "./title-screen-navigation.mjs";

const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
await mkdir("test-results/import-files", { recursive: true });
const noOverflow = async (page, label) =>
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${label}: the page scrolls sideways`);
const QUESTS_CSV = "Quest name,Type,Quest giver,What players read\r\nFind the Tar,Side,Ida Brack,The pitch has run out.\r\n";

try {
  for (const width of [1280, 390]) {
    const context = await browser.newContext({ viewport: { width, height: width < 400 ? 820 : 900 }, acceptDownloads: true });
    await context.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
    const page = await context.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await openApplication(page, origin + "/library");
    await page.evaluate(async () => {
      const { applyCloudTable } = await import("/src/lib/quire/economy.ts");
      const { readJournal } = await import("/src/lib/quire/journal.ts");
      const coins = () => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
      await applyCloudTable({
        purses: [
          { id: "fund", name: "Party fund", kind: "party", coins: coins() },
          { id: "ida", name: "Ida Brack", kind: "character", control: "npc", nonParty: true, coins: coins() },
        ],
        holdings: [], shops: [], stock: [], ledger: [], listings: [], loans: [], sheets: [], notes: [],
        journal: readJournal({
          sessions: [{ id: "s1", name: "Session 1", startedAt: Date.now() - 1000 }],
          market: { currentLocationId: null, locations: [{ id: "coast", name: "Grey Coast", kind: "region", parentId: null, description: "" }] },
          world: { npcs: [{ id: "ida", name: "Ida Brack", description: "A netmaker.", locationId: "coast", visible: true, barterAllowed: false, controllerPurseId: null }] },
        }),
      });
    });
    await openApplication(page, origin + "/library#import-files");
    const imports = page.getByRole("region", { name: "Import files" });
    await imports.waitFor();

    // Blank files: the index workbook downloads with the importer's sheets.
    const blank = page.getByRole("region", { name: "Blank files" });
    const [download] = await Promise.all([page.waitForEvent("download"), blank.getByRole("button", { name: "Download .xlsx" }).click()]);
    assert.equal(download.suggestedFilename(), "Lootsplitter index - blank.xlsx");
    const bytes = [...(await readFile(await download.path()))];
    const names = await page.evaluate(async (b) => {
      const { readXlsx } = await import("/src/lib/quire/quest-import.ts");
      return (await readXlsx(new Uint8Array(b))).map((t) => `${t.name}:${t.rows[0]?.[0] ?? ""}`);
    }, bytes);
    // With the book sheets named after the open5e.com categories (2026-12-23).
    assert.deepEqual(names, [
      "Read me:Lootsplitter campaign index", "Places:Place", "NPCs:NPC", "Shops:Shop", "Quests:Quest",
      "Monsters:Creature", "Magic Items:Item", "Classes:Option", "Species:Species", "Spells:Spell", "Backgrounds:Background",
      "Feats:Feat", "Equipment:Item", "Rules:Rule", "Conditions:Condition", "Lootsplitter:lootsplit.index-workbook",
    ]);

    // A filled-in copy of that workbook (the generator's own rows stand in for what a DM types).
    const filled = await page.evaluate(async () => {
      const { blankIndexWorkbook } = await import("/src/lib/quire/blank-files.ts");
      return [
        ...blankIndexWorkbook(undefined, {
          Places: [["Fenwick", "Town", "Grey Coast", "Tar and pine."]],
          NPCs: [["Old Marrow", "Fenwick", "A tar boiler.", "Knows the smugglers.", "", "shrewd"]],
          Shops: [["Pitch & Pine", "Fenwick", "Old Marrow", "General", "Tar by the barrel."]],
          Quests: [["Seal the Hull", "Act 1", "Side", "Active", "Old Marrow", "Fenwick", "The boat leaks."]],
          Monsters: [["Frost Wisp", "Creature", "Small elemental, neutral", "1/2", "100", "13", "18", "3", "My Bestiary p.12", "14", "A drifting cold light."]],
          Spells: [["Rime Lance", "Spell", "2nd-level evocation · Sorcerer, Wizard", "My Grimoire p.40", "", "A spear of ice."]],
        }),
      ];
    });
    await imports.getByLabel("Choose files to import").setInputFiles([
      { name: "Fenwick index.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(filled) },
      { name: "side quests.csv", mimeType: "text/csv", buffer: Buffer.from(QUESTS_CSV) },
      { name: "harbour folk.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ format: "lootsplit.npcs", version: 1, npcs: [{ name: "Gull" }] })) },
      { name: "Session notes.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") },
    ]);
    const list = imports.getByRole("list", { name: "Files to import" });
    const card = (name) => list.getByRole("listitem", { name });
    await card("Fenwick index.xlsx").getByText("Index workbook · 1 places, 1 NPCs, 1 shops, 1 quests, 1 monsters, 1 spells").waitFor();
    await card("side quests.csv").getByText("Quest list · 1 row").waitFor();
    await card("harbour folk.json").getByText("Imported from NPCs › Import NPCs.", { exact: false }).waitFor();
    const pdf = card("Session notes.pdf");
    await pdf.getByText("What is this file?").waitFor();
    await pdf.getByRole("button", { name: "Rulebook or adventure" }).click();
    await pdf.getByText("Imported from Books › Import PDF", { exact: false }).waitFor();
    await noOverflow(page, `cards ${width}`);
    await page.screenshot({ path: `test-results/import-files/cards-${width}.png`, fullPage: true });

    // The quest list opens the Quests import's own review.
    await card("side quests.csv").getByRole("button", { name: "Open its review" }).click();
    const questDialog = page.getByRole("dialog", { name: "Import a quest list" });
    await questDialog.waitFor();
    await questDialog.getByText("Find the Tar", { exact: false }).first().waitFor();
    await page.keyboard.press("Escape");
    await questDialog.waitFor({ state: "detached" });

    // The index: new names are listed, then added.
    await card("Fenwick index.xlsx").getByRole("button", { name: "Review changes" }).click();
    const review = card("Fenwick index.xlsx").getByLabel("Index workbook review");
    await review.getByText("6 of 6 entries to add or update").waitFor();
    // Book sheets: one group per category, kept with the DM.
    await review.getByText("Monsters: 1 of 1").click();
    await review.getByText("Only you see it", { exact: false }).first().waitFor();
    await review.getByText("New NPCs: 1 of 1").click();
    await review.getByText("Hidden from players until you reveal them.").waitFor();
    await noOverflow(page, `review ${width}`);
    await page.screenshot({ path: `test-results/import-files/review-${width}.png`, fullPage: true });
    await review.getByRole("button", { name: "Apply 6 updates" }).click();
    await review.waitFor({ state: "detached" });
    const stored = await page.evaluate(async () => {
      const { economySnapshot } = await import("/src/lib/quire/economy.ts");
      const t = await economySnapshot();
      const fenwick = t.journal.market.locations.find((l) => l.name === "Fenwick");
      const marrow = t.journal.world.npcs.find((n) => n.name === "Old Marrow");
      return {
        fenwick: fenwick && [fenwick.kind, fenwick.parentId, fenwick.description],
        marrow: marrow && [marrow.locationId === fenwick?.id, marrow.visible, marrow.dmNotes, marrow.barter?.stance],
        shop: t.shops.filter((s) => s.name === "Pitch & Pine").map((s) => [s.keeper, s.locationId === fenwick?.id, s.notes]),
        quest: t.journal.quests.quests.filter((q) => q.title === "Seal the Hull").map((q) => [q.audience.kind, q.giverNpcId === marrow?.id, q.summary, q.arc]),
        book: (t.journal.resourceLibrary?.packs ?? []).filter((p) => p.id === "index-workbook-book-entries").map((p) => p.entries.map((e) => [e.kind, e.name, e.kind === "creature" ? e.stats.cr : null, e.sources[0].pdfPage])),
      };
    });
    assert.deepEqual(stored, {
      fenwick: ["town", "coast", "Tar and pine."],
      marrow: [true, false, "Knows the smugglers.", "shrewd"],
      shop: [["Old Marrow", true, "Type: General\n\nTar by the barrel."]],
      quest: [["none", true, "The boat leaks.", "Act 1"]],
      book: [[["creature", "Frost Wisp", 0.5, 14], ["reference", "Rime Lance", null, 40]]],
    });
    assert.deepEqual(errors, [], `page errors at ${width}`);
    await context.close();
  }
  console.log("Import files browser audit passed.");
} finally {
  await browser.close();
}
