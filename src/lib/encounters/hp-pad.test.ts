import assert from "node:assert/strict";
import test from "node:test";
import { adjustHp } from "./tracker.ts";
import { CHOOSE_OPERATION, hpEnter, hpEnterFocus } from "./hp-pad.ts";

// Desktop review C01 and the handoff's worked examples: a wounded target at 3 of 7, the amount 2.
test("Enter follows the operation the pad was opened with, and a neutral pad asks instead of damaging", () => {
  const scout = { id: "scout", name: "Wounded scout", hp: 3, maxHp: 7 };
  const encounter = { combatants: [scout] } as Parameters<typeof adjustHp>[0];
  const after = (result: ReturnType<typeof hpEnter>) =>
    result.kind === "apply" ? adjustHp(encounter, ["scout"], result.sign * 2).combatants[0].hp : scout.hp;

  assert.deepEqual(hpEnter("heal", 2), { kind: "apply", sign: 1 });
  assert.equal(after(hpEnter("heal", 2)), 5, "Heal, 2, Enter ends at 5 of 7");
  assert.deepEqual(hpEnter("damage", 2), { kind: "apply", sign: -1 });
  assert.equal(after(hpEnter("damage", 2)), 1, "Damage, 2, Enter ends at 1 of 7");

  // Neutral: no adjustment, and the prompt names the two operations.
  assert.deepEqual(hpEnter("", 2), { kind: "ask", text: CHOOSE_OPERATION });
  assert.equal(after(hpEnter("", 2)), 3);
  assert.equal(CHOOSE_OPERATION, "Choose Damage or Heal.");

  // A focused button acts for itself, whatever the pad remembers: the handler adds nothing.
  assert.deepEqual(hpEnter("damage", 2, "button"), { kind: "button" });
  assert.deepEqual(hpEnter("", 2, "button"), { kind: "button" });
  // A focused number key (it was just clicked) does not type its digit again: Enter is the pad's.
  assert.deepEqual(hpEnter("heal", 2, "digit"), { kind: "apply", sign: 1 });
  assert.deepEqual(hpEnter("", 2, "digit"), { kind: "ask", text: CHOOSE_OPERATION });

  // Nothing typed: nothing happens, with or without an operation.
  assert.deepEqual(hpEnter("heal", 0), { kind: "nothing" });
  assert.deepEqual(hpEnter("", 0), { kind: "nothing" });
  assert.deepEqual(hpEnter("damage", Number.NaN), { kind: "nothing" });
});

test("the key handler tells a number key from any other focused button", () => {
  const el = (button: { digit: boolean } | null) => ({
    closest: (selector: string) => (selector === "button" && button ? { hasAttribute: (name: string) => name === "data-pad-digit" && button.digit } : null),
  });
  assert.equal(hpEnterFocus(el(null)), "none");
  assert.equal(hpEnterFocus(el({ digit: true })), "digit");
  assert.equal(hpEnterFocus(el({ digit: false })), "button");
  assert.equal(hpEnterFocus(null), "none");
});
