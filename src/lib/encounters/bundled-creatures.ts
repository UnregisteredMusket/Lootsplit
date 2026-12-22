// The bundled Open5e creature files, read on the device (the app and a device campaign's
// encounters). The Worker reads the same files from its static assets instead
// (cloudflare/creature-assets.mjs), so its code carries no copy of them.
import { CREATURE_FILES } from "../quire/srd/creature-files.mjs";

type Loaded = { rows?: unknown[] } | { default: { rows?: unknown[] } };
const cache = new Map<string, Promise<{ rows: any[] }>>();
/**
 * Every bundled creature file as one list (`thirdParty: false` leaves out the third-party books'
 * 5.8 MB file). A file that cannot be read is left out; none at all is an error, so the caller
 * falls back. Kept for the life of the tab; a failure is forgotten so the next call tries again.
 */
export function bundledCreatures(options: { thirdParty?: boolean } = {}): Promise<{ rows: any[] }> {
  const key = options.thirdParty === false ? "srd" : "all";
  let loaded = cache.get(key);
  if (!loaded) {
    loaded = Promise.allSettled(
      Object.entries(CREATURE_FILES)
        .filter(([name]) => options.thirdParty !== false || !name.endsWith("third-party"))
        .map(([, load]) => load() as Promise<Loaded>),
    ).then((files) => {
      const rows = files.flatMap((f) => {
        if (f.status !== "fulfilled") return [];
        const data = "default" in f.value ? f.value.default : f.value;
        return Array.isArray(data.rows) ? data.rows : [];
      });
      if (!rows.length) throw new Error("No bundled creature file could be read.");
      return { rows };
    });
    loaded.catch(() => cache.delete(key));
    cache.set(key, loaded);
  }
  return loaded;
}
