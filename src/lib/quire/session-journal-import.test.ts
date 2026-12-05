// Session journal import: invented sample documents only (nothing from a real campaign).
import test from "node:test";
import assert from "node:assert/strict";
import {
  entryTitle,
  headingDate,
  importBatches,
  importCommands,
  JOURNAL_TEXT_MAX,
  parseSessionDocument,
  reflow,
  splitText,
} from "./session-journal-import.ts";

const sample = [
  "Cast",
  "",
  "Tilda Brightwater (played by Sam)",
  "A cartographer who maps every cave she",
  "falls into.",
  "",
  "Session 1: The Lantern Road 3/4/25",
  "",
  "The party left Millbrook at dawn and followed the lantern road north. By noon",
  "they found the toll bridge broken and paid a ferryman two silver to cross.",
  "The session ended there.",
  "",
  "Session 2 - Under the Mill 03/11/2025",
  "Tilda found a hidden hatch beneath the mill wheel.",
  "\f",
  "Session 3: A Quiet Week",
  "Nobody left town.",
  "",
  "Sessions 4-6 Overview (written from memory)",
  "",
  "Session 4: The Fair April 2, 2025",
  "Games, pies and a stolen goose.",
  "",
  "session ended there.",
].join("\n");

test("finds session headings, their dates and the words under each", () => {
  const parsed = parseSessionDocument(sample);
  assert.deepEqual(
    parsed.sessions.map((s) => [s.kind, s.number, s.name, s.date ?? null]),
    [
      ["session", 1, "The Lantern Road", "2025-03-04"],
      ["session", 2, "Under the Mill", "2025-03-11"],
      ["session", 3, "A Quiet Week", null],
      ["note", 4, "Sessions 4-6 Overview (written from memory)", null],
      ["session", 4, "The Fair", "2025-04-02"],
    ],
  );
  assert.match(parsed.preface, /^Cast\n\nTilda Brightwater \(played by Sam\)/);
  // Wrapped lines are joined into one paragraph.
  assert.equal(
    parsed.sessions[0]!.text,
    "The party left Millbrook at dawn and followed the lantern road north. By noon they found the toll bridge broken and paid a ferryman two silver to cross. The session ended there.",
  );
  // A blank line keeps paragraphs apart.
  assert.equal(parseSessionDocument("Session 1: A\nOne.\n\nTwo.").sessions[0]!.text, "One.\n\nTwo.");
  // "session ended there." inside a session is text, not a heading.
  assert.match(parsed.sessions[4]!.text, /session ended there\.$/);
  assert.deepEqual(parsed.warnings, []);
});

test("dates: US numeric order with two- or four-digit years, or a month name", () => {
  assert.equal(headingDate("The Sunken Bell 05/13/26")?.date, "2026-05-13");
  assert.equal(headingDate("x 7/16/25")?.date, "2025-07-16");
  assert.equal(headingDate("Played on Sept 3rd, 2024")?.date, "2024-09-03");
  assert.equal(headingDate("13/40/25"), undefined);
  assert.equal(headingDate("No date here"), undefined);
});

test("a document without session headings imports nothing and says why", () => {
  const parsed = parseSessionDocument("Chapter One\nIt was a dark and stormy night.");
  assert.equal(parsed.sessions.length, 0);
  assert.match(parsed.warnings[0]!, /No session headings were found/);
});

test("repeated and out-of-order session numbers are kept and flagged", () => {
  const parsed = parseSessionDocument("Session 2: B\nx\nSession 1: A\ny\nSession 1: A again\nz");
  assert.deepEqual(parsed.sessions.map((s) => s.key), ["s2", "s1", "s1-2"]);
  assert.equal(parsed.warnings.length, 2);
});

test("titles fit the journal and each entry starts with the played date", () => {
  const parsed = parseSessionDocument(sample);
  const commands = importCommands(parsed.sessions.filter((s) => s.kind === "session"), {
    importId: "abc",
    visibility: "party",
  });
  assert.deepEqual(
    commands.map((c) => c.title),
    ["Session 1: The Lantern Road", "Session 2: Under the Mill", "Session 3: A Quiet Week", "Session 4: The Fair"],
  );
  assert.match(commands[0]!.text, /^Played March 4, 2025\n\nThe party left Millbrook/);
  assert.equal(commands[2]!.text, "Nobody left town.");
  assert.ok(commands.every((c) => c.kind === "journal-note" && c.visibility === "party" && c.purseId === ""));
  // Stable IDs: retrying the same preview sends the same IDs.
  assert.deepEqual(
    commands.map((c) => c.id),
    importCommands(parsed.sessions.filter((s) => s.kind === "session"), { importId: "abc", visibility: "party" }).map((c) => c.id),
  );
  const long = entryTitle({ kind: "session", number: 7, name: "x".repeat(150), heading: "" }, { index: 2, count: 3 });
  assert.ok(long.length <= 100 && long.endsWith(" (part 2 of 3)"));
});

test("a session longer than one journal entry is split at paragraph breaks into numbered parts", () => {
  const paragraph = "word ".repeat(500).trim();
  const text = Array.from({ length: 12 }, () => paragraph).join("\n\n");
  const parts = splitText(text);
  assert.ok(parts.length > 1);
  assert.ok(parts.every((p) => p.length <= JOURNAL_TEXT_MAX));
  assert.equal(parts.join("\n\n"), text);
  const commands = importCommands([{ kind: "session", number: 9, name: "Long", heading: "", text }], {
    importId: "x",
    visibility: "dm",
  });
  assert.equal(commands.length, parts.length);
  assert.equal(commands[0]!.title, `Session 9: Long (part 1 of ${parts.length})`);
});

test("pages that break mid-sentence are joined; hyphenated words are rejoined", () => {
  assert.equal(reflow(["The river was cold and", "\f", "deep. They swam any-", "way."]), "The river was cold and deep. They swam anyway.");
});

test("batches stay under the shared room's 100-command limit", () => {
  const batches = importBatches(Array.from({ length: 120 }, (_, i) => i));
  assert.deepEqual(batches.map((b) => b.length), [50, 50, 20]);
});

test("a short subheading inside a session stays on its own line", () => {
  const typical = "The road wound north through the hills and the party kept a steady pace all day long.";
  const text = parseSessionDocument(["Session 5: Fair", "Part One", typical, typical, "Done."].join("\n")).sessions[0]!.text;
  assert.match(text, /^Part One\n\nThe road wound north/);
});
