import { useEffect, useSyncExternalStore } from "react";
import {
  deckLink,
  deckLinkWanted,
  setDeckLinkWanted,
  subscribeDeckLinkWanted,
} from "@/lib/deck-link/browser";
import type { DeckLinkStatus } from "@/lib/deck-link/link";

const statusText: Record<DeckLinkStatus, string> = {
  off: "Off on this device.",
  permission: "Your browser asks before a site may reach a program on this computer. Choose Connect, then allow it.",
  blocked:
    "Blocked. In your browser’s site settings for Lootsplitter, allow access to apps on this device, then choose Connect.",
  connecting: "Connecting…",
  waiting:
    "The plugin isn’t answering. Check that the Stream Deck app is running and the Lootsplitter plugin is installed. Trying again by itself.",
  connected: "Connected to the plugin.",
};

/**
 * The site owner's Stream Deck link (owner, 2026-12-30: "The plugin is for me, for now"). This
 * device's choice to let a Stream Deck plugin on the same computer pick the Player display's view.
 * It uses no server route and no key (deck-link/protocol.ts); the owner role only decides who is
 * shown the switch, and the Player display starts the link only for the owner's account.
 */
export function OwnerDeckLink() {
  const wanted = useSyncExternalStore(subscribeDeckLinkWanted, deckLinkWanted, () => false);
  const status = useSyncExternalStore(
    (listener) => deckLink().subscribe(listener),
    () => deckLink().status(),
    () => "off" as const,
  );
  const mobile = import.meta.env.VITE_MOBILE === "true";
  // While this panel is on screen and the link is on, follow the plugin, so the line below says
  // what is true now. This panel is drawn only for the owner's account (routes/account.tsx).
  useEffect(() => {
    if (!wanted || mobile) return;
    return deckLink().hold();
  }, [wanted, mobile]);
  // The Android app cannot open the Player display, so there is nothing for a Stream Deck to change.
  if (mobile) return null;
  return (
    <div className="owner-form" id="deck-link">
      <h3>Stream Deck link</h3>
      <p>
        Lets the Lootsplitter plugin on a Stream Deck connected to this computer choose what the
        Player display shows: Map and tracker, Map, Tracker, Party or Market. The plugin and this
        browser talk only to each other, on this computer. The plugin has no key, is sent no
        campaign data and cannot change anything else. Only your account sees this, and the choice
        is kept on this device.
      </p>
      <p role="status" data-testid="owner-deck-link-status">
        {wanted ? statusText[status] : statusText.off}
      </p>
      <div className="portal-actions">
        {wanted ? (
          <>
            {status !== "connected" && status !== "connecting" && (
              <button type="button" className="portal-button" onClick={() => void deckLink().start(true)}>
                Connect
              </button>
            )}
            <button type="button" className="portal-button secondary" onClick={() => setDeckLinkWanted(false)}>
              Stop following the Stream Deck
            </button>
          </>
        ) : (
          <button
            type="button"
            className="portal-button"
            onClick={() => {
              setDeckLinkWanted(true);
              // From this click, so the browser may ask its permission question now.
              void deckLink().start(true);
            }}
          >
            Follow the Stream Deck on this computer
          </button>
        )}
      </div>
      <p>
        To use it, open a campaign as its DM in this browser, enable the TV / player display in the
        map’s settings and open the Player display. The dial and keys then change its view.
      </p>
    </div>
  );
}
