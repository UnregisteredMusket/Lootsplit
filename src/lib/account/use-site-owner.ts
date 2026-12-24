import { useEffect, useState } from "react";
import { signedInAccountRequest, type AccountLibrary } from "./client";

/**
 * Whether the signed-in account is the site owner (null while checking; false when signed out).
 * For owner-only screens and menu items in the app; owner-only server routes check the role
 * themselves, so this only decides what is shown.
 */
export function useSiteOwner(enabled = true) {
  const [owner, setOwner] = useState<boolean | null>(enabled ? null : false);
  useEffect(() => {
    if (!enabled) return;
    const c = new AbortController();
    signedInAccountRequest<AccountLibrary>("library", undefined, c.signal)
      .then((r) => setOwner(r.user.role === "owner"))
      .catch(() => {
        if (!c.signal.aborted) setOwner(false);
      });
    return () => c.abort();
  }, [enabled]);
  return owner;
}
