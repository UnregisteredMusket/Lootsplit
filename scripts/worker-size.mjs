// Fails a build whose Worker bundle is too close to Cloudflare's upload limits, so an oversized
// release is caught on the pull request that caused it and not when the release is refused
// (2026-12-22, #583: "encoded sourcemaps must not exceed 60 MiB"; owner, 2026-12-24: "Add the check").
// Read by release-artifact.mjs right after Wrangler makes the uploadable bundle.
import { readFileSync, readdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join } from "node:path";

const MiB = 1024 * 1024;
/** Cloudflare's limits for a paid-plan Worker upload: the source map, and the script after gzip. */
export const WORKER_LIMITS = Object.freeze({ sourceMapBytes: 60 * MiB, gzipBytes: 10 * MiB });
/** Refuse above these: 1 MiB short of the source-map limit and 0.5 MiB short of the script's. */
export const WORKER_FAIL = Object.freeze({ sourceMapBytes: 59 * MiB, gzipBytes: 9.5 * MiB });
/** Warn above these, while there is still room to act. */
export const WORKER_WARN = Object.freeze({ sourceMapBytes: 58 * MiB, gzipBytes: 9 * MiB });

const mib = (bytes) => `${(bytes / MiB).toFixed(2)} MiB`;
/**
 * @param {{ sourceMapBytes: number, gzipBytes: number }} size
 * @returns {{ failures: string[], warnings: string[], summary: string }}
 */
export function workerSizeReport(size) {
  const failures = [], warnings = [];
  for (const [key, name] of /** @type {const} */ ([["sourceMapBytes", "source map"], ["gzipBytes", "script (gzip)"]])) {
    const line = `Worker ${name} is ${mib(size[key])}; Cloudflare refuses a release above ${mib(WORKER_LIMITS[key])}`;
    if (size[key] > WORKER_FAIL[key]) failures.push(`${line}. This build is past the ${mib(WORKER_FAIL[key])} safety line. Most of the bundle is bundled reference data: serve new data as static assets and read it through env.ASSETS (as cloudflare/creature-assets.mjs does) instead of importing it into server code.`);
    else if (size[key] > WORKER_WARN[key]) warnings.push(`${line}. ${mib(WORKER_FAIL[key] - size[key])} left before builds fail.`);
  }
  return { failures, warnings, summary: `Worker bundle: source map ${mib(size.sourceMapBytes)} of ${mib(WORKER_LIMITS.sourceMapBytes)}, script ${mib(size.gzipBytes)} gzip of ${mib(WORKER_LIMITS.gzipBytes)}` };
}

/** The sizes of the bundle Wrangler wrote to `directory` (one script and its source map). @param {string} directory */
export function measureWorker(directory) {
  const files = readdirSync(directory);
  const script = files.find((f) => f.endsWith(".js")), map = files.find((f) => f.endsWith(".js.map"));
  if (!script || !map) throw new Error(`No Worker script and source map in ${directory}`);
  return { sourceMapBytes: readFileSync(join(directory, map)).length, gzipBytes: gzipSync(readFileSync(join(directory, script))).length };
}

/** Prints the sizes, a GitHub warning when close, and throws when past the safety line. @param {string} directory */
export function assertWorkerSize(directory) {
  const report = workerSizeReport(measureWorker(directory));
  console.log(report.summary);
  for (const warning of report.warnings) console.log(`::warning title=Worker bundle is close to Cloudflare's limit::${warning}`);
  if (report.failures.length) throw new Error(report.failures.join("\n"));
}
