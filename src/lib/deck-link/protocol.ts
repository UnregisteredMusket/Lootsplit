/**
 * The Stream Deck link (owner, 2026-12-30: "The plugin is for me, for now"; 2027-01-01: "hook up
 * the Lootsplitter functions to the stream deck").
 *
 * A Stream Deck plugin on the same computer listens on a loopback address and this window
 * connects to it. Everything that crosses is listed here and nothing else does:
 * - the plugin names a Player display view;
 * - this window answers with the view showing and whether the display is off, blanked, waiting
 *   for its window or live.
 * No campaign data, no account, no key and no server route: the plugin can only choose between
 * views the DM could choose by hand, and a program that pretends to be the plugin can do no more.
 */
/** The Player display's views (player-display.ts `DISPLAY_VIEWS`; a test keeps the two equal). */
export const DECK_VIEWS = ["all", "map", "tracker", "party", "market"] as const;
export type DeckView = (typeof DECK_VIEWS)[number];
export const DECK_DISPLAY_STATES = ["off", "blank", "waiting", "live"] as const;
export type DeckDisplayState = (typeof DECK_DISPLAY_STATES)[number];
export type DeckState = { view: DeckView; display: DeckDisplayState };
export type DeckCommand = { type: "view"; view: DeckView };

export const DECK_LINK_PROTOCOL = 1;
/** Loopback only. The plugin listens on the same port (its `LINK_PORT`). */
export const DECK_LINK_URL = "ws://127.0.0.1:39417/lootsplitter";
const LONGEST_MESSAGE = 200;

/** The one command the plugin may send. Anything else, or anything malformed, is ignored. */
export function parseDeckCommand(data: unknown): DeckCommand | null {
  if (typeof data !== "string" || data.length > LONGEST_MESSAGE) return null;
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const { type, view } = value as Record<string, unknown>;
  if (type !== "view" || typeof view !== "string") return null;
  return (DECK_VIEWS as readonly string[]).includes(view) ? { type: "view", view: view as DeckView } : null;
}

export const deckHello = () =>
  JSON.stringify({ type: "hello", app: "lootsplitter", protocol: DECK_LINK_PROTOCOL });
/** Built field by field, so nothing beyond the two words can ever be sent. */
export const deckStateMessage = (state: DeckState) =>
  JSON.stringify({ type: "state", view: state.view, display: state.display });
