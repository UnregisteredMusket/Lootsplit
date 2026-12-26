/**
 * The public item look-up's price work (owner, 2026-12-24). Nothing here invents a price rule:
 * the shop price is `scalePrice` (scale.ts), the function the app prices shop stock with, under
 * the same "Price modifiers" a DM sets in Settings (Season, Shortage, War, Plague, Roads,
 * Scarcity, Inflation, the value of a gold piece); the black-market premium is the app's default
 * (market-markup.ts); what a shop pays is the app's buy rate by shop wealth. Whole copper.
 * The one thing the app itself does not do is `keepRealValue` (re-pricing in gold so an item
 * keeps its real-money value when a gold piece is worth more or less); it is the look-up's own.
 */
import { BUY_RATE, DEFAULT_REALM, SEASON_NAMES, clampRealm, scaleFactors, scalePrice } from "../quire/scale.ts";
import { inflationName, levelName } from "./economy-levels.ts";
import { blackMarketPremium } from "../quire/market-markup.ts";
import { formatCopper, formatDollars } from "../quire/money.ts";
import type { ItemCategory, ItemRarity, RealmSettings, Wealth } from "../quire/types.ts";
import type { PublicItem } from "./public-items.ts";

export type EconomySettings = RealmSettings & { wealth: Wealth; blackMarket: boolean; keepRealValue: boolean };
/**
 * The usual fifth-edition reading of a gold piece in today's money: a modest lifestyle costs
 * 1 gp a day, so 1 gp is about $100 (owner, 2026-12-26: "the default set price of a gold piece
 * should be the standard rate … not my specific campaign setting at $250"). The app's own
 * campaign default is left as it is; this is the public look-up's starting point only.
 */
export const STANDARD_GP_DOLLARS = 100;
/**
 * The look-up starts at the book: a modest shop, no scarcity markup, an ordinary season, and the
 * standard gold piece, so "A shop charges" equals the book price until a modifier is moved.
 */
export const DEFAULT_ECONOMY: EconomySettings = { ...DEFAULT_REALM, scarcity: 0, gpDollars: STANDARD_GP_DOLLARS, wealth: "modest", blackMarket: false, keepRealValue: false };

/** The app's four shop rarities for the SRD's six (as the regional loot tables map them). */
export function shopRarity(item: Pick<PublicItem, "magic" | "rarity">): ItemRarity {
  if (!item.magic) return "common";
  return item.rarity === "rare" ? "rare" : ["very rare", "legendary", "artifact"].includes(item.rarity) ? "magic" : "uncommon";
}

/** Where an item's price comes from, in a sentence. */
export function priceBasis(item: Pick<PublicItem, "basis" | "rarity">): string {
  const name = item.rarity ? item.rarity.replace(/\b\w/g, (c) => c.toUpperCase()) : "";
  const rarity = `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}`;
  switch (item.basis) {
    case "book": return "The price listed in the System Reference Document.";
    case "rarity": return `The SRD 5.2.1 value of ${rarity} magic item.`;
    case "rarity-half": return `Half the SRD 5.2.1 value of ${rarity} magic item, because it is used up.`;
    case "rarity-base": return `The SRD 5.2.1 value of ${rarity} magic item plus the cost of the ordinary item it is made from.`;
    case "priceless": return "An artifact: the SRD gives it no price.";
    default: return "The System Reference Document gives this item no single price.";
  }
}

const pct = (rate: number) => { const p = Math.round((rate - 1) * 1000) / 10; return `${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p)}%`; };
type PriceLine = { label: string; text: string };
type Simulation = {
  /** The list price the shop starts from (the book price, re-priced when keepRealValue is on). */
  listCopper: number;
  /** What a shop charges. */
  copper: number;
  /** What a shop of this wealth pays for one. */
  buysCopper: number;
  lines: PriceLine[];
  /** The same shop's price in each of the five seasons, the rest unchanged. */
  seasons: { name: string; copper: number; current: boolean }[];
};

/** One item under one set of price modifiers. Returns undefined for an item with no price. */
export function simulate(item: Pick<PublicItem, "copper" | "shop" | "magic" | "rarity">, input: Partial<EconomySettings>): Simulation | undefined {
  if (!item.copper) return undefined;
  const wealth: Wealth = input.wealth && input.wealth in BUY_RATE ? input.wealth : "modest";
  const realm = clampRealm(input);
  const rarity = shopRarity(item), category = item.shop as ItemCategory;
  const listCopper = input.keepRealValue ? Math.max(1, Math.round((item.copper * STANDARD_GP_DOLLARS) / realm.gpDollars)) : item.copper;
  const price = (season: number) => scalePrice(listCopper, { wealth, rarity, priceScale: 1, category, realm: { ...realm, season } });
  const premium = input.blackMarket ? blackMarketPremium({}) : 1;
  const ask = (copper: number) => Math.max(1, Math.round(copper * premium));
  const f = scaleFactors(listCopper, { wealth, rarity, priceScale: 1, category, realm })!;
  const lines: PriceLine[] = [{ label: input.keepRealValue ? "List price, re-priced for your gold piece" : "List price", text: formatCopper(listCopper) }];
  const add = (label: string, rate: number) => { if (Math.abs(rate - 1) > 0.0005) lines.push({ label, text: pct(rate) }); };
  add(`${wealth[0].toUpperCase()}${wealth.slice(1)} shop`, f.wealth);
  add(rarity === "common" ? "Rarity" : `${rarity === "magic" ? "Magic" : rarity[0].toUpperCase() + rarity.slice(1)} item (Scarcity)`, f.rarity);
  add(`Inflation: ${inflationName(realm.inflation)}`, f.inflation);
  add(f.seasonName, f.season);
  add(`Shortage: ${levelName("shortage", realm.shortage)}`, f.shortage);
  add(`War: ${levelName("war", realm.war)}`, f.war);
  add(`Plague: ${levelName("plague", realm.plague)}`, f.plague);
  add(`Roads: ${levelName("roads", realm.roads)}`, f.roads);
  add("Limit on market pressure", f.pressureLimit);
  if (premium !== 1) add("Black market", premium);
  const copper = ask(f.copper);
  return {
    listCopper,
    copper,
    buysCopper: Math.max(0, Math.round(listCopper * BUY_RATE[wealth])),
    lines,
    seasons: SEASON_NAMES.map((name, season) => ({ name, copper: ask(price(season)), current: season === realm.season })),
  };
}

/** "1,500 gp" and, beside it, what that is in money at this value of a gold piece. */
export function priceText(copper: number, gpDollars: number) {
  return { coins: formatCopper(copper), dollars: formatDollars(copper, clampRealm({ gpDollars }).gpDollars) };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** Items whose name matches what was typed: exact, then starts with, then a word starts with, then contains. */
export function searchItems<T extends Pick<PublicItem, "name">>(items: readonly T[], query: string, limit = 12): T[] {
  const q = norm(query);
  if (q.length < 2) return [];
  const ranked: [number, T][] = [];
  for (const item of items) {
    const n = norm(item.name);
    const rank = n === q ? 0 : n.startsWith(q) ? 1 : n.includes(` ${q}`) ? 2 : n.includes(q) ? 3 : q.split(" ").every((w) => n.includes(w)) ? 4 : -1;
    if (rank >= 0) ranked.push([rank, item]);
  }
  return ranked.sort((a, b) => a[0] - b[0] || a[1].name.length - b[1].name.length || a[1].name.localeCompare(b[1].name)).slice(0, limit).map(([, item]) => item);
}

/** "15 gp", or why there is none. */
export function bookPrice(item: Pick<PublicItem, "copper" | "basis">) {
  return item.copper ? formatCopper(item.copper) : item.basis === "priceless" ? "Priceless" : "No listed price";
}
/** "Weapon" or "Wondrous Item · Uncommon". */
export const itemKind = (item: Pick<PublicItem, "group" | "rarity">) =>
  [item.group, item.rarity && item.rarity.replace(/\b\w/g, (c) => c.toUpperCase())].filter(Boolean).join(" \u00b7 ");
