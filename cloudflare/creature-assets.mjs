import { CREATURE_FILE_NAMES } from "../src/lib/quire/srd/creature-file-names.mjs";
/**
 * The encounter enemy index's creature files, read from the Worker's static assets
 * (`/srd/<name>.json`, copied there by scripts/srd-assets-plugin.mjs at build time) rather than
 * bundled into the Worker's code, which would carry a second copy beside the app server's and
 * pushed the upload past Cloudflare's 60 MiB source-map limit (release run 51091979502,
 * 2026-12-22). A file that cannot be read is left out; none at all is an error, so the caller
 * falls back to Open5e.
 * @param {{fetch: (request: Request) => Promise<Response>}} assets the ASSETS binding (or the dev server's stand-in)
 * @param {string} origin any URL on this site
 * @returns {() => Promise<{rows: any[]}>}
 */
export function assetCreatures(assets, origin) {
  return async () => {
    const files = await Promise.allSettled(
      CREATURE_FILE_NAMES.map(async (name) => {
        const response = await assets.fetch(new Request(new URL(`/srd/${name}.json`, origin)));
        if (!response.ok) throw new Error(`${name}: ${response.status}`);
        const data = await response.json();
        return Array.isArray(data?.rows) ? data.rows : [];
      }),
    );
    const rows = files.flatMap((f) => (f.status === "fulfilled" ? f.value : []));
    if (!rows.length) throw new Error("No creature file could be read from the static assets.");
    return { rows };
  };
}
