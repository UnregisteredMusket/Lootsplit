import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { mkdtemp, mkdir, cp, symlink, realpath, rm, writeFile } from "node:fs/promises";
import { createWriteStream, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join, dirname } from "node:path";
import { accountScenarios } from "./account-scenarios.mjs";

const scenario = process.argv[2];
// Standalone feature audits that also run in CI against the development server.
const featureAudits = {
  "npc-barter": "scripts/npc-barter-browser-audit.mjs",
  "coin-split": "scripts/coin-split-browser-audit.mjs",
  "make-change": "scripts/make-change-browser-audit.mjs",
  "attunement": "scripts/attunement-browser-audit.mjs",
  "sell-and-split": "scripts/sell-and-split-browser-audit.mjs",
  "departed-holdings": "scripts/departed-holdings-browser-audit.mjs",
  "economy-health": "scripts/economy-health-browser-audit.mjs",
  "item-identification": "scripts/item-identification-browser-audit.mjs",
  "award-item-details": "scripts/award-item-details-browser-audit.mjs",
  "merchant-purse": "scripts/merchant-purse-browser-audit.mjs",
  "price-breakdown": "scripts/price-breakdown-browser-audit.mjs",
  // Black-market markup labels are audited inside the price-breakdown audit.
  "market-markup": "scripts/price-breakdown-browser-audit.mjs",
  "event-modifiers": "scripts/event-modifiers-browser-audit.mjs",
  factions: "scripts/factions-browser-audit.mjs",
  "favor-market": "scripts/favor-market-browser-audit.mjs",
  "quest-renown": "scripts/quest-renown-browser-audit.mjs",
  "settlement-tiers": "scripts/settlement-tiers-browser-audit.mjs",
  "shop-lists": "scripts/shop-lists-browser-audit.mjs",
  "dice-3d": "scripts/dice-3d-browser-audit.mjs",
  "dice-3d-table": "scripts/dice-3d-table-browser-audit.mjs",
  "preview-as-player": "scripts/preview-as-player-browser-audit.mjs",
  "visibility-center": "scripts/visibility-center-browser-audit.mjs",
  "ledger-export": "scripts/ledger-export-browser-audit.mjs",
  "item-charges": "scripts/item-charges-browser-audit.mjs",
  "xp-milestones": "scripts/xp-milestones-browser-audit.mjs",
  "encounter-xp": "scripts/encounter-xp-browser-audit.mjs",
  "session-recap": "scripts/session-recap-browser-audit.mjs",
  "loot-claims": "scripts/loot-claims-browser-audit.mjs",
  "loot-review": "scripts/loot-review-browser-audit.mjs",
  "loot-fairness": "scripts/loot-fairness-browser-audit.mjs",
  "undo-toasts": "scripts/undo-toasts-browser-audit.mjs",
  "party-inventory": "scripts/party-inventory-browser-audit.mjs",
  "lost-edits": "scripts/lost-edits-browser-audit.mjs",
  "journey-planner": "scripts/journey-planner-browser-audit.mjs",
  "party-split": "scripts/party-split-browser-audit.mjs",
  "tracker-time": "scripts/tracker-time-browser-audit.mjs",
  "run-tracker": "scripts/run-tracker-browser-audit.mjs",
  "simple-tracker": "scripts/simple-tracker-browser-audit.mjs",
  "steward-desk": "scripts/steward-desk-browser-audit.mjs",
  "loot-tables": "scripts/loot-tables-browser-audit.mjs",
  "player-encounter": "scripts/player-encounter-browser-audit.mjs",
  "encounter-lookup": "scripts/encounter-lookup-browser-audit.mjs",
  "encounter-start": "scripts/encounter-start-browser-audit.mjs",
  "quest-log": "scripts/quest-log-browser-audit.mjs",
  "quest-import": "scripts/quest-import-browser-audit.mjs",
  "library-connections": "scripts/library-connections-browser-audit.mjs",
  "campaign-export": "scripts/campaign-export-browser-audit.mjs",
  "index-workbook": "scripts/index-workbook-browser-audit.mjs",
  "import-files": "scripts/import-files-browser-audit.mjs",
  "encounter-delete": "scripts/encounter-delete-browser-audit.mjs",
  "journal-delete": "scripts/journal-delete-browser-audit.mjs",
  "npc-lifecycle": "scripts/npc-lifecycle-browser-audit.mjs",
  "generator-foundation": "scripts/generator-foundation-browser-audit.mjs",
  "npc-generator": "scripts/npc-generator-browser-audit.mjs",
  "quest-generator": "scripts/quest-generator-browser-audit.mjs",
  "dungeon-generator": "scripts/dungeon-generator-browser-audit.mjs",
  "session-prep": "scripts/session-prep-browser-audit.mjs",
  "session-journal-import": "scripts/session-journal-import-browser-audit.mjs",
  "duplicate-filters": "scripts/duplicate-filters-browser-audit.mjs",
  services: "scripts/services-browser-audit.mjs",
  "dm-mobile": "scripts/dm-mobile-browser-audit.mjs",
  compass: "scripts/compass-browser-audit.mjs",
  "themed-confirm": "scripts/themed-confirm-browser-audit.mjs",
  "market-shops": "scripts/market-shops-browser-audit.mjs",
  a11y: "scripts/a11y-browser-audit.mjs",
  landscape: "scripts/landscape-browser-audit.mjs",
  "map-controls": "scripts/map-controls-browser-audit.mjs",
  "map-tokens-footprint": "scripts/map-tokens-footprint-browser-audit.mjs",
  "map-grid-mode": "scripts/map-grid-mode-browser-audit.mjs",
  "map-player-move": "scripts/map-player-move-browser-audit.mjs",
  "map-group-place": "scripts/map-group-place-browser-audit.mjs",
  "map-context-menu": "scripts/map-context-menu-browser-audit.mjs",
  "map-radial": "scripts/map-radial-browser-audit.mjs",
  "map-party-move": "scripts/map-party-move-browser-audit.mjs",
  "map-follow-view": "scripts/map-follow-view-browser-audit.mjs",
  "map-zones": "scripts/map-zones-browser-audit.mjs",
  "map-move-approval": "scripts/map-move-approval-browser-audit.mjs",
  "review-inbox": "scripts/review-inbox-browser-audit.mjs",
  "command-palette": "scripts/command-palette-browser-audit.mjs",
  "player-onboarding": "scripts/player-onboarding-browser-audit.mjs",
  "session-chip": "scripts/session-chip-browser-audit.mjs",
  "campaign-loading": "scripts/campaign-loading-browser-audit.mjs",
  "history-on-demand": "scripts/history-browser-audit.mjs",
};
const known = ["accounts", ...accountScenarios, ...Object.keys(featureAudits)];
if (process.argv.length !== 3 || !known.includes(scenario))
  throw new Error(`Usage: npm run verify:focus -- ${known.join("|")}`);
if (process.env.CI)
  throw new Error("Focused checks are local diagnostics, never a CI release gate.");
const required = readFileSync(".nvmrc", "utf8").trim();
if (process.versions.node.split(".")[0] !== required)
  throw new Error(`Use Node ${required}; run npm run dev:doctor for setup guidance.`);

const root = process.cwd();
const snapshot = await mkdtemp(join(tmpdir(), "lootsplit-focus-"));
const output = resolve("test-results/focused", `${Date.now()}-${scenario}`);
await mkdir(output, { recursive: true });
const children = [];
let interrupted = false;
const stop = (signal = "SIGTERM") => {
  for (const child of children) {
    if (!child.pid) continue;
    try {
      process.kill(process.platform === "win32" ? child.pid : -child.pid, signal);
    } catch (e) {
      if (e.code !== "ESRCH") throw e;
    }
  }
};
const interrupt = () => {
  interrupted = true;
  stop();
};
process.once("SIGINT", interrupt);
process.once("SIGTERM", interrupt);
const startedAt = new Date().toISOString();
const record = {
  scenario,
  startedAt,
  status: "running",
  commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  dirty: Boolean(execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim()),
};
const save = () => writeFile(join(output, "checkpoint.json"), JSON.stringify(record, null, 2));
await save();
const deadline = setTimeout(() => {
  interrupted = true;
  record.status = "timed_out";
  stop("SIGKILL");
}, 300000);
try {
  // Include current edits/untracked source, never a developer's DB, secrets, or browser profiles.
  const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], {
    encoding: "utf8",
  })
    .split("\0")
    .filter(Boolean);
  for (const file of new Set(files)) {
    if (
      /^(data|node_modules|test-results|dist|\.git|\.wrangler)(\/|$)/.test(file) ||
      /(^|\/)\.env($|\.)/.test(file)
    )
      continue;
    const target = join(snapshot, file);
    await mkdir(dirname(target), { recursive: true });
    try {
      await cp(join(root, file), target, { dereference: true });
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    } // tracked deletion
  }
  await symlink(await realpath("node_modules"), join(snapshot, "node_modules"), "dir");
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise((done) => socket.close(done));
  const origin = `http://127.0.0.1:${port}`;
  const log = createWriteStream(join(output, "server.log"));
  const server = spawn(
    process.platform === "win32" ? "npm.cmd" : "npm",
    ["run", "dev", "--", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
    {
      cwd: snapshot,
      env: {
        ...process.env,
        VITE_AUTH_ENABLED: "false",
        LOOTSPLIT_VITE_CACHE_DIR: join(snapshot, ".vite-cache"),
      },
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  children.push(server);
  server.stdout.pipe(log);
  server.stderr.pipe(log);
  let spawnError;
  server.on("error", (e) => {
    spawnError = e;
  });
  const readyDeadline = Date.now() + 90000;
  while (true) {
    if (interrupted) throw new Error("Focused check interrupted");
    if (spawnError || server.exitCode !== null)
      throw spawnError || new Error("Disposable server exited; inspect server.log");
    try {
      if ((await fetch(origin + "/welcome", { signal: AbortSignal.timeout(2000) })).ok) break;
    } catch {
      /* bounded readiness poll */
    }
    if (Date.now() > readyDeadline)
      throw new Error("Disposable server did not become ready within 90 seconds");
    await new Promise((done) => setTimeout(done, 250));
  }
  console.log(`Focused ${scenario}: disposable server ready; diagnostics: ${output}`);
  const args = featureAudits[scenario]
    ? ["--experimental-strip-types", featureAudits[scenario]]
    : [
        "scripts/account-browser-audit.mjs",
        ...(scenario === "accounts" ? [] : ["--scenario", scenario]),
      ];
  const check = spawn(process.execPath, args, {
    cwd: snapshot,
    env: {
      ...process.env,
      ACCOUNT_AUDIT_ORIGIN: origin,
      AUDIT_ORIGIN: origin,
      AUDIT_RESULTS_DIR: output,
    },
    detached: process.platform !== "win32",
    stdio: "inherit",
  });
  children.push(check);
  const [code] = await once(check, "exit");
  if (interrupted || code !== 0)
    throw new Error(`Focused ${scenario} did not pass. Inspect ${output}`);
  record.status = "passed";
} catch (error) {
  record.status =
    record.status === "timed_out" ? "timed_out" : interrupted ? "interrupted" : "failed";
  record.error = error.message;
  console.error(error.message);
  process.exitCode = 1;
} finally {
  clearTimeout(deadline);
  stop("SIGKILL");
  record.finishedAt = new Date().toISOString();
  await save();
  await rm(snapshot, { recursive: true, force: true });
  process.removeListener("SIGINT", interrupt);
  process.removeListener("SIGTERM", interrupt);
}
