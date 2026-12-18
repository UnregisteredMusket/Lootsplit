// NPC generator (owner, 2026-12-08: no AI) in a disposable device campaign: the DM generates a
// guard named from a saved-name list, with goods only from catalog items ticked for generators,
// edits the draft, and creates it hidden; DM notes stay on the DM's card. The Open5e stat lookup
// may or may not be reachable here; either answer is shown. 1280 and 390 px. Invented names only.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { openApplication, reloadApplication } from "./title-screen-navigation.mjs";
const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
const noOverflow = async (page, label) =>
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${label}: sideways scroll`);
const snapshot = (page) =>
  page.evaluate(async () => {
    const { economySnapshot } = await import("/src/lib/quire/economy.ts");
    return JSON.parse(JSON.stringify(await economySnapshot()));
  });

try {
  for (const width of [1280, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    await context.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
    const page = await context.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await openApplication(page, origin + "/features/npcs");
    await page.evaluate(async () => {
      const { applyCloudTable, addLexemeRows, addCatalogRows } = await import("/src/lib/quire/economy.ts");
      const { readJournal } = await import("/src/lib/quire/journal.ts");
      const coins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
      await applyCloudTable({
        purses: [{ id: "hero", name: "Odile Marsh", kind: "character", coins }],
        holdings: [], shops: [], stock: [], ledger: [], listings: [], loans: [], sheets: [], notes: [],
        journal: readJournal({
          sessions: [], requests: [], events: [],
          market: {
            currentLocationId: "town",
            locations: [
              { id: "vale", name: "Fernvale", kind: "region", parentId: null, description: "" },
              { id: "town", name: "Reedholm", kind: "town", parentId: "vale", description: "" },
            ],
          },
          world: { npcs: [] },
        }),
      });
      await addLexemeRows([
        { name: "Itzel Vane", kind: "person", bookId: "", notes: "", list: "Canopy folk" },
        { name: "Kaan Moss", kind: "person", bookId: "", notes: "", list: "Canopy folk" },
      ]);
      const base = { rarity: "common", notes: "", origin: "hand", service: false };
      await addCatalogRows([
        { ...base, id: "g1", name: "Reed spear", category: "smith", baseCopper: 150 },
        { ...base, id: "g2", name: "Bark shield", category: "smith", baseCopper: 300 },
        { ...base, id: "g3", name: "Forbidden dagger", category: "smith", baseCopper: 200, generator: false },
      ]);
    });
    await reloadApplication(page, origin + "/features/npcs");
    await page.getByRole("button", { name: /^Generate an NPC/ }).first().click();
    const panel = page.getByRole("region", { name: "NPC generator" });
    await panel.getByLabel("Occupation").selectOption("guard");
    await panel.getByLabel("NPC names from").selectOption("Canopy folk");
    await panel.getByLabel("Goods lots").fill("6");
    await panel.getByLabel("Extra tags").fill("Jungle Saga");
    await panel.getByRole("button", { name: "Generate an NPC" }).click();
    const draft = panel.getByRole("region", { name: "Generated NPC draft" });
    const name = await draft.getByLabel("Generated NPC name").inputValue();
    assert.ok(["Itzel Vane", "Kaan Moss"].includes(name), name);
    assert.match(await draft.getByLabel("Generated NPC DM notes").inputValue(), /Secret: .+Stat block: Guard/);
    // The bundled SRD copy answers (owner, 2026-12-17), so the stat block is always found and
    // this no longer depends on an outside service.
    await draft.getByText(/Guard stat block found on Open5e/).waitFor({ timeout: 20000 });
    const goods = await draft.getByRole("list", { name: "Generated NPC goods" }).innerText();
    assert.ok(!goods.includes("Forbidden dagger"), "an unticked item is never generated");
    await draft.getByLabel("Generated NPC name").fill(`${name} the Watchful`);
    await noOverflow(page, `generator ${width}`);
    await draft.getByRole("button", { name: "Create this NPC" }).click();
    await panel.getByText(`${name} the Watchful was created, hidden from players.`).waitFor();
    const after = await snapshot(page);
    const npc = after.journal.world.npcs.find((n) => n.name === `${name} the Watchful`);
    assert.equal(npc.visible, false);
    assert.deepEqual(npc.tags, ["Guard", "Jungle Saga"]);
    assert.match(npc.dmNotes, /Secret:/);
    const carried = after.holdings.filter((h) => h.purseId === npc.id).map((h) => h.name);
    assert.ok(carried.every((n) => ["Reed spear", "Bark shield"].includes(n) || !n.includes("Forbidden")));
    assert.ok(!carried.includes("Forbidden dagger"));
    const notes = page.locator(`summary[aria-label="DM notes for ${name} the Watchful"]`).first();
    await notes.click();
    await page.locator(".npc-dm-notes[open]").first().getByText("Secret:", { exact: false }).waitFor();
    await noOverflow(page, `list ${width}`);
    assert.deepEqual(errors, [], `page errors at ${width}`);
    await context.close();
  }
  console.log("NPC generator browser audit passed.");
} finally {
  await browser.close();
}
