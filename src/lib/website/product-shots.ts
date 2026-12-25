/**
 * Real product screenshots captured from the synthetic "Wayfarers" campaign by
 * scripts/capture-product-screenshots.mjs (workflow: product-screenshots.yml).
 * Files live in public/product/<name>.webp. Alt text describes what each shows.
 */
export const productShots = {
  ledger: {
    alt: "The DM Desk for The Wayfarers, listing recent activity: encounter loot, a shop sale and Trade Exchange purchases with their coin movements",
  },
  loot: {
    alt: "Transfer reviewed loot: a recipient preview of each character’s items and the party purse’s coins before a one-time transfer",
  },
  party: {
    alt: "Party funds and inventory: combined wealth in coin, items and property above a searchable inventory of the party’s goods",
  },
  character: {
    alt: "A character sheet in Play view with HP, AC and speed, longbow and shortsword attacks, a dice tray and the character roll log",
  },
  market: {
    alt: "The Brass Lantern shop: its Buy, Sell and Services tabs, paying from the party purse, and the shop inventory by category with prices",
  },
  trade: {
    alt: "A Trade Exchange with commodity quotes, stock and wanted levels, and a seasonal price-history chart for building timber",
  },
  barter: {
    alt: "Trading and barter between two characters: each side’s inventory, the goods and coins offered and requested, and their recorded values",
  },
  maps: {
    alt: "A battle map of a smugglers’ cove with labeled rooms, combatant tokens, markers and the map toolbar",
  },
  encounter: {
    alt: "The Battle tracker in round 3: the turn order across the top, then one list of combatants with initiative, HP, AC and conditions, and Next turn",
  },
  downtime: {
    alt: "A downtime preview awaiting DM approval: seven in-game days of revenue, loan installments, interest, expenses and hourly activities",
  },
  properties: {
    alt: "Property operations for a wharf warehouse: storage, construction and staff, with an active manager’s contract",
  },
  ships: {
    alt: "The ship The Gilded Heron: docked location and cargo, a rename form and its stat block with hull, helm and sails",
  },
  journal: {
    alt: "The session journal open to a party entry, The Drowned Archive, with an attached session report",
  },
  room: {
    alt: "A shared room’s party chat between players and the DM, beside connection, device backup and manual sharing panels",
  },
  "phone-home": {
    alt: "Player Home on a phone: a two-ring compass with a twenty-sided die at its centre and the areas Character, Gear, Money, World, Story and Campaign, above the player’s character summary",
  },
  "phone-desk": {
    alt: "The DM’s Desk on a phone: a compass with the areas Session, Encounters, Party, People, Market, Treasury, Story, World and Campaign, above the active encounter and the Review Inbox",
  },
} as const;

export type ProductShot = keyof typeof productShots;

/** Screens that also have a 390-wide phone capture, public/product/<name>-phone.webp (W-4),
 * taken from the same synthetic campaign by scripts/capture-product-screenshots.mjs. */
const PHONE_CAPTURES = new Set<ProductShot>([
  "loot",
  "party",
  "trade",
  "barter",
  "ships",
  "ledger",
  "character",
  "market",
  "maps",
  "encounter",
  "properties",
  "downtime",
  "room",
  "journal",
]);

/** Phone captures replace the desktop ones below the website's 700 px phone layout. */
export const PHONE_SHOT_MEDIA = "(max-width: 699px)";
/** 390 x 560 CSS pixels at 2x. */
export const PHONE_SHOT_SIZE = { width: 780, height: 1120 } as const;

/** The phone capture's file name for a screen, or null when it has none. */
export function phoneShotFor(name: ProductShot) {
  return PHONE_CAPTURES.has(name) ? `${name}-phone` : null;
}

export function productShotSize(name: ProductShot) {
  return name === "phone-home" || name === "phone-desk" ? { width: 780, height: 1688 } : { width: 1280, height: 800 };
}
