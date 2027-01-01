/**
 * The Player display's Party and Market views (owner, 2026-12-30: the shared screen shows "maps,
 * round/ initiative tracker, party screen, and market/ shops").
 *
 * Both lists are read from the players' own view of the campaign, never from the DM's copy:
 * `seatView` (player-view.ts) is the projection the server sends a player seat, here for a seat
 * with no character of its own, so a list can hold nothing a player at the table is not already
 * sent. That seat is in no party, so it receives no balances, no inventories and no ledger lines.
 * Names and kinds only (the default taken while the owner was away; more is his to decide): no
 * coins, items, stock or prices.
 *
 * Kept apart from player-display.ts so the display window, which loads that file, does not load
 * the projection.
 */
import type { CloudTable } from "./cloud.ts";
import type { DisplayLists, DisplayView } from "./player-display.ts";
import { hereSheet, type HereRow } from "./place-hub.ts";
import { seatView } from "./player-view.ts";
import { readWorld } from "./world-schema.ts";

const MOST = 60;
const clip = (text: string, length: number) =>
  text.length > length ? `${text.slice(0, length - 1)}…` : text;

/** A player seat that controls nothing: the table as a whole, not any one player. */
const audience = { role: "player" as const, purseIds: [] as string[] };

/** Where the party is, in the words the Here sheet uses. */
function partyPlace(view: CloudTable) {
  const sheet = hereSheet(view, audience);
  if (sheet.mode === "here") return { sheet, place: sheet.locationName, note: "" };
  if (sheet.mode === "road")
    return { sheet, place: "On the road", note: `Travelling through ${sheet.environment}.` };
  return { sheet, place: "", note: "The party’s place isn’t set." };
}

/**
 * The Market view's rows, from the Here sheet's: shops, trade exchanges and services, by name and
 * kind. A shop or exchange also says whether it is open. Everything else the Here sheet puts in a
 * row's detail is left behind, because it can hold a price ("For sale · 250 gp"), a count of goods,
 * a fence's terms or a person's name.
 */
export function marketRows(rows: readonly HereRow[]): NonNullable<DisplayLists["market"]>["rows"] {
  return (
    rows
      // People are not a market; a row only the DM would see never reaches a player's sheet.
      .filter((row) => row.group !== "people" && !row.dmOnly)
      // Shops first, then services, each by name, so the list reads the same every time.
      .sort(
        (a, b) =>
          Number(a.group !== "shops") - Number(b.group !== "shops") ||
          a.label.localeCompare(b.label, undefined, { sensitivity: "base" }),
      )
      .slice(0, MOST)
      .map((row) => ({
        name: clip(row.label, 200),
        kind: clip(row.kind, 60),
        detail:
          row.reference.kind === "shop"
            ? clip(row.detail, 200)
            : row.reference.kind === "exchange"
              ? /closed$/.test(row.detail)
                ? "Closed"
                : "Open"
              : "",
      }))
  );
}

/**
 * The lists a view needs (none for the map and tracker views). Each call projects the campaign
 * once, so the caller asks only while the Party or Market view is showing.
 */
export function displayLists(table: CloudTable, view: DisplayView): DisplayLists {
  if (view !== "party" && view !== "market") return {};
  const players = seatView(table, { purseIds: [] });
  const { sheet, place, note } = partyPlace(players);
  if (view === "party")
    return {
      party: {
        place: clip(place, 200),
        // The party directory every player receives: visible player characters with the party.
        members: (readWorld(players.journal?.world).partyCharacters ?? [])
          .slice(0, MOST)
          .map((c) => clip(c.name, 120)),
      },
    };
  return {
    market: {
      place: clip(place, 200),
      note,
      rows: sheet.mode === "here" ? marketRows(sheet.rows) : [],
    },
  };
}
