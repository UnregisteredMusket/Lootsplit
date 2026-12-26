/**
 * Words for the price modifiers' slider positions (owner, 2026-12-26: "The sliders indicate
 * percentages but it doesn't make sense. "55% war" could be replaced with a keyword like
 * "Regional Conflict" whereas 100% could say "Total War" … The other sliders could use the same
 * rework"). Each slider moves in quarter steps from 0 to 2 (Inflation: 0.5 to 2.5), so each step
 * has a name. The numbers behind them are unchanged: these are labels for the same settings.
 */
export type LevelKey = "shortage" | "war" | "plague" | "roads" | "scarcity";

export const LEVELS: Record<LevelKey, readonly string[]> = {
  // Index = value × 4 (0, 0.25 … 2).
  shortage: ["Well stocked", "A few gaps", "Thin shelves", "Tight supply", "Shortage", "Serious shortage", "Severe shortage", "Bare shelves", "Famine"],
  war: ["Peace", "Unrest", "Border skirmishes", "Raids and banditry", "Regional conflict", "War declared", "Open war", "War at the gates", "Total war"],
  plague: ["Healthy", "Coughs going around", "Sickness in town", "Spreading illness", "Outbreak", "Epidemic", "Plague", "Plague and quarantine", "Pestilence"],
  roads: ["Roads shut", "Nearly cut off", "Few caravans", "Slow trade", "Normal traffic", "Steady trade", "Busy roads", "Bustling trade", "Crossroads of the realm"],
  scarcity: ["Rarity ignored", "Barely felt", "Mild", "Moderate", "Standard", "Pronounced", "High", "Very high", "Extreme"],
};

/** The word for a quarter-step slider value. */
export function levelName(key: LevelKey, value: number): string {
  const list = LEVELS[key];
  return list[Math.max(0, Math.min(list.length - 1, Math.round(value * 4)))]!;
}

/** Inflation from 0.5 (prices halved) to 2.5 (two and a half times). */
export function inflationName(value: number): string {
  if (value < 0.7) return "Deflation";
  if (value < 0.95) return "Falling prices";
  if (value <= 1.05) return "Stable coin";
  if (value < 1.3) return "Rising prices";
  if (value < 1.6) return "High inflation";
  if (value < 2) return "Runaway inflation";
  return "Hyperinflation";
}

/** "Prices × 1.5" in plain words, for the inflation slider's hint. */
export function inflationHint(value: number): string {
  if (Math.abs(value - 1) < 0.001) return "Prices as listed";
  const r = Math.round(value * 100) / 100;
  return value < 1 ? `Prices at ${r} of their list value` : `Prices ${r} times their list value`;
}
