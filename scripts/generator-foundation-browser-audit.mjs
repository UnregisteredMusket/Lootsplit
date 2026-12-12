// Generator foundation (owner, 2026-12-08) in a disposable device campaign: a custom catalog item
// joins generators with its checkbox and leaves them when unticked; a name list is added in bulk;
// a custom shop type (categories + a chosen item + a keeper name list) drives Market → Create a
// shop, whose stock and keeper come only from what the DM allowed. 1280 and 390 px, no sideways
// scrolling. Every name is invented.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { openApplication, reloadApplication } from "./title-screen-navigation.mjs";
import { chooseOption } from "./search-select-browser.mjs";
const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });

const noOverflow = async (page, label) =>
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${label}: sideways scroll`);
const rows = (page, store) =>
  page.evaluate(async (store) => {
    const active = localStorage.getItem("quire.campaign.v1");
    const name = JSON.parse(localStorage.getItem("quire.campaigns.v1") || "[]").find((r) => r.id === active)?.db || "quire";
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open(name);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const all = await new Promise((resolve) => {
      const r = db.transaction(store).objectStore(store).getAll();
      r.onsuccess = () => resolve(r.result);
    });
    db.close();
    return all;
  }, store);
const pane = async (page, label) => page.getByRole("group", { name: "Catalog section" }).getByRole("button", { name: label, exact: true }).click();

try {
  for (const width of [1280, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    await context.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
    const page = await context.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await openApplication(page, origin + "/catalog");
    await page.getByLabel("New item", { exact: true }).waitFor();

    // A custom item joins generators by default; another is unticked in its row.
    await page.getByLabel("New item", { exact: true }).fill("Liana climbing kit");
    await page.getByLabel("List price", { exact: true }).fill("3 gp");
    await chooseOption(page.getByLabel("Category", { exact: true }), "provisions");
    await page.getByRole("button", { name: "Add to the catalog" }).click();
    await page.waitForFunction(() => document.querySelector('[aria-label="New item"]')?.value === "");
    await page.getByLabel("New item", { exact: true }).fill("Spoiled hardtack");
    await page.getByLabel("List price", { exact: true }).fill("1 sp");
    await chooseOption(page.getByLabel("Category", { exact: true }), "provisions");
    await page.getByText("Use in generators (shops and other generated drafts may include it)").click();
    await page.getByRole("button", { name: "Add to the catalog" }).click();
    await page.waitForFunction(() => document.querySelector('[aria-label="New item"]')?.value === "");
    await page.getByLabel("Find an item", { exact: true }).fill("Liana");
    const kit = page.getByLabel("Use Liana climbing kit in generators");
    await kit.waitFor();
    assert.equal(await kit.isChecked(), true);
    await page.getByLabel("Find an item", { exact: true }).fill("Spoiled");
    assert.equal(await page.getByLabel("Use Spoiled hardtack in generators").isChecked(), false);
    await page.getByLabel("Find an item", { exact: true }).fill("");
    let catalog = await rows(page, "catalog");
    assert.equal(catalog.find((i) => i.name === "Liana climbing kit").generator, undefined);
    assert.equal(catalog.find((i) => i.name === "Spoiled hardtack").generator, false);
    const smithItem = catalog.find((i) => i.category === "smith" && i.generator !== false);
    await noOverflow(page, `items ${width}`);

    // A name list, in bulk.
    await pane(page, "Names");
    await chooseOption(page.getByLabel("Name kind", { exact: true }), "person");
    await page.getByLabel("Name list", { exact: true }).fill("Canopy folk");
    await page.getByText("Add many names at once").click();
    await page.getByLabel("Names, one per line").fill("Itzel Vane\nKaan Moss\n\nItzel Vane");
    await page.getByRole("button", { name: "Save these names" }).click();
    await page.getByRole("region", { name: "Name lists" }).getByText("Canopy folk").waitFor();
    assert.equal((await rows(page, "lexicon")).filter((r) => r.list === "Canopy folk").length, 2);
    await noOverflow(page, `names ${width}`);

    // A shop type: provisions plus one smith item, keepers from the list.
    await pane(page, "Shop types");
    await page.getByRole("button", { name: "New shop type" }).click();
    const form = page.getByRole("form", { name: "Shop type editor" });
    await form.getByLabel("Shop type name").fill("Canopy outfitter");
    await form.getByText("Provisions", { exact: true }).click();
    await chooseOption(form.getByLabel("Add a catalog item to this shop type", { exact: true }), smithItem.id);
    await form.getByRole("list", { name: "Chosen items" }).getByText(smithItem.name).waitFor();
    await form.getByLabel("Keeper names from").selectOption("Canopy folk");
    await noOverflow(page, `shop type ${width}`);
    await form.getByRole("button", { name: "Save shop type" }).click();
    await page.getByRole("list", { name: "Your shop types" }).getByText("Canopy outfitter").waitFor();

    // The shop generator uses only what the type allows, and keepers from the list.
    await openApplication(page, origin + "/market?view=settings");
    await page.getByRole("button", { name: /^Create a shop/ }).click();
    await page.getByLabel("Your shop type").selectOption({ label: "Canopy outfitter" });
    await chooseOption(page.getByLabel("Item variety", { exact: true }), "all");
    catalog = await rows(page, "catalog");
    const rarities = ["common", "uncommon"];
    const expected = catalog
      .filter((i) => i.generator !== false && rarities.includes(i.rarity) && (i.category === "provisions" || i.id === smithItem.id))
      .map((i) => i.name)
      .sort();
    await page.getByRole("heading", { name: `Stock · ${expected.length}`, exact: true }).waitFor();
    const shelf = await page.evaluate(() => document.body.innerText);
    assert.ok(shelf.includes("Liana climbing kit"), "custom item stocked");
    assert.ok(shelf.includes(smithItem.name), "chosen item stocked");
    for (let i = 0; i < 4; i += 1) {
      await page.getByRole("button", { name: "Random keeper" }).click();
      assert.ok(["Itzel Vane", "Kaan Moss"].includes(await page.getByLabel("Shopkeeper", { exact: true }).inputValue()));
    }
    await noOverflow(page, `composer ${width}`);
    await page.getByLabel("Shop", { exact: true }).fill(`Canopy Supply ${width}`);
    await page.getByRole("button", { name: "Open this shop", exact: true }).click();
    await page.getByRole("heading", { name: `Canopy Supply ${width}`, exact: true }).waitFor();
    const shopId = new URL(page.url()).pathname.split("/").at(-1);
    const stocked = (await rows(page, "stock")).filter((l) => l.shopId === shopId).map((l) => l.name).sort();
    assert.deepEqual(stocked, expected);
    assert.ok(!stocked.includes("Spoiled hardtack"));
    assert.equal((await rows(page, "shops")).find((s) => s.id === shopId).category, "mixed");
    await reloadApplication(page);
    assert.deepEqual(errors, [], `page errors at ${width}`);
    await context.close();
  }
  console.log("Generator foundation browser audit passed.");
} finally {
  await browser.close();
}
