// Session journal import (owner, 2026-12-05: "Add a way to import session journal entries").
// A DM's own session write-ups (a Google Doc exported as PDF or text, a Markdown file, pasted
// text) become ordinary Session journal entries, one per session. Nothing here knows any
// campaign: it finds headings shaped like "Session 4: The Runestone 9/17/25" and keeps the words
// under each one exactly as written. The file is read on the device; only the entries the DM
// keeps are sent, as `journal-note` commands (journal-notes.tsx, session-journal-import.tsx).

/** The `journal-note` command's limits (commands.ts). */
export const JOURNAL_TITLE_MAX = 100;
export const JOURNAL_TEXT_MAX = 12000;
/** One import: enough for years of weekly sessions; larger documents are imported in parts. */
export const IMPORT_MAX_ENTRIES = 200;
/** Commands per shared-room batch (cloud.server.ts accepts up to 100 per batch). */
export const IMPORT_BATCH_SIZE = 50;

export type ImportedSession = {
  /** Stable within one parse: "s12", "s8-13", "note-2". */
  key: string;
  kind: "session" | "note";
  /** First session number (sessions only); `last` for "Sessions 8-13" style headings. */
  number?: number;
  last?: number;
  /** The heading's title words, without "Session 4:" and the date. */
  name: string;
  /** The heading line as written. */
  heading: string;
  /** ISO date (YYYY-MM-DD) when the heading carries one. */
  date?: string;
  /** The text under the heading, paragraphs kept, wrapped lines joined. */
  text: string;
};

export type SessionImport = {
  sessions: ImportedSession[];
  /** Text before the first heading (a cast list, a campaign introduction). */
  preface: string;
  warnings: string[];
};

const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];
const NUMERIC_DATE = /(?<!\d)(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/;
const WORDED_DATE = new RegExp(
  `(${MONTHS.join("|")}|sept|${MONTHS.map((m) => m.slice(0, 3)).join("|")})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})`,
  "i",
);
// "Session 4: Title", "Session 4 - Title", "Session 4. Title", "Session 4 (Title)", "SESSION 4".
const SESSION_HEADING = /^\s*(?:#{1,6}\s*)?session\s+(\d{1,4})(?:\s*[:.\-–—)]\s*|\s+(?=\S)|\s*$)(.*)$/i;
// "Sessions 8-13 Overview …", "Sessions 8 to 13": a note about several sessions, not a session.
const RANGE_HEADING = /^\s*(?:#{1,6}\s*)?sessions\s+(\d{1,4})\s*(?:[-–—]|to|through)\s*(\d{1,4})\b(.*)$/i;

function pad(n: number) {
  return String(n).padStart(2, "0");
}
/** A date in a heading: 7/16/25 and 07/16/2025 (US order, as typed), or "July 16, 2025". */
export function headingDate(text: string): { date: string; matched: string } | undefined {
  const worded = WORDED_DATE.exec(text);
  if (worded) {
    const month = MONTHS.findIndex((m) => m.startsWith(worded[1]!.toLowerCase().slice(0, 3))) + 1;
    const day = Number(worded[2]);
    if (month >= 1 && day >= 1 && day <= 31) return { date: `${worded[3]}-${pad(month)}-${pad(day)}`, matched: worded[0] };
  }
  const numeric = NUMERIC_DATE.exec(text);
  if (!numeric) return undefined;
  const month = Number(numeric[1]),
    day = Number(numeric[2]);
  const year = numeric[3]!.length === 2 ? 2000 + Number(numeric[3]) : Number(numeric[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  return { date: `${year}-${pad(month)}-${pad(day)}`, matched: numeric[0] };
}

function cleanName(raw: string) {
  return raw
    .replace(/^[\s:.\-–—]+|[\s:.\-–—,]+$/g, "")
    .replace(/^\((.*)\)$/, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Joins lines a PDF or a plain-text export wrapped mid-sentence back into paragraphs. A blank
 * line, a form feed (page break) between finished sentences, a list item or a short line that
 * ends a sentence starts a new paragraph; everything else continues the paragraph.
 */
export function reflow(lines: string[]): string {
  const paragraphs: string[] = [];
  let current = "";
  const widths = lines.map((l) => l.trim().length).filter((n) => n > 0).sort((a, b) => a - b);
  const typical = widths[Math.floor(widths.length * 0.75)] ?? 80;
  const flush = () => {
    if (current.trim()) paragraphs.push(current.trim());
    current = "";
  };
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const trimmed = raw.trim();
    if (!trimmed) {
      // A page break (form feed) mid-sentence continues the paragraph on the next page.
      if (raw.includes("\f") && current && !/[.!?:"”')\]]$/.test(current)) continue;
      flush();
      continue;
    }
    if (/^([-*•●▪◦]|\d{1,3}[.)])\s+/.test(trimmed)) {
      flush();
      current = trimmed;
      continue;
    }
    current = !current
      ? trimmed
      : current.endsWith("-") && /^[a-z]/.test(trimmed) && !current.endsWith(" -")
        ? current.slice(0, -1) + trimmed // A word hyphenated across lines.
        : `${current} ${trimmed}`;
    if (/[.!?:"”')\]]$/.test(trimmed) && trimmed.length < typical * 0.8) flush();
    // A short line with no closing punctuation before a capitalised line is a subheading
    // ("Act I", "Downtime"): keep it on its own line.
    else if (
      trimmed.length < typical * 0.6 &&
      !/[,;\-–—]$/.test(trimmed) &&
      /^[A-Z"“]/.test(lines[i + 1]?.trim() ?? "") &&
      current === trimmed
    )
      flush();
  }
  flush();
  return paragraphs.join("\n\n");
}

/**
 * Finds the session headings in a document's text and the words under each. Unrecognized
 * documents return no sessions and a warning; nothing is guessed.
 */
export function parseSessionDocument(text: string): SessionImport {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\f/g, "\n\f\n").split("\n");
  const blocks: { head?: Omit<ImportedSession, "text" | "key">; lines: string[] }[] = [{ lines: [] }];
  for (const line of lines) {
    const range = RANGE_HEADING.exec(line);
    const session = !range && SESSION_HEADING.exec(line);
    const words = (range?.[3] ?? (session ? session[2] : "") ?? "").trim();
    // A heading is a short line; "session ended there." inside a paragraph is not one.
    const heading = (range || session) && line.trim().length <= 160 && !/[.!?]$/.test(words.replace(/\(.*\)$/, "").trim() || "x");
    if (range && heading) {
      const date = headingDate(words);
      blocks.push({
        head: {
          kind: "note",
          number: Number(range[1]),
          last: Number(range[2]),
          name: cleanName(line.replace(/^\s*#{1,6}\s*/, "")),
          heading: line.trim(),
          ...(date ? { date: date.date } : {}),
        },
        lines: [],
      });
    } else if (session && heading) {
      const date = headingDate(words);
      const name = cleanName(date ? words.replace(date.matched, "") : words);
      blocks.push({
        head: {
          kind: "session",
          number: Number(session[1]),
          name,
          heading: line.trim(),
          ...(date ? { date: date.date } : {}),
        },
        lines: [],
      });
    } else blocks.at(-1)!.lines.push(line);
  }
  const [prefaceBlock, ...headed] = blocks;
  const warnings: string[] = [];
  const seen = new Map<number, number>();
  const sessions = headed.map((b, index): ImportedSession => {
    const head = b.head!;
    let key = head.kind === "note" ? `note-${index}` : `s${head.number}`;
    if (head.kind === "session") {
      const count = (seen.get(head.number!) ?? 0) + 1;
      seen.set(head.number!, count);
      if (count > 1) {
        key = `s${head.number}-${count}`;
        warnings.push(`Session ${head.number} appears ${count} times; each is listed so you can choose.`);
      }
    }
    return { ...head, key, text: reflow(b.lines) };
  });
  if (!sessions.some((s) => s.kind === "session"))
    warnings.push('No session headings were found. Each session should start on its own line, like "Session 4: The Runestone 9/17/25".');
  const numbers = sessions.filter((s) => s.kind === "session").map((s) => s.number!);
  for (let i = 1; i < numbers.length; i++)
    if (numbers[i]! < numbers[i - 1]!)
      warnings.push(`Session ${numbers[i]} comes after session ${numbers[i - 1]} in the document; entries keep the document's order.`);
  if (sessions.length > IMPORT_MAX_ENTRIES)
    warnings.push(`Only the first ${IMPORT_MAX_ENTRIES} headings can be imported at once; import the rest from a second file.`);
  return { sessions: sessions.slice(0, IMPORT_MAX_ENTRIES), preface: reflow(prefaceBlock!.lines), warnings };
}

/** "Session 4: The Runestone", within the journal's 100-character title. */
export function entryTitle(
  s: Pick<ImportedSession, "kind" | "number" | "last" | "name" | "heading"> & { title?: string },
  part?: { index: number; count: number },
) {
  // `title`: the DM's own title from the review (kept as typed; parts still get their suffix).
  const base = s.title?.trim()
    ? s.title.trim()
    : s.kind === "note"
      ? s.name || s.heading
      : s.name
        ? `Session ${s.number}: ${s.name}`
        : `Session ${s.number}`;
  const suffix = part && part.count > 1 ? ` (part ${part.index} of ${part.count})` : "";
  const room = JOURNAL_TITLE_MAX - suffix.length;
  return (base.length > room ? `${base.slice(0, room - 1).trimEnd()}…` : base) + suffix;
}

/** "Played July 16, 2025" in the entry's own words, so the date survives in every journal view. */
export function playedLine(date?: string) {
  if (!date) return "";
  const [y, m, d] = date.split("-").map(Number);
  const month = MONTHS[(m ?? 1) - 1]!;
  return `Played ${month[0]!.toUpperCase()}${month.slice(1)} ${d}, ${y}`;
}

/** Splits text over the journal's 12,000-character limit at paragraph breaks (then sentences). */
export function splitText(text: string, max = JOURNAL_TEXT_MAX): string[] {
  if (text.length <= max) return [text];
  const parts: string[] = [];
  let current = "";
  const pieces = text.split(/\n\n/).flatMap((p) => (p.length <= max ? [p] : p.match(new RegExp(`[^]{1,${max}}(?=\\s|$)`, "g")) ?? [p]));
  for (const piece of pieces) {
    if (current && current.length + 2 + piece.length > max) {
      parts.push(current);
      current = piece;
    } else current = current ? `${current}\n\n${piece}` : piece;
  }
  if (current) parts.push(current);
  return parts;
}

export type ImportChoice = Pick<ImportedSession, "kind" | "number" | "last" | "name" | "heading" | "date" | "text"> & {
  title?: string;
};
/** The `journal-note` commands for the chosen sessions, in document order, with stable IDs. */
export function importCommands(
  chosen: ImportChoice[],
  options: { importId: string; visibility: "dm" | "party" },
) {
  return chosen.flatMap((s, index) => {
    const played = playedLine(s.date);
    const body = played ? `${played}\n\n${s.text}` : s.text;
    const parts = splitText(body.trim());
    return parts.map((text, p) => ({
      // One ID per entry, fixed when the preview is built: a retried batch applies each once.
      id: `jimport-${options.importId}-${index}-${p}`.slice(0, 120),
      kind: "journal-note" as const,
      title: entryTitle(s, { index: p + 1, count: parts.length }),
      text,
      visibility: options.visibility,
      purseId: "",
      reportIds: [] as string[],
    }));
  });
}

/** Splits commands into shared-room batches. */
export function importBatches<T>(commands: T[], size = IMPORT_BATCH_SIZE): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < commands.length; i += size) batches.push(commands.slice(i, i + size));
  return batches;
}
