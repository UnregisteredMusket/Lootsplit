# Lootsplitter completeness audit, December 4, 2026

**Scope:** every pull request opened since November 4 (#427 to #500), the owner's requests recorded in `claude/shared-status.md`, the November 10 audit and its fix prompt, the factions spec, the GitHub Actions history and the production monitoring tables. This was a read-only audit: no code, workflow or data was changed.

## Summary

**What's live:** `f4295e7` (#498) on lootsplitter.com and the workers.dev address, both checked today. All 73 PRs from #427 to #499 are merged. The last release ran on November 11 and passed main's checks and the live audit. Nothing has merged since then except Dependabot activity.

**Matches the requests:**
- Every owner queue from November 4 to November 11 was built: ledger trust fixes, loot phases 5 and 6, "deepen what exists", factions and Favor, 3D dice, settlement tiers and limits, shop lists, and Android 1.17.0 to 1.19.0.
- Of the 22 audit decisions, 18 were built as decided. The other four were handed back to the owner on November 11: G1, I10, the G11 secrets and the G13 second store.

**Discrepancies (17):**
- Two items from the November 10 fix prompt were never built and never reported as left: **G2** (3D dice can show the wrong faces) and **H9** (the Android signing job runs npm install scripts). My November 11 report said every no-decision finding was live. That was wrong for these two.
- The weekly **secret scan has failed three weeks running**, and nothing surfaced it, because the job is set to continue on error.
- The **multiplayer probe** failed 13 times this month, mostly in the same cleanup step. It is red right now.
- **Dependabot security updates cannot land**: the lock-file problem from #437 is back.
- **G1 and the failure email were never switched on.**
- A few records are stale, and some smaller gaps are listed below.

## 1. Requests and what shipped

| When | Owner request | Delivered | Status |
| --- | --- | --- | --- |
| Nov 3–4 | Loot phase 4, then "item 1, then 2, 3 and 4" (trust fixes, phases 5–6, deepen what exists, CI speed) | #407–#426 | Done |
| Nov 4 | Black-market markup as labels, percent as a DM option | #427 | Done. The offer to hide the copper effect (it still lets players work out the percent) was never answered. |
| Nov 5 | Queue 1–5: Android 1.17.0, event modifiers, economy health, visibility page, return to party, award-time item details, encounter XP, research, archive footprint | #428–#436, #443 | Done |
| Nov 5 | Factions spec: renown, tiers, party median, Favor from renown gains (never removed by losses), per-faction and per-shop tier prices, favor market with optional templates, quest renown | #438, #439, #441 | Done. Every spec field was found in the code: `favorRatePercent`, `shopPriceByTier`, median, `FAVOR_TEMPLATES`. |
| Nov 6 | DM 3D dice, never on the TV; "a few passes looking for bugs" | #445–#454 | Done |
| Nov 7 | Copy cleanup, Android 1.18.0, leftovers and flake root causes | #455–#463 | Done |
| Nov 8 | "Fix it": haptics, Uses left | #464, #465 | Done |
| Nov 10 | Settlement tiers (decisions 7–9), DM exempt from the sale cap, shop lists replacing S3 | #468, #471–#473 | Done |
| Nov 10 | Full audit, then the fix prompt (12 branches) | #477–#491, #499 | Mostly done. **G2 and H9 missing** (D1). |
| Nov 11 | "Make the recommended changes" (22 decisions) | #492–#498 | Built: B1, B4, A1, C2, H3, A8, A9, C3, C5, E4, F6, G6, G9, G10, H1, H2, H5, and the code side of G11 and G13. E8 and F8 deliberately left. Owner actions open: G1, I10, the G11 secrets and the G13 store. |
| Nov 17 | Steps for the GitHub ruleset (G1) | Instructions given | **Not enabled** (D5) |

## 2. Discrepancies and incomplete work

Ranked by impact. Each item was checked against `main` at `f4295e7` or against the logs named.

| # | Finding | Evidence | Fix |
| --- | --- | --- | --- |
| D1 | **G2 and H9 were in the fix prompt (branch 10) but never built, and no PR lists them as left.** G2: when the 3D dice land on the wrong faces, the code only logs a console warning and the wrong faces stay on screen. H9: the signing job runs `npm ci` with install scripts, in the same job that later decodes the keystore. | `src/components/dice-roll-3d.tsx:127-129`; `.github/workflows/android-release.yml:87` (`release-apk`, keystore at about line 111); neither ID appears in #477–#499. | G2: on a mismatch, hide the dice and keep the caption; add a 200-roll soak test. H9: `npm ci --ignore-scripts`, and build in a job without the keystore. |
| D2 | **The weekly secret scan (gitleaks, full history) failed on Nov 16, 23 and 30, and nothing surfaced it.** The job has `continue-on-error: true`, so the run reports success and the Field monitor stays green. All 7 hits are historical: test fixtures in 3 scripts; the third-party Grok template's preview OAuth client secret in `src/lib/auth/preview.ts` (Sep 30; the file is gone from `main`); and seat tokens in `data/cloud-rooms.json` (Oct 1) for rooms `X7QRB` and `UXNC9`, which don't exist in production. No live Lootsplitter credential was found. Push-time scans pass because they cover only new commits. | Code-health runs 43898542160, 45233517740, 46491030753 (job "Committed secrets (gitleaks)"); no `.gitleaks.toml`. | Add `.gitleaks.toml` allowlisting the fixtures and the template commits, so a failure means something new. Then make the job fail the run, or have the monitor report the job itself. |
| D3 | **Multiplayer round-trip probe: 13 failures in 1,470 probes since Nov 4.** Twelve timed out after 10 s in the cleanup step and one in the revision step: Nov 6, 7, 9, 11, three on Nov 16, Nov 18, 22, 24, 25, Dec 1, and today at 15:00 UTC. The widget's Multiplayer incident is red now; the previous probe, 3.5 minutes earlier, passed. This was never investigated or recorded. Worker errors over the same period were 0 or 1 a day. | `owner_monitor_logs` source `multiplayer`; `owner_monitor_incidents` "Multiplayer" (`MULTIPLAYER_PROBE_TIMEOUT`, failedStep `cleanup`). | Find out what the cleanup step waits on (likely a D1 delete or a lock). Give cleanup its own deadline, or don't let a cleanup timeout count as a failed round trip. |
| D4 | **Dependabot security updates can't land.** PR #500 (glob 13 → 14, opened Dec 2) fails `npm ci` with "Missing: lru-cache@11.5.4 from lock file". This is the same lock defect fixed by hand on #437. OSV reports 2 medium advisories, both dev-only: glob 13.0.6 (GHSA-3g3m-2fjr-6pw4) and minimatch 10.2.6 (GHSA-g3hv-75wg-m249). | #500 check runs; latest scheduled OSV scan. | Restore the lock entry on #500, as on #437. Then find out why the npm used by Dependabot drops it. |
| D5 | **G1 is not enabled.** `main` reports `protected=false` and has 0 rules, although the ruleset steps were given on Nov 17. | `GET /branches/main`, `GET /rules/branches/main`. | Owner: create the ruleset (require `verify`, branches up to date). |
| D6 | **Failure email is still not configured (G11).** The two failure reports since Nov 12 (#500) logged "Email status: not_configured", so nobody was emailed. | "Report workflow failure" runs on Dec 2. | Owner: add `RESEND_API_KEY`, `FAILURE_REPORT_EMAIL`, `FAILURE_REPORT_FROM`. |
| D7 | **The E1 Features page catch-up is incomplete.** Economy health, Make change and Return to party shipped and are in Help and the feature inventory, but not on the Features page. #485's reverse-coverage test didn't catch them. | `src/lib/website/feature-catalog.ts` has no entry for any of the three. | Add the three entries and widen the test to every DM Help topic. |
| D8 | **I10 is not done, and its local work was lost.** `chore/unused-template-files` was never pushed, and this session's container was replaced. The template leftovers are still there: `package.json` name `app-builder-workspace`, `startup.sh`, `src/lib/multiplayer/p2p.ts` and `index.ts`, and unused packages. | Repository root. | Owner's choice from Nov 11 (remove mode in npm-add, or a local `npm uninstall`); then redo the branch. |
| D9 | **Records that say the wrong thing.** `docs/prompts/README.md` still lists prompt 4 as "In progress (2026-11-11)". The Nov 10 audit has no closure section; the October audits got one in #411. `shared-status.md` still says "Claimed 2026-11-05" for a finished queue, and its "Who owns what" table lists award-time charges and encounter XP as next, though both shipped. | Files named. | One docs PR, plus a status edit. |
| D10 | **The ship Overrides form still resets on save.** It is keyed by content (`shipFingerprint`). #482 left it as a known follow-up. | `src/components/ship-management.tsx:146`. | Key it by `h.id`. |
| D11 | **The Nov 16 weekly speed summary's "Needs attention" list was never acted on**: `dev-player-onboarding` 30 s → 41 s (+37%) and `Run npm ci` 30 s → 39 s (+30%). CLAUDE.md says to act on that list. The Nov 23 and Nov 30 summaries were clean. | Weekly summary run 43974543049. | Look into both, or record why no action is needed. |
| D12 | **Scheduled jobs run far less often than configured.** "Record performance regressions" is hourly but ran 63 times in 22 days (about 3 a day, and only once a day on Dec 1–3). The daily report marks the performance source stale. The daily offsite backup ran 21 of 22 days (none on Dec 1), and runs land 8–26 hours after 09:17 UTC. Every backup that ran succeeded, and the weekly standby recovery check passed 3 of 3. GitHub delays and drops scheduled runs; no code is at fault. | Actions history since Nov 12; `owner_monitor_reports` Dec 3. | Have the Worker's cron start the workflows, or accept the gaps and say so in the monitor. Owner's call. |
| D13 | **Android is three protocols behind the website.** The website is at protocol 34; 1.19.0 bundles 31. The Nov 11 changes (player-link trades on the shared engine, expected-price refusals, faction sale cap on the device path, and the rest) reach phones only with the next release, versionCode 28. This was by design and the owner was told; it's listed because nothing is scheduled. | `src/lib/website/release.json`, shared status. | Release 1.20.0 when convenient (claim versionCode 28 first). |
| D14 | **Stale open items on GitHub.** PR #333 (map menu accessible name) has been open since Oct 26. It is mergeable but its CI is five weeks old. Issue #48 (domain-migration checklist) has every box unticked, although the cutover finished Oct 22. | GitHub. | Re-run and merge #333, or close it. Tick or close #48. |
| D15 | **Known privacy follow-ups still open:** a `trade-offer` to a real non-NPC account answers differently from an unknown ID (#489), and NPC IDs created before the fix stay guessable (#479). | PR bodies. | Small branch for the first; the second was accepted. |
| D16 | **Node 20 deprecation.** The pinned `actions/checkout`, `setup-node` and `upload-artifact` (v4.4.0) are forced onto Node 24, with a warning on every run. | Run annotations. | Bump the pins before GitHub removes Node 20. |
| D17 | **Audit backlog not started** (P3, optional by design): H4, H6, H8, F10, I4–I9, I11, I12. | Nov 10 audit. | Schedule when convenient. |

## 3. Logs (Nov 4 – Dec 4)

- **Field monitor:** a daily report exists for every day, Nov 4 through Dec 3. There were 1,471 half-hour slots: 1,426 complete, 45 partial and 0 missed. The partials are midnight slots where Cloudflare traffic readings timed out; they are recorded as gaps. The Dec 3 report is 437 KB, under the 2 MB row limit.
- **Incidents now:** Multiplayer is red (D3), and #500's two workflows are red (D4). Everything else is healthy or retired.
- **Worker errors:** 0–1 a day, about 2,000–2,200 requests a day.
- **Production D1:** 283.7 MB, up from 237.7 MB on Nov 10 (about 1.9 MB a day, slower than before). The latest migration is 0033. There are 4 accounts and 14 campaigns, and no bug or community reports were filed.
- **CI:** main has had no failed runs since Nov 11. Since Nov 12 there were 203 runs: scheduled jobs, Dependabot jobs, and #500's failed checks.

## 4. Waiting on the owner

- **G1:** the ruleset.
- **I10:** removal method, and whether the template files can go.
- **G11:** the failure-email secrets.
- **G13:** a second backup store.
- **W9:** the demo campaign, open since Oct 23.
- **Black-market markup:** whether to hide the copper effect that reveals the percent (Nov 4).
- **A02:** `minifyEnabled false` (Oct 21 audit).
- **Deferred:** the services items (need a new plan), hex grids, and chained archive deltas (optional).

## 5. Checked and consistent

- The live commit matches `main` on both hosts. The Updates page shows the Nov 10–11 notes, and Downloads offers 1.19.0 with checksum `9b158fb1…cc8e3b`.
- The decisions were spot-checked in code, and each is present as decided:
  - B1: event filter by shop and place.
  - B4: link rotation, kept across reopen.
  - H3: wait per network, with an email-wide ceiling.
  - C3: seven guarded deletes in the deletion batch.
  - F6: `MAX_FACTIONS_BYTES` 400,000.
  - G6: "live, unaudited" flag.
  - G9: release pinned to `GITHUB_SHA`.
  - G10: own queue for the backup.
  - G13: backup validated against the live commit.
  - H2: site-wide storage guard.
  - G11 (code side): cancelled runs skipped, three workflows added.
- Every merged PR from #477 to #499 was read. Their "left" sections match the open items above, except G2 and H9, which none mentions.

## Method and limits

- **Sources:** GitHub REST through `gh` (PRs, runs, jobs, logs, annotations), read-only SQL on production D1, and the repository at `f4295e7`.
- **Not run:** tests (no `node_modules` in this session).
- **Not readable:** Dependabot alerts (403); the OSV scan output was read instead.
- **Live pages:** the sandbox proxy blocks the site from the shell, so I read them with WebFetch. One false lead was ruled out: the bare `/downloads` and `/updates` URLs returned a weeks-old copy (Android 1.17.0, Nov 6). That copy came from the fetch tool's own cache. The same pages with a query string, a different host case, or on the workers.dev host all showed current content.

## Resolution (2026-12-04, owner: "Fix the issues using your best judgement")

| # | Resolution |
| --- | --- |
| D1 | G2 #504; H9 #503. |
| D2 | `.gitleaks.toml` allowlists the 7 triaged commits; the job now fails the run (#503). |
| D3 | Not an outage: 12 of 13 red probes had passed every check in 10.3–12.3 s. Bound raised to 25 s, with runs above 10 s reported as slow (#501). |
| D4 | Lock entry restored on #500. |
| D5, D6 | Owner actions (GitHub rules; failure-email secrets). |
| D7 | Three Features entries (#502). |
| D8 | I10 redone (#505). |
| D9 | Prompt 4's row, this audit's closure in the Nov 10 report, and shared status (this PR). |
| D10 | Ship Overrides keyed by ship (#502). |
| D11 | Judged no action: npm ci +30% matches the packages added that week (3D dice, haptics) and #505 removes 79 packages; dev-player-onboarding wasn't flagged again on Nov 23 or Nov 30. |
| D12 | Left: GitHub throttles scheduled workflows; the monitor already reports the gaps explicitly. |
| D13 | Android 1.20.0 (versionCode 28) after these merge. |
| D14 | #333 brought up to date and merged when green; issue #48 closed with a note. |
| D15 | Trade offers to unseen real purses answer as unknown IDs (#502, privacy-reviewed). |
| D16 | Deliberately not changed: GitHub already runs the pinned actions on Node 24; major bumps of 30 workflows go in their own change (#503 explains). |
| D17 | P3 backlog, optional. |
