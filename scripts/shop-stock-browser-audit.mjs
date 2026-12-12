import { chooseOption } from "./search-select-browser.mjs";
import { closeCounter, editStockLine, payFrom } from "./shop-browser.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdir, readFile } from "node:fs/promises";
import { openApplication, reloadApplication } from "./title-screen-navigation.mjs";

const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
assert.match(
  origin,
  /^http:\/\/(127\.0\.0\.1|localhost):/,
  "Shop fixtures require a disposable local server",
);
const output = process.env.SHOP_SCREENSHOTS || "test-results/shop-stock";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
  args: ["--no-sandbox"],
});
const errors = [];
let lastPage;

async function readRows(page, store) {
  return page.evaluate(async (store) => {
    const active = localStorage.getItem("quire.campaign.v1");
    const name =
      JSON.parse(localStorage.getItem("quire.campaigns.v1") || "[]").find(
        (row) => row.id === active,
      )?.db || "quire";
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open(name);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const r = db.transaction(store).objectStore(store).getAll();
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
    } finally {
      db.close();
    }
  }, store);
}

async function waitStock(page, test) {
  const deadline = Date.now() + 10000;
  while (true) {
    const rows = await readRows(page, "stock");
    if (test(rows)) return rows;
    if (Date.now() > deadline) throw new Error("Expected saved stock did not become ready");
    await page.waitForTimeout(50);
  }
}

try {
  for (const width of [1280, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: 950 },
      serviceWorkers: "block",
    });
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      return url.origin === origin || ["data:", "blob:"].includes(url.protocol)
        ? route.continue()
        : route.abort();
    });
    await context.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
    const page = await context.newPage();
    lastPage = page;
    page.on("pageerror", (error) => errors.push(error.message));
    await openApplication(page, origin + "/market?view=settings");
    await page.getByRole("button", { name: /^Create a shop/ }).click();
    await page.getByRole("heading", { name: "Create a shop", exact: true }).waitFor();
    await page.evaluate(async () => {
      const active = localStorage.getItem("quire.campaign.v1");
      const name =
        JSON.parse(localStorage.getItem("quire.campaigns.v1") || "[]").find(
          (row) => row.id === active,
        )?.db || "quire";
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open(name);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction(["catalog", "purses", "holdings"], "readwrite");
        for (let i = 0; i < 80; i++)
          tx.objectStore("catalog").put({
            id: `audit-${i}`,
            name: `Audit good ${String(i).padStart(3, "0")}`,
            category: "general",
            rarity: "common",
            baseCopper: 100,
            notes: "Synthetic shop audit item",
            origin: "hand",
            service: false,
          });
        tx.objectStore("purses").put({
          id: "audit-buyer",
          name: "Audit shared funds",
          kind: "party",
          coins: { cp: 0, sp: 0, ep: 0, gp: 10000, pp: 0 },
        });
        // A same-name personal lot must survive buying differently valued stock.
        tx.objectStore("holdings").put({
          id: "audit-personal-lot",
          purseId: "audit-buyer",
          name: "Audit good 000",
          kind: "item",
          quantity: 100,
          unitCopper: 1,
          notes: "Existing personal equipment",
          equipped: true,
        });
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    });
    await reloadApplication(page);
    await page.getByRole("button", { name: /^Create a shop/ }).click();
    const expected = (await readRows(page, "catalog")).filter(
      (row) => row.category === "general" && ["common", "uncommon"].includes(row.rarity),
    ).length;
    await page.getByLabel("Shop", { exact: true }).fill(`Audit Trading Hall ${width}`);
    await page
      .getByLabel("New shop image", { exact: true })
      .setInputFiles({
        name: "shop.webp",
        mimeType: "image/webp",
        buffer: await readFile("public/art/shop-default.webp"),
      });
    await page.getByAltText("New shop image preview", { exact: true }).waitFor();
    await chooseOption(page.getByLabel("Item variety", { exact: true }), "count");
    await page.getByLabel("Number of item types", { exact: true }).fill("60");
    await page.getByRole("heading", { name: "Stock · 60", exact: true }).waitFor();
    await chooseOption(page.getByLabel("Stock quantities", { exact: true }), "fixed");
    await page.getByLabel("Units per item", { exact: true }).fill("3");
    await page.getByRole("heading", { name: "Stock · 60", exact: true }).waitFor();
    await chooseOption(page.getByLabel("Item variety", { exact: true }), "all");
    await page.getByRole("heading", { name: `Stock · ${expected}`, exact: true }).waitFor();
    await page.getByRole("button", { name: "Open this shop", exact: true }).click();
    await page.getByRole("heading", { name: `Audit Trading Hall ${width}`, exact: true }).waitFor();
    const shopId = new URL(page.url()).pathname.split("/").at(-1);
    const createdShop = (await readRows(page, "shops")).find((shop) => shop.id === shopId);
    assert.match(createdShop.image, /^data:image\/webp;base64,/);
    assert.equal(
      createdShop.locationId,
      undefined,
      "Composed unassigned shops remain campaignwide",
    );
    let rows = await waitStock(
      page,
      (rows) => rows.filter((row) => row.shopId === shopId).length === expected,
    );
    assert.equal(rows.filter((row) => row.shopId === shopId).length, expected);
    assert.ok(rows.filter((row) => row.shopId === shopId).every((row) => row.quantity === 3));
    await payFrom(page, "audit-buyer");
    const inventory = page.getByRole("region", { name: "Shop inventory", exact: true });
    await inventory.getByLabel("Search shop inventory", { exact: true }).fill("Audit good 000");
    const beforePrice = rows.find(
      (row) => row.shopId === shopId && row.name === "Audit good 000",
    ).copper;
    await inventory.locator("li.shop-row").first().getByRole("button").click();
    await page.getByRole("dialog").last().getByRole("button", { name: /^Buy / }).click();
    await waitStock(page, (rows) =>
      rows.some(
        (row) => row.shopId === shopId && row.name === "Audit good 000" && row.quantity === 2,
      ),
    );
    const buyer = (await readRows(page, "purses")).find((row) => row.id === "audit-buyer");
    assert.equal(
      buyer.coins.cp +
        10 * buyer.coins.sp +
        50 * buyer.coins.ep +
        100 * buyer.coins.gp +
        1000 * buyer.coins.pp,
      1000000 - beforePrice,
    );
    assert.equal((await readRows(page, "ledger")).filter((row) => row.shopId === shopId).length, 1);
    const lots = (await readRows(page, "holdings")).filter(
      (row) => row.purseId === "audit-buyer" && row.name === "Audit good 000",
    );
    assert.equal(lots.length, 2, "Purchasing must retain separate same-name lots");
    const personal = lots.find((row) => row.id === "audit-personal-lot");
    assert.equal(personal.quantity, 100);
    assert.equal(personal.unitCopper, 1);
    assert.equal(personal.notes, "Existing personal equipment");
    assert.equal(personal.equipped, true);
    assert.equal(lots.find((row) => row.id !== personal.id).quantity, 1);
    // The DM's own view: Shop inventory, Activity and Services, with roving arrow-key focus.
    await closeCounter(page);
    const modes = page.getByRole("group", { name: "Shop mode", exact: true });
    const stockMode = modes.getByRole("button", { name: "Shop inventory", exact: true });
    const servicesMode = modes.getByRole("button", { name: "Services", exact: true });
    assert.equal(await stockMode.getAttribute("aria-pressed"), "true");
    await stockMode.press("End");
    assert.equal(await servicesMode.getAttribute("aria-pressed"), "true");
    assert.equal(await servicesMode.evaluate((element) => element === document.activeElement), true);
    await servicesMode.press("Home");
    assert.equal(await stockMode.getAttribute("aria-pressed"), "true");
    assert.equal(await stockMode.evaluate((element) => element === document.activeElement), true);
    await inventory.getByLabel("Search shop inventory", { exact: true }).fill("Audit good 000");
    const editor = await editStockLine(page, "Audit good 000");
    await editor.getByLabel("Price", { exact: true }).fill("17 cp");
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await waitStock(page, (rows) =>
      rows.some(
        (row) => row.shopId === shopId && row.name === "Audit good 000" && row.copper === 17,
      ),
    );
    await inventory.getByLabel("Search shop inventory", { exact: true }).fill("");
    assert.equal(await inventory.locator("li").count(), 25);
    await inventory
      .getByRole("navigation", { name: "Shop inventory pages" })
      .getByRole("button", { name: "Next", exact: true })
      .click();
    await inventory
      .getByRole("navigation", { name: "Shop inventory pages" })
      .getByText(`26–50 of ${expected}`)
      .waitFor();
    const addFromCatalog = page.getByRole("button", { name: "Add from catalog", exact: true });
    assert.equal(await addFromCatalog.count(), 1, "one Add from catalog");
    await addFromCatalog.click();
    const picker = page.getByRole("dialog", { name: "Add from catalog", exact: true });
    await picker.getByLabel("Search catalog for stock", { exact: true }).fill("Spyglass");
    await picker.getByRole("checkbox", { name: "Stock Spyglass", exact: true }).check();
    await picker
      .getByLabel("Search catalog for stock", { exact: true })
      .fill("Night in the common room");
    await picker.getByRole("button", { name: "Select all 1 matching item", exact: true }).click();
    await picker.getByText("2 item types selected", { exact: true }).waitFor();
    await picker.getByLabel("Catalog stock quantity", { exact: true }).fill("1.5");
    await picker.getByRole("button", { name: "Add 2 selected items", exact: true }).click();
    await picker
      .getByRole("alert")
      .getByText(/whole quantity/)
      .waitFor();
    await picker.getByText("2 item types selected", { exact: true }).waitFor();
    assert.equal(
      (await readRows(page, "stock")).filter((row) => row.shopId === shopId).length,
      expected,
    );
    await picker.getByLabel("Catalog stock quantity", { exact: true }).fill("7");
    await picker.getByRole("button", { name: "Add 2 selected items", exact: true }).click();
    rows = await waitStock(
      page,
      (rows) => rows.filter((row) => row.shopId === shopId).length === expected + 2,
    );
    assert.equal(rows.find((row) => row.shopId === shopId && row.name === "Spyglass").quantity, 7);
    assert.equal(
      rows.find((row) => row.shopId === shopId && row.name === "Night in the common room").quantity,
      null,
    );
    assert.equal(
      rows.find((row) => row.shopId === shopId && row.name === "Audit good 000").copper,
      17,
    );
    assert.equal(
      rows.find((row) => row.shopId === shopId && row.name === "Audit good 000").quantity,
      2,
    );
    // Adding closes the picker; opened again, what the shop now stocks is ticked and locked.
    await addFromCatalog.click();
    await picker.getByLabel("Search catalog for stock", { exact: true }).fill("Spyglass");
    assert.equal(
      await picker.getByRole("checkbox", { name: "Stock Spyglass", exact: true }).isDisabled(),
      true,
    );
    await picker.getByLabel("Search catalog for stock", { exact: true }).fill("Mail shirt");
    await page.screenshot({ path: `${output}/catalog-${width}.png` });
    await page.keyboard.press("Escape");
    await picker.waitFor({ state: "hidden" });
    await inventory.getByRole("button", { name: "Filter", exact: true }).click();
    await inventory
      .getByRole("group", { name: "Inventory stock filter", exact: true })
      .getByRole("button", { name: "Unlimited", exact: true })
      .click();
    assert.equal(await inventory.locator("li").count(), 1);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
      false,
    );
    await page.screenshot({ path: `${output}/management-${width}.png`, fullPage: true });
    await reloadApplication(page);
    const restored = (await readRows(page, "stock")).filter((row) => row.shopId === shopId);
    assert.equal(restored.length, expected + 2);
    assert.equal(restored.find((row) => row.name === "Audit good 000").copper, 17);
    assert.equal(restored.find((row) => row.name === "Spyglass").quantity, 7);
    await page.getByRole("button", { name: "New item", exact: true }).click();
    await page.getByLabel("New item", { exact: true }).fill("Retained invalid stock draft");
    await page.getByLabel("New price", { exact: true }).fill("2 gp");
    await page.getByLabel("New quantity", { exact: true }).fill("1.5");
    await page.getByRole("button", { name: "Add item", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "whole quantity" }).waitFor();
    assert.equal(
      await page.getByLabel("New item", { exact: true }).inputValue(),
      "Retained invalid stock draft",
    );
    assert.equal(
      (await readRows(page, "stock")).filter((row) => row.shopId === shopId).length,
      expected + 2,
    );
    await page.getByLabel("New quantity", { exact: true }).fill("2");
    await page.getByRole("button", { name: "Add item", exact: true }).click();
    await waitStock(page, (rows) =>
      rows.some(
        (row) =>
          row.shopId === shopId &&
          row.name === "Retained invalid stock draft" &&
          row.quantity === 2,
      ),
    );
    // The database commit precedes the provider reload and outer form reset.
    // Its own notice marks that continuation; the provider toast does not.
    const addForm = page.locator("form").filter({
      has: page.getByLabel("New item", { exact: true }),
    });
    await addForm
      .getByRole("status")
      .filter({ hasText: /^Item added\.$/ })
      .waitFor();
    assert.equal(await page.getByLabel("New item", { exact: true }).inputValue(), "");
    assert.equal(await addForm.getByLabel("New price", { exact: true }).inputValue(), "");
    assert.equal(await addForm.getByLabel("New quantity", { exact: true }).inputValue(), "");
    assert.equal(
      await addForm.getByRole("button", { name: "Add item", exact: true }).isEnabled(),
      true,
    );
    await page.getByRole("dialog", { name: "Add item", exact: true }).getByRole("button", { name: "Done", exact: true }).click();
    await page.getByRole("link", { name: "Market", exact: true }).first().click();
    await page.getByRole("button", { name: "Market settings", exact: true }).click();
    await page.getByRole("button", { name: /^Create a shop/ }).click();
    await page.getByRole("heading", { name: "Create a shop", exact: true }).waitFor();
    assert.equal(await page.locator(".loot-opening").count(), 0);
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log(
    "PASS: desktop/mobile large shop generation, separate quantities, real purchase and price edit, bulk catalog/service selection, duplicates, filters/pages, reload persistence and router navigation.",
  );
} catch (error) {
  if (lastPage && !lastPage.isClosed()) {
    console.error((await lastPage.locator("main").innerText()).slice(-3500));
    await lastPage.screenshot({ path: `${output}/failure.png`, fullPage: true });
  }
  throw error;
} finally {
  await browser.close();
}
