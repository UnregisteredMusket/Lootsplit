// Market and shop (page overhaul, 2026-12) in a disposable device campaign at 1280, 390 and
// 320 px. The Market is an information page: Shops here above the trade exchange, price history,
// recent activity and item search; New shop, Create a shop and Shop lists are on Market settings.
// The DM's shop opens on Shop inventory with the Counter off: an item's name, price and quantity
// are edited in one sheet and a stale edit is refused (audit D3). With the Counter on, the
// "Paying from" purse is remembered per shop, an item shows its cost and the balance afterward,
// "Sell to a character" sells exactly once per tap (double tap included), and a basket charges all
// of its items or none. Activity undoes a purchase; Shop settings holds the Open switch, Restock
// and the editor. A player gets the counter only, with "$" off by default and the first item on
// the first screen at 390×844. Never targets a real campaign.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { expect as baseExpect } from "playwright/test";
import { openApplication, reloadApplication } from "./title-screen-navigation.mjs";
import {
  editStockLine,
  openCounter,
  openItem,
  openMarketSettings,
  openShopSettings,
  payFrom,
  shopTab,
} from "./shop-browser.mjs";
import { answerThemedDialog, themedDialog } from "./themed-dialogs.mjs";

// Shared CI runners and busy sandboxes can take a while to open a campaign.
const expect = baseExpect.configure({ timeout: 20000 });
const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const output = `${process.env.AUDIT_RESULTS_DIR || "test-results"}/market-shops`;
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
  args: ["--no-sandbox"],
});
const noOverflow = async (page, label) =>
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
    false,
    `${label}: the page scrolls sideways`,
  );
const top = async (locator) => (await locator.boundingBox()).y;

async function rows(page, store) {
  return page.evaluate(async (store) => {
    const active = localStorage.getItem("quire.campaign.v1");
    const name =
      JSON.parse(localStorage.getItem("quire.campaigns.v1") || "[]").find((row) => row.id === active)
        ?.db || "quire";
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open(name);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const request = db.transaction(store).objectStore(store).getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  }, store);
}
const copper = (c) => c.cp + 10 * c.sp + 50 * c.ep + 100 * c.gp + 1000 * c.pp;
/** Purchases of one stock line by one purse: stock fell by exactly the units each was charged. */
async function purchases(page, purseId, name) {
  const [purses, ledger, stock] = await Promise.all(
    ["purses", "ledger", "stock"].map((store) => rows(page, store)),
  );
  return {
    coins: copper(purses.find((p) => p.id === purseId).coins),
    lines: ledger.filter((l) => l.purseId === purseId && l.shopId === "lantern" && l.summary.includes(name))
      .length,
    left: stock.find((s) => s.shopId === "lantern" && s.name.startsWith(name)).quantity,
  };
}

async function seed(page) {
  await page.evaluate(async () => {
    const { applyCloudTable } = await import("/src/lib/quire/economy.ts");
    const { readJournal } = await import("/src/lib/quire/journal.ts");
    const coins = (gp = 0) => ({ cp: 0, sp: 0, ep: 0, gp, pp: 0 });
    const goods = [
      ["Rope, hempen (50 ft)", 100, 20],
      ["Lantern, hooded", 500, 6],
      ["Bedroll", 100, 9],
      ["Torch", 1, null],
      ["Rations (1 day)", 50, 30],
      ["Waterskin", 20, 12],
      ["Tinderbox", 50, 5],
      ["Crowbar", 200, 3],
      ["Chalk (1 piece)", 1, 40],
      ["Oil (flask)", 10, 15],
    ];
    const shop = (id, name, extra = {}) => ({
      id,
      name,
      keeper: "Odile Marsh",
      place: "Dock Ward",
      notes: "",
      sellRate: 1,
      buyRate: 0.5,
      wealth: "modest",
      category: "general",
      priceScale: 1,
      ...extra,
    });
    await applyCloudTable({
      purses: [
        { id: "hoard", name: "The Hoard", kind: "party", coins: coins(500) },
        { id: "mira", name: "Mira Ashfall", kind: "character", coins: coins(178) },
        { id: "bram", name: "Bram Ironfoot", kind: "character", coins: coins(50) },
      ],
      holdings: [],
      shops: [shop("lantern", "The Brass Lantern"), shop("forge", "Cinder Forge", { category: "smith" })],
      stock: goods.map(([name, copper, quantity], i) => ({
        id: `good-${i}`,
        shopId: "lantern",
        name,
        copper,
        quantity,
        notes: "",
        baseCopper: copper,
        rarity: "common",
      })),
      ledger: [],
      listings: [],
      loans: [],
      sheets: [],
      notes: [],
      journal: readJournal({}),
    });
  });
}
const rowFor = (page, name) =>
  page.getByRole("region", { name: "Shop inventory", exact: true }).locator("li").filter({ hasText: name });

try {
  for (const width of [1280, 390, 320]) {
    const height = width === 390 ? 844 : width === 320 ? 640 : 900;
    const context = await browser.newContext({ viewport: { width, height } });
    await context.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
    const page = await context.newPage();
    page.setDefaultTimeout(45000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => void d.accept());
    await openApplication(page, origin + "/market");
    await seed(page);
    await reloadApplication(page);

    // Market: an information page. Shops here comes before the trade exchange; the DM's tools
    // are on Market settings, not on the page.
    const shopsHere = page.getByRole("heading", { name: "Shops here", exact: true });
    const exchange = page.getByRole("region", { name: "Trade exchange", exact: true });
    await expect(exchange).toContainText(/Trade exchange · \d+ goods?/);
    assert.ok((await top(shopsHere)) < (await top(exchange)), "Shops here comes before the exchange");
    await expect(page.getByRole("heading", { name: "Price-change history", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Recent activity", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "New shop", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Create a shop/ })).toHaveCount(0);
    await noOverflow(page, `market ${width}`);
    await page.screenshot({ path: `${output}/market-${width}.png`, fullPage: true });
    // Searching lists matching items across shops, with the shop that sells each.
    await page.getByPlaceholder("Search items or shops").fill("rope");
    const hits = page.getByRole("region", { name: "Items", exact: true });
    await expect(hits.getByRole("link").filter({ hasText: "Rope, hempen (50 ft)" })).toContainText("The Brass Lantern");
    await page.getByPlaceholder("Search items or shops").fill("");
    // Market settings holds New shop, Create a shop and the rest.
    const closedBefore = await page.evaluate(async () => {
      const { economySnapshot } = await import("/src/lib/quire/economy.ts");
      return (await economySnapshot()).shops.filter((s) => s.closed).length;
    });
    await openMarketSettings(page);
    await expect(page.getByRole("heading", { name: "Market settings", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "New shop", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Create a shop/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Shop lists/ })).toBeVisible();
    // Every shop: the count names where the shops are, and the confirmation lists each shop with
    // its place before anything changes (desktop review A03). Cancelled here: nothing changes.
    await expect(page.getByTestId("every-shop-count")).toHaveText(/^\d+ shops? at the party's location: .+ \d+\.$/);
    await page.getByRole("button", { name: "Close all", exact: true }).click();
    const everyShop = await answerThemedDialog(page, { accept: false });
    assert.match(everyShop, /^Close \d+ shops\?/);
    assert.match(everyShop, /The Brass Lantern · /);
    assert.equal(
      await page.evaluate(async () => {
        const { economySnapshot } = await import("/src/lib/quire/economy.ts");
        return (await economySnapshot()).shops.filter((s) => s.closed).length;
      }),
      closedBefore,
      `${width}: cancelling closes nothing`,
    );
    await noOverflow(page, `market settings ${width}`);
    await page.screenshot({ path: `${output}/market-settings-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: "Market", exact: true }).first().click();

    // The DM's shop: Shop inventory, Activity and Services. The Counter is off by default.
    await page.locator(".market-grid").getByRole("link").filter({ hasText: "The Brass Lantern" }).click();
    await expect(page.getByRole("heading", { name: "The Brass Lantern", exact: true })).toBeVisible();
    const counter = page.getByRole("checkbox", { name: "Counter", exact: true });
    await expect(counter).not.toBeChecked();
    await expect(page.getByRole("group", { name: "Shop mode", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Buy / })).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Paying from", exact: true })).toHaveCount(0);
    await noOverflow(page, `dm shop ${width}`);
    await page.screenshot({ path: `${output}/dm-shop-${width}.png`, fullPage: true });

    // Editing an item: name, price and quantity in one sheet; Save writes them.
    const lantern = async () => (await rows(page, "stock")).find((s) => s.id === "good-1");
    let editor = await editStockLine(page, "Lantern, hooded");
    await editor.getByLabel("Price", { exact: true }).fill("6 gp");
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(async () => (await lantern()).copper).toBe(600);
    await expect(editor).toHaveCount(0);
    // An edit made against a value that changed meanwhile (a sale elsewhere) is refused.
    editor = await editStockLine(page, "Lantern, hooded");
    const before = await lantern();
    await page.evaluate(async () => {
      const { buyFromShop } = await import("/src/lib/quire/economy.ts");
      await buyFromShop({ stockId: "good-1", purseId: "hoard", quantity: 2 });
    });
    await editor.getByLabel("Quantity, blank if unlimited", { exact: true }).fill("9");
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      page.getByText(`Lantern, hooded changed while you were editing: quantity is now ${before.quantity - 2}.`, { exact: false }).first(),
    ).toBeVisible();
    assert.deepEqual(
      [(await lantern()).quantity, (await lantern()).copper],
      [before.quantity - 2, 600],
      "a stale edit is refused",
    );
    await editor.getByRole("button", { name: "Cancel", exact: true }).click();
    if (await themedDialog(page).count()) await themedDialog(page).getByRole("button", { name: "Discard changes", exact: true }).click();
    await expect(editor).toHaveCount(0);

    // Counter on: the purse chosen for this shop is remembered on this device.
    await payFrom(page, "mira");
    await reloadApplication(page);
    await expect(counter).not.toBeChecked();
    await openCounter(page);
    await expect(page.locator('[data-purse="mira"]')).toHaveAttribute("aria-pressed", "true");
    // The Paying from bar stays on screen while scrolling.
    if (width !== 1280) {
      await page.mouse.wheel(0, 900);
      await page.waitForTimeout(300);
      const pay = await page.locator(".shop-paybar").boundingBox();
      assert.ok(pay.y >= 0 && pay.y < height / 2, `Paying from stays on screen (${pay.y})`);
      await page.mouse.wheel(0, -900);
    }

    // An item opens with its cost and the balance afterward; modern "$" is on for a fresh DM seat.
    let item = await openItem(page, "Bedroll");
    await item.getByLabel("Quantity of Bedroll", { exact: true }).fill("2");
    await expect(item).toContainText("2 × 1 gp = 2 gp. Available 178 gp; afterward 176 gp.");
    await expect(item).toContainText(/≈ \$[\d,]+ modern/);
    await noOverflow(page, `item ${width}`);
    await page.screenshot({ path: `${output}/item-${width}.png` });
    await item.getByRole("button", { name: /^Buy 2 gp/ }).click();
    await expect(page.getByText("Purchase recorded.").first()).toBeVisible();
    let bought = await purchases(page, "mira", "Bedroll");
    assert.deepEqual([bought.coins, bought.lines, bought.left], [17600, 1, 7], "two bedrolls, charged once");

    // DM "Sell to a character": one tap sells one, and a double tap is still one sale.
    await page.getByRole("checkbox", { name: "Sell to a character", exact: true }).check();
    await rowFor(page, "Waterskin").getByRole("button", { name: /^Sell 1 · / }).dblclick();
    await expect(page.getByText(/^Sold 1 to /).first()).toBeVisible();
    await page.waitForTimeout(1200);
    const skins = await purchases(page, (await rows(page, "ledger")).find((l) => l.summary.includes("Waterskin")).purseId, "Waterskin");
    assert.deepEqual([skins.lines, skins.left], [1, 11], "a double tap sells exactly one");
    await page.getByRole("checkbox", { name: "Sell to a character", exact: true }).uncheck();

    // A basket: several items agreed together, each with its own ledger line.
    await payFrom(page, "mira");
    const start = await purchases(page, "mira", "Crowbar");
    item = await openItem(page, "Crowbar");
    await item.getByRole("button", { name: "Add to basket", exact: true }).click();
    item = await openItem(page, "Tinderbox");
    await item.getByLabel("Quantity of Tinderbox", { exact: true }).fill("2");
    await item.getByRole("button", { name: "Add to basket", exact: true }).click();
    await page.getByRole("button", { name: "Review", exact: true }).click();
    let basket = page.getByRole("dialog", { name: "Basket", exact: true });
    await expect(basket).toContainText("You pay 3 gp");
    await noOverflow(page, `basket ${width}`);
    await page.screenshot({ path: `${output}/basket-${width}.png` });
    await basket.getByRole("button", { name: /^Agree · You pay 3 gp/ }).click();
    await expect(page.getByText("Purchase recorded.").first()).toBeVisible();
    await expect(basket).toHaveCount(0);
    const crowbar = await purchases(page, "mira", "Crowbar");
    const tinder = await purchases(page, "mira", "Tinderbox");
    assert.deepEqual(
      [crowbar.coins, crowbar.lines, crowbar.left, tinder.lines, tinder.left],
      [start.coins - 300, 1, 2, 1, 3],
      "the basket charges both items once",
    );
    // All or nothing: when one item can no longer be bought, nothing in the basket is charged.
    item = await openItem(page, "Crowbar");
    await item.getByRole("button", { name: "Add to basket", exact: true }).click();
    item = await openItem(page, "Tinderbox");
    await item.getByRole("button", { name: "Add to basket", exact: true }).click();
    await page.getByRole("button", { name: "Review", exact: true }).click();
    basket = page.getByRole("dialog", { name: "Basket", exact: true });
    await page.evaluate(async () => {
      const active = localStorage.getItem("quire.campaign.v1");
      const name = JSON.parse(localStorage.getItem("quire.campaigns.v1") || "[]").find((row) => row.id === active)?.db || "quire";
      const db = await new Promise((resolve, reject) => {
        const open = indexedDB.open(name);
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction("stock", "readwrite"), store = tx.objectStore("stock"), read = store.get("good-6");
        read.onsuccess = () => store.put({ ...read.result, quantity: 0 });
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    });
    await basket.getByRole("button", { name: /^Agree · / }).click();
    await expect(basket.getByRole("alert")).toContainText("Not enough stock");
    const refused = await purchases(page, "mira", "Crowbar");
    assert.deepEqual(
      [refused.coins, refused.lines, refused.left],
      [crowbar.coins, 1, 2],
      "a refused basket charges nothing and takes no stock",
    );
    await basket.getByRole("button", { name: "Cancel", exact: true }).click();

    // Activity: the shop's trades, with Undo for a purchase.
    await shopTab(page, "Activity");
    const activity = page.getByRole("region", { name: "Activity", exact: true });
    const bedrolls = activity.locator("li").filter({ hasText: "Bought 2 Bedroll" });
    await bedrolls.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(page.getByText(/^Purchase undone\./).first()).toBeVisible();
    bought = await purchases(page, "mira", "Bedroll");
    assert.equal(bought.left, 9, "Undo returns the bedrolls to the shop");
    await noOverflow(page, `activity ${width}`);
    await page.screenshot({ path: `${output}/activity-${width}.png`, fullPage: true });

    // Shop settings: the Open switch, Restock, the editor with its one Save bar, duplicate, remove.
    await openShopSettings(page);
    await expect(page.getByRole("heading", { name: "Shop settings", exact: true })).toBeVisible();
    await expect(page.getByRole("switch", { name: "Open for trading", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Restock", exact: true })).toBeVisible();
    await expect(page.getByRole("group", { name: "Save shop changes", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Duplicate shop", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove shop", exact: true })).toBeVisible();
    await noOverflow(page, `shop settings ${width}`);
    await page.screenshot({ path: `${output}/shop-settings-${width}.png`, fullPage: true });
    await page.locator(".shop-header-back").first().click();

    // A player seat on the same device: the counter only, no settings, "$" off by default.
    await page.evaluate(async () => {
      const t = await import("/src/lib/quire/table.ts");
      t.setSeat({ role: "player", purseIds: ["mira"], shopIds: ["lantern", "forge"], openedAt: Date.now() });
    });
    await reloadApplication(page);
    await page.locator(".shop-header-back").click();
    await expect(page.getByRole("heading", { name: "Shops here", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Market settings", exact: true })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Available", exact: true })).toContainText("Available · Mira Ashfall");
    await noOverflow(page, `player market ${width}`);
    await page.screenshot({ path: `${output}/player-market-${width}.png`, fullPage: true });
    await page.locator(".market-grid").getByRole("link").filter({ hasText: "The Brass Lantern" }).click();
    await expect(page.getByRole("heading", { name: "The Brass Lantern", exact: true })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Counter", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Shop settings", exact: true })).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Shop mode", exact: true })).toHaveCount(0);
    await expect(page.getByText(/Not on a map yet|Not placed|No map location/)).toHaveCount(0);
    if (width === 390) {
      // The first item is on the first screen.
      const first = await page.getByRole("region", { name: "Shop inventory", exact: true }).locator("li.shop-row").first().boundingBox();
      assert.ok(first.y + first.height <= height, `the first item is on the first screen (${first.y})`);
    }
    item = await openItem(page, "Crowbar");
    await expect(item.getByRole("button", { name: /^Buy 2 gp/ })).toBeVisible();
    await expect(item.getByRole("button", { name: "Add to basket", exact: true })).toBeVisible();
    await expect(item).not.toContainText("$");
    await noOverflow(page, `player shop ${width}`);
    await page.screenshot({ path: `${output}/player-item-${width}.png` });
    await page.keyboard.press("Escape");

    assert.deepEqual(errors, [], `no page errors at ${width}`);
    await context.close();
    console.log(`market-shops ${width}: ok`);
  }
} finally {
  await browser.close();
}
