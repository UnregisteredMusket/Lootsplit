import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { WORKER_FAIL, WORKER_LIMITS, WORKER_WARN, workerSizeReport } from "./worker-size.mjs";

const MiB = 1024 * 1024;

test("a bundle with room passes quietly and says how big it is", () => {
  const report = workerSizeReport({ sourceMapBytes: 57.5 * MiB, gzipBytes: 7.26 * MiB });
  assert.deepEqual([report.failures, report.warnings], [[], []]);
  assert.equal(report.summary, "Worker bundle: source map 57.50 MiB of 60.00 MiB, script 7.26 MiB gzip of 10.00 MiB");
});

test("close to a limit warns with what is left; past the safety line fails and says what to do", () => {
  const near = workerSizeReport({ sourceMapBytes: 58.4 * MiB, gzipBytes: 9.2 * MiB });
  assert.equal(near.failures.length, 0);
  assert.equal(near.warnings.length, 2);
  assert.match(near.warnings[0], /source map is 58\.40 MiB.*0\.60 MiB left before builds fail/);
  const over = workerSizeReport({ sourceMapBytes: 59.2 * MiB, gzipBytes: 7 * MiB });
  assert.equal(over.failures.length, 1);
  assert.match(over.failures[0], /source map is 59\.20 MiB.*refuses a release above 60\.00 MiB.*static assets/);
  assert.equal(workerSizeReport({ sourceMapBytes: 10 * MiB, gzipBytes: 9.6 * MiB }).failures.length, 1);
  // The size Cloudflare refused on 2026-12-22 (#583) would have failed here.
  assert.equal(workerSizeReport({ sourceMapBytes: 62 * MiB, gzipBytes: 7 * MiB }).failures.length, 1);
});

test("the lines are ordered warn < fail < Cloudflare's limit, and the release bundle step runs the check", () => {
  for (const key of ["sourceMapBytes", "gzipBytes"]) assert.ok(WORKER_WARN[key] < WORKER_FAIL[key] && WORKER_FAIL[key] < WORKER_LIMITS[key], key);
  const prepare = readFileSync(new URL("./release-artifact.mjs", import.meta.url), "utf8");
  assert.ok(prepare.indexOf("assertWorkerSize(`${root}/worker`)") > prepare.indexOf('"deploy", "--dry-run"'), "release-artifact.mjs checks the bundle Wrangler just made");
});
