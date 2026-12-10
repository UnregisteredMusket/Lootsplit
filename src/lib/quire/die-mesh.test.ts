import assert from "node:assert/strict";
import test from "node:test";
import { COMPASS_DICE, dieMesh, drawDie, faceUp, isCompassDie, quatAxis, slerp } from "./die-mesh.ts";

test("every die has one face per number", () => {
  for (const sides of [4, 6, 8, 10, 12, 20]) {
    const values = dieMesh(sides).faces.map((f) => f.value).sort((a, b) => a - b);
    assert.deepEqual(values, Array.from({ length: sides }, (_, i) => i + 1), `d${sides}`);
  }
  assert.equal(dieMesh(100), dieMesh(10), "a d100 is two d10s");
  assert.equal(dieMesh(7), dieMesh(20), "an unknown die falls back to the d20");
});

test("opposite faces add up as on real dice", () => {
  for (const sides of [6, 8, 10, 12, 20]) {
    const { faces } = dieMesh(sides);
    for (const f of faces) {
      const other = faces.find((g) => g !== f && f.n[0] * g.n[0] + f.n[1] * g.n[1] + f.n[2] * g.n[2] < -0.999);
      assert.ok(other, `d${sides} face ${f.value} has an opposite`);
      assert.equal(f.value + other.value, sides + 1, `d${sides} face ${f.value}`);
    }
  }
});

test("the chosen number faces the viewer, drawn last and upright", () => {
  for (const sides of [4, 6, 8, 10, 12, 20]) {
    const m = dieMesh(sides);
    for (const value of [1, sides]) {
      const drawn = drawDie(m, faceUp(m, value));
      const top = drawn[drawn.length - 1];
      assert.equal(Number.parseInt(top.label, 10), value, `d${sides} shows ${value}`);
      assert.equal(top.opacity, 1);
      const [a, b, c, d] = top.matrix.slice(7, -1).split(" ").map(Number);
      assert.ok(Math.abs(a - 1) < 0.02 && Math.abs(d - 1) < 0.02 && Math.abs(b) < 0.02 && Math.abs(c) < 0.02, `d${sides} ${value} upright: ${top.matrix}`);
    }
  }
});

test("a 6 and a 9 carry a dot; percentile dice read 00–90 and 0–9", () => {
  const m = dieMesh(10);
  assert.equal(drawDie(m, faceUp(m, 6)).at(-1)?.label, "6.");
  assert.equal(drawDie(dieMesh(6), faceUp(dieMesh(6), 6)).at(-1)?.label, "6");
  assert.equal(drawDie(m, faceUp(m, 10), 30, "tens").at(-1)?.label, "00");
  assert.equal(drawDie(m, faceUp(m, 7), 30, "tens").at(-1)?.label, "70");
  assert.equal(drawDie(m, faceUp(m, 10), 30, "ones").at(-1)?.label, "0");
});

test("drawing never produces a broken number", () => {
  const m = dieMesh(20);
  for (let i = 0; i < 40; i++) {
    const q = slerp(faceUp(m, 1), quatAxis([0.3, 0.9, 0.2], i), i / 40);
    for (const f of drawDie(m, q)) assert.ok(!/NaN|Infinity/.test(f.points + f.inset + f.matrix + f.fill));
  }
});

test("the dice list", () => {
  assert.deepEqual([...COMPASS_DICE], [4, 6, 8, 10, 12, 20, 100]);
  assert.ok(isCompassDie(12) && !isCompassDie(7) && !isCompassDie("20"));
});

test("compass settings: on unless Classic UI mode was chosen, and bad saved values fall back", async () => {
  const { compassPrefsFrom: normalizePrefs, DEFAULT_COMPASS_PREFS } = await import("./compass-prefs.ts");
  assert.equal(DEFAULT_COMPASS_PREFS.compassHome, true);
  assert.equal(normalizePrefs({ compassHome: false }).compassHome, false, "Classic UI mode is kept");
  assert.deepEqual(normalizePrefs(null), DEFAULT_COMPASS_PREFS);
  const kept = normalizePrefs({ compassHome: true, compassDial: false, compassSide: "left", compassDie: 12 });
  assert.deepEqual([kept.compassHome, kept.compassDial, kept.compassSide, kept.compassDie], [true, false, "left", 12]);
  const bad = normalizePrefs({ compassHome: "yes", compassSide: "top", compassDie: 7 });
  assert.deepEqual([bad.compassHome, bad.compassDial, bad.compassSide, bad.compassDie], [true, true, "center", 20]);
});
