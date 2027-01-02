import assert from "node:assert/strict";
import test from "node:test";
import { applyTimeChip, hoursToNextMorning, restLine, timeChips } from "./time-chips.ts";

test("Next morning advances to the next 06:00 in whole hours, within the 1–24 h limit", () => {
  assert.equal(hoursToNextMorning(0), 6); // midnight → 06:00 today
  assert.equal(hoursToNextMorning(5 * 60 + 30), 1); // 05:30 → 06:30 (whole hours, at least 1)
  assert.equal(hoursToNextMorning(6 * 60), 24); // 06:00 → 06:00 tomorrow
  assert.equal(hoursToNextMorning(20 * 60), 10); // 20:00 → 06:00
  assert.equal(hoursToNextMorning(23 * 60 + 59), 7);
  for (let m = 0; m < 1440; m += 7) {
    const h = hoursToNextMorning(m);
    assert.ok(Number.isInteger(h) && h >= 1 && h <= 24, `${m}: ${h}`);
  }
});

test("Quick chips: +1 h, +4 h, Long rest 8 h with a long rest, Next morning", () => {
  assert.deepEqual(timeChips(20 * 60), [
    { label: "+1 h", hours: 1 },
    { label: "+4 h", hours: 4 },
    { label: "Long rest · 8 h", hours: 8, rest: "long" },
    { label: "Next morning", hours: 10 },
  ]);
});

// Desktop review T01: Long rest, then "+1 h", used to leave the long rest and everyone chosen
// for it while the hours fell to one.
test("a time-only chip leaves no earlier rest behind, and says which it cleared", () => {
  const party = ["bram", "mira", "rowan"];
  const [oneHour, , longRest] = timeChips(18 * 60);
  const rested = applyTimeChip(longRest, { rest: "none" }, party);
  assert.deepEqual(rested, { hours: 8, rest: "long", recipients: party, cleared: "" });
  const after = applyTimeChip(oneHour, { rest: rested.rest }, party);
  assert.deepEqual(after, { hours: 1, rest: "none", recipients: [], cleared: "Long rest" });
  // Nothing to clear, nothing said.
  assert.equal(applyTimeChip(oneHour, { rest: "none" }, party).cleared, "");
  // A short rest chosen by hand is cleared the same way.
  assert.equal(applyTimeChip(oneHour, { rest: "short" }, party).cleared, "Short rest");
  // The chip's recipients are a copy: editing them never changes the party list.
  rested.recipients.pop();
  assert.equal(party.length, 3);
});

test("the preview names the rest and who gets it", () => {
  assert.equal(restLine("none", ["Bram"]), "No rest.");
  assert.equal(restLine("long", []), "Long rest: nobody chosen.");
  assert.equal(restLine("short", ["Bram"]), "Short rest: Bram.");
  assert.equal(restLine("long", ["Bram", "Mira"]), "Long rest: Bram and Mira.");
  assert.equal(restLine("long", ["Bram", "Mira", "Rowan"]), "Long rest: Bram, Mira and Rowan.");
});
