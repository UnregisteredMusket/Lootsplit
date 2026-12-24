/**
 * The map builder's stamp library: what each stamp is called, where it is listed, how big it
 * starts and whether it gives light. Drawing is in stamps.ts (canvas); this file has no DOM.
 * Stamps drawn by Lootsplitter have plain ids; game-icons.net symbols are `gi:<name>`.
 */
import { GAME_ICONS } from "./game-icons.ts";

export type StampCategory = "Nature" | "Furniture" | "Dungeon" | "Light" | "Terrain" | "Settlements" | "Decoration" | "Symbols";
export type StampInfo = {
  id: string;
  name: string;
  category: StampCategory;
  /** Starting size: squares on a battle map, or pixels on a world map (100% size). */
  squares: number;
  worldPx: number;
  /** Light it gives, in feet (bright; dim is double), for the map's lights. */
  light?: number;
  /** Who made it, for the credits line under the library. */
  credit?: "game-icons";
  /** Which map kind lists it first. */
  kind: "battle" | "world" | "both";
};

const drawn: StampInfo[] = [
  // Battle maps, seen from above
  { id: "tree", name: "Tree", category: "Nature", squares: 2, worldPx: 40, kind: "both" },
  { id: "pine", name: "Pine", category: "Nature", squares: 2, worldPx: 36, kind: "both" },
  { id: "bush", name: "Bush", category: "Nature", squares: 1, worldPx: 20, kind: "battle" },
  { id: "rock", name: "Rock", category: "Nature", squares: 1, worldPx: 20, kind: "battle" },
  { id: "boulder", name: "Boulder", category: "Nature", squares: 2, worldPx: 30, kind: "battle" },
  { id: "stump", name: "Stump", category: "Nature", squares: 1, worldPx: 16, kind: "battle" },
  { id: "log", name: "Fallen log", category: "Nature", squares: 2, worldPx: 30, kind: "battle" },
  { id: "mushrooms", name: "Mushrooms", category: "Nature", squares: 1, worldPx: 16, kind: "battle" },
  { id: "table", name: "Table", category: "Furniture", squares: 2, worldPx: 30, kind: "battle" },
  { id: "round-table", name: "Round table", category: "Furniture", squares: 2, worldPx: 30, kind: "battle" },
  { id: "chair", name: "Chair", category: "Furniture", squares: 1, worldPx: 14, kind: "battle" },
  { id: "bed", name: "Bed", category: "Furniture", squares: 2, worldPx: 30, kind: "battle" },
  { id: "chest", name: "Chest", category: "Furniture", squares: 1, worldPx: 16, kind: "battle" },
  { id: "barrel", name: "Barrel", category: "Furniture", squares: 1, worldPx: 16, kind: "battle" },
  { id: "crate", name: "Crate", category: "Furniture", squares: 1, worldPx: 16, kind: "battle" },
  { id: "bookshelf", name: "Bookshelf", category: "Furniture", squares: 2, worldPx: 30, kind: "battle" },
  { id: "rug", name: "Rug", category: "Furniture", squares: 3, worldPx: 40, kind: "battle" },
  { id: "stairs", name: "Stairs", category: "Dungeon", squares: 2, worldPx: 30, kind: "battle" },
  { id: "column", name: "Column", category: "Dungeon", squares: 1, worldPx: 16, kind: "battle" },
  { id: "statue", name: "Statue", category: "Dungeon", squares: 1, worldPx: 20, kind: "battle" },
  { id: "altar", name: "Altar", category: "Dungeon", squares: 2, worldPx: 30, kind: "battle" },
  { id: "well", name: "Well", category: "Dungeon", squares: 2, worldPx: 24, kind: "battle" },
  { id: "rubble", name: "Rubble", category: "Dungeon", squares: 1, worldPx: 20, kind: "battle" },
  { id: "bones", name: "Bones", category: "Dungeon", squares: 1, worldPx: 16, kind: "battle" },
  { id: "pit", name: "Pit", category: "Dungeon", squares: 2, worldPx: 24, kind: "battle" },
  { id: "torch", name: "Torch", category: "Light", squares: 1, worldPx: 14, light: 20, kind: "battle" },
  { id: "campfire", name: "Campfire", category: "Light", squares: 1, worldPx: 18, light: 20, kind: "both" },
  { id: "brazier", name: "Brazier", category: "Light", squares: 1, worldPx: 16, light: 15, kind: "battle" },
  { id: "candles", name: "Candles", category: "Light", squares: 1, worldPx: 12, light: 5, kind: "battle" },
  // World and region maps, drawn side-on like a hand-drawn atlas
  { id: "mountain", name: "Mountain", category: "Terrain", squares: 3, worldPx: 120, kind: "world" },
  { id: "mountains", name: "Mountain range", category: "Terrain", squares: 4, worldPx: 240, kind: "world" },
  { id: "hill", name: "Hill", category: "Terrain", squares: 2, worldPx: 80, kind: "world" },
  { id: "volcano", name: "Volcano", category: "Terrain", squares: 3, worldPx: 130, kind: "world" },
  { id: "forest", name: "Forest", category: "Terrain", squares: 4, worldPx: 200, kind: "world" },
  { id: "palms", name: "Palms", category: "Terrain", squares: 2, worldPx: 90, kind: "world" },
  { id: "reeds", name: "Marsh reeds", category: "Terrain", squares: 1, worldPx: 60, kind: "world" },
  { id: "village", name: "Village", category: "Settlements", squares: 2, worldPx: 80, kind: "world" },
  { id: "town", name: "Town", category: "Settlements", squares: 2, worldPx: 100, kind: "world" },
  { id: "city", name: "City", category: "Settlements", squares: 3, worldPx: 130, kind: "world" },
  { id: "castle", name: "Castle", category: "Settlements", squares: 3, worldPx: 120, kind: "world" },
  { id: "tower", name: "Tower", category: "Settlements", squares: 2, worldPx: 80, kind: "world" },
  { id: "ruins", name: "Ruins", category: "Settlements", squares: 2, worldPx: 90, kind: "world" },
  { id: "port", name: "Port", category: "Settlements", squares: 2, worldPx: 100, kind: "world" },
  { id: "cave", name: "Cave", category: "Settlements", squares: 2, worldPx: 80, kind: "world" },
  { id: "compass", name: "Compass rose", category: "Decoration", squares: 4, worldPx: 260, kind: "world" },
  { id: "ship", name: "Ship", category: "Decoration", squares: 2, worldPx: 100, kind: "world" },
  { id: "sea-serpent", name: "Sea serpent", category: "Decoration", squares: 3, worldPx: 160, kind: "world" },
];

const iconNames: Record<string, string> = {};
for (const name of Object.keys(GAME_ICONS))
  iconNames[name] = name
    .split("-")
    .map((w, i) => (i ? w : w[0].toUpperCase() + w.slice(1)))
    .join(" ");

export const STAMPS: readonly StampInfo[] = [
  ...drawn,
  ...Object.keys(GAME_ICONS).map(
    (name): StampInfo => ({ id: `gi:${name}`, name: iconNames[name], category: "Symbols", squares: 1, worldPx: 70, credit: "game-icons", kind: "both", ...(name === "torch" || name === "primitive-torch" || name === "campfire" ? { light: 20 } : {}) }),
  ),
];
const byId = new Map(STAMPS.map((s) => [s.id, s]));
export const stampInfo = (id: string) => byId.get(id);
export const STAMP_CATEGORIES: readonly StampCategory[] = ["Nature", "Furniture", "Dungeon", "Light", "Terrain", "Settlements", "Decoration", "Symbols"];
