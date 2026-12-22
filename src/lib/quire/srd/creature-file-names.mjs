// The names of the bundled creature files, without importing them: the Worker reads these files
// from its static assets (cloudflare/creature-assets.mjs), and the build copies them there
// (scripts/srd-assets-plugin.mjs). srd-reference.test.ts checks this list against
// creature-files.mjs and the folder.
export const CREATURE_FILE_NAMES = /** @type {const} */ (["creatures-srd-2024", "creatures-srd-2014", "creatures-third-party"]);
