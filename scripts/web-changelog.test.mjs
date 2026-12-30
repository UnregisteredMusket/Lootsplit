import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AUDIENCES,
  HISTORY_FILE,
  OPT_OUT_LABEL,
  collectEntries,
  CONFIRM_AT_ONCE,
  confirmDeploys,
  forPage,
  historyProblems,
  isUserVisible,
  noteCommits,
  noteProblems,
  pullRequestDecision,
  readNotes,
  stampNotes,
  VAGUE_OPENERS,
  withoutBookkeeping,
} from "./web-changelog.mjs";

const history = JSON.parse(readFileSync(HISTORY_FILE, "utf8"));
const note = (title) => ({ title, summary: `${title} summary.`, items: [`${title} item.`] });

test("committed history and pending notes are valid and public-safe", () => {
  assert.deepEqual(historyProblems(history), []);
  readNotes(); // throws on any invalid note
  // Backfilled history runs from the October 7 release without gaps in its dates' order.
  const dates = history.map((entry) => entry.date);
  assert.deepEqual([...dates].sort(), dates);
  assert.equal(history[0].commit, "fb776325721f940143bc0c1bd3aadb3e147aa95d");
  assert.ok(history.length >= 14);
});

test("notes reject private or unhelpful content", () => {
  assert.deepEqual(noteProblems(note("Even coin splits")), []);
  assert.match(noteProblems({ ...note("x"), items: [] }).join(), /1 to 10/);
  assert.match(noteProblems({ ...note("x"), summary: "Mail owner@example.com" }).join(), /email/);
  assert.deepEqual(
    noteProblems({ ...note("x"), summary: "Write to support@lootsplitter.com." }),
    [],
  );
  assert.match(noteProblems({ ...note("x"), items: ["Fixes #123"] }).join(), /PR number/);
  assert.match(noteProblems({ ...note("x"), items: ["a".repeat(40) + " token"] }).join(), /token/);
  assert.match(noteProblems({ ...note("x"), commit: "abc" }).join(), /unknown fields/);
  assert.match(noteProblems({ ...note("x"), title: "t".repeat(81) }).join(), /limit 80/);
});

test("history rejects entries without deployed evidence", () => {
  const [entry] = history;
  assert.match(historyProblems([{ ...entry, commit: "fb77632" }]).join(), /full deployed commit/);
  assert.match(historyProblems([entry, entry]).join(), /unique id/);
  assert.match(historyProblems([{ ...entry, date: "2026-02-30" }]).join(), /invalid date/);
  assert.match(
    historyProblems([{ ...entry, evidence: entry.evidence.slice(0, 2) }]).join(),
    /Publication and live checks/,
  );
});

test("user-visible pull requests need a note or an explicit opt-out", () => {
  assert.equal(isUserVisible("src/components/website/updates.tsx"), true);
  assert.equal(isUserVisible("cloudflare/worker.mjs"), true);
  assert.equal(isUserVisible("src/lib/quire/commands.test.ts"), false);
  assert.equal(isUserVisible("docs/CODING-MANUAL.md"), false);
  assert.equal(isUserVisible(".github/workflows/verify.yml"), false);
  const code = ["src/routes/maps.tsx", "src/lib/help/content.ts"];
  assert.equal(pullRequestDecision({ files: ["docs/x.md", "scripts/a.mjs"] }).ok, true);
  const missing = pullRequestDecision({ files: code });
  assert.equal(missing.ok, false);
  assert.match(missing.reason, /web-changes\/<branch-name>\.json/);
  assert.equal(
    pullRequestDecision({ files: [...code, "src/lib/website/web-changes/feature-x.json"] }).ok,
    true,
  );
  assert.equal(pullRequestDecision({ files: [...code, HISTORY_FILE] }).ok, true);
  assert.equal(pullRequestDecision({ files: code, labels: [OPT_OUT_LABEL] }).ok, true);
  assert.equal(
    pullRequestDecision({ files: code, body: "## Notes\nWeb changelog: none — test-only refactor" })
      .ok,
    true,
  );
  // A bare "none" without a reason is not an opt-out.
  assert.equal(pullRequestDecision({ files: code, body: "Web changelog: none" }).ok, false);
});

const deploys = [
  { sha: "a".repeat(40), date: "2026-10-24T10:00:00Z", verifyRunId: 11, deployRunId: 21 },
  { sha: "b".repeat(40), date: "2026-10-24T15:00:00Z", verifyRunId: 12, deployRunId: 22 },
  { sha: "c".repeat(40), date: "2026-10-25T09:00:00Z", verifyRunId: 13, deployRunId: 23 },
];
// Linear history: note commit n is contained by every deploy from index n onward.
const containsBy = (map) => (deploySha, noteCommit) =>
  deploys.findIndex((d) => d.sha === deploySha) >= map[noteCommit];

test("notes are stamped with the first successful deploy that contains them, grouped by day", () => {
  const notes = [
    { path: "n/one.json", note: note("One"), commit: "n1", pr: 301 },
    { path: "n/two.json", note: note("Two"), commit: "n2", pr: 302 },
    { path: "n/three.json", note: note("Three"), commit: "n3", pr: 303 },
    { path: "n/four.json", note: note("Four"), commit: "n4", pr: 304 },
  ];
  const current = { sha: "d".repeat(40), date: "2026-10-25T20:00:00Z", verifyRunId: 14 };
  const entries = stampNotes({
    notes,
    deploys,
    contains: containsBy({ n1: 0, n2: 1, n3: 2, n4: 99 }),
    current,
  });
  assert.deepEqual(
    entries.map((e) => [e.date, e.commit[0], e.title]),
    [
      ["2026-10-24", "b", "One · Two"],
      ["2026-10-25", "d", "Three · Four"],
    ],
  );
  const [day1, day2] = entries;
  assert.deepEqual(day1.improvements, ["One item.", "Two item."]);
  // Several notes: a count line, not every summary run together into one block.
  assert.equal(day1.summary, "2 changes for everyone.");
  assert.deepEqual(
    day1.changes.map((c) => [c.title, c.audience]),
    [
      ["One", "everyone"],
      ["Two", "everyone"],
    ],
  );
  assert.deepEqual(day1.notes, ["n/one.json", "n/two.json"]);
  assert.deepEqual(
    day1.evidence.map((e) => e.url.replace("https://github.com/UnregisteredMusket/Lootsplit/", "")),
    ["commit/" + "b".repeat(40), "actions/runs/12", "actions/runs/22"],
  );
  // Day 2 spans a finished deploy and the build in progress: compare from the last deploy of
  // day 1, exact verification of this build, publisher history until its run exists.
  assert.deepEqual(
    day2.evidence.map((e) => e.url.replace("https://github.com/UnregisteredMusket/Lootsplit/", "")),
    [
      `compare/${"b".repeat(12)}...${"d".repeat(12)}`,
      "actions/runs/14",
      "actions/workflows/website-release.yml?query=branch%3Amain",
    ],
  );
  assert.deepEqual(Object.keys(withoutBookkeeping(day1)).includes("notes"), false);
  assert.deepEqual(historyProblems(entries.map(withoutBookkeeping)), []);
});

test("deploys are confirmed a few at a time, never all at once", async () => {
  // Main 5ab8ee9a (2026-12-30) asked GitHub about 106 deploys at once and was refused: 130 here.
  const many = Array.from({ length: 130 }, (_, i) => ({
    sha: String(i).padStart(40, "0"),
    date: new Date(Date.UTC(2026, 9, 24, 0, i)).toISOString(),
    verifyRunId: 1000 + i,
    runs: [{ id: 2000 + i, attempt: 1 }],
  }));
  const notes = many.map((_, i) => ({ path: `n/${i}.json`, note: note(`Note ${i}`), commit: `n${i}`, pr: 400 + i }));
  const contains = (deploySha, noteCommit) => Number(deploySha) >= Number(noteCommit.slice(1));
  let asking = 0;
  let most = 0;
  const confirmed = await confirmDeploys({
    notes,
    deploys: many,
    contains,
    outcome: async () => {
      most = Math.max(most, ++asking);
      await new Promise((done) => setTimeout(done, 1));
      asking--;
      return "deployed";
    },
  });
  assert.ok(most > 1 && most <= CONFIRM_AT_ONCE, `asked about ${most} deploys at once`);
  assert.ok(CONFIRM_AT_ONCE < 100, "GitHub refuses more than 100 requests at once");
  assert.deepEqual(
    confirmed.map((d) => d.deployRunId),
    many.map((d) => d.runs[0].id),
    "every deploy is still confirmed, in order",
  );
});

test("a superseded release (success, nothing deployed) never stamps a note live", async () => {
  // b's only release run was superseded: main had advanced to c, whose release deployed both.
  const candidates = deploys.map(({ deployRunId, ...d }) => ({
    ...d,
    runs: [{ id: deployRunId, attempt: 1 }],
  }));
  const outcomes = { 21: "deployed", 22: "superseded", 23: "deployed" };
  const asked = [];
  const notes = [
    { path: "n/one.json", note: note("One"), commit: "n1", pr: 301 },
    { path: "n/two.json", note: note("Two"), commit: "n2", pr: 302 },
  ];
  const contains = containsBy({ n1: 0, n2: 1 });
  const confirmed = await confirmDeploys({
    notes,
    deploys: candidates,
    contains,
    outcome: async (run) => (asked.push(run.id), outcomes[run.id]),
  });
  assert.deepEqual(
    confirmed.map((d) => [d.sha[0], d.deployRunId]),
    [
      ["a", 21],
      ["c", 23],
    ],
  );
  assert.deepEqual([...asked].sort(), [21, 22, 23], "only the deploys stamping reads are checked");
  const entries = stampNotes({ notes, deploys: confirmed, contains });
  const two = entries.find((e) => e.notes.includes("n/two.json"));
  assert.equal(two.commit, "c".repeat(40), "Two went live with c, not with superseded b");
  assert.equal(two.date, "2026-10-25");
  assert.ok(two.evidence.some((e) => e.url.endsWith("/actions/runs/23")));
  assert.ok(!JSON.stringify(entries).includes("/actions/runs/22"));
  // A later run of the same commit that did deploy counts; an unknown outcome fails closed.
  const rerun = [
    {
      ...candidates[1],
      runs: [
        { id: 22, attempt: 1 },
        { id: 32, attempt: 1 },
      ],
    },
  ];
  const [b] = await confirmDeploys({
    notes: [notes[0]],
    deploys: rerun,
    contains: () => true,
    outcome: async (run) => (run.id === 32 ? "deployed" : "superseded"),
  });
  assert.equal(b.deployRunId, 32);
  await assert.rejects(
    confirmDeploys({ notes, deploys: candidates, contains, outcome: async () => null }),
    /no recognisable deploy job/,
  );
});

test("a deploy whose live audit failed (live, unaudited) still stamps its notes live (audit G6)", async () => {
  // b's first run failed before deploying, its second deployed but the live audit failed.
  const candidates = deploys.map(({ deployRunId, ...d }) => ({
    ...d,
    runs: [{ id: deployRunId, attempt: 1, conclusion: "success" }],
  }));
  candidates[1].runs = [
    { id: 41, attempt: 1, conclusion: "failure" },
    { id: 42, attempt: 1, conclusion: "failure" },
    { id: 22, attempt: 1, conclusion: "success" },
  ];
  const outcomes = { 21: "deployed", 41: null, 42: "live-unaudited", 22: "superseded", 23: "deployed" };
  const notes = [
    { path: "n/one.json", note: note("One"), commit: "n1", pr: 301 },
    { path: "n/two.json", note: note("Two"), commit: "n2", pr: 302 },
  ];
  const contains = containsBy({ n1: 0, n2: 1 });
  const confirmed = await confirmDeploys({
    notes,
    deploys: candidates,
    contains,
    outcome: async (run) => outcomes[run.id],
  });
  assert.deepEqual(
    confirmed.slice(0, 2).map((d) => [d.sha[0], d.deployRunId]),
    [
      ["a", 21],
      ["b", 42],
    ],
  );
  const two = stampNotes({ notes, deploys: confirmed, contains }).find((e) =>
    e.notes.includes("n/two.json"),
  );
  assert.equal(two.commit, "b".repeat(40), "Two went live with b, unaudited");
});

test("a single-PR group links its pull request; nothing is published without a deploy", () => {
  const notes = [{ path: "n/one.json", note: note("One"), commit: "n1", pr: 301 }];
  const [entry] = stampNotes({ notes, deploys, contains: containsBy({ n1: 2 }) });
  assert.equal(entry.evidence[0].url, "https://github.com/UnregisteredMusket/Lootsplit/pull/301");
  assert.equal(entry.commit, "c".repeat(40));
  assert.deepEqual(stampNotes({ notes, deploys, contains: () => false }), []);
});

test("release mode reads note commits from git and refuses to stamp without history", async () => {
  const root = mkdtempSync(join(tmpdir(), "web-changelog-"));
  const run = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  run("init", "-q", "-b", "main");
  run("config", "user.email", "test@example.invalid");
  run("config", "user.name", "Test");
  mkdirSync(join(root, "src/lib/website/web-changes"), { recursive: true });
  writeFileSync(join(root, "src/lib/website/web-changes/a.json"), JSON.stringify(note("A")));
  run("add", ".");
  run("commit", "-qm", "Add A (#401)");
  const [located] = noteCommits(readNotes(root), root);
  assert.equal(located.commit, run("rev-parse", "HEAD"));
  assert.equal(located.pr, 401);
  // Development and pull request builds stamp nothing.
  assert.deepEqual(await collectEntries({ mode: "", root }), []);
  const preview = await collectEntries({ mode: "preview", root });
  assert.equal(preview.length, 1);
  assert.match(preview[0].id, /^preview-/);
  const saved = process.env.GITHUB_RUN_ID;
  delete process.env.GITHUB_RUN_ID;
  try {
    await assert.rejects(collectEntries({ mode: "release", root }), /GITHUB_RUN_ID|GitHub/);
  } finally {
    if (saved !== undefined) process.env.GITHUB_RUN_ID = saved;
  }
});

test("headlines name the change: no vague comparative openers", () => {
  for (const word of VAGUE_OPENERS) {
    const title = `${word[0].toUpperCase()}${word.slice(1)} loot awards`;
    assert.match(noteProblems(note(title)).join(), /name what changed/, title);
    assert.match(noteProblems(note(word.toUpperCase())).join(), /name what changed/);
  }
  // Only the opening word counts, and only as a whole word.
  assert.deepEqual(noteProblems(note("Loot reviews are faster on the Desk")), []);
  assert.deepEqual(noteProblems(note("Betterment of the party fund")), []);
  const [entry] = history;
  assert.match(historyProblems([{ ...entry, title: "Safer campaign access" }]).join(), /"Safer"/);
  // Length caps apply to every part of a note.
  assert.match(noteProblems({ ...note("x"), summary: "s".repeat(301) }).join(), /limit 300/);
  assert.match(noteProblems({ ...note("x"), items: ["i".repeat(301)] }).join(), /limit 300/);
});

test("the optional audience must be a known group; notes without it stay valid", () => {
  for (const { key } of AUDIENCES)
    assert.deepEqual(noteProblems({ ...note("x"), audience: key }), []);
  assert.deepEqual(noteProblems(note("x")), []);
  assert.match(noteProblems({ ...note("x"), audience: "DM" }).join(), /audience must be one of/);
  assert.match(noteProblems({ ...note("x"), audience: null }).join(), /audience must be one of/);
});

test("a release groups its changes by audience and headlines only the first three", () => {
  const notes = [
    ["Behind", "behind-the-scenes"],
    ["Dm one", "dm"],
    ["Old note", undefined],
    ["Player one", "players"],
    ["Dm two", "dm"],
    ["App", "android"],
  ].map(([title, audience], i) => ({
    path: `n/${i}.json`,
    note: audience ? { ...note(title), audience } : note(title),
    commit: `n${i}`,
    pr: 500 + i,
  }));
  const [entry] = stampNotes({ notes, deploys, contains: () => true });
  assert.deepEqual(
    entry.changes.map((c) => c.title),
    ["Old note", "Dm one", "Dm two", "Player one", "App", "Behind"],
  );
  assert.equal(entry.title, "Old note · Dm one · Dm two");
  assert.doesNotMatch(entry.title, /more/);
  assert.equal(
    entry.summary,
    "6 changes: 1 for everyone, 2 for Dungeon Masters, 1 for players, 1 for the Android app, " +
      "1 behind the scenes.",
  );
  assert.deepEqual(
    entry.improvements,
    entry.changes.flatMap((c) => c.items),
  );
  assert.deepEqual(historyProblems([withoutBookkeeping(entry)]), []);
  // Long titles: the headline stays within the history limit and drops titles, not words.
  const long = ["a", "b", "c"].map((letter, i) => ({
    path: `l/${i}.json`,
    note: note(letter.repeat(70)),
    commit: `l${i}`,
  }));
  const [longEntry] = stampNotes({ notes: long, deploys, contains: () => true });
  assert.equal(longEntry.title, "a".repeat(70));
  // The page build carries each item once: in `changes`, not again in `improvements`.
  const page = forPage(entry);
  assert.equal("improvements" in page, false);
  assert.equal("notes" in page, false);
  assert.deepEqual(page.changes, entry.changes);
  const { changes: _changes, ...old } = withoutBookkeeping(entry);
  assert.deepEqual(forPage(old).improvements, entry.improvements);
  // A single note keeps its own summary.
  const [single] = stampNotes({ notes: notes.slice(1, 2), deploys, contains: () => true });
  assert.equal(single.summary, "Dm one summary.");
});

test("stamping 200 notes against 300 deploys asks git under 2,500 times (audit G5)", async () => {
  // Main is linear, so a deploy contains a note exactly when it is at or after the note's first
  // containing deploy: the first one is found by binary search, not by asking every deploy.
  const many = Array.from({ length: 300 }, (_, i) => ({
    sha: i.toString(16).padStart(40, "0"),
    date: new Date(Date.UTC(2026, 9, 1) + i * 3_600_000).toISOString(),
    verifyRunId: 1000 + i,
    runs: [{ id: 5000 + i, attempt: 1 }],
  }));
  const position = new Map(many.map((d, i) => [d.sha, i]));
  const first = new Map();
  const notes = Array.from({ length: 200 }, (_, n) => {
    first.set(`n${n}`, n < 190 ? n + 100 : 300); // the last ten are in no deploy yet
    return { path: `n/${n}.json`, note: note(`Note ${n}`), commit: `n${n}`, pr: 400 + n };
  });
  let asked = 0;
  const memo = new Map();
  const contains = (deploySha, noteCommit) => {
    const key = `${noteCommit} ${deploySha}`;
    if (!memo.has(key)) {
      asked++; // one git process per distinct question, as in collectEntries
      memo.set(key, position.get(deploySha) >= first.get(noteCommit));
    }
    return memo.get(key);
  };
  const confirmed = await confirmDeploys({
    notes,
    deploys: many,
    contains,
    outcome: async () => "deployed",
  });
  const entries = stampNotes({
    notes,
    deploys: confirmed,
    contains,
    current: { sha: "f".repeat(40), date: "2026-11-11T00:00:00Z", verifyRunId: 9 },
  });
  assert.ok(asked < 2500, `asked git ${asked} times`);
  // Entries group a day's deploys, so each note is checked by the day it went live.
  const day = new Map(entries.flatMap((e) => e.notes.map((p) => [p, e.date])));
  assert.equal(day.get("n/0.json"), many[100].date.slice(0, 10));
  assert.equal(day.get("n/189.json"), many[289].date.slice(0, 10));
  assert.equal(day.get("n/195.json"), "2026-11-11", "not deployed yet: the current build");
  const late = entries.find((e) => e.notes.includes("n/195.json"));
  assert.equal(late.commit, "f".repeat(40));
});
