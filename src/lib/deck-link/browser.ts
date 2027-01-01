/**
 * The Stream Deck link in a browser: one link per window, and this device's choice to use it.
 * Site owner only (owner, 2026-12-30: "The plugin is for me, for now"): the switch is in My
 * account › Site owner, and the Player display starts the link only for the owner's account.
 */
import { createDeckLink, type DeckLink, type DeckSocket } from "./link.ts";

const KEY = "lootsplit.deck-link.v1";
const wantedListeners = new Set<() => void>();

/** Whether this device should follow a Stream Deck (kept on the device, never sent anywhere). */
export function deckLinkWanted(): boolean {
  try {
    return localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
}
export function setDeckLinkWanted(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, "on");
    else localStorage.removeItem(KEY);
  } catch {
    // Private browsing or storage turned off: the choice lasts for this visit only.
  }
  if (!on) link?.stop();
  for (const listener of [...wantedListeners]) listener();
}
export function subscribeDeckLinkWanted(listener: () => void) {
  wantedListeners.add(listener);
  const other = (event: StorageEvent) => {
    if (event.key === KEY) listener();
  };
  window.addEventListener("storage", other);
  return () => {
    wantedListeners.delete(listener);
    window.removeEventListener("storage", other);
  };
}

/** Chrome 145 and later call it loopback-network; 142 to 144 had one local-network-access. */
async function loopbackPermission() {
  for (const name of ["loopback-network", "local-network-access"]) {
    try {
      const status = await navigator.permissions.query({ name } as unknown as PermissionDescriptor);
      return status.state;
    } catch {
      // This browser has no permission by that name.
    }
  }
  return "unknown" as const;
}

let link: DeckLink | null = null;
export function deckLink(): DeckLink {
  if (!link) {
    const made = createDeckLink({
      connect: (url) => new WebSocket(url) as unknown as DeckSocket,
      setTimeout: (run, ms) => window.setTimeout(run, ms),
      clearTimeout: (timer) => window.clearTimeout(timer as number),
      permission: loopbackPermission,
    });
    link = made;
    // Signing in or out: close at once. Whoever is signed in next is checked again before
    // anything follows the Stream Deck (use-site-owner.ts asks again on the same event).
    window.addEventListener("lootsplit-account-changed", () => made.stop());
  }
  return link;
}
