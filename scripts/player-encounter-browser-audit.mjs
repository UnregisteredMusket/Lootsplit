// The encounter as players see it (owner, 2026-12-18), in a disposable live room on the local
// account database with a DM and one player:
// - the DM adds the party, starts the encounter and the tracker shares it;
// - the player's Encounter screen (compass selection / sidebar link, /encounter) shows the turn
//   order, the round, the current turn and "You're next", their own HP, and enemies by name only;
// - the other character's HP and the enemy's HP never reach the player's device;
// - the DM asks for initiative: the player is told wherever they are, enters their own total and
//   it fills the DM's tracker; the DM stops asking;
// - an enemy's name shakes when it takes damage; the DM switches enemies to a rough state, then
//   HP numbers; a combatant ticked Hide from players disappears from the player's order;
// - Back to draft stops sharing.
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
  throw Error("The player encounter audit changes a disposable room; run it only locally.");
const output = `${process.env.AUDIT_RESULTS_DIR || "test-results"}/player-encounter`;
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
  args: ["--no-sandbox"],
});
const db = localAccountDb("data/account-dev.sqlite");
const errors = [],
  code = "P" + Date.now().toString().slice(-10),
  users = [];
const coins = () => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
try {
  async function actor(name, ip, viewport) {
    const context = await browser.newContext({ viewport, extraHTTPHeaders: { "cf-connecting-ip": ip } });
    await context.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
    const res = await context.request.post(origin + "/api/account/auth/sign-up/email", {
      headers: { origin },
      data: {
        email: `player-encounter-${name}-${Date.now()}@example.com`,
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
  const dm = await actor("DM", "192.0.2.231", { width: 1366, height: 900 }),
    player = await actor("Player", "192.0.2.232", { width: 390, height: 844 });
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

  // --- The player before anything runs.
  await openApplication(q, origin + "/encounter");
  await expect(q.getByText("No encounter is running.", { exact: false })).toBeVisible();

  // --- The DM builds and starts the encounter.
  await openApplication(p, origin + "/encounters");
  await chooseOption(p.getByLabel("Save in", { exact: true }), code);
  await p.getByRole("button", { name: "New encounter", exact: true }).click();
  await p.getByRole("button", { name: "Import party members to encounter", exact: true }).click();
    await p.getByRole("group", { name: "Import party members to encounter", exact: true }).getByRole("button", { name: "Import", exact: true }).click();
  const cards = p.locator("details.encounter-combatant");
  await expect(cards).toHaveCount(2);
  for (const name of ["Ogre", "Lurker"]) {
    await p.getByRole("button", { name: "Add combatant", exact: true }).click();
    await cards.last().getByLabel("Name", { exact: true }).fill(name);
    await cards.last().getByLabel("Max HP", { exact: true }).fill("59");
    await cards.last().getByLabel("HP", { exact: true }).fill("59");
  }
  await p.locator(".encounter-initiative-list > summary").click();
  await p.getByLabel("Initiative for Ogre", { exact: true }).fill("12");
  await p.getByLabel("Initiative for Lurker", { exact: true }).fill("3");
  await p.getByLabel("Initiative for Scout", { exact: true }).fill("9");
  await p.getByRole("button", { name: "Save encounter", exact: true }).click();
  await p.getByText("Encounter saved.", { exact: true }).waitFor();
  await p.getByRole("button", { name: "Start encounter", exact: true }).click();
  const tracker = p.locator(".run-tracker");
  await tracker.waitFor();

  // --- Initiative: the DM asks, the player is told and answers, the tracker fills in.
  await p.getByRole("button", { name: "Ask players for initiative", exact: true }).click();
  await expect(p.locator(".encounter-initiative-call")).toContainText("Waiting for Hero, Scout");
  const call = q.locator(".player-encounter-call");
  await expect(call).toBeVisible({ timeout: 20000 });
  await call.getByLabel("Initiative for Hero", { exact: true }).fill("18");
  await call.getByRole("button", { name: "Send initiative", exact: true }).click();
  await expect(call).toHaveCount(0, { timeout: 20000 });
  await expect(p.locator(".encounter-initiative-call")).toContainText("Waiting for Scout", { timeout: 20000 });
  const dmRow = (name) => tracker.locator(".run-row").filter({ has: p.locator("strong", { hasText: new RegExp(`^${name}$`) }) });
  await expect(dmRow("Hero").locator(".initiative-number")).toHaveText("18", { timeout: 20000 });
  await p.getByRole("button", { name: "Stop asking", exact: true }).click();
  await p.getByRole("button", { name: "Sort initiative", exact: true }).click();
  await tracker.getByRole("button", { name: "Next turn", exact: true }).click(); // Hero (18)

  // --- What the player sees: names, the turn, own HP only.
  const order = q.locator(".player-encounter-order");
  const row = (name) => order.locator("li").filter({ has: q.locator("strong", { hasText: new RegExp(`^${name}$`) }) });
  await expect(order.locator("li")).toHaveCount(4, { timeout: 20000 });
  await expect(order.locator("li strong")).toHaveText(["Hero", "Ogre", "Scout", "Lurker"], { timeout: 20000 });
  await expect(row("Hero")).toHaveClass(/is-active/, { timeout: 20000 });
  await expect(q.getByText("It is your turn.", { exact: true })).toBeVisible();
  // Their own turn, to look at only (owner, 2026-12-18): the character, the action points
  // display and the enemies as tiles; nothing to press.
  const mine = q.locator(".turn-screen.is-readonly");
  await expect(mine.locator("h4")).toHaveText("Hero", { timeout: 20000 });
  await expect(mine.locator(".turn-facts")).toContainText("Initiative18");
  await expect(mine.getByRole("group", { name: "Action points", exact: true }).getByRole("img")).toHaveCount(4);
  await expect(mine.locator(".turn-tile", { hasText: "Ogre" })).toHaveCount(1);
  await expect(mine.locator(".turn-tile", { hasText: "Ogre" })).not.toContainText("59");
  await expect(mine.getByRole("button")).toHaveCount(0);
  await expect(row("Hero").locator(".combat-hp")).toContainText("21 / 27");
  await expect(row("Ogre").locator(".combat-hp")).toHaveText("");
  await expect(row("Scout").locator(".combat-hp")).toHaveText("");
  const received = async () =>
    q.evaluate(async () => {
      const { getCloudTable } = await import("/src/lib/quire/cloud-client.ts");
      return JSON.stringify(getCloudTable());
    });
  assert.ok(!(await received()).includes('"maxHp":59'), "the enemy's HP is not on the player's device");
  assert.ok(!(await received()).includes('"maxHp":19'), "another character's HP is not in the shared encounter");

  // --- A hit shakes the enemy's name; a rough state, then numbers, only when the DM chooses.
  await dmRow("Ogre").click();
  const panel = tracker.locator(".run-panel");
  await panel.getByLabel("HP adjustment", { exact: true }).fill("40");
  await panel.getByRole("button", { name: "Damage", exact: true }).click();
  await expect(row("Ogre").locator("strong.is-hit")).toBeVisible({ timeout: 20000 });
  await expect(row("Ogre").locator(".combat-hp")).toHaveText("");
  await p.locator(".encounter-player-view > details > summary").click();
  await p.getByLabel("Enemies appear as").selectOption("state");
  await expect(row("Ogre").locator(".combat-hp")).toHaveText("Bloodied", { timeout: 20000 });
  assert.ok(!(await received()).includes('"maxHp":59'));
  await p.getByLabel("Enemies appear as").selectOption("hp");
  await expect(row("Ogre").locator(".combat-hp")).toContainText("19 / 59", { timeout: 20000 });
  await p.getByLabel("Enemies appear as").selectOption("name");
  await expect(row("Ogre").locator(".combat-hp")).toHaveText("", { timeout: 20000 });

  // --- A combatant hidden from players leaves their order; "You're next".
  await dmRow("Lurker").click();
  await tracker.locator(".run-panel").getByRole("button", { name: "Edit combatant", exact: true }).click();
  await tracker.locator(".run-editor summary", { hasText: "Stats, notes & source" }).click();
  await tracker.locator(".run-editor").getByLabel("Hide from players").check();
  await expect(order.locator("li")).toHaveCount(3, { timeout: 20000 });
  assert.ok(!(await received()).includes("Lurker"), "a hidden combatant's name is not on the player's device");
  await dmRow("Scout").click();
  await tracker.locator(".run-panel").getByRole("button", { name: "Set active", exact: true }).click();
  await tracker.getByRole("button", { name: "Next turn", exact: true }).click(); // Lurker (hidden)
  await expect(order.locator("li.is-active")).toHaveCount(0, { timeout: 20000 });
  await q.screenshot({ path: `${output}/player-390.png` });
  await tracker.getByRole("button", { name: "Next turn", exact: true }).click(); // Hero, round 2
  await expect(q.locator(".player-encounter-round")).toHaveText("Round 2", { timeout: 20000 });
  await expect(row("Hero")).toHaveClass(/is-active/);
  await tracker.getByRole("button", { name: "Previous turn", exact: true }).click();
  await tracker.getByRole("button", { name: "Previous turn", exact: true }).click(); // Scout
  await expect(q.getByText("You're next.", { exact: true })).toHaveCount(0); // Lurker is next for the DM
  // Another character's turn: no turn display, and its count is not on this player's device.
  await expect(q.locator(".turn-screen.is-readonly")).toHaveCount(0, { timeout: 20000 });
  await expect.poll(async () => (await received()).includes('"spent"'), { timeout: 20000 }).toBe(false);
  assert.equal(await q.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);

  // (The compass selection and sidebar link are covered by compass.test.ts.) The DM's tracker
  // is not a player's: /encounters stays DM-only.
  await openApplication(q, origin + "/encounter");
  await expect(order.locator("li")).toHaveCount(3, { timeout: 20000 });

  // --- Back to draft stops sharing.
  await expect(p.locator(".encounter-badge").filter({ hasText: /Saved to your profile/ })).toBeVisible({ timeout: 20000 });
  await p.getByRole("button", { name: "Back to draft", exact: true }).click();
  await expect(q.getByText("No encounter is running.", { exact: false })).toBeVisible({ timeout: 20000 });
  await p.screenshot({ path: `${output}/dm-1366.png` });
  assert.deepEqual(errors, [], "no page errors");
  console.log("Player encounter browser audit passed.");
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
