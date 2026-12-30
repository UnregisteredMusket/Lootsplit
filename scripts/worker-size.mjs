// Fails a build whose Worker bundle is too close to Cloudflare's upload limits, so an oversized
// release is caught on the pull request that caused it and not when the release is refused
// (2026-12-22, #583: "encoded sourcemaps must not exceed 60 MiB"; owner, 2026-12-24: "Add the check").
// Read by release-artifact.mjs right after Wrangler makes the uploadable bundle.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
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

/**
 * The names of the bundled reference data files (`creatures-third-party`, `spells-srd-2024`…):
 * the JSON under `src/lib/quire/srd/`, without its small manifest. The server build makes one
 * chunk of each.
 * @param {string} [directory]
 */
export function referenceDataNames(directory = "src/lib/quire/srd") {
  return readdirSync(directory)
    .filter((f) => f.endsWith(".json") && f !== "manifest.json")
    .map((f) => f.slice(0, -".json".length))
    .sort();
}

/**
 * Whether a source in the Worker's source map is one of those data chunks. Wrangler bundles the
 * server build's output, so a source is a built file such as
 * `…/dist/server/_ssr/creatures-third-party-JhMVc0pV.mjs`: the data's name, the build's
 * eight-character hash, `.mjs`. Its text is the rows and nothing else (`var rows = [ … ];` and an
 * export), so a code file that happened to share a data file's name keeps its text.
 * @param {string} source @param {string[]} names @param {string} text
 */
export function isReferenceData(source, names, text) {
  const file = /\/_ssr\/([^/]+)-[A-Za-z0-9_-]{8}\.mjs$/.exec(source)?.[1];
  if (!file || !names.includes(file)) return false;
  return /^(?:\/\/[^\n]*\n)*(?:var|const|let) rows = \[/.test(text) && !/^import\s/m.test(text);
}

/**
 * Leaves the text of the bundled reference data out of the Worker's source map. That text is the
 * books' data, not code: no stack trace points into it, and it was 18 MiB of a 58 MiB map with
 * Cloudflare's limit at 60 (2026-12-30; owner: "Finish everything", after being told builds fail
 * above 59). Every source keeps its name and every mapping stays, so a trace reads as before; a
 * source without its text is `null` in `sourcesContent`, which the source map format allows.
 * Nothing is removed from the Worker itself.
 * @param {string} directory The bundle Wrangler wrote (one script and its source map).
 * @param {string[]} names From `referenceDataNames()`.
 * @returns {{ sources: number, bytesBefore: number, bytesAfter: number }}
 */
export function trimWorkerSourceMap(directory, names) {
  const map = readdirSync(directory).find((f) => f.endsWith(".js.map"));
  if (!map) throw new Error(`No Worker source map in ${directory}`);
  const path = join(directory, map);
  const before = readFileSync(path);
  const json = JSON.parse(before.toString("utf8"));
  if (!Array.isArray(json.sources) || !Array.isArray(json.sourcesContent) || json.sources.length !== json.sourcesContent.length)
    throw new Error(`${path} does not list its sources with their text; it was left as Wrangler wrote it`);
  let sources = 0;
  json.sourcesContent = json.sourcesContent.map((text, i) => {
    if (typeof text !== "string" || !isReferenceData(String(json.sources[i]), names, text)) return text;
    sources += 1;
    return null;
  });
  if (!sources) return { sources, bytesBefore: before.length, bytesAfter: before.length };
  const after = Buffer.from(JSON.stringify(json), "utf8");
  writeFileSync(path, after);
  return { sources, bytesBefore: before.length, bytesAfter: after.length };
}

/** Prints the sizes, a GitHub warning when close, and throws when past the safety line. @param {string} directory */
export function assertWorkerSize(directory) {
  const report = workerSizeReport(measureWorker(directory));
  console.log(report.summary);
  for (const warning of report.warnings) console.log(`::warning title=Worker bundle is close to Cloudflare's limit::${warning}`);
  if (report.failures.length) throw new Error(report.failures.join("\n"));
}
