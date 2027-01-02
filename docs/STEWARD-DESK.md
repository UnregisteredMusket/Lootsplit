# Steward's Desk: the new desktop layout

Concept A of the owner's desktop design review (2027-01-02: "Compare your findings with this report and then build "concept A""). The owner's decision and its limits are in `AGENTS.project.md`; the comparison of the review with our own desktop analysis is the project doc `audit/2027-01-02-desktop-report-comparison.md`; the live status of the work is the project doc `claude/CLAIM-compass-chat-desktop-concept-a.md`.

## The rule

- **A switch, off by default, per device.** Settings & Management › quick settings › Steward's Desk layout (`stewardDesk` in the device prefs). The classic layout is what everyone gets until the owner says to change the default; it then stays as the other choice.
- **Wide screens only.** The frame shows at 1024 px and wider (`useDesktop()`), where the classic sidebar is. A narrower screen never gets it, whatever the setting says: a phone keeps the compass, and a computer's window narrower than 1024 px keeps the classic tab bar. (A tablet in landscape at 1024 px or more already has the classic sidebar, and can tick the switch like a computer.)
- **One place decides.** `deskFrame(prefs, wide)` in `src/lib/quire/desk-frame.ts`. Nothing else reads `stewardDesk` (`desk-frame-guard.test.ts`).
- **It cannot restyle the classic layout.** Every rule in `src/components/steward/steward.css` starts with `.steward-frame`, the class the shell adds in that frame alone; `src/styles.css` holds no Steward's Desk rule (same guard test).
- **It hides nothing.** Every link of the classic sidebar has one row in the rail's groups (`desk-frame.test.ts` compares the two for both roles). Quests, which the classic sidebar listed twice, keeps its main row only.
- **The app's themes and names stay.** No new theme. Screens keep their current names; the concept's "Settings & help" is Settings & Management. New words: "Steward's Desk layout", the group name "Trade" and the rail's "Play" label.

## The frame (stage 2)

Starting sizes are the concept's, in CSS pixels: a 230 px rail and a 72 px top bar.

- **Rail** (`src/components/steward/steward-rail.tsx`): the mark; Campaign with the campaign switcher and the seat's role; Play with the seven main screens one to a row (the shell's own `navItems`, so badges and split-view marks are the same); four groups, World, Trade, Records and Table (`stewardGroups(dm)`), each opening in place, remembered on the device (`lootsplit.steward.groups.v1`), the group of the open screen always open; then Settings & Management, My account and Website & downloads.
- **One highlighted row.** `stewardCurrent` picks the group row that is the open screen, by the closest address (Ships is Property Management at `#ships`; Places is Market settings at `#market-locations`). It takes the highlight from the main screen that shares its page. The router is told to mark those links only on their whole address, so there is one current page for a screen reader too.
- **Top bar**: room status, the session chip, Search as a button in words (`CommandPaletteButton words`), Open beside and the layout toggle, Tabs & windows, Messages, the role chip. The campaign switcher and the settings gear are in the rail, so they are not repeated here.
- **Split view**: the narrow rail (76 px) as in the classic layout's design, so both panes get the same width. The narrow rail has no room for the campaign or settings, so the top bar shows both while Split view is on.
- **Short windows**: row heights follow the window's height, and the seven main screens stay put. At 1280 × 720 the four groups show under them without scrolling; an open group scrolls the groups, never the main screens or the page.

Checked by `scripts/steward-desk-browser-audit.mjs` (`npm run verify:focus -- steward-desk`): the default, the switch, the sizes, every classic link, the highlighted row, Search, the campaign and settings dialogs, 1280 × 720 and 1024 × 768, Split view, a player's rail, and a phone.

## Stages

| Stage | What | Status |
| --- | --- | --- |
| 1 | The review's nine P1 cases and S03 (behaviour, every layout) | Done, #634 |
| 2 | The frame behind the switch | This document |
| 3 | Market on a computer: search and shops first, the chosen shop beside the list (D01, F01, P03, T03) | Not started |
| 4 | The DM Desk's first screen and Player Home (D02, P01, P02, C02) | Not started |
| 5 | The Battle tracker's HP panel, Review Inbox beside its list, the remaining P2 and P3 cases by screen | Not started |
| 6 | Checks at 1024 to 2560 px, both roles, Split view; then the owner's word to make it the default | Not started |

## Known gaps in stage 2

- A full page load draws the classic sidebar first and switches after the device's settings are read (the server cannot know the setting). It is a short flash for someone who ticked the switch.
- Page content is unchanged: screens keep their current widths and layouts inside the new frame. The concept's list-and-detail pages come in stages 3 to 5.
- The owner-only Table camera has no row (its gate belongs to the table chat's work on the Player display).
- The Split view rail stays 240 px wide in the classic layout (our analysis, F1); this frame narrows it as designed. Changing the classic layout waits for the owner's word.
