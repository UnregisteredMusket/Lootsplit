/**
 * How each role reaches each feature (access audit, owner 2026-12-17: "ensure nothing is being
 * blocked off, overwritten, or deleted for any future changes" and "make sure players can access
 * everything in Lootsplitter").
 *
 * One line per entry of the feature catalog (`feature-catalog.ts`): its title, the DM's way in
 * and a player's way in. `feature-access.test.ts` checks that every catalog feature is listed,
 * that every compass selection named here still exists for that role, and that a feature marked
 * as a DM tool is not offered to players. So a change that removes a selection, or adds a feature
 * without saying how people reach it, fails until this file (and the owner) agree.
 *
 * Ways in:
 * - `ring:<id>`   a selection on the compass (and its classic sidebar or tab counterpart)
 * - `in:<id>`     one step inside that selection's screen: a tab, fold, button, item or card
 * - `home`        the Desk (DM) or Home (player) itself
 * - `gear`        Settings & Management
 * - `header`      the campaign switcher in the header
 * - `web`         My account or the website
 * - `always`      part of how the app behaves or is delivered, not a place to open
 * - `seen`        players see the result of a DM tool, with no control of their own
 * - `none`        not for this role
 */
export type Way = string;
export const FEATURE_ACCESS: [title: string, dm: Way, player: Way][] = [
  // Loot & money
  ["Coins and purses", "ring:party", "ring:inventory"],
  ["Even coin split", "in:funds", "in:inventory"],
  ["Treasure pool claims", "in:party", "in:inventory"],
  ["Fairness ledger", "in:party", "in:inventory"],
  ["Sell & split", "in:funds", "in:inventory"],
  ["Make change", "in:funds", "in:inventory"],
  ["Return a character’s belongings (DM)", "in:funds", "none"],
  ["Economy health (DM)", "in:reports", "none"],
  ["Unidentified items", "in:party", "seen"],
  ["Activity ledger", "ring:reports", "ring:finances"],
  ["Bank and loans", "ring:bank", "ring:bank"],
  ["Add loot", "in:party", "none"],
  ["My Finances", "ring:reports", "ring:finances"],
  ["Party companion funds", "in:visibility", "seen"],
  ["Retry a transfer", "always", "always"],
  ["Item details", "in:party", "in:inventory"],
  ["Ledger CSV export", "in:reports", "in:finances"],
  ["Property deeds", "in:properties", "in:properties"],
  // Characters & party
  ["Character sheets", "ring:characters", "home"],
  ["Sheet import", "in:characters", "gear"],
  ["Dice and rolls", "home", "home"],
  ["XP and milestones", "in:party", "home"],
  ["Attunement", "in:party", "in:inventory"],
  ["Player Home", "in:party", "home"],
  ["Placement and permissions", "ring:visibility", "none"],
  ["Portraits", "in:characters", "home"],
  ["Reusable profiles", "web", "web"],
  ["Charisma pricing", "always", "always"],
  ["Charges and uses", "in:party", "in:inventory"],
  ["3D dice", "gear", "gear"],
  ["Split the party", "in:party", "seen"],
  ["Retry sheet load", "always", "always"],
  ["Player characters and NPCs", "in:party", "none"],
  ["Draft protection", "always", "always"],
  // Shops, trade & barter
  ["Shops", "ring:market", "ring:market"],
  ["Trade Exchanges", "ring:economy", "ring:economy"],
  ["Trading & Barter", "ring:trading", "ring:trading"],
  ["NPC barter conversations", "in:npcs", "in:npcs"],
  ["Temple, workshop and inn", "in:market", "ring:services"],
  ["Blacksmith commissions", "in:market", "ring:services"],
  ["Merchant purses", "in:market", "seen"],
  ["Market events", "in:financial", "seen"],
  ["Settlement sizes", "ring:places", "none"],
  ["Black-market vendors", "in:market", "seen"],
  ["Shop schedules", "ring:shops", "none"],
  ["Price modifiers", "ring:financial", "none"],
  ["Why this price?", "in:market", "in:market"],
  ["Shop lists", "in:market", "none"],
  ["Market readout", "home", "none"],
  ["Trade reversals", "in:market", "none"],
  ["Items a shop won’t buy", "in:market", "none"],
  ["Location-aware shopping", "always", "always"],
  ["Season review", "in:economy", "none"],
  // NPCs, property & ships
  ["Locations", "ring:places", "none"],
  ["People & NPCs", "ring:npcs", "ring:npcs"],
  ["Property", "ring:properties", "ring:properties"],
  ["Ships and shipyards", "ring:ships", "ring:ships"],
  ["Factions and Favor", "ring:factions", "ring:factions"],
  ["Quests", "ring:quests", "ring:quests"],
  ["Estate workshop", "in:properties", "none"],
  ["Managers and budgets", "in:properties", "in:properties"],
  ["Boarding", "in:ships", "in:ships"],
  ["Hidden NPCs", "in:npcs", "none"],
  ["Favor market", "in:factions", "in:factions"],
  ["Ship and shipyard presets", "in:properties", "none"],
  ["Set up an older property", "in:properties", "none"],
  // Maps & online tabletop
  ["Connected maps", "ring:maps", "ring:maps"],
  ["Place cards", "in:maps", "in:maps"],
  ["What’s nearby?", "in:maps", "ring:services"],
  ["Tokens and grid", "in:maps", "in:maps"],
  ["Journey planner", "in:maps", "in:maps"],
  ["Fog, walls and vision", "in:maps", "none"],
  ["Place on map", "in:maps", "none"],
  ["Map scale bar", "in:maps", "none"],
  ["Five-color pings", "in:maps", "in:maps"],
  ["Shared and DM markers", "in:maps", "none"],
  ["Personal drawings", "in:maps", "in:maps"],
  ["Scene activation", "in:maps", "none"],
  ["Preview the players’ view", "in:maps", "none"],
  ["Keyboard and screen readers", "in:maps", "in:maps"],
  ["Remembered view", "in:maps", "in:maps"],
  // Encounters
  ["Encounter builder", "ring:encounters", "none"],
  ["Initiative tracker", "in:encounters", "none"],
  ["Loot awards", "in:encounters", "none"],
  ["Battle on the map", "in:encounters", "none"],
  ["TV / player display", "ring:display", "none"],
  ["Resource-pack creatures", "in:encounters", "none"],
  ["Offline encounters", "in:encounters", "none"],
  ["Account drafts", "in:encounters", "none"],
  ["Reference access during combat", "in:encounters", "none"],
  // Players' own Encounter screen, with or without a battle map (owner, 2026-12-18).
  ["Player encounter view", "none", "ring:encounter"],
  // Sessions & downtime
  ["Downtime preview", "ring:downtime", "none"],
  ["Hourly downtime and training", "ring:downtime", "ring:downtime"],
  ["Party journeys", "in:maps", "in:maps"],
  ["Session Time", "ring:time", "none"],
  ["Recurring finances", "in:financial", "seen"],
  ["Review Inbox", "ring:review", "none"],
  ["Named play sessions", "home", "none"],
  ["Away activities", "in:downtime", "none"],
  ["Financial Settings", "ring:financial", "none"],
  ["Review Reports", "ring:reports", "none"],
  ["Player downtime", "none", "ring:downtime"],
  // Play together
  ["Three play modes", "ring:multiplayer", "ring:multiplayer"],
  ["Rooms and invitations", "ring:multiplayer", "ring:multiplayer"],
  ["Chat and alerts", "ring:chat", "ring:chat"],
  ["Room control", "ring:multiplayer", "none"],
  ["Journal and session reports", "ring:journal", "ring:journal"],
  ["Shared roll history", "ring:rolls", "ring:rolls"],
  ["Session recaps", "in:journal", "in:journal"],
  ["Preview as player", "in:party", "none"],
  ["What players can see", "ring:visibility", "none"],
  ["Connection & recovery", "ring:multiplayer", "ring:multiplayer"],
  ["Party fund access", "in:multiplayer", "none"],
  ["Campaign password", "gear", "none"],
  ["Multiple campaigns", "header", "header"],
  ["Find a group", "web", "web"],
  // Library & table tools
  ["SRD references", "in:library", "in:library"],
  ["Private PDF books", "ring:books", "none"],
  ["Catalog", "ring:catalog", "in:library"],
  ["Music and ambience", "ring:music", "none"],
  ["Resource packs", "ring:packs", "none"],
  ["Name generator", "in:library", "in:library"],
  ["Handouts", "in:library", "seen"],
  ["Reference lookup in encounters", "in:encounters", "in:encounter"],
  ["Library search", "in:library", "in:library"],
  ["Themes", "gear", "gear"],
  ["Custom colors", "gear", "none"],
  ["Fantasy backgrounds", "gear", "gear"],
  ["Reading size", "gear", "gear"],
  ["Sound effects", "gear", "gear"],
  // Platforms, accounts & backups
  ["Browser app", "always", "always"],
  ["Android app", "always", "always"],
  ["Compass and die button", "always", "always"],
  ["Split view and windows", "always", "always"],
  ["Who needs an account?", "gear", "gear"],
  ["Backups", "gear", "gear"],
  ["Bug reports", "gear", "gear"],
  ["Diagnostics download", "gear", "gear"],
  ["Move to the new web address", "gear", "gear"],
  ["Help guide", "gear", "gear"],
  ["What does Lootsplitter cost?", "always", "always"],
];
