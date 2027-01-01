import { useEffect, useState } from "react";
import { signedInAccountRequest, type AccountLibrary } from "./client";

/**
 * Whether the signed-in account is the site owner (null while checking; false when signed out or
 * while not `enabled`). Asked again when the account changes (sign in, sign up, sign out), so a
 * window never keeps an earlier account's answer.
 * For owner-only screens and menu items in the app; owner-only server routes check the role
 * themselves, so this only decides what is shown.
 */
export function useSiteOwner(enabled = true) {
  const [owner, setOwner] = useState<boolean | null>(enabled ? null : false);
  useEffect(() => {
    if (!enabled) return;
    let request = new AbortController();
    const check = () => {
      request.abort();
      const mine = (request = new AbortController());
      setOwner(null);
      signedInAccountRequest<AccountLibrary>("library", undefined, mine.signal)
        .then((r) => {
          if (!mine.signal.aborted) setOwner(r.user.role === "owner");
        })
        .catch(() => {
          if (!mine.signal.aborted) setOwner(false);
        });
    };
    check();
    window.addEventListener("lootsplit-account-changed", check);
    return () => {
      window.removeEventListener("lootsplit-account-changed", check);
      request.abort();
    };
  }, [enabled]);
  return enabled ? owner : false;
}
