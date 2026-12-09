// Update from an index workbook (owner, 2026-12-09) in a disposable device campaign: the DM
// chooses a filled-in index; the review lists only what is missing (an empty place description, an
// NPC's DM notes, a shop's type, a quest's reward and place) and what is kept (a written
// description); a move the region › town › area rules allow is made; Apply saves them, and choosing
// the workbook again finds nothing left. At 1280 and 390 px. Every name is invented.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { openApplication, reloadApplication } from "./title-screen-navigation.mjs";
const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
await mkdir("test-results/index-workbook", { recursive: true });
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const LONG = "Saltmere is a fishing town on a grey shore.";
const noOverflow = async (page, label) =>
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${label}: the page scrolls sideways`);
/** A minimal stored (uncompressed) .xlsx built in memory. */
async function tinyXlsx(sheets) {
  const files = [];
  const names = Object.keys(sheets);
  files.push([
    "xl/workbook.xml",
    `<?xml version="1.0"?><x:workbook xmlns:x="m" xmlns:r="r"><x:sheets>${names.map((n, i) => `<x:sheet name="${n}" sheetId="${i + 1}" r:id="R${i}"/>`).join("")}</x:sheets></x:workbook>`,
  ]);
  files.push([
    "xl/_rels/workbook.xml.rels",
    `<?xml version="1.0"?><Relationships>${names.map((_, i) => `<Relationship Id="R${i}" Target="/xl/worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`,
  ]);
  names.forEach((n, i) => {
    const rows = sheets[n].map(
      (r, ri) => `<x:row r="${ri + 1}">${r.map((c, ci) => `<x:c r="${String.fromCharCode(65 + ci)}${ri + 1}" t="inlineStr"><x:is><x:t>${c.replace(/&/g, "&amp;")}</x:t></x:is></x:c>`).join("")}</x:row>`,
    );
    files.push([`xl/worksheets/sheet${i + 1}.xml`, `<?xml version="1.0"?><x:worksheet><x:sheetData>${rows.join("")}</x:sheetData></x:worksheet>`]);
  });
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, body] of files) {
    const n = enc.encode(name);
    const data = enc.encode(body);
    const local = new Uint8Array(30 + n.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, n.length, true);
    local.set(n, 30);
    const c = new Uint8Array(46 + n.length);
    const cv = new DataView(c.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, n.length, true);
    cv.setUint32(42, offset, true);
    c.set(n, 46);
    parts.push(local, data);
    central.push(c);
    offset += local.length + data.length;
  }
  const size = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, size, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const workbook = await tinyXlsx({
  Places: [
    ["Place", "Type", "Inside", "Places inside", "NPCs here", "Shops here", "Party is here", "Description"],
    ["Black Moor", "Town", "Grey Coast", "0", "0", "0", "", "Peat fires and standing stones."],
    ["Saltmere", "Town", "Grey Coast", "1", "0", "0", "Yes", "Some other words."],
    ["Saltmere Harbour", "Area", "Black Moor", "0", "2", "2", "", "Boats."],
  ],
  NPCs: [["NPC", "Where", "Players", "Tags", "Coins", "Description (summary)", "DM notes", "Sources", "Deceased"], ["Ida Brack", "", "", "", "", "", "Owes the guild ten gold.", "", ""]],
  Shops: [["Shop", "Where", "Keeper", "Category", "Wealth", "Sell rate", "Buy rate", "Status", "Type", "Stock lines", "Notes"], ["Netmakers' Hall", "", "Ida Brack", "", "", "", "", "", "Ropewalk", "1", ""]],
  Quests: [
    ["Quest", "ID", "Arc", "Type", "Status", "Players", "Quest giver", "What players read", "Objective (DM summary)", "Prerequisite / trigger", "Comes after", "Outcome / follow-up", "Downtime", "Book page", "Promised reward"],
    ["Mend the Sea Wall", "", "", "", "", "", "None", "", "", "", "", "", "None", "", "Ten gold and a net."],
  ],
  Index: [["Name", "Type", "Detail", "Where", "Players", "Summary", "Source", "Open"], ["Mend the Sea Wall", "Quest", "", "Black Moor, by the stones", "", "", "", ""]],
});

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
                { id: "q-nets", title: "Mend the Sea Wall", status: "active", audience: { kind: "party" }, revealedAt: now, summary: "Ida needs hands before the storm.", dmNotes: "The wall is cursed.", giverNpcId: "ida", locationIds: ["harbour"], markers: [], areas: [], objectives: [], rewardLinks: [], log: [], createdAt: now, updatedAt: now, editedAt: now, revision: 0 },
                { id: "q-secret", title: "The Whisper's Cargo", status: "active", audience: { kind: "none" }, summary: "", giverNpcId: "whisper", locationIds: ["harbour"], markers: [], areas: [], objectives: [], rewardLinks: [], log: [], createdAt: now, updatedAt: now, editedAt: now, revision: 0 },
              ],
            },
          }),
        });
      },
      { LONG, PNG },
    );
    // The workbook update sits in the Library tools fold; its link opens it (UI audit L4).
    await openApplication(page, origin + "/library#index-workbook");
    const panel = page.getByRole("region", { name: "Update from an index workbook" });
    await panel.getByLabel("Index workbook").setInputFiles({ name: "Saltmere index - filled.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(workbook) });
    const review = panel.getByLabel("Index workbook review");
    await review.getByText("5 of 5 entries to update · 2 kept as they are").waitFor();
    await review.getByText("Places: 2 of 2").click();
    await review.getByText("Description (players read this): Peat fires and standing stones.").waitFor();
    await review.getByText("Kept as they are (2)").click();
    await review.getByText(/Saltmere: Already has a description/).waitFor();
    await review.getByText(/Saltmere Harbour: Already has a description/).waitFor();
    await review.getByText("Inside: Black Moor").waitFor();
    await noOverflow(page, `review ${width}`);
    await page.screenshot({ path: `test-results/index-workbook/review-${width}.png`, fullPage: true });
    await review.getByRole("button", { name: "Apply 5 updates" }).click();
    await review.waitFor({ state: "detached" });
    const stored = await page.evaluate(async () => {
      const { economySnapshot } = await import("/src/lib/quire/economy.ts");
      const t = await economySnapshot();
      return {
        moor: t.journal.market.locations.find((l) => l.id === "moor"),
        harbour: t.journal.market.locations.find((l) => l.id === "harbour"),
        ida: t.journal.world.npcs.find((n) => n.id === "ida"),
        shop: t.shops.find((s) => s.id === "nets"),
        quest: t.journal.quests.quests.find((q) => q.id === "q-nets"),
      };
    });
    assert.equal(stored.moor.description, "Peat fires and standing stones.");
    assert.equal(stored.ida.dmNotes, "Owes the guild ten gold.");
    assert.equal(stored.shop.notes, "Rope, tar and nets.\n\nType: Ropewalk");
    assert.equal(stored.quest.rewardText, "Ten gold and a net.");
    assert.deepEqual(stored.quest.locationIds, ["harbour", "moor"]);
    assert.match(stored.quest.dmNotes, /Where: Black Moor, by the stones/);
    // An area may move into another town.
    assert.equal(stored.harbour.parentId, "moor");
    // Again: nothing left to add.
    await panel.getByLabel("Index workbook").setInputFiles({ name: "Saltmere index - filled.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(workbook) });
    await review.getByText("Nothing is missing", { exact: false }).waitFor();
    assert.deepEqual(errors, [], `page errors at ${width}`);
    await context.close();
  }
  console.log("Index workbook update browser audit passed.");
} finally {
  await browser.close();
}
