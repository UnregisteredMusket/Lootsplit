# DM encounters

Open **My account → DM encounters**, or **More → DM encounters** in the app. Host a campaign and save its DM membership to your account first. Encounter data is private to the creating DM account, and current DM membership is rechecked on every read/write.

1. Create an encounter. Add custom enemies/allies or search the Open5e creature index. Generate adds enemies to the existing roster; it never replaces it.
2. Set party size and common level. Choose a 2014 difficulty target or a specific CR per enemy. The estimate is advisory; custom action economies and environmental advantages are not modeled.
3. Attach loot, catalog items and optional weighted tables. Resolve each table with a physical result/DM choice or a server draw. Save changes.
4. Start the encounter. Enter initiative, HP, AC, conditions and rounds manually; Next turn cycles the sorted initiative roster, including defeated combatants until the DM removes/skips them. Equal initiatives use roster order.
5. Record physical results or use app-generated dice in Roll history. Apply results to gameplay yourself.
6. Conclude to create the private loot review. Edit amounts and recipients, save, then explicitly transfer. The campaign must be on the DM's turn in turn-based mode and must have no pending submitted turn drafts.
   Coins go to **One purse** (every coin, original coin types, `coinPurseId`) or **Split evenly among** ticked party characters (`coinSplit`; `coinPurseId` is then empty so an older client cannot send everything to one purse). Split shares use gold, silver and copper; the leftover follows the party-fund, chosen-recipient or rotate rule shared with fund splits (see FEATURE-INVENTORY "Even coin split").
7. The awarded encounter is read-only with a receipt. A retry, double-click or lost response cannot award it again. Export/import intentionally creates a separate new encounter, not a retry of an old award.

## Persistence and compatibility

Migration `0008_encounters.sql` adds account-owned encounter, roll and award tables. Existing campaign room JSON and legacy saves remain unchanged until a reviewed award adds ordinary holdings/ledger entries. The account encounter records are separate from existing campaign backup exports; export the encounter JSON to keep a portable copy. Server receipts remain authoritative for awards and rolls. Do not delete receipt tables during rollback.

The generator retrieves the SRD 5.1 creature index through Open5e, retaining source attribution. Each creature's environment tags drive filters; no matching data produces a visible message. An external-source outage does not prevent custom encounter editing or access to saved encounters. No copyrighted non-SRD monsters are bundled.

### Coin split awards (2026-10-23)

- **Shape.** The draft may carry optional `coinSplit: { purseIds (1–20), remainderRule: "party-fund" | "recipient" | "rotate", remainderPurseId? }`. At transfer time both paths call the one planner `applyEncounterSplit` (`src/lib/quire/coin-split.ts`), which credits each share and any moved leftover with `creditCoins` and writes ledger lines `${receiptId}-share-${i}` / `${receiptId}-remainder` (`transactionType: "adjustment"`, `split.id = receiptId`). A rotation advances `journal.coinSplit.rotation`.
- **Receipt.** The award body adds `coinShares: [{ purseId, copper }]`, optional `coinRemainder: { purseId, copper, rule }` and `coinSplitId`; `recipients` lists every share holder. Copper converts to coins with `fromCopper`.
- **Exactly once.** Unchanged: `dm_encounter_awards`, the room-body comparison and the D1 batch (shared), and the single IndexedDB transaction with the `status === "review"` check (device). A refused split (for example a party fund ticked as a recipient, or too few coins) changes nothing.
- **Old awards.** Awards with `coinPurseId` and no `coinShares` keep the original branch of `recipientAwardPreview`, byte for byte; tests prove it.
- **Detail.** Shared detail responses add `splitTable` (purse kinds, NPC flags, party positions and split settings only) so the DM's preview plans exactly what the Worker will.

### Treasure pool awards (2026-10-23)

- **Shape.** A loot item may carry optional `pool: true` with an empty `purseId` (an older client that drops the flag asks for a recipient instead of sending the item elsewhere); the draft may carry optional `poolFundId`. Pooled items go to `poolFundId` when it is still a party fund, else the designated party fund (`journal.coinSplit.partyFundId`, else the first). With no party fund the award is refused and readiness says "Add a party fund before sending items to the treasure pool."
- **Rows.** Both paths call `encounterPoolRows` (`src/lib/quire/loot-claims.ts`): holdings `${receiptId}-pool-${i}` in the fund with `pool: { source: "encounter", encounterId, receiptId }`, 0 cp ledger lines with `loot.role: "added"`, one `lootPool` journal event per item and one party chat note. Other items move exactly as before.
- **Receipt.** The award body adds `poolFundId`; `recipients` includes the fund. The read-only receipt lists each item with "→ Treasure pool" or its character, and links to the pool.
- **Exactly once and rollback.** Unchanged: `dm_encounter_awards`, the room-body comparison and the D1 batch (shared); one IndexedDB transaction with the `status === "review"` check (device). Tests cover a lost-response retry, an injected write failure and the no-fund refusal on both paths.
- **Old awards.** Awards without pool fields keep exactly their previous preview shape and receipt.

### Award tag on ledger lines (2026-10-24)

- **Shape.** The one-purse coin line and each item sent straight to a purse carry an optional `award: { receiptId, role: "coins" | "item", quantity?, unitCopper? }` (owner approval 2026-10-24): the award receipt and the value the DM reviewed. Metadata on lines both paths already wrote, never a balance; no table or migration.
- **One helper.** Both paths call `encounterCoinLine` / `encounterItemLine` (`src/lib/quire/award-tag.ts`) inside the existing exactly-once award. Line IDs are now `${receiptId}-coins` and `${receiptId}-item-${i}` (were random); summaries are unchanged. A differential test (`src/lib/encounters/local-award-tag.test.ts`) checks the shared and device paths write the same tagged lines, once.
- **Fairness.** The Fairness ledger counts tagged items at their recorded value. Older lines without the tag still read: coins by their summary, items as 0 cp flagged "value not recorded" (see FEATURE-INVENTORY "Fairness ledger").

### Loot review workflow (design plan D1, Q2, Q3, 2026-10-25)

- **Finding it.** The Desk shows a "Ready for loot review · <encounter>" card for each encounter in `review` in the current campaign (up to three, then a link to Encounters) and adds them to the Pending reviews count; the card opens `/encounters?encounter=<id>&review=1` (Loot & rewards). Encounters opens the only active or reviewable encounter directly (a review on Loot & rewards); with none or several it keeps the list, loot reviews first with a "Loot review" badge (`src/lib/encounters/loot-review.ts`).
- **Rows.** Each item is one compact row: select · name · quantity · value each in gold (`250`, `2.5`, `2 gp 5 sp`; at most two decimals so it is whole copper, up to the schema's 1,000,000 cp, with a live "= 250 gp" echo) · recipient. Details keeps the exact "Value each (cp)" field, notes and Remove item. `unitCopper` is still the stored unit.
- **Bulk (Q2).** "Assign selected to…" and "Send selected to treasure pool" apply exactly the per-row semantics (a recipient clears `pool`; the pool sets `pool: true` and clears `purseId`) to the draft only. Nothing moves until the DM saves and transfers.
- **Footer.** A bar fixed above the phone navigation (sticky on desktop and in the map panel) shows the total (coins plus item values), the recipient summary, the first readiness reason, Save review when there are unsaved changes, and the one **Transfer loot once** button: the same confirmation and the same `encounters/award` request, so the receipt still makes it exactly once.
- **Remembered recipient (Q3).** The last One purse coin recipient is kept per campaign (room code, or `device:<campaign id>`) in `localStorage` under `lootsplit.award.coinRecipient.*`, read and written in try/catch. It is only offered ("Coins to <name>, as last time") when the award has coins and no recipient, and only if that purse still exists; it never decides anything by itself.
- **No new data.** No new command, field, migration or projection; awards and old saves read exactly as before.

### XP from encounters (2026-11-05)

- **Choice.** The loot review's Experience section suggests XP from the enemies (own XP, else SRD 5.2.1 XP by CR) and splits it among the ticked party characters with the `xp-award` rule; the DM may change the total or each share, mark a milestone, or give none. Milestone parties (`campaignXpMode`) are offered Mark milestone or Nothing. The choice is sent as `xp` with `encounters/award`; drafts don't store it.
- **One applier.** Both paths call `applyEncounterXp` (`src/lib/quire/encounter-xp.ts`) inside the existing exactly-once award: the same sheet write and journal entry as `xp-award`. The receipt keeps `xp`. The journal entry's note is the DM's optional `xp.reason` ("Reason players see": prefilled with the encounter name, trimmed, at most 120 characters like `xp-award`'s; empty means "Encounter"); requests without it use the encounter name (`encounterXpReason`).
- **Later.** `encounters/award-xp` gives an awarded encounter without `xp` its XP once (guarded by the receipt's empty `xp`, the room version and DM membership). Detail responses add `xpMode`. A request that loses a race returns `duplicate: true` with the winner's receipt, and the page says "XP was already awarded: N XP".
- **Tests.** `src/lib/encounters/local-xp.test.ts`, `scripts/encounter-xp-worker.test.mjs` (Worker permissions, replay, forced race, reason); browser audit `scripts/encounter-xp-browser-audit.mjs` (`npm run verify:focus -- encounter-xp`).

## Verification

Service tests cover ownership/DM permissions, revoked memberships, revision conflicts, manual/automatic rolls, weighted results, review before transfer, recipient validation, pending turns, turn ownership, repeated transfers, concurrent room changes, and transactional rollback after an injected inventory-write failure.

The browser audit uses disposable local DM/player accounts and campaign data, exercises actual account APIs, saves and reloads, generates Open5e enemies, checks phone/desktop layout, records a physical result, resolves a table, reviews loot and simulates a lost transfer response before retrying. It must never target a real user's campaign. `scripts/loot-review-browser-audit.mjs` (CI `dev-loot-review`, `npm run verify:focus -- loot-review`) covers the Desk card and count (zero, one, two), Desk card → Transfer → confirm in three taps with the button in view at 390 × 844, 320 × 700 and 1280 × 900, compact rows and gold values, bulk assign and pool, the remembered coin recipient, Encounters opening its only review, and exactly-once transfer on a device campaign.

## Validation for this implementation

- Full regression suite: 375 passed, 4 existing skips (215 script tests, 105 app tests, 55 auth/app-data tests).
- TypeScript, Cloudflare production build and mobile web bundle passed.
- Six encounter service tests passed, including write rollback and concurrent-room protection.
- Desktop and 390-pixel mobile browser flow passed with real local account APIs and live Open5e data. Verified manual roll labeling, saved combat, generation, loot-table resolution, per-recipient review, reload persistence, player denial, and response-loss retry with exactly one inventory/coin transfer.
- The same full browser flow also passed against the production-built interface, using a test-only local proxy to the real account handler and disposable SQLite data. Production Worker deployment itself remains unperformed.
- The generic anonymous-page smoke script rendered both sizes without overflow or page exceptions, but flags the expected unauthenticated 401 and this environment's blocked external template-branding certificate. The authenticated encounter audit reported no uncaught page errors.
- Publication is pending explicit user permission after automatic approval review rejected the GitHub push access check. No production data, deployment or real user campaigns were changed.

## Development and verification rules

Moved verbatim from `docs/CODING-MANUAL.md` on 2026-10-21 so each feature's rules live with the feature. They still apply whenever this area changes.

### Encounter initiative ordering

The combatant array is the persisted display/turn order for device, account and shared campaign encounters. Initiative entry, draft saves, start and reload never sort it implicitly. Only the DM's **Sort initiative** action calls `sortInitiative`; it keeps the active ID and round, retains tied roster order and puts blanks last. `nextTurn` follows the stored array. Preserve schema/version, IDs, revision checks, read-only/role locks and map roster references. Run encounter model/permission tests and the existing device/account browser audits, including stable multi-digit focus, desktop/mobile explicit sorting, clearing scores, turn traversal and reopened order, plus full release gates.

## Battle tracker run mode and the player Encounter screen (2026-12-18)

Owner, 2026-12-18: "The way the accessibility works currently makes it difficult to use on the fly vs paper", and a screen for players. Review: project doc `audit/2026-12-18-encounter-tracker-review.md`.

- **Run mode** (`run-tracker.tsx`, logic in `src/lib/encounters/tracker.ts`): shown while the encounter's status is `active`. Draft, review and awarded encounters keep the setup cards. Compact rows, a panel per combatant (HP adjustment pad, Apply to others too, Conditions choices over the same free-text field, Actions & notes, Edit combatant with every field), Undo (30 steps, this visit only), Skip defeated enemies on Next turn (`skipDefeated`, optional, off; allies at 0 HP keep their turn).
- **Automatic save:** while active, a quiet save runs 3 s after the last change with the usual revision check, without locking the form. A failure stops it and says so; Save encounter starts it again.
- **Setup:** Import party members to encounter (was "Add the party" until 2026-12-18), Enter initiative, Roll enemy initiative (Virtual Mode only), Duplicate combatant.
- **Sheet HP:** a combatant whose ID is a party character's purse ID is that character. Damage and Heal call the character sheet's own save (`sheets/detail` then `sheets/save`, temporary HP first, one at a time) and the tracker follows the sheet. Nothing else writes a sheet.
- **Player view** (`src/lib/quire/encounter-view.ts`, `player-encounter.tsx`, route `/encounter`): the tracker shares a small record in `journal.encounterView` through the `encounter-view` command while the encounter is active in a live room where this device is the DM. Combatants ticked Hide from players are left out before sending. The server's player projection (`projectEncounterView`, called from `projectRecord`) removes every HP except the seat's own characters', and enemies' unless the DM chose Rough state or HP numbers (`playerView.enemies`). Names of listed combatants, the round and the active combatant are shared; encounter name, notes, AC, conditions and loot never are.
- **Initiative call:** `encounter-initiative-call` (DM) opens or closes it; `encounter-initiative` lets a seat set a total for a character it controls while it is open. Totals fill the tracker; a player's copy holds only their own.
- **Compatibility:** all new encounter fields are optional; older apps drop them on save. `journal.encounterView` sits outside the strict room schemas like quests (no protocol bump; `preserveJournalMetadata` keeps it).

### Development rules

- A new field shared with players goes through `encounterViewCommands` (strict) and `projectEncounterView`; add it to `encounter-view-room.test.ts` first. Never send HP, notes or hidden combatants another way.
- Player projections may run twice; keep `projectEncounterView` idempotent.
- Audits: `run-tracker-browser-audit.mjs` (device), `player-encounter-browser-audit.mjs` (live room, DM and player).

## Quick encounter, index search on the tracker, Remove in plain sight (2026-12-18)

Owner, after trying the tracker on his phone: "The X to delete an enemy is not working", "a quick start mode that does not save it, but allows you to start an encounter on the fly", and "I don't see any integration with open5e or the index".

- **Enemy mark:** `SIDE_MARK` (`tracker.ts`): ◆ ally, ▲ enemy. It was ✕, which read as a delete button at the start of a row.
- **Remove combatant** is beside Set active on a setup card and beside Edit combatant in run mode (Undo restores it). It is no longer inside Stats, notes & source.
- **Quick encounter:** creates an encounter with `quick: true` (optional field) and starts it in the same tap. It is stored like any encounter while it runs, so automatic saving, reloads and the player view work; End and discard deletes it through the usual delete request after a confirmation; Keep as a saved encounter clears the flag.
- **Start encounter** saves unsaved changes first.
- **Add enemies from the index** on the Battle tracker uses the same index request as Builder & generator (the bundled SRD creature list) and `addCreature`, which numbers repeats.


## Phone ease of use on the setup screen (2026-12-18)

Owner, 06:06 ET: keep the live Encounters screen, improve the controls. Below 1024 px only; a computer is unchanged.

- An opened encounter scrolls into view once (the saved list no longer has to be scrolled past).
- **Save in & import** folds Save in, Import and their note while an encounter is open.
- **More actions** folds Reload, Export draft, Duplicate, Back to draft and Delete encounter. Save encounter, Start encounter, Conclude and the award actions stay in view.
- Setup combatants are one-line rows (side mark, initiative, name, HP, AC); a tap opens one, and a new combatant opens itself. The active combatant stays open. This also fixes the first tap on a closed card doing nothing.
- The four tabs are a 2 x 2 grid with 44 px targets.
- Nothing is removed; every control is at most one tap further than before.

## Current turn screen (2026-12-18)

From the owner's hand-drawn design document (06:20 ET) and his answers: "Have a preset mode for Pathfinder and 5e. It should also have "Custom" which runs my system. There are 4 total actions with 1 dedicated movement action. Players can move up to their movement speed for as many action points they have available. They can also attack multiple times (3 maximum per turn) with a multi attack penalty (-0/-5/-10) for every extra attack feature, it removes the following penalty in order."; "Both, with a switch"; "Roll to hit and damage"; "DM only but players can see the screen if it's their turn, just can't interact with it."

- **Where:** `run-tracker.tsx` has a switch (tabs Current turn / Turn order; `lootsplit.encounter.run-view` on the device; a phone defaults to Current turn, a computer to Turn order). `turn-screen.tsx` is the screen; `src/lib/encounters/turn.ts` the rules, pure and tested (`turn.test.ts`).
- **Stored:** optional `turnRules` and `turn {spent, attacks}` on the encounter body, optional `extraAttacks` (0 to 2) on a combatant. `turn` is cleared by End turn, Next turn, Previous turn and Set active. Older clients drop the fields on save.
- **Rules:** 5e: Action, Bonus action, Movement, Reaction; the first attack uses the Action and later attacks are part of it; no penalty. Pathfinder: three actions and a reaction; one action per attack, move or item; -0, -5, -10; a critical hit at 10 over the AC. Custom: Movement plus three actions; movement uses the Movement point first, then any free action; attacks never use the Movement point; three attacks at -0, -5, -10; one extra attack feature gives -0, -0, -10 and two give no penalty.
- **A tool, not a game:** nothing is refused. A use past the rules is counted and noted ("Custom allows 3"); every point is a button the DM can flip; the HP pad takes any number; Undo reverses any step, sheet HP included.
- **Readings taken where the owner's words left room** (told to the owner): 5e as the default; the literal reading of "removes the following penalty in order"; a natural 20 is a critical hit under Custom (dice rolled twice) and a natural 1 misses; Items lists and counts, and never changes inventory (inventory moves only through the authoritative commands).
- **Data:** a party character's scores, speed and attacks come from the sheet, items from holdings; an SRD creature's scores and speed from the bundle (`creatureStats`, new fields `ability_scores` and `speed` in `creatures-srd-*.json`); attacks from the notes text (`attacksFromText`, SRD 5.1 and 5.2 wording); a pasted stat block's scores from the notes.
- **Players:** `encounter-view` may carry `turn {rules, spent, attacks}` and each entry's `initiative`. `projectEncounterView` keeps `turn` only for a seat whose own character has the turn, and an initiative only for the seat's own characters. The player's screen shows it read-only; scores and AC are the player's own sheet.
- **Audits:** `scripts/turn-screen-browser-audit.mjs`. Older encounter audits get the Turn order view from `classicUiUnlessChosen`; an audit of the default sets `lootsplit.audit.run-view-default`.
- **Computer arrangement** (owner, 09:05 ET: "create a version of this for desktop to better utilize the format"): `TurnScreen` takes `wide` (the workspace's `useDesktop`). Two columns: opponents, the turn order as a rail (a click aims the HP pad at anyone; with an attack chosen, a click on an opponent attacks) and the HP pad with this turn's list; then the current turn with Actions and Items both open (no Actions / Items buttons). A computer still opens on Turn order unless the DM switched (remembered). Also fixed: "More actions" showed on a computer after #563; it is a phone-only button.
- **Sides** (owner, 09:27 ET: "change creatures in the encounter list from allied, neutral, or enemies before and during combat encounters"): `sideOf`, `setSide`, `sideFields` in `tracker.ts`; `SideSwitch` (three buttons) on the setup card, the run panel and beside the HP pad on the current turn screen. **Neutral is an optional `neutral: true` beside `side`, stored with `side: "ally"`**, not a third enum value: an app that does not know it (Android 1.21.2) still opens the encounter, shows the creature as an ally and drops the flag on save. Neutral: no enemy XP (`encounter-xp.ts` counts `side === "enemy"`), rolled by Roll enemy initiative, never skipped as a defeated enemy, shown to players by name only (the shared entry carries `neutral`). On the current turn screen the tiles are everyone not on the active creature's side.
- **Adding during an encounter** (same message: "add creatures to combat during encounters"): Add combatant, Add enemies from the index and Add the party already worked while running; now a blank newcomer (Add combatant) is picked out: `RunTracker` switches to Turn order with Edit combatant open. Ones from the index or the party are complete and just join.
- **Character sheet details** (owner, 13:54 ET: "Actions, spells, attacks, and all character information should be improved from the character sheets in Lootsplitter"): `sheetDetails` in `turn.ts` (summary, saves, proficiency, passive Perception, spell attack and DC, spells, resources, features, attack notes), shown on the current turn display and under Actions. Cast uses a slot of the spell's own level through the same sheet save as slots (no automatic higher slot; the DM uses Spell slots for that); a resource Use / Give back writes `resources[].current`. Both go through `sheetSlot` and the Undo history (`SheetSlot.resource`). Virtual Mode rolls a spell's dice formula into the HP pad; it is never applied by itself, since the sheet does not say whether a spell needs an attack roll or a save.
- **Import party members to encounter** (same message; the owner's wording, replacing the "Add the party" button): a chooser with a tick box per present party member; Import adds the chosen ones with HP, AC, initiative bonus (Dexterity modifier plus the sheet's bonus) and conditions. Works before and during an encounter.
- **Spell slots** (owner, 09:00 ET: "Rig up spell slots as well"): under Actions. A party character's are the sheet's `slots` (used and given back through `sheets/save` in the same queue as HP; Undo reverses it); anyone else's are optional `slots` on the combatant, read from the notes until first changed (`slotsFromText`: "1st level (4 slots)", "(2 5th-level slots)"). Use counts one action point (reading taken; the DM can flip the point); Give back does not. A player sees their own slots on their read-only turn, from their own sheet; nothing about slots is shared.
- **Not built:** distance or range (the DM presses Movement, as the design says); choosing which spell is cast; reading a character's extra attack features from the sheet; writing these rolls to Roll history.

## Pen and paper only (2026-12-18, 22:02 ET)

Owner: "Turn off virtual mode for the encounter system for now. It is not ready for use. For future development treat this feature as a pen and paper DM encounter manager only. The system should be designed around tracking combat in a way that makes things easier for the DM to manage and input data."

- `ENCOUNTER_VIRTUAL_MODE = false` (`src/lib/encounters/turn.ts`). While false: the current turn screen never rolls an attack or a spell (it shows the bonus and dice and the DM types the damage); Roll enemy initiative is not shown; a player's initiative request has no Roll button. The person's roll mode elsewhere in the app is untouched.
- Kept behind the switch, with their unit tests: `resolveAttack`, `rollEnemyInitiative`, the spell roll into the HP pad.
- Not changed: the encounter's loot tables and Roll history tab, which have their own roll mode choice and are not combat. The owner was asked whether those should be pen and paper only as well.
- Direction for new work: easier tracking and input for the DM. No automation of dice or outcomes.

## Loot tables: die, saved tables, regional tables (2026-12-18/19)

Owner (23:29 ET): "Loot tables can remain the same. Work on improving them." and, from the question card: "Saved, reusable tables", "Make the loot tables regional based on campaign data and pull items from the index and open5e. Develop a logic system to use appropriate items.", "No, one result per table", "Pick a die (d6, d20, d100)". The loot tables keep their own roll mode (app-rolled or physical); `ENCOUNTER_VIRTUAL_MODE` does not touch them.

- **Die** (`tableSchema.die`, optional: 4, 6, 8, 10, 12, 20, 100): each result takes `weight` numbers in order from 1. `tableRanges`, `tableCover`, `fitToDie` in `src/lib/encounters/loot-tables.ts`. `rollLootTable` refuses a table whose results do not cover its named die. Absent: the total of the weights is the die, as before; an older client drops the field and rolls by weight with the same chances.
- **Saved tables:** the campaign's shelf is an ordinary draft encounter named "Saved loot tables" with `tableLibrary: true` (`useSavedTables` in `loot-table-tools.tsx`). Chosen over a new table or a journal key because it needs no migration, no command, no player projection and works on a device, online and in older apps (which see a draft with that name). Up to 20 tables. It is found by name and flag, so renaming it starts a new shelf.
- **Regional loot table** (`buildRegionalTable`, pure and tested; no AI, nothing fetched): candidates are the catalog's items with Use in generators and, optionally, the bundled SRD items and magic items (5.1). Score: +1 in the catalog, +3 stocked by a shop in the place's top-level region (else +1 if its category is stocked there), +2 fits the kind of country (words in the place's and its parents' names and descriptions; the enemies' SRD environments only when the places say nothing), +2 fits the enemies' creature type; x0.15 for made goods when no enemy carries any (beasts, oozes, plants…), x0.1 for vehicles and mounts. Tier from the highest enemy challenge (0–4, 5–10, 11–16, 17+) sets each rarity's share of the die (`TIER_SHARES`); a rarity with no items passes its share down. Results are drawn by score without repeats, then the die's numbers are spread by share and score. The builder shows each result's reasons; they are not stored.
- **SRD rarity to the catalog's four:** mundane gear common; Common and Uncommon magic items uncommon; Rare rare; Very Rare, Legendary and Artifact magic.
- **Audit:** `scripts/loot-tables-browser-audit.mjs` (governance). Unit tests: `loot-tables.test.ts`, `scripts/loot-table-roll.test.mjs`.
- **Not built:** coins or "nothing" as a result, several items in one result, more than one draw per table (owner: one result per table), terrain as a field on a place (the logic reads the description).

## The simple tracker (2026-12-21)

Owner, 23:27 ET, after running a real game: "The navigation is way too complicated. The page required a reload and I lost the turn order mid combat. The import creature/ combatant function from open5e doesn't show ability scores or modifiers." and "Instead of the creature based sequential control we have been using, let's keep it simple and once the initiative is set and deployed, the DM should be able to freely select creatures/ players in the list and edit them, then advance the turn to keep track. You should also add the ability to set conditions and turn based damage such as "1d6 burning for 2 turns". For that example, in pen and paper mode I would set it and then a pop up box would appear at the start of the next round when the DM clicks on that subject."

- **Retired by that instruction:** the Current turn screen and its switch (`turn-screen.tsx` is deleted): opponent tiles, action points, the 5e / Pathfinder / Custom rules picker, extra attack features, attack targeting, Cast, Items, the computer arrangement, and the player's read-only turn display. The optional fields `turnRules`, `turn`, `extraAttacks` stay in the schema so older saves load; nothing writes them, and `encounter-view` no longer sends `turn`. `src/lib/encounters/turn.ts` keeps what is still used (attack and slot parsing, `sheetDetails`) and the unused rules functions with their tests.
- **One list:** `run-tracker.tsx`. Any row can be opened at any time; Next turn and Prev only move `activeId` and the round. The panel: ability scores, Side, HP adjustment, Apply to others too, Conditions, Lasting effect, a reference fold (`combatant-reference.tsx`: attacks, spell slots with Use / Give back, and for a party character the sheet's saves, spells, resources and features), Actions & notes, Edit combatant, Remove combatant.
- **Focused screen:** while `status === "active"` the editor has `is-running` and, unless Encounter tools is open, `tools-closed`: CSS hides the header panel, the library bar, the saved list and everything in the Battle tracker panel except the strip, the tracker, the quick-encounter bar and Conclude & review loot. Nothing is removed. The choice is remembered (`lootsplit.encounter.run-tools`); audits written for the full screen get it open through `classicUiUnlessChosen`.
- **Lasting effects:** optional `effects [{id, name, dice?, rounds?, due?}]` on a combatant (twelve at most). `parseEffect` reads "1d6 burning for 2 turns"; `advanceTurn` marks every effect due when the round goes up (`effectsDue`); picking a combatant with a due effect opens the pop-up; `resolveEffect` takes a round off and removes the effect after its last. The DM types the damage (pen and paper); a party character's goes to the sheet like any other damage. Nothing about effects is shared with players.
- **Ability scores:** optional `scores` on a combatant. `creatureRows` copies them from the index (bundled and live; `ability_scores` added to the live field list); the editor has six fields; older combatants fall back to the bundle by `sourceKey`, then to a stat block in the notes.
- **Never lose a running tracker:** autosave after 1.5 s; a failure retries with a growing wait up to 30 s and never stops; a refusal because the row moved on is repeated on the row as it stands (this device is running the fight; last writer wins while active); while unsaved the draft is written to `lootsplit.encounter.unsaved.<id>` on the device and put back when the encounter is opened again within a day (`readUnsaved`), then saved. The turn bar shows Saved / Saving… / Not saved yet / Not saved, trying again.
- **Why the turn order was lost (most likely):** a single failed save used to stop automatic saving for the rest of the visit, with its message at the top of the page out of sight on a phone; everything after it was unsaved when the page reloaded. The owner has not yet said what made the reload necessary.
- **Audit:** `scripts/simple-tracker-browser-audit.mjs` replaces `turn-screen-browser-audit.mjs`. Backup of main before this: `backup/2026-12-21-before-simple-tracker`.

### Set-up box for a lasting effect (2026-12-22)

Owner, 00:44 ET, on the first build's typed field: "Change the set up of the initial prompt to have all the conditions loaded in with word blocks that can be selected. Then have a bar that can be dragged from left to right to set the turn number up to 20 turns. Underneath that have word blocks that show all die types "1d4, 1d6, 1d8 ect." Underneath that should be a blank box to type in the modifier. Underneath the modifier box should be a confirm box and an X box next to that to cancel."

- "Add lasting effect" opens a dialog in that order: `CONDITION_CHOICES` as blocks (several may be picked), a range input 1 to 20 (`EFFECT_MAX_TURNS`), `EFFECT_DICE` as blocks (one or none), Modifier, a one-line summary, Confirm and ✕. `buildEffect` makes the effect: the name is the picked conditions, or "Damage" when only an amount was given; a modifier with no die is a fixed amount.
- The typed field is gone; `parseEffect` stays for its tests and any later use. Effects are counted in "turns" in every label (the owner's word); the stored field is still `rounds`, and an effect still comes due once at the start of each round.
- Not in the box: effects with no end ("until removed" still shows for any made before), more than one die (2d6), and names outside the condition list such as Burning. Asked of the owner.

### Damage types, colours and the number of dice (2026-12-22, 01:02 to 01:05 ET)

Owner, on the first set-up box:
- "Separate word blocks by damage and condition type by color code. Refer to DND 5e for rules governing what constituents a condition or damage. If it's both, allow for the die to be selected, otherwise if it's a condition that does not cause damage, once selected grey out the damage and modifier selections."
- "Yes, change all the die word blocks to reflect their die count instead. "D6 instead of 1d6". When selecting a die, another pop up should have a blank box that you input the number of that die. Once configured the UI should change to reflect whatever number that ends up being."

Built:
- `EFFECT_DAMAGE_TYPES`: the thirteen damage types of 5e (SRD 5.1). Shown as their own group of blocks above the conditions, in the theme's `--color-negative`; conditions in `--color-lead`; a two-dot key names the colours. The condition group is still `CONDITION_CHOICES` (the fifteen 5e conditions and the app's Concentration).
- `effectTakesDice`: the dice and Modifier are open with a damage type picked (alone or with a condition) or with nothing picked yet, and greyed out and left out of the effect for a condition on its own. What was set comes back if a damage type is added.
- `EFFECT_DICE` is d4 to d100. Picking one opens a second pop-up, "Number of d6", with a blank box (blank is 1, at most 99: `effectDiceCount`), Confirm and ✕; the block then reads "2d6". Pressing a picked die clears it.
- The name of an effect is its damage types, then its conditions ("Poison, Poisoned"); "Damage" when only an amount was given.
- One kind of die per effect; the damage itself is still rolled at the table and typed in.

### An enemy opens with its attacks and features (2026-12-22)

Owner, on the proposals canvas (02:44 and 02:49 ET): "The enemy information should be expandable to also show their attacks and features." and "Make sure that imported statblocks and creatures from the index/ open5e (implements and features already in Lootsplitter) are fully compatible with this".

- `referenceFromText(notes, traitNames?)` in `turn.ts` reads a combatant's notes into attacks (anything with a bonus to hit, with reach or range), other actions and features. All three sources end up as notes:
  - the enemy index and Open5e (`creatureRows`): one "Name: description" paragraph per trait, then per action. The notes do not say which is which, so `creatureStats` now also carries each bundled creature's trait names and the tracker passes them in (`sourceKey` lookup). A unit test reads all 325 bundled creatures: nothing lost, traits are exactly the features.
  - a pasted or imported stat block (`parseStatblock` keeps the printed text): heading lines are skipped, entries are "Name. Description", sections "Actions", "Bonus Actions", "Reactions", "Legendary Actions" are honoured and noted on the entry; SRD 5.1 and 5.2 attack wording both read.
  - with neither headings nor trait names, everything before the first attack or Multiattack is a feature.
- The fold (`CombatantReference`) is named "Attacks & features" when a creature has actions or features and is open when its row opens; a party character's stays "Character sheet", folded. Reading only, per the pen and paper decision.
- Not shown: senses and passive Perception (the index rows do not carry them).

### The Encounters screen as drawn (2026-12-22): proposals 1 to 5 and 7

Owner: "Draft me some proposals. Take inspiration from DND tools, websites, and video games." (02:11 ET); "I like that a lot" (02:44); "Perfect" (02:49); on the first build of 7, "It doesn't actually look like the proposal 7" (03:20); "You may go ahead with 1 through 6" (03:21). Drawings: https://claude.ai/artifact/UpRi66oUSD3whJNNrG4YEz; write-up `claude/encounter-ui-proposals-2026-12-22.md` (project doc). Backup branch `backup/2026-12-22-before-encounter-proposals`.

How the drawings fit together in `run-tracker.tsx` (nothing new is stored; the pure parts are in `tracker.ts` with tests):
- **A row is a line (`.run-line`) of up to three buttons:** the combatant (`.run-row`, opens the panel), its HP (`.run-hp`, opens the number pad) and, for a creature with scores or anything written, an arrow (`.run-chevron`, opens it in place).
- **1, coming turns** (`comingTurns`): a sticky strip from whoever is up, round the order, with a "Round N" mark where the next round begins; a chip opens that combatant.
- **2, number pad** (`.hp-pad`): keys, Clear, ⌫, Apply to others too, Damage, Heal; a keyboard types into it. The panel's typed HP adjustment stays as well.
- **3, combatant panel**: parts HP / Conditions / Attacks & features (Character sheet for a party character); a sheet from the bottom on phones (fixed above the turn bar, at most 46vh, the picked row is scrolled above it), beside the list from 1024 px. Set active, Edit combatant, Remove combatant in every part.
- **4, enemy groups** (`orderBlocks`): creatures that are not party characters, adjacent in the order, with the same name (numbers aside), side and initiative. Folded by default; each member keeps its own turn; "Apply to all N" opens the pad for the first still up with the others ticked; a group's "Add lasting effect" puts the effect on each still up.
- **5, status at a glance**: condition badges (gold), effect badges (`effectBadge`: red for damage, turns left), Bloodied (`isBloodied`, a label only, per "a tool, not a game"), ungrouped creatures at 0 HP under "Defeated" (display only; turns unchanged), "Due this round".
- **7, creature opened in place** (`CreatureInfo`): about line, scores in one row, Attacks rows (name and reach left, to hit and damage right), Actions, Features, then Damage / Heal (the pad) / Add lasting effect (the set-up box).

For audits: a row's HP is `.run-line .run-hp`, not inside `.run-row`; conditions and effects on a row are one `.run-badge` each; the panel's parts are tabs; on a phone close the panel (its ✕, "Close") before pressing something lower on the page; same-named creatures on one initiative are folded (`.run-group-head`).

### Reference lookup tab (2026-12-22)

Owner, 02:53 ET: "When the open5e improvement is done in the other chat, implement a side scrolling expandable tab in the encounters page on Lootsplitter that allows the DM to look up anything on open5e for reference. For the players include everything but hide data relative to that current combat to block metagaming. For example if a goblin is currently in the encounter, block the goblin from being searchable."

- One component on both screens (`EncounterLookup`), mounted by the routes `/encounters` (DM seat) and `/encounter` (player seats).
- The player rule (`lookup-block.ts`): a creature result is left out when its name equals a combatant's name without the tracker's number ("Goblin 2" is Goblin), or the name of the index creature the combatant was added as (`sourceKey`), in either rules edition. Party characters are skipped. Other sections are never held back. "Goblin Boss" is a different creature and stays.
- Shared campaigns: the player's search goes to `searchEncounterLookup`; `encounterLookupScope` reads the room's running encounters (one indexed read, at most 5 rows) and only the filtered results leave the server. Hidden combatants are held back too, and their names are never sent. An unreadable encounter holds back every creature.
- Device campaigns: the same rule on the device (`activeLocalCombatants`); the data is on that device anyway.
- Player reference lookup (Library tools) still governs whether players may look things up at all and which sections; only its "paused while an encounter is active" part is not applied here, because this look-up answers without the fight. The Library and Catalog searches keep the pause.
- The bundled reference is public SRD text that every device already holds, so the block is about what the app shows, not secrecy of the rules text; what it protects is which creatures are in the fight.

### Proposal 6: the start screen (2026-12-22)

Owner: "You may go ahead with 1 through 6" (03:21 ET); the canvas note for 6 said it moves the three other tabs under Encounter tools and needed his yes.

- With no encounter opened, `EncounterWorkspace` shows `.encounter-start`: one card per running encounter of the chosen campaign (Open the Battle tracker sets `lootsplit.encounter.run-tools` to closed and opens it; Encounter tools sets it to open), then Quick encounter and New encounter. Saved encounters follows (`.encounter-layout.is-start`); a draft row has Start encounter (`startSaved`: detail, then `encounters/start` on that revision), named plainly with `aria-describedby` to its row so a row is still found by its name. "Set the scene" shows only when nothing is saved for that campaign.
- Inside an opened encounter the toolbar has "Back to saved encounters" (asks about unsaved changes like every other way out), then New encounter and Quick encounter as before.
- Reading taken on the tabs: Builder & generator, Loot & rewards and Roll history were never on the start screen; they are the tabs of an opened encounter, and since 2026-12-21 they sit under Encounter tools while it runs. A draft being prepared keeps them in view, because Builder & generator is how it is filled. Nothing moved out of reach.
- A running tracker no longer opens a combatant by itself when it appears (`selected` starts empty), so the phone panel does not cover the screen after a reload.
- Still true: with exactly one running encounter or loot review, Encounters opens it instead of the list (design D1).
- Audits: `encounter-start-browser-audit.mjs` (`dev-encounter-start`, governance group). An audit that waited for "Set the scene" as the sign of the list now waits for `.encounter-layout.is-start`.
