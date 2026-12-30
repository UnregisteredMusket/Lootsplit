import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { assertRuntimeConfig } from "./runtime-policy.mjs";
import { assertWorkersDev } from "./domain-readiness.mjs";
import { assertWorkerSize, referenceDataNames, trimWorkerSourceMap } from "./worker-size.mjs";

const root = "dist/website-release";
export function fileHashes(directory, prefix = "") {
  return Object.fromEntries(readdirSync(join(directory, prefix), { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const name = prefix + entry.name;
      assert.ok(!entry.isSymbolicLink(), `Symlinks are not release files: ${name}`);
      if (entry.isDirectory()) return Object.entries(fileHashes(directory, name + "/"));
      if (name === "manifest.json") return [];
      return [[name, createHash("sha256").update(readFileSync(join(directory, name))).digest("hex")]];
    }));
}
export function verifyArtifact(directory, expectedSha) {
  const manifest = JSON.parse(readFileSync(join(directory, "manifest.json"), "utf8"));
  assert.equal(manifest.commit, expectedSha, "Artifact is from a different commit");
  assert.deepEqual(fileHashes(directory), manifest.files, "Verified release files changed");
  return manifest;
}

/** The uploadable Wrangler config for the verified artifact. It must keep workers.dev on (P1-1). */
export function releaseConfig(source) {
  const config = source
    .replace('main = "cloudflare/worker.mjs"', 'main = "worker/worker.js"\nno_bundle = true\nkeep_vars = true')
    .replace('directory = "./dist/client"', 'directory = "./assets"')
    .replace('migrations_dir = "cloudflare/migrations"', 'migrations_dir = "migrations"');
  assert.ok(config.includes('no_bundle = true'));
  assertWorkersDev(config, "release wrangler.toml");
  return config;
}

if (process.argv[1]?.endsWith("/release-artifact.mjs")) {
  const mode = process.argv[2];
  const commit = process.env.RELEASE_SHA || process.env.GITHUB_SHA || execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  assert.match(commit, /^[a-f0-9]{40}$/);
  if (mode === "prepare") {
    rmSync(root, { recursive: true, force: true });
    mkdirSync(root, { recursive: true });
    // Vite has already built once. Wrangler produces the final uploadable bundle once.
    execFileSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "deploy", "--dry-run", "--outdir", `${root}/worker`], { stdio: "inherit" });
    // The source map names every source but does not carry the text of the bundled reference data.
    const trimmed = trimWorkerSourceMap(`${root}/worker`, referenceDataNames());
    console.log(`Worker source map: the text of ${trimmed.sources} reference data files left out (${(trimmed.bytesBefore / 1048576).toFixed(2)} MiB to ${(trimmed.bytesAfter / 1048576).toFixed(2)} MiB)`);
    // Stop here, on the pull request, when the bundle nears Cloudflare's upload limits.
    assertWorkerSize(`${root}/worker`);
    cpSync("dist/client", `${root}/assets`, { recursive: true });
    cpSync("cloudflare/migrations", `${root}/migrations`, { recursive: true });
    cpSync("cloudflare/runtime-policy.json", `${root}/runtime-policy.json`);
    const config = releaseConfig(readFileSync("wrangler.toml", "utf8"));
    assertRuntimeConfig(config, JSON.parse(readFileSync(`${root}/runtime-policy.json`, "utf8")));
    writeFileSync(`${root}/wrangler.toml`, config);
    writeFileSync(`${root}/assets/assets/release-identity.json`, JSON.stringify({ commit, runId: process.env.GITHUB_RUN_ID || "local" }) + "\n");
    writeFileSync(`${root}/manifest.json`, JSON.stringify({ commit, files: fileHashes(root) }, null, 2) + "\n");
  } else if (mode !== "verify") throw new Error("Use prepare or verify");
  const manifest = verifyArtifact(root, commit);
  console.log(`Verified ${Object.keys(manifest.files).length} release files for ${commit}`);
}
