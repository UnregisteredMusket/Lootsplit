# Lootsplit coding session manual

Read this at the start of every task, including a new chat, recovered workspace, or handoff. The current user's scope and authorization remain authoritative. This manual does not grant new permission to publish, send email, or change infrastructure.

## 1. Recover the actual state before editing

1. `CLAUDE.md` is the required reading. Use this manual for testing and release detail, `AGENTS.project.md` for owner decisions, `docs/RECOVERY.md` after an interruption, and `docs/FEATURE-INVENTORY.md` for the behavior a change affects.
2. Inspect `git status --short --branch`, the recent log, current remote main and the relevant PR. Preserve uncommitted work. Use an isolated branch/worktree if another task is active; do not overwrite or stop its processes.
3. Check existing verification/deployment runs and the production release identity. A successful merge is not a successful release. An interrupted chat is not proof that a merge or deployment failed.
4. Reuse completed authorized work. Do not automatically rerun tests, deployments, campaign actions or other mutations after an uncertain response. Identify the actual failed stage first.
5. Keep the active task moving through verification and authorized publication; use bounded polling that yields control. Before any handoff, persist the exact branch/head/tree, PR/run IDs, last successful stage, remaining blocker and next action. A user saying "continue" resumes that checkpoint; it does not authorize restarting completed work or treating an active external job as failed.

## 2. Define the smallest useful reproduction

Write down the behavior being changed, the affected data/permissions, and one exact acceptance scenario. For a bug, demonstrate that the scenario fails before changing the implementation where practical. Read existing helpers and tests before creating another implementation.

Prefer a direct unit/API regression for logic and permissions, plus a browser scenario for what a person clicks and sees. Preserve meaningful user flows even when fixtures prepare unrelated prerequisite data. Never replace a user-visible check with a database assertion alone.

## 3. Use the focused local loop before full CI

1. Run `npm run dev:doctor`. If setup is missing, select the Node version in `.nvmrc`, then run `npm run dev:setup`. Setup reuses a matching dependency fingerprint and an already launchable browser. The development container is optional; no production credentials are needed. It already supplies Node22 and the locked setup; reuse it where supported. `dev:doctor` reports the actual browser version/path. Custom executable launch success alone is not full PDF/import compatibility.
2. Run `npm run verify:focus -- SCENARIO`. The command copies current tracked/unignored source into a temporary workspace, uses an empty database and new browser contexts, starts `npm run dev` on its own strict loopback port, records diagnostics, and removes only that temporary workspace on completion.
3. Read a failure's report/trace immediately. Open `npm run verify:report -- RESULTS_DIRECTORY/html` or `npm run verify:trace -- PATH/TO/trace.zip`; focused runs print their results directory and CI retains `test-results/account/html`. Make a targeted correction and rerun that scenario. Use a small repeat only to investigate an observed intermittent failure, not as a default ritual.
4. Once the focused behavior passes, run the related backend/permission tests and `npm run verify:quick`. When changing account-test setup, run `npm run verify:focus -- accounts` to check all scenarios together before submitting CI.
5. After dependency changes, validate a clean `npm ci` with the Node/npm versions used by CI in a disposable directory. Reusing installed modules can conceal an incomplete lockfile; do not regenerate it with a different npm major version.
6. Submit the complete release suite once the local scenario and related checks are stable. If local verification is genuinely blocked, record the exact environment/access blocker and what was verified; do not claim a pass or weaken the release gate. Use CI to resolve that documented gap, not as the ordinary editing loop.

**Sandboxes without `node_modules`.** When the npm registry is unreachable, tests can run with `node --experimental-strip-types --test` plus a loader that stubs missing packages, and TypeScript can be diffed against `main` with any local `tsc`. Treat a clean local `tsc` diff as weak evidence only:

- Without the real package types (React, zod, sonner, `@types/node`…), imported values, component props and callback parameters become `any`. Real assignability errors then disappear, for example a callback typed `() => Promise<void>` that now receives `() => Promise<boolean>` (#180), or a test fixture cast against zod-inferred command types (#162). Both passed a stub-typed `tsc` and were caught by CI's first typecheck.
- Stubbed or older packages also change runtime behaviour (the sandbox zod 3.25 `zod/v4` shim does not clone `.default([])` values the way zod 4.4 does), so a local failure that also fails on `main` is environmental.
- Say in the PR exactly what ran and what could not. CI's typecheck, lint and tests are the gate; don't merge on the local diff alone.

There is no requirement to rerun unrelated local browser suites after each keystroke. Pull requests run the build job (unit tests, typecheck, lint, immutable builds) and every development-server audit; documentation-only PRs run the build job only. Main runs every group, including the packaged Worker and standby audits, before any deployment (owner decision 2026-10-21).

**Do not push to a PR while its verification is running.** A new push cancels the run in progress and starts over; batch documentation and follow-up commits. When a CI step fails, its last output lines appear as a GitHub annotation on the job (readable through the API even where log and artifact downloads are blocked); read it before re-running anything.

## 4. Write tests that diagnose failures

- Use visible roles, labels and scoped locators. Read the actual UI before choosing selectors (for example, an end-session confirmation is an `alertdialog`).
- Wait for the required state or completed operation. Do not add fixed sleeps to hide missing readiness checks. Keep waits that intentionally verify time-dependent animation or recovery behavior, with an explanatory comment.
- A state already true before submission is not an acknowledgement. For partial blacksmith work, `active` remains unchanged while downtime approval is pending. Wait for the session form to clear and the exact downtime record to become `applied` before leaving the page, then retain the original progress/status assertions. A cold navigation can otherwise abort the still-pending command.
- Give scenarios independent accounts, cookies, storage and campaign data. Match rate-limit identity to the tested transport: the loopback standby audit emulates its trusted proxy hop, while production continues to reject caller-supplied CF identity headers. Never fix an audit quota collision by weakening production limits, inserting arbitrary delays or retrying until a minute boundary passes. Shared setup belongs in fixtures, not a preceding test. Use real local API endpoints for unrelated setup and real UI actions for the behavior under test.
- The account suite runs as two Playwright shards (`ACCOUNT_SHARD=1/2`, `2/2`) in parallel CI jobs; locally, `npm run verify:focus -- accounts` still runs every scenario. Scenario coverage and the timeout procedure are in `docs/WEBSITE-ACCOUNTS.md`.
- Run the independent ownership and partial-queue scenarios early so a long new regression cannot be left until the aggregate deadline. Keep the manifest and declaration order aligned; preserve every original scenario and network boundary. Balance independent scenarios using retained per-case timelines from both cold CI and local runs; keep ownership/partial recovery early and await all independent device cleanup before completing each fixture. The account suite uses Playwright Test with `forbidOnly: true`, two workers, independent parallel scenarios, no retries, failure screenshots and traces. Preserve unique scenario accounts, rooms, browser storage and synthetic client identities; never parallelize ordered actions within a scenario. Additional browser contexts are recorded by the runner too. Never turn retries into a way to make a flaky release look green.
- Focused selection rejects unknown scenarios and is refused in CI. The unchanged account audit entry point runs every required scenario by default. Add new scenarios to the manifest and preservation mapping.
- Traces may contain disposable passwords, keys and cookies. Use them only with synthetic local data; never post their contents to a public PR or email. Existing artifact access controls apply. Failure emails remain sanitized summaries.

## 5. Inspect performance before optimizing

The performance log keeps every inclusive ≥15% comparable slowdown automatically (collected hourly). Owner decision 2026-10-21: instead of a per-change reporting duty, the **weekly development speed summary** (`performance-summary.yml`, Mondays) reports verification time, job and step medians, failures and steps that slowed by 15% or more week over week; act on its "Needs attention" list. Use `performance:resolve` only after a diagnosed fix is confirmed by a successful comparable run; never reset a trend because one run was faster. History is never deleted. Details: `docs/PERFORMANCE.md`.

Every bounded verification step already saves start, finish, outcome, commit, run and attempt. `npm run verify:timings` produces a sorted report; CI attaches it to each job summary and diagnostic artifact. Account reports also contain per-scenario durations.

Optimize the slowest required job, because parallel jobs overlap. Do not add their durations together and call that user waiting time. Packaged account/finance checks and interface/title checks run on separate disposable runners against the same immutable build artifact. More concurrency may consume more runner-minutes; measure elapsed time and queueing before adding more jobs.

Report implementation/debugging time, PR verification, main verification and deployment separately when explaining total task duration. Label estimates. Do not describe a four-minute check as a four-minute completed update.

The user requests speed improvements as **before → after, absolute time saved, and percentage reduction**. Calculate `(oldSeconds - newSeconds) / oldSeconds × 100`. Compare the same scope/environment, identify the run or measurement, and say when a comparable baseline is unavailable. Report total task time separately from test execution time; overlapping jobs cannot be added to derive wall time.

## 6. Publish and recover safely

- Follow the user's existing authorization. Preserve all release gates, main-only publishing, stale-commit rejection, serialized deployment and immutable artifact hashes.
- After a code change, fresh complete verification is required. After a diagnosed transient CI failure on unchanged code, retain successful independent groups and rerun only the necessary failed jobs. Rebuilding requires rechecking dependent packages.
- Android signing also requires `android-main-verification.mjs` to read the successful independent `verify.yml` main-push run for the exact commit and its latest-attempt preservation gate. Missing/failed/skipped/stale evidence blocks publication; the release’s own full and native gates remain required. The release is pinned to its own commit (audit G9, owner decision 2026-11-11): before signing and before publishing, `android-main-verification.mjs --on-main` requires that commit to be on main (main's head or an ancestor), so a merge during the release no longer fails it.
- Schema changes ship as a new additive `cloudflare/migrations/NNNN_*.sql` in the PR that needs them. The release job checks, applies and reads them back before deploying (CLOUDFLARE.md); never hand-apply, edit or renumber an applied migration. `scripts/production-migrations.test.mjs` shows what the additive check accepts.
- Check exact PR head and successful checks before merge; reconcile remote main again if it has moved. Never claim deployment merely because a PR merged.
- Confirm the deployment job, expected live commit, and read-only production desktop/mobile audit before saying it is live. Never run destructive browser fixtures against production.
- The live audit first checks the expected identity, every packaged JavaScript/CSS file's content type and SHA-256, and HTML bundle references. Only those read-only readiness probes may repeat within a bounded deadline; browser assertions still run once. Inspect `live-release/readiness.json` for asset URLs, HTTP status, edge ray and Worker version before diagnosing a rollout failure. A matching identity alone is insufficient.
- If upload succeeded but its live check failed, use **Verify existing live website (read only)** with the deployed SHA and its successful main verification run ID. It downloads the original artifact and performs no deploy, rebuild, database write or campaign action. Do not rerun the deployment job merely to repeat its audit.
- Before a handoff/interruption, record branch/PR, latest commit, tests and their environment, run links, remaining failure and next action in the PR description (the PR is the checkpoint; do not add dated entries to `docs/RECOVERY.md`). Push useful completed checkpoints so temporary workspace loss does not erase them.

## 7. Website and backend changelog

Owner rule (2026-10-23): every user-visible website or backend change adds a website changelog entry, published when it goes live. The Changelog page's **Website and backend** filter shows them; Android notes stay in `src/lib/website/changelog.json` and are unaffected.

- **Add one note per PR**: `src/lib/website/web-changes/<branch-name-with-dashes>.json`, for example `feature-coin-split.json` for `feature/coin-split`. One file per branch means parallel PRs never conflict.

  ```json
  {
    "title": "Even coin splits",
    "summary": "One sentence a player understands.",
    "items": ["What changed, in plain words.", "Up to ten short items."],
    "audience": "everyone"
  }
  ```

  `audience` is optional and says which group the note is listed under: `everyone` (the default, also used for notes without the field), `dm`, `players`, `android` or `behind-the-scenes` (server speed, storage, owner monitoring). The list lives in `src/lib/website/web-audiences.json`.

  Write for players and DMs: what they can now do or what no longer goes wrong. No PR numbers, commit hashes, dates, internal audit codes, owner-only email, monitoring internals or anything that weakens security; `scripts/web-changelog.mjs` rejects emails other than `support@lootsplitter.com`, token-like strings and `#123` references. Do not add a commit, date or links: they do not exist yet.

- **Writing rules** (owner's writing-pattern review, 2026-11-07). `validate` and the PR check enforce the first two:
  - **Name the change in the headline.** A title may not start with Clearer, Safer, Faster, Better, Improved, Smoother or Easier: write "Loot reviews on the Desk", not "Faster loot awards".
  - **Keep it short:** title at most 80 characters, summary at most 300, each item at most 300, 1 to 10 items. Split a long item into two rather than dropping content.
  - **One idea per item.** Each item is its own list entry on the page; do not pack a second change into it.
  - **Reassurance lines only where they were at risk.** "Nothing is applied twice" belongs only in a note where a double charge or double award was actually possible; "players never see it" only where a privacy leak was. Otherwise leave the line out.
  - Keep what works: concrete numbers and limits, plain admissions of what was broken, and scope statements such as "this does not change the Android download".
- **How the page shows them.** Each release lists its changes grouped by audience, each change as its own heading, summary and list; the first three are shown and the rest fold behind "N more changes in this release". The headline is the first changes' titles and the summary line counts the changes by audience. The published source and the "Release details / Complete main verification / Publication and live checks" links stay on every release, folded into one "How this was checked" line.
- **User-visible** means any change under `src/`, `cloudflare/`, `public/` or `server/` other than tests and migrations. The **Website changelog note** check (`.github/workflows/web-changelog.yml`) fails such a PR without a note. If nobody can see the change (a refactor, test-only or internal tooling change), put `Web changelog: none — <reason>` on its own line in the PR description or add the `no-web-changelog` label; the check reruns when the description or labels change.
- **Publication is automatic.** Only the main verification build (`verify.yml`, web-build step, `LOOTSPLIT_WEB_CHANGELOG=release`) stamps notes. For each note it finds the main commit that added it, then the first **Deploy verified website** run whose commit contains it and that actually deployed (its `Record live deployment` step succeeded; a superseded release ends `success` without deploying and is never used, see `src/lib/deployment/release-run.mjs`), and groups notes by the UTC day of that deployed commit. A note no deploy contains yet is stamped with the commit being built and its own verification run, which is exactly what the page describes if that artifact goes live; its "Publication and live checks" link points at the publisher's main history until the next main build links the exact run. The entries are compiled into the immutable artifact, so the release job deploys them unchanged and never writes to the repository (no bot commits to `main`, nothing for the push hooks or branch rules to block). Pull request and development builds validate notes and show none of them; `LOOTSPLIT_WEB_CHANGELOG=preview npm run dev` shows them as if HEAD were live, for local review only.
- **Committed history** is `src/lib/website/web-releases.json` (deployed commit, verification and live-check runs per entry; `historyProblems` checks it). `node scripts/web-changelog.mjs freeze` (needs `GH_TOKEN` and full history) moves notes that are already live into it and deletes them; run it in an ordinary PR now and then so the build reads a short window of runs (it runs locally, with no CI run ID; the main build adds a "Website changelog" warning annotation when more than 60 notes are pending). Stamping finds each note's first deploy by binary search over main's linear history (audit G5). It confirms deploys twenty at a time (`CONFIRM_AT_ONCE`): GitHub refuses more than 100 requests at once, and with 115 notes pending the build of main `5ab8ee9a` asked about 106 deploys together and was stopped (HTTP 403). Correct a published entry by editing that file in a PR. A note that is live but not frozen yet may have its wording or `audience` corrected in a PR (stamping uses the commit that added the note, so it stays on its day); never delete or rename one.
- **Verify** with `node --test scripts/web-changelog.test.mjs`; `node scripts/web-changelog.mjs validate` checks every note and the history.

## Help, reference lookups and tooling

Preserve the existing credential-free public `searchOpen5e` GET function for bundled Android clients. Current in-campaign searches use the separate scoped POST function; room credentials must never be put into a reference URL. Unseated local DM searches retain the public lookup protocol. Website role-guide/control updates become bundled APK features only with a separately verified signed Android release.

For focused player-reference feedback, `.github/workflows/player-reference-audit.yml` exercises the complete desktop/mobile player-reference audit in development and a disposable immutable Worker, followed by every account scenario as the same two shards `verify.yml` uses (one job per runtime and shard; the player-reference audit runs in shard 1), with the existing deadlines, workers and zero retries. It runs for affected PR paths, without production secrets or writes. Use its retained failures to reproduce fixture issues when local sockets/browser launch are blocked. This supplemental feedback never replaces the PR/main preservation gates or read-only live verification.

CI browser jobs install Chromium through `.github/actions/playwright-chromium` (`scripts/ci-chromium-install.mjs`), not `playwright install --with-deps`. Every audit launches headless, which Playwright serves from the headless shell, so only that is installed, cached with `actions/cache` (pinned by SHA) under a key of runner image and Playwright version. System libraries go to apt only when the runner lacks some of Playwright's own dry-run list, with bounded, retried phases. The step has its own 12-minute bound and each job's timeout is its earlier test budget plus those 12 minutes. A "Chromium install" notice annotation records cache use, missing packages and phase times; read it before blaming a slow job on the tests. Every workflow that launches Playwright uses it (verify, player references, accessibility, the widget job, the release and live audits, product screenshots). When `apt-get update` cannot reach the Ubuntu archive and only optional font packages are missing, the install warns and continues on the image's own fonts (2026-11-11: the archive was unreachable from every runner image for hours). If an audit ever needs headed Chromium, install it explicitly rather than reverting to `--with-deps` everywhere.

Before freezing a feature checkpoint, review the DM guide (`src/lib/help/content.ts`) and the player guide (`src/lib/help/player-content.ts`) against the final implemented behavior. Both public Help and the in-app Help dialog automatically select the current role. Update affected steps, labels, entry links, prerequisites, DM permissions, player restrictions, import/recovery instructions and website-versus-APK availability in that same change. Search the guide for stale claims; never imply automatic game rules or unsupported offline/approval behavior. Verify player Help remains reachable from Home and Settings & Management, with no DM setup links or descriptions.

Record the reviewed topics and unchanged relevant topics in the PR description, update `docs/FEATURE-INVENTORY.md`, and review README, this manual and the affected feature documentation. Update development instructions whenever implementation, commands, authorization, testing, release or recovery procedures change. This review is part of every added feature, not a later documentation task. Preserve the complete Help/navigation audits in development and the immutable Worker.

Player reference lookup policy is optional campaign journal metadata controlled by the DM-only, stale-checked `reference-policy` command. Legacy journal replacements must retain the authoritative policy. Default lookup permits read-only item/spell/creature indices outside encounters and blocks it during any active campaign encounter. `RoomView.encounterActive` is a boolean derived from the private encounter store and updates on normal polling even if room revision is unchanged; no enemy data or encounter identity is projected. Device encounters use their existing canonical local records. Direct reference routes, cached results and sheet spell searches follow the same policy. Shared searches use POST/no-store and recheck the verified seat/policy before and after source retrieval. Preserve saved sheet reading, private source packs, DM lookup and all character ownership rules. Run the reference-access, encounter, character-play, Library privacy tests and the complete Help/player-reference browser audit in both environments. No migration is needed.

Playwright (including its test runner), TypeScript, ESLint and GitHub Actions are already installed. Reuse them before adding another service or paid dependency. Keep application refactors limited to the behavior being changed; shared test fixtures do not justify an unrelated rewrite of gameplay or account permissions.

Sources: [Playwright assertions](https://playwright.dev/docs/test-assertions), [test isolation and debugging](https://playwright.dev/docs/best-practices), [traces](https://playwright.dev/docs/trace-viewer).

Feature-specific development rules (accounts, monitoring, maps, ships, trade, properties, downtime, blacksmith, encounters, windows, Android widgets) live in each feature's own document under "Development and verification rules".

## Dependencies: one npm version

`package.json` pins the npm that writes and reads `package-lock.json`: `"packageManager": "npm@10.9.9"`, the npm bundled with the Node 22 every workflow installs (`.nvmrc`). Owner, 2026-12-17.

- **Why.** Dependabot takes its npm version from `packageManager` when it names a version; without it, it used its default (npm 11 or newer). npm 10 and npm 11 disagree about one optional peer dependency (`lru-cache`, wanted by nitro's copy of `unstorage`): npm 10 requires the lock entry and npm 11 removes it. So every Dependabot pull request failed at `npm ci` with "Missing: lru-cache@… from lock file" (#437, #500, #507, #554) and was repaired by hand. npm 11 also writes `libc` fields that npm 10 drops, which is why a plain `npm install` on a Dependabot lock used to lose them.
- **Rule.** Change the lock file only with the pinned npm (`npm install --package-lock-only`, or the **Add npm packages** workflow). When the workflows move to a Node whose bundled npm has another major, change `packageManager` and regenerate the lock file with that npm in the same pull request.
- **Guard.** `scripts/npm-version.test.mjs` fails when the npm running the checks has a different major from the pin, or when the lock file carries npm 11's `libc` fields.
- A Dependabot pull request opened before the pin has the old lock: comment `@dependabot recreate` on it, or close it and let the next run redo it.

## Bundled SRD reference

The SRD data the app searches is committed in `src/lib/quire/srd/` (owner, 2026-12-17). Refresh it with `node scripts/build-srd-reference.mjs` (it reads Open5e and refuses to write a short section), review the diff, run `node --experimental-strip-types --test src/lib/quire/srd-reference.test.ts`, and ship it as its own pull request. If the app starts reading a new Open5e field, add it to `SRD_SECTION_FIELDS` in that script and rebuild; the test compares the lists. Browser audits must not depend on Open5e answering.

## Worker bundle size (owner, 2026-12-24)

Cloudflare refuses a release whose Worker source map is over 60 MiB or whose script is over 10 MiB after gzip; the site then stays on its previous build (this happened on 2026-12-22, #583). `scripts/worker-size.mjs` measures the bundle that `release-artifact.mjs prepare` makes, in the build job of every pull request and of main: it prints the sizes, raises a GitHub warning above 58 MiB / 9 MiB, and fails the build above 59 MiB / 9.5 MiB. On 2026-12-24 main measured 57.52 MiB and 6.91 MiB. Most of the bundle is the bundled Open5e reference data. New data for server code is served as static assets and read through `env.ASSETS` (see `cloudflare/creature-assets.mjs`), never imported into `cloudflare/` code. Raising the lines needs the owner's say-so.

Since 2026-12-30 `release-artifact.mjs prepare` first leaves the text of the bundled reference data out of the source map (`trimWorkerSourceMap` in `scripts/worker-size.mjs`). Wrangler's map lists the server build's files as its sources with their whole text, and the 27 data files under `src/lib/quire/srd/` were 18 MiB of a 58 MiB map. A data file's source keeps its name and its mappings and gets `null` for its text, so stack traces read as before; code keeps its text. Measured on the builder review's bundle: 58.51 MiB before, 40.39 MiB after. This does not make the Worker itself smaller: bundled data still counts toward the 10 MiB script limit (7.04 MiB gzip on 2026-12-30), so new data is still served as static assets.

## Where the words live (copy concept, 2026-12-28)

The website and app wording follows the owner's Copybook (Dec 28 copy concept). To change it later:

- **Public pages:** `src/components/website/*.tsx` (one file per page; the shared header and footer are `site.tsx`). Page titles and search descriptions are `PUBLIC_PAGE_META` in `src/lib/deployment/public-urls.mjs`, which also feeds the share tags; item pages build theirs in `src/routes/items.$item.tsx`.
- **Feature directory:** `src/lib/website/feature-catalog.ts`. `summary`/`text` is the short line; `details` is the full specification. When you rename an entry, keep the old name in `aliases` (Features search reads it) and rename it in `feature-access.ts` too.
- **Help:** each topic's first answer is in `src/lib/help/answers.ts` (by guide and topic ID); the full instructions stay in `content.ts` (DM) and `player-content.ts` (players). `answers.test.ts` fails if a topic has no answer or an answer has no topic.
- **App states:** room and save status sentences are in `src/lib/quire/room-state.ts`; the pending notice is `mutationNotice` in `mutation-outcome.ts`; the leave-without-saving question is `confirmDiscard` in `confirm-store.ts`. Never call a pending change done.
- **Verify a copy change:** run the unit tests for the file you touched (`node --experimental-strip-types --test …`), `tsc` and ESLint, then the browser audit that covers the screen (`npm run verify:focus -- website`, `help`, `community` and so on). Most audits find controls by their visible name, so a renamed button or heading needs its audit updated in the same change. Add a website changelog note for any visible change (§7).
