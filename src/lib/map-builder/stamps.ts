/**
 * Drawing the map builder's stamps (canvas). Battle-map stamps are seen from above; world-map
 * stamps are drawn side-on like a hand-drawn atlas. game-icons.net symbols (`gi:…`, CC BY 3.0)
 * are filled from their path data. Each draws centred on (0, 0), `size` pixels across.
 */
import { GAME_ICONS } from "./game-icons";
import { rgb, rng, hash } from "./textures";

type G = CanvasRenderingContext2D;
const INK = rgb([42, 30, 20]);
const shade = (g: G, blur: number) => {
  g.shadowColor = "rgba(0, 0, 0, 0.45)";
  g.shadowBlur = blur;
  g.shadowOffsetX = blur / 4;
  g.shadowOffsetY = blur / 3;
};
const noShade = (g: G) => {
  g.shadowColor = "transparent";
  g.shadowBlur = 0;
  g.shadowOffsetX = 0;
  g.shadowOffsetY = 0;
};
function blob(g: G, r: () => number, rad: number, lumps = 9, wobble = 0.22) {
  g.beginPath();
  for (let i = 0; i <= lumps; i++) {
    const a = (i / lumps) * Math.PI * 2,
      k = rad * (1 - wobble / 2 + r() * wobble),
      x = Math.cos(a) * k,
      y = Math.sin(a) * k;
    if (i === 0) g.moveTo(x, y);
    else g.quadraticCurveTo(Math.cos(a - Math.PI / lumps) * k * 1.12, Math.sin(a - Math.PI / lumps) * k * 1.12, x, y);
  }
  g.closePath();
}
function rect(g: G, x: number, y: number, w: number, h: number, fill: string, edge = INK, line = 1.5) {
  g.fillStyle = fill;
  g.fillRect(x, y, w, h);
  g.strokeStyle = edge;
  g.lineWidth = line;
  g.strokeRect(x, y, w, h);
}

const icons = new Map<string, Path2D[]>();
function iconPaths(name: string) {
  let p = icons.get(name);
  if (!p) {
    p = (GAME_ICONS[name] ?? []).map((d) => new Path2D(d));
    icons.set(name, p);
  }
  return p;
}

/** Draws stamp `id`, `size` px across, centred on the current origin. `seed` varies the details. */
export function drawStamp(g: G, id: string, size: number, seed: number, ink = INK) {
  const r = rng(seed ^ hash(id)),
    s = size / 2;
  g.save();
  g.lineJoin = "round";
  g.lineCap = "round";
  if (id.startsWith("gi:")) {
    const paths = iconPaths(id.slice(3)),
      k = size / 512;
    g.translate(-s, -s);
    g.scale(k, k);
    // A pale halo first, so the symbol reads on dark floors and busy terrain alike.
    g.strokeStyle = "rgba(255, 250, 235, 0.85)";
    g.lineWidth = 36;
    for (const p of paths) g.stroke(p);
    g.fillStyle = ink;
    for (const p of paths) g.fill(p);
    g.restore();
    return;
  }
  switch (id) {
    case "tree": {
      shade(g, s * 0.3);
      blob(g, r, s * 0.95, 11, 0.25);
      g.fillStyle = rgb([58, 96, 42]);
      g.fill();
      noShade(g);
      g.strokeStyle = rgb([30, 52, 24]);
      g.lineWidth = Math.max(1, s * 0.05);
      g.stroke();
      for (let i = 0; i < 7; i++) {
        g.save();
        g.translate((r() - 0.5) * s * 0.9, (r() - 0.5) * s * 0.9);
        blob(g, r, s * (0.25 + r() * 0.2), 7);
        g.fillStyle = rgb([84 + r() * 30, 132 + r() * 20, 56], 0.85);
        g.fill();
        g.restore();
      }
      break;
    }
    case "pine": {
      shade(g, s * 0.3);
      for (let layer = 0; layer < 3; layer++) {
        const rad = s * (0.95 - layer * 0.28),
          n = 9;
        g.beginPath();
        for (let i = 0; i < n * 2; i++) {
          const a = (i / (n * 2)) * Math.PI * 2 + layer * 0.3,
            k = i % 2 ? rad * 0.55 : rad;
          g.lineTo(Math.cos(a) * k, Math.sin(a) * k);
        }
        g.closePath();
        g.fillStyle = rgb([34 + layer * 16, 76 + layer * 18, 46 + layer * 8]);
        g.fill();
        if (layer === 0) noShade(g);
      }
      break;
    }
    case "bush":
    case "reeds": {
      shade(g, s * 0.25);
      for (let i = 0; i < 5; i++) {
        g.save();
        g.translate((r() - 0.5) * s * 0.7, (r() - 0.5) * s * 0.7);
        blob(g, r, s * 0.45, 7);
        g.fillStyle = id === "reeds" ? rgb([110, 128, 70]) : rgb([70 + r() * 30, 116, 52]);
        g.fill();
        g.restore();
      }
      noShade(g);
      break;
    }
    case "rock":
    case "boulder":
    case "rubble": {
      const n = id === "rubble" ? 6 : 1;
      for (let i = 0; i < n; i++) {
        g.save();
        if (n > 1) g.translate((r() - 0.5) * s, (r() - 0.5) * s);
        const rad = n > 1 ? s * (0.18 + r() * 0.15) : s * 0.9;
        shade(g, rad * 0.4);
        blob(g, r, rad, 7, 0.35);
        g.fillStyle = rgb([120 + r() * 20, 116 + r() * 20, 110]);
        g.fill();
        noShade(g);
        g.strokeStyle = rgb([60, 56, 52]);
        g.lineWidth = Math.max(1, rad * 0.08);
        g.stroke();
        g.fillStyle = "rgba(255, 255, 255, 0.18)";
        g.beginPath();
        g.ellipse(-rad * 0.25, -rad * 0.3, rad * 0.35, rad * 0.2, -0.5, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
      break;
    }
    case "stump": {
      shade(g, s * 0.2);
      g.beginPath();
      g.arc(0, 0, s * 0.7, 0, Math.PI * 2);
      g.fillStyle = rgb([110, 76, 46]);
      g.fill();
      noShade(g);
      g.strokeStyle = rgb([70, 46, 26]);
      g.lineWidth = Math.max(1, s * 0.06);
      for (let k = 1; k <= 3; k++) {
        g.beginPath();
        g.arc(0, 0, s * 0.2 * k, 0, Math.PI * 2);
        g.stroke();
      }
      break;
    }
    case "log": {
      shade(g, s * 0.2);
      g.rotate(-0.4);
      rect(g, -s * 0.9, -s * 0.2, s * 1.8, s * 0.4, rgb([112, 78, 48]), rgb([60, 40, 24]), Math.max(1, s * 0.04));
      noShade(g);
      g.beginPath();
      g.ellipse(s * 0.9, 0, s * 0.1, s * 0.2, 0, 0, Math.PI * 2);
      g.fillStyle = rgb([170, 130, 86]);
      g.fill();
      break;
    }
    case "mushrooms": {
      for (let i = 0; i < 5; i++) {
        const x = (r() - 0.5) * s,
          y = (r() - 0.5) * s,
          rad = s * (0.16 + r() * 0.14);
        g.beginPath();
        g.arc(x, y, rad, 0, Math.PI * 2);
        g.fillStyle = r() < 0.5 ? rgb([190, 60, 50]) : rgb([200, 170, 120]);
        g.fill();
        g.fillStyle = "rgba(255,255,255,0.8)";
        g.beginPath();
        g.arc(x - rad * 0.3, y - rad * 0.2, rad * 0.18, 0, Math.PI * 2);
        g.fill();
      }
      break;
    }
    case "table":
    case "bookshelf":
    case "altar": {
      shade(g, s * 0.2);
      const w = s * 1.8,
        h = id === "bookshelf" ? s * 0.5 : s * 1.0;
      rect(g, -w / 2, -h / 2, w, h, id === "altar" ? rgb([150, 146, 140]) : rgb([126, 86, 52]), INK, Math.max(1, s * 0.04));
      noShade(g);
      if (id === "bookshelf")
        for (let i = 0; i < 12; i++) {
          g.fillStyle = rgb([80 + r() * 120, 40 + r() * 60, 40 + r() * 60]);
          g.fillRect(-w / 2 + 4 + i * ((w - 8) / 12), -h / 2 + 3, (w - 8) / 12 - 1, h - 6);
        }
      else if (id === "table") {
        g.strokeStyle = rgb([90, 60, 36]);
        g.lineWidth = 1;
        for (let i = 1; i < 4; i++) {
          g.beginPath();
          g.moveTo(-w / 2 + (w * i) / 4, -h / 2);
          g.lineTo(-w / 2 + (w * i) / 4, h / 2);
          g.stroke();
        }
      } else {
        g.fillStyle = rgb([200, 40, 40], 0.7);
        g.fillRect(-w * 0.1, -h / 2, w * 0.2, h);
      }
      break;
    }
    case "round-table":
    case "well":
    case "pit": {
      shade(g, s * 0.2);
      g.beginPath();
      g.arc(0, 0, s * 0.85, 0, Math.PI * 2);
      g.fillStyle = id === "round-table" ? rgb([126, 86, 52]) : rgb([130, 126, 120]);
      g.fill();
      noShade(g);
      g.strokeStyle = INK;
      g.lineWidth = Math.max(1, s * 0.05);
      g.stroke();
      if (id !== "round-table") {
        g.beginPath();
        g.arc(0, 0, s * 0.6, 0, Math.PI * 2);
        g.fillStyle = id === "well" ? rgb([30, 60, 90]) : rgb([10, 8, 8]);
        g.fill();
      }
      break;
    }
    case "chair": {
      shade(g, s * 0.2);
      rect(g, -s * 0.5, -s * 0.5, s, s, rgb([126, 86, 52]), INK, Math.max(1, s * 0.06));
      noShade(g);
      rect(g, -s * 0.5, -s * 0.7, s, s * 0.25, rgb([100, 66, 40]), INK, Math.max(1, s * 0.06));
      break;
    }
    case "bed": {
      shade(g, s * 0.2);
      rect(g, -s * 0.55, -s * 0.95, s * 1.1, s * 1.9, rgb([126, 86, 52]), INK, Math.max(1, s * 0.03));
      noShade(g);
      rect(g, -s * 0.48, -s * 0.5, s * 0.96, s * 1.35, rgb([150, 40, 44]), INK, 1);
      rect(g, -s * 0.4, -s * 0.85, s * 0.8, s * 0.3, rgb([236, 232, 220]), INK, 1);
      break;
    }
    case "chest": {
      shade(g, s * 0.2);
      rect(g, -s * 0.8, -s * 0.55, s * 1.6, s * 1.1, rgb([120, 78, 40]), INK, Math.max(1, s * 0.06));
      noShade(g);
      g.fillStyle = rgb([210, 170, 70]);
      g.fillRect(-s * 0.8, -s * 0.1, s * 1.6, s * 0.2);
      g.fillRect(-s * 0.12, -s * 0.2, s * 0.24, s * 0.4);
      break;
    }
    case "barrel": {
      shade(g, s * 0.2);
      g.beginPath();
      g.arc(0, 0, s * 0.8, 0, Math.PI * 2);
      g.fillStyle = rgb([126, 86, 52]);
      g.fill();
      noShade(g);
      g.strokeStyle = rgb([70, 70, 74]);
      g.lineWidth = Math.max(1, s * 0.1);
      g.stroke();
      g.beginPath();
      g.arc(0, 0, s * 0.45, 0, Math.PI * 2);
      g.lineWidth = Math.max(1, s * 0.06);
      g.stroke();
      break;
    }
    case "crate": {
      shade(g, s * 0.2);
      rect(g, -s * 0.8, -s * 0.8, s * 1.6, s * 1.6, rgb([150, 108, 62]), INK, Math.max(1, s * 0.06));
      noShade(g);
      g.strokeStyle = rgb([96, 64, 34]);
      g.lineWidth = Math.max(1, s * 0.12);
      g.beginPath();
      g.moveTo(-s * 0.7, -s * 0.7);
      g.lineTo(s * 0.7, s * 0.7);
      g.moveTo(s * 0.7, -s * 0.7);
      g.lineTo(-s * 0.7, s * 0.7);
      g.stroke();
      break;
    }
    case "rug": {
      rect(g, -s * 0.95, -s * 0.65, s * 1.9, s * 1.3, rgb([124, 40, 44]), rgb([214, 170, 80]), Math.max(1, s * 0.05));
      g.strokeStyle = rgb([214, 170, 80], 0.8);
      g.lineWidth = Math.max(1, s * 0.03);
      g.strokeRect(-s * 0.75, -s * 0.45, s * 1.5, s * 0.9);
      break;
    }
    case "stairs": {
      const n = 6,
        h = (s * 1.8) / n;
      for (let i = 0; i < n; i++) rect(g, -s * 0.7, -s * 0.9 + i * h, s * 1.4, h, rgb([160 - i * 14, 154 - i * 14, 146 - i * 14]), INK, Math.max(1, s * 0.03));
      break;
    }
    case "column":
    case "statue": {
      shade(g, s * 0.3);
      g.beginPath();
      g.arc(0, 0, s * 0.8, 0, Math.PI * 2);
      g.fillStyle = rgb([196, 192, 184]);
      g.fill();
      noShade(g);
      g.strokeStyle = INK;
      g.lineWidth = Math.max(1, s * 0.06);
      g.stroke();
      if (id === "statue") {
        g.beginPath();
        g.arc(0, -s * 0.1, s * 0.3, 0, Math.PI * 2);
        g.fillStyle = rgb([150, 146, 140]);
        g.fill();
        g.stroke();
      } else {
        g.beginPath();
        g.arc(0, 0, s * 0.55, 0, Math.PI * 2);
        g.stroke();
      }
      break;
    }
    case "bones": {
      g.strokeStyle = rgb([232, 226, 206]);
      g.lineWidth = Math.max(1.5, s * 0.12);
      for (let i = 0; i < 4; i++) {
        const a = r() * Math.PI,
          l = s * (0.4 + r() * 0.4),
          x = (r() - 0.5) * s * 0.6,
          y = (r() - 0.5) * s * 0.6;
        g.beginPath();
        g.moveTo(x - Math.cos(a) * l, y - Math.sin(a) * l);
        g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
        g.stroke();
      }
      g.beginPath();
      g.arc(s * 0.3, -s * 0.3, s * 0.25, 0, Math.PI * 2);
      g.fillStyle = rgb([232, 226, 206]);
      g.fill();
      break;
    }
    case "torch":
    case "campfire":
    case "brazier":
    case "candles": {
      const glow = g.createRadialGradient(0, 0, 0, 0, 0, s);
      glow.addColorStop(0, "rgba(255, 220, 120, 0.8)");
      glow.addColorStop(1, "rgba(255, 160, 40, 0)");
      g.fillStyle = glow;
      g.beginPath();
      g.arc(0, 0, s, 0, Math.PI * 2);
      g.fill();
      if (id === "campfire") {
        g.strokeStyle = rgb([90, 60, 36]);
        g.lineWidth = Math.max(1.5, s * 0.14);
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI;
          g.beginPath();
          g.moveTo(-Math.cos(a) * s * 0.5, -Math.sin(a) * s * 0.5);
          g.lineTo(Math.cos(a) * s * 0.5, Math.sin(a) * s * 0.5);
          g.stroke();
        }
      } else if (id === "brazier") {
        g.beginPath();
        g.arc(0, 0, s * 0.45, 0, Math.PI * 2);
        g.fillStyle = rgb([70, 66, 64]);
        g.fill();
      } else if (id === "torch") {
        g.fillStyle = rgb([90, 60, 36]);
        g.fillRect(-s * 0.08, -s * 0.05, s * 0.16, s * 0.6);
      }
      const flames = id === "candles" ? 3 : 1;
      for (let i = 0; i < flames; i++) {
        const x = flames > 1 ? (i - 1) * s * 0.35 : 0;
        g.beginPath();
        g.ellipse(x, -s * 0.1, s * (flames > 1 ? 0.1 : 0.22), s * (flames > 1 ? 0.18 : 0.32), 0, 0, Math.PI * 2);
        g.fillStyle = rgb([255, 190, 60]);
        g.fill();
        g.beginPath();
        g.ellipse(x, -s * 0.05, s * (flames > 1 ? 0.05 : 0.1), s * (flames > 1 ? 0.09 : 0.16), 0, 0, Math.PI * 2);
        g.fillStyle = rgb([255, 245, 200]);
        g.fill();
      }
      break;
    }
    // World maps: side-on atlas symbols in ink and wash.
    case "mountain":
    case "volcano":
    case "hill": {
      const peaks = 1;
      for (let i = 0; i < peaks; i++) {
        const h = id === "hill" ? s * 0.8 : s * 1.6,
          w = id === "hill" ? s * 1.9 : s * 1.7;
        g.beginPath();
        if (id === "hill") {
          g.moveTo(-w / 2, s * 0.4);
          g.quadraticCurveTo(0, s * 0.4 - h * 1.4, w / 2, s * 0.4);
        } else {
          g.moveTo(-w / 2, s * 0.8);
          g.lineTo(-w * 0.08, s * 0.8 - h);
          g.lineTo(w * (id === "volcano" ? 0.08 : 0.02), s * 0.8 - h + (id === "volcano" ? s * 0.12 : 0));
          g.lineTo(w / 2, s * 0.8);
        }
        g.closePath();
        g.fillStyle = id === "hill" ? rgb([196, 186, 140]) : rgb([200, 186, 160]);
        g.fill();
        g.strokeStyle = ink;
        g.lineWidth = Math.max(1.2, s * 0.05);
        g.stroke();
        // Shaded side and hatching.
        if (id !== "hill") {
          g.beginPath();
          g.moveTo(-w * 0.08, s * 0.8 - h);
          g.lineTo(w / 2, s * 0.8);
          g.lineTo(w * 0.05, s * 0.8);
          g.closePath();
          g.fillStyle = "rgba(60, 40, 20, 0.25)";
          g.fill();
          if (id === "mountain") {
            g.beginPath();
            g.moveTo(-w * 0.2, s * 0.8 - h * 0.7);
            g.lineTo(-w * 0.08, s * 0.8 - h);
            g.lineTo(w * 0.06, s * 0.8 - h * 0.75);
            g.lineTo(-w * 0.02, s * 0.8 - h * 0.68);
            g.closePath();
            g.fillStyle = "rgba(255,255,255,0.85)";
            g.fill();
          } else {
            g.fillStyle = rgb([220, 70, 30]);
            g.beginPath();
            g.ellipse(0, s * 0.8 - h + s * 0.06, w * 0.08, s * 0.05, 0, 0, Math.PI * 2);
            g.fill();
            g.fillStyle = "rgba(90, 80, 80, 0.5)";
            for (let k = 0; k < 4; k++) {
              g.beginPath();
              g.arc((r() - 0.5) * s * 0.4, s * 0.8 - h - s * (0.2 + k * 0.2), s * (0.1 + k * 0.05), 0, Math.PI * 2);
              g.fill();
            }
          }
        }
      }
      break;
    }
    case "mountains": {
      const n = 4;
      for (let i = 0; i < n; i++) {
        g.save();
        g.translate(-s + (i + 0.5) * ((s * 2) / n), (i % 2) * s * 0.15);
        drawStamp(g, "mountain", s * (0.7 + r() * 0.3), seed + i, ink);
        g.restore();
      }
      break;
    }
    case "forest":
    case "palms": {
      const n = id === "forest" ? 14 : 5;
      const trees = Array.from({ length: n }, () => ({ x: (r() - 0.5) * s * 1.6, y: (r() - 0.5) * s * 1.1 })).sort((a, b) => a.y - b.y);
      for (const t of trees) {
        const h = s * (id === "forest" ? 0.42 : 0.6);
        g.save();
        g.translate(t.x, t.y);
        if (id === "palms") {
          g.strokeStyle = rgb([110, 80, 50]);
          g.lineWidth = Math.max(1, s * 0.04);
          g.beginPath();
          g.moveTo(0, h * 0.5);
          g.quadraticCurveTo(h * 0.1, 0, 0, -h * 0.5);
          g.stroke();
          g.strokeStyle = rgb([60, 110, 50]);
          g.lineWidth = Math.max(1.5, s * 0.06);
          for (let k = 0; k < 5; k++) {
            const a = -Math.PI / 2 + (k - 2) * 0.6;
            g.beginPath();
            g.moveTo(0, -h * 0.5);
            g.quadraticCurveTo(Math.cos(a) * h * 0.4, -h * 0.5 + Math.sin(a) * h * 0.2, Math.cos(a) * h * 0.55, -h * 0.4 + Math.sin(a) * h * 0.1 + h * 0.15);
            g.stroke();
          }
        } else {
          g.beginPath();
          g.moveTo(0, -h * 0.6);
          g.quadraticCurveTo(h * 0.45, -h * 0.1, h * 0.28, h * 0.3);
          g.lineTo(-h * 0.28, h * 0.3);
          g.quadraticCurveTo(-h * 0.45, -h * 0.1, 0, -h * 0.6);
          g.fillStyle = rgb([92 + r() * 20, 128 + r() * 20, 70]);
          g.fill();
          g.strokeStyle = ink;
          g.lineWidth = Math.max(1, s * 0.025);
          g.stroke();
          g.beginPath();
          g.moveTo(0, h * 0.3);
          g.lineTo(0, h * 0.45);
          g.stroke();
        }
        g.restore();
      }
      break;
    }
    case "village":
    case "town":
    case "city":
    case "castle":
    case "tower":
    case "ruins":
    case "port":
    case "cave": {
      g.strokeStyle = ink;
      g.lineWidth = Math.max(1.2, s * 0.05);
      const house = (x: number, y: number, w: number, h: number, roof = rgb([170, 70, 50])) => {
        g.fillStyle = rgb([232, 220, 196]);
        g.fillRect(x - w / 2, y - h, w, h);
        g.strokeRect(x - w / 2, y - h, w, h);
        g.beginPath();
        g.moveTo(x - w * 0.6, y - h);
        g.lineTo(x, y - h - w * 0.55);
        g.lineTo(x + w * 0.6, y - h);
        g.closePath();
        g.fillStyle = roof;
        g.fill();
        g.stroke();
      };
      const tower = (x: number, y: number, w: number, h: number) => {
        g.fillStyle = rgb([210, 200, 184]);
        g.fillRect(x - w / 2, y - h, w, h);
        g.strokeRect(x - w / 2, y - h, w, h);
        for (let k = 0; k < 3; k++) g.strokeRect(x - w / 2 + (k * w) / 3, y - h - w * 0.2, w / 3 - 1, w * 0.2);
      };
      if (id === "village") {
        house(-s * 0.4, s * 0.3, s * 0.45, s * 0.35);
        house(s * 0.35, s * 0.45, s * 0.4, s * 0.3, rgb([150, 90, 50]));
      } else if (id === "town") {
        house(-s * 0.55, s * 0.5, s * 0.4, s * 0.35);
        house(0, s * 0.3, s * 0.5, s * 0.5, rgb([150, 90, 50]));
        house(s * 0.55, s * 0.55, s * 0.38, s * 0.3);
      } else if (id === "city") {
        g.beginPath();
        g.ellipse(0, s * 0.55, s * 0.95, s * 0.3, 0, 0, Math.PI * 2);
        g.fillStyle = rgb([200, 190, 170]);
        g.fill();
        g.stroke();
        tower(-s * 0.6, s * 0.55, s * 0.25, s * 0.6);
        house(-s * 0.15, s * 0.5, s * 0.4, s * 0.45);
        house(s * 0.3, s * 0.55, s * 0.35, s * 0.4, rgb([150, 90, 50]));
        tower(s * 0.7, s * 0.55, s * 0.22, s * 0.5);
      } else if (id === "castle") {
        tower(-s * 0.6, s * 0.7, s * 0.32, s * 0.9);
        g.fillStyle = rgb([210, 200, 184]);
        g.fillRect(-s * 0.45, s * 0.7 - s * 0.6, s * 0.9, s * 0.6);
        g.strokeRect(-s * 0.45, s * 0.7 - s * 0.6, s * 0.9, s * 0.6);
        tower(0, s * 0.7, s * 0.36, s * 1.2);
        tower(s * 0.6, s * 0.7, s * 0.32, s * 0.9);
        g.beginPath();
        g.moveTo(0, s * 0.7 - s * 1.4);
        g.lineTo(0, s * 0.7 - s * 1.75);
        g.lineTo(s * 0.25, s * 0.7 - s * 1.65);
        g.lineTo(0, s * 0.7 - s * 1.55);
        g.fillStyle = rgb([180, 40, 40]);
        g.fill();
        g.stroke();
      } else if (id === "tower") {
        tower(0, s * 0.8, s * 0.45, s * 1.5);
      } else if (id === "ruins") {
        g.fillStyle = rgb([200, 190, 172]);
        for (const [x, h] of [
          [-s * 0.6, s * 0.7],
          [-s * 0.2, s * 1.1],
          [s * 0.25, s * 0.5],
          [s * 0.6, s * 0.85],
        ]) {
          g.fillRect(x - s * 0.12, s * 0.6 - h, s * 0.24, h);
          g.strokeRect(x - s * 0.12, s * 0.6 - h, s * 0.24, h);
        }
        g.beginPath();
        g.moveTo(-s * 0.9, s * 0.6);
        g.lineTo(s * 0.9, s * 0.6);
        g.stroke();
      } else if (id === "port") {
        house(-s * 0.4, s * 0.2, s * 0.45, s * 0.35);
        g.strokeStyle = rgb([90, 60, 36]);
        g.lineWidth = Math.max(1.5, s * 0.08);
        g.beginPath();
        g.moveTo(0, s * 0.3);
        g.lineTo(s * 0.9, s * 0.3);
        g.stroke();
        g.save();
        g.translate(s * 0.55, s * 0.0);
        drawStamp(g, "ship", s * 0.8, seed, ink);
        g.restore();
      } else {
        g.beginPath();
        g.moveTo(-s * 0.9, s * 0.6);
        g.quadraticCurveTo(0, -s * 1.2, s * 0.9, s * 0.6);
        g.closePath();
        g.fillStyle = rgb([170, 156, 130]);
        g.fill();
        g.stroke();
        g.beginPath();
        g.moveTo(-s * 0.35, s * 0.6);
        g.quadraticCurveTo(0, -s * 0.1, s * 0.35, s * 0.6);
        g.closePath();
        g.fillStyle = rgb([20, 16, 14]);
        g.fill();
      }
      break;
    }
    case "ship": {
      g.strokeStyle = ink;
      g.lineWidth = Math.max(1, s * 0.05);
      g.beginPath();
      g.moveTo(-s * 0.8, 0);
      g.quadraticCurveTo(0, s * 0.5, s * 0.8, 0);
      g.closePath();
      g.fillStyle = rgb([120, 80, 46]);
      g.fill();
      g.stroke();
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, -s * 0.9);
      g.stroke();
      g.beginPath();
      g.moveTo(s * 0.05, -s * 0.85);
      g.quadraticCurveTo(s * 0.6, -s * 0.5, s * 0.05, -s * 0.1);
      g.closePath();
      g.fillStyle = rgb([240, 232, 210]);
      g.fill();
      g.stroke();
      break;
    }
    case "sea-serpent": {
      g.strokeStyle = rgb([40, 90, 80]);
      g.lineWidth = Math.max(2, s * 0.14);
      g.beginPath();
      g.moveTo(-s * 0.9, s * 0.2);
      for (let k = 0; k < 3; k++) g.quadraticCurveTo(-s * 0.6 + k * s * 0.6, -s * 0.5, -s * 0.3 + k * s * 0.6, s * 0.2);
      g.stroke();
      g.beginPath();
      g.arc(s * 0.85, -s * 0.05, s * 0.16, 0, Math.PI * 2);
      g.fillStyle = rgb([40, 90, 80]);
      g.fill();
      break;
    }
    case "compass": {
      g.strokeStyle = ink;
      g.lineWidth = Math.max(1, s * 0.02);
      g.beginPath();
      g.arc(0, 0, s * 0.95, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.arc(0, 0, s * 0.85, 0, Math.PI * 2);
      g.stroke();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 - Math.PI / 2,
          len = i % 2 ? s * 0.5 : s * 0.85,
          side = Math.PI / (i % 2 ? 10 : 12);
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(Math.cos(a - side) * len * 0.3, Math.sin(a - side) * len * 0.3);
        g.lineTo(Math.cos(a) * len, Math.sin(a) * len);
        g.lineTo(Math.cos(a + side) * len * 0.3, Math.sin(a + side) * len * 0.3);
        g.closePath();
        g.fillStyle = i % 2 ? rgb([200, 186, 150]) : rgb([150, 40, 36]);
        g.fill();
        g.stroke();
      }
      g.fillStyle = ink;
      g.font = `bold ${Math.round(s * 0.28)}px Georgia, serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("N", 0, -s * 1.12);
      break;
    }
    default: {
      // Unknown stamp (a newer app's): a marked circle so it can still be moved or removed.
      g.strokeStyle = "rgba(200, 40, 40, 0.8)";
      g.setLineDash([4, 3]);
      g.lineWidth = 2;
      g.beginPath();
      g.arc(0, 0, s * 0.8, 0, Math.PI * 2);
      g.stroke();
    }
  }
  g.restore();
}
