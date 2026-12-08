/**
 * Generator settings (owner, 2026-12-08: "If I add a custom item it should be usable in the
 * generator with a checkbox. Yes the campaign should be editable by name list and shop types.").
 *
 * Everything here lives in the campaign's own database on the DM's device, next to the catalog and
 * saved names, and travels in its backups:
 * - a catalog item joins generators unless its "Use in generators" box is cleared
 *   (`CatalogItem.generator === false`);
 * - saved names may belong to a named list (`Lexeme.list`), and a generator can draw from one list;
 * - custom shop types (meta row `shopTypes`) choose which catalog categories and items a generated
 *   shop draws from, and which name lists name it and its keeper.
 * Generators propose drafts the DM accepts; nothing here changes the campaign by itself.
 */
import { z } from "zod";
import type { CatalogItem, ItemCategory, Lexeme, ShopCategory } from "./types.ts";

export const ITEM_CATEGORIES = [
  "provisions",
  "smith",
  "cloth",
  "apothecary",
  "inn",
  "general",
  "curios",
  "stable",
  "scribe",
  "jewels",
] as const satisfies readonly ItemCategory[];

const text = (max: number) => z.string().trim().min(1).max(max);
export const NAME_LIST_MAX = 60;
export const nameListSchema = text(NAME_LIST_MAX);

export const shopTypeSchema = z
  .object({
    id: z.string().min(1).max(80),
    name: text(80),
    /** Catalog categories it draws from; empty means only `itemIds`. */
    categories: z.array(z.enum(ITEM_CATEGORIES)).max(ITEM_CATEGORIES.length),
    /** Catalog items it always may stock, whatever their category. */
    itemIds: z.array(z.string().min(1).max(80)).max(2000),
    /** Saved-name lists for its shop names and keepers; absent uses all saved names. */
    shopNameList: nameListSchema.optional(),
    keeperNameList: nameListSchema.optional(),
  })
  .strict();
export type ShopType = z.infer<typeof shopTypeSchema>;
export const MAX_SHOP_TYPES = 100;

/** Reads stored shop types; anything unreadable is dropped, never thrown at the DM. */
export function readShopTypes(value: unknown): ShopType[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const rows: ShopType[] = [];
  for (const row of value.slice(0, MAX_SHOP_TYPES)) {
    const parsed = shopTypeSchema.safeParse(row);
    if (!parsed.success || seen.has(parsed.data.id)) continue;
    seen.add(parsed.data.id);
    rows.push({ ...parsed.data, categories: [...new Set(parsed.data.categories)], itemIds: [...new Set(parsed.data.itemIds)] });
  }
  return rows;
}

/** Validates a full set before saving: unique IDs and names, within limits. */
export function validateShopTypes(rows: ShopType[]): ShopType[] {
  if (rows.length > MAX_SHOP_TYPES) throw Error(`Keep at most ${MAX_SHOP_TYPES} shop types.`);
  const parsed = rows.map((row) => {
    const result = shopTypeSchema.safeParse(row);
    if (!result.success) throw Error(`Check the shop type "${String(row?.name ?? "")}": it needs a name.`);
    if (!result.data.categories.length && !result.data.itemIds.length)
      throw Error(`Choose at least one category or item for "${result.data.name}".`);
    return result.data;
  });
  const names = new Set(parsed.map((row) => row.name.toLocaleLowerCase()));
  if (names.size !== parsed.length) throw Error("Each shop type needs its own name.");
  if (new Set(parsed.map((row) => row.id)).size !== parsed.length) throw Error("Shop type IDs repeat.");
  return parsed;
}

/** Whether generators may use a catalog item (custom items included, unless unticked). */
export const usableInGenerators = (item: Pick<CatalogItem, "generator">) => item.generator !== false;

/** The catalog items a shop type may stock. */
export function shopTypeAllows(type: ShopType, item: CatalogItem): boolean {
  return usableInGenerators(item) && (type.categories.includes(item.category) || type.itemIds.includes(item.id));
}

/** The category a generated shop records: its only category, otherwise a mixed market. */
export function shopTypeCategory(type: ShopType): ShopCategory {
  return type.categories.length === 1 && !type.itemIds.length ? type.categories[0]! : "mixed";
}

/** The named lists in use, sorted. */
export function nameListsOf(lexicon: Lexeme[]): string[] {
  return [...new Set(lexicon.map((row) => row.list).filter((list): list is string => !!list))].sort((a, b) =>
    a.localeCompare(b),
  );
}

/**
 * The saved names a generator draws from: one list when chosen (falling back to every saved name
 * when that list has none of this kind), otherwise every saved name.
 */
export function namesFrom(lexicon: Lexeme[], kind: Lexeme["kind"], list?: string): Lexeme[] {
  const ofKind = lexicon.filter((row) => row.kind === kind);
  if (!list) return ofKind;
  const listed = ofKind.filter((row) => row.list === list);
  return listed.length ? listed : ofKind;
}

/** A name for a generator: from the chosen list every time, otherwise as before (60 % saved). */
export function generatedName(
  lexicon: Lexeme[],
  kind: Lexeme["kind"],
  list: string | undefined,
  fallback: (rng: () => number) => string,
  rng: () => number,
): string {
  const pool = namesFrom(lexicon, kind, list);
  const fromList = !!list && pool.some((row) => row.list === list);
  if (pool.length && (fromList || rng() < 0.6)) return pool[Math.floor(rng() * pool.length)]!.name;
  return fallback(rng);
}
