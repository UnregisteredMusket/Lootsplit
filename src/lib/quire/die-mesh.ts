/**
 * The compass die (design: claude/compass-home-design.md). A small flat-shaded drawing of a real
 * polyhedral die for an SVG: no WebGL, so it can sit in the compass, in the die button and under
 * a thumb. The thrown 3D dice (lib/dice/three-d-dice.ts) are separate and unchanged.
 */
type V3 = [number, number, number];
export type Quat = [number, number, number, number];

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => scale(a, 1 / (len(a) || 1));
const avg = (list: V3[]): V3 => scale(list.reduce(add, [0, 0, 0] as V3), 1 / list.length);

type Face = { ids: number[]; n: V3; c: V3; value: number; up: V3 };
export type DieMesh = { V: V3[]; faces: Face[] };

/** The convex hull's faces, each with its corners in order round the face. */
function hull(V: V3[]) {
  const faces: { ids: number[]; n: V3; c: V3 }[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < V.length; i++)
    for (let j = i + 1; j < V.length; j++)
      for (let k = j + 1; k < V.length; k++) {
        let n = cross(sub(V[j], V[i]), sub(V[k], V[i]));
        if (len(n) < 1e-7) continue;
        n = unit(n);
        const side = V.map((v) => dot(n, sub(v, V[i])));
        if (side.some((v) => v > 1e-6) && side.some((v) => v < -1e-6)) continue;
        if (side.some((v) => v > 1e-6)) n = scale(n, -1);
        const ids = side.map((d, z) => (Math.abs(d) < 1e-6 ? z : -1)).filter((z) => z >= 0);
        const key = ids.join(",");
        if (seen.has(key)) continue;
        seen.add(key);
        const c = avg(ids.map((z) => V[z]));
        const u = unit(sub(V[ids[0]], c));
        const w = cross(n, u);
        const at = (z: number) => Math.atan2(dot(sub(V[z], c), w), dot(sub(V[z], c), u));
        ids.sort((a, b) => at(a) - at(b));
        faces.push({ ids, n, c });
      }
  return faces;
}

function mesh(points: V3[], sides: number): DieMesh {
  const max = Math.max(...points.map(len));
  const V = points.map((v) => scale(v, 1 / max));
  const raw = hull(V);
  if (raw.length !== sides) throw new Error(`Invalid mesh d${sides}`);
  const opposite = (i: number) => raw.findIndex((f, k) => k !== i && dot(f.n, raw[i].n) < -0.999);
  const values: (number | null)[] = Array(sides).fill(null);
  if (sides === 10) {
    // A real d10: odd numbers round one pole, even round the other, opposite faces add up to 11.
    raw
      .map((_, i) => i)
      .filter((i) => raw[i].n[2] > 0)
      .sort((a, b) => Math.atan2(raw[a].n[1], raw[a].n[0]) - Math.atan2(raw[b].n[1], raw[b].n[0]))
      .forEach((i, k) => {
        values[i] = 2 * k + 1;
        const j = opposite(i);
        if (j >= 0) values[j] = 10 - 2 * k;
      });
  } else {
    let next = 1;
    for (let i = 0; i < sides; i++) {
      if (values[i] !== null) continue;
      const j = opposite(i);
      if (j >= 0 && values[j] === null) {
        values[i] = next;
        values[j] = sides + 1 - next;
        next++;
      }
    }
  }
  const missing = Array.from({ length: sides }, (_, i) => i + 1).filter((v) => !values.includes(v));
  const faces = raw.map((f, i) => {
    let up = f.ids[0];
    if (sides === 10)
      up = f.ids.reduce((best, z) => (len(sub(V[z], f.c)) > len(sub(V[best], f.c)) ? z : best), f.ids[0]);
    return { ...f, value: values[i] ?? (missing.shift() as number), up: unit(sub(V[up], f.c)) };
  });
  return { V, faces };
}

const PHI = (1 + Math.sqrt(5)) / 2;
const SIGNS = [-1, 1];
const cube: V3[] = [],
  ico: V3[] = [],
  dodeca: V3[] = [],
  anti: V3[] = [];
for (const a of SIGNS)
  for (const b of SIGNS) {
    ico.push([0, a, b * PHI], [a, b * PHI, 0], [b * PHI, 0, a]);
    dodeca.push([0, a / PHI, b * PHI], [a / PHI, b * PHI, 0], [b * PHI, 0, a / PHI]);
    for (const c of SIGNS) cube.push([a, b, c]);
  }
dodeca.push(...cube);
for (let i = 0; i < 5; i++)
  for (const z of SIGNS) {
    const a = (i * Math.PI * 2) / 5 + (z < 0 ? Math.PI / 5 : 0);
    anti.push([Math.cos(a), Math.sin(a), z * 0.48]);
  }
// The d10 (pentagonal trapezohedron) is the dual of a pentagonal antiprism.
const trapezohedron = hull(anti).map((f) => scale(f.n, 1 / dot(f.n, f.c)));

/** The dice the compass can show. A d100 is drawn as two d10s. */
export const COMPASS_DICE = [4, 6, 8, 10, 12, 20, 100] as const;
export type CompassDie = (typeof COMPASS_DICE)[number];
export const isCompassDie = (value: unknown): value is CompassDie => COMPASS_DICE.includes(value as CompassDie);

const MESHES: Record<number, DieMesh> = {
  4: mesh([[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]], 4),
  6: mesh(cube, 6),
  8: mesh([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], 8),
  10: mesh(trapezohedron, 10),
  12: mesh(dodeca, 12),
  20: mesh(ico, 20),
};
export const dieMesh = (sides: number): DieMesh => MESHES[sides === 100 ? 10 : sides] ?? MESHES[20];

export const quatAxis = (axis: V3, angle: number): Quat => {
  const a = scale(unit(axis), Math.sin(angle / 2));
  return [Math.cos(angle / 2), a[0], a[1], a[2]];
};
export function quatMul(a: Quat, b: Quat): Quat {
  const av: V3 = [a[1], a[2], a[3]],
    bv: V3 = [b[1], b[2], b[3]];
  const v = add(add(scale(bv, a[0]), scale(av, b[0])), cross(av, bv));
  return [a[0] * b[0] - dot(av, bv), v[0], v[1], v[2]];
}
const rotate = (v: V3, q: Quat): V3 => {
  const r = quatMul(quatMul(q, [0, v[0], v[1], v[2]]), [q[0], -q[1], -q[2], -q[3]]);
  return [r[1], r[2], r[3]];
};
function align(a: V3, b: V3): Quat {
  const d = dot(a, b);
  if (d < -0.99999) return quatAxis(Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0]), Math.PI);
  const c = cross(a, b);
  const n = Math.hypot(1 + d, c[0], c[1], c[2]) || 1;
  return [(1 + d) / n, c[0] / n, c[1] / n, c[2] / n];
}
/** The orientation that shows `value` upright and facing the viewer. */
export function faceUp(m: DieMesh, value: number): Quat {
  const face = m.faces.find((f) => f.value === value) ?? m.faces[0];
  const a = align(face.n, [0, 0, 1]);
  const e = rotate(face.up, a);
  return quatMul(quatAxis([0, 0, 1], Math.PI / 2 - Math.atan2(e[1], e[0])), a);
}
export function slerp(a: Quat, b: Quat, t: number): Quat {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  let to = b;
  if (d < 0) {
    to = [-b[0], -b[1], -b[2], -b[3]];
    d = -d;
  }
  const mix = (x: number, y: number): Quat => {
    const q: Quat = [a[0] * x + to[0] * y, a[1] * x + to[1] * y, a[2] * x + to[2] * y, a[3] * x + to[3] * y];
    const n = Math.hypot(...q) || 1;
    return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
  };
  if (d > 0.9995) return mix(1 - t, t);
  const th = Math.acos(Math.min(1, d));
  return mix(Math.sin((1 - t) * th) / Math.sin(th), Math.sin(t * th) / Math.sin(th));
}

export type DrawnFace = {
  /** The face outline, "x,y x,y …". */
  points: string;
  /** The same outline drawn slightly inside it, for the bevel line. */
  inset: string;
  fill: string;
  label: string;
  /** matrix(a b c d e f) that lays the number flat on the face. */
  matrix: string;
  fontSize: number;
  opacity: number;
};
const LIGHT = unit([-0.6, 0.8, 1]);
const n2 = (v: number) => Number(v.toFixed(2));

/**
 * The visible faces of a die, back to front, for drawing into an SVG centred on 0,0.
 * `mode` draws a d10 as the tens ("00"–"90") or units ("0"–"9") die of a d100.
 */
export function drawDie(m: DieMesh, q: Quat, size = 54, mode: "normal" | "tens" | "ones" = "normal"): DrawnFace[] {
  const pts = m.V.map((v) => rotate(v, q));
  const sides = m.faces.length;
  const fontSize = ((sides === 20 ? 20 : sides === 4 ? 23 : 26) * size) / 54;
  return m.faces
    .map((f) => ({ f, nr: rotate(f.n, q) }))
    .filter((x) => x.nr[2] > 0.004)
    .sort((a, b) => a.nr[2] - b.nr[2])
    .map(({ f, nr }) => {
      const p = f.ids.map((i) => pts[i]);
      const c = avg(p);
      const lit = Math.max(0.02, dot(nr, LIGHT));
      const up = rotate(f.up, q),
        right = rotate(cross(f.up, f.n), q);
      const v = f.value;
      const label =
        mode === "tens"
          ? String((v % 10) * 10).padStart(2, "0")
          : mode === "ones"
            ? String(v % 10)
            : // A 6 and a 9 are told apart by a dot, as on a real die.
              sides >= 8 && (v === 6 || v === 9)
              ? `${v}.`
              : String(v);
      return {
        points: p.map((x) => `${n2(x[0] * size)},${n2(-x[1] * size)}`).join(" "),
        inset: p
          .map((x) => `${n2((c[0] + (x[0] - c[0]) * 0.91) * size)},${n2(-(c[1] + (x[1] - c[1]) * 0.91) * size)}`)
          .join(" "),
        fill: `rgb(${Math.round(172 + 78 * lit)},${Math.round(152 + 82 * lit)},${Math.round(112 + 88 * lit)})`,
        label,
        matrix: `matrix(${n2(right[0])} ${n2(-right[1])} ${n2(-up[0])} ${n2(up[1])} ${n2(c[0] * size)} ${n2(-c[1] * size)})`,
        fontSize: n2(fontSize),
        opacity: n2(Math.min(1, nr[2] * 3)),
      };
    });
}
