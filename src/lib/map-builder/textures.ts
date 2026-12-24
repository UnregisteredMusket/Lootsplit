/**
 * Map builder textures, drawn by Lootsplitter (no outside art): seeded, seamless 256 px tiles in
 * the manner of hand-painted battle maps and atlas maps. Browser only (canvas).
 */
import type { TextureId } from "./document";

export const TILE = 256;

export function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Periodic value noise on the tile, 0–1, `cells` across (wraps at the edges). */
function noise(r: () => number, cells: number) {
  const g = Array.from({ length: cells * cells }, () => r());
  const at = (x: number, y: number) => g[((y % cells) + cells) % cells * cells + (((x % cells) + cells) % cells)];
  return (u: number, v: number) => {
    const x = (u / TILE) * cells,
      y = (v / TILE) * cells,
      x0 = Math.floor(x),
      y0 = Math.floor(y),
      fx = x - x0,
      fy = y - y0,
      sx = fx * fx * (3 - 2 * fx),
      sy = fy * fy * (3 - 2 * fy);
    const a = at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx,
      b = at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx;
    return a * (1 - sy) + b * sy;
  };
}

type RGB = [number, number, number];
const BASE: Record<TextureId, { colour: RGB; vary: number }> = {
  "stone-floor": { colour: [128, 124, 118], vary: 26 },
  flagstones: { colour: [139, 131, 118], vary: 22 },
  cobbles: { colour: [118, 112, 104], vary: 24 },
  "wood-planks": { colour: [133, 93, 58], vary: 20 },
  dirt: { colour: [122, 92, 62], vary: 26 },
  grass: { colour: [86, 122, 58], vary: 28 },
  sand: { colour: [214, 190, 140], vary: 18 },
  water: { colour: [62, 118, 150], vary: 18 },
  "deep-water": { colour: [30, 66, 104], vary: 14 },
  lava: { colour: [180, 58, 20], vary: 50 },
  snow: { colour: [228, 234, 240], vary: 12 },
  "cave-rock": { colour: [52, 47, 44], vary: 18 },
  marble: { colour: [222, 218, 210], vary: 10 },
  carpet: { colour: [128, 34, 40], vary: 10 },
  ocean: { colour: [104, 150, 176], vary: 14 },
  parchment: { colour: [226, 208, 168], vary: 14 },
  grassland: { colour: [176, 190, 120], vary: 16 },
  "forest-floor": { colour: [112, 140, 86], vary: 18 },
  desert: { colour: [222, 196, 138], vary: 14 },
  tundra: { colour: [206, 210, 200], vary: 12 },
  swamp: { colour: [118, 128, 86], vary: 18 },
  highland: { colour: [170, 156, 120], vary: 16 },
};
export const TEXTURE_NAMES: Record<TextureId, string> = {
  "stone-floor": "Stone floor",
  flagstones: "Flagstones",
  cobbles: "Cobbles",
  "wood-planks": "Wooden planks",
  dirt: "Dirt",
  grass: "Grass",
  sand: "Sand",
  water: "Water",
  "deep-water": "Deep water",
  lava: "Lava",
  snow: "Snow",
  "cave-rock": "Cave rock",
  marble: "Marble",
  carpet: "Carpet",
  ocean: "Ocean",
  parchment: "Parchment",
  grassland: "Grassland",
  "forest-floor": "Woodland",
  desert: "Desert",
  tundra: "Tundra",
  swamp: "Swamp",
  highland: "Highland",
};
export const BATTLE_TEXTURES: TextureId[] = ["stone-floor", "flagstones", "cobbles", "wood-planks", "marble", "carpet", "dirt", "grass", "sand", "snow", "water", "deep-water", "lava", "cave-rock"];
export const WORLD_TEXTURES: TextureId[] = ["ocean", "parchment", "grassland", "forest-floor", "highland", "desert", "tundra", "swamp", "snow", "sand", "water", "lava"];

export const rgb = (c: RGB, a = 1) => `rgba(${c[0] | 0}, ${c[1] | 0}, ${c[2] | 0}, ${a})`;
export const textureColour = (t: TextureId) => BASE[t].colour;

const cache = new Map<string, HTMLCanvasElement>();
/** The seamless tile for a texture (cached per seed). */
export function textureTile(t: TextureId, seed: number): HTMLCanvasElement {
  const key = `${t}:${seed}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = TILE;
  const g = canvas.getContext("2d")!,
    r = rng(seed ^ hash(t)),
    { colour, vary } = BASE[t],
    coarse = noise(r, 4),
    fine = noise(r, 16),
    image = g.createImageData(TILE, TILE);
  for (let y = 0; y < TILE; y++)
    for (let x = 0; x < TILE; x++) {
      const n = (coarse(x, y) - 0.5) * 0.7 + (fine(x, y) - 0.5) * 0.5 + (r() - 0.5) * 0.25,
        i = (y * TILE + x) * 4;
      image.data[i] = colour[0] + n * vary;
      image.data[i + 1] = colour[1] + n * vary;
      image.data[i + 2] = colour[2] + n * vary;
      image.data[i + 3] = 255;
    }
  g.putImageData(image, 0, 0);
  detail(g, t, r, colour);
  cache.set(key, canvas);
  return canvas;
}

/** Draws `f` at (x, y) and at its wrapped copies, so details cross the tile's edges seamlessly. */
function wrap(f: (x: number, y: number) => void, x: number, y: number, reach: number) {
  for (const dx of [0, -TILE, TILE])
    for (const dy of [0, -TILE, TILE]) {
      const px = x + dx,
        py = y + dy;
      if (px > -reach && px < TILE + reach && py > -reach && py < TILE + reach) f(px, py);
    }
}

function detail(g: CanvasRenderingContext2D, t: TextureId, r: () => number, c: RGB) {
  const dark = (a: number) => rgb([c[0] * 0.55, c[1] * 0.55, c[2] * 0.55], a),
    light = (a: number) => rgb([Math.min(255, c[0] * 1.25 + 20), Math.min(255, c[1] * 1.25 + 20), Math.min(255, c[2] * 1.25 + 20)], a);
  g.lineCap = "round";
  if (t === "flagstones") {
    // Rows of slabs of differing lengths, each row shifted, joints dark: laid paving.
    const rows = 4,
      h = TILE / rows;
    g.strokeStyle = dark(0.8);
    g.lineWidth = 3;
    for (let row = 0; row < rows; row++) {
      const widths: number[] = [];
      let left = TILE;
      while (left > 0) {
        const w = Math.min(left, left < 70 ? left : 40 + Math.floor(r() * 50));
        widths.push(w);
        left -= w;
      }
      let x = r() * TILE;
      for (const w of widths) {
        const y = row * h,
          inset = 1.5;
        wrap(
          (px, py) => {
            g.fillStyle = r() < 0.5 ? light(0.12) : dark(0.1);
            g.beginPath();
            g.roundRect(px + inset, py + inset, w - inset * 2, h - inset * 2, 3);
            g.fill();
            g.stroke();
          },
          x,
          y,
          TILE,
        );
        x += w;
      }
    }
  } else if (t === "stone-floor") {
    // Irregular slabs: a jittered grid of quads with dark joints.
    const n = 2,
      step = TILE / n,
      j = (i: number, k: number) => {
        const s = rng(((i + n) % n) * 97 + ((k + n) % n) * 13 + 5);
        return [(s() - 0.5) * step * 0.25, (s() - 0.5) * step * 0.25];
      };
    g.strokeStyle = dark(0.75);
    g.lineWidth = 2;
    for (let i = -1; i <= n; i++)
      for (let k = -1; k <= n; k++) {
        const p = (a: number, b: number) => {
          const [dx, dy] = j(a, b);
          return [a * step + dx, b * step + dy];
        };
        const [x0, y0] = p(i, k),
          [x1, y1] = p(i + 1, k),
          [x2, y2] = p(i + 1, k + 1),
          [x3, y3] = p(i, k + 1);
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x1, y1);
        g.lineTo(x2, y2);
        g.lineTo(x3, y3);
        g.closePath();
        g.fillStyle = r() < 0.5 ? light(0.08) : dark(0.08);
        g.fill();
        g.stroke();
      }
  } else if (t === "cobbles") {
    for (let i = 0; i < 70; i++) {
      const x = r() * TILE,
        y = r() * TILE,
        rad = 9 + r() * 8;
      wrap(
        (px, py) => {
          g.beginPath();
          g.ellipse(px, py, rad, rad * (0.7 + r() * 0.3), r() * Math.PI, 0, Math.PI * 2);
          g.fillStyle = r() < 0.5 ? light(0.18) : dark(0.12);
          g.fill();
          g.strokeStyle = dark(0.6);
          g.lineWidth = 2;
          g.stroke();
        },
        x,
        y,
        20,
      );
    }
  } else if (t === "wood-planks") {
    const n = 6,
      h = TILE / n;
    for (let i = 0; i < n; i++) {
      g.fillStyle = i % 2 ? light(0.08) : dark(0.08);
      g.fillRect(0, i * h, TILE, h);
      g.strokeStyle = dark(0.7);
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(0, i * h);
      g.lineTo(TILE, i * h);
      const cut = r() * TILE;
      g.moveTo(cut, i * h);
      g.lineTo(cut, (i + 1) * h);
      g.stroke();
      g.strokeStyle = dark(0.18);
      g.lineWidth = 1;
      for (let k = 0; k < 3; k++) {
        const y = i * h + 6 + r() * (h - 12);
        g.beginPath();
        g.moveTo(0, y);
        g.bezierCurveTo(TILE / 3, y + (r() - 0.5) * 4, (TILE * 2) / 3, y + (r() - 0.5) * 4, TILE, y);
        g.stroke();
      }
    }
  } else if (t === "grass" || t === "grassland" || t === "forest-floor" || t === "swamp") {
    const blades = t === "grass" ? 900 : 300;
    for (let i = 0; i < blades; i++) {
      const x = r() * TILE,
        y = r() * TILE,
        len = (t === "grass" ? 5 : 3) + r() * 5,
        a = -Math.PI / 2 + (r() - 0.5) * 0.9;
      g.strokeStyle = r() < 0.5 ? dark(0.35) : light(0.35);
      g.lineWidth = 1.2;
      wrap(
        (px, py) => {
          g.beginPath();
          g.moveTo(px, py);
          g.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len);
          g.stroke();
        },
        x,
        y,
        12,
      );
    }
    if (t === "swamp")
      for (let i = 0; i < 10; i++) {
        const x = r() * TILE,
          y = r() * TILE;
        wrap(
          (px, py) => {
            g.fillStyle = rgb([70, 96, 84], 0.45);
            g.beginPath();
            g.ellipse(px, py, 10 + r() * 14, 5 + r() * 6, 0, 0, Math.PI * 2);
            g.fill();
          },
          x,
          y,
          30,
        );
      }
  } else if (t === "dirt" || t === "sand" || t === "desert" || t === "highland" || t === "tundra") {
    for (let i = 0; i < 260; i++) {
      g.fillStyle = r() < 0.5 ? dark(0.3) : light(0.3);
      const x = r() * TILE,
        y = r() * TILE,
        s = 0.8 + r() * (t === "dirt" ? 2.4 : 1.2);
      g.fillRect(x, y, s, s);
    }
    if (t === "sand" || t === "desert") {
      g.strokeStyle = light(0.25);
      g.lineWidth = 1.5;
      for (let k = 0; k < 6; k++) {
        const y = r() * TILE;
        g.beginPath();
        for (let x = 0; x <= TILE; x += 8) g.lineTo(x, y + Math.sin((x / TILE) * Math.PI * 4 + k) * 4);
        g.stroke();
      }
    }
  } else if (t === "water" || t === "deep-water" || t === "ocean") {
    g.strokeStyle = light(t === "ocean" ? 0.22 : 0.3);
    g.lineWidth = 1.5;
    for (let k = 0; k < (t === "ocean" ? 10 : 18); k++) {
      const x = r() * TILE,
        y = r() * TILE,
        w = 14 + r() * 22;
      wrap(
        (px, py) => {
          g.beginPath();
          g.moveTo(px - w / 2, py);
          g.quadraticCurveTo(px - w / 4, py - 4, px, py);
          g.quadraticCurveTo(px + w / 4, py + 4, px + w / 2, py);
          g.stroke();
        },
        x,
        y,
        30,
      );
    }
  } else if (t === "lava") {
    g.strokeStyle = rgb([255, 214, 90], 0.85);
    g.shadowColor = rgb([255, 160, 40], 1);
    g.shadowBlur = 8;
    g.lineWidth = 2.5;
    for (let k = 0; k < 14; k++) {
      let x = r() * TILE,
        y = r() * TILE;
      g.beginPath();
      g.moveTo(x, y);
      for (let s = 0; s < 5; s++) {
        x += (r() - 0.5) * 40;
        y += (r() - 0.5) * 40;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    g.shadowBlur = 0;
  } else if (t === "snow") {
    for (let i = 0; i < 120; i++) {
      g.fillStyle = rgb([255, 255, 255], 0.6);
      g.fillRect(r() * TILE, r() * TILE, 1.5, 1.5);
    }
  } else if (t === "cave-rock") {
    g.strokeStyle = dark(0.6);
    g.lineWidth = 1.5;
    for (let k = 0; k < 16; k++) {
      let x = r() * TILE,
        y = r() * TILE;
      g.beginPath();
      g.moveTo(x, y);
      for (let s = 0; s < 3; s++) {
        x += (r() - 0.5) * 30;
        y += (r() - 0.5) * 30;
        g.lineTo(x, y);
      }
      g.stroke();
    }
  } else if (t === "marble") {
    g.strokeStyle = rgb([150, 146, 140], 0.35);
    g.lineWidth = 1.2;
    for (let k = 0; k < 8; k++) {
      let x = r() * TILE,
        y = r() * TILE;
      g.beginPath();
      g.moveTo(x, y);
      for (let s = 0; s < 6; s++) {
        x += (r() - 0.3) * 30;
        y += (r() - 0.5) * 20;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    g.strokeStyle = rgb([120, 116, 110], 0.5);
    g.lineWidth = 2;
    g.strokeRect(1, 1, TILE / 2 - 2, TILE / 2 - 2);
    g.strokeRect(TILE / 2 + 1, TILE / 2 + 1, TILE / 2 - 2, TILE / 2 - 2);
  } else if (t === "carpet") {
    g.strokeStyle = rgb([214, 170, 80], 0.55);
    g.lineWidth = 3;
    for (let k = 0; k < 4; k++) {
      const s = 16 + k * 26;
      g.strokeRect(TILE / 2 - s, TILE / 2 - s, s * 2, s * 2);
    }
  } else if (t === "parchment") {
    for (let i = 0; i < 40; i++) {
      g.fillStyle = rgb([150, 120, 80], 0.04);
      g.beginPath();
      g.arc(r() * TILE, r() * TILE, 10 + r() * 30, 0, Math.PI * 2);
      g.fill();
    }
  }
}
