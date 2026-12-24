/**
 * Table camera (owner prototype): which squares of a straightened table picture hold a mini.
 * Only the middle of each square is read, so hand-drawn grid lines don't count. With an
 * "empty sheet" picture to compare against, a square is occupied when it changed; without one,
 * when its middle is no longer plain paper.
 */
import type { Pixels } from "./homography";

export type Cell = { column: number; row: number };
export type CellScore = Cell & { score: number; occupied: boolean };

/** Share of each side left out around a square's middle (keeps drawn lines out of the reading). */
export const INSET = 0.22;

const luminance = (d: Uint8ClampedArray, i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
const saturation = (d: Uint8ClampedArray, i: number) => {
  const max = Math.max(d[i], d[i + 1], d[i + 2]),
    min = Math.min(d[i], d[i + 1], d[i + 2]);
  return max ? (max - min) / max : 0;
};
function median(values: number[]) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b),
    mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
/** Every pixel index (RGBA offset) in the middle of one square. */
function* middle(p: Pixels, cell: number, column: number, row: number) {
  const inset = Math.round(cell * INSET);
  for (let y = row * cell + inset; y < (row + 1) * cell - inset; y++)
    for (let x = column * cell + inset; x < (column + 1) * cell - inset; x++) yield (y * p.width + x) * 4;
}
/** The picture's paper brightness: the median brightness over every square's middle. */
function paperLevel(p: Pixels, cell: number, columns: number, rows: number) {
  const samples: number[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < columns; c++) {
      let n = 0;
      for (const i of middle(p, cell, c, r)) if (n++ % 7 === 0) samples.push(luminance(p.data, i));
    }
  return median(samples) || 255;
}

export type OccupancyOptions = {
  columns: number;
  rows: number;
  /** Pixels per square in the straightened pictures. */
  cell: number;
  /** The same sheet with nothing on it, straightened with the same corners. */
  empty?: Pixels;
  /** 0–1: higher finds fainter minis but mistakes more shadows and smudges. */
  sensitivity?: number;
};

/**
 * Scores every square from 0 (looks like paper / unchanged) upwards and marks the occupied ones.
 * Brightness is evened out first, so a lamp turned on between pictures doesn't fill the board.
 */
export function occupancy(current: Pixels, options: OccupancyOptions): CellScore[] {
  const { columns, rows, cell, empty } = options,
    sensitivity = Math.min(Math.max(options.sensitivity ?? 0.5, 0), 1),
    paper = paperLevel(current, cell, columns, rows),
    emptyPaper = empty ? paperLevel(empty, cell, columns, rows) : 0,
    scores: CellScore[] = [];
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      let total = 0,
        n = 0;
      for (const i of middle(current, cell, column, row)) {
        const l = luminance(current.data, i) / paper;
        if (empty) {
          const e = luminance(empty.data, i) / emptyPaper;
          total += Math.min(Math.abs(l - e) * 2 + Math.abs(saturation(current.data, i) - saturation(empty.data, i)), 1);
        } else total += l < 0.72 || saturation(current.data, i) > 0.3 ? 1 : 0;
        n++;
      }
      scores.push({ column, row, score: n ? total / n : 0, occupied: false });
    }
  // A square counts when its score clears both a fixed floor and the board's usual noise.
  const noise = median(scores.map((s) => s.score)),
    floor = empty ? 0.2 - sensitivity * 0.14 : 0.35 - sensitivity * 0.25;
  for (const s of scores) s.occupied = s.score > Math.max(floor, noise * 3);
  return scores;
}
