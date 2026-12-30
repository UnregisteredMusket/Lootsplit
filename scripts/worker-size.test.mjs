import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { WORKER_FAIL, WORKER_LIMITS, WORKER_WARN, isReferenceData, referenceDataNames, trimWorkerSourceMap, workerSizeReport } from "./worker-size.mjs";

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

// The shape Wrangler's map has: its sources are the server build's files, each with its text.
const DATA = '// node_modules/.nitro/vite/services/ssr/assets/creatures-third-party-JhMVc0pV.js\nvar rows = [\n\t{\n\t\t"key": "tob_aboleth"\n\t}\n];\nvar creatures_third_party_default = { rows };\nexport { creatures_third_party_default as default, rows };\n';
const CODE = '// node_modules/.nitro/vite/services/ssr/assets/router-BvokvIKA.js\nimport { jsx } from "react/jsx-runtime";\nfunction Page() { return jsx("p", {}); }\nexport { Page };\n';
const SERVER = "../../home/runner/work/Lootsplit/Lootsplit/dist/server";

test("the bundled reference data is named from its folder, and only its own built files count as data", () => {
  const names = referenceDataNames(new URL("../src/lib/quire/srd", import.meta.url).pathname);
  for (const name of ["creatures-third-party", "spells-srd-2024", "items-srd-2014", "conditions"]) assert.ok(names.includes(name), name);
  assert.ok(!names.includes("manifest"), "the manifest is not a data chunk");
  assert.equal(isReferenceData(`${SERVER}/_ssr/creatures-third-party-JhMVc0pV.mjs`, names, DATA), true);
  // A hash may begin or end with a dash.
  assert.equal(isReferenceData(`${SERVER}/_ssr/classes-third-party--YEBJiw0.mjs`, names, DATA), true);
  assert.equal(isReferenceData(`${SERVER}/_ssr/rules-srd-2024-C-h-W8X-.mjs`, names, DATA), true);
  // Code keeps its text: another file, a library, a longer name, and a code file with a data file's name.
  assert.equal(isReferenceData(`${SERVER}/_ssr/router-BvokvIKA.mjs`, names, CODE), false);
  assert.equal(isReferenceData(`${SERVER}/_libs/pdfjs-dist.mjs`, names, CODE), false);
  assert.equal(isReferenceData(`${SERVER}/_ssr/conditions-panel-ChaQ69SM.mjs`, names, DATA), false);
  assert.equal(isReferenceData(`${SERVER}/_ssr/conditions-ChaQ69SM.mjs`, names, CODE), false);
  assert.equal(isReferenceData(`${SERVER}/index.mjs`, names, DATA), false);
});

test("the Worker's source map loses the text of the reference data and nothing else", () => {
  const names = ["creatures-third-party", "conditions"];
  const directory = mkdtempSync(join(tmpdir(), "worker-map-"));
  try {
    const map = {
      version: 3,
      sources: [`${SERVER}/_ssr/creatures-third-party-JhMVc0pV.mjs`, `${SERVER}/_ssr/router-BvokvIKA.mjs`, `${SERVER}/_ssr/conditions-ChaQ69SM.mjs`, `${SERVER}/index.mjs`],
      sourceRoot: "/tmp/out",
      sourcesContent: [DATA.repeat(50), CODE, CODE, null],
      mappings: ";;AAAA,SAAS;AACT",
      names: ["rows", "Page"],
    };
    writeFileSync(join(directory, "worker.js"), "export default {};\n");
    writeFileSync(join(directory, "worker.js.map"), JSON.stringify(map));
    const result = trimWorkerSourceMap(directory, names);
    const after = JSON.parse(readFileSync(join(directory, "worker.js.map"), "utf8"));
    assert.equal(result.sources, 1);
    assert.ok(result.bytesAfter < result.bytesBefore - DATA.length * 40, JSON.stringify(result));
    assert.equal(result.bytesAfter, readFileSync(join(directory, "worker.js.map")).length);
    // Every source is still named and mapped; only the data's text is gone (a code file that
    // shares a data file's name keeps its text).
    assert.deepEqual(after, { ...map, sourcesContent: [null, CODE, CODE, null] });
    // A second pass finds nothing to do and leaves the file alone.
    assert.deepEqual(trimWorkerSourceMap(directory, names), { sources: 0, bytesBefore: result.bytesAfter, bytesAfter: result.bytesAfter });
    assert.equal(readFileSync(join(directory, "worker.js"), "utf8"), "export default {};\n");
    // A map that does not carry its sources' text is refused, and stays as it was.
    const bare = JSON.stringify({ version: 3, sources: ["a.mjs"], mappings: "" });
    writeFileSync(join(directory, "worker.js.map"), bare);
    assert.throws(() => trimWorkerSourceMap(directory, names), /does not list its sources with their text/);
    assert.equal(readFileSync(join(directory, "worker.js.map"), "utf8"), bare);
    rmSync(join(directory, "worker.js.map"));
    assert.throws(() => trimWorkerSourceMap(directory, names), /No Worker source map/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("the release bundle step trims the map before it measures it", () => {
  const prepare = readFileSync(new URL("./release-artifact.mjs", import.meta.url), "utf8");
  const [made, trimmed, measured] = ['"deploy", "--dry-run"', "trimWorkerSourceMap(`${root}/worker`, referenceDataNames())", "assertWorkerSize(`${root}/worker`)"].map((text) => prepare.indexOf(text));
  assert.ok(made > 0 && made < trimmed && trimmed < measured, `${made} ${trimmed} ${measured}`);
});
