// Library entries, connections and map summaries (owner, 2026-12-08) in a disposable device
// campaign: the list shows each entry's summary and place, sorts by place and keeps to one place;
// an entry shows its whole description and its connected entries both ways; the DM writes a
// place's description; the connections map centres on an entry, opens a summary panel and moves
// to another entry; the map's place card shows a quick summary with "See more in the Library",
// which opens the entry. A player sees only what they may: no hidden NPC, no link to one, no
// draft quest. At 1280 and 390 px without sideways scrolling. Every name is invented.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { openApplication, reloadApplication } from "./title-screen-navigation.mjs";
import { chooseOption } from "./search-select-browser.mjs";
const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
await mkdir("test-results/library-connections", { recursive: true });
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const noOverflow = async (page, label) =>
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${label}: the page scrolls sideways`);
const seatAs = (page, purseIds) =>
  page.evaluate(async (ids) => {
    const { setSeat, DM_SEAT } = await import("/src/lib/quire/table.ts");
    setSeat(ids ? { ...DM_SEAT, role: "player", purseIds: ids, shopIds: [], openedAt: Date.now() } : DM_SEAT);
  }, purseIds);
const LONG = "Saltmere is a fishing town on a grey shore. Its lamps burn whale oil and its harbour freezes in deep winter. The guild of netmakers keeps the old sea wall, and every spring the town holds a market of tar and rope that draws traders from three valleys away.";

try {
  for (const width of [1280, 390]) {
    const context = await browser.newContext({ viewport: { width, height: width < 400 ? 820 : 900 } });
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
                { id: "q-nets", title: "Mend the Sea Wall", status: "active", audience: { kind: "party" }, revealedAt: now, summary: "Ida needs hands before the storm.", giverNpcId: "ida", locationIds: ["harbour"], markers: [], areas: [], objectives: [], rewardLinks: [], log: [], createdAt: now, updatedAt: now, editedAt: now, revision: 0 },
                { id: "q-secret", title: "The Whisper's Cargo", status: "active", audience: { kind: "none" }, summary: "", giverNpcId: "whisper", locationIds: ["harbour"], markers: [], areas: [], objectives: [], rewardLinks: [], log: [], createdAt: now, updatedAt: now, editedAt: now, revision: 0 },
              ],
            },
          }),
        });
      },
      { LONG, PNG },
    );
    await reloadApplication(page, origin + "/library");
    await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    const records = page.getByRole("region", { name: "Campaign library records" });
    const row = (name) => records.locator(".library-record-list a").filter({ has: page.locator("strong", { hasText: new RegExp(`^${name}$`) }) });

    // The list: each entry's summary and place; sort by place; keep to Saltmere and inside it.
    await records.getByLabel("Sort records by").selectOption("place");
    await chooseOption(records.getByLabel("Library place"), "saltmere");
    const ida = row("Ida Brack");
    await ida.getByText("Head of the netmakers' guild.").waitFor();
    await ida.getByText(/NPC · Grey Coast \/ Saltmere \/ Saltmere Harbour/).waitFor();
    const names = await records.locator(".library-record-list a strong").allInnerTexts();
    assert.ok(names.includes("Netmakers' Hall") && names.includes("Mend the Sea Wall"), names.join());
    assert.ok(!names.includes("Black Moor"), "outside the place is left out");
    await noOverflow(page, `list ${width}`);
    await page.screenshot({ path: `test-results/library-connections/list-${width}.png`, fullPage: true });

    // An entry: the whole description, connected entries both ways, Show on map.
    await row("Saltmere Harbour").click();
    const entry = page.getByRole("article", { name: "Library entry" });
    await entry.getByRole("heading", { name: "Saltmere Harbour" }).waitFor();
    const linked = entry.getByRole("region", { name: "Connected entries" });
    for (const name of ["Saltmere", "Ida Brack", "Netmakers' Hall", "Mend the Sea Wall", "The Whisper's Cargo"]) await linked.getByText(name, { exact: true }).waitFor();
    assert.ok(await entry.getByRole("link", { name: "Show on map →" }).count());
    // The DM writes the moor's description here.
    await chooseOption(records.getByLabel("Library place"), "coast");
    await row("Black Moor").click();
    await entry.getByRole("heading", { name: "Black Moor" }).waitFor();
    await entry.getByText("No description yet.").waitFor();
    await entry.getByRole("button", { name: "Write a description" }).click();
    await entry.getByLabel("Description of Black Moor").fill("Peat fires and standing stones.");
    await entry.getByRole("button", { name: "Save description" }).click();
    await entry.getByText("Peat fires and standing stones.").waitFor();

    // The connections map: centred on the open entry, a panel per entry, Centre here moves it.
    await entry.getByRole("button", { name: "Show connections" }).click();
    const web = page.getByRole("region", { name: "Library connections" });
    await web.getByText("1 connection for Black Moor").waitFor();
    await records.locator("#library-views").getByRole("tab", { name: "List" }).click();
    await row("Ida Brack").click();
    await entry.getByRole("heading", { name: "Ida Brack" }).waitFor();
    await entry.getByRole("button", { name: "Show connections" }).click();
    await web.getByText(/connections? for Ida Brack/).waitFor();
    await web.locator(".library-web-node", { hasText: "Netmakers' Hall" }).click();
    const panel = page.getByRole("complementary", { name: "About Netmakers' Hall" });
    await panel.getByText("Rope, tar and nets.").waitFor();
    await panel.getByRole("button", { name: "Centre here" }).click();
    await web.getByText(/connections? for Netmakers' Hall/).waitFor();
    await web.getByRole("checkbox", { name: "Two steps" }).check();
    await web.locator(".library-web-node", { hasText: "Saltmere" }).first().waitFor();
    await web.getByRole("button", { name: "Zoom in" }).click();
    await noOverflow(page, `connections ${width}`);
    await page.screenshot({ path: `test-results/library-connections/web-${width}.png`, fullPage: true });
    await web.locator(".library-web-node", { hasText: "Saltmere Harbour" }).first().click();
    await page.getByRole("complementary", { name: "About Saltmere Harbour" }).getByRole("button", { name: "Open entry" }).click();
    await entry.getByRole("heading", { name: "Saltmere Harbour" }).waitFor();

    // The map: a quick summary of the place and "See more in the Library".
    await openApplication(page, origin + "/maps?map=coast-map&record=location%3Asaltmere");
    const card = page.getByRole("region", { name: "Map record details" });
    const summary = card.locator(".map-place-summary").first();
    await summary.getByText(/^Saltmere is a fishing town on a grey shore\./).waitFor();
    const shown = await summary.locator("p").first().innerText();
    assert.ok(shown.length <= 221 && shown.length < LONG.length, "a summary, not the whole description");
    await noOverflow(page, `map ${width}`);
    await page.screenshot({ path: `test-results/library-connections/map-${width}.png`, fullPage: true });
    await summary.getByRole("link", { name: "See more in the Library →" }).click();
    await entry.getByRole("heading", { name: "Saltmere" }).waitFor();
    await entry.getByText("traders from three valleys away").waitFor();

    // A player: no hidden NPC, no link to them, no draft quest.
    await seatAs(page, ["wren"]);
    await openApplication(page, origin + "/library?record=" + encodeURIComponent('record:["location","harbour"]') + "#records");
    await entry.getByRole("heading", { name: "Saltmere Harbour" }).waitFor();
    await entry.getByRole("region", { name: "Connected entries" }).getByText("Mend the Sea Wall", { exact: true }).waitFor();
    const text = await page.evaluate(() => document.body.innerText);
    for (const secret of ["The Whisper", "Whisper's Cargo", "smuggler"]) assert.equal(text.includes(secret), false, `player sees ${secret}`);
    await entry.getByRole("button", { name: "Show connections" }).click();
    await web.getByText(/connections? for Saltmere Harbour/).waitFor();
    assert.equal(await web.getByText("The Whisper").count(), 0);
    assert.equal(await page.getByRole("button", { name: "Write a description" }).count(), 0, "players don't edit places");
    await page.screenshot({ path: `test-results/library-connections/player-${width}.png`, fullPage: true });
    await seatAs(page, null);

    assert.deepEqual(errors, [], `page errors at ${width}`);
    await context.close();
  }
  console.log("Library connections browser audit passed.");
} finally {
  await browser.close();
}
