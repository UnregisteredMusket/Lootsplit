import type { ProductShot } from "./product-shots";

/**
 * The public Features page catalog (owner request 2026-10-23: major and minor features, accurate
 * and detailed). Compiled from the code on main and checked against the in-app Help; keep it in
 * step when a feature ships or changes. `dm` marks tools only the Dungeon Master uses. `help` is
 * the ID of the Dungeon Master guide topic that explains the feature; the page links to it, and
 * `feature-catalog.test.ts` checks every ID and that each Help topic has an entry or a reason.
 */
export type MajorFeature = {
  title: string;
  summary: string;
  /** Earlier names, so a renamed entry is still found by search (copy concept, 2026-12-28). */
  aliases?: string[];
  details: string[];
  dm?: boolean;
  help?: string;
};
export type MinorFeature = {
  title: string;
  text: string;
  dm?: boolean;
  help?: string;
  aliases?: string[];
};
export type FeatureArea = {
  id: string;
  chip: string;
  title: string;
  lead: string;
  shots: ProductShot[];
  major: MajorFeature[];
  minor: MinorFeature[];
};

export const FEATURE_AREAS: FeatureArea[] = [
  {
    id: "money",
    chip: "Loot & money",
    title: "Loot & money",
    lead: "Split 100 gp among three adventurers. Each gets 33 gp, 3 sp and 3 cp. The preview shows where the last copper goes before anyone gets paid.",
    shots: ["ledger", "loot"],
    major: [
      {
        title: "Coins and purses",
        summary:
          "Characters and NPCs have their own purses. A party can keep several shared funds, each with its own balance in copper, silver, electrum, gold and platinum.",
        details: [
          "Copper, silver, electrum, gold and platinum, calculated in whole copper",
          "Several party funds per campaign, plus player and NPC purses",
          "Give coins or items between purses; retries never pay twice",
          "Optional real-money estimates, shown for comparison only",
        ],
        help: "currency",
      },
      {
        title: "Even coin split",
        summary:
          "Pick the characters who share the coins and preview the amounts before paying. By default any leftover copper goes to a party fund or stays in the original purse if there’s no fund.",
        details: [
          "Shares rounded down to whole copper and paid in gold, silver and copper",
          "Leftover goes to the party fund, stays in the source, one character, or rotates",
          "Preview shows every share and checks nothing is created or lost",
          "Save the leftover rule as the campaign default",
        ],
        help: "currency",
      },
      {
        title: "Treasure pool claims",
        summary:
          "Mark Need, Greed or Pass on items in the treasure pool. The DM can choose who gets each item, settle claims with a d100 roll or use round-robin order.",
        details: [
          "Resolve one item at a time, at random by d100, or round-robin",
          "Pooled items stay in the fund but cannot be given, sold or equipped",
          "Preview shows every outcome; all selected items move once, with one receipt",
          "Each item keeps a claim and resolution history",
        ],
        help: "currency",
      },
      {
        title: "Fairness ledger",
        summary:
          "Party → Fairness compares the value of each character’s loot awards with the party average for a session or the campaign. Open a total to see which receipts counted.",
        details: [
          "Counts coin splits, encounter awards and treasure pool items at their recorded value",
          "Shows each character's gap against the party average; tap a total for its receipts",
          "Read-only: worked out from existing receipts, nothing is stored or moved",
          "Treasure pool resolutions can use Favour whoever is behind",
        ],
        help: "currency",
      },
      {
        title: "Sell & split",
        summary:
          "Choose gear from a party fund and check the offer from an open shop. Confirm once to sell those items and pay equal shares to the characters you selected.",
        details: [
          "The shop pays its usual buy rate, in whole copper per unit",
          "Leftover copper follows the same rules as a coin split",
          "Review shows what leaves the fund and each share; all of it happens or none of it",
          "One Activity row opens to the sale lines and the shares",
        ],
        help: "currency",
      },
      {
        title: "Make change",
        summary:
          "Turn 2 gp into 20 sp in your character’s purse. If you trade 12 sp for gold, you get 1 gp and keep the other 2 sp.",
        details: [
          "Choose how many coins to give and which coin to get; the preview shows both",
          "Coins too few to make a whole larger coin stay as they are",
          "Players can make change on their own character's purse",
          "One Activity entry per exchange; it never counts toward Fairness",
        ],
        help: "currency",
      },
      {
        title: "Return a character’s belongings (DM)",
        summary:
          "A departing character keeps their belongings by default. The DM can return selected coins and gear to a party fund and put the gear up for claims.",
        aliases: ["Return to party (DM)"],
        details: [
          "Nothing moves unless you choose; the character keeps everything by default",
          "Tick items, lower a stack's quantity and enter how many coins",
          "Items can arrive in the treasure pool, unclaimed and unequipped",
          "Review shows everything first; it all moves or nothing does",
        ],
        help: "currency",
      },
      {
        title: "Economy health (DM)",
        summary:
          "Only the DM sees this breakdown of income and costs. Transfers within the party appear separately so they don’t inflate the totals.",
        details: [
          "Worked out from the ledger you already have; nothing is stored",
          "Money moved between party members is shown separately and left out of the totals",
          "Entries it cannot classify are listed, never dropped",
          "Only the DM sees it",
        ],
        help: "dm-feature-screens",
      },
      {
        title: "Unidentified items",
        summary:
          "Players might see only a ‘tarnished ring’ until the DM or a sage identifies it. Shops use the value the DM shows players and won’t buy it without one.",
        details: [
          "Set it on an existing item, when adding loot, or in an encounter's loot review",
          "Inventories, sheets, receipts, Activity and the player display show only what players see",
          "Shops buy it at the value players see; with no value, nobody can sell it",
          "Identify reveals the true item to everyone, or a sage can identify it for a fee",
        ],
        dm: true,
        help: "currency",
      },
      {
        title: "Activity ledger",
        summary:
          "Find a sale in Activity or open a split to check who got paid. Reversing an eligible transaction adds a correction and keeps the original entry.",
        details: [
          "Void a supported entry to record a reversal instead of deleting it",
          "Splits and pool resolutions appear as one expandable row",
          "Property deeds keep their original purchase receipt",
          "Players see their own history and their party's lines",
        ],
        help: "currency",
      },
      {
        title: "Bank and loans",
        summary:
          "Ask the DM for a loan or permission to pay an expense from your purse. Loan payments cover interest first, and overdue amounts stay visible.",
        details: [
          "Simple or compound interest per in-game period",
          "Repayments cover interest before principal; arrears stay visible",
          "Players request loans or spending; the DM approves in Review Inbox",
          "Internal lenders use existing campaign purses",
        ],
        help: "loans",
      },
    ],
    minor: [
      {
        title: "Add loot",
        text: "The DM can award a custom item or property, or look up gear and magic items in the System Reference Document (SRD).",
        dm: true,
      },
      {
        title: "My Finances",
        text: "Check your outstanding loans and recurring charges alongside the payments you’ve already made.",
        help: "loans",
      },
      {
        title: "Party companion funds",
        text: "The DM can let players check the coin balances of NPCs traveling with them while keeping those purses read-only.",
        dm: true,
      },
      {
        title: "Retry a transfer",
        text: "If a supported transfer loses its confirmation, retry that same action. The campaign can recognize the request and avoid paying twice.",
        aliases: ["Exactly-once retries"],
      },
      {
        title: "Item details",
        text: "Search for an item to see who carries it, how many they have and whether it’s equipped. The record also shows weight, value and notes.",
        help: "characters",
      },
      {
        title: "Ledger CSV export",
        text: "Download a spreadsheet of ledger entries and activity, including archived sessions. Players can export only what they’re allowed to see.",
        help: "modes",
      },
      {
        title: "Property deeds",
        text: "When a property changes hands, the new owner gets the deed image with it.",
        help: "property-operations",
      },
    ],
  },
  {
    id: "characters",
    chip: "Characters",
    title: "Characters & party",
    lead: "Buy a shield at the market and it appears on your campaign sheet. The party’s inventory shows the same shield under your name.",
    shots: ["character", "party"],
    major: [
      {
        title: "Character sheets",
        summary:
          "Play puts hit points, attacks, spells and dice within reach during a turn. In Edit, change the parts of your sheet the DM has unlocked.",
        details: [
          "Play view for vitals, attacks, spells and dice; Edit view for changes",
          "HP, temporary HP, AC, initiative, speed, death saves and inspiration",
          "The sheet, purse and inventory share one character record",
          "Export a sheet or draft; saves are revision-checked across devices",
        ],
        help: "characters",
      },
      {
        title: "Sheet import",
        summary:
          "Bring in a JSON file, a filled PDF or a photo of your sheet. Check the numbers your device reads from a scan before sending a campaign import to the DM for review.",
        details: [
          "Text recognition for scans and photos runs locally",
          "Review every tab before saving; partial imports keep other fields",
          "Player imports into a campaign wait for DM review",
          "Campaign coins and items are never duplicated by a reimport",
        ],
        help: "characters",
      },
      {
        title: "Dice and rolls",
        summary:
          "Roll a check with advantage or enter a physical roll if your DM allows it. You still decide what the result means and apply damage or conditions yourself.",
        details: [
          "Ability checks, saves, skills, attacks, damage and spells",
          "Shared rooms use server-generated dice; results go to roll history",
          "Pen & Paper mode records physical totals when the DM allows it",
          "Rolls never apply damage or conditions automatically",
        ],
        help: "rolls",
      },
      {
        title: "XP and milestones",
        summary:
          "The DM can divide XP among selected characters or award a milestone. Your sheet tells you when you’re ready to level up and waits for you to save the change.",
        details: [
          "Even splits give every character the same whole number; you choose who gets any remainder",
          "Encounter loot reviews suggest XP from the defeated enemies",
          "Sheets show Ready to level up at the SRD 5.2.1 thresholds",
          "Levels never change by themselves; Set level to … fills in the sheet's draft",
        ],
        help: "characters",
      },
      {
        title: "Attunement",
        summary:
          "Your sheet shows which items use your attunement slots. You start with a limit of three unless the DM changes it, and giving an item away ends your attunement.",
        details: [
          "Open5e magic items carry their attunement requirement; set it on any other item",
          "Set a character's limit from 0 to 10",
          "Attunement ends when the item leaves the character",
          "Each change is an Activity entry for that character",
        ],
        help: "characters",
      },
      {
        title: "Player Home",
        summary:
          "From Home, open your sheet, check your finances or message the party. You can also request downtime training here.",
        details: [
          "Opens the assigned character's full sheet",
          "Inventory puts searchable item cards first",
          "Downtime and training requests are reachable from Home",
        ],
        help: "menus",
      },
      {
        title: "Placement and permissions",
        summary:
          "A character who leaves the party keeps the same sheet and purse. The DM decides where each character is and which fields their player may edit.",
        details: [
          "Per-field edit permissions, including inventory and currency",
          "Character edit reports with before and after values",
          "Move characters between the party, a location or the NPC list",
          "Hide a character or share an NPC sheet read-only",
        ],
        dm: true,
        help: "permissions",
      },
    ],
    minor: [
      {
        title: "Portraits",
        text: "Give a character or NPC a portrait, or reset it when you change the artwork.",
      },
      {
        title: "Reusable profiles",
        text: "A profile in your account lets you reuse a name, portrait and notes across campaigns. Its private coins and gear stay separate.",
      },
      {
        title: "Charisma pricing",
        text: "Pay from a character’s purse to save 1% per point of Charisma above 10, up to 20%. Party funds get no discount.",
        help: "currency",
      },
      {
        title: "Charges and uses",
        text: "Choose Use to spend a charge. The last use can remove a potion or leave a wand empty until the DM recharges it.",
        help: "characters",
      },
      {
        title: "3D dice",
        text: "Animated dice land on the recorded roll for supported dice sizes. Reduced motion leaves the written result on screen.",
        help: "rolls",
      },
      {
        title: "Split the party",
        text: "The DM can send up to six groups to different locations. Each character sees the shops and NPCs available where their group is.",
        dm: true,
        help: "split-party",
      },
      {
        title: "Retry sheet load",
        text: "If the sheet won’t open, Retry character sheet keeps your seat and any pending actions.",
      },
      {
        title: "Player characters and NPCs",
        text: "The DM marks each character as a player character or an NPC. Only player characters can take a player seat.",
        aliases: ["Player and NPC types"],
        dm: true,
      },
      {
        title: "Draft protection",
        text: "Before you switch sheets, leave or reload, the app asks whether to discard unsaved changes.",
      },
    ],
  },
  {
    id: "markets",
    chip: "Shops & trade",
    title: "Shops, trade & barter",
    lead: "The smith wants more for a sword than you expected. Open Why this price? to check the quote before you spend the party’s gold.",
    shots: ["market", "trade", "barter"],
    major: [
      {
        title: "Shops",
        summary:
          "A DM can build a shop by hand or generate stock to suit the merchant’s trade and budget. Players can check what’s in stock at open shops and buy or sell there.",
        details: [
          "Generate stock by category, wealth and variety; finite or unlimited quantities",
          "Add exact catalog items, custom items and services",
          "Open and closed states, restocks, search and rarity filters",
          "Share a shop's stock list as a PDF",
        ],
        help: "economy",
      },
      {
        title: "Trade Exchanges",
        summary:
          "Check a local exchange’s prices for buying and selling goods. Available stock and the exchange’s own funds limit how much can change hands.",
        details: [
          "Sixty editable fantasy commodities, plus reviewed JSON, CSV or TSV imports",
          "Classic DM prices, or Automatic seasonal proposals the DM approves",
          "Commodity board with search, stock bars and recorded price charts",
          "Every city gets an empty, editable exchange",
        ],
        help: "economy",
      },
      {
        title: "Trading & Barter",
        summary:
          "Offer another player or a willing NPC coins, carried gear or an eligible deed. Both sides can counter, and the exchange happens only after acceptance and a final check.",
        details: [
          "The recipient accepts or declines; either side can cancel",
          "Funds, ownership and location are rechecked on acceptance",
          "Both sides change in one step; history is kept",
          "Inventories stay private until offered",
        ],
        help: "barter",
      },
      {
        title: "NPC barter conversations",
        summary:
          "If no player speaks for an NPC willing to barter, you can check the Persuasion difficulty before sending an offer. The DM decides how to resolve it.",
        details: [
          "Players see the DC and plain-language odds before sending",
          "DM decides, server rolls with DM confirmation, or automatic",
          "Per-NPC stance, wanted goods and ten dialogue lines",
          "Caps, cooldowns and a DM queue limit exploits",
        ],
        help: "npc-barter",
      },
      {
        title: "Temple, workshop and inn",
        summary:
          "Ask a local NPC for a spell, order work from a craftsperson or book a room. The DM must approve Raise Dead and Resurrection before the temple takes payment.",
        details: [
          "Prices default to the SRD 5.2.1 lists; the DM can edit or start blank",
          "Raise Dead and Resurrection wait for DM review and are charged on approval",
          "Workshop orders are made during approved downtime",
          "Inns book nights and meals, and share rumours privately",
          "Sages identify an item you carry; the DM writes the answer",
          "Trainers give paid lessons, charged per DM-approved session",
          "Couriers carry letters to NPCs you've met, delivered over downtime",
          "Stables board your animals; a coach booking becomes a party journey with its fare",
          "Tailors make clothes; fences, banks and hiring agents open the Sell tab, a loan request or a staff contract",
        ],
        help: "npc-services",
      },
      {
        title: "Blacksmith commissions",
        summary:
          "At a participating forge, review the design and price of custom armor or a weapon before paying. The smith works during approved downtime and holds the finished piece for pickup.",
        details: [
          "DM sets skill level, materials, styles, engraving and approved enchantments",
          "Players review the full design and price before paying",
          "Materials come from smith stock or the buyer's carried items",
          "Finished items wait at the forge for one-time collection",
        ],
        help: "blacksmith-services",
      },
      {
        title: "Merchant purses",
        summary:
          "When the DM limits a merchant’s purse, your purchases add coins to it. If the merchant can’t cover a sale, the whole deal falls through.",
        details: [
          "A sale the purse can't cover is refused whole before anyone confirms",
          "Optional refill when the shop restocks; it never refills by itself",
          "Cap the most a shop pays for one item, and buy other categories at a lower rate",
          "Players see only that the merchant can't afford an item, unless you show the purse",
        ],
        dm: true,
        help: "economy",
      },
      {
        title: "Market events",
        summary:
          "A flooded road could raise the price of provisions in one town for a week. The DM sets the dates and can keep the cause secret.",
        details: [
          "Multiply prices of all items or one category by 0.1 to 10",
          "Start day and length in Session Time days",
          "Shop sale and buy prices change; stored prices are never rewritten",
          "Players see open events by name, or only as Other adjustments when secret",
        ],
        dm: true,
        help: "economy",
      },
      {
        title: "Settlement sizes",
        summary:
          "A hamlet’s new shop might stock only common gear under the DM’s settlement rules. The rarity limit applies to newly generated stock and leaves existing shops alone.",
        details: [
          "Pathfinder's eight sizes, or five simple steps; rename any size",
          "New shops there start with the size's wealth, plus an optional purse and refill",
          "Optional per-item sale cap: shops refuse items worth more, or pay the limit",
          "Generated stock of new shops stops at the size's rarest; shops already open are not changed",
        ],
        dm: true,
        help: "settlement-tiers",
      },
    ],
    minor: [
      {
        title: "Black-market vendors",
        text: "The DM decides when players can find a hidden vendor and how much extra the vendor charges.",
        dm: true,
        help: "black-market",
      },
      {
        title: "Shop schedules",
        text: "A shop can open on market days and refill its shelves on a separate schedule set by the DM.",
        dm: true,
        help: "dm-feature-screens",
      },
      {
        title: "Price modifiers",
        text: "The DM can preview what a shortage or a change of season would do to prices before updating open shops.",
        dm: true,
        help: "economy",
      },
      {
        title: "Why this price?",
        text: "Open a price to check how the merchant’s markup, your Charisma and local conditions affect the total. Secret adjustments can stay unnamed.",
        help: "currency",
      },
      {
        title: "Shop lists",
        text: "Switch a shop from summer supplies to winter gear with a saved stock list. The DM can swap the old stock back in later.",
        dm: true,
        help: "shop-lists",
      },
      {
        title: "Market readout",
        text: "The DM Desk shows the current season, inflation and leading commodity prices together.",
        dm: true,
      },
      {
        title: "Trade reversals",
        text: "On eligible exchange receipts, the DM can record why a trade needs reversing and restore the goods and payment together.",
        dm: true,
      },
      {
        title: "Items a shop won’t buy",
        text: "Each merchant can buy only the kinds of goods the DM allows. You can’t resell a service.",
        aliases: ["Sale exceptions"],
        dm: true,
      },
      {
        title: "Location-aware shopping",
        text: "Your shopping options change when your group moves. Check the Market to see which shops serve your current location.",
      },
      {
        title: "Season review",
        text: "The DM can review the next market season with downtime at the end of a session. Advancing the clock during play leaves the season alone.",
        dm: true,
      },
    ],
  },
  {
    id: "world",
    chip: "World",
    title: "NPCs, property & ships",
    lead: "The party has a ship to catch and an estate back home. A paid manager can order supplies within a budget while the crew is away.",
    shots: ["properties", "ships"],
    major: [
      {
        title: "Locations",
        summary:
          "A town can have its own districts, shops and illustrations. When the party leaves town, the DM can place the group on a road, a river or open water.",
        details: [
          "Set the party location; players see shops there and in parent places",
          "Import a name list from TXT, CSV, TSV or JSON",
          "Move the party freely onto roads, wilderness, rivers or seas",
        ],
        dm: true,
      },
      {
        title: "People & NPCs",
        summary:
          "Talk privately with an NPC you’ve met at your location. The DM can put a player in charge of speaking and trading for that NPC.",
        details: [
          "Players meet visible NPCs at their location",
          "A player character can be set to speak and trade for an NPC",
          "Import NPCs from reviewed JSON",
          "Train with an NPC during downtime",
        ],
        help: "location-npcs",
      },
      {
        title: "Property",
        summary:
          "Compare up to three listings before you buy. Once you own a place, store goods there or ask the DM to approve new construction and hires.",
        details: [
          "Filter, sort and compare up to three listings",
          "Storage with access rules; deposits keep their owner",
          "Building projects, staff contracts, tenants and upkeep",
          "Send letters with instructions from a city post office",
        ],
        help: "property-operations",
      },
      {
        title: "Ships and shipyards",
        summary:
          "Check a ship’s cargo, crew and condition before requesting a voyage. Sailing advances with approved downtime, while repairs and upgrades use the property’s project list.",
        details: [
          "Separate hull, helm, movement and weapon AC, HP and thresholds",
          "Repairs and upgrades run as property projects",
          "Voyages advance only with approved downtime, optionally along a map route",
          "DM can teleport a ship with its cargo and passengers",
        ],
        help: "ships",
      },
      {
        title: "Factions and Favor",
        summary:
          "Your character earns Favor by gaining renown with a faction. The party’s standing can change what the faction’s merchants charge the group.",
        details: [
          "Seven tiers from Vilified to Idolized; rename them and move where they start",
          "The party's tier changes prices at the shops and places a faction controls",
          "Renown gained earns Favor, which players spend in the faction's favor market",
          "Factions stay hidden until revealed; players see only their own characters' standing",
        ],
        help: "factions",
      },
      {
        title: "Quests",
        summary:
          "The DM can share a quest with selected characters and mark its objectives on a map. Completing it can award renown, but the DM still hands out any promised gear.",
        details: [
          "Hidden objectives and DM notes are never sent to players' devices",
          "Mark objectives done or failed; players see Quest updated",
          "Tie quests and objectives to places, map pins and radius areas",
          "Rewards are words; optional renown rewards apply when the quest is completed",
          "Import a quest list from Excel or CSV, with types, arcs and connections",
          "Connections view: every linked quest laid out by arc",
        ],
        help: "quests",
      },
    ],
    minor: [
      {
        title: "Estate workshop",
        text: "Building plans, materials and work recipes let the DM define what the party can build. The workshop also accepts reviewed JSON files.",
        dm: true,
      },
      {
        title: "Managers and budgets",
        text: "A manager with a paid contract can trade or order supplies within the authority and spending limit you grant.",
      },
      {
        title: "Boarding",
        text: "Once the DM approves boarding, your character travels with the ship and keeps the same sheet and gear.",
      },
      {
        title: "Hidden NPCs",
        text: "A contact can stay off the players’ list until the DM reveals them.",
        dm: true,
        help: "location-npcs",
      },
      {
        title: "Favor market",
        text: "Ask a faction for a service, an item or a secret. You spend Favor only when the DM approves your request.",
        help: "favor-market",
      },
      {
        title: "Ship and shipyard presets",
        text: "Ship and shipyard templates give the DM a starting point for a listing. The party still has to buy the property.",
        dm: true,
      },
      {
        title: "Set up an older property",
        text: "If an older offline purchase has a deed but no operating record, the DM can add that record without charging the buyer again.",
        aliases: ["Set up operations"],
        dm: true,
      },
    ],
  },
  {
    id: "maps",
    chip: "Maps",
    title: "Maps & online tabletop",
    lead: "Tap the smith’s pin to see whether the forge is open. If your character is in town, you can talk to the smith and order a blade from the map.",
    shots: ["maps"],
    major: [
      {
        title: "Connected maps",
        summary:
          "A door on the town map can open a separate dungeon map. The DM can link images, video maps and Universal VTT imports, then choose when to share them.",
        details: [
          "PNG, JPEG, WebP, animated images and MP4 or WebM video",
          "Universal VTT imports bring grid, walls, doors and lights",
          "New maps stay private until you share them",
          "Search maps and places from the map",
        ],
        help: "campaign-maps",
      },
      {
        title: "Place cards",
        summary:
          "Open a pin to buy from a shop, speak to an NPC or check a property’s storage. The same location and access rules apply as in the rest of the app.",
        details: [
          "Buy, barter, commission, store goods or post letters from the card",
          "NPC pins open the conversation hub",
          "Show on map links from shop, NPC and property records",
          "Copy a link to a place; hidden pins stay hidden",
        ],
      },
      {
        title: "What’s nearby?",
        summary:
          "The Here sheet lists the people and services within reach of your group. Browsing a distant town’s pins won’t let you shop there.",
        aliases: ["Here sheet"],
        details: [
          "Shops and trade, people, services and property",
          "Browsing another map shows its shared pins read-only",
          "The DM also sees hidden entries, marked DM only",
        ],
      },
      {
        title: "Tokens and grid",
        summary:
          "Measure a path or mark the reach of a spell. Players can move only their own tokens when the DM and turn rules allow it.",
        details: [
          "Diagonal rules include alternating 5/10/5",
          "Measure with waypoints; circle, cone, line and rectangle templates",
          "Players may move only their own tokens, if the DM allows",
          "Ship tokens carry the characters aboard",
        ],
        help: "online-tabletop",
      },
      {
        title: "Journey planner",
        summary:
          "Draw a path or type a route to see the miles and travel days for each leg. Planning a journey leaves everyone where they are until travel begins.",
        details: [
          "Waypoints snap to places and to tile centres on gridded maps",
          "Leg list with miles, days at the chosen pace and terrain",
          "Type a route instead of drawing it, or use the keyboard",
          "Draw a ship voyage route and send it to the voyage request",
        ],
        help: "campaign-maps",
      },
      {
        title: "Fog, walls and vision",
        summary:
          "The DM can reveal rooms by hand or let walls, doors, light and darkvision determine what the party or each character sees.",
        details: [
          "Brush, rectangle and polygon fog with 20-step undo",
          "Consolidate fog to remove hidden shapes without changing the view",
          "Optional party or per-character vision with darkvision",
          "Players receive only visible pixels, never the original art",
        ],
        dm: true,
      },
    ],
    minor: [
      {
        title: "Place on map",
        text: "With the crosshair over a place, the DM can add a party or DM-only pin. Moving the pin leaves the location itself unchanged.",
        dm: true,
      },
      {
        title: "Map scale bar",
        text: "On a map without a grid, the DM can mark a known distance so the ruler and route planner use the right scale.",
        dm: true,
      },
      {
        title: "Five-color pings",
        text: "Point out a doorway with a quick ping. The five choices differ in shape as well as color.",
      },
      {
        title: "Shared and DM markers",
        text: "A shared marker can show everyone the meeting point. A second marker can keep the ambush site visible only to the DM.",
        dm: true,
      },
      {
        title: "Personal drawings",
        text: "Sketch a route or add a note that stays on this device. Undo and redo apply to your own marks.",
      },
      {
        title: "Scene activation",
        text: "When the DM activates a scene, players can follow along. Share this view brings them to the same spot once, then each player can pan independently.",
        dm: true,
      },
      {
        title: "Preview the players’ view",
        text: "Before opening a scene, the DM can check the party’s view or look through one character’s eyes.",
        aliases: ["Player-view preview"],
        dm: true,
      },
      {
        title: "Keyboard and screen readers",
        text: "Move around the map with the keyboard. Screen reader announcements cover token movement, pings and scene changes.",
      },
      {
        title: "Remembered view",
        text: "Maps remembers your position and zoom on this device for maps you can still access. A guest’s view lasts only while the page stays open.",
      },
    ],
  },
  {
    id: "encounters",
    chip: "Encounters",
    title: "Encounters",
    lead: "In a Live campaign encounter, players can see combatant names, turn order and their own hit points without a map. The DM reveals enemy tokens on the map separately.",
    shots: ["encounter"],
    major: [
      {
        title: "Encounter builder",
        summary:
          "Pick enemies from the included Open5e books or imports, or generate a group for your party’s size and level. The difficulty estimate uses the 2014 XP rules.",
        details: [
          "Filter creatures by name, type, book, environment and source",
          "Difficulty uses 2014 XP thresholds and group multipliers",
          "Import stat blocks from text or a picture",
          "Export and import encounter drafts as JSON",
        ],
        dm: true,
        help: "encounters",
      },
      {
        title: "Initiative tracker",
        summary:
          "Enter initiative in any order, then choose Sort initiative when everyone has rolled. Damage and healing on an imported party member also update that character’s sheet.",
        details: [
          "Sort initiative keeps ties and puts blanks last",
          "Damage and healing adjustments on condensed rows",
          "A damage pad, condition choices, Undo and automatic saving while the encounter runs",
          "Import party members to encounter, with HP from character sheets",
          "Private roll log with app or physical dice",
        ],
        dm: true,
      },
      {
        title: "Loot awards",
        summary:
          "After combat the DM reviews fixed loot and table results, then chooses who gets the coins and gear. Items nobody has settled on can go to the treasure pool for claims.",
        details: [
          "Choose a recipient per item, or send items to the treasure pool",
          "Coins go to one purse or split evenly among the party",
          "Inventory, ledger and receipt update together, only once",
        ],
        dm: true,
      },
      {
        title: "Battle on the map",
        summary:
          "An encounter’s roster becomes a set of tokens on the battle map. Enemies stay hidden until the DM reveals them, and the party can return to its previous view afterward.",
        details: [
          "Enemy tokens start hidden until you reveal them",
          "Players see the round and the active revealed token",
          "Returning restores the previous scene and camera",
        ],
        dm: true,
      },
      {
        title: "TV / player display",
        summary:
          "The desktop website can show selected combatants, a shared map and confirmed loot on a second screen. Use artwork safe for players to see in full because this display adds no fog.",
        details: [
          "Off by default; starts blank until you reveal",
          "Show the map, the tracker, the party's names or the shops where the party is",
          "Rotate, zoom and calibrate tile size for miniatures",
          "DM-only markers, notes and stat blocks are excluded",
        ],
        dm: true,
        help: "player-display",
      },
    ],
    minor: [
      {
        title: "Resource-pack creatures",
        text: "Complete creature records from the campaign’s imported packs appear in the DM’s enemy index alongside the included books.",
        dm: true,
      },
      {
        title: "Offline encounters",
        text: "DMs can run encounters offline in a campaign they’ve already claimed and saved on that device. A full device backup includes those encounters.",
        dm: true,
      },
      {
        title: "Account drafts",
        text: "Prepare a private encounter in your account. To award loot, open it in a campaign and complete the encounter there.",
        dm: true,
      },
      {
        title: "Reference access during combat",
        text: "Player reference searches pause by default while a campaign encounter is active. The DM can allow lookups during combat.",
        aliases: ["Reference lookup pause"],
        dm: true,
      },
      {
        title: "Player encounter view",
        text: "During an encounter the DM shares in a Live room, open Encounter to check the round, whose turn it is and your HP.",
      },
    ],
  },
  {
    id: "downtime",
    chip: "Downtime",
    title: "Sessions & downtime",
    lead: "The party spends a week in town. Will the sword be ready before rent comes due? The DM can preview the week’s work and expenses before advancing time.",
    shots: ["downtime"],
    major: [
      {
        title: "Downtime preview",
        summary:
          "See which projects will advance, what the party will earn and which bills will come due. The DM approves the preview at the next session before any money moves.",
        details: [
          "Nothing changes until the DM approves the stored preview",
          "Income settles first, then loans, then expenses",
          "Covers property work, voyages, smith orders and market seasons",
        ],
        dm: true,
        help: "downtime",
      },
      {
        title: "Hourly downtime and training",
        summary:
          "Training an NPC takes hours from both participants at the same place or aboard the same ship. The pupil’s level can’t exceed the trainer’s, and the DM applies any rewards separately.",
        details: [
          "Martial, Academic and Skill / Profession training with a subject",
          "Recipients must be equal or lower level than the trainer",
          "Current and lifetime hours per trainer, NPC and category",
          "DM milestones reset counters without changing sheets",
        ],
      },
      {
        title: "Party journeys",
        summary:
          "Propose a route and see how long the trip will take at your pace, with optional costs for rations and mounts. The DM approves the journey and confirms arrival.",
        details: [
          "Players propose a route; the DM approves it with the downtime preview",
          "Paces of 18, 24 or 30 miles a day, set by the DM",
          "Optional rations and mount feed, paid once on approval",
          "The DM confirms arrival and moves the party",
        ],
      },
      {
        title: "Session Time",
        summary:
          "During a recorded session the DM can advance the clock by 1 to 24 hours and include a rest. Cross into a new day and the app checks bills, deliveries and shop schedules.",
        details: [
          "Settles finances, shop schedules and deliveries at crossed days",
          "Travel and rest grant no labor unless you enable it",
        ],
        dm: true,
        help: "session-clock",
      },
      {
        title: "Recurring finances",
        summary:
          "The DM can schedule rent, wages and upkeep by the campaign calendar. Any amount left unpaid stays visible as a debt.",
        details: [
          "Rent, wages and upkeep use the same schedules",
          "Unpaid expenses stay as arrears",
          "Pause or edit any schedule",
        ],
        dm: true,
        help: "loans",
      },
      {
        title: "Review Inbox",
        summary:
          "Each request tells the DM who asked and what approval would do. Filter the queue to settle loot claims, review training or check payments.",
        details: [
          "Approve or decline with history kept",
          "Property projects, hires, boarding and voyages wait here too",
        ],
        dm: true,
        help: "review-inbox",
      },
    ],
    minor: [
      {
        title: "Named play sessions",
        text: "Each session the DM names and records has a summary of party income and spending. Transfers between party purses stay out of those totals.",
        dm: true,
      },
      {
        title: "Away activities",
        text: "When the DM sends a character away for a few hours or days, the character returns as soon as that much time has passed in the game.",
        dm: true,
      },
      {
        title: "Financial Settings",
        text: "Shop defaults, price changes and recurring payments share one settings page for the DM.",
        dm: true,
        help: "dm-feature-screens",
      },
      {
        title: "Review Reports",
        text: "A DM investigating a change in spending can compare session summaries, check price history and look up edits to character sheets.",
        dm: true,
      },
      {
        title: "Player downtime",
        text: "Home shows how many hours you have left and where to request training for your character.",
      },
    ],
  },
  {
    id: "together",
    chip: "Play together",
    title: "Play together",
    lead: "The DM signs in to host a room. Players can open a current invitation as guests or sign in to keep the campaign in My account.",
    shots: ["room"],
    major: [
      {
        title: "Three play modes",
        summary:
          "Local play keeps the game on the DM’s device. In Live rooms the group sees accepted actions as they happen, while Turn-based rooms wait for the active player to submit and end their turn.",
        details: [
          "Local DM play works offline on a saved device campaign",
          "Turn-based keeps actions as a draft until you end your turn",
          "Failed or offline actions stay pending for retry",
        ],
        help: "modes",
      },
      {
        title: "Rooms and invitations",
        summary:
          "The DM can invite the room or send a link for one character. After the room closes, everyone needs a fresh invitation to join again, even if they have an account.",
        details: [
          "Copy a link for a specific character",
          "Invitations expire when the session ends",
          "Signed-in players keep their campaigns in My account",
        ],
        help: "modes",
      },
      {
        title: "Chat and alerts",
        summary:
          "Send the party a message between turns or start a private conversation where allowed. Optional browser alerts leave message text out of the notification.",
        details: [
          "Chat works outside transaction turns",
          "Optional browser push for new messages, without message text",
        ],
        help: "notifications",
      },
      {
        title: "Room control",
        summary:
          "The DM can free a seat, remove a player or ban an account. Between sessions the room can stay open for reading or close to everyone.",
        details: [
          "End play and keep the room online, view-only, then resume",
          "Reopen an ended session from My account",
          "Close the room and revoke all access",
        ],
        dm: true,
        help: "permissions",
      },
      {
        title: "Journal and session reports",
        summary:
          "Write a private note or share an entry with the party. The DM can import session write-ups and attach archived reports.",
        details: [
          "Attach session reports to journal entries",
          "Loot entries link to their encounter receipt",
          "Players keep their own reports after leaving",
          "Import your session write-ups (PDF or text) as one entry per session",
        ],
        help: "session-journal",
      },
    ],
    minor: [
      {
        title: "Shared roll history",
        text: "Check the campaign’s roll history for earlier results. The DM’s private encounter rolls stay separate.",
      },
      {
        title: "Session recaps",
        text: "The DM gets a draft recap from the session’s records. Check the player version for spoilers and edit it before posting to the party’s Journal.",
        help: "downtime",
      },
      {
        title: "Preview as player",
        text: "In a read-only preview, the DM sees the app from the chosen player’s point of view.",
        dm: true,
        help: "preview-as-player",
      },
      {
        title: "What players can see",
        text: "A single page lists the DM’s visibility settings and links to hidden records.",
        dm: true,
        help: "visibility-center",
      },
      {
        title: "Connection & recovery",
        text: "If you lose the connection, check for pending actions before you reload. Retry them or export a recovery copy, especially when playing as a guest.",
        help: "recovery",
      },
      {
        title: "Party fund access",
        text: "Players with the DM’s permission can spend from a party fund as well as their own purse.",
        dm: true,
      },
      {
        title: "Campaign password",
        text: "On a shared device the DM can require a campaign password before anyone switches back to DM controls.",
        dm: true,
      },
      {
        title: "Multiple campaigns",
        text: "Each campaign keeps its characters and money separate. Switching games brings up that table’s shops and transaction history.",
        help: "first-campaign",
      },
      {
        title: "Find a group",
        text: "Look for a table by game, role or time zone. Your own profile stays out of the directory until you choose who may see it.",
        help: "find-a-group",
      },
    ],
  },
  {
    id: "library",
    chip: "Library & tools",
    title: "Library & table tools",
    lead: "Search for a spell by name, or look up the shopkeeper who sold you the scroll. The Library can search the campaign and Open5e together or check just one source.",
    shots: ["journal"],
    major: [
      {
        title: "SRD references",
        summary:
          "Look up 2014 and 2024 rules, spells and creatures, plus included third-party books. The DM controls player access. Some recent results may still open offline.",
        details: [
          "Source credits kept on every import",
          "Players get read-only lookup the DM can limit",
          "Saved results work offline",
          "Searchable from the Library search bar too",
        ],
        help: "references",
      },
      {
        title: "Private PDF books",
        summary:
          "The DM can search PDFs with selectable text and review item prices before adding them to a shop. The books stay on the device.",
        details: [
          "PDFs stay on your device and are never uploaded",
          "Review extracted prices before adding them",
          "Save favorite entries; share an entry as a handout",
        ],
        dm: true,
      },
      {
        title: "Catalog",
        summary:
          "The catalog gives the DM a starting list of goods and services. Add custom gear or stock a shop with several entries at once.",
        details: ["Rarity, categories and services", "Add catalog items to shops in bulk"],
      },
      {
        title: "Music and ambience",
        // The DM's tool (owner, 2026-12-17: "Music is entirely controlled by the DM for now").
        dm: true,
        summary:
          "Each scene can have a playlist, with separate volume controls for music and background sounds. Tracks the DM imports play only on that device.",
        details: [
          "Playlists with repeat, shuffle and scene assignment",
          "Imported tracks stay on the device",
          "Separate volume for music, ambience and sound effects",
        ],
      },
      {
        title: "Resource packs",
        summary:
          "A private JSON pack can supply creatures and templates for places, NPCs, items and shops. The DM sees warnings before importing anything.",
        details: ["Preview the full pack and warnings first", "Packs stay private to the DM"],
        dm: true,
      },
    ],
    minor: [
      {
        title: "Name generator",
        text: "Generate a name offline when a player asks what the gate guard is called. Save the names you want to use again.",
      },
      {
        title: "Handouts",
        text: "A handout lets the DM share a passage with the party while keeping the rest of the book private.",
        dm: true,
      },
      {
        title: "Reference lookup in encounters",
        text: "Open the search tab beside the encounter for an Open5e reference. Even when the DM allows player lookups, the creatures you’re fighting stay out of player results.",
      },
      {
        title: "Library search",
        text: "Search your campaign records and imports for a name, or narrow the search to Open5e when you need a rule.",
      },
      {
        title: "Themes",
        text: "Choose Adventurer’s Ledger for light parchment or Ironbound Dragon for a dark page. The choice stays on this device.",
        help: "appearance",
      },
      {
        title: "Custom colors",
        text: "The DM can start with a preset and choose different colors for the page and its accents.",
        dm: true,
      },
      {
        title: "Fantasy backgrounds",
        text: "Turn day or night scenery on behind the menus, or leave the background off.",
      },
      {
        title: "Reading size",
        text: "Set a comfortable size for reading PDFs. The opening animation follows your device’s reduced-motion setting.",
      },
      {
        title: "Sound effects",
        text: "Turn coin and page sounds on or off for confirmed actions.",
      },
    ],
  },
  {
    id: "platforms",
    chip: "Platforms",
    title: "Platforms, accounts & backups",
    lead: "Playing on a different device? Join the same shared room or bring a backup of your local campaign. The browser and Android app keep separate local saves.",
    shots: ["phone-home"],
    major: [
      {
        title: "Browser app",
        summary:
          "Open Lootsplitter in a phone or desktop browser to use the latest web release. You’ll need a connection for a reliable start or reload.",
        details: [
          "Install as a shortcut where the browser allows",
          "Wide screens use the full monitor width",
        ],
        help: "desktop",
      },
      {
        title: "Android app",
        summary:
          "On Android, a campaign you’ve already claimed and saved on that device can open offline. Install app updates to get newer web features.",
        details: [
          "Save or share exports through Android",
          "Website features arrive with each signed update",
        ],
        help: "android",
      },
      {
        title: "Compass and die button",
        summary:
          "On smaller screens, tap a compass section or drag the die to a destination. Desktop layouts use the sidebar or tabs, and Classic UI mode brings tabs back on mobile.",
        details: [
          "Tap an area to fan out its screens, or drag the die straight to one",
          "A dial of six shortcuts that follows your account",
          "Classic UI mode keeps the bottom tab bar instead",
        ],
        help: "compass",
      },
      {
        title: "Split view and windows",
        summary:
          "On a computer or a landscape Android tablet, a window at least 1,024 pixels wide can fit a map beside the tracker. The website also supports separate windows for other monitors.",
        details: [
          "Split view on computers and Android tablets in landscape",
          "Drag the divider or use the keyboard; panes swap and close",
          "Each window keeps its own screen and campaign",
        ],
        help: "split-view",
      },
      {
        title: "Who needs an account?",
        summary:
          "DMs sign in to host. Players can join the current room as guests or sign in to save their seat for later.",
        aliases: ["Optional accounts"],
        details: [
          "Required to host as DM; optional for players",
          "Reusable character profiles and a member profile",
          "Recovery keys that rotate when used",
        ],
      },
      {
        title: "Backups",
        summary:
          "Export a device backup before changing devices or clearing browser data. A private cloud backup restores as a new local campaign and leaves out your private PDFs.",
        details: [
          "Protect saves with the campaign password",
          "Cloud restores create a new local campaign",
          "Private PDFs are never included in cloud backups",
        ],
        help: "backups",
      },
    ],
    minor: [
      {
        title: "Bug reports",
        text: "Describe what happened in My account under Support. You can preview the device details before deciding whether to include them.",
        help: "bugs",
      },
      {
        title: "Diagnostics download",
        text: "Download a report from Settings to review and share with support yourself.",
      },
      {
        title: "Move to the new web address",
        text: "Moving from the old website? Check which changes are still waiting to send and which files will stay on this device.",
        aliases: ["Address move check"],
      },
      {
        title: "Help guide",
        text: "Choose the player or Dungeon Master guide in Help, then search for the task you’re trying to finish. Both guides work on the website and in the app.",
      },
      {
        title: "What does Lootsplitter cost?",
        text: "You can use all of Lootsplitter’s features for free. Donations are optional.",
        aliases: ["Free"],
      },
    ],
  },
];
