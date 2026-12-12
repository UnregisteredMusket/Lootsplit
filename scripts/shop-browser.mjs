// Shared steps for browser audits that use the Market and a shop (page overhaul, 2026-12).
// The DM's shop opens on Shop inventory (edit); buying and selling for a character sits behind
// the Counter checkbox. A player's shop is the counter: rows open the item, which has Buy.
import { chooseOption } from "./search-select-browser.mjs";

/** DM: turns the Counter on if it is off. A player's shop is already the counter. */
export async function openCounter(scope) {
  await scope.locator(".shop-header").first().waitFor();
  const counter = scope.getByRole("checkbox", { name: "Counter", exact: true });
  if ((await counter.count()) && !(await counter.isChecked())) await counter.check();
}

/** DM: back to the management view (Shop inventory, Activity, Services). */
export async function closeCounter(scope) {
  await scope.locator(".shop-header").first().waitFor();
  const counter = scope.getByRole("checkbox", { name: "Counter", exact: true });
  if ((await counter.count()) && (await counter.isChecked())) await counter.uncheck();
}

/** Chooses the paying (or selling) account: a pill for up to six accounts, a list above that. */
export async function payFrom(scope, purseId) {
  await openCounter(scope);
  const pillButton = scope.locator(`[data-purse="${purseId}"]`);
  if (await pillButton.count()) return pillButton.click();
  const list = scope.getByLabel(/^(Paying from|Sell to)$/).last();
  return chooseOption(list, purseId);
}

/** The counter's Buy, Sell or Services tab. */
export async function counterTab(scope, name) {
  await openCounter(scope);
  await scope.getByRole("group", { name: "Counter", exact: true }).getByRole("button", { name: new RegExp(`^${name}`) }).click();
}

/** The counter row for a stock line, by the item's exact name. */
export function counterRow(scope, itemName) {
  return scope.getByRole("region", { name: "Shop inventory", exact: true }).locator("li.shop-row").filter({ hasText: itemName });
}

/** Opens an item at the counter; returns its dialog. */
export async function openItem(scope, itemName) {
  await openCounter(scope);
  const page = scope.page ? scope.page() : scope;
  const row = itemName ? counterRow(scope, itemName) : scope.getByRole("region", { name: "Shop inventory", exact: true }).locator("li.shop-row");
  await row.first().getByRole("button").first().click();
  return page.getByRole("dialog").last();
}

/**
 * Buys at the counter: opens the item (the first one when no name is given), sets the quantity
 * and presses Buy. The item closes and the result arrives as a toast, as before.
 */
export async function buyItem(scope, itemName, quantity = 1) {
  const dialog = await openItem(scope, itemName);
  if (quantity !== 1) await dialog.getByLabel(/^Quantity of /).fill(String(quantity));
  await dialog.getByRole("button", { name: /^Buy / }).click();
}

/** Opens a holding on the counter's Sell tab (the first one listed when no name is given); returns its dialog. */
export async function openSellItem(scope, holdingName) {
  await counterTab(scope, "Sell");
  const page = scope.page ? scope.page() : scope;
  const list = scope.getByRole("region", { name: "Sell to this shop", exact: true });
  const row = holdingName ? list.locator("li").filter({ hasText: holdingName }) : list.locator("li");
  await row.first().getByRole("button").click();
  return page.getByRole("dialog").last();
}

/** Sells a holding at the counter's Sell tab. The result arrives as a toast, as before. */
export async function sellItem(scope, holdingName, quantity = 1) {
  const dialog = await openSellItem(scope, holdingName);
  if (quantity !== 1) await dialog.getByLabel("Quantity to sell", { exact: true }).fill(String(quantity));
  await dialog.getByRole("button", { name: "Sell", exact: true }).click();
}

/** DM: the shop's settings page (Open for trading, Restock, the editor, shop lists, duplicate, remove). */
export async function openShopSettings(scope) {
  await scope.getByRole("button", { name: "Shop settings", exact: true }).click();
}

/** DM: Market settings (New shop, Create a shop, Shop lists, Black market, places). */
export async function openMarketSettings(page) {
  await page.getByRole("button", { name: "Market settings", exact: true }).click();
}

/** DM: opens a stock line's editor from Shop inventory; returns the dialog. */
export async function editStockLine(scope, itemName) {
  await closeCounter(scope);
  const page = scope.page ? scope.page() : scope;
  await counterRow(scope, itemName).first().getByRole("button").click();
  return page.getByRole("dialog").last();
}

/** DM: a tab of the shop's management view (Shop inventory, Activity or Services). */
export async function shopTab(scope, name) {
  await closeCounter(scope);
  await scope.getByRole("group", { name: "Shop mode", exact: true }).getByRole("button", { name, exact: true }).click();
}

/** The shop's Services, for either seat: the DM's Services tab, or the counter's for a player. */
export async function openServices(scope) {
  await scope.locator(".shop-header").first().waitFor();
  if (await scope.getByRole("checkbox", { name: "Counter", exact: true }).count()) {
    const modes = scope.getByRole("group", { name: "Shop mode", exact: true });
    if (await modes.count()) return modes.getByRole("button", { name: "Services", exact: true }).click();
  }
  return scope.getByRole("group", { name: "Counter", exact: true }).getByRole("button", { name: /^Services/ }).click();
}
