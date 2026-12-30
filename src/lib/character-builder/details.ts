/**
 * A character's personal details (owner, 2026-12-29: "The builder doesn't allow the user to fill
 * out alignment, ideals, bonds, player name, flaws, or personality traits").
 *
 * The sheet keeps them as labelled lines in its Personality & background text ("Alignment: Lawful
 * Good", "Trait: …"), the way the quick character's story seed and an imported sheet already
 * write theirs. No stored field is added, so an older app reads them as the text they are, and
 * the player can keep changing them in that box on the sheet.
 */
export const ALIGNMENTS = [
  "Lawful Good",
  "Neutral Good",
  "Chaotic Good",
  "Lawful Neutral",
  "Neutral",
  "Chaotic Neutral",
  "Lawful Evil",
  "Neutral Evil",
  "Chaotic Evil",
  "Unaligned",
] as const;

export type DetailKey = "player" | "alignment" | "trait" | "ideal" | "bond" | "flaw";
/** The details in the order their lines are written; `label` is what a form and a sheet call it. */
export const DETAILS: readonly { key: DetailKey; line: string; label: string; max: number }[] = [
  { key: "player", line: "Player", label: "Player name", max: 60 },
  { key: "alignment", line: "Alignment", label: "Alignment", max: 40 },
  { key: "trait", line: "Trait", label: "Personality traits", max: 300 },
  { key: "ideal", line: "Ideal", label: "Ideals", max: 300 },
  { key: "bond", line: "Bond", label: "Bonds", max: 300 },
  { key: "flaw", line: "Flaw", label: "Flaws", max: 300 },
];
export type Details = Record<DetailKey, string> & {
  /** Every other line (a story seed's hook, a backstory, the player's own notes). */
  rest: string;
};

// A line's label as people write it: "Trait", "Traits", "Personality traits", "Player name" …
const LABEL = /^(player(?: name)?|alignment|(?:personality )?traits?|ideals?|bonds?|flaws?)\s*:\s*(.*)$/i;
const keyOf = (label: string): DetailKey => {
  const l = label.toLowerCase();
  if (l.startsWith("player")) return "player";
  if (l === "alignment") return "alignment";
  if (l.includes("trait")) return "trait";
  return l.replace(/s$/, "") as DetailKey;
};

/** The details in a sheet's Personality & background text. A label written twice adds a line. */
export function detailsOf(text: string): Details {
  const out: Details = { player: "", alignment: "", trait: "", ideal: "", bond: "", flaw: "", rest: "" };
  const rest: string[] = [];
  for (const line of (text ?? "").split("\n")) {
    const m = LABEL.exec(line.trim());
    if (!m) {
      rest.push(line);
      continue;
    }
    const key = keyOf(m[1]!);
    const value = m[2]!.trim();
    if (value) out[key] = out[key] ? `${out[key]}\n${value}` : value;
  }
  out.rest = rest.join("\n").trim();
  return out;
}

/** One detail as its labelled lines ("Trait: …" on every line), or "" when it is empty. */
export function detailLines(key: DetailKey, value: string): string {
  const line = DETAILS.find((d) => d.key === key)!.line;
  return (value ?? "")
    .split("\n")
    .map((v) => v.trim())
    .filter(Boolean)
    .map((v) => `${line}: ${v}`)
    .join("\n");
}

/** That text with one detail changed: the labelled lines first, in a fixed order, then the rest. */
export function withDetail(text: string, key: DetailKey, value: string): string {
  const now = { ...detailsOf(text), [key]: value };
  const lines = DETAILS.map((d) => detailLines(d.key, now[d.key])).filter(Boolean);
  return [...lines, ...(now.rest ? [now.rest] : [])].join("\n");
}

/**
 * A new story (another story seed, another quick character) with the player name and the
 * alignment the old one held: those two are set by the player, never drawn.
 */
export function keepSetDetails(next: string, previous: string): string {
  const was = detailsOf(previous);
  let text = next;
  if (was.player) text = withDetail(text, "player", was.player);
  if (was.alignment) text = withDetail(text, "alignment", was.alignment);
  return text;
}
