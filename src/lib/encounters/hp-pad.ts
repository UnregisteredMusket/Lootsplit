/**
 * Battle tracker: what the Enter key does to an HP adjustment (desktop review C01).
 *
 * Damage and Heal on a creature open the same number pad, and Enter always took the damage path,
 * so "Heal, 2, Enter" hurt the creature it was meant to heal. The pad now remembers the operation
 * it was opened with and Enter follows it. Opened from a row's HP, or typed into the HP adjustment
 * box, no operation has been chosen: Enter then changes nothing and asks for one. A focused Damage,
 * Heal or other button keeps its own action, and the surrounding key handler adds no second change.
 */
export type HpOperation = "damage" | "heal";
/** Where the keyboard focus is when Enter is pressed: a number key, any other button, or elsewhere. */
export type HpEnterFocus = "digit" | "button" | "none";
export type HpEnter =
  /** Apply the remembered operation once: -1 damages, 1 heals. */
  | { kind: "apply"; sign: 1 | -1 }
  /** No operation chosen: change nothing and say what to choose. */
  | { kind: "ask"; text: string }
  /** The focused button acts for itself; the handler does nothing. */
  | { kind: "button" }
  /** Nothing typed: nothing to do. */
  | { kind: "nothing" };

export const CHOOSE_OPERATION = "Choose Damage or Heal.";

export function hpEnter(operation: HpOperation | "", amount: number, focus: HpEnterFocus = "none"): HpEnter {
  if (focus === "button") return { kind: "button" };
  if (!(amount > 0)) return { kind: "nothing" };
  if (!operation) return { kind: "ask", text: CHOOSE_OPERATION };
  return { kind: "apply", sign: operation === "heal" ? 1 : -1 };
}

/** Which kind of focus a key event came from, for `hpEnter`. Number keys carry `data-pad-digit`. */
export function hpEnterFocus(target: { closest(selector: string): unknown } | null): HpEnterFocus {
  const button = target?.closest("button") as { hasAttribute(name: string): boolean } | null | undefined;
  if (!button) return "none";
  return button.hasAttribute("data-pad-digit") ? "digit" : "button";
}
