// Quest index import and connections (docs/QUESTS.md "Connections") in a disposable device
// campaign. The DM imports an invented two-sheet quest list (CSV per sheet is pasted, then a CSV
// file): columns are recognised, a repeated row is left out, connections come from the
// prerequisite and outcome columns, and every quest arrives as a DM-only draft with its type, arc
// and DM notes. The connections view lays the arcs out and lights a chain; the editor adds a
// connection with a note. A player who knows two connected quests sees the link but not the note,
// and nothing about a draft. The map zooms, pans and opens a panel per quest; Quests is a main
// navigation tab for both roles. Givers match NPCs or become hidden NPCs; drafts are deleted one at a
// time, by ticking, or all at once. Importing again after the first run creates nothing twice. At 1280
// and 390 px without sideways scrolling. Never targets a real campaign; every name is invented.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { openApplication, reloadApplication } from "./title-screen-navigation.mjs";
const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
await mkdir("test-results/quest-import", { recursive: true });

const CSV = [
  "Brass Lantern Company quest index,,,,,,",
  "ID,Type,Quest / event,Questgiver,Prerequisite / trigger,Outcome / follow-up,DM notes",
  "BL-01,Quest,The Unlit Lamp,Odette Fenwick,None,Lamp Relit → The Canal Ghost,Starts at the guild",
  'BL-02,Quest,The Canal Ghost,—,"The Unlit Lamp completed; week 3",May lead to Smugglers’ Crate,The ghost is the old lamplighter',
  "BL-03,Event,Smugglers' Crate,Customs House,Week 4,Alternative to The Unlit Lamp,",
  "BL-04,Quest,The Unlit Lamp,Odette Fenwick,None,Same quest as BL-01,",
  "BL-05,Quest,Wicks for the Winter,Odette Fenwick,None,,Standalone",
].join("\n");
const SECRET = "The ghost is the old lamplighter";

const noOverflow = async (page, label) => {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${label}: the page scrolls sideways`);
};
const quests = (page) =>
  page.evaluate(async () => {
    const { economySnapshot } = await import("/src/lib/quire/economy.ts");
    return (await economySnapshot()).journal?.quests?.quests ?? [];
  });
const seatAs = (page, purseIds) =>
  page.evaluate(async (ids) => {
    const { setSeat, DM_SEAT } = await import("/src/lib/quire/table.ts");
    setSeat(ids ? { ...DM_SEAT, role: "player", purseIds: ids, shopIds: [], openedAt: Date.now() } : DM_SEAT);
  }, purseIds);
const dmCommand = (page, command) =>
  page.evaluate(async (command) => {
    const { applyCloudTable, economySnapshot } = await import("/src/lib/quire/economy.ts");
    const { applyCommand } = await import("/src/lib/quire/commands.ts");
    await applyCloudTable(applyCommand(await economySnapshot(), { id: "dm", token: "", name: "DM", role: "dm", purseIds: [] }, command));
  }, command);

try {
  for (const width of [1280, 390]) {
    const context = await browser.newContext({ viewport: { width, height: width < 400 ? 800 : 900 } });
    await context.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
    const page = await context.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await openApplication(page, origin + "/features/quests");
    await page.evaluate(async () => {
      const { applyCloudTable } = await import("/src/lib/quire/economy.ts");
      const { readJournal } = await import("/src/lib/quire/journal.ts");
      const coins = () => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
      await applyCloudTable({
        purses: [
          { id: "fund", name: "Party fund", kind: "party", coins: coins() },
          { id: "odile", name: "Odile Marsh", kind: "character", coins: coins() },
          { id: "odette", name: "Odette Fenwick", kind: "character", control: "npc", nonParty: true, coins: coins() },
        ],
        holdings: [], shops: [], stock: [], ledger: [], listings: [], loans: [], sheets: [], notes: [],
        journal: readJournal({
          sessions: [{ id: "s1", name: "Session 1", startedAt: Date.now() - 1000 }],
          market: { currentLocationId: "corriden", locations: [{ id: "vale", name: "Lantern Vale", kind: "region", parentId: null, description: "" }, { id: "corriden", name: "Corriden", kind: "town", parentId: "vale", description: "" }] },
          world: { maps: [], npcs: [{ id: "odette", name: "Odette Fenwick", description: "Lamplighter", locationId: "corriden", visible: true, barterAllowed: false, controllerPurseId: null }] },
        }),
      });
    });
    await reloadApplication(page, origin + "/features/quests");
    await page.getByRole("heading", { name: "Quests", exact: true }).waitFor();
    // Quests has its own tab in the main navigation.
    assert.equal(await page.getByRole("link", { name: "Quests", exact: true }).first().getAttribute("aria-current"), "page");

    // Import: a CSV file.
    await page.getByRole("button", { name: "Import quests", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Choose a quest list").setInputFiles({ name: "Lanterns.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
    await dialog.getByText("4 new quests · 2 connections · repeated titles merged", { exact: false }).waitFor();
    await dialog.getByText("Same quest as another row: merged into it.").waitFor();
    await dialog.getByText("Comes after: The Unlit Lamp").waitFor();
    await dialog.getByText("Giver: Odette Fenwick").first().waitFor();
    await dialog.getByRole("checkbox", { name: /Import Wicks for the Winter/ }).uncheck();
    await dialog.getByText("3 new quests", { exact: false }).waitFor();
    await page.screenshot({ path: `test-results/quest-import/review-${width}.png`, fullPage: true });
    // Quest givers: Odette matches her NPC; the Customs House becomes a new hidden NPC.
    const givers = dialog.locator("details.quest-import-givers");
    assert.equal(await givers.getByLabel("Giver Odette Fenwick").inputValue(), "npc:odette");
    assert.equal(await givers.getByLabel("Giver Customs House").inputValue(), "notes");
    await givers.getByLabel("Giver Customs House").selectOption("new");
    await givers.getByLabel("New NPC name for Customs House").fill("Customs Officer Brann");
    assert.equal(await givers.getByLabel("Place new NPCs at").inputValue(), "corriden");
    await dialog.getByText("Giver: Customs Officer Brann (new)").waitFor();
    await dialog.getByRole("button", { name: "Import 3 quests as drafts and create 1 NPC" }).click();
    await dialog.waitFor({ state: "detached" });
    let saved = await quests(page);
    assert.deepEqual(saved.map((q) => q.title), ["The Unlit Lamp", "The Canal Ghost", "Smugglers' Crate"]);
    assert.ok(saved.every((q) => q.audience.kind === "none" && q.summary === ""), "drafts, nothing for players");
    const byTitle = Object.fromEntries(saved.map((q) => [q.title, q]));
    assert.equal(byTitle["The Unlit Lamp"].giverNpcId, "odette");
    assert.equal(byTitle["The Unlit Lamp"].category, "Quest");
    assert.deepEqual(byTitle["The Canal Ghost"].after.map((a) => a.questId), [byTitle["The Unlit Lamp"].id]);
    assert.deepEqual(byTitle["Smugglers' Crate"].after.map((a) => a.questId), [byTitle["The Canal Ghost"].id]);
    assert.match(byTitle["The Canal Ghost"].dmNotes, new RegExp(SECRET));
    const brann = await page.evaluate(async () => {
      const { economySnapshot } = await import("/src/lib/quire/economy.ts");
      return (await economySnapshot()).journal.world.npcs.find((n) => n.name === "Customs Officer Brann");
    });
    assert.ok(brann && brann.visible === false && brann.locationId === "corriden", "a hidden NPC at the chosen place");
    assert.equal(byTitle["Smugglers' Crate"].giverNpcId, brann.id);
    assert.doesNotMatch(byTitle["Smugglers' Crate"].dmNotes ?? "", /Quest giver/);

    // The same file again: every imported title is already here and up to date, so only the row
    // left out last time is offered.
    await page.getByRole("button", { name: "Import quests", exact: true }).click();
    await dialog.getByLabel("Choose a quest list").setInputFiles({ name: "Lanterns.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
    await dialog.getByText("1 new quest ·", { exact: false }).waitFor();
    assert.equal(await dialog.getByText("Already in this campaign, up to date.").count(), 3);
    assert.equal(await dialog.getByRole("checkbox", { name: /Import The Canal Ghost/ }).isDisabled(), true);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });

    // Connections view: one arc row of three quests; picking the ghost lights its chain.
    await page.getByRole("button", { name: "Connections", exact: true }).click();
    const web = page.getByRole("region", { name: "Quest connections" });
    await web.getByText("2 connections between 3 quests").waitFor();
    // Zoom and pan: the buttons change the zoom; a drag on the background moves the map.
    const zoomLabel = web.getByRole("group", { name: "Zoom" }).locator("span");
    const before = await zoomLabel.innerText();
    await web.getByRole("button", { name: "Zoom in" }).click();
    assert.notEqual(await zoomLabel.innerText(), before, "Zoom in changes the zoom");
    await web.getByRole("button", { name: "Fit", exact: true }).click();
    const transform = () => web.locator(".quest-web").evaluate((el) => el.style.transform);
    const moved = await transform();
    const box = await web.locator(".quest-web-viewport").boundingBox();
    await page.mouse.move(box.x + box.width - 20, box.y + box.height - 20);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 80, box.y + box.height - 60, { steps: 5 });
    await page.mouse.up();
    assert.notEqual(await transform(), moved, "dragging moves the map");
    // A tap opens the quest's panel with its details and connections.
    await web.getByRole("button", { name: "Fit", exact: true }).click();
    await web.getByRole("button", { name: /The Canal Ghost/ }).click();
    const panel = page.getByRole("complementary", { name: "About The Canal Ghost" });
    await panel.getByText("Nothing for players to read yet.").waitFor();
    await panel.getByText("Comes after").waitFor();
    // Following a connection in the panel moves to that quest.
    await panel.getByRole("button", { name: /Smugglers' Crate/ }).click();
    await page.getByRole("complementary", { name: "About Smugglers' Crate" }).waitFor();
    await page.getByRole("complementary", { name: "About Smugglers' Crate" }).getByRole("button", { name: /The Canal Ghost/ }).click();
    await page.getByRole("complementary", { name: "About The Canal Ghost" }).waitFor();
    await noOverflow(page, `web ${width}`);
    await page.screenshot({ path: `test-results/quest-import/web-dm-${width}.png`, fullPage: true });
    await web.getByRole("button", { name: "Open The Canal Ghost" }).click();
    const editor = page.getByRole("article", { name: "Edit The Canal Ghost" });
    await editor.getByText("Leads to:").waitFor();
    // The crate already comes after the ghost, so linking it back (a loop) isn't offered.
    assert.equal(await editor.getByLabel("Add a quest it comes after").locator("option", { hasText: "Smugglers' Crate" }).count(), 0);
    // A DM note on the existing connection, then save.
    await editor.getByLabel("Note on The Unlit Lamp").fill("only if the lamp was relit");
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await page.waitForFunction(async () => {
      const { economySnapshot } = await import("/src/lib/quire/economy.ts");
      return ((await economySnapshot()).journal?.quests?.quests ?? []).some((q) => q.after?.some((a) => a.note === "only if the lamp was relit"));
    });
    await noOverflow(page, `editor ${width}`);
    await page.screenshot({ path: `test-results/quest-import/editor-${width}.png`, fullPage: true });

    // Reveal the lamp and the ghost to the party; the crate stays a draft.
    saved = await quests(page);
    for (const q of saved.filter((x) => x.title !== "Smugglers' Crate"))
      await dmCommand(page, { id: `reveal-${q.id}`, kind: "quest-reveal", questId: q.id, revision: q.revision, audience: { kind: "party" } });
    await seatAs(page, ["odile"]);
    await reloadApplication(page, origin + "/features/quests");
    await page.getByRole("heading", { name: "Quest log", exact: true }).waitFor();
    assert.ok(await page.getByRole("link", { name: "Quests", exact: true }).count(), "players have the Quests tab too");
    await page.getByRole("button", { name: /The Canal Ghost/ }).click();
    const detail = page.getByRole("region", { name: "Connections" });
    await detail.getByText("Comes after").waitFor();
    await detail.getByRole("button", { name: /The Unlit Lamp/ }).waitFor();
    const text = await page.evaluate(() => document.body.innerText);
    assert.equal(text.includes("only if the lamp was relit"), false, "the DM's note is never shown");
    assert.equal(text.includes("Smugglers"), false, "a draft is never named");
    assert.equal(text.includes(SECRET), false);
    await page.screenshot({ path: `test-results/quest-import/player-detail-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: "← Quest log" }).click();
    await page.getByRole("button", { name: "Connections", exact: true }).click();
    await page.getByRole("region", { name: "Quest connections" }).getByText("1 connection between 2 quests").waitFor();
    await noOverflow(page, `player web ${width}`);
    await page.screenshot({ path: `test-results/quest-import/web-player-${width}.png`, fullPage: true });
    assert.equal(await page.getByRole("button", { name: "Import quests" }).count(), 0);
    assert.equal(text.includes("Brann"), false, "a hidden NPC giver is never named");
    await seatAs(page, null);

    // Drafts: delete one from its row, several by ticking, then all.
    await reloadApplication(page, origin + "/features/quests");
    await page.getByRole("button", { name: "Import quests", exact: true }).click();
    await dialog.getByLabel("Paste quest rows").fill(["Quest,Type,Notes", "Draft One,Quest,a", "Draft Two,Quest,b", "Draft Three,Quest,c", "Draft Four,Quest,d"].join("\n"));
    await dialog.getByRole("button", { name: "Find quests" }).click();
    await dialog.getByRole("button", { name: "Import 4 quests as drafts" }).click();
    await dialog.waitFor({ state: "detached" });
    // The import opens the connections map; back to the list, where Drafts is already chosen.
    await page.getByRole("button", { name: "List", exact: true }).click();
    await page.getByRole("button", { name: "Delete Draft One" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete draft", exact: true }).click();
    await page.getByRole("button", { name: "Delete Draft One" }).waitFor({ state: "detached" });
    await page.getByLabel("Select Draft Two").check();
    await page.getByLabel("Select Draft Three").check();
    await page.getByRole("button", { name: "Delete selected (2)" }).click();
    const sheet = page.getByRole("dialog", { name: "Delete 2 drafts?" });
    await sheet.getByText("Draft Three").waitFor();
    await noOverflow(page, `delete sheet ${width}`);
    await page.screenshot({ path: `test-results/quest-import/drafts-delete-${width}.png`, fullPage: true });
    await sheet.getByRole("button", { name: "Delete 2 drafts" }).click();
    await sheet.waitFor({ state: "detached" });
    let left = (await quests(page)).map((q) => q.title);
    assert.deepEqual(left.filter((x) => x.startsWith("Draft")), ["Draft Four"]);
    assert.ok(left.includes("Smugglers' Crate"));
    await page.getByRole("button", { name: /^Delete all drafts \(2\)/ }).click();
    await page.getByRole("dialog", { name: "Delete 2 drafts?" }).getByRole("button", { name: "Delete 2 drafts" }).click();
    await page.getByText("No drafts.", { exact: false }).waitFor();
    left = (await quests(page)).map((q) => q.title);
    assert.deepEqual(left.sort(), ["The Canal Ghost", "The Unlit Lamp"], "revealed quests are never deleted");

    // A full index: objectives, reward, places, two givers, a status and an outcome all land in the
    // quest; a short giver name is the same person as the longer one; importing an edited row adds
    // its new objective to the quest already here.
    const FULL = (extraStep) =>
      [
        "Quest,Questgiver,Location (Where),What the players read (hook),Objectives / steps,Promised reward,Status,Actual outcome,DM synopsis (DM only)",
        `Oil for Corriden,"Odette Fenwick / Brann / Customs Officer Brann",Corriden (the lamp yard),Odette needs oil.,"1. Find the oil seller\nOptional: Ask the watch${extraStep}",${"Forty silver and a lantern. ".repeat(14).trim()},Completed,The lamps were lit.,The seller is Brann's cousin.`,
      ].join("\n");
    await page.getByRole("button", { name: "Import quests", exact: true }).click();
    await dialog.getByLabel("Choose a quest list").setInputFiles({ name: "Full.csv", mimeType: "text/csv", buffer: Buffer.from(FULL("")) });
    await dialog.getByText("2 objectives · reward · at Corriden · closes as completed").waitFor();
    const fullGivers = dialog.locator("details.quest-import-givers");
    assert.equal(await fullGivers.getByLabel("Giver Brann", { exact: true }).inputValue(), "same:customs officer brann");
    await fullGivers.getByLabel("Giver Customs Officer Brann").selectOption(`npc:${brann.id}`);
    await dialog.getByText("Giver: Odette Fenwick, Customs Officer Brann").waitFor();
    assert.equal(await dialog.getByRole("switch", { name: "Imported objectives start hidden from players" }).getAttribute("aria-checked"), "true");
    await noOverflow(page, `full review ${width}`);
    await page.screenshot({ path: `test-results/quest-import/full-review-${width}.png`, fullPage: true });
    await dialog.getByRole("button", { name: "Import 1 quest as drafts" }).click();
    await dialog.waitFor({ state: "detached" });
    let oil = (await quests(page)).find((q) => q.title === "Oil for Corriden");
    assert.equal(oil.status, "completed");
    assert.deepEqual([oil.log.at(-1).text, oil.log.at(-1).shared], ["The lamps were lit.", false], "the outcome is a DM-only line");
    assert.deepEqual([oil.giverNpcId, oil.otherGiverNpcIds], ["odette", [brann.id]]);
    assert.deepEqual(oil.locationIds, ["corriden"]);
    assert.deepEqual(oil.objectives.map((o) => [o.text, !!o.optional, !!o.hidden]), [["Find the oil seller", false, true], ["Ask the watch", true, true]]);
    assert.ok(oil.rewardText.length > 300, "the whole reward");
    assert.match(oil.dmNotes, /DM synopsis \(DM only\): The seller is Brann's cousin\./);
    assert.match(oil.dmNotes, /Location \(Where\): Corriden \(the lamp yard\)/);
    // The same row with one more step: the quest is updated, the new step added once.
    await page.getByRole("button", { name: "Import quests", exact: true }).click();
    await dialog.getByLabel("Choose a quest list").setInputFiles({ name: "Full.csv", mimeType: "text/csv", buffer: Buffer.from(FULL("\n3. Light the lamps")) });
    await dialog.getByText("Already in this campaign: adds this row to it.").waitFor();
    await fullGivers.getByLabel("Giver Customs Officer Brann").selectOption(`npc:${brann.id}`);
    await dialog.getByRole("button", { name: "Update 1" }).click();
    await dialog.waitFor({ state: "detached" });
    oil = (await quests(page)).find((q) => q.title === "Oil for Corriden");
    assert.deepEqual(oil.objectives.map((o) => o.text), ["Find the oil seller", "Ask the watch", "Light the lamps"]);
    assert.equal(oil.dmNotes.match(/DM synopsis/g).length, 1, "notes added once");
    // The editor lists the other giver; players see only givers they can see.
    await dmCommand(page, { id: "reveal-oil", kind: "quest-reveal", questId: oil.id, revision: oil.revision, audience: { kind: "party" } });
    await seatAs(page, ["odile"]);
    await reloadApplication(page, origin + "/features/quests");
    await page.getByRole("heading", { name: "Quest log", exact: true }).waitFor();
    await page.getByRole("tab", { name: /^Done/ }).click();
    await page.getByRole("button", { name: /Oil for Corriden/ }).click();
    await page.locator(".quest-giver").getByText("Odette Fenwick").waitFor();
    const playerText = await page.evaluate(() => document.body.innerText);
    assert.equal(playerText.includes("Brann"), false, "a hidden co-giver is never named");
    assert.equal(playerText.includes("cousin"), false, "DM notes stay with the DM");
    assert.equal(playerText.includes("The lamps were lit."), false, "the imported outcome stays with the DM");
    await seatAs(page, null);
    await page.evaluate(async (id) => {
      const { applyCloudTable, economySnapshot } = await import("/src/lib/quire/economy.ts");
      const t = await economySnapshot();
      t.journal.world.npcs = t.journal.world.npcs.map((n) => (n.id === id ? { ...n, visible: true } : n));
      await applyCloudTable(t);
    }, brann.id);
    await seatAs(page, ["odile"]);
    await reloadApplication(page, origin + "/features/quests");
    await page.getByRole("heading", { name: "Quest log", exact: true }).waitFor();
    await page.getByRole("tab", { name: /^Done/ }).click();
    await page.getByRole("button", { name: /Oil for Corriden/ }).click();
    await page.locator(".quest-giver").getByText("Customs Officer Brann").waitFor();
    await page.getByText("Also gives this quest", { exact: false }).waitFor();
    assert.equal(await page.locator(".quest-giver").getByRole("link", { name: "Talk" }).count(), 2);
    await noOverflow(page, `player givers ${width}`);
    await page.screenshot({ path: `test-results/quest-import/player-givers-${width}.png`, fullPage: true });
    await seatAs(page, null);

    assert.deepEqual(errors, [], `page errors at ${width}`);
    await context.close();
  }
  console.log("Quest import and connections browser audit passed.");
} finally {
  await browser.close();
}
