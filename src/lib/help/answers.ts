// The first answer for every Help topic (copy concept, 2026-12-28; the Copybook's DM guide and
// Player guide chapters 42–56). Each topic's existing paragraphs stay below the answer as its
// full instructions, so nothing is removed and every #topic link still opens the same topic.
// help-answers.test.ts checks that every topic has an answer and no answer is orphaned.

/** A short answer: what to do first, a few steps, and the one thing to watch for. */
export type HelpAnswer = {
  /** The task, in the reader's words; the topic keeps its own title as its reference name. */
  title: string;
  lead: string;
  steps: string[];
  note: string;
};

export const DM_HELP_ANSWERS: Readonly<Record<string, HelpAnswer>> = {
  compass: {
    title: "Open a tool from the compass",
    lead: "On a phone or tablet, tap an area on the inner ring, then a screen on the outer ring.",
    steps: [
      "From another screen, tap Compass or hold and release the die. Maps has its own close button.",
      "Use Pin to dial to keep a tool among your six shortcuts.",
    ],
    note: "Desktop browsers and windows at least 1,024 pixels wide use the classic layout, or Steward's Desk layout if you ticked it in the quick settings. On a smaller tablet, check both Desktop site and Classic UI mode.",
  },
  "multiple-displays": {
    title: "Put a second tool on another monitor",
    lead: "On the website, open Tabs & windows and pick the screen you want to move.",
    steps: [
      "Choose Open separate window and move it to the other monitor. Allow pop-ups if prompted.",
      "Complete the title screen in the new window. Save or export unsent guest work before closing it.",
    ],
    note: "A second DM window still shows private details. Use Player display for the table.",
  },
  "split-view": {
    title: "Keep Maps beside Encounters",
    lead: "At 1,024 pixels or wider, open Maps and choose Open beside, then Encounters. This works on a computer or an Android tablet in landscape from version 1.9.3.",
    steps: [
      "Drag the divider to resize each pane. Double-click to reset the split.",
      "Click a pane or press F6 to choose where the side menu opens tools.",
    ],
    note: "Both panes share your DM permissions. If the right pane disappears, widen the window.",
  },
  "player-display": {
    title: "Show a map or encounter on a TV",
    lead: "Use Player display in a web browser. Check the entire map image first because TV output adds no fog of war.",
    steps: [
      "In Maps → Settings, turn on Enable optional TV / player display. Choose Player display and select the shared map and encounter.",
      "Open a player window for HDMI or a player tab for casting. Select the combatants to reveal, then choose Show display.",
    ],
    note: "Keep the DM window open. Blank display clears the TV immediately. The Android app can save the setting but cannot open the display.",
  },
  "preview-as-player": {
    title: "Check one player’s view",
    lead: "Open Party → Preview as player and choose a character. The preview is read-only.",
    steps: [
      "Check the character’s map, quest objectives and journal for anything you meant to keep private.",
      "Choose Stop preview to return to your DM view and catch up on shared changes.",
    ],
    note: "The preview excludes the combat tracker, shared map pings and private messages between players.",
  },
  "visibility-center": {
    title: "Review what players can see",
    lead: "Open Settings → What players can see to check campaign visibility by area. Only the DM sees this page.",
    steps: [
      "Change a switch directly, or follow a count to edit individual hidden records.",
      "Choose Preview as a player to check the result for one character.",
    ],
    note: "Players keep receipts from hidden shops. The shop appears as “a merchant” until they can see it.",
  },
  "campaign-maps": {
    title: "Import a map and reveal locations",
    lead: "In Maps, open map settings and choose Import map. New maps begin as private drafts.",
    steps: [
      "Choose a PNG, JPEG, WebP, MP4 or WebM file and its map type. Check suggested labels or link locations yourself.",
      "Set manual fog or vision if needed. Check each pin’s audience before choosing Share this map image with players.",
    ],
    note: "Without exploration limits, players see every pixel. Moving a shop pin changes its position on the map, not where it trades.",
  },
  "online-tabletop": {
    title: "Bring remote players to the same map",
    lead: "Host a Live or Turn-based room and give each player a current invitation. Each player joins on their own device.",
    steps: [
      "Open Maps → Settings → Map library. Prepare a shared map and choose Activate for players.",
      "Choose Share this view to point everyone already on the scene at the same spot. They can then pan independently.",
    ],
    note: "Preparing a map leaves the current scene active. Choose Clear active scene before removing that scene.",
  },
  "location-npcs": {
    title: "Add an NPC the party can meet",
    lead: "In Market → People & NPCs, choose Create non-party NPC. Give the NPC a location and a description players can read.",
    steps: [
      "Keep motives and secrets in DM notes. Make the NPC visible where the characters will meet them.",
      "For a JSON import, use lootsplit.npcs version 1 with existing campaign location IDs. Preview the records before importing.",
    ],
    note: "You answer by default. Assigning a player character as controller lets that player speak and decide trades without changing NPC settings.",
  },
  barter: {
    title: "Review a barter offer",
    lead: "Trading & Barter covers carried goods, coins and property deeds with no outstanding obligations. The current recipient decides whether to accept.",
    steps: [
      "For an NPC, check the location, Bartering allowed setting and who controls the NPC.",
      "Review both sides before accepting. Either participant can cancel a pending offer.",
    ],
    note: "Acceptance checks funds, ownership, goods and location again. Both sides transfer together or neither does.",
  },
  "npc-barter": {
    title: "Choose who answers NPC offers",
    lead: "In Trading & Barter → NPC barter rules, the default “DM decides” sends offers to your queue. Eligible NPCs can also use “Server rolls, DM confirms” or “Automatic”.",
    steps: [
      "Enable Bartering allowed on an NPC without a player controller. Set that NPC’s stance and replies in Barter answers.",
      "Check the valuation and player’s offer in your queue. Use Clear wait to lift a cooldown.",
    ],
    note: "By default, the NPC values incoming goods at half their recorded value and its own goods at full value. Large deals can still come to you.",
  },
  "black-market": {
    title: "Reveal a black-market vendor",
    lead: "Mark the shop as a black-market vendor before turning on the campaign’s Black market setting.",
    steps: [
      "Under Shop settings → Black-market vendor rules, set the premium above 1 and choose Save changes. The default is 1.5.",
      "Use Market settings → Black market to reveal or hide the configured vendors.",
    ],
    note: "A revealed shop still follows its schedule and location rules. The premium applies before the Charisma adjustment.",
  },
  "session-clock": {
    title: "Advance the clock or take a rest",
    lead: "Start a recorded session and open Session Time. Approve or cancel any pending downtime first.",
    steps: [
      "Enter 1–24 hours, or choose a shortcut. Long rest · 8 h selects a long rest for every party character; the other shortcuts set no rest.",
      "Check who qualifies and review the preview. Choose Approve & advance session time.",
    ],
    note: "Picking a shortcut only fills in the form. Handle hit dice, conditions and manual resources separately.",
  },
  "split-party": {
    title: "Split the party between locations",
    lead: "In Party → Split the party, assign characters to as many as six groups after resolving pending downtime. Group A keeps the original location.",
    steps: [
      "Name each group and choose its members and destination. Review and confirm.",
      "Use Party → Characters → Groups to move or merge groups. Player move requests also appear in Review Inbox.",
    ],
    note: "Splitting moves characters immediately at no cost. They still share funds and one clock, but each group shops where it is.",
  },
  "split-party-travel": {
    title: "Move one group by road or ship",
    lead: "In the map planner, choose Journey for the group you want to move. Each group can have one journey open.",
    steps: [
      "On review, tick other groups that should also travel during this time. Confirm the group’s move on arrival.",
      "For a ship, choose Board a whole group for any group except A. Land that group before planning its next journey.",
    ],
    note: "Boarding a single character takes them out of the party. Boarding their whole group keeps them in it.",
  },
  quests: {
    title: "Reveal a quest to selected characters",
    lead: "Choose New quest in Quests to start a private draft. Write what the players know and mark secret objectives Hidden from players.",
    steps: [
      "Choose Save & reveal and select the whole party or specific characters. The whole party includes future members, while a group shortcut selects only that group’s current members.",
      "Review the audience and private message option. Use View as player to check one character’s copy.",
    ],
    note: "A written reward pays no coins or items. Award the loot separately and use Link a receipt. Saved renown rewards follow their own completion rule.",
  },
  "quest-renown": {
    title: "Award renown when a quest ends",
    lead: "In the quest editor, open Renown and choose Add a renown reward. You can raise or lower standing with a faction.",
    steps: [
      "Select the faction, amount and recipient. A party reward uses the characters travelling with the party at completion.",
      "Choose Save renown, then Close quest → Mark completed when earned. Gains also award Favor at the faction’s rate.",
    ],
    note: "Reopening keeps the award. Completing again pays nothing extra. Correct an award in Factions.",
  },
  factions: {
    title: "Set faction standing and shop prices",
    lead: "In Sessions & records → Factions, assign shops or places to a faction. Its shops use the travelling party’s median renown to set the price tier.",
    steps: [
      "Set tier thresholds and price changes. Reveal the faction when players should see it.",
      "In Standing, change renown for the party or a character and record the reason. Check a sale with Why this payout? when a cap applies.",
    ],
    note: "A place includes shops in its areas. Losing renown leaves earned Favor intact.",
  },
  "favor-market": {
    title: "Set up a Favor market and approve requests",
    lead: "Choose a faction in Factions and open Favor market. Each faction starts with an empty list.",
    steps: [
      "Add an offer or edit a template. Set its cost, visibility and whether requests are open.",
      "Review Waiting for you. Approve spends the agreed Favor once if the character still has enough. Decline costs nothing.",
    ],
    note: "For an item, finish the handoff in Party → Add loot. A secret’s text reaches only the approved buyer.",
  },
  "first-campaign": {
    title: "Create a campaign and assign characters",
    lead: "Sign in to create or claim your DM campaign. Use the campaign selector for local campaigns or My account for saved shared games.",
    steps: [
      "In Party → Funds & inventory, add characters and shared funds. Mark assignable characters as Player.",
      "For a shared game, send the current invitation. A guest can choose an available character without an account.",
    ],
    note: "A blank campaign starts with its own records. Export a copy before deleting a local campaign from the device.",
  },
  menus: {
    title: "Find a screen, character or action",
    lead: "Use the magnifying glass in the header, Ctrl+K on Windows or ⌘K on Mac. Search can find an item in someone’s inventory or take you to Award loot.",
    steps: [
      "Open the result to inspect the record or fill in the form. Choosing an action in Search never submits it.",
      "When signed in, use Pin to Desk on a feature screen to add it to your six shortcuts.",
    ],
    note: "DM results include hidden NPCs. Check your audience before sharing the screen.",
  },
  characters: {
    title: "Build or import a campaign character",
    lead: "In Characters, choose Build a new character or Import a new character. Campaign sheets share the purse and equipment shown in Party.",
    steps: [
      "Pick the rules edition for a new build. For an import, check each tab against the original, especially scanned values and equipment prices.",
      "Save the sheet and check Party → Funds & inventory. To replace details on an existing sheet, use Sheet tools → Import into this character.",
    ],
    note: "An account character has separate private holdings. If a sheet fails to open, use Retry character sheet before attempting an import.",
  },
  rolls: {
    title: "Use physical or virtual dice",
    lead: "Choose Settings → Roll mode. Pen & Paper records a physical total including modifiers, while Virtual Mode rolls the dice for you.",
    steps: [
      "Set whether your campaign permits manual results. On a sheet, choose a check, save, attack or damage roll.",
      "Apply the result yourself, including HP changes, conditions or spell effects.",
    ],
    note: "Changing the source on a roll form also changes the saved mode on this device.",
  },
  encounters: {
    title: "Run an encounter and award the loot",
    lead: "In Encounters, choose New encounter to prepare a fight or Quick encounter to start one immediately.",
    steps: [
      "Add enemies and check the party. For a prepared fight, choose Start encounter. Enter scores in Battle tracker and choose Sort initiative.",
      "Use Next turn and update HP and conditions. Conclude the fight, review items, coins and recipients, then choose Transfer loot once.",
    ],
    note: "A changed score leaves the order alone until you sort again. Choose Keep as a saved encounter before discarding a quick fight you want to reuse.",
  },
  references: {
    title: "Share a handout without sharing the book",
    lead: "Import a PDF with selectable text in Library → Books. The book and your favorites stay on this device.",
    steps: [
      "Check the extracted passage and any prices, then mark the entry as a handout to share its text.",
      "For searchable rules, open Library tools → Player reference lookup. Choose the available indexes and whether players can search during encounters.",
    ],
    note: "A player link does not include a private PDF. Review imported resource packs separately before adding campaign records.",
  },
  "session-journal": {
    title: "Import session notes into the journal",
    lead: "Choose Import sessions at the top of Session journal. Use a PDF, TXT or Markdown file, or paste the text.",
    steps: [
      "Start each session on a separate heading line, such as “Session 4 - The Runestone”. Check titles, scanned text and selected sessions.",
      "Choose DM private or Party shared for the batch, then import. You can change individual entries later.",
    ],
    note: "Existing titles start unchecked. If the import stops, choose Import again to continue without duplicating saved entries.",
  },
  "npc-services": {
    title: "Offer a service through a shop NPC",
    lead: "A provider needs a shop with a location. In People & NPCs → Configure NPC, enable the service that NPC offers.",
    steps: [
      "Open the shop’s Services → Add a service provider. Choose the kind, NPC and price preset, then check each offer’s cost and approval rule.",
      "For offers requiring review, open Review Inbox → Service requests. Approving charges once and uses required consumable components.",
    ],
    note: "A temple receipt leaves the character sheet unchanged. Apply healing or remove conditions yourself. An inn booking alone grants no rest.",
  },
  "blacksmith-services": {
    title: "Set up a blacksmith commission",
    lead: "Choose a physical shop location and an existing maker. In People & NPCs, save Offers blacksmith services for that NPC.",
    steps: [
      "Open Blacksmith services → Configure blacksmith services at the forge. Review skill, prices, materials, work time and allowed enchantments.",
      "Approve downtime to advance the order. Once complete, the item awaits collection at the original forge.",
    ],
    note: "Acceptance charges the payer and commits materials once. Session hours and real time add no progress.",
  },
  currency: {
    title: "Split coins and account for the remainder",
    lead: "In Party → Funds & inventory, choose Split on a party fund or Split coins beside Give. Shares round down to whole copper.",
    steps: [
      "Choose the purse, amount and recipients. Splitting 100 gp among three characters pays each 33 gp, 3 sp and 3 cp, leaving 1 cp.",
      "Check where the leftover goes, then choose Review split and Split coins. Use Give for a transfer to a specific account.",
    ],
    note: "The default leaves the remainder in the party fund, or in the source without one. Correct a split with Give or a payment.",
  },
  economy: {
    title: "Generate a shop and set its prices",
    lead: "In Create a shop, choose the shop type or category, wealth and buy and sell prices. Choose how many different items to stock separately from units per item.",
    steps: [
      "Check Use in generators in Catalog → Items for stock you expect to appear. Review the selection before opening.",
      "After a change to economic conditions, check Price preview. Enable automatic repricing or choose Reprice open shops now.",
    ],
    note: "Defaults apply to new shops. Edit existing stock directly, and remember that a blank quantity allows unlimited sales.",
  },
  "settlement-tiers": {
    title: "Set shop defaults for a town or city",
    lead: "Open Market → Manage regions, cities, towns and areas. Under Edit location, choose the settlement and set its size.",
    steps: [
      "Check the wealth, merchant purse and refill for new shops. Override them for this location if needed.",
      "Review the stock rarity limit and optional per-item sale cap. For a place with a size, the rarity cap starts on and the sale cap starts off.",
    ],
    note: "Changing size leaves existing stock intact. Rarity limits apply to generated stock, so you can add rarer items by hand.",
  },
  "shop-lists": {
    title: "Swap a shop’s stock and keep the old list",
    lead: "Use Market settings → Shop lists to build a reusable list. To copy an existing shop, open Edit → Save stock as list.",
    steps: [
      "In the destination shop, choose Edit → Swap stock to and pick the replacement list.",
      "Check the outgoing list’s name before confirming. Swap it back later to restore its saved prices and quantities.",
    ],
    note: "Swapping the same list again restocks the shop. The swap leaves its purse, ledger and previously sold goods alone.",
  },
  "dm-feature-screens": {
    title: "Find price settings, restock schedules and reports",
    lead: "Open Settings & Management → Economy to change prices or shop schedules. To inspect past decisions, open Review Reports.",
    steps: [
      "Choose Currency, price modifiers & shop defaults to preview prices or reprice open shops.",
      "Choose Shop schedules to set open days and stock top-ups. Check Economy health in Review Reports for party income and spending.",
    ],
    note: "Schedules advance only with approved campaign time. Review Reports is read-only.",
  },
  loans: {
    title: "Review a loan or recurring agreement",
    lead: "Use Campaign finances & downtime to review loan requests and manage agreements in this campaign.",
    steps: [
      "Check the borrower and any internal lending purse. Set the period, rate, simple or compound interest and installment.",
      "Review payments as in-game periods finish. Interest is paid first, and any unpaid balance carries forward.",
    ],
    note: "An internal lender uses an existing purse. Fix or pause recurring charges tied to an item or property that changed hands.",
  },
  "review-inbox": {
    title: "Approve or deny a player request",
    lead: "Open Review Inbox on the Desk. The oldest requests appear first, and the type filters narrow the list.",
    steps: [
      "Check the requester, action, cost and resulting balance. Choose Approve or Deny and supply a reason if asked.",
      "For small payments, review the list and total under Approve all payments under N gp before confirming. With a search in the box, only the payments it shows are included.",
    ],
    note: "Batch approval handles payments individually. Check the pending list for any that failed.",
  },
  downtime: {
    title: "Preview downtime and start the next session",
    lead: "Open Campaign finances & downtime, enter the number of in-game days and choose Preview downtime. The preview moves no money.",
    steps: [
      "Check allocations for training and projects, then review income, installments, expenses and final balances.",
      "In Play sessions, select the pending preview and choose Approve downtime & start session.",
    ],
    note: "If funds or agreements change, make a fresh preview. Cancel a pending preview before editing agreements.",
  },
  ships: {
    title: "Create a ship listing and approve a voyage",
    lead: "In Property Management, choose New property listing → Property operations template → Create from preset. Choose Owned ship or Private shipyard.",
    steps: [
      "Check capacity, crew and condition. Save the template and listing separately. A listing alone gives nobody ownership.",
      "For an owned ship, check boarding and cargo, launch if necessary, then approve the voyage on the ship or in Review Inbox. Preview and approve between-session downtime to sail.",
    ],
    note: "Session hours settle maintenance but do not advance the voyage. Characters ashore stay behind.",
  },
  "property-operations": {
    title: "Manage property storage and construction",
    lead: "In Property Management, expand the property to see storage, projects and staff. Bring the party to the property to move goods.",
    steps: [
      "Check the owner before depositing materials. A deposit keeps its owner unless donated for shared work.",
      "Review proposed work and hires, then check the effects in the downtime preview before approval.",
    ],
    note: "For an older deed missing its operations record, choose Set up operations and check the suggested template. This keeps the existing deed and costs no coins.",
  },
  analytics: {
    title: "Check what the public gold total counts",
    lead: "When displayed, the website’s gold counter adds purchases and outgoing payments from shared campaigns currently stored online. It includes approved outside repayments and downtime expenses.",
    steps: [
      "The counter excludes internal transfers, balance corrections, loan proceeds and voided entries. Sales are counted separately.",
      "Allow about a minute, then reload the page to check a recent change.",
    ],
    note: "A restore, void or room deletion can lower the number. Local campaigns and private backups stay outside the total.",
  },
  modes: {
    title: "Choose Local, Live or Turn-based play",
    lead: "Choose Local for a claimed campaign saved on your device. With an online room, Live accepts permitted actions as they happen and Turn-based gives one participant the transaction turn.",
    steps: [
      "Use Share join link for the current session. Send a fresh invitation after ending and reopening a session.",
      "In Turn-based play, use Submit changes and end turn to commit the draft and pass control.",
    ],
    note: "Submitting needs a connection. The website also needs a connection for a reliable fresh launch. Each account can host two online campaigns at once.",
  },
  permissions: {
    title: "Change device role and control player access",
    lead: "The campaign DM assigns characters and controls shared funds, turns and approvals. A site staff role gives no access to another person’s campaign.",
    steps: [
      "Before handing over a device, set a campaign password in Settings if returning to DM should require one.",
      "Disconnect from shared play or return to Local Mode. Open the gear → Settings & Management → Change device role.",
    ],
    note: "Campaign permissions come from the DM. Signing in or changing a site profile does not grant another player control of your character.",
  },
  notifications: {
    title: "Send a message and enable alerts",
    lead: "Open Campaign → Chat to write to the party or a permitted private recipient. Chat works between transaction turns while the shared session is open.",
    steps: [
      "Choose the conversation before sending. Jump to latest returns to the newest message.",
      "Open Campaign → Alerts for room and turn notices. Allow browser permission if you want supported web notifications.",
    ],
    note: "Background web alerts leave out message text. They do not send email or native Android notifications.",
  },
  "find-a-group": {
    title: "Find players for your campaign",
    lead: "Open Find a group and filter by role, game, time zone or what people want to play. Sign in to include members-only profiles.",
    steps: [
      "In My account → Profile → Community profile, choose a handle, game, schedule and a note about open seats.",
      "Choose who may see the profile. Add a Discord username only if you want people to contact you there.",
    ],
    note: "Profiles start hidden. A public profile can appear in search engines. The directory has no member-to-member inbox.",
  },
  backups: {
    title: "Back up or restore a campaign",
    lead: "Only the DM can back up the full campaign. A player copy includes only what that seat can see. In Settings → Device backups, Save keeps a local snapshot. Export downloads a file.",
    steps: [
      "Resolve pending shared actions first. Disconnect or return to Local Mode before loading a backup.",
      "Use Import to add a file to the list. Choose Load only when ready to replace the current local campaign.",
    ],
    note: "Loading a local backup can replace the current local campaign. A protected file needs its campaign password. Restoring a cloud backup as a new device campaign leaves the current game intact. Cloud backups omit private PDFs.",
  },
  recovery: {
    title: "Recover pending changes or free a seat",
    lead: "Open Pending changes or Campaign → Connection & recovery on the device with unsent work. Check each action before retrying or leaving.",
    steps: [
      "Export pending actions if you need a recovery copy. Use it only with the same campaign code.",
      "Resolve the draft before releasing an occupied seat, switching modes or closing the room.",
    ],
    note: "Turn saved to room means the server has the draft. Choose Submit changes and end turn to apply it.",
  },
  appearance: {
    title: "Adjust text size, theme and motion",
    lead: "Open the gear and choose Appearance for your theme, PDF reading size and backgrounds. Theme choices stay on this device.",
    steps: [
      "Use the device’s reduced-motion setting for the opening animation.",
      "Open Music & ambience to adjust playback or use local files. Start playback manually if the browser requires it.",
    ],
    note: "Display preferences leave campaign rules and balances alone. Other players do not receive your imported tracks.",
  },
  bugs: {
    title: "Report a bug with useful details",
    lead: "Open My account → Support → Report a bug. Before signing in, look for Bug reports below the sign-in form.",
    steps: [
      "Name the play mode and describe your last action, the expected result and what happened instead.",
      "Preview optional diagnostics before attaching them. Settings also offers a manual diagnostic download.",
    ],
    note: "The form does not attach campaign content or files automatically. Back up your campaign before trying a restore.",
  },
  "contact-support": {
    title: "Get help if you cannot sign in",
    lead: "Email support@lootsplitter.com for account problems, questions or feedback.",
    steps: [
      "Explain which action failed, what you expected and whether you were using Local, Live or Turn-based play.",
      "Preview any diagnostic report before including it.",
    ],
    note: "Keep passwords, recovery keys and campaign invitations out of the message.",
  },
  "new-name": {
    title: "Move a campaign to lootsplitter.com",
    lead: "Your account and shared campaigns carry over to the new address. A campaign saved only in the old browser needs a backup transfer.",
    steps: [
      "At the old address, open Settings → Moving to the new website address. Submit or export unfinished work and export local campaigns.",
      "Sign in at lootsplitter.com, import any local backups, replace bookmarks and enable notifications again.",
    ],
    note: "The checklist only reads this device. Private PDFs and audio stay local. Android users can update over the existing app.",
  },
  android: {
    title: "Install or update the Android app",
    lead: "Export and check a backup before you update. On Downloads, choose Download the Android APK.",
    steps: [
      "Open the APK in Downloads or your file manager. Install over the existing signed app to keep local data.",
      "On Downloads, open Check your download and version for the version and checksum. If Android restored the app from a device backup, sign in again.",
    ],
    note: "Older debug builds cannot update in place. Verify an exported backup before removing one. Keep a working installation while troubleshooting a download.",
  },
  desktop: {
    title: "Open Lootsplitter in a browser",
    lead: "Go to lootsplitter.com and choose Open the app on your first visit. That browser can open the app directly next time.",
    steps: [
      "Bookmark the app or choose Install app or Create shortcut if your browser offers it.",
      "Open your DM’s current invitation to play on another device. Local campaign files stay with the browser profile and website address that saved them.",
    ],
    note: "A shortcut makes no backup. Clearing browser storage can erase local campaigns. There is no native Windows or macOS installer.",
  },
};

export const PLAYER_HELP_ANSWERS: Readonly<Record<string, HelpAnswer>> = {
  "new-name": {
    title: "Rejoin your party at lootsplitter.com",
    lead: "Check the previous address for pending work. If you have an account, sign in again at lootsplitter.com. As a guest, use your DM’s current invitation.",
    steps: [
      "Before switching, visit Settings → Moving to the new website address at the old address. Check every campaign and submit unfinished work.",
      "Replace old bookmarks and check saved seats and notification settings in your new browser session.",
    ],
    note: "The checklist leaves pending work untouched. On Android, update over the existing app.",
  },
  compass: {
    title: "Reach your sheet or dice from the compass",
    lead: "On mobile Home, tap the die for your character’s dice tray. Tap Character and then Skills, Spells or Actions to jump to that part of the sheet.",
    steps: [
      "For another tool, drag the die through its area to the screen name and release.",
      "Use Pin to dial for one of six shortcuts. Away from Home, tap Compass or hold and release the die.",
    ],
    note: "A desktop browser layout replaces the compass. On a smaller tablet, check Desktop site and Classic UI mode.",
  },
  "first-campaign": {
    title: "Join your DM’s room",
    lead: "Open the current invitation from your DM. Guests can join without an account. Sign in to resume a saved seat on another device while the room and invitation are still valid.",
    steps: [
      "Check the campaign name, or the room code if the campaign is unnamed. If another room is open, decide whether to switch.",
      "Select your assigned character if available. Enter the name you want the group to see and choose Join room.",
    ],
    note: "If the DM ended and reopened the session, ask for a fresh link. An expired invitation stays expired.",
  },
  "multiple-windows": {
    title: "Open a second tab or monitor",
    lead: "On the website, use Tabs & windows to open another permitted screen with the same character and permissions.",
    steps: [
      "Choose Open new tab or Open separate window, then finish the title screen. Move a separate window to the other monitor.",
      "On a narrow browser, look under Settings & Management → Appearance. In the Android app, use split view on a supported tablet instead.",
    ],
    note: "A draft stays in its original window. Keep unsent guest work open or export it before closing that window.",
  },
  "split-view": {
    title: "Keep your purse in view while shopping",
    lead: "With your sheet open, choose Open beside and select Market. Your sheet reflects purchases from the same seat.",
    steps: [
      "Use a computer or a landscape Android tablet running version 1.9.3 or later, with at least 1,024 pixels of width.",
      "Drag the divider or double-click to reset it. Use F6 to switch focus and Single screen to finish.",
    ],
    note: "A narrow window hides the second pane. Widen it to bring the pane back.",
  },
  menus: {
    title: "Find a tool or open Help",
    lead: "Open the gear → Settings & Management → Help for the searchable guide. For an in-game tool or record, tap the magnifying glass.",
    steps: [
      "Use Ctrl+K or ⌘K to search by name. Press Enter to open a selection or Escape to close.",
      "On Home, check Since you were away for updates, claims and replies. Press ? for keyboard shortcuts.",
    ],
    note: "Search follows your permissions. Reading the Dungeon Master guide leaves your seat unchanged.",
  },
  characters: {
    title: "Open and edit your assigned character",
    lead: "Open your character sheet from Home. Use Play for actions and Edit sheet for changes your DM allows.",
    steps: [
      "If you see a lock, use available play actions and ask the DM about field permissions. Save edits before leaving.",
      "For an import, compare every tab with your original and submit it for review when required. Campaign funds and possessions stay in place.",
    ],
    note: "Use Retry character sheet if loading fails. Opening a shared NPC sheet gives you read-only access.",
  },
  rolls: {
    title: "Record a roll from your sheet",
    lead: "Open Settings & Management → Rolls. Choose Virtual Mode to roll in the app or Pen & Paper to enter your physical total with modifiers.",
    steps: [
      "Choose the check, save, attack, damage or spell on your sheet. Use advantage or disadvantage on supported d20 rolls.",
      "Read the recorded result and handle any damage, conditions or effects with your DM.",
    ],
    note: "The mode is saved on this device. The DM can restrict manual results.",
  },
  references: {
    title: "Look up an item, spell or creature",
    lead: "Open Library and choose Catalog, Items, Spells or Creatures. Choose the edition and search for a name.",
    steps: [
      "Expand a result to check its rules and source. Opening an entry leaves your sheet and equipment alone.",
      "If the source fails to load, use Retry. If lookup is paused, check your saved sheet, handouts or shared campaign records.",
    ],
    note: "Lookup pauses by default during encounters. Your DM can change that rule or limit particular indexes.",
  },
  encounters: {
    title: "Check your combat turn",
    lead: "During a shared Live encounter, open Gear → Encounter on the compass or Encounter in the sidebar. You can see the combatant names, turn order and your HP, even without a map.",
    steps: [
      "Check your HP and use your assigned sheet to roll. Tell the DM the outcome so they can resolve any effects.",
      "Look in the receiving inventory after the DM awards loot. You do not have to add it yourself.",
    ],
    note: "The DM reveals map tokens separately. Only the DM sorts initiative. Changing a score alone leaves the order in place.",
  },
  currency: {
    title: "Give an item or divide coins",
    lead: "Open Party & inventory → Inventory. Use Give for one recipient or Split coins for equal shares from a purse you control.",
    steps: [
      "Choose a visible recipient for Give. For a split, tick the characters, including yourself if you want a share.",
      "Check the leftover copper in the preview. Choose Review split, then Split coins. Your own share stays in your purse.",
    ],
    note: "A player-only device link offers Give without splitting. Spending from a party fund needs the DM’s permission.",
  },
  shops: {
    title: "Find an open shop and check the price",
    lead: "Search Market for an item to see reachable shops, cheapest first. Open the counter and check Paying from because the shop remembers your last payer.",
    steps: [
      "Use Buy, Sell or Services. Open an item for Why this price? and the balance after purchase.",
      "Choose Buy or combine transactions in a basket. Use View receipt to check a completed trade.",
    ],
    note: "Only the DM can undo a purchase. The global commodity exchange requires a city or an area inside one.",
  },
  ships: {
    title: "Board a ship and propose a voyage",
    lead: "Open Money → Ships on the compass or Ships in the sidebar. Select a ship you can use and request boarding for your assigned character.",
    steps: [
      "Check cargo in Storage and confirm the ship is afloat. Cargo keeps its owner but cannot also be carried.",
      "Send the destination, duration, payer, budget and crew to the DM. Travel needs both voyage approval and approved downtime.",
    ],
    note: "Only people aboard travel with the ship. Check crew, damage, funds and budget if travel stalls.",
  },
  "property-operations": {
    title: "Store goods or propose property work",
    lead: "Open Property Management and choose a property you can access. To move goods, the party must be there.",
    steps: [
      "Withdraw permitted goods to the character who will carry them. Stored, reserved and travelling goods stay out of carried equipment.",
      "Submit work or hires for DM review. For a manager instruction, check postage and delivery time at an open city post office.",
    ],
    note: "A letter cannot withdraw goods remotely. Active obligations can block a deed transfer.",
  },
  downtime: {
    title: "Spend downtime hours training an NPC",
    lead: "Open Story → Downtime on the compass or Time & downtime in the sidebar. Select a period the DM has approved and check your available hours.",
    steps: [
      "Choose your assigned trainer and an NPC at the same place. The pupil’s level and any specified class level cannot exceed the trainer’s.",
      "Choose the subject and hours, describe the lesson and send it for review. The request holds time for both participants. Approval records it. Cancellation or denial releases it.",
    ],
    note: "Training records time without granting skills or levels. Property labor and other activities can draw on the same hours.",
  },
  "campaign-maps": {
    title: "Find nearby people and places on a shared map",
    lead: "In Maps, open Here below the map title to see nearby shops, people and services. Pick a visible pin for its place card.",
    steps: [
      "Choose Talk, Shop or another available action. If several records share a point, open the one you need.",
      "Follow an entrance to a linked map and use Back to map to return. Turn off Follow me under Settings → Players & display to browse without moving a following token.",
    ],
    note: "Looking at another map gives no remote shopping access. Your DM may restrict browsing to the active scene.",
  },
  "online-tabletop": {
    title: "Join a remote map and check your connection",
    lead: "Join with the current invitation and open Maps on your own device. In Settings, compare your scene with the active player scene and check for view-only access.",
    steps: [
      "Use Map library to choose a permitted scene. Use Pan to look around and Select / move to inspect a token.",
      "If the map is waiting for the DM’s device, stay in the room. Use Retry map artwork if an image download fails.",
    ],
    note: "A concealed animated scene shows a still image. Token control still depends on your assigned permissions.",
  },
  "location-npcs": {
    title: "Talk to an NPC nearby",
    lead: "Open People & NPCs to find visible people at your location. Find an NPC searches by name, place or description.",
    steps: [
      "Expand Details & actions and choose View & interact. Selecting the name opens the shared Library entry.",
      "Use a Talk link to return to a conversation. Look under Other people here to switch NPCs.",
    ],
    note: "The interacting character, DM and assigned NPC controller can read the dialogue. Reading an NPC record gives no control of that character.",
  },
  barter: {
    title: "Trade goods, coins or a deed",
    lead: "Use Trading & Barter to offer coins, carried goods or an eligible deed. You see another player’s goods only when they offer them.",
    steps: [
      "Check both sides of the current offer before you accept, decline or counter. Either participant can cancel while it is pending.",
      "Check the accepted history before repeating a trade. Acceptance verifies ownership, funds and location before moving both sides together.",
    ],
    note: "Stored, reserved, travelling and service items cannot be offered. A nearby NPC must allow barter.",
  },
  "npc-barter": {
    title: "Negotiate with an NPC",
    lead: "In People & NPCs, choose View & interact → Barter. For NPCs that answer in conversation, the numbered options show whether your offer needs a roll.",
    steps: [
      "Add the coins or goods on each side. Read the fairness bar and the Persuasion option before sending.",
      "Accept or decline a counteroffer. After a refusal, improve the deal, wait or use DM decides when offered.",
    ],
    note: "Sending the same offer again gives no new roll. Check NPC conversations in Trading & Barter for the earlier reply.",
  },
  "split-party": {
    title: "Find or move your group",
    lead: "Home and Party & inventory show your group and location. On Maps, use Here to see the shops and NPCs available to that group.",
    steps: [
      "Open Move your group, choose a destination and add a message for the DM.",
      "Wait for approval or withdraw the pending request. A planned journey applies to your own group.",
    ],
    note: "Your party still shares the treasure pool and coin splits. Elsewhere means the DM has hidden another group’s location.",
  },
  modes: {
    title: "Check whether your turn has gone through",
    lead: "Tap the room status in the header. Live changes apply when the server accepts them, while Turn-based transactions stay pending until you submit.",
    steps: [
      "When it is your turn, check the draft and choose Submit changes and end turn. Turn saved to room means the server has the draft only.",
      "If the connection drops, choose Pending changes to review the status. Chat does not need a transaction turn.",
    ],
    note: "A guest can lose unsent work on reload. A saved account membership helps you resume your seat but provides no offline campaign copy.",
  },
  notifications: {
    title: "Find messages, session recaps and alerts",
    lead: "Open Campaign → Chat for party and permitted private conversations. Home → Journal holds session entries you can read.",
    steps: [
      "Choose Load earlier messages for older chat or Load this session for an archived session. Check Campaign → Alerts for room notices.",
      "To save your own transaction history, choose My Finances → Activity → Download CSV.",
    ],
    note: "Browser notifications depend on permission and omit message text. You can delete only your own journal entries, and deletion is permanent.",
  },
  "quest-log": {
    title: "Follow a quest and find its clues",
    lead: "Open Home → Quest log, choose a shared quest and select Follow this quest. It stays pinned on Home and at the top of your log on this device.",
    steps: [
      "Read the objectives and chronicle. Use Show on map for linked places and search areas. A dashed circle marks an area, so the target might be off center.",
      "Use My notes for thoughts only you can read. Check a linked receipt for paid rewards.",
    ],
    note: "The DM awards promised loot separately. Listed renown changes apply when the DM marks the quest completed.",
  },
  factions: {
    title: "Check faction prices and spend Favor",
    lead: "In Features → Factions, check your renown and Favor. Shops use the travelling party’s standing to set prices, while you spend your own Favor.",
    steps: [
      "Open Why this price? or Why this payout? for a shop breakdown. Local standing can mean a faction you have yet to meet.",
      "In Favor market, choose Ask for this. Check Your requests and purchases for a reply or withdraw a pending request.",
    ],
    note: "You spend Favor only on approval. On a player-only device link, ask your DM to record the request.",
  },
  "find-a-group": {
    title: "Find a group looking for players",
    lead: "In Find a group, filter for DMs looking for players, then narrow the results by game and time zone. Sign in to include members-only listings.",
    steps: [
      "Check the listed play times and contact options. The directory has no private messaging between members.",
      "To list yourself, go to My account → Profile → Community profile. Choose a handle, schedule and audience. A Discord username is optional.",
    ],
    note: "Profiles start hidden. Choosing everyone can expose your profile to search engines. Signed-in members can report a listing from its page.",
  },
  permissions: {
    title: "Check what your seat lets you do",
    lead: "Your DM assigns characters, controls full editing and grants access to party funds. Viewing a different sheet leaves those assignments unchanged.",
    steps: [
      "Ask your DM about a locked field or a missing permission. You can join any number of campaigns as a player.",
      "If the room stays online for viewing after play, wait for play to resume before making changes.",
    ],
    note: "Closing the room or removing your seat ends access. You cannot save into that room after access ends.",
  },
  recovery: {
    title: "Recover a pending purchase or lost connection",
    lead: "Check Campaign → Connection & recovery before retrying or leaving. A missing reply can mean the purchase succeeded but its confirmation never arrived.",
    steps: [
      "Check sync status and receipts. Export pending work if offered, then retry the existing action in the same campaign instead of entering it again.",
      "Reconnect with the current invitation. Ask the DM for a fresh link or help with an occupied seat.",
    ],
    note: "Keep browser storage intact while recovering work. If the room says changes are coming too quickly, wait a minute and retry.",
  },
  appearance: {
    title: "Adjust your reading size, theme or sound",
    lead: "Open Settings & Management → Appearance to change the theme, reading size, sound or dollar estimates.",
    steps: [
      "Use Show fantasy backgrounds for scene art. Turn on reduced motion in your device settings to limit motion.",
      "If the browser stays silent, tap or click once to allow playback.",
    ],
    note: "Sound plays on your own device. A narrow background strip is normal after the first visit and in split view.",
  },
  bugs: {
    title: "Report a problem with your player session",
    lead: "Choose My account → Support → Report a bug or use Bug reports below the sign-in form.",
    steps: [
      "Include your role, play mode, last action, expected result and what happened. Preview any optional diagnostics.",
      "Export pending work and a recovery copy before trying anything that replaces local data.",
    ],
    note: "Reports and replies are private to you and authorized staff. Campaign contents and files stay out unless you add them.",
  },
  "contact-support": {
    title: "Choose between your DM and support",
    lead: "Ask your DM about your seat, funds or campaign rules. Email support@lootsplitter.com for sign-in trouble, app questions or feedback.",
    steps: [
      "Describe the action you tried and what appeared on screen.",
      "For a problem you cannot submit through My account, include those details in your email.",
    ],
    note: "Never include a password, recovery key or campaign invitation link.",
  },
  android: {
    title: "Install or update the Android app",
    lead: "Export and check a backup before you update. On Downloads, choose Download the Android APK.",
    steps: [
      "Open the APK in Downloads or your file manager. Install over the existing signed app to keep local data.",
      "On Downloads, open Check your download and version for the version and checksum. If Android restored the app from a device backup, sign in again.",
    ],
    note: "Older debug builds cannot update in place. Verify an exported backup before removing one. Keep a working installation while troubleshooting a download.",
  },
  desktop: {
    title: "Open Lootsplitter in a browser",
    lead: "Go to lootsplitter.com and choose Open the app on your first visit. That browser can open the app directly next time.",
    steps: [
      "Bookmark the app or choose Install app or Create shortcut if your browser offers it.",
      "Open your DM’s current invitation to play on another device. Local campaign files stay with the browser profile and website address that saved them.",
    ],
    note: "A shortcut makes no backup. Clearing browser storage can erase local campaigns. There is no native Windows or macOS installer.",
  },
};
