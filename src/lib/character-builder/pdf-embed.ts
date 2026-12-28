/**
 * The whole character inside a Lootsplitter PDF sheet (sheet-pdf.ts), kept apart from the PDF
 * writer so the importer can read it without loading pdf-lib.
 */
/** The hidden form field that carries the character. */
export const EMBEDDED_FIELD = "LootsplitterCharacter";
export const EMBEDDED_PREFIX = "lootsplitter-character:v1:";

export function toBase64(bytes: Uint8Array) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/**
 * The character a Lootsplitter PDF carries, from its form fields (as `readPdfPlain` returns
 * them), or null for any other sheet. The caller validates it with the sheet schema.
 */
export function embeddedCharacter(fields: Record<string, string>): unknown {
  const raw = fields[EMBEDDED_FIELD];
  if (!raw || !raw.startsWith(EMBEDDED_PREFIX)) return null;
  try {
    const bin = atob(raw.slice(EMBEDDED_PREFIX.length));
    const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}
