/**
 * Session Time quick chips (design Q6): they fill the existing "Hours to advance" form (and, for
 * Long rest, the rest choice); the DM still reviews the preview and approves the same
 * `session-time` command. Nothing advances on a tap.
 */
export type TimeChip = { label: string; hours: number; rest?: "long" };

/** The morning hour "Next morning" lands on. */
export const MORNING_MINUTE = 6 * 60;

/** Whole hours from `minuteOfDay` to the next 06:00 (today if before it), between 1 and 24. */
export function hoursToNextMorning(minuteOfDay: number): number {
  const minute = Math.min(1439, Math.max(0, Math.floor(minuteOfDay)));
  const target = minute < MORNING_MINUTE ? MORNING_MINUTE : 1440 + MORNING_MINUTE;
  return Math.min(24, Math.max(1, Math.ceil((target - minute) / 60)));
}

export function timeChips(minuteOfDay: number): TimeChip[] {
  return [
    { label: "+1 h", hours: 1 },
    { label: "+4 h", hours: 4 },
    { label: "Long rest · 8 h", hours: 8, rest: "long" },
    { label: "Next morning", hours: hoursToNextMorning(minuteOfDay) },
  ];
}

export type Rest = "none" | "short" | "long";
const REST_NAME: Record<Exclude<Rest, "none">, string> = { short: "Short rest", long: "Long rest" };

/**
 * What a tap on a chip leaves in the form. A chip is a whole choice: "Long rest · 8 h" sets the
 * rest for everyone with the party, and a time-only chip ("+1 h") sets no rest at all. A time-only
 * chip used to change the hours and keep an earlier long rest and its recipients, which the
 * preview did not show (desktop review T01). `cleared` names a rest the tap took away, so the
 * screen can say so; the DM can still choose a rest afterwards.
 */
export function applyTimeChip(chip: TimeChip, before: { rest: Rest }, everyone: string[]): { hours: number; rest: Rest; recipients: string[]; cleared: string } {
  if (chip.rest) return { hours: chip.hours, rest: chip.rest, recipients: [...everyone], cleared: "" };
  return { hours: chip.hours, rest: "none", recipients: [], cleared: before.rest === "none" ? "" : REST_NAME[before.rest] };
}

/** The rest this advance awards, in the preview's words: the kind and the names, or that there is none. */
export function restLine(rest: Rest, names: string[]): string {
  if (rest === "none") return "No rest.";
  if (!names.length) return `${REST_NAME[rest]}: nobody chosen.`;
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
  return `${REST_NAME[rest]}: ${list}.`;
}
