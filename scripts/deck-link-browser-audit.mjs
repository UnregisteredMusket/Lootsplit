// Stream Deck link (owner, 2026-12-30: "The plugin is for me, for now"; docs/FEATURE-INVENTORY.md,
// "Player display views and the owner's Stream Deck link"). A disposable owner account and device
// campaign ("The Old Keep" fixture). The browser's WebSocket to the plugin's loopback address is
// answered by this audit, standing in for the plugin, so no plugin and no Stream Deck are needed.
// Checks: a signed-in account that is not the owner is shown no switch and never connects, even
// with the device flag set by hand; the owner's switch connects; the window reports only the view
// and the display's state; a view command changes what the Player display shows; anything else
// the "plugin" sends is ignored; stopping closes the connection; signing out closes it too, and
// the signed-out window does not connect again.
// Never targets a real campaign.
import { chromium } from "playwright";
import { expect } from "playwright/test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { localAccountDb } from "./account-dev-db.mjs";
import { openApplication } from "./title-screen-navigation.mjs";
import { openKeep, seedKeep, seatAs } from "./map-tokens-fixture.mjs";
import { openMapSettings } from "./map-workspace-browser.mjs";

const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(origin)) throw Error("Disposable local development only");
const out = (process.env.AUDIT_RESULTS_DIR || "test-results") + "/deck-link";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
  args: ["--no-sandbox"],
});
const DB = localAccountDb("data/account-dev.sqlite");
const LINK = "ws://127.0.0.1:39417/lootsplitter";
const FLAG = "lootsplit.deck-link.v1";
const errors = [];

/** Stands in for the plugin: answers the page's connection and records what the page sends. */
async function standIn(context) {
  const got = [];
  let route = null,
    opened = 0,
    closed = 0;
  await context.routeWebSocket(LINK, (ws) => {
    route = ws;
    opened++;
    ws.onMessage((message) => got.push(String(message)));
    ws.onClose(() => {
      closed++;
    });
  });
  return {
    got,
    opened: () => opened,
    closed: () => closed,
    send: (message) => route.send(typeof message === "string" ? message : JSON.stringify(message)),
    state: () => got.map((m) => JSON.parse(m)).filter((m) => m.type === "state").at(-1),
  };
}
async function account(context, name, owner) {
  const signup = await context.request.post(origin + "/api/account/auth/sign-up/email", {
    headers: { origin },
    data: { email: `deck-${name}-${Date.now()}@example.com`, password: "disposable test password only", name: `Deck ${name}` },
  });
  assert.equal(signup.status(), 200);
  if (owner)
    await DB.prepare("INSERT INTO site_roles VALUES (?,'owner',?)").bind((await signup.json()).user.id, Date.now()).run();
}
/** The Player display's settings, opened from the map with the TV / player display enabled. */
async function openDisplaySettings(page) {
  await openKeep(page, origin);
  await openMapSettings(page);
  await page.getByRole("button", { name: "Enable optional TV / player display", exact: true }).click();
  await page.locator(".map-session-bar").getByRole("button", { name: "Player display", exact: true }).click();
  const controls = page.getByRole("dialog", { name: "Player display", exact: true });
  await expect(controls.getByLabel("Display view", { exact: true })).toHaveValue("all");
  return controls;
}
function watch(page) {
  page.on("pageerror", (e) => errors.push(e.message));
}

try {
  // Not the owner: no switch in My account, and the flag set by hand connects nothing.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const deck = await standIn(context);
    const page = await context.newPage();
    watch(page);
    await account(context, "member", false);
    await openApplication(page, origin + "/");
    await seedKeep(page);
    await seatAs(page);
    await page.evaluate((key) => localStorage.setItem(key, "on"), FLAG);
    await openApplication(page, origin + "/account");
    await expect(page.getByRole("heading", { name: "Stream Deck link", exact: true })).toHaveCount(0);
    const controls = await openDisplaySettings(page);
    await controls.getByRole("button", { name: "Show display", exact: true }).click();
    await controls.getByLabel("Display view", { exact: true }).selectOption("party");
    // Long enough for the owner check and a connection to have happened, had either been allowed.
    await page.waitForTimeout(1500);
    await expect(controls.getByTestId("deck-link-status")).toHaveCount(0);
    assert.equal(deck.opened(), 0, "a non-owner's window never connects to the plugin's address");
    await context.close();
  }

  // The owner.
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const deck = await standIn(context);
  const page = await context.newPage();
  watch(page);
  await account(context, "owner", true);
  await openApplication(page, origin + "/");
  await seedKeep(page);
  await seatAs(page);

  // My account › Site owner: off until he turns it on; the click connects.
  await openApplication(page, origin + "/account#account-administration");
  await page.getByRole("heading", { name: "Owner controls", exact: true }).waitFor();
  const section = page.locator("#deck-link");
  await expect(section.getByRole("heading", { name: "Stream Deck link", exact: true })).toBeVisible();
  await expect(section.getByTestId("owner-deck-link-status")).toHaveText("Off on this device.");
  assert.equal(deck.opened(), 0, "nothing connects before the owner turns the link on");
  await section.getByRole("button", { name: "Follow the Stream Deck on this computer", exact: true }).click();
  await expect(section.getByTestId("owner-deck-link-status")).toHaveText("Connected to the plugin.");
  assert.equal(await page.evaluate((key) => localStorage.getItem(key), FLAG), "on");
  await expect.poll(() => deck.got.length).toBe(2);
  assert.deepEqual(
    deck.got.map((m) => JSON.parse(m)),
    [
      { type: "hello", app: "lootsplitter", protocol: 1 },
      { type: "state", view: "all", display: "off" },
    ],
    "with no campaign open the window says only that the display is off",
  );
  await section.screenshot({ path: `${out}/owner-switch.png` });

  // In the campaign, as its DM: the Player display's settings show the link and follow it.
  const controls = await openDisplaySettings(page);
  const status = controls.getByTestId("deck-link-status");
  await expect(status).toBeVisible();
  // A browser that asks before a site may reach this computer waits for a click.
  const connect = status.getByRole("button", { name: "Connect", exact: true });
  await expect(status).toContainText(/Stream Deck: (connected|your browser will ask before it connects)\./);
  if (await connect.isVisible()) await connect.click();
  await expect(status).toHaveText("Stream Deck: connected. ");
  await expect.poll(() => deck.state()).toEqual({ type: "state", view: "all", display: "blank" });

  const popup = page.waitForEvent("popup");
  await controls.getByRole("button", { name: "Open player window", exact: true }).click();
  const viewer = await popup;
  viewer.on("pageerror", (e) => errors.push(e.message));
  await viewer.waitForLoadState("domcontentloaded");
  await controls.getByRole("button", { name: "Show display", exact: true }).click();
  await expect.poll(() => deck.state()).toEqual({ type: "state", view: "all", display: "live" });

  // The plugin names a view: the setting, the display and the report all follow.
  const view = controls.getByLabel("Display view", { exact: true });
  deck.send({ type: "view", view: "party" });
  await expect(view).toHaveValue("party");
  await expect(viewer.getByRole("heading", { name: "Party", exact: true })).toBeVisible();
  const party = viewer.getByRole("complementary", { name: "Party", exact: true });
  await expect(party).toContainText("Testville");
  for (const name of ["Mira", "Torvald", "Sela", "Bram"]) await expect(party).toContainText(name);
  // Names only: the fixture's purses hold 10 gp each and the Hoard 50 gp.
  await expect(party).not.toContainText(/\bgp\b|The Hoard/);
  await expect.poll(() => deck.state()).toEqual({ type: "state", view: "party", display: "live" });
  await viewer.screenshot({ path: `${out}/party.png` });

  deck.send({ type: "view", view: "market" });
  await expect(view).toHaveValue("market");
  const market = viewer.getByRole("complementary", { name: "Market", exact: true });
  await expect(market).toContainText("Testville");
  await expect(market).toContainText("No shops or services here.");
  await expect.poll(() => deck.state()).toEqual({ type: "state", view: "market", display: "live" });

  // Anything that is not a view command is ignored.
  const before = deck.got.length;
  for (const junk of [
    { type: "view", view: "dm" },
    { type: "view" },
    { type: "command", kind: "buy", purseId: "mira" },
    { type: "state", view: "map", display: "live" },
    "not json",
    `{"type":"view","view":"map","pad":"${"x".repeat(300)}"}`,
  ])
    deck.send(junk);
  deck.send({ type: "view", view: "tracker" });
  await expect(view).toHaveValue("tracker");
  await expect.poll(() => deck.state()).toEqual({ type: "state", view: "tracker", display: "live" });
  assert.equal(deck.got.length, before + 1, "the junk changed nothing and was not answered");

  // The DM's own choice is reported too, and blanking the display is.
  await view.selectOption("map");
  await expect.poll(() => deck.state()).toEqual({ type: "state", view: "map", display: "live" });
  await controls.getByRole("button", { name: "Blank display", exact: true }).click();
  await expect.poll(() => deck.state()).toEqual({ type: "state", view: "map", display: "blank" });
  // Everything the window ever sent: a hello, then the view and the display's state. Nothing else.
  for (const message of deck.got.map((m) => JSON.parse(m)))
    assert.deepEqual(Object.keys(message).sort(), message.type === "hello" ? ["app", "protocol", "type"] : ["display", "type", "view"]);
  await controls.getByRole("button", { name: "Close", exact: true }).click();

  // Stopping closes the connection and forgets the choice.
  await openApplication(page, origin + "/account#account-administration");
  const again = page.locator("#deck-link");
  const connectAgain = again.getByRole("button", { name: "Connect", exact: true });
  await expect(again.getByRole("button", { name: "Stop following the Stream Deck", exact: true })).toBeVisible();
  if (await connectAgain.isVisible()) await connectAgain.click();
  await expect(again.getByTestId("owner-deck-link-status")).toHaveText("Connected to the plugin.");
  const closedBefore = deck.closed();
  await again.getByRole("button", { name: "Stop following the Stream Deck", exact: true }).click();
  await expect(again.getByTestId("owner-deck-link-status")).toHaveText("Off on this device.");
  await expect.poll(() => deck.closed()).toBeGreaterThan(closedBefore);
  assert.equal(await page.evaluate((key) => localStorage.getItem(key), FLAG), null);

  // Signing out closes the connection at once. The device still has the link turned on, and the
  // window, now signed out, does not connect again (privacy review 2027-01-01).
  await again.getByRole("button", { name: "Follow the Stream Deck on this computer", exact: true }).click();
  await expect(again.getByTestId("owner-deck-link-status")).toHaveText("Connected to the plugin.");
  const closedAtSignOut = deck.closed(),
    openedAtSignOut = deck.opened();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Lootsplitter", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Stream Deck link", exact: true })).toHaveCount(0);
  await expect.poll(() => deck.closed()).toBeGreaterThan(closedAtSignOut);
  assert.equal(await page.evaluate((key) => localStorage.getItem(key), FLAG), "on");
  await page.waitForTimeout(1500);
  assert.equal(deck.opened(), openedAtSignOut, "a signed-out window does not connect again");
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ ok: true, messages: deck.got.length, connections: deck.opened() }));
} finally {
  await browser.close();
}
