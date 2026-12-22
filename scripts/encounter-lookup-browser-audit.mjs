// The Reference lookup on the Encounters page (owner, 2026-12-22), in a disposable live room on
// the local account database with a DM and one player:
// - the DM's Encounters page has a tab on its right edge that slides a panel in; it finds
//   anything in the bundled Open5e reference, during an encounter too;
// - the player's Encounter screen has the same tab; with no encounter running it finds everything;
// - while an encounter runs, the creatures in it cannot be found by the player: one added from the
//   enemy index (also after the DM renames it) and one typed by hand. Other creatures, and spells,
//   still can. The server leaves them out: the answer sent to the player's device has no such entry;
// - when the encounter goes back to draft the player finds them again.
// Never targets a real campaign.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { expect } from "playwright/test";
import { chooseOption } from "./search-select-browser.mjs";
import { continueIntoApp, openApplication } from "./title-screen-navigation.mjs";
import { blankSheet } from "../src/lib/characters/model.mjs";
import { localAccountDb } from "./account-dev-db.mjs";
import { autoAnswerThemedDialogs } from "./themed-dialogs.mjs";

const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
if (!["localhost", "127.0.0.1"].includes(new URL(origin).hostname))
  throw Error("The encounter look-up audit changes a disposable room; run it only locally.");
const output = `${process.env.AUDIT_RESULTS_DIR || "test-results"}/encounter-lookup`;
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
  args: ["--no-sandbox"],
});
const db = localAccountDb("data/account-dev.sqlite");
const errors = [],
  code = "K" + Date.now().toString().slice(-10),
  users = [];
const coins = () => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
try {
  async function actor(name, ip, viewport) {
    const context = await browser.newContext({ viewport, extraHTTPHeaders: { "cf-connecting-ip": ip } });
    await context.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
    const res = await context.request.post(origin + "/api/account/auth/sign-up/email", {
      headers: { origin },
      data: {
        email: `encounter-lookup-${name}-${Date.now()}@example.com`,
        name,
        password: "Disposable encounter test password 123",
      },
    });
    assert.equal(res.status(), 200, await res.text());
    const id = (await res.json()).user.id;
    users.push(id);
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    page.on("pageerror", (e) => errors.push(`${name}: ${e.message}`));
    await autoAnswerThemedDialogs(page);
    return { context, page, id };
  }
  const dm = await actor("DM", "192.0.2.233", { width: 1366, height: 900 }),
    player = await actor("Player", "192.0.2.234", { width: 390, height: 844 });
  const sheet = (name, hp, maxHp) => ({ ...blankSheet(), name, level: 3, hp, maxHp, ac: 15 });
  const room = {
    code,
    revision: 1,
    turn: 0,
    live: true,
    seats: [
      { id: "dmseat", token: "dm-token", role: "dm", name: "DM", purseIds: [] },
      { id: "playerseat", token: "player-token", role: "player", name: "Hero", purseIds: ["hero"] },
    ],
    table: {
      purses: [
        { id: "party", name: "Party fund", kind: "party", coins: coins() },
        { id: "hero", name: "Hero", kind: "character", coins: coins(), sheet: sheet("Hero", 21, 27) },
        { id: "scout", name: "Scout", kind: "character", coins: coins(), sheet: sheet("Scout", 13, 19) },
      ],
      holdings: [],
      ledger: [],
      shops: [],
      stock: [],
      notes: [],
      sheets: [],
      loans: [],
      listings: [],
      journal: { sessions: [], requests: [], events: [] },
    },
    drafts: {},
    seen: { gifts: [], sales: [] },
  };
  await db.prepare("INSERT INTO campaign_rooms (code,revision,body) VALUES (?,1,?)").bind(code, JSON.stringify(room)).run();
  for (const [a, s, t] of [
    [dm, "dmseat", "dm-token"],
    [player, "playerseat", "player-token"],
  ])
    await db.prepare("INSERT INTO library_members VALUES (?,?,?,?,?,0,0)").bind(a.id, code, s, t, "The northern road").run();
  const resume = async (page) => {
    await openApplication(page, origin + "/account");
    await page.locator("article.portal-card").filter({ hasText: code }).getByRole("button", { name: "Resume", exact: true }).click();
    await page.waitForURL((url) => url.pathname === "/");
    await continueIntoApp(page);
  };
  const p = dm.page,
    q = player.page;
  await resume(p);
  await resume(q);

  const names = (page) => page.locator(".lookup-results .fantasy-reference-title > span");
  const look = async (page, text) => {
    const drawer = page.getByRole("complementary", { name: "Reference lookup", exact: true });
    if (!(await drawer.isVisible())) await page.getByRole("button", { name: "Reference lookup", exact: true }).click();
    await expect(drawer).toBeVisible();
    await drawer.getByLabel("Search Open5e", { exact: true }).fill("");
    await drawer.getByLabel("Search Open5e", { exact: true }).fill(text);
    await expect(drawer.locator(".lookup-status")).toContainText(/result|Nothing found/, { timeout: 20000 });
    await page.waitForTimeout(500); // the debounce: let the last search settle
    return (await names(page).allTextContents()).map((s) => s.trim());
  };

  // --- The DM: a tab on the edge, a panel that slides in, Escape closes it.
  await openApplication(p, origin + "/encounters");
  const tab = p.getByRole("button", { name: "Reference lookup", exact: true });
  await expect(tab).toHaveAttribute("aria-expanded", "false");
  const box = await tab.boundingBox();
  assert.ok(box && box.x + box.width >= 1366 - 2, "the tab sits on the right edge");
  assert.ok((await look(p, "goblin")).includes("Goblin"), "the DM finds the goblin");
  await p.getByRole("complementary", { name: "Reference lookup", exact: true }).getByRole("radio", { name: "Spells", exact: true }).click();
  assert.ok((await look(p, "fireball")).includes("Fireball"), "the DM finds a spell");
  await p.keyboard.press("Escape");
  await expect(tab).toHaveAttribute("aria-expanded", "false");
  await expect(p.getByRole("complementary", { name: "Reference lookup", exact: true })).toBeHidden();

  // --- The player, nothing running: everything.
  await openApplication(q, origin + "/encounter");
  const before = await look(q, "goblin");
  assert.ok(before.includes("Goblin") && before.includes("Hobgoblin"), `the player finds goblins before the fight: ${before}`);
  assert.ok((await look(q, "ogre")).includes("Ogre"));
  assert.ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the panel fits a phone");
  await q.screenshot({ path: `${output}/player-390-before.png` });
  await q.keyboard.press("Escape");

  // --- The DM starts a fight with a goblin from the index (renamed) and an ogre typed by hand.
  await chooseOption(p.getByLabel("Save in", { exact: true }), code);
  await p.getByRole("button", { name: "New encounter", exact: true }).click();
  await p.locator(".encounter-index-quick > summary").click();
  await p.locator(".encounter-index-quick-search input").first().fill("Goblin");
  await p.locator(".encounter-index-quick-search").getByRole("button").first().click();
  await p.getByRole("button", { name: "Add Goblin", exact: true }).first().click(); // several books have one; SRD 5.1's leads
  const cards = p.locator("details.encounter-combatant");
  await expect(cards).toHaveCount(1);
  if (!(await cards.first().getByLabel("Name", { exact: true }).isVisible())) await cards.first().locator("summary").first().click();
  await cards.first().getByLabel("Name", { exact: true }).fill("Masked figure");
  await p.getByRole("button", { name: "Add combatant", exact: true }).click();
  await cards.last().getByLabel("Name", { exact: true }).fill("Ogre 2");
  await p.getByRole("button", { name: "Save encounter", exact: true }).click();
  await p.getByText("Encounter saved.", { exact: true }).waitFor();
  await p.getByRole("button", { name: "Start encounter", exact: true }).click();
  await p.locator(".run-tracker").waitFor();

  // --- The player during the fight: the goblin and the ogre cannot be found; the rest can.
  const answers = [];
  q.on("response", async (response) => {
    // Only the look-up's own answers (the room's own view rightly carries the names players see).
    if (response.request().method() === "POST" && (response.request().postData() ?? "").includes('"editions"'))
      answers.push(await response.text().catch(() => ""));
  });
  await openApplication(q, origin + "/encounter");
  await expect(q.locator(".player-encounter-order li")).toHaveCount(2, { timeout: 20000 });
  const during = await look(q, "goblin");
  assert.ok(!during.includes("Goblin"), `the goblin in the fight is not found: ${during}`);
  assert.ok(during.includes("Hobgoblin"), `other creatures still are: ${during}`);
  await expect(q.getByRole("complementary", { name: "Reference lookup", exact: true })).toContainText("Creatures in a running encounter are left out.");
  const ogres = await look(q, "ogre");
  assert.ok(!ogres.includes("Ogre") && ogres.includes("Ogre Zombie"), `the ogre typed by hand is not found: ${ogres}`);
  assert.ok((await look(q, "fireball")).includes("Fireball"), "spells are not held back");
  const sent = answers.join("\n");
  assert.ok(answers.length > 0 && /Hobgoblin/.test(sent), "the server answered the player's look-up");
  assert.ok(!/"name":"Goblin"[,}]/.test(sent) && !/"name":"Ogre"[,}]/.test(sent) && !/Masked figure/.test(sent), "nothing of the fight's creatures reached the player's device");
  await q.screenshot({ path: `${output}/player-390-during.png` });
  await q.keyboard.press("Escape");

  // The tab stays in the page's margin: it does not cover a row's HP button.
  const edge = await q.getByRole("button", { name: "Reference lookup", exact: true }).boundingBox();
  assert.ok(edge && edge.width <= 32, `the tab is narrow: ${edge?.width}`);
  // --- The DM during the fight: unrestricted.
  await p.getByRole("button", { name: "Reference lookup", exact: true }).click();
  await p.getByRole("complementary", { name: "Reference lookup", exact: true }).getByRole("radio", { name: "All", exact: true }).click(); // it kept Spells
  assert.ok((await look(p, "goblin")).includes("Goblin"), "the DM still finds the goblin");
  await p.keyboard.press("Escape");
  const tabBox = await p.getByRole("button", { name: "Reference lookup", exact: true }).boundingBox();
  for (const hp of await p.locator(".run-tracker .run-hp").all()) {
    const b = await hp.boundingBox();
    assert.ok(b && tabBox && b.x + b.width <= tabBox.x + 1, "the tab does not cover a row's HP");
  }
  await p.getByRole("button", { name: "Reference lookup", exact: true }).click();
  await p.screenshot({ path: `${output}/dm-1366.png` });
  await p.keyboard.press("Escape");

  // --- Back to draft: the player finds them again.
  await p.getByRole("button", { name: "Back to draft", exact: true }).click();
  await expect(q.getByText("No encounter is running.", { exact: false })).toBeVisible({ timeout: 20000 });
  assert.ok((await look(q, "goblin")).includes("Goblin"), "after the fight the goblin can be found again");
  assert.deepEqual(errors, [], "no page errors");
  console.log("Encounter look-up browser audit passed.");
} finally {
  try {
    await db.prepare("DELETE FROM dm_encounter_rolls WHERE encounter_id IN (SELECT id FROM dm_encounters WHERE code=?)").bind(code).run();
    await db.prepare("DELETE FROM dm_encounter_awards WHERE encounter_id IN (SELECT id FROM dm_encounters WHERE code=?)").bind(code).run();
    await db.prepare("DELETE FROM dm_encounters WHERE code=?").bind(code).run();
    await db.prepare("DELETE FROM library_members WHERE code=?").bind(code).run();
    await db.prepare("DELETE FROM campaign_rooms WHERE code=?").bind(code).run();
    for (const id of users) await db.prepare("DELETE FROM user WHERE id=?").bind(id).run();
  } finally {
    await browser.close();
  }
}

