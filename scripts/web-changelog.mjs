// Website and backend changelog: per-PR notes, stamped with the deploy that put them live.
//
// Every user-visible pull request adds one note, src/lib/website/web-changes/<branch>.json:
//   { "title": "…", "summary": "One sentence.", "items": ["…", "…"], "audience": "dm" }
// ("audience" is optional; see AUDIENCES.)
// Notes carry no commit, date or run: nothing is known about the release while the PR is open.
//
// The main verification build (verify.yml, web-build step, LOOTSPLIT_WEB_CHANGELOG=release)
// stamps them. For each note it finds the commit that added it, then the first "Deploy verified
// website" run that actually deployed a commit containing it (a successful run can be a
// superseded release that deployed nothing; see src/lib/deployment/release-run.mjs and
// confirmDeploys), and groups notes by the UTC day of
// that deployed commit. Notes no successful deploy contains yet belong to the commit being
// built, which is what the page describes if that artifact goes live. The stamped entries are
// compiled into the artifact (Vite define), so the release job deploys them unchanged and
// never writes to the repository.
//
// `freeze` (run in an ordinary PR, any time; needs GH_TOKEN and full history, no CI run ID) moves
// notes that are already live into the committed history, src/lib/website/web-releases.json,
// which keeps the API window short. The main build warns when more than FREEZE_DUE are pending.
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import audiences from "../src/lib/website/web-audiences.json" with { type: "json" };
import {
  RELEASE_WORKFLOW_FILE,
  isDeployedOutcome,
  releaseRunOutcome,
} from "../src/lib/deployment/release-run.mjs";

export const REPOSITORY = "UnregisteredMusket/Lootsplit";
export const NOTES_DIR = "src/lib/website/web-changes";
export const HISTORY_FILE = "src/lib/website/web-releases.json";
export const OPT_OUT_LABEL = "no-web-changelog";
const GITHUB = `https://github.com/${REPOSITORY}`;
const RELEASE_WORKFLOW = RELEASE_WORKFLOW_FILE;
const VERIFY_WORKFLOW = "verify.yml";

// Paths whose changes reach people using the website, the app it serves or the backend.
const USER_VISIBLE = [/^src\//, /^cloudflare\//, /^public\//, /^server\//];
// Inside those, files that cannot change what anyone sees.
const NOT_USER_VISIBLE = [/\.test\.(?:[cm]?[jt]sx?)$/, /^cloudflare\/migrations\//];

/** True when a changed file needs a website changelog note. */
export function isUserVisible(file) {
  return USER_VISIBLE.some((p) => p.test(file)) && !NOT_USER_VISIBLE.some((p) => p.test(file));
}

/** True when the file is changelog content: a note or the committed history. */
export function isChangelogFile(file) {
  return file === HISTORY_FILE || new RegExp(`^${NOTES_DIR}/[^/]+\\.json$`).test(file);
}

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PUBLIC_EMAILS = new Set(["support@lootsplitter.com"]);
const SECRET_LIKE = /\b[a-f0-9]{32,}\b|\b(?:ghp|gho|ghs|sk|pk|re)_[A-Za-z0-9]{16,}\b/;

function textProblems(where, text, max) {
  const problems = [];
  if (typeof text !== "string" || !text.trim()) return [`${where} must be non-empty text`];
  if (text.length > max) problems.push(`${where} is ${text.length} characters (limit ${max})`);
  for (const email of text.match(EMAIL) ?? [])
    if (!PUBLIC_EMAILS.has(email.toLowerCase()))
      problems.push(`${where} contains an email address (${email}); the changelog is public`);
  if (SECRET_LIKE.test(text)) problems.push(`${where} contains a token-like string`);
  if (/#\d+\b/.test(text))
    problems.push(`${where} cites a PR number; write for players, links are added automatically`);
  return problems;
}

// Who a note is for, in the order the Changelog groups them (shared with the page). A note
// without "audience" is shown under DEFAULT_AUDIENCE, so notes written before the field
// existed still render.
export const AUDIENCES = audiences;
export const DEFAULT_AUDIENCE = "everyone";
const AUDIENCE_KEYS = AUDIENCES.map(({ key }) => key);

// Writing rules (docs/CODING-MANUAL.md §7): a headline names the change, so it may not open
// with a comparative that says only that something got better.
export const VAGUE_OPENERS = [
  "clearer",
  "safer",
  "faster",
  "better",
  "improved",
  "smoother",
  "easier",
];
const VAGUE_OPENER = new RegExp(`^\\W*(${VAGUE_OPENERS.join("|")})\\b`, "i");
export const TITLE_MAX = 80;
export const SUMMARY_MAX = 300;
export const ITEM_MAX = 300;

function headlineProblems(where, title) {
  const opener = typeof title === "string" ? VAGUE_OPENER.exec(title) : null;
  return opener
    ? [
        `${where} starts with "${opener[1]}"; name what changed instead ` +
          `(for example "Loot reviews on the Desk", not "Faster loot awards")`,
      ]
    : [];
}

/** Problems with one pending note; an empty list means it is valid. */
export function noteProblems(note, name = "note") {
  if (!note || typeof note !== "object" || Array.isArray(note))
    return [`${name} must be a JSON object`];
  const problems = [];
  const extra = Object.keys(note).filter(
    (key) => !["title", "summary", "items", "audience"].includes(key),
  );
  if (extra.length) problems.push(`${name} has unknown fields: ${extra.join(", ")}`);
  problems.push(...textProblems(`${name} title`, note.title, TITLE_MAX));
  problems.push(...headlineProblems(`${name} title`, note.title));
  problems.push(...textProblems(`${name} summary`, note.summary, SUMMARY_MAX));
  if (!Array.isArray(note.items) || note.items.length < 1 || note.items.length > 10)
    problems.push(`${name} items must list 1 to 10 changes`);
  else
    note.items.forEach((item, i) =>
      problems.push(...textProblems(`${name} item ${i + 1}`, item, ITEM_MAX)),
    );
  if ("audience" in note && !AUDIENCE_KEYS.includes(note.audience))
    problems.push(`${name} audience must be one of: ${AUDIENCE_KEYS.join(", ")}`);
  return problems;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Problems with the committed published history. */
export function historyProblems(entries) {
  if (!Array.isArray(entries)) return ["history must be an array"];
  const problems = [];
  const ids = new Set();
  for (const [i, entry] of entries.entries()) {
    const at = `history entry ${i} (${entry?.id})`;
    if (!entry?.id || ids.has(entry.id)) problems.push(`${at} needs a unique id`);
    ids.add(entry?.id);
    if (entry.status !== "published") problems.push(`${at} must be published`);
    if (
      !DATE.test(entry.date) ||
      new Date(`${entry.date}T00:00:00Z`).toISOString().slice(0, 10) !== entry.date
    )
      problems.push(`${at} has an invalid date`);
    if (!/^[a-f0-9]{40}$/.test(entry.commit)) problems.push(`${at} needs a full deployed commit`);
    problems.push(...textProblems(`${at} title`, entry.title, 120));
    problems.push(...headlineProblems(`${at} title`, entry.title));
    problems.push(...textProblems(`${at} summary`, entry.summary, 600));
    if (!Array.isArray(entry.improvements) || !entry.improvements.length)
      problems.push(`${at} needs improvements`);
    if (entry.changes !== undefined) {
      if (!Array.isArray(entry.changes) || !entry.changes.length)
        problems.push(`${at} changes must be a non-empty list`);
      else
        entry.changes.forEach((change, i) =>
          problems.push(...noteProblems(change, `${at} change ${i + 1}`)),
        );
    }
    for (const label of [
      "Release details",
      "Complete main verification",
      "Publication and live checks",
    ])
      if (
        !entry.evidence?.some((item) => item.label === label && item.url?.startsWith(`${GITHUB}/`))
      )
        problems.push(`${at} needs a "${label}" link`);
  }
  return problems;
}

export function readNotes(root = ".") {
  const dir = join(root, NOTES_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => {
      const path = `${NOTES_DIR}/${name}`;
      let note;
      try {
        note = JSON.parse(readFileSync(join(root, path), "utf8"));
      } catch (error) {
        throw new Error(`${path} is not valid JSON: ${error.message}`);
      }
      const problems = noteProblems(note, path);
      if (problems.length) throw new Error(problems.join("\n"));
      return { path, note };
    });
}

// ---- Pull request check ----------------------------------------------------------------

/**
 * Decide whether a pull request satisfies the changelog rule.
 * `files` are paths the PR adds or modifies (deleted paths excluded); `body` and `labels`
 * come from the pull_request event.
 */
export function pullRequestDecision({ files, body = "", labels = [] }) {
  const visible = files.filter(isUserVisible).filter((file) => !isChangelogFile(file));
  const notes = files.filter(isChangelogFile);
  if (!visible.length) return { ok: true, reason: "No user-visible files changed." };
  if (notes.length) return { ok: true, reason: `Changelog content: ${notes.join(", ")}.` };
  if (labels.includes(OPT_OUT_LABEL))
    return { ok: true, reason: `Opted out with the "${OPT_OUT_LABEL}" label.` };
  const optOut = /^[\s>*_-]*Web changelog:\s*none\b[\s:—–-]*(\S.{2,})$/im.exec(body ?? "");
  if (optOut) return { ok: true, reason: `Opted out in the PR description: ${optOut[1].trim()}` };
  return {
    ok: false,
    reason:
      `User-visible files changed (${visible.slice(0, 5).join(", ")}${visible.length > 5 ? ", …" : ""}) ` +
      `but no website changelog note was added. Add ${NOTES_DIR}/<branch-name>.json ` +
      `({"title","summary","items"}, plain language for players), or, if nobody can see the change, ` +
      `add the line "Web changelog: none — <reason>" to the PR description or the "${OPT_OUT_LABEL}" label.`,
  };
}

function checkPullRequest() {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  const pr = event.pull_request;
  // The pull_request checkout is the test merge commit; its first parent is the base branch.
  const files = git(["diff", "--name-only", "--diff-filter=ACMR", "HEAD^1", "HEAD"])
    .split("\n")
    .filter(Boolean);
  const changedNotes = files.filter((file) => isChangelogFile(file) && file !== HISTORY_FILE);
  const problems = changedNotes.flatMap((file) =>
    noteProblems(JSON.parse(readFileSync(file, "utf8")), file),
  );
  if (files.includes(HISTORY_FILE))
    problems.push(...historyProblems(JSON.parse(readFileSync(HISTORY_FILE, "utf8"))));
  const decision = pullRequestDecision({
    files,
    body: pr?.body ?? "",
    labels: (pr?.labels ?? []).map((label) => label.name),
  });
  const ok = decision.ok && !problems.length;
  const lines = [decision.reason, ...problems];
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### Website changelog\n\n${lines.map((l) => `- ${l}`).join("\n")}\n`,
    );
  for (const line of lines) console.log(ok ? line : `::error title=Website changelog::${line}`);
  process.exitCode = ok ? 0 : 1;
}

// ---- Stamping --------------------------------------------------------------------------

function git(args, root = ".") {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function utcDay(iso) {
  return new Date(iso).toISOString().slice(0, 10);
}

/** How many changes the Changelog shows for a release before folding the rest away. */
export const TOP_CHANGES = 3;

/** A day's headline: its first changes' titles (at most TOP_CHANGES, within 120 characters).
 * The rest are counted in the summary line, not tacked on as "· N more". */
function joinTitles(titles) {
  let title = titles[0];
  for (const next of titles.slice(1, TOP_CHANGES)) {
    if (`${title} · ${next}`.length > 120) break;
    title = `${title} · ${next}`;
  }
  return title;
}

const audienceOf = (note) =>
  AUDIENCE_KEYS.includes(note.audience) ? note.audience : DEFAULT_AUDIENCE;

/** A release's changes in Changelog order: by audience, then in their original order. */
export function orderChanges(notes) {
  return notes
    .map((note, index) => ({ note, index }))
    .sort(
      (a, b) =>
        AUDIENCE_KEYS.indexOf(audienceOf(a.note)) - AUDIENCE_KEYS.indexOf(audienceOf(b.note)) ||
        a.index - b.index,
    )
    .map(({ note }) => ({
      title: note.title,
      summary: note.summary,
      items: note.items,
      audience: audienceOf(note),
    }));
}

/** One line for a release of several changes: how many, and for whom. */
function countSummary(changes) {
  const parts = AUDIENCES.map(({ key, phrase }) => [
    changes.filter((change) => change.audience === key).length,
    phrase,
  ])
    .filter(([count]) => count)
    .map(([count, phrase]) => `${count} ${phrase}`);
  if (parts.length === 1) return `${changes.length} changes ${parts[0].replace(/^\d+ /, "")}.`;
  return `${changes.length} changes: ${parts.join(", ")}.`;
}

/** Pending notes above which the main build asks for a freeze (about three weeks of changes). */
export const FREEZE_DUE = 60;

/**
 * The index of the first deploy (oldest first) that contains `commit`, or -1. Deploys are commits
 * on main, whose history is linear, so once one contains a note every later one does: a binary
 * search asks git about log2(deploys) of them instead of all of them (audit G5, 2026-11-10: the
 * per-pair scan took 171 s of the web build's 240 s at 311 deploys).
 */
export function firstContaining(deploys, commit, contains) {
  let low = 0,
    high = deploys.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (contains(deploys[middle].sha, commit)) high = middle;
    else low = middle + 1;
  }
  return low < deploys.length ? low : -1;
}

/**
 * Group notes by the deploy that first carried them.
 *
 * notes:    [{ path, note, commit, pr }] where commit is the main commit that added the note
 * deploys:  successful deploys, oldest first: [{ sha, date, verifyRunId, deployRunId }]
 * contains: (deploySha, noteCommit) => boolean, true when the deploy includes the note commit
 * current:  { sha, date, verifyRunId } for the build in progress, or null
 *
 * Returns published entries, oldest first (the order of web-releases.json). A note no deploy contains yet is stamped with
 * `current`; without `current` it is left out (it is not live anywhere).
 */
export function stampNotes({ notes, deploys, contains, current = null }) {
  const groups = new Map();
  for (const item of notes) {
    const deploy =
      deploys[firstContaining(deploys, item.commit, contains)] ??
      (current ? { ...current, deployRunId: null, current: true } : null);
    if (!deploy) continue;
    const day = utcDay(deploy.date);
    const group = groups.get(day) ?? { day, items: [], deploys: [] };
    group.items.push(item);
    if (!group.deploys.some((d) => d.sha === deploy.sha)) group.deploys.push(deploy);
    groups.set(day, group);
  }
  const order = (deploy) =>
    deploy.current ? Infinity : deploys.findIndex((d) => d.sha === deploy.sha);
  return [...groups.values()]
    .map((group) => {
      group.deploys.sort((a, b) => order(a) - order(b));
      const first = group.deploys[0];
      const last = group.deploys.at(-1);
      const firstIndex = first.current
        ? deploys.length
        : deploys.findIndex((d) => d.sha === first.sha);
      const base = deploys[firstIndex - 1];
      const prs = [...new Set(group.items.map((item) => item.pr).filter(Boolean))];
      const details =
        prs.length === 1
          ? `${GITHUB}/pull/${prs[0]}`
          : base
            ? `${GITHUB}/compare/${base.sha.slice(0, 12)}...${last.sha.slice(0, 12)}`
            : `${GITHUB}/commit/${last.sha}`;
      const changes = orderChanges(group.items.map((item) => item.note));
      return {
        id: `${group.day}-web-${last.sha.slice(0, 8)}`,
        status: "published",
        date: group.day,
        commit: last.sha,
        title: joinTitles(changes.map((change) => change.title)),
        summary: changes.length === 1 ? changes[0].summary : countSummary(changes),
        improvements: changes.flatMap((change) => change.items),
        // Each note as its own block, grouped by audience, for the Changelog page.
        changes,
        // Build-time bookkeeping (which note files made this entry); stripped before rendering.
        notes: group.items.map((item) => item.path),
        evidence: [
          { label: "Release details", url: details },
          {
            label: "Complete main verification",
            url: `${GITHUB}/actions/runs/${last.verifyRunId}`,
          },
          {
            label: "Publication and live checks",
            // The release job for the commit being built has not started yet; until the next
            // main build fills in its exact run, link the publisher's main history.
            url: last.deployRunId
              ? `${GITHUB}/actions/runs/${last.deployRunId}`
              : `${GITHUB}/actions/workflows/${RELEASE_WORKFLOW}?query=branch%3Amain`,
          },
        ],
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Deploys confirmed at the same time. With 115 pending notes the main build asked GitHub about
 * 106 deploys at once and was refused (HTTP 403, main `5ab8ee9a`, 2026-12-30): GitHub allows 100
 * requests at once. Twenty keeps the step quick and well inside that, however many notes wait.
 */
export const CONFIRM_AT_ONCE = 20;

/**
 * Keep only real deployments among the successful release runs `stampNotes` would use.
 *
 * deploys:  candidates, oldest first: [{ sha, date, verifyRunId, runs: [{ id, attempt, conclusion }] }]
 *           (every successful or failed release run of that commit, oldest first)
 * outcome:  async (run) => releaseRunOutcome of that run attempt's jobs
 *
 * Checks lazily, only the candidates stampNotes reads (the first deploy containing each note and
 * the deploy before it, which bounds the "Release details" range), until those are all
 * confirmed. A commit counts as deployed by its first run that deployed it (deployRunId); a
 * commit whose runs were all superseded is dropped. An unknown outcome throws, like every other
 * GitHub error in release mode: a note is never stamped live on a guess.
 */
export async function confirmDeploys({ notes, deploys, contains, outcome }) {
  let list = [...deploys];
  const checked = new Map(); // deploy object -> confirmed deploy or null
  for (;;) {
    const used = new Set();
    for (const item of notes) {
      const index = firstContaining(list, item.commit, contains);
      const at = index < 0 ? list.length : index; // the current build follows the last deploy
      if (index >= 0) used.add(list[index]);
      if (at > 0) used.add(list[at - 1]);
    }
    const pending = [...used].filter((d) => !checked.has(d));
    if (!pending.length) return list.map((d) => checked.get(d) ?? d);
    const confirm = async (deploy) => {
      let confirmed = null;
      for (const run of deploy.runs) {
        const result = await outcome(run);
        // A failed run without a recognisable deploy job deployed nothing (audit G6 reads failed
        // runs too); an unrecognisable successful run still fails closed.
        if (!result && run.conclusion === "failure") continue;
        if (!result) throw new Error(`Release run ${run.id} has no recognisable deploy job`);
        // A commit that deployed but whose live audit failed is live (audit G6, "live, unaudited").
        if (isDeployedOutcome(result)) {
          confirmed = { ...deploy, deployRunId: run.id };
          break;
        }
      }
      checked.set(deploy, confirmed);
    };
    // A few at a time: each deploy is a request to GitHub, which refuses more than 100 at once.
    for (let start = 0; start < pending.length; start += CONFIRM_AT_ONCE)
      await Promise.all(pending.slice(start, start + CONFIRM_AT_ONCE).map(confirm));
    list = list.filter((d) => !checked.has(d) || checked.get(d));
  }
}

async function githubJson(path, { attempts = 3 } = {}) {
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetch(`https://api.github.com/repos/${REPOSITORY}/${path}`, {
        headers: {
          accept: "application/vnd.github+json",
          "x-github-api-version": "2022-11-28",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        signal: AbortSignal.timeout(20_000),
      });
      if (response.ok) return await response.json();
      lastError = new Error(`GitHub ${path}: HTTP ${response.status}`);
      // 403 and 429 are also how GitHub says "too many requests for now", so they are tried again.
      if (response.status < 500 && response.status !== 429 && response.status !== 403) break;
    } catch (error) {
      lastError = error;
    }
    if (attempt < attempts) await new Promise((r) => setTimeout(r, attempt * 2000));
  }
  throw lastError;
}

async function successfulRuns(workflow, since, extra = "", status = "success") {
  const runs = [];
  for (let page = 1; page <= 30; page++) {
    const data = await githubJson(
      `actions/workflows/${workflow}/runs?branch=main&status=${status}&per_page=100&page=${page}` +
        `&created=${encodeURIComponent(`>=${since}`)}${extra}`,
    );
    runs.push(...data.workflow_runs);
    if (data.workflow_runs.length < 100) return runs;
  }
  throw new Error(
    `More than 3000 ${workflow} runs since ${since}; run "node scripts/web-changelog.mjs freeze".`,
  );
}

/** Git facts for every pending note: the main commit that added it and its PR number. */
export function noteCommits(notes, root = ".") {
  return notes.map((item) => {
    const line = git(
      ["log", "--diff-filter=A", "--format=%H%x09%cI%x09%s", "-1", "--", item.path],
      root,
    );
    if (!line) return { ...item, commit: null };
    const [commit, date, subject] = line.split("\t");
    return { ...item, commit, date, pr: Number(/\(#(\d+)\)\s*$/.exec(subject)?.[1]) || null };
  });
}

/**
 * Build-time entries. mode "release" (main build) reads deploys from GitHub and fails on any
 * error; mode "preview" stamps every note as if HEAD were live, for local review only.
 */
export async function collectEntries({ mode, root = ".", runId = process.env.GITHUB_RUN_ID }) {
  const notes = readNotes(root);
  if (!notes.length || !mode) return [];
  const head = git(["rev-parse", "HEAD"], root);
  const headDate = git(["show", "-s", "--format=%cI", "HEAD"], root);
  if (mode === "preview")
    return stampNotes({
      notes: notes.map((item) => ({ ...item, commit: head })),
      deploys: [],
      contains: () => false,
      current: { sha: head, date: headDate, verifyRunId: "preview" },
    }).map((entry) => ({ ...entry, id: `preview-${entry.id}` }));
  if (mode !== "release") throw new Error(`Unknown LOOTSPLIT_WEB_CHANGELOG mode: ${mode}`);
  if (!runId)
    throw new Error("Release stamping runs only in the main verification build (GITHUB_RUN_ID).");
  if (git(["rev-parse", "--is-shallow-repository"], root) === "true")
    throw new Error("Stamping the website changelog needs full history (checkout fetch-depth: 0).");
  // Freeze is a manual step (a pull request made by a workflow would not start verification), so
  // the main build says when it is due rather than letting the window grow unnoticed (audit G5).
  if (notes.length > FREEZE_DUE && process.env.GITHUB_ACTIONS)
    console.log(
      `::warning title=Website changelog::${notes.length} notes are pending; run "node scripts/web-changelog.mjs freeze" in a pull request.`,
    );
  const located = noteCommits(notes, root);
  const missing = located.filter((item) => !item.commit);
  if (missing.length)
    throw new Error(`Notes not committed on this branch: ${missing.map((m) => m.path).join(", ")}`);
  const oldest = located.map((item) => item.date).sort()[0];
  const since = new Date(Date.parse(oldest) - 2 * 86_400_000).toISOString().slice(0, 10);
  // Failed release runs too: a deploy whose live audit failed stays live (audit G6) and its run
  // ends red; its jobs say whether it deployed (confirmDeploys).
  const [succeeded, failed, verifications] = await Promise.all([
    successfulRuns(RELEASE_WORKFLOW, since),
    successfulRuns(RELEASE_WORKFLOW, since, "", "failure"),
    successfulRuns(VERIFY_WORKFLOW, since, "&event=push"),
  ]);
  const releases = [...succeeded, ...failed];
  const verifyRun = new Map();
  for (const run of verifications.sort((a, b) => a.created_at.localeCompare(b.created_at)))
    if (!verifyRun.has(run.head_sha)) verifyRun.set(run.head_sha, run.id);
  const bySha = new Map();
  const candidates = [];
  for (const run of releases.sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if (!verifyRun.has(run.head_sha)) continue;
    const known = bySha.get(run.head_sha);
    if (known) {
      known.runs.push({ id: run.id, attempt: run.run_attempt || 1, conclusion: run.conclusion });
      continue;
    }
    let date;
    try {
      date = git(["show", "-s", "--format=%cI", run.head_sha], root);
    } catch {
      continue; // Not in this history (for example a commit later rewritten away).
    }
    const deploy = {
      sha: run.head_sha,
      date,
      verifyRunId: verifyRun.get(run.head_sha),
      runs: [{ id: run.id, attempt: run.run_attempt || 1, conclusion: run.conclusion }],
    };
    bySha.set(run.head_sha, deploy);
    candidates.push(deploy);
  }
  // Every note is checked against every deploy, more than once (confirming deploys, then
  // stamping), and each check is a git process: remember the answers. Without this the main
  // build's stamping ran past the web-build time limit (2026-11-07, 168 notes x 100 releases).
  const ancestry = new Map();
  const contains = (deploySha, noteCommit) => {
    const key = `${noteCommit} ${deploySha}`;
    let known = ancestry.get(key);
    if (known === undefined) {
      try {
        git(["merge-base", "--is-ancestor", noteCommit, deploySha], root);
        known = true;
      } catch {
        known = false;
      }
      ancestry.set(key, known);
    }
    return known;
  };
  // A successful release run may be superseded (nothing deployed): confirm from its jobs.
  const deploys = await confirmDeploys({
    notes: located,
    deploys: candidates,
    contains,
    outcome: async (run) =>
      releaseRunOutcome(
        (await githubJson(`actions/runs/${run.id}/attempts/${run.attempt}/jobs?per_page=30`)).jobs,
      ),
  });
  return stampNotes({
    notes: located,
    deploys,
    contains,
    current: { sha: process.env.GITHUB_SHA || head, date: headDate, verifyRunId: runId },
  });
}

/** An entry as stored in the history: without the build-time list of note files. */
export function withoutBookkeeping({ notes: _notes, ...entry }) {
  return entry;
}

/** An entry as compiled into the page: `improvements` repeats every change's items, so it is
 * left out when `changes` carries them (src/lib/website/web-releases.ts rebuilds it). */
export function forPage(entry) {
  const { improvements, ...rest } = withoutBookkeeping(entry);
  return rest.changes?.length ? rest : { ...rest, improvements };
}

/** Move notes that are already live into the committed history and delete them. */
async function freeze(root = ".") {
  // The build in progress is left out below, so a local run needs no CI run ID (it only names the
  // unsettled "current" entry, which is never frozen).
  const live = await collectEntries({ mode: "release", root, runId: "freeze" }).catch((error) => {
    throw new Error(`freeze needs GitHub access and full history: ${error.message}`);
  });
  const settled = live.filter(
    (entry) => !entry.evidence.some((e) => e.url.includes("/workflows/")),
  );
  if (!settled.length)
    return console.log("Nothing to freeze: no note is in a completed deploy yet.");
  const history = JSON.parse(readFileSync(join(root, HISTORY_FILE), "utf8"));
  const known = new Set(history.map((entry) => entry.id));
  const added = settled.filter((entry) => !known.has(entry.id));
  const frozenNotes = added.flatMap((entry) => entry.notes);
  writeFileSync(
    join(root, HISTORY_FILE),
    `${JSON.stringify([...history, ...added.map(withoutBookkeeping)], null, 2)}\n`,
  );
  for (const path of frozenNotes) unlinkSync(join(root, path));
  console.log(`Froze ${added.length} entries; removed ${frozenNotes.length} notes.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const command = process.argv[2];
  try {
    if (command === "check-pr") checkPullRequest();
    else if (command === "validate") {
      const notes = readNotes();
      const problems = historyProblems(JSON.parse(readFileSync(HISTORY_FILE, "utf8")));
      if (problems.length) throw new Error(problems.join("\n"));
      console.log(`${notes.length} pending notes and the published history are valid.`);
    } else if (command === "preview")
      console.log(
        JSON.stringify(await collectEntries({ mode: process.argv[3] || "preview" }), null, 2),
      );
    else if (command === "freeze") await freeze();
    else {
      console.error(
        "Usage: node scripts/web-changelog.mjs check-pr | validate | preview [release] | freeze",
      );
      process.exitCode = 2;
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
