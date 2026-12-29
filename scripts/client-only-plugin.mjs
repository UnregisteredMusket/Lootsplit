// Libraries that only ever run in the browser, kept out of the Worker bundle (its source map
// must stay under Cloudflare's 60 MiB limit; scripts/worker-size.mjs). On the server build the
// import resolves to a stub whose functions throw: nothing on the server makes PDFs.
const STUBS = {
  // pdf-lib: the fillable character sheet (src/lib/character-builder/sheet-pdf.ts).
  "pdf-lib": `const no = () => { throw new Error("PDF sheets are made in the browser."); };
export const PDFDocument = { create: no, load: no };
export const StandardFonts = {};
export const rgb = no;
export const PDFName = { of: no };
export const PDFString = { of: no };
export class PDFFont {}
export class PDFPage {}
export class PDFForm {}`,
};
const PREFIX = "\0client-only:";

export function clientOnlyPlugin() {
  return {
    name: "lootsplit-client-only",
    enforce: "pre",
    resolveId(id, _importer, options) {
      if (options?.ssr && Object.hasOwn(STUBS, id)) return PREFIX + id;
      return null;
    },
    load(id) {
      if (id.startsWith(PREFIX)) return STUBS[id.slice(PREFIX.length)];
      return null;
    },
  };
}
