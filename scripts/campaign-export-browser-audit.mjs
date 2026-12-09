// Export this campaign as a resource pack (owner, 2026-12-08) in a disposable device campaign:
// the DM downloads the whole campaign, the file is a valid resource pack holding the places (same
// tree), shops with stock, NPCs (hidden ones too, marked), characters with their coins, quests with
// DM notes, journal entries and activity, and no picture; importing it back adds it to the Library.
// A campaign export in several parts imports in one go. At 1280 and 390 px. Every name is invented.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { openApplication, reloadApplication } from "./title-screen-navigation.mjs";
const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
await mkdir("test-results/campaign-export", { recursive: true });
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const LONG = "Saltmere is a fishing town on a grey shore.";
const noOverflow = async (page, label) =>
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${label}: the page scrolls sideways`);

try {
  for (const width of [1280, 390]) {
    const context = await browser.newContext({ viewport: { width, height: width < 400 ? 820 : 900 }, acceptDownloads: true });
    await context.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
    const page = await context.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await openApplication(page, origin + "/library");
    await page.evaluate(
      async ({ LONG, PNG }) => {
        const { applyCloudTable } = await import("/src/lib/quire/economy.ts");
        const { readJournal } = await import("/src/lib/quire/journal.ts");
        const coins = () => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
        const now = Date.now();
        await applyCloudTable({
          purses: [
            { id: "fund", name: "Party fund", kind: "party", coins: coins() },
            { id: "wren", name: "Wren Alder", kind: "character", coins: coins() },
            { id: "ida", name: "Ida Brack", kind: "character", control: "npc", nonParty: true, coins: coins() },
            { id: "whisper", name: "The Whisper", kind: "character", control: "npc", nonParty: true, coins: coins() },
          ],
          holdings: [],
          shops: [
            { id: "nets", name: "Netmakers' Hall", keeper: "Ida Brack", place: "Sea wall", category: "general", notes: "Rope, tar and nets.", locationId: "harbour", sellRate: 1, buyRate: 0.5, wealth: "modest", priceScale: 1 },
            { id: "cellar", name: "The Quiet Cellar", keeper: "The Whisper", place: "", category: "general", notes: "", locationId: "harbour", sellRate: 1, buyRate: 0.5, wealth: "modest", priceScale: 1 },
          ],
          stock: [], ledger: [], listings: [], loans: [], sheets: [], notes: [],
          journal: readJournal({
            sessions: [{ id: "s1", name: "Session 1", startedAt: now - 1000 }],
            market: {
              currentLocationId: "saltmere",
              locations: [
                { id: "coast", name: "Grey Coast", kind: "region", parentId: null, description: "" },
                { id: "saltmere", name: "Saltmere", kind: "town", parentId: "coast", description: LONG },
                { id: "harbour", name: "Saltmere Harbour", kind: "area", parentId: "saltmere", description: "Boats and gulls." },
                { id: "moor", name: "Black Moor", kind: "town", parentId: "coast", description: "" },
              ],
            },
            world: {
              npcs: [
                { id: "ida", name: "Ida Brack", description: "Head of the netmakers' guild.", locationId: "harbour", visible: true, barterAllowed: false, controllerPurseId: null },
                { id: "whisper", name: "The Whisper", description: "A smuggler nobody has seen.", locationId: "harbour", visible: false, barterAllowed: false, controllerPurseId: null },
              ],
              maps: [
                {
                  id: "coast-map", name: "Coast chart", image: `data:image/png;base64,${PNG}`, visible: true, locationId: "coast", type: "regional",
                  anchors: [{ locationId: "saltmere", x: 0.4, y: 0.5 }], markers: [],
                },
              ],
            },
            quests: {
              quests: [
                { id: "q-nets", title: "Mend the Sea Wall", status: "active", audience: { kind: "party" }, revealedAt: now, summary: "Ida needs hands before the storm.", dmNotes: "The wall is cursed.", giverNpcId: "ida", locationIds: ["harbour"], markers: [], areas: [], objectives: [], rewardLinks: [], log: [], createdAt: now, updatedAt: now, editedAt: now, revision: 0 },
                { id: "q-secret", title: "The Whisper's Cargo", status: "active", audience: { kind: "none" }, summary: "", giverNpcId: "whisper", locationIds: ["harbour"], markers: [], areas: [], objectives: [], rewardLinks: [], log: [], createdAt: now, updatedAt: now, editedAt: now, revision: 0 },
              ],
            },
          }),
        });
      },
      { LONG, PNG },
    );
    // Resource packs sit in the Library tools fold; their link opens it (UI audit L4).
    await page.goto(origin + "/library#resource-packs");
    await reloadApplication(page);
    const packs = page.getByRole("region", { name: "Resource packs" });
    const exporter = packs.getByLabel("Export this campaign");
    await exporter.waitFor();
    await noOverflow(page, `export ${width}`);
    const download = page.waitForEvent("download");
    await exporter.getByRole("button", { name: "Export this campaign as a resource pack" }).click();
    const file = await (await download).path();
    const text = await readFile(file, "utf8");
    const pack = JSON.parse(text);
    assert.equal(pack.format, "lootsplit.resource-pack");
    const entry = (name) => pack.entries.find((e) => e.name === name);
    assert.equal(entry("Saltmere Harbour").kind, "location");
    assert.equal(entry("Saltmere Harbour").parentId, entry("Saltmere").id);
    assert.equal(entry("Netmakers' Hall").kind, "shop");
    assert.ok(entry("The Whisper").tags.includes("hidden from players"));
    assert.match(entry("Quest: Mend the Sea Wall").text, /The wall is cursed\./);
    assert.ok(entry("Wren Alder (character)"));
    assert.ok(entry("Map: Coast chart"));
    assert.equal(text.includes("base64"), false, "no pictures");
    // Import it back: the campaign's own export is a resource pack like any other.
    await packs.getByLabel("Resource pack JSON").setInputFiles({ name: (await download).suggestedFilename(), mimeType: "application/json", buffer: Buffer.from(text) });
    assert.match((await download).suggestedFilename(), /resource pack \d{4}-\d{2}-\d{2}\.json$/);
    await packs.getByRole("button", { name: "Review resource pack" }).click();
    await packs.getByRole("button", { name: "Apply resource pack" }).click();
    await packs.getByText("Resource pack imported.", { exact: false }).waitFor();
    // A campaign export in parts: one file, imported together.
    const bundle = await page.evaluate(async () => {
      const { campaignResourcePacks } = await import("/src/lib/quire/campaign-pack-export.ts");
      const { economySnapshot } = await import("/src/lib/quire/economy.ts");
      const table = await economySnapshot();
      table.journal.market.locations.push(...Array.from({ length: 1500 }, (_, i) => ({ id: `extra-${i}`, name: `Far Region ${i}`, kind: "region", parentId: null, description: "" })));
      return campaignResourcePacks({ name: "Bigger Saga", exportedAt: Date.now(), table });
    });
    assert.ok(bundle.packs.length >= 3, "two parts plus the pack just imported");
    await packs.getByLabel("Resource pack JSON").setInputFiles({ name: "Bigger Saga resource pack.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(bundle)) });
    const review = packs.getByLabel("Resource pack bundle review");
    await review.getByText(`${bundle.packs.length} resource packs in this file`).waitFor();
    await noOverflow(page, `bundle ${width}`);
    await page.screenshot({ path: `test-results/campaign-export/bundle-${width}.png`, fullPage: true });
    await review.getByRole("button", { name: `Import all ${bundle.packs.length} packs` }).click();
    await packs.getByText(`${bundle.packs.length - 1} of ${bundle.packs.length} packs imported; the others were already here.`, { exact: false }).waitFor({ timeout: 60000 });
    const stored = await page.evaluate(async () => {
      const { economySnapshot } = await import("/src/lib/quire/economy.ts");
      return (await economySnapshot()).journal.resourceLibrary.packs.map((p) => p.title);
    });
    assert.ok(stored.some((t) => /Bigger Saga: campaign export, part 2 of/.test(t)), stored.join());
    assert.deepEqual(errors, [], `page errors at ${width}`);
    await context.close();
  }
  console.log("Campaign export browser audit passed.");
} finally {
  await browser.close();
}
