import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { CREATURE_FILE_NAMES } from "../src/lib/quire/srd/creature-file-names.mjs";
const SRD_DIR = join(import.meta.dirname, "../src/lib/quire/srd");
/**
 * Copies the bundled creature files into the client build as `/srd/<name>.json` static assets,
 * where the Worker's encounter enemy index reads them (cloudflare/creature-assets.mjs), and
 * serves the same paths on the dev server. The JSON stays in one place in the repository.
 */
export function srdAssetsPlugin() {
  const files = () => {
    const onDisk = new Set(readdirSync(SRD_DIR));
    for (const name of CREATURE_FILE_NAMES)
      if (!onDisk.has(`${name}.json`)) throw new Error(`Missing bundled creature file ${name}.json`);
    return CREATURE_FILE_NAMES;
  };
  return {
    name: "lootsplit-srd-assets",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const match = /^\/srd\/(creatures-[a-z0-9-]+)\.json$/.exec((req.url ?? "").split("?")[0]);
        if (!match || !files().includes(match[1])) return next();
        res.setHeader("content-type", "application/json");
        res.end(readFileSync(join(SRD_DIR, `${match[1]}.json`)));
      });
    },
    generateBundle() {
      // Only the browser build is served as static assets.
      if (this.environment && this.environment.name !== "client") return;
      for (const name of files())
        this.emitFile({ type: "asset", fileName: `srd/${name}.json`, source: readFileSync(join(SRD_DIR, `${name}.json`)) });
    },
  };
}
