/**
 * Table camera (owner prototype): turns the occupied squares of a table picture into proposed
 * token moves. Nothing here sends anything; the DM approves each proposal first.
 */
import type { Cell } from "./occupancy";

export type CameraToken = {
  id: string;
  label: string;
  /** Map square of the token's top-left square (its only square for Small and Medium). */
  column: number;
  row: number;
  /** Squares per side; 1 for Small and Medium. */
  size: number;
};
/** Where the sheet sits on the map: its top-left square and its size in squares. */
export type SheetArea = { column: number; row: number; columns: number; rows: number };
export type ProposedMove = { tokenId: string; label: string; from: Cell; to: Cell; distance: number };
export type Proposal = {
  /** Tokens whose square is still occupied. */
  unchanged: string[];
  moves: ProposedMove[];
  /** Occupied map squares no token accounts for: new minis to assign. */
  unassigned: Cell[];
  /** Tokens whose square emptied with nowhere to go: picked up, or off the table. */
  missing: string[];
  /** Tokens wider than one square, left for the DM to move by hand in this prototype. */
  skipped: string[];
};

const key = (c: Cell) => `${c.column},${c.row}`;
const inside = (a: SheetArea, c: Cell) =>
  c.column >= a.column && c.row >= a.row && c.column < a.column + a.columns && c.row < a.row + a.rows;
const distance = (a: Cell, b: Cell) => Math.hypot(a.column - b.column, a.row - b.row);

/** The DM's own say on a picture (owner, 2026-12-24: select the square and assign the token). */
export type CameraOverrides = {
  /** A token the DM said is on this square: it moves there, whatever the matching thinks. */
  fixed?: ReadonlyArray<{ tokenId: string; cell: Cell }>;
  /** Squares the DM said hold nothing (a shadow, a cup): never read as a mini. */
  ignore?: readonly Cell[];
};

/**
 * `occupied` are map squares (sheet squares already shifted by the sheet's position).
 * `prefer` lists token ids matched first, such as the creature whose turn it is.
 */
export function proposeMoves(
  tokens: readonly CameraToken[],
  occupied: readonly Cell[],
  area: SheetArea,
  prefer: readonly string[] = [],
  { fixed = [], ignore = [] }: CameraOverrides = {},
): Proposal {
  const ignored = new Set(ignore.map(key)),
    filled = new Set(occupied.filter((c) => inside(area, c) && !ignored.has(key(c))).map(key)),
    claimed = new Set<string>(),
    result: Proposal = { unchanged: [], moves: [], unassigned: [], missing: [], skipped: [] },
    vacated: CameraToken[] = [],
    fixedIds = new Set<string>();
  // The DM's assignments first: their squares count as filled and taken.
  for (const f of fixed) {
    const token = tokens.find((t) => t.id === f.tokenId);
    if (!token || fixedIds.has(token.id) || claimed.has(key(f.cell))) continue;
    fixedIds.add(token.id);
    claimed.add(key(f.cell));
    filled.add(key(f.cell));
    if (token.column === f.cell.column && token.row === f.cell.row) result.unchanged.push(token.id);
    else
      result.moves.push({ tokenId: token.id, label: token.label, from: { column: token.column, row: token.row }, to: f.cell, distance: distance(token, f.cell) });
  }
  for (const token of tokens) {
    if (fixedIds.has(token.id)) continue;
    if (!inside(area, token)) continue;
    if (token.size > 1) {
      result.skipped.push(token.id);
      // Its squares are taken by the mini already there, so they aren't offered as new minis.
      for (let dx = 0; dx < token.size; dx++)
        for (let dy = 0; dy < token.size; dy++) claimed.add(key({ column: token.column + dx, row: token.row + dy }));
      continue;
    }
    if (filled.has(key(token))) {
      result.unchanged.push(token.id);
      claimed.add(key(token));
    } else vacated.push(token);
  }
  // Two tokens on one square: the second one is treated as moved.
  const fresh = [...filled].filter((k) => !claimed.has(k)).map((k) => {
    const [column, row] = k.split(",").map(Number);
    return { column, row };
  });
  vacated.sort((a, b) => Number(prefer.includes(b.id)) - Number(prefer.includes(a.id)));
  const open = [...fresh];
  // Preferred tokens pick first; the rest pair by the shortest move overall.
  for (const token of vacated.filter((t) => prefer.includes(t.id))) {
    const best = open.sort((a, b) => distance(token, a) - distance(token, b))[0];
    if (!best) break;
    open.splice(open.indexOf(best), 1);
    result.moves.push({ tokenId: token.id, label: token.label, from: { column: token.column, row: token.row }, to: best, distance: distance(token, best) });
  }
  const rest = vacated.filter((t) => !prefer.includes(t.id)),
    pairs = rest.flatMap((t) => open.map((c) => ({ t, c, d: distance(t, c) }))).sort((a, b) => a.d - b.d),
    usedTokens = new Set<string>(),
    usedCells = new Set<string>();
  for (const { t, c, d } of pairs) {
    if (usedTokens.has(t.id) || usedCells.has(key(c))) continue;
    usedTokens.add(t.id);
    usedCells.add(key(c));
    result.moves.push({ tokenId: t.id, label: t.label, from: { column: t.column, row: t.row }, to: c, distance: d });
  }
  result.unassigned = open.filter((c) => !usedCells.has(key(c)));
  result.missing = rest.filter((t) => !usedTokens.has(t.id)).map((t) => t.id);
  return result;
}
