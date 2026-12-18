import type { OpenQuery } from "./open5e.ts";
/**
 * Server-only reference read for the search functions. Answers from the bundled SRD copy
 * (srd-reference.ts; owner, 2026-12-17), so a search no longer waits on Open5e. Open5e (cached,
 * retried, friendly errors) is asked only if the bundled section cannot be read.
 */
export async function fetchReference(data: OpenQuery) {
  try {
    const { searchSrdReference } = await import("./srd-reference.ts");
    return await searchSrdReference(data);
  } catch (error) {
    // A refused query (bad section or page) is the caller's error, not a missing file.
    if (error instanceof Error && /Choose a supported|Invalid search/.test(error.message)) throw error;
  }
  const { openUrl, normalizeOpenPage } = await import("./open5e.ts");
  const { readOpen5e } = await import("./open5e-fetch.mjs");
  const { afterResponse } = await import("../../../cloudflare/request-context.mjs");
  // Only the public reference URL (section, edition, search text, page) reaches Open5e.
  const payload = await readOpen5e(openUrl(data), {
    defer: (task) => void afterResponse(task),
  });
  return normalizeOpenPage(payload, data);
}
