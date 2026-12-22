// Every bundled Open5e creature file, in one list that both the reference search
// (srd-reference.ts) and the encounter builder's enemy index (encounters/index.mjs) read, so a
// creature source added to the bundle reaches the encounter builder too (owner, 2026-12-22: "Make
// sure the encounter builder is up to date at all times with the index and open5e as well as
// anything else added such as the tome of beasts"). srd-reference.test.ts checks that every
// creatures-*.json file in this folder is listed here.
// No import attribute: the bundlers turn JSON into a module, and a browser on the dev server
// refuses `with { type: "json" }` for it.
/** @type {Record<"creatures-srd-2024" | "creatures-srd-2014" | "creatures-third-party", () => Promise<any>>} */
export const CREATURE_FILES = {
  "creatures-srd-2024": () => import("./creatures-srd-2024.json"),
  "creatures-srd-2014": () => import("./creatures-srd-2014.json"),
  "creatures-third-party": () => import("./creatures-third-party.json"),
};
