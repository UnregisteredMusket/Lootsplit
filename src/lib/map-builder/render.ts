/**
 * Draws a map build (canvas). The same drawing makes the editor's view and the picture saved to
 * the map, so what the DM sees is what players get, except that the editor (`editor: true`) also
 * marks secret doors and windows, which the saved picture draws as plain wall.
 */
import { layerOf, type BuildItem, type Layer, type MapBuild, type TextureId } from "./document";
import { stampInfo } from "./stamp-catalog";
import { drawStamp } from "./stamps";
import { TILE, hash, rgb, rng, textureTile, textureColour } from "./textures";

type G = CanvasRenderingContext2D;
export type RenderOptions = {
  /** Output pixels per build pixel. */
  scale: number;
  editor?: boolean;
  /** Layers to leave out (the editor's eye toggles). */
  hidden?: ReadonlySet<Layer>;
};

/** Build pixels a texture tile covers: about two squares on a battle map. */
export const tileSpan = (build: MapBuild) => (build.kind === "battle" && build.cell ? build.cell * 2 : 220);
/** A stamp's size in build pixels at 100%. */
export function stampPixels(build: MapBuild, id: string) {
  const info = stampInfo(id);
  return build.kind === "battle" ? (info?.squares ?? 1) * (build.cell ?? 70) : (info?.worldPx ?? 40);
}

function pattern(g: G, build: MapBuild, tex: TextureId, scale: number) {
  const p = g.createPattern(textureTile(tex, build.seed), "repeat")!;
  const k = (tileSpan(build) / TILE) * scale;
  p.setTransform(new DOMMatrix().scale(k, k));
  return p;
}

/** A polygon's outline, frayed by `rough` (coastlines, cave walls), deterministic per item. */
function outlinePath(g: G, pts: readonly number[], rough: number, seed: number, scale: number) {
  g.beginPath();
  const n = pts.length / 2;
  if (!rough) {
    for (let i = 0; i < n; i++) (i ? g.lineTo : g.moveTo).call(g, pts[i * 2] * scale, pts[i * 2 + 1] * scale);
    g.closePath();
    return;
  }
  const r = rng(seed),
    amp = rough * 5,
    step = 10;
  let first = true;
  for (let i = 0; i < n; i++) {
    const ax = pts[i * 2],
      ay = pts[i * 2 + 1],
      bx = pts[((i + 1) % n) * 2],
      by = pts[((i + 1) % n) * 2 + 1],
      len = Math.hypot(bx - ax, by - ay),
      parts = Math.max(1, Math.round(len / step)),
      nx = -(by - ay) / (len || 1),
      ny = (bx - ax) / (len || 1);
    let wobble = 0;
    for (let k = 0; k < parts; k++) {
      const t = k / parts;
      wobble = wobble * 0.6 + (r() - 0.5) * amp;
      const x = (ax + (bx - ax) * t + nx * wobble) * scale,
        y = (ay + (by - ay) * t + ny * wobble) * scale;
      if (first) {
        g.moveTo(x, y);
        first = false;
      } else g.lineTo(x, y);
    }
  }
  g.closePath();
}
function strokePath(g: G, pts: readonly number[], scale: number, smooth = true) {
  g.beginPath();
  g.moveTo(pts[0] * scale, pts[1] * scale);
  if (pts.length === 2) {
    g.lineTo(pts[0] * scale + 0.01, pts[1] * scale);
    return;
  }
  if (!smooth || pts.length < 6) {
    for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i] * scale, pts[i + 1] * scale);
    return;
  }
  // Midpoint quadratic smoothing: hand-drawn rivers and roads without corners.
  for (let i = 2; i < pts.length - 2; i += 2) {
    const mx = ((pts[i] + pts[i + 2]) / 2) * scale,
      my = ((pts[i + 1] + pts[i + 3]) / 2) * scale;
    g.quadraticCurveTo(pts[i] * scale, pts[i + 1] * scale, mx, my);
  }
  g.lineTo(pts[pts.length - 2] * scale, pts[pts.length - 1] * scale);
}
const WATERY = new Set<TextureId>(["ocean", "water", "deep-water"]);

function drawGround(g: G, build: MapBuild, items: BuildItem[], scale: number) {
  for (const item of items) {
    const seed = build.seed ^ hash(item.id);
    if (item.t === "area") {
      const rough = item.rough ?? 0;
      // Land on water gets a pale shallows ring first, as on an atlas.
      if (WATERY.has(build.base) && !WATERY.has(item.tex)) {
        outlinePath(g, item.pts, rough, seed, scale);
        g.save();
        g.strokeStyle = "rgba(220, 238, 240, 0.55)";
        g.lineWidth = 14 * scale;
        g.lineJoin = "round";
        g.stroke();
        g.strokeStyle = "rgba(220, 238, 240, 0.35)";
        g.lineWidth = 28 * scale;
        g.stroke();
        g.restore();
      }
      outlinePath(g, item.pts, rough, seed, scale);
      g.fillStyle = pattern(g, build, item.tex, scale);
      g.fill();
      g.save();
      g.lineJoin = "round";
      if (item.outline) {
        g.strokeStyle = rgb([24, 20, 18]);
        g.lineWidth = Math.max(2, (build.cell ?? 40) * 0.08) * scale;
        g.stroke();
      } else if (WATERY.has(build.base) !== WATERY.has(item.tex) || build.kind === "world") {
        const c = textureColour(item.tex);
        g.strokeStyle = rgb([c[0] * 0.45, c[1] * 0.45, c[2] * 0.45], 0.8);
        g.lineWidth = Math.max(1, 1.5 * scale);
        g.stroke();
      }
      g.restore();
    } else if (item.t === "paint") {
      g.save();
      g.lineCap = "round";
      g.lineJoin = "round";
      g.lineWidth = item.w * scale;
      if (item.erase) {
        g.globalCompositeOperation = "destination-out";
        g.strokeStyle = "black";
      } else {
        g.strokeStyle = pattern(g, build, item.tex, scale);
        // Feathered edges, as a painted brush leaves them.
        if ("filter" in g) g.filter = `blur(${Math.max(0.5, item.w * scale * 0.05)}px)`;
      }
      strokePath(g, item.pts, scale);
      g.stroke();
      g.restore();
    }
  }
}

function drawPaths(g: G, items: BuildItem[], scale: number) {
  for (const item of items) {
    if (item.t !== "path") continue;
    const w = item.w * scale;
    g.save();
    g.lineCap = "round";
    g.lineJoin = "round";
    strokePath(g, item.pts, scale);
    if (item.style === "river") {
      g.strokeStyle = rgb([40, 84, 120]);
      g.lineWidth = w + 2 * scale;
      g.stroke();
      g.strokeStyle = rgb([84, 140, 176]);
      g.lineWidth = w;
      g.stroke();
      g.strokeStyle = "rgba(220, 240, 250, 0.35)";
      g.lineWidth = Math.max(1, w * 0.25);
      g.stroke();
    } else if (item.style === "road") {
      g.strokeStyle = rgb([110, 84, 54]);
      g.lineWidth = w + 2 * scale;
      g.stroke();
      g.strokeStyle = rgb([196, 166, 118]);
      g.lineWidth = w;
      g.stroke();
    } else if (item.style === "trail") {
      g.strokeStyle = rgb([90, 64, 40], 0.9);
      g.lineWidth = Math.max(1, w * 0.4);
      g.setLineDash([w * 1.2, w * 0.9]);
      g.stroke();
    } else if (item.style === "border") {
      g.strokeStyle = rgb([140, 40, 40], 0.75);
      g.lineWidth = Math.max(1, w * 0.35);
      g.setLineDash([w * 1.6, w * 0.6, w * 0.3, w * 0.6]);
      g.stroke();
    } else {
      // Cliff: a dark edge with downhill ticks.
      g.strokeStyle = rgb([50, 40, 32]);
      g.lineWidth = Math.max(1.5, w * 0.3);
      g.stroke();
      g.lineWidth = Math.max(1, w * 0.15);
      for (let i = 0; i + 3 < item.pts.length; i += 2) {
        const ax = item.pts[i],
          ay = item.pts[i + 1],
          bx = item.pts[i + 2],
          by = item.pts[i + 3],
          len = Math.hypot(bx - ax, by - ay),
          nx = -(by - ay) / (len || 1),
          ny = (bx - ax) / (len || 1);
        for (let d = 0; d < len; d += item.w * 0.8) {
          const x = ax + ((bx - ax) * d) / (len || 1),
            y = ay + ((by - ay) * d) / (len || 1);
          g.beginPath();
          g.moveTo(x * scale, y * scale);
          g.lineTo((x + nx * item.w) * scale, (y + ny * item.w) * scale);
          g.stroke();
        }
      }
    }
    g.restore();
  }
}

function drawObjects(g: G, build: MapBuild, items: BuildItem[], scale: number) {
  for (const item of items) {
    if (item.t !== "stamp") continue;
    const size = stampPixels(build, item.s) * ((item.k ?? 100) / 100) * scale;
    g.save();
    g.translate(item.x * scale, item.y * scale);
    if (item.r) g.rotate((item.r * Math.PI) / 180);
    if (item.flip) g.scale(-1, 1);
    drawStamp(g, item.s, size, build.seed ^ hash(item.id));
    g.restore();
  }
}

function drawWalls(g: G, build: MapBuild, items: BuildItem[], scale: number, editor: boolean) {
  const thick = Math.max(3, (build.cell ?? 40) * 0.16) * scale;
  g.save();
  g.lineCap = "round";
  for (const item of items) {
    if (item.t !== "wall") continue;
    const [x1, y1, x2, y2] = item.pts.map((v) => v * scale),
      plain = item.kind === "wall" || (item.kind === "secret-door" && !editor);
    g.strokeStyle = rgb([28, 22, 20]);
    g.lineWidth = thick;
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    if (plain || item.kind === "window") g.stroke();
    if (item.kind === "door") {
      // A wooden door across the opening.
      const len = Math.hypot(x2 - x1, y2 - y1),
        a = Math.atan2(y2 - y1, x2 - x1);
      g.save();
      g.translate(x1, y1);
      g.rotate(a);
      g.fillStyle = rgb([128, 86, 48]);
      g.strokeStyle = rgb([40, 26, 16]);
      g.lineWidth = Math.max(1, thick * 0.25);
      g.fillRect(len * 0.08, -thick * 0.45, len * 0.84, thick * 0.9);
      g.strokeRect(len * 0.08, -thick * 0.45, len * 0.84, thick * 0.9);
      g.fillStyle = rgb([28, 22, 20]);
      g.fillRect(0, -thick / 2, len * 0.08, thick);
      g.fillRect(len * 0.92, -thick / 2, len * 0.08, thick);
      g.restore();
    } else if (item.kind === "window") {
      g.strokeStyle = rgb([170, 210, 230]);
      g.lineWidth = thick * 0.35;
      g.beginPath();
      g.moveTo(x1 + (x2 - x1) * 0.15, y1 + (y2 - y1) * 0.15);
      g.lineTo(x2 - (x2 - x1) * 0.15, y2 - (y2 - y1) * 0.15);
      g.stroke();
    } else if (item.kind === "secret-door" && editor) {
      g.setLineDash([thick * 0.8, thick * 0.6]);
      g.strokeStyle = rgb([160, 60, 200]);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = rgb([160, 60, 200]);
      g.font = `bold ${Math.round(thick * 2)}px Georgia, serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("S", (x1 + x2) / 2, (y1 + y2) / 2 - thick * 1.4);
    }
  }
  g.restore();
}

function drawLabels(g: G, items: BuildItem[], scale: number) {
  for (const item of items) {
    if (item.t !== "text") continue;
    const size = item.size * scale;
    g.save();
    g.translate(item.x * scale, item.y * scale);
    if (item.r) g.rotate((item.r * Math.PI) / 180);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font =
      item.style === "title"
        ? `bold ${size}px "Cinzel", Georgia, serif`
        : item.style === "label"
          ? `600 ${size}px Georgia, serif`
          : `italic ${size}px Georgia, serif`;
    if (item.style === "title" && "letterSpacing" in g) (g as G & { letterSpacing: string }).letterSpacing = `${Math.round(size * 0.08)}px`;
    g.lineJoin = "round";
    g.strokeStyle = "rgba(250, 244, 228, 0.9)";
    g.lineWidth = Math.max(2, size * 0.18);
    g.strokeText(item.text, 0, 0);
    g.fillStyle = rgb([42, 30, 20]);
    g.fillText(item.text, 0, 0);
    g.restore();
  }
}

/** Draws the whole build onto `g` at `scale` (output pixels per build pixel). */
export function renderBuild(g: G, build: MapBuild, { scale, editor = false, hidden }: RenderOptions) {
  const w = Math.round(build.width * scale),
    h = Math.round(build.height * scale);
  g.save();
  g.fillStyle = pattern(g, build, build.base, scale);
  g.fillRect(0, 0, w, h);
  const by = (layer: Layer) => (hidden?.has(layer) ? [] : build.items.filter((i) => layerOf(i) === layer));
  // Ground on its own canvas, so the eraser shows the base again.
  const ground = by("ground");
  if (ground.length) {
    const layer = document.createElement("canvas");
    layer.width = w;
    layer.height = h;
    drawGround(layer.getContext("2d")!, build, ground, scale);
    g.drawImage(layer, 0, 0);
  }
  drawPaths(g, by("paths"), scale);
  drawObjects(g, build, by("objects"), scale);
  if (build.gridInPicture && build.cell && !hidden?.has("walls")) {
    g.strokeStyle = "rgba(20, 16, 14, 0.28)";
    g.lineWidth = Math.max(1, scale);
    g.beginPath();
    for (let x = 0; x <= build.width; x += build.cell) {
      g.moveTo(x * scale, 0);
      g.lineTo(x * scale, h);
    }
    for (let y = 0; y <= build.height; y += build.cell) {
      g.moveTo(0, y * scale);
      g.lineTo(w, y * scale);
    }
    g.stroke();
  }
  drawWalls(g, build, by("walls"), scale, editor);
  drawLabels(g, by("labels"), scale);
  g.restore();
}

const MAX_IMAGE = 500_000;
/**
 * The picture saved to the map: WebP within the artwork limit (500 KB), trying smaller sizes
 * until it fits. Battle maps aim for 70 px squares or less, world maps for 2,400 px across.
 */
export function encodeBuild(build: MapBuild): { image: string; scale: number } {
  const aim = build.kind === "battle" && build.cell ? Math.min(1, 70 / build.cell) : Math.min(1, 2400 / Math.max(build.width, build.height));
  for (const k of [1, 0.8, 0.64, 0.5, 0.4, 0.32]) {
    const scale = aim * k,
      canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(build.width * scale));
    canvas.height = Math.max(1, Math.round(build.height * scale));
    renderBuild(canvas.getContext("2d")!, build, { scale });
    for (const quality of [0.86, 0.74, 0.6]) {
      const url = canvas.toDataURL("image/webp", quality);
      if (url.startsWith("data:image/webp") && url.length <= MAX_IMAGE) return { image: url, scale };
    }
    const jpeg = canvas.toDataURL("image/jpeg", 0.7);
    if (jpeg.length <= MAX_IMAGE) return { image: jpeg, scale };
  }
  throw Error("The map picture is too large to save. Make the map smaller.");
}
