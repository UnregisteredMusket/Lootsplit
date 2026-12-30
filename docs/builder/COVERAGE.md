# Character builder review (2026-12-28): coverage tracker

The owner's review package is `Lootsplitter_Builder_Requirements.md` (88 requirements: 74 P0 and
14 P1; 60 class fixtures; 12 integration cases), an analysis, a prototype and a brief. The brief
asks for a coverage tracker that keeps what was built apart from what was checked. This is it.

- Branch `feature/builder-rules-corrections`, built on main `02d150ef`. Two parts of the builder
  went to main by themselves on the owner's word and are live: the initiative fix (#617,
  2026-12-28) and his list of 2026-12-29 (#620: personal details on Review, lists that stop at
  their number, cantrips apart from spells, the kobold emblem on the PDF sheet). Main `d744fef3`
  (2026-12-29, which also has #621's item look-up) is merged into the branch; section 3 says how
  the two were fitted together. The brief said not to merge, deploy or release, and to leave the
  work for the owner's review. **On 2026-12-30 (04:50 ET) the owner said "Yes. Finish
  everything"** to opening this branch's pull request and merging it once its checks pass. This
  file is the record that goes with that pull request; its results below are from this machine,
  and the pull request's own checks are the gate.
- **Verified** means a named automated test or browser audit passes on this tree. **Measured**
  means a number a script took in a browser, outside the suite. **Not verified** means built and
  not checked. **Not run** means the check was not carried out at all.
- Nothing here is a claim about the Player's Handbooks beyond the tables the tests quote. The
  handbooks are not in this workspace; the System Reference Documents 5.1 and 5.2.1 are.
- Everything ran on this machine with made-up data: a disposable development server, test
  accounts on example.com addresses, no production record, no migration, no deploy.

Short names used below: `cb/` is `src/lib/character-builder/`, and a test named `corrections`
is `cb/corrections.test.ts`. The **integrity audit** is
`scripts/character-builder-integrity-browser-audit.mjs` (parts 1 to 11), the **page audit**
`scripts/public-character-builder-browser-audit.mjs`, the **app audit**
`scripts/character-builder-browser-audit.mjs`.

## 1. Where it stands

| What | Result |
|---|---|
| Requirements (88) | Done: 38 (35 P0, 3 P1) · Partial: 39 (32 P0, 7 P1) · Existing, unchanged: 5 (4 P0, 1 P1) · Not built or not run: 6 (3 P0, 3 P1) |
| Class fixtures (60) | 60 pass; 38 failed before the engine work. In 6 one step is the table's, in 1 copying is not modelled, and in 3 the subclass asked for is not in the SRD |
| Integration cases (12) | 12 pass with their evidence. X12 was walked on a device campaign with a second window; a shared room with a player's display was **not run** |
| 480-cell baseline | Quick: 480 of 480. Guided: 480 of 480 (15,172 reminders followed). 0 discrepancies on either path |
| Builder unit tests | 187 of 187 pass (after the merge of 2026-12-29) |
| `npm run verify:quick` | 3,027 tests: 3,023 pass, 0 fail, 4 skipped; typecheck clean; lint 0 errors (123 warnings) |
| Browser audits | integrity, page and app audits pass against the local development server, again after the merge of 2026-12-29 |
| Production builds | `npm run build:cloudflare` and `npm run build:mobile` pass. Worker bundle measured with Wrangler's dry run: source map 58.51 MiB (main: 58.23; the build fails above 59, Cloudflare refuses above 60), script 7.04 MiB gzip of 10 |
| CI | Runs on the pull request opened 2026-12-30 (not run before it: the brief held the branch back). The integrity audit is registered in `verify.yml` |
| Android app | **Not tested.** The mobile web bundle builds; no device or emulator was used |
| People | **No usability study** (T08) |

## 2. Before and after

| | Before (main) | After (this branch) |
|---|---|---|
| Initiative on a built character's sheet | The app showed and rolled Dexterity twice: +6 for a character Review called +3. The builder wrote the whole bonus where the sheet keeps what it adds to Dexterity. Live from 2026-12-24 until #617; not in the review | The sheet holds what is added to Dexterity; the app, the PDF and print agree with Review (live on main since #617). On the branch a 2014 Bard's and Champion's half proficiency is in it too |
| The numbers | Most 2014 casters were saved with Intelligence as their casting ability; the 2014 Cleric lost its improvement at 12 and the Warlock at 16; a Monk's die and speed and a Barbarian's speed were wrong; there was no spellbook; gold bought a crossbow with arrows; 20 arrows cost 20 lots. Of the 60 fixtures 22 passed | Each class casts with its own ability, in every output; whole improvement schedules; class numbers by edition and level; a spellbook apart from the prepared spells; paired ammunition; lots. 60 of 60 pass |
| An unfinished character | A reload returned to step 1 with nothing kept | A draft on the device, reopened at its step; several at once |
| A finished character | One was kept, and Build another removed it; after a reload a save to the account made a second copy | A shelf that never drops one; each keeps its account id and revision |
| A save the account refuses | Unconfirmed in the review: the editor might close holding the old sheet. Not reproduced on main here | The editor stays open on its step with the edit and the reason, beside the buttons; a newer version in the account is never overwritten |
| A PDF typed on after download | Opened as it was saved; the typed changes were lost without a word | The edits are listed and the player chooses which version to open |
| A change of class or rules | Took effect at once, with no list of what it dropped and no Undo | Says first what it clears and keeps; Cancel changes nothing; Undo restores |
| What "legal" means | One claim, with no rule behind a problem | Draft, Rules conflict, Manual review, DM exception, Rules checked, each problem with its rule and a link to the control |
| A reminder | Could open the wrong step (species, class and background all went to Options) | Opens its step and focuses its control, by id |
| The first screen at 390 × 844 | The first choice was 923 px down; two bars were pinned over the page | 400 px down; one strip |
| At 320 px | The page was 368 px wide and scrolled sideways | 320 px |
| A broken rule's line | 2.2 to 1 against its panel in the app, 2.4 to 1 on the website | 5.6 to 1 or better |
| A dialog closed from the keyboard | Focus dropped to the page | Focus returns to the control that opened it |

## 3. Checkpoints, pass by pass

| Pass (the brief's) | What it covered | Commits | State at the checkpoint |
|---|---|---|---|
| 1. The character is right, and stays right | Casting ability, improvement schedules, Monk and Barbarian numbers, the spellbook, ammunition and focus, lots; reminders by id; the hand-edited PDF; the source-aware merge on a level-up; one budget question | `72852f5a`, `afa8c9bb`, `be2f8378` | 480-cell Quick baseline at 0 discrepancies; `verify:quick` 2,872 tests, 0 failing |
| 2. Finding your way | Class-first grouped steps, the phone step menu and single strip, drafts with resume, change plans with Undo, seeded Quick with what was set | `b6c35611`, `8423be6f`, `960b9428`, `bf774828` | The integrity audit written and passing (parts 1 to 8) |
| 3. Saying how far a character was checked | Statuses and findings with rules, DM exceptions, multiclass and feat prerequisites, numbers that explain themselves, the rules profile, the app's approver and refused save, the importer's PDF choice | `b6c35611`, `61b4f809`, `4f4b113b` | Unit tests for every status; the app audit walks the exception |
| 4. The supplied cases and the outputs | The 60 fixtures (red first: 22 of 60) and the engine work they asked for, X01 to X12, the outputs compared, the guided path, sizes, zoom, touch, contrast, keyboard, this file | `3e3020a0`, `d646b110`, `e5862ce6`, `526c5934`, `6790efb5`, `c6966f5a`, `154ec147`, `082d197e`, `16f64fa9`, `165506b0`, `b1af4e22`, `7fafb12f` and the commits holding this file | As section 1 |

`7dd72434` merges main (#616, the copy concept) into the branch: this branch's behaviour with the
copy concept's wording. `e2d84073` merges main again after #617.

`3b409d19` merges main `d744fef3` (2026-12-29): #620, the owner's list from the live builder
("The builder doesn't allow the user to fill out alignment, ideals, bonds, player name, flaws, or
personality traits. Backstory and experience can be skipped." · "You can select more than you are
supposed to and in this example I can't easily differentiate between a cantrip and spell." · "the
Lootsplitter specific character sheet should use this logo"), and #621, the public item look-up
(no builder code). Seven files conflicted. How the two were fitted:

- **Spells.** Main's two boxes (cantrips apart, squared and tinted; the levelled spells with
  "N of M chosen") hold this branch's spellbook. A Wizard's levelled box has two headings,
  Spellbook and Prepared spells, each with its own count and its own "Untick one to choose
  another."; a spell's tick writes it in the book and closes when the book is full; its Prepared
  tick closes when the prepared spells are full; a spell that would have to be written into a full
  book can't be prepared from Read more either. Over-full lists from an older build are kept, with
  "N too many: untick N.", and are still findings on Review.
- **Review.** Main's personal details (Player name, Alignment, Personality traits, Ideals, Bonds,
  Flaws) take the place of this branch's one Personality & background box. The owner said
  Backstory can be skipped, so the builder has no free-text box: a quick character's hook shows
  under Story seed, and anything else is written on the sheet. New story seed and New suggestion
  keep the player name and alignment already set (`keepSetDetails`).
- **The saved build.** One `buildSource`: the story is left out of the build (main: it is the
  sheet's own text from then on) and a build too large to keep is refused, never cut (this
  branch). `isSameBuild` leaves the story out of its comparison: with it in, a sheet's build
  never matched the build being edited, and a refused save would have lost the player's step.
- **The rest.** The PDF's form boxes keep only plain characters (main) and the sheet still
  records what it wrote for a hand-edited PDF (this branch); Help has both sides' sentences; the
  app audit walks the personal details through Create, Edit build and a second edit, then this
  branch's phase 4; the page audit's Wizard part walks the spellbook.

A hand edit to Player, Alignment, Personality traits, Ideals, Bonds, Flaws or Backstory on a PDF
is listed and not applied, as before: those boxes are wrapped to fit, so their lines can't be read
back as the labelled lines they came from.

Beyond the review's six engineering findings, the checks themselves found these, and this pass
fixed them. The first is the one that matters at a table today: **the sheet of every character
the builder has made shows and rolls initiative in the app with its Dexterity modifier counted
twice** (unless that modifier is 0; section 11 says what happens to characters already saved).
That one went to main by itself as #617 on the owner's word and is live.
The others: a multiclass Paladin 5 / Fighter 1 had 3 slots where the Paladin table gives 4 and 2
(the supplied case X05 caught it); the page scrolled sideways at 320 px because licence lines did
not wrap; a broken rule's line was hard to read against its panel (2.2 to 1); a refused save's
reason sat under the pinned buttons in a dialog; and a dialog closed from the keyboard dropped the
focus to the page.

## 4. The 88 requirements

**Done** is built as the requirement asks, for the content the builder carries. **Partial** names
what is missing. **Existing, unchanged** was in the app before and this branch does not touch it.

### Rules profiles and evidence

| Requirement | Built | Checked | Left to do |
|---|---|---|---|
| **R01** · Edition identity (P0) | **Partial.** A build stores one edition, its source switches (third-party books, the campaign's index), the builder rules that last checked it (`calc`, `CALC_VERSION` in `cb/rules.ts`) and, for a Quick character, its seed, content revision and what the player set. Review shows the rules profile. Not stored: a version per source, an errata list, campaign policy. | Verified for what exists: `level-up` (the same seed makes the same character), `outputs` (the reopened file gives the same sheet), `baseline` (seeded). | Store the data manifest's identity in the profile once the data has a refresh process (T02). |
| **R02** · Source resolution (P0) | **Partial.** Choices are stored by the data's own stable keys. Where the bundled Open5e rows disagree with the book, a named correction in code holds the book's rule (`CORE_IMPROVEMENT_LEVELS`, `PALADIN_SPELLS_2014`, `INVOCATION_NEEDS`, `CAPSTONES`, `CORE_MULTICLASS`). The corrections are not shown to the player and there is no general report of data conflicts. | Verified: `corrections` (every core class has its whole improvement schedule), `generator` (2014 Paladins have their SRD spell list), `fixtures`. | List the corrections under "What the builder checks". |
| **R03** · Content inventory (P0) | **Partial.** Section 12 of this file is the inventory: what is bundled, by count, and what is absent. In the builder an option that is not bundled is simply not offered; an option from a third-party book or a campaign's index sends the character to Manual review. There is no per-feature status inside the product. | Partly verified: the counts are the data manifest's; `sources` reads third-party and campaign content. | A generated table per class feature (automated, text only, absent). |
| **R04** · Coverage gates (P0) | **Not built.** A campaign cannot say which books, items or score methods its characters may use. The nearest existing setting is "Allow manual rolls in this campaign". | n/a | Needs the owner's decision: it is a campaign setting kept on the server (a Footprint question). |
| **R05** · Compatibility (P0) | **Done.** Under the 2024 rules a species from an older book has its own ability increases left out, and Review says so; a background with no listed abilities takes its bonuses in any abilities and gives an Origin feat of the player's choice; a feat it already gives is kept (`cb/rules.ts`, `cb/game-ready.ts`, `cb/changes.ts`). The conversion is reported on Review, not stored as a record of its own. | Verified: X03, `guided` (54 characters of other origins), `corrections` (a Half-Elf's chosen increases). | — |
| **R06** · Source permissions (P0) | **Existing, unchanged.** Unchanged: credits and licences (`src/lib/website/resources.ts`, `src/lib/quire/srd/third-party-sources.ts`), each output's rules notice, private PDFs staying on the device. This branch: long licence lines wrap at 320 px; a long character keeps its credits whole. | Verified for the outputs: `printable` (the notice, no publisher trademark), `outputs` (the credits stay), `sources` (third-party books are credited). Permission evidence per pack was not re-audited. | — |
| **R07** · House rules (P0) | **Partial.** A DM's exception stores the finding, the reason, who allowed it and the date. It covers one finding on one character: if the finding changes because something it depends on moved, the exception no longer covers it and the conflict is back. The status reads DM exception, never Rules checked. There are no campaign-wide house rules. | Verified: `corrections` (a DM exception is recorded against its finding, which stays listed), app audit (record, save, reopen, withdraw). | The record lives inside the character; the server does not check who wrote it (section 13). |
| **R08** · Changing editions (P1) | **Done.** Changing the rules shows what is cleared, kept and matched by name before anything changes; Cancel changes nothing; Undo puts the earlier build back whole. The earlier build is held for Undo; it is not saved as a second character. | Verified: `changes` (7 tests), integrity audit part 3. | — |

### Entry and accessible navigation

| Requirement | Built | Checked | Left to do |
|---|---|---|---|
| **U01** · First screen (P0) | **Done.** "How do you want to build?" (Step by step or Quick character), Which rules?, Starting level, Open a character file and Drafts on this device are on the first screen. | Verified: integrity audit parts 1 and 8, page audit. Measured: the first choice is 400 px down the page at 390 × 844 (it was 923). | — |
| **U02** · Task navigation (P0) | **Done.** A named, grouped list of steps (Origin, Options); Spells appears for a caster; the step count, the current step and what is left in each step move together; on a phone one "Step n of m" button opens Jump to a step. | Verified: integrity audit parts 4 and 9, app audit at 1280 and 390 px. | — |
| **U03** · Direct repairs (P0) | **Done.** Every reminder and finding carries a step id and a field id (`BuildResult.issues`, `findings`). Following one clears a typed filter, opens the step and puts the focus in the control. | Verified: `corrections` (ids), page audit (species, class, background, name), integrity audit part 4 (on a phone, with a filter typed; the strip does not cover the control). | — |
| **U04** · Mobile layout (P0) | **Done.** No sideways scroll at 320, 390, 768 and 1440 px; one pinned strip where there were two bars; the summary opens from the strip. | Verified: integrity audit part 8. Measured: section 8. | — |
| **U05** · Input access (P0) | **Done.** Every control has a label; focus is visible; status lines are announced (`role="status"`, `role="alert"`); a dialog gives the focus back to the control that opened it (fixed in this pass: it used to drop to the page); a finding's kind is its heading, not its colour; controls are at least 44 px at touch widths. | Verified: integrity audit parts 2, 8 and 9 (44 px on five steps; focus returns from the change dialog, the summary, Jump to a step and Read more). Measured: 26 controls reached by Tab, each with a visible focus mark. **Not verified with a screen reader.** | A pass with TalkBack and VoiceOver by a person. |
| **U06** · Readable choices (P1) | **Partial.** A card shows the name, short tags (hit die, main ability, "spells"; size, speed, darkvision) and one line; the full text is behind Read more, each with its own accessible name. Cards have no resource or cost line. | Measured: 12 of 12 Read more names are distinct. | A cost line per card, if the owner wants one. |
| **U07** · Live summary (P1) | **Partial.** Name, species, class and level, the status, AC, HP, speed, the six scores with modifiers, and "How these numbers are made". A value that is only a default is not marked as provisional. | Verified that the numbers follow the build: `corrections` (numbers explain themselves). Whether the view jumps on a change was not measured. | Mark defaults; measure scroll position across a change. |
| **U08** · Responsive checks (P1) | **Partial.** Checks only. | Measured: 200% zoom at two window sizes, a 100-character name in four scripts at 320, 390 and 1440 px, contrast in the clean and the conflict state (section 8). Reduced motion was not measured (the builder adds no animation of its own). Screen-reader navigation was not exercised. | As U05. |

### Identity, origins and backgrounds

| Requirement | Built | Checked | Left to do |
|---|---|---|---|
| **O01** · Identity (P0) | **Partial.** The builder collects the name (with suggestions) and, since the owner's list of 2026-12-29 (live on main as #620, merged here), Player name, Alignment, Personality traits, Ideals, Bonds and Flaws on Review. They are labelled lines of the sheet's Personality & background text, so the sheet's model did not change; Quick fills the last four and its hook shows under Story seed. Pronouns and appearance have no field; Backstory and Experience have none at the owner's word ("can be skipped"). | Verified: `details`, `rules` and `corrections` (the lines, the sheet, an edit, the saved build), page audit (the file, the PDF's boxes, print) and app audit (Create, Edit build, a second edit). | Pronouns and appearance, if the owner wants them. |
| **O02** · 2014 race (P0) | **Done.** For the SRD 5.1 races: a subrace is required where the book has them; fixed and chosen increases, and a chosen one cannot repeat a fixed one; size, speed, darkvision, languages, traits and trained weapons and tools. Variants outside the SRD (the variant human) are absent. | Verified: `sources`, `corrections` (subraces; Half-Elf), `guided` (other origins). | — |
| **O03** · 2014 background (P0) | **Partial.** SRD 5.1 has one background, the Acolyte: its skills, languages, equipment and feature are applied. A class skill the background already gives is a conflict that asks for another. Custom backgrounds and variants are not built. | Verified: `sources`, `guided`. | Custom backgrounds (two skills, two tools or languages, a feature). |
| **O04** · 2024 species (P0) | **Done.** The 9 species of SRD 5.2.1: traits, lineage choices, size, speed and what arrives at levels 3 and 5. A species gives no ability increases. | Verified: `rules` (species, backgrounds, feats and spells), `guided` (other origins), `generator`. | — |
| **O05** · 2024 background (P0) | **Done.** The background's three abilities; +2 and +1, or +1 to all three; its Origin feat once; its skills, tool and equipment choice. | Verified: `rules`, `changes` (a new background keeps its ability bonuses only when it lists the same abilities), X07. | — |
| **O06** · Older options (P0) | **Done.** As R05. | Verified: X03, `guided`, `corrections`. | — |
| **O07** · Proficiency collisions (P0) | **Partial.** A duplicate class skill is a conflict with a direct fix; Expertise needs the proficiency and is never given twice; Expertise in a tool has its own line. Not built: a stored source for every proficiency, and the 2014 rule that a duplicate may be replaced by any skill (the builder asks for another class skill). | Partly verified: `fixtures` (Rogue and Bard Expertise), `corrections`. | Record the source of each proficiency; offer any skill for a 2014 duplicate. |
| **O08** · Narrative privacy (P1) | **Not built.** There is no preview of who sees what. Personality & background goes to the sheet's description, which follows the app's existing visibility rules (unchanged). | n/a | A preview needs the owner's design. |

### Abilities, defenses and checks

| Requirement | Built | Checked | Left to do |
|---|---|---|---|
| **A01** · Creation methods (P0) | **Partial.** Standard array, point buy, rolled here with the dice kept, or typed in. Base scores are stored apart from the final ones. A campaign's permitted method is not built (R04); typed-in scores go to Manual review. | Verified: `level-up` (scores the builder rolled carry their dice), X01, X02, integrity audit part 9. | With R04. |
| **A02** · Standard array (P0) | **Done.** Each value once; choosing a value another ability holds trades the two. | Verified: integrity audit part 9 (the set stays 15, 14, 13, 12, 10, 8 and only the two traded totals move), `guided`. | — |
| **A03** · Point buy (P0) | **Done.** 27 points for scores from 8 to 15 at the book's costs; an overspend is a conflict that names the points and the step. | Verified: X01; app audit (27 points is Rules checked, 28 is a Rules conflict). | — |
| **A04** · Roll evidence (P0) | **Partial.** Four d6 for each of six scores are kept, lowest first, and the six totals must each be used once. Rolling again replaces the dice, so there is no history of rerolls; typed-in scores are kept apart as Manual review. | Verified: `level-up`. | Keep earlier rolls if the owner wants a reroll history. |
| **A05** · Modifiers and caps (P0) | **Done.** Each score explains its parts; a modifier rounds down, below zero too; the limit is 20, or 24 or 25 with Primal Champion and 25 with Body and Mind. | Verified: X02, `fixtures` (Barbarian 20, Monk 20), `corrections` (numbers explain themselves). | — |
| **A06** · Checks and saves (P0) | **Done.** Proficiency from total level; half proficiency (Jack of All Trades, the 2014 Remarkable Athlete), Expertise, explicit bonuses (Thaumaturge, Magician); saving throws and passive Perception; initiative with Alert and, under the 2014 rules, half proficiency, since initiative is a Dexterity check. The sheet's own initiative value holds what is added to Dexterity (fixed in this pass: it held the whole bonus, and the app counted Dexterity twice). | Verified: `fixtures`, X02, X07, `printable` (saves, skills, passive Perception), `corrections` (initiative is a Dexterity check), `outputs` (initiative: the app's roll, the PDF and print), app audit (the sheet's button reads what Review showed). | — |
| **A07** · HP and Hit Dice (P0) | **Done.** The first class's maximum at level 1; the average or the player's rolls after that; never less than 1 a level; a Constitution change re-counts every level; Hit Dice by class; Draconic Resilience and Dwarven Toughness. | Verified: X09, `corrections` (a level never adds less than 1 hit point), `fixtures`, `rules`. | — |
| **A08** · AC and speed (P0) | **Partial.** The best one of armour, either Unarmored Defense and Draconic Resilience, never added together; a shield; Dexterity limits; Defense; the classes' speed bonuses. Not modelled: encumbrance and size. Armour worn without training, or heavy armour without its Strength, is pointed out as advice; the speed penalty is said, not applied. | Verified for what exists: `fixtures` (14-01, 14-13, 14-16, 14-22 and others), `corrections` (speed; numbers explain themselves), `outputs` (Monk 5). | Encumbrance, if the owner wants it in the builder. |

### Classes, choices and advancement

| Requirement | Built | Checked | Left to do |
|---|---|---|---|
| **C01** · All levels (P0) | **Partial.** Levels 1 to 20 for the 12 classes in both editions; the first class is the starting class; hit points per level; subclass; every choice. Not recorded: the order levels were taken in, XP or milestones (XP is the app's), and swaps as a history. | Verified: `baseline` and `guided` (480 cells each). | Record the order of levels: it also settles C05 and C08. |
| **C02** · Subclass timing (P0) | **Done.** 2014: Cleric, Sorcerer and Warlock at 1, Druid and Wizard at 2, the rest at 3. 2024: always 3. | Verified: `corrections` (the subclass arrives at the class's own level). | — |
| **C03** · Feature dependency (P0) | **Partial.** Automatic features; choices with their counts, each option once; prerequisites that block an option (an invocation's level, pact or cantrip; a feat's); numbers that grow with level; a change that would drop choices says so first. A third-party class's own choices are text only. | Verified: `fixtures` (Warlock, Fighter, Rogue, Bard and others), `generator`. | — |
| **C04** · Improvements and feats (P0) | **Done.** Every core class's schedule; the 2024 Epic Boon level on its own; a feat's readable prerequisites are checked and the rest go to Manual review; a feat that cannot repeat is not offered twice. | Verified: `corrections` (schedules; a generated Cleric 12 and Warlock 16), X07, `rules` (levelling). | — |
| **C05** · Multiclass eligibility (P0) | **Partial.** 13 in the listed abilities of the class left and of the class entered, in both editions; scores that reach it only through a later improvement go to Manual review, because the order of levels is not recorded. Not built: a campaign's multiclass setting, and the reduced training a later class gives (only the first class's armour and weapon training is applied). | Verified: X04, `corrections` (multiclass prerequisites apply to the class left as well as the class entered). | The later class's training; the order of levels (C01). |
| **C06** · Combined features (P0) | **Done.** Extra Attack, Channel Divinity and the unarmoured formulas from two classes do not add up: the larger stands. Pact Magic stays apart from Spellcasting. | Verified: `corrections` (Channel Divinity and Extra Attack from two classes do not add up), `fixtures`. | — |
| **C07** · Level-up review (P0) | **Done.** "What changes" sorts a level-up into what happens by itself, what to choose and what may be swapped (the class's own sentences). Review shows the merged sheet that will be saved, with what is kept from the sheet. Cancel changes nothing. | Verified: `level-up`, `corrections` (five merge tests), `outputs` (after a level-up the merged sheet shows what Review worked out), app audit (Level up to Fighter 4). | — |
| **C08** · Later starts (P1) | **Partial.** Any starting level, by hand or by Quick. Not built: levels in order, and a DM's starting wealth and items by level. | Verified for the levels: `baseline`, `guided`. | With C01. |

### Spells and magical resources

| Requirement | Built | Checked | Left to do |
|---|---|---|---|
| **S01** · Spell identity (P0) | **Partial.** Spells are kept per class; the spellbook apart from the prepared spells; a granted spell carries its source and "always prepared"; ritual and concentration are shown; each casting class has its own ability. Not stored: how a spell was learned, and free uses per source beyond the resources listed. | Verified: `corrections` (the spellbook; a multiclass caster), `fixtures`. | — |
| **S02** · Casting arithmetic (P0) | **Done.** 8 + proficiency + the class's own casting modifier, and the attack bonus likewise, per class on a multiclass sheet. Never the first class's ability or Intelligence by default. | Verified: `corrections` (three tests), `outputs` (Cleric, Ranger and Paladin in every output), `baseline`. | — |
| **S03** · Eligibility (P0) | **Partial.** A class chooses from its own list up to its own spell level; a subclass's expanded list is offered and not granted; Magical Secrets opens other lists for a counted number; the picker says why extra spells appear. A spell that is not offered has no line saying why. | Verified: `fixtures` (Bard, Warlock), X06, `corrections`. | A reason beside a spell that cannot be chosen. |
| **S04** · Spellbook (P0) | **Partial.** The book, the prepared spells and the cantrips are apart; 6 spells and 2 more a level; Signature Spells; rituals marked. On the Spells step each of the three stops at its number (the owner's list of 2026-12-29, fitted to the book in the merge). Spells copied in play are added on the sheet, not in the builder. | Verified: `corrections` (two tests), `fixtures` (14-34, 14-35, 24-23, 24-24), page audit part 4 (six written in, four prepared, each closing; on a phone). | Copying, with its cost, if the owner wants it in the builder. |
| **S05** · Multiclass slots (P0) | **Done.** One spellcasting class uses its own table; two or more share the multiclass table, half casters rounded by the edition's rule; slots do not open higher spell choices. | Verified: X05, X06, `corrections` (spell slots: one spellcasting class uses its own table), `outputs`. | — |
| **S06** · Pact Magic (P0) | **Partial.** Pact slots are apart and come back on a short rest; Mystic Arcanum is chosen per spell level with its own once-a-long-rest line; Eldritch Master. Not modelled: components and focus per casting, and concentration, which are the table's. | Verified: `fixtures` (Warlock), `baseline`. | — |
| **S07** · Nonclass spells (P0) | **Partial.** A spell from a species, feat or subclass stays with its source and takes no prepared choice; choosing one that is already always prepared is pointed out. Two sources granting the same spell are not counted apart. | Verified: `fixtures`, `generator`. | Separate uses per source. |
| **S08** · Play sheet (P1) | **Done.** Every slot level is printed, also where no spell has that level; each class's DC and attack reach the file, the PDF and print. | Verified: `outputs` (a multiclass caster's slots), X06. | — |

### Equipment and the party ledger

| Requirement | Built | Checked | Left to do |
|---|---|---|---|
| **E01** · Starting choices (P0) | **Done.** 2024: the class's options A, B or the gold, and the background's. 2014: the class's listed equipment, one choice per line with "any weapon" asking which, or the average of the class's starting gold. The builder's kit follows the option chosen; what the player bought is kept. | Verified: integrity audit part 10 (the kit, the gold and the kit again), `corrections` (a Wizard who takes the gold still has the class spellbook), `generator`. | — |
| **E02** · Currency (P0) | **Done.** Prices are whole copper; every way of buying asks one question (`affordable`); a shortfall turns the control off with "Not enough gold left"; an overspend is a conflict. | Verified: `corrections` (one question decides whether the gold covers a purchase, to the copper), integrity audit part 10 (spent to exactly zero: the list, the details and the basket stop together and open together). | — |
| **E03** · Pack arithmetic (P0) | **Partial.** Twenty arrows are one 1 gp, 1 lb lot on the sheet, in the file and in the PDF, however the kit words it. Splitting, merging and selling lots belong to a campaign's ledger (unchanged) and were not compared. | Verified as far as the file: `corrections` (twenty arrows are one lot), X08. | Split, merge and sell one lot in a campaign. |
| **E04** · Compatibility (P0) | **Partial.** Bought with gold, a crossbow gets bolts, a bow gets arrows and the focus suits the class; armour and shield training is checked. Not modelled: occupied hands and attunement prerequisites. A player may carry anything. | Verified: `corrections` (12 classes × 2 editions × 6 seeds), `generator`. | — |
| **E05** · Attack rows (P0) | **Partial.** Ability (finesse, a Monk's weapons), proficiency, dice, range and properties; a weapon's mastery only when the class grants it and the player chose it; the Martial Arts die by edition and level. Not modelled: off-hand attacks. | Verified: `corrections` (Monk), `generator` (a Fighter's mastery), `outputs` (Monk 5), `fixtures`. | Off-hand attacks. |
| **E06** · Inventory changes (P0) | **Existing, unchanged.** The sheet's equipment rows are the app's and unchanged. The builder writes the starting rows and, on an edit, keeps every row the player owns or changed. Containers and charges are not the builder's. | Verified for the merge: `corrections` (levelling up keeps what the player owns; a changed Armor Class or attack row is kept and reported). | — |
| **E07** · Transaction boundary (P0) | **Existing, unchanged.** A draft, and a character finished on the free page, are in no campaign: they stay on the device or in the account's own character list. In the app, the DM's seat creating a character puts her starting coins and items into the campaign once, through the app's existing character creation (one transaction on a device, one command in a room); an edit through the builder changes the sheet and nothing she owns. A player's own character reaches a campaign through the import request (one request key, the DM's review). None of these paths is changed by this branch. | Verified on a device campaign: app audit (a character being built is in no campaign record; created, her coins and each item are there once and match Review; a level-up and a repeated save spend nothing and double nothing; a second window on the Party page shows her once). The import request: the existing tests (`scripts/character-play.test.mjs`, `scripts/campaign-governance.test.mjs`). **Not run:** a shared room, and a retry after a lost answer from the server. | The same walk in a shared room with a player's window. |
| **E08** · Starting exceptions (P1) | **Partial.** A DM can allow an overspent starting budget as a recorded exception, with the same control as any conflict. Extra funds or magic items at creation are not in the builder; the DM gives them in the campaign. | Not verified for this conflict in a browser (the control itself is verified on point buy). | — |

### Quick build and validation

| Requirement | Built | Checked | Left to do |
|---|---|---|---|
| **Q01** · Locked inputs (P0) | **Partial.** Quick takes the level and, where the player sets them, the class, species, lineage, background, subclass and kit or gold; the result is a Suggested build that lists what was kept as set. A combination that cannot work is not caught before generating: it comes back as a Draft or a conflict. | Verified: `level-up` (records what was fixed), `generator` (fixed choices are kept), integrity audit part 5. | Check the fixed inputs against each other before generating. |
| **Q02** · Valid generation (P0) | **Done.** Built in dependency order through the same choices the steps ask, judged by the same checker; anything unresolved comes back as a Draft with reminders; a Quick character is Rules checked only by passing every check. | Verified: `generator` (every class, level and edition), `baseline` (480 cells, each Rules checked with no conflict). | — |
| **Q03** · Independent checks (P0) | **Done.** The tests carry their own tables, typed from the class tables the specification cites, not read from the data the builder reads. One check was not independent and missed a defect because of it: the outputs test read the sheet's initiative value the way the builder wrote it. It now reads it through the app's own roll formula. | `baseline`, `guided`, `fixtures`, `corrections`, `outputs`. | Read every sheet number in the outputs test through the app's own formulas, as initiative now is. |
| **Q04** · Result categories (P0) | **Done.** Draft, Rules conflict, Manual review, DM exception and Rules checked, with advice apart and Campaign approved as a separate stamp. Every issue stays listed with what holds the status back. | Verified: `corrections` (the status is Draft, then Rules conflict, then Manual review; every finding carries a rule sentence, a step and a field), app audit. | — |
| **Q05** · Explain and recover (P0) | **Partial.** Each finding gives what is wrong, the rule in a sentence, its step and field and a link there. The legal alternatives are what the step then offers, not a list inside the finding. Everything is checked again whenever a build is opened, edited or imported, since nothing is cached; joining a campaign does not check again on the server. | Verified: `corrections`, page audit, integrity audit. | A server-side check on joining a campaign, with R04. |
| **Q06** · No silent edits (P0) | **Done.** A change of class, species, background or rules says first what it clears and keeps; Cancel changes nothing; Undo restores. | Verified: `changes` (7 tests), integrity audit parts 2 and 3. | — |
| **Q07** · Repeatable rolls (P1) | **Done.** The seed, the content revision and the options are stored. New name and New story seed change only that; New suggestion draws again everything the player did not set. | Verified: `level-up`, `generator` (the same seed makes the same character), integrity audit part 5. | — |
| **Q08** · Quality checks (P1) | **Partial.** Advice never blocks: a chosen spell that is already always prepared, increases the 2024 rules leave out, armour without training. There is no advice yet on a low main ability. | Verified: `corrections` (advice never blocks). | — |

### Table play, forms and resources

| Requirement | Built | Checked | Left to do |
|---|---|---|---|
| **P01** · Resource definitions (P0) | **Partial.** Each resource the builder writes has a name, a maximum that grows with level and when it comes back (short rest, long rest, by hand); the same resource from two classes is one pool. Spending, overuse and rests are the play sheet's (existing). | Verified for the definitions: `fixtures` (maximum and recovery for every class). Spending and rests were not tested here. | Rest tests on the play sheet, outside this branch. |
| **P02** · Live state (P0) | **Done.** An edit through the builder keeps damage, temporary hit points, spent resources, the player's own rows and notes; Review shows hit points as "n of m" when the character is hurt. Death saves, conditions and concentration are the play sheet's and a build does not touch them. | Verified: `corrections` (five merge tests), `outputs` (after a level-up), X09. | — |
| **P03** · Rest logic (P0) | **Existing, unchanged.** The play sheet's rests, unchanged; the builder supplies each resource's maximum and recovery. | Not verified again here. | — |
| **P04** · Companions and forms (P0) | **Not built.** Wild Shape's limits are a line of text. No stat blocks are filtered or attached. | n/a | Needs creature data matched to each feature; the campaign's creature packs could carry it. |
| **P05** · Form transitions (P0) | **Not built.** Nothing. | n/a | After P04. |
| **P06** · Campaign state (P0) | **Partial.** The page tells apart: on this device, saved to the account, changed on this device and not saved, and a newer version in the account. In the app the import request (submitted, pending, approved or refused) is unchanged. | Verified: integrity audit part 7, app audit (a refused save). The request itself: the existing tests only. | — |
| **P07** · Table tools (P1) | **Existing, unchanged.** The app's dice tray, roll log and "Allow manual rolls" setting, unchanged. | Not part of this work. | — |
| **P08** · DM variants (P1) | **Not built.** No optional rule set per campaign reaches the builder; nothing in it claims spell points or another variant. | n/a | With R04. |

### Drafts, files and recovery

| Requirement | Built | Checked | Left to do |
|---|---|---|---|
| **D01** · Anonymous drafts (P0) | **Done.** A versioned draft is saved on the device after each change and reopens at its step with no account; storage that is missing or full is said; a draft can leave as a file. | Verified: `drafts` (6 tests), integrity audit part 1. | — |
| **D02** · Multiple characters (P0) | **Partial.** A shelf of up to 30 characters and 20 drafts that never drops one; each keeps its account id and revision; "Save mine as a new character"; Discard and Remove from this device ask first. A removal cannot be restored. | Verified: `local-characters` (4 tests), `drafts`, integrity audit parts 1 and 7. | A short-lived restore after a removal. |
| **D03** · Save failures (P0) | **Done.** A refused save, no answer, and a newer version in the account each keep the editor open with the edit and say what happened, beside the buttons; nothing is overwritten or duplicated; trying again is safe. | Verified: integrity audit part 7 (the page, against an account answered by the audit: a refusal, no connection, a stale revision), app audit (the app, against a local test account: one save answered 409, then the retry). A 403 takes the same path and was not simulated on its own. | — |
| **D04** · Round trip (P0) | **Done.** The character file carries the sheet and the build (edition, choices, spellbook, coins, resources, notes) and reopens as the same character; a file this version does not understand is refused with a reason; opening a file adds a character and replaces nothing. | Verified: `outputs` (8 tests), X08, `drafts`, integrity audit. | — |
| **D05** · PDF semantics (P0) | **Done.** Each output is named for what it is (character file, PDF sheet, print, blank sheet). A PDF typed on after download lists its edits and asks which version to open; an edit that cannot be read back is listed, never applied or dropped. | Verified: `pdf-edits` (4 tests), integrity audit part 6 (the page), app audit (the app's importer: the edits listed, the saved version first, either version reviewed, nothing imported on closing). | — |
| **D06** · Sheet completeness (P0) | **Partial.** The PDF's usual fields, a third page when the features do not fit, every casting class's numbers and every slot level; a long name in several scripts and the credits come through whole. There are no pages for forms, and an inventory longer than its box was not tested. | Verified: `sheet-pdf` (4 tests), `outputs` (a level 20 caster with a long name), `corrections` (a long character's features are shortened feature by feature and say so). | A long inventory; form pages after P04. |
| **D07** · Edit integrity (P0) | **Done.** Review shows the merged record that is saved; "Kept from your sheet" lists what stays; text that cannot fit is refused with the reason, never cut. | Verified: `corrections` (five tests), `outputs`. | — |
| **D08** · Migration (P1) | **Partial.** A version 1 build is upgraded when it is opened, in memory, and saved only when the player saves; an older Wizard's prepared spells stand in for the book, with one reminder; Review says when an older version of the builder saved the character. No copy is made first and fields with no place are not listed. | Verified: `drafts` (a version 1 build is upgraded), `rules` (old level-1 builds), `pdf-edits` (a PDF from before 2026-12-28). | A repair preview for the old saves in section 11. |

### Campaign policy and release tests

| Requirement | Built | Checked | Left to do |
|---|---|---|---|
| **T01** · Roles (P0) | **Partial.** The exception and approval controls show only to the DM seat of the character's campaign; saves are authorized by the server as before. The approval and exception records are data inside the character, so the server does not check who wrote them. | Verified: app audit (the DM has the controls; an account character's own player has none), the existing `scripts/authorization-seats.test.mjs`. **Not verified:** a guest, a player in a shared room. The `privacy-reviewer` pass was not run. | Keep approvals on the server if they are to be trusted (section 13). |
| **T02** · Data ingestion (P0) | **Partial.** The data files are pinned in the repository with a manifest of row counts; tests compare progressions, slots and lists with typed tables; the previous data is the previous commit. There is no reviewed list of ids or a conflict report for a data refresh. | Verified for the content in use: `baseline`, `guided`, `corrections`, `sources`. | A refresh script that prints what changed against the manifest. |
| **T03** · Exhaustive baseline (P0) | **Done.** 2 editions × 12 classes × 20 levels, through Quick and through the guided path, against independent tables. Each class's one SRD subclass is exercised; third-party subclasses and options are not. | Verified: 480 of 480 cells on each path, 0 discrepancies (section 6). | — |
| **T04** · Combination tests (P0) | **Partial.** X01 to X12; legal and illegal multiclass paths, duplicate grants, missing inputs and the edition change. "Before, at and after every grant" holds for the grants the fixtures name, not for every feature. | Verified: `fixtures`, `corrections`, `changes`. | — |
| **T05** · Differential outputs (P0) | **Partial.** Review, the saved sheet as the app reads it, the reopened file, the PDF's fields, the character inside the PDF, print, the level-up merge and a device campaign's record of the character agree. A shared room's record was not compared. | Verified: `outputs` (8 tests), integrity audit part 11, app audit (the campaign's coins, items, Armor Class, hit points and initiative against Review). | A shared room. |
| **T06** · Quick build suite (P0) | **Done.** Fixed seeds for every class, level and edition: no choice left open, no conflict, no negative balance. Seeds that failed are kept as tests. | Verified: `generator`, `baseline`, `corrections` (gold: 12 classes × 2 editions × 6 seeds). | — |
| **T07** · Release criteria (P0) | **Partial.** This file is the coverage statement; the product says what it checks under "What the builder checks"; Rules checked means the SRD rules and no more. Released to the website by the pull request of 2026-12-30, on the owner's word. | n/a | The owner's decision to open a pull request. |
| **T08** · Usability evaluation (P1) | **Not run.** Not run: no people were available. Scripts walked the flows, which is not a usability result. | Not run | A session with a new player and a DM on a phone and a desktop. |

## 5. The 72 supplied cases

Each case is a named test in `cb/fixtures.test.ts`; the expected values are typed into the test
from the specification, which cites the pages. The table is written from the test's own record
(`BUILDER_FIXTURES_OUT=<file> node --experimental-strip-types --test src/lib/character-builder/fixtures.test.ts`),
so "actual" is what the builder produced on this tree. A ✓ after a value means actual equals
expected. The red run is the same 60 tests before the engine work: 38 failed, in 73 of 298 parts.

Parts that a calculation cannot settle are named for why:

- **At the table** (6): spending a use, a rest, a roll. The builder sets the maximum and the
  recovery and puts the rule's text on the sheet.
- **Source gap** (3): College of Valor and Circle of the Moon are not in SRD 5.1. The class-level
  parts are checked on the SRD subclass; the named subclass is **unverified**.
- **Not modelled** (1): spells copied into a spellbook in play.
- **Checked in a browser instead** (2): X10 and X11.
- **Device campaign checked in a browser** (1): X12. A shared room was not run.

| Case | Setup (pages the specification cites) | Expected and actual, part by part | Red run, before the engine work | Now |
|---|---|---|---|---|
| 2014 14-01 · Barbarian | Level 1, Dex 14, Con 16, no armor or shield (B1 10, 41–42) | Hit points: 15 ✓<br>Armor Class (Unarmored Defense): 15 ✓<br>Rages: 2/long ✓<br>Rage Damage: +2. ✓ | 1 of 4 parts failed: Rage Damage (was (no line)) | Passes |
| 2014 14-02 · Barbarian | Advance from level 4 to 5, base speed 30 ft, no armor (B1 41–43) | Speed at 4: 30 ft ✓<br>Speed at 5 (Fast Movement): 40 ft ✓<br>Attacks with the Attack action at 5: Attack action: 2 attacks. ✓<br>Attacks with the Attack action at 4: (no line) ✓<br>Rages at 5: 3/long ✓<br>Rage Damage at 5: Rage Damage: +2. ✓ | 2 of 6 parts failed: Attacks with the Attack action at 5 (was (no line)); Rage Damage at 5 (was (no line)) | Passes |
| 2014 14-03 · Barbarian | Advance from level 19 to 20 with Str 20, Con 20, no armor (B1 41–43) | Strength at 20 (Primal Champion): 24 ✓<br>Constitution at 20 (Primal Champion): 24 ✓<br>No conflict for a score over 20: [] ✓<br>Rages at 19: 6/long ✓<br>Rages at 20: Rage: unlimited. ✓<br>No rage counter at 20: none ✓<br>Rage Damage at 20: Rage Damage: +4. ✓ | 5 of 7 parts failed: Strength at 20 (Primal Champion) (was 20); Constitution at 20 (Primal Champion) (was 20); Rages at 20 (was (no line)); No rage counter at 20 (was 99/long); Rage Damage at 20 (was (no line)) | Passes |
| 2024 24-01 · Barbarian | Level 1, DEX 14 and CON 16, no armor or shield (S2 29) | Armor Class (Unarmored Defense): 15 ✓ | Passed | Passes |
| 2024 24-02 · Barbarian | Advance from level 19 to 20 with STR 20 and CON 18 (S2 30) | Strength at 20 (Primal Champion): 24 ✓<br>Constitution at 20 (Primal Champion): 22 ✓ | 2 of 2 parts failed: Strength at 20 (Primal Champion) (was 20); Constitution at 20 (Primal Champion) (was 18) | Passes |
| 2014 14-04 · Bard | Level 1, Cha 16 (B1 10, 47–48) | Bardic Inspiration uses: 3/long ✓<br>Bardic Inspiration die: d6. ✓<br>Cantrips known: 2 ✓<br>Spells known: 4 ✓<br>Spell slots: 2 ✓ | 1 of 5 parts failed: Bardic Inspiration die (was (no line)) | Passes |
| 2014 14-05 · Bard | Advance from level 4 to 5 with Cha 18; spend every use and finish a short rest (B1 10, 47–48) | Uses and recovery at 4: 4/long ✓<br>Uses and recovery at 5 (Font of Inspiration): 4/short ✓<br>Die at 5: Bardic Inspiration die: d8. ✓<br>Cantrips known: 3 ✓<br>Spells known: 8 ✓<br>Spell slots: 4/3/2 ✓<br>**At the table** · Spending the uses and taking the short rest: A step at the table: the play sheet's rest button restores every short-rest resource; the builder sets the maximum and the recovery only. | 1 of 7 parts failed: Die at 5 (was (no line)) | Passes; one step is the table’s |
| 2014 14-06 · Bard | Level 20, College of Valor; leveled spells for all Magical Secrets picks; initiative with no Inspiration left (B1 47–49) | **Source gap** · College of Valor: Not in SRD 5.1, which carries College of Lore only. The class-level parts below are checked on a Lore bard; Valor's own features need the Player's Handbook.<br>Spells known (22 in the Bard table, and Lore's two Additional Magical Secrets): 24 ✓<br>Cantrips, counted apart: 4 ✓<br>Six Magical Secrets picks from other lists: conflicts: [] ✓<br>With Lore's two more, eight: conflicts: [] ✓<br>One more than the features allow is refused: ["Bard: 9 spells from other spell lists; Magical Secrets allows 8."] ✓<br>Before Magical Secrets a spell from another list is refused: 1 ✓<br>Die at 20: Bardic Inspiration die: d12. ✓<br>Superior Inspiration restores one use: on the sheet (“regain one use”) ✓ | 3 of 7 parts failed: Six Magical Secrets picks from other lists: conflicts (was ["Alarm isn't on the Bard spell list.","Bless isn't on the Bard spell list.","Burning Hands isn't on the Bard spell list.","Color Spray isn't on the Bard spell list.","Command isn't on the Bard spell list.","Create or Destroy Water isn't on the Bard spell list."]); A seventh pick from another list is refused (was 7); Die at 20 (was (no line)) | Passes for the class; the subclass part is a source gap |
| 2024 24-03 · Bard | Level 5, STR 10, no Athletics proficiency (S2 32) | Athletics (Jack of All Trades adds half of +3, rounded down): +1 ✓<br>The saved sheet's Athletics bonus: {"rank":0,"extra":1} ✓ | 2 of 2 parts failed: Athletics (Jack of All Trades adds half of +3, rounded down) (was +0); The saved sheet's Athletics bonus (was {"rank":0,"extra":0}) | Passes |
| 2024 24-04 · Bard | Advance from level 4 to 5 (S2 31) | Die at 4: Bardic Inspiration die: d6. ✓<br>Die at 5: Bardic Inspiration die: d8. ✓ | 2 of 2 parts failed: Die at 4 (was (no line)); Die at 5 (was (no line)) | Passes |
| 2014 14-07 · Cleric | Level 1, Life Domain, Wis 16 (B1 10, 51–52, 54) | Casting ability: wis ✓<br>Spell save DC (8 + 2 + 3): 13 ✓<br>Spell attack: 5 ✓<br>Spells prepared: 4 ✓<br>Domain spells, always prepared: ["Bless","Cure Wounds"] ✓<br>Cantrips known: 3 ✓<br>Spell slots: 2 ✓<br>Heavy armor proficiency: on the sheet (“heavy armor”) ✓ | Passed | Passes (numbers, and the rule’s text on the sheet) |
| 2014 14-08 · Cleric | Level 12, Life Domain, Wis 20 after the improvement (B1 10, 51–54) | Improvements: 4, 8, 12 ✓<br>Spell save DC: 17 ✓<br>Spell attack: 9 ✓<br>Spells prepared: 17 ✓<br>Domain spells, on top of the prepared ones: 10 ✓<br>Cantrips known: 5 ✓<br>Spell slots: 4/3/3/3/2/1 ✓<br>Channel Divinity: 2/short ✓<br>Destroy Undead: CR 2 or lower. ✓ | 1 of 9 parts failed: Destroy Undead (was Destroy Undead (Cleric 5).) | Passes |
| 2014 14-09 · Cleric | Level 20; use Divine Intervention, then check Channel Divinity and Destroy Undead (B1 51–53) | Divine Intervention succeeds without a roll: on the sheet (“succeeds automatically, no roll required”) ✓<br>Available again after seven days: on the sheet (“7 days”) ✓<br>**At the table** · Counting the seven days: The sheet has a Divine Intervention counter the player resets by hand; the calendar is the table's.<br>Divine Intervention counter: 1/manual ✓<br>Channel Divinity: 3/short ✓<br>Destroy Undead: CR 4 or lower. ✓ | 2 of 6 parts failed: Divine Intervention counter (was none); Destroy Undead (was Destroy Undead (Cleric 5).) | Passes; one step is the table’s |
| 2024 24-05 · Cleric | Level 1, Protector; count only Cleric spells (S2 36) | Cantrips: 3 ✓<br>Spells prepared: 4 ✓<br>Spell slots: 2 ✓<br>Cleric picks made (3 cantrips and 4 spells): 7 ✓<br>Nothing still to choose among the Cleric's spells: [] ✓ | Passed | Passes |
| 2024 24-06 · Cleric | Level 1, WIS 16; switch Divine Order from Protector to Thaumaturge (S2 37) | Protector: martial weapons: on the sheet (“Weapons: Simple weapons; Martial weapons”) ✓<br>Protector: heavy armor: on the sheet (“Armor: Light and Medium armor and Shields; Heavy armor”) ✓<br>Thaumaturge: no martial weapons: false ✓<br>Thaumaturge: no heavy armor: false ✓<br>Thaumaturge: one more Cleric cantrip: 4 ✓<br>Arcana: +3 from Wisdom: +5 ✓<br>Religion: +3 from Wisdom: +5 ✓<br>Protector's Arcana has no such bonus: +2 ✓ | 2 of 8 parts failed: Arcana: +3 from Wisdom (was +2); Religion: +3 from Wisdom (was +2) | Passes (numbers, and the rule’s text on the sheet) |
| 2014 14-10 · Druid | Level 1, Wis 16 (B1 10, 59–60) | Spells prepared: 4 ✓<br>Cantrips known: 2 ✓<br>Spell slots: 2 ✓<br>Druidic: on the sheet (“Languages: Common, Dwarvish, Elvish, Orc, Druidic”) ✓<br>Wild Shape at 1: none ✓<br>Wild Shape at 2: 2/short ✓<br>Circle chosen at level: 2 ✓ | Passed | Passes (numbers, and the rule’s text on the sheet) |
| 2014 14-11 · Druid | Level 2; Circle of the Land and Circle of the Moon with the same scores (B1 59–60, 62–63) | Land: cantrips (Bonus Cantrip): 3 ✓<br>Land: Wild Shape limit: Wild Shape: beasts of CR 1/4 or lower, with no flying or swimming speed. ✓<br>**Source gap** · Circle of the Moon: two cantrips, CR 1: Not in SRD 5.1, which carries Circle of the Land only; needs the Player's Handbook. | 2 of 3 parts failed: Land: cantrips (Bonus Cantrip) (was 2); Land: Wild Shape limit (was (no line)) | Passes for the class; the subclass part is a source gap |
| 2014 14-12 · Druid | Level 20, Circle of the Moon, Wis 20 (B1 10, 59–61, 63) | **Source gap** · Circle Forms (beasts up to CR 6): Circle of the Moon is not in SRD 5.1; the class-level parts below are checked on a Land druid.<br>Wild Shape at 20 (Archdruid): Wild Shape: unlimited; beasts of CR 1 or lower. ✓<br>No Wild Shape counter at 20: none ✓<br>Spells prepared: 25 ✓<br>Cantrips (4 in the Druid table, and Land's Bonus Cantrip): 5 ✓ | 3 of 5 parts failed: Wild Shape at 20 (Archdruid) (was (no line)); No Wild Shape counter at 20 (was 2/short); Cantrips (4 in the Druid table, and Land's Bonus Cantrip) (was 4) | Passes for the class; the subclass part is a source gap |
| 2024 24-07 · Druid | Level 1, Warden for Primal Order (S2 42) | Martial weapons: on the sheet (“Weapons: Simple weapons; Martial weapons”) ✓<br>Medium armor: on the sheet (“Armor: Light armor and Shields; Medium armor”) ✓<br>Cantrips (Magician's extra one is not given): 2 ✓<br>With Magician instead: 3 ✓ | Passed | Passes (numbers, and the rule’s text on the sheet) |
| 2024 24-08 · Druid | Levels 5 and 6, before spending Wild Shape (S2 41) | Wild Shape at 5: 2/long ✓<br>Wild Shape at 6: 3/long ✓ | Passed | Passes |
| 2014 14-13 · Fighter | Level 1, Defense fighting style; AC with and without armor (B1 65–66) | In armor: Defense adds 1: on the sheet (“+ 1 (Defense)”) ✓<br>Without armor: 10 + Dexterity, no Defense bonus: 12 ✓<br>Second Wind: 1/short ✓<br>Second Wind heals 1d10 + fighter level: on the sheet (“1d10 + your fighter level”) ✓<br>Action Surge at 1: none ✓<br>Action Surge at 2: 1/short ✓ | Passed | Passes (numbers, and the rule’s text on the sheet) |
| 2014 14-14 · Fighter | Advance from level 10 to 11; Action Surge for a second Attack action (B1 65–66) | Attacks with the Attack action at 10: Attack action: 2 attacks. ✓<br>Attacks with the Attack action at 11: Attack action: 3 attacks. ✓<br>Action Surge: 1/short ✓<br>**At the table** · Six attacks in the turn: Arithmetic at the table: two Attack actions of three attacks. The sheet gives both numbers. | 2 of 4 parts failed: Attacks with the Attack action at 10 (was (no line)); Attacks with the Attack action at 11 (was (no line)) | Passes; one step is the table’s |
| 2014 14-15 · Fighter | Level 20; attacks, Action Surge and Indomitable (B1 65–66) | Attacks with the Attack action: Attack action: 4 attacks. ✓<br>Action Surge: 2/short ✓<br>At most one Action Surge a turn: on the sheet (“only once on the same turn”) ✓<br>Indomitable: 3/long ✓ | 1 of 4 parts failed: Attacks with the Attack action (was (no line)) | Passes (numbers, and the rule’s text on the sheet) |
| 2024 24-09 · Fighter | Levels 3 and 4 (S2 47) | Second Wind at 3: 2/short ✓<br>Second Wind at 4: 3/short ✓<br>Weapon Mastery at 3: 3 ✓<br>Weapon Mastery at 4: 4 ✓ | Passed | Passes |
| 2024 24-10 · Fighter | Advance a Champion from level 6 to 7 (S2 49) | A second Fighting Style at 6: undefined ✓<br>A second Fighting Style at 7: 1 ✓<br>The first style is not offered again: false ✓<br>Both styles kept: true ✓<br>The same style twice is refused: true ✓ | 2 of 5 parts failed: The first style is not offered again (was true); The same style twice is refused (was false) | Passes |
| 2014 14-16 · Monk | Level 1, Dex 16, Wis 16, no armor or shield (B1 10, 71–72) | Armor Class (Unarmored Defense): 16 ✓<br>Martial Arts die: 1d4 ✓<br>Ki at 1: none ✓<br>Ki at 2: 2/short ✓<br>Speed at 1: 30 ft ✓<br>Speed at 2 (Unarmored Movement): 40 ft ✓ | Passed | Passes |
| 2014 14-17 · Monk | Level 5, Dex 18, Wis 16, base speed 30 ft, no armor or shield (B1 10, 71–73) | Armor Class: 17 ✓<br>Speed: 40 ft ✓<br>Ki points: 5/short ✓<br>Martial Arts die: 1d6 ✓<br>Attacks with the Attack action: Attack action: 2 attacks. ✓<br>Ki save DC (8 + 3 + 3): Ki save DC: 14. ✓<br>Stunning Strike costs 1 ki after a melee weapon hit: on the sheet (“spend 1 ki point”) ✓ | 2 of 7 parts failed: Attacks with the Attack action (was (no line)); Ki save DC (8 + 3 + 3) (was (no line)) | Passes (numbers, and the rule’s text on the sheet) |
| 2014 14-18 · Monk | Level 20, no armor or shield; initiative with zero ki, then with one (B1 71–73) | Ki points: 20/short ✓<br>Martial Arts die: 1d10 ✓<br>Speed (30 ft and Unarmored Movement +30): 60 ft ✓<br>Perfect Self restores 4 ki from none: on the sheet (“no ki points remaining, you regain 4 ki points”) ✓<br>**At the table** · Rolling initiative with 0 and with 1 ki: A step at the table; the sheet carries the rule's text and the ki counter. | Passed | Passes; one step is the table’s |
| 2024 24-11 · Monk | Level 1, DEX 16 and WIS 14, no armor or shield (S2 50) | Armor Class (Unarmored Defense): 15 ✓ | Passed | Passes |
| 2024 24-12 · Monk | Advance an unarmed, unarmored Monk from level 4 to 5 (S2 50) | Martial Arts die at 4: 1d6 ✓<br>Martial Arts die at 5: 1d8 ✓<br>Focus Points at 4: 4/short ✓<br>Focus Points at 5: 5/short ✓ | Passed | Passes |
| 2014 14-19 · Paladin | Level 1, Cha 16 (B1 10, 77–78) | Divine Sense (1 + Charisma modifier): 4/long ✓<br>Lay on Hands: 5/long ✓<br>Spell slots:  ✓ | 1 of 3 parts failed: Divine Sense (1 + Charisma modifier) (was none) | Passes |
| 2014 14-20 · Paladin | Advance from level 1 to 2 with Cha 16 (B1 10, 77–79) | Fighting Style at 1: undefined ✓<br>Fighting Style at 2: 1 ✓<br>Divine Smite at 2: true ✓<br>Spells prepared (Charisma modifier + half the level): 4 ✓<br>Spell slots: 2 ✓<br>Lay on Hands: 10/long ✓<br>Sacred Oath chosen at level: 3 ✓ | Passed | Passes |
| 2014 14-21 · Paladin | Level 20, Oath of Devotion, Cha 20 (B1 10, 77–80) | Spells prepared: 15 ✓<br>Oath spells, on top of the prepared ones: 10 ✓<br>Spell slots: 4/3/3/3/2 ✓<br>Lay on Hands: 100/long ✓<br>Aura range (Protection and Courage): Aura range: 30 feet. ✓<br>Holy Nimbus: true ✓ | 2 of 6 parts failed: Oath spells, on top of the prepared ones (was 9); Aura range (Protection and Courage) (was (no line)) | Passes |
| 2024 24-13 · Paladin | Level 1, STR 14 and CHA 17; the exported sheet (S2 54) | Casting ability on the saved sheet: cha ✓<br>Spell save DC: 13 ✓<br>Spell attack: 5 ✓<br>With STR 14 and CHA 15 (both +2) the ability is still Charisma: cha ✓ | Passed | Passes |
| 2024 24-14 · Paladin | Reach level 2 without selecting Divine Smite (S2 54) | Divine Smite is always prepared: true ✓<br>One casting each Long Rest without a slot: 1/long ✓ | 1 of 2 parts failed: One casting each Long Rest without a slot (was none) | Passes |
| 2014 14-22 · Ranger | Level 1; dragons as the favored enemy, forest as the favored terrain (B1 84–85) | Favored Enemy: Dragons. ✓<br>Favored Terrain: Forest. ✓<br>A language the favored enemy speaks, to choose: 1 ✓<br>None is offered, for enemies that speak no language: true ✓<br>Draconic is recorded with the character's languages: on the sheet (“Languages: Common, Dwarvish, Elvish, Orc, Infernal, Deep Speech, Giant, Draconic”) ✓<br>Fighting Style at 1: undefined ✓<br>Spell slots at 1:  ✓<br>Fighting Style at 2: 1 ✓<br>Spell slots at 2: 2 ✓ | 1 of 7 parts failed: One more language than the same origin without Favored Enemy (was 0) | Passes (numbers, and the rule’s text on the sheet) |
| 2014 14-23 · Ranger | Advance from level 4 to 5 with Wis 16 (B1 10, 84–86) | Spells known: 4 ✓<br>Spell slots: 4/2 ✓<br>Spell save DC: 14 ✓<br>Spell attack: 6 ✓<br>Attacks with the Attack action: Attack action: 2 attacks. ✓ | 1 of 5 parts failed: Attacks with the Attack action (was (no line)) | Passes |
| 2014 14-24 · Ranger | Level 20, Wis 18; attack a favored enemy (B1 10, 84–86) | Spells known: 11 ✓<br>Spell slots: 4/3/3/3/2 ✓<br>Foe Slayer: +4 to one attack roll or damage roll each turn against a favored enemy. ✓ | 1 of 3 parts failed: Foe Slayer (was Foe Slayer (Ranger 20).) | Passes |
| 2024 24-15 · Ranger | Level 1, DEX 14 and WIS 17; the exported sheet (S2 58) | Casting ability on the saved sheet: wis ✓<br>Spell save DC: 13 ✓<br>Spell attack: 5 ✓ | Passed | Passes |
| 2024 24-16 · Ranger | Level 1; two spells other than Hunter's Mark (S2 58) | Two prepared spells chosen: 2 ✓<br>Neither is Hunter's Mark: false ✓<br>Hunter's Mark is prepared as well: true ✓<br>Two castings each Long Rest without a slot: 2/long ✓ | Passed | Passes |
| 2014 14-25 · Rogue | Level 1; Stealth proficient, then Stealth and thieves' tools for Expertise (B1 89–90) | Nothing still to choose for Expertise: [] ✓<br>Stealth: Dexterity + 4: +6 ✓<br>Thieves' Tools: +4 from proficiency (Expertise). ✓<br>Insight: ability + 2: +4 ✓<br>Sneak Attack: 1d6. ✓ | 3 of 5 parts failed: Nothing still to choose for Expertise (was ["Expertise: 2 skills: choose 1 more."]); Thieves' tools: proficiency doubled (was (no line)); Sneak Attack (was (no line)) | Passes |
| 2014 14-26 · Rogue | Advance from level 5 to 6 with two Expertise choices; pick two more (B1 89–90) | Four different Expertise choices: 4 ✓<br>The first two are kept: true ✓<br>Each skill with Expertise adds +6 from proficiency: true ✓<br>Deception: +3 more than plain proficiency: 3 ✓<br>Sneak Attack: 3d6. ✓<br>Sneak Attack: 4d6. ✓ | 2 of 6 parts failed: Sneak Attack at 6 (was (no line)); Sneak Attack at 7 (was (no line)) | Passes |
| 2014 14-27 · Rogue | Level 20; a 4 on a check with Expertise and a +5 ability modifier (B1 89–91) | Stealth with Expertise: +5 and twice +6: +17 ✓<br>Proficiency bonus: +6 ✓<br>Reliable Talent treats a 9 or lower as a 10: on the sheet (“d20 roll of 9 or lower as a 10”) ✓<br>**At the table** · The total of 27 (10 + 12 + 5): The roll is at the table: the sheet gives the +17 and the Reliable Talent text.<br>Sneak Attack: 10d6. ✓<br>Stroke of Luck: 1/short ✓ | 2 of 6 parts failed: Sneak Attack (was (no line)); Stroke of Luck (was none) | Passes; one step is the table’s |
| 2024 24-17 · Rogue | At level 6, reuse a skill chosen for Expertise at level 1 (S2 61) | The level 6 choice does not offer the level 1 skills again: false ✓<br>Reusing one leaves one more to choose: ["Expertise: 2 skills: choose 1 more."] ✓<br>The level 1 choices are kept: true ✓ | 2 of 3 parts failed: The level 6 choice does not offer the level 1 skills again (was true); Reusing one leaves one more to choose (was []) | Passes |
| 2024 24-18 · Rogue | Levels 6 and 7 (S2 62) | Sneak Attack: 3d6. ✓<br>Sneak Attack: 4d6. ✓<br>Evasion and Reliable Talent at 6: [false,false] ✓<br>Evasion and Reliable Talent at 7: [true,true] ✓ | 2 of 4 parts failed: Sneak Attack at 6 (was (no line)); Sneak Attack at 7 (was (no line)) | Passes |
| 2014 14-28 · Sorcerer | Level 1, Draconic Bloodline, Dex 14, Con 14, no armor (B1 10, 94–96) | Armor Class (Draconic Resilience: 13 + Dexterity): 15 ✓<br>Hit points (6 + 2 + 1 for Draconic Resilience): 9 ✓<br>Cantrips known: 4 ✓<br>Spells known: 2 ✓<br>Spell slots: 2 ✓<br>Sorcery points: none ✓ | 2 of 6 parts failed: Armor Class (Draconic Resilience: 13 + Dexterity) (was 12); Hit points (6 + 2 + 1 for Draconic Resilience) (was 8) | Passes |
| 2014 14-29 · Sorcerer | Advance from level 2 to 3 (B1 94–95) | Metamagic options at 2: undefined ✓<br>Metamagic options at 3: 2 ✓<br>Sorcery points: 3/long ✓<br>Cantrips known: 4 ✓<br>Spells known: 4 ✓<br>Spell slots: 4/2 ✓ | Passed | Passes |
| 2014 14-30 · Sorcerer | Level 20 with 12 sorcery points left; finish a short rest (B1 94–96) | Sorcery points (maximum): 20/long ✓<br>Sorcerous Restoration gives back 4 on a short rest: on the sheet (“regain 4 expended sorcery points whenever you finish a short rest”) ✓<br>**At the table** · 12 points rising to 16: A step at the table: the play sheet's counter is raised by hand after the rest (the points themselves return on a long rest).<br>Metamagic options: 4 ✓<br>Cantrips known: 6 ✓<br>Spells known: 15 ✓ | Passed | Passes; one step is the table’s |
| 2024 24-19 · Sorcerer | Level 10; base class spells and points apart from subclass grants (S2 65) | Sorcery Points: 10/long ✓<br>Cantrips: 6 ✓<br>Prepared spells: 15 ✓<br>Draconic Spells are extra, not among the fifteen: true ✓ | Passed | Passes |
| 2024 24-20 · Sorcerer | Advance from level 9 to 10 without replacing Metamagic (S2 66) | Metamagic options at 9: 2 ✓<br>Metamagic options at 10: 4 ✓<br>The first two are kept, with two more to choose: ["Metamagic: 4 options: choose 2 more."] ✓<br>The first two still count: true ✓ | Passed | Passes |
| 2014 14-31 · Warlock | Level 1, Cha 16, an Otherworldly Patron chosen (B1 10, 100–101) | Spell save DC: 13 ✓<br>Spell attack: 5 ✓<br>Cantrips known: 2 ✓<br>Spells known: 2 ✓<br>Pact Magic: {"count":1,"level":1} ✓<br>Invocations at 1: undefined ✓<br>Pact Boon at 2: undefined ✓<br>Pact Boon at 3: 1 ✓<br>The Fiend's expanded spells are choices, not always prepared: [] ✓ | 1 of 9 parts failed: The Fiend's expanded spells are choices, not always prepared (was ["Burning Hands"]) | Passes |
| 2014 14-32 · Warlock | Level 16, Pact of the Blade, Cha 20; spend every slot and arcanum, then a short rest (B1 10, 100–102) | Improvements: 4, 8, 12, 16 ✓<br>Spell save DC: 18 ✓<br>Spell attack: 10 ✓<br>Cantrips known: 4 ✓<br>Spells known: 13 ✓<br>Invocations: 7 ✓<br>Pact Magic: {"count":3,"level":5} ✓<br>Pact slots return on a short rest: Pact Magic: 3 slots of level 5, back on a short rest. ✓<br>Mystic Arcanum, each its own once a long rest: ["1/long","1/long","1/long","none"] ✓<br>An arcanum spell chosen for each: [1,1,1] ✓ | 3 of 10 parts failed: Pact slots return on a short rest (was Pact Magic (Warlock 1).); Mystic Arcanum, each its own once a long rest (was ["none","none","none","none"]); An arcanum spell chosen for each (was [null,null,null]) | Passes |
| 2014 14-33 · Warlock | Level 20; spend every Pact Magic slot and use Eldritch Master (B1 100–102) | Pact Magic: {"count":4,"level":5} ✓<br>Eldritch Master: 1/long ✓<br>Eldritch Master takes 1 minute: on the sheet (“1 minute”) ✓<br>Spells known: 15 ✓<br>Invocations: 8 ✓<br>Four separate arcana, levels 6 to 9: ["1/long","1/long","1/long","1/long"] ✓ | 2 of 6 parts failed: Eldritch Master (was none); Four separate arcana, levels 6 to 9 (was ["none","none","none","none"]) | Passes (numbers, and the rule’s text on the sheet) |
| 2024 24-21 · Warlock | At level 5, Thirsting Blade without Pact of the Blade (S2 74) | Without Pact of the Blade: ["Thirsting Blade needs Pact of the Blade."] ✓<br>With Pact of the Blade: [] ✓ | 1 of 2 parts failed: Without Pact of the Blade (was []) | Passes |
| 2024 24-22 · Warlock | Pact Magic at levels 10 and 11 (S2 71) | Pact Magic at 10: {"count":2,"level":5} ✓<br>Pact Magic at 11: {"count":3,"level":5} ✓<br>Mystic Arcanum at 10: none ✓<br>Mystic Arcanum at 11, apart from the slots: 1/long ✓ | 1 of 4 parts failed: Mystic Arcanum at 11, apart from the slots (was none) | Passes |
| 2014 14-34 · Wizard | Level 1, Int 16, the standard spellbook (B1 10, 107–109) | Spells in the book: 6 ✓<br>Spells prepared: 4 ✓<br>Cantrips, counted apart: 3 ✓<br>Spell slots: 2 ✓<br>Arcane Recovery: 1/long ✓ | Passed | Passes |
| 2014 14-35 · Wizard | Level 5, Int 18; two spells a level after the first, none copied; Arcane Recovery (B1 10, 107–109) | Spells in the book: 14 ✓<br>Spells prepared: 9 ✓<br>Cantrips known: 4 ✓<br>Spell slots: 4/3/2 ✓<br>Arcane Recovery: up to 3 slot levels, none of level 6 or higher. ✓<br>**Not modelled** · Copied spells: The builder counts the book's free spells (6, and 2 a level); spells copied in play are added on the sheet. | 1 of 6 parts failed: Arcane Recovery limit (was (no line)) | Passes; copying is not modelled |
| 2014 14-36 · Wizard | Level 20, Int 20; every level-up spell, none copied; two 3rd-level Signature Spells (B1 10, 107–109) | Spells in the book: 44 ✓<br>Spells prepared: 25 ✓<br>Signature Spells to choose: 2 ✓<br>Offered only from the book's 3rd-level spells: true ✓<br>Always prepared, on top of the 25: 2 ✓<br>One free casting each per short or long rest: 2/short ✓ | 4 of 6 parts failed: Signature Spells to choose (was nothing); Offered only from the book's 3rd-level spells (was nothing); Always prepared, on top of the 25 (was 0); One free casting each per short or long rest (was none) | Passes |
| 2024 24-23 · Wizard | Level 1; a spellbook and the prepared spells (S2 78) | Spells in the book: 6 ✓<br>All level 1: true ✓<br>Prepared spells: 4 ✓<br>Every prepared spell is in the book: true ✓<br>Cantrips, counted apart: 3 ✓<br>A prepared spell outside the book is refused: 1 ✓ | Passed | Passes |
| 2024 24-24 · Wizard | Level 2, proficient in Arcana but not History; Scholar (S2 78) | One skill to choose: 1 ✓<br>Arcana is offered: true ✓<br>History is not: false ✓<br>Arcana has Expertise: true ✓ | 4 of 4 parts failed: One skill to choose (was nothing); Arcana is offered (was nothing); History is not (was nothing); Arcana has Expertise (was false) | Passes |
| X01 · Ability buy | Buy 15, 15, 15, 8, 8, 8; raise a fourth score to 9 (B1 p. 10) | 15, 15, 15, 8, 8, 8 costs 27: nothing said about point buy: [] ✓<br>A fourth score at 9 costs 28: one point over: Point buy: 28 of 27 points spent. ✓<br>The finding points at the ability scores: ["scores","scores"] ✓<br>The character is not Rules checked: conflict ✓ | Written after the engine work | Passes |
| X02 · Negative modifier | An unmodified score of 9, then 7 (B1 p. 10) | 9 gives −1: -1 ✓<br>7 gives −2, rounded down and not toward zero: -2 ✓<br>An Intelligence check without proficiency follows it: -2 ✓<br>The Intelligence saving throw too: -2 ✓ | Written after the engine work | Passes |
| X03 · Older background | A background and species from an older book, with no feat, under the 2024 rules (B7) | Ability bonuses chosen for the background: +2 and +1: [1,2] ✓<br>Any ability may take them: 0 ✓<br>An Origin feat of the player's choice: 1 ✓<br>The feat is on the sheet: true ✓<br>The species' own increase is not in the score: false ✓<br>What was left out is recorded: on the sheet (“own ability increases are left out”) ✓<br>Without the bonuses the character is a Draft: 1 ✓<br>A 2024 background keeps its own feat: undefined ✓ | Written after the engine work | Passes (numbers, and the rule’s text on the sheet) |
| X04 · Multiclass prerequisite | 2014 Wizard 1, INT 10, STR 14; add Fighter (B1 p. 152) | The Wizard's own requirement is shown: ["Multiclassing into or out of Wizard needs Intelligence 13."] ✓<br>Fighter qualifies on Strength: no finding for it: false ✓<br>With a recorded DM exception the status says so: manual ✓<br>The original finding is kept beside the exception: ["Multiclassing into or out of Wizard needs Intelligence 13."] ✓<br>Without it the same build is a Rules conflict: conflict ✓ | Written after the engine work | Passes |
| X05 · One spell class | 2014 Paladin 5 / Fighter 1, STR and CHA at least 13 (B1 pp. 77, 153) | Spell slots: the Paladin 5 row: 4/2 ✓<br>No multiclass conflict: [] ✓<br>Total level: 6 ✓ | Written after the engine work (failed on its first run: 3 slots instead of the Paladin 5 table; fixed) | Passes |
| X06 · Upcasting | 2024 Wizard 1 / Cleric 2, INT and WIS at least 13 (B7–B8) | Shared spell slots: 4/2 ✓<br>Neither class chooses level 2 spells: [1,1] ✓<br>Every slot is on the saved sheet: ["4 of level 1","2 of level 2"] ✓<br>A level 2 Cleric spell is refused: 1 ✓ | Written after the engine work | Passes |
| X07 · Duplicate feat | 2024 Human Criminal (Alert from the background); Alert again through Human (S2 pp. 83, 87) | The background's feat: true ✓<br>Versatile does not offer Alert again: false ✓<br>Initiative: Dexterity +3 and proficiency +2: +5 ✓<br>Forcing it is refused: true ✓<br>Initiative never stacks to +7: +5 ✓ | Written after the engine work | Passes |
| X08 · Ammunition | A light crossbow bought with gold; a lot of 20 arrows (S2 pp. 91, 96) | Seeds that bought a crossbow: true ✓<br>Each has bolts and no arrows: true ✓<br>The kit's arrows are on the sheet: true ✓<br>The lot costs 1 gp in all: 100 ✓<br>The lot weighs 1 lb in all: 1 ✓<br>After export and import the line is the same: {"name":"Arrows (20)","unitCopper":100,"quantity":1,"notes":"","weight":1,"equipped":false} ✓ | Written after the engine work | Passes |
| X09 · Late Constitution increase | At level 8 change Constitution from 13 to 14, keeping the earlier rolls (B1 ch. 1) | Constitution: [13,14] ✓<br>Maximum hit points rise by 8: 8 ✓<br>The saved maximum follows: 68 ✓<br>The 5 damage already taken is kept: 5 ✓<br>The rolls are still the ones entered: [6,7,3,9,5,8,4] ✓ | Written after the engine work | Passes |
| X10 · Stale account | A newer revision saved elsewhere; the older copy edited here (D02–D03) | The edit made here is kept: Edited here ✓<br>It is marked as behind the account: true ✓<br>It still points at the same account character (no duplicate): {"id":"char-1","revision":3} ✓<br>A copy without changes simply follows the account: ["Saved elsewhere",4] ✓<br>**Checked in a browser instead** · The account refusing the stale save, and the two ways out: Walked in a browser by scripts/character-builder-integrity-browser-audit.mjs (part 7), against an account answered by the audit; the server's own refusal (409) is in scripts/character-play.test.mjs. Since then also walked in the app against a local test account (scripts/character-builder-browser-audit.mjs: one save answered 409, the builder stayed open with the reason and the edit, the retry saved once, one copy in the list). | Written after the engine work | Passes (unit and browser) |
| X11 · File conflict | The visible name changed in a filled PDF that still holds its original snapshot (D05) | **Checked in a browser instead** · Reading the edited PDF: src/lib/character-builder/pdf-edits.test.ts builds the PDF, edits both name fields with pdf-lib and reads it back (4 tests); the choice and the reopen are walked in scripts/character-builder-integrity-browser-audit.mjs (part 6).<br>The name change is found: Renamed By Hand ✓<br>It can be applied: Renamed By Hand ✓<br>A field that can't be read back is said to be so: false ✓<br>A sheet from before the record opens as saved, with a notice: null ✓ | Written after the engine work | Passes (unit and browser) |
| X12 · Two displays | Equipment edited in a private draft while a campaign display is in use (E07, T01) | The draft is written to this device's storage: saved ✓<br>Under one key, and nowhere else: ["lootsplit.builder.drafts.v1"] ✓<br>Saving it again does not make a second draft: 1 ✓<br>Discarding removes it: 0 ✓<br>A draft's equipment is a list of choices: it holds no ledger entry: false ✓<br>**Device campaign checked in a browser** · What the campaign holds and shows: Walked in a browser on a device campaign with a second window on its Party page (scripts/character-builder-browser-audit.mjs): a character being built is in no campaign record and not on that page; created by the DM's seat she is there once, with Review's coins and each item once; a level-up and a repeated save spend nothing and double nothing. A player's own character reaches a campaign through the account's import request, which a DM approves once (scripts/character-play.test.mjs). A shared room with a player's display was not run. | Written after the engine work | Passes on a device campaign (unit and browser); a shared room was **not run** |

## 6. The 480-cell baseline

2 editions × 12 classes × 20 levels. Each cell is compared with tables typed into the tests
(`cb/baseline.test.ts`, `cb/guided.test.ts`): proficiency bonus, hit points, Hit Dice, improvements
earned, cantrips, spells known or prepared, the Wizard's spellbook, spell slots for full and half
casters, Pact Magic, casting ability, the Martial Arts die and a Monk's speed, with no conflict and
the status Rules checked.

| Path | How a cell is made | Cells covered | Paths run | Discrepancies |
|---|---|---|---|---|
| Seeded Quick | The generator, from a fixed seed | 480 of 480 | 480 | 0 |
| Guided | An empty build finished by following the builder's own reminders, one at a time, with no generator | 480 of 480 | 480, 15,172 reminders followed | 0 |
| Guided, other origins | Every core species of both editions as Fighter 1, Wizard 3 and Bard 5 | 54 characters | 54 | 0 |

Not in the baseline: third-party classes, and subclasses beyond the one each class has in the SRD.
The guided path runs the engine's reminders in a test; it does not click through the screens for
each cell. The screens are walked by the three audits on a handful of characters.

## 7. One character through every output

`cb/outputs.test.ts` builds a character and compares Review's numbers with the saved sheet (its
initiative read the way the app's sheet rolls it), the
reopened character file, the PDF's fields, the character stored inside the PDF, the print view and
the sheet after a level-up.

| Character | What is compared | Result |
|---|---|---|
| 2014 Life Cleric 1, WIS 16, INT 9 | Wisdom, DC 13, +5 | Agree everywhere |
| 2024 Ranger 1, DEX 16, WIS 15 | Wisdom, DC 12, +4 for spells; the bow still uses Dexterity | Agree |
| 2024 Paladin 1, equal STR and CHA modifiers | Charisma | Agree |
| 2014 unarmored Human Monk 5, DEX 15, WIS 14 | AC 14, 40 ft, unarmed +5 for 1d6 + 2, a dart 1d4 + 2 | Agree |
| A multiclass caster | Every slot level, also where no spell has that level | Agree |
| A level 20 caster with a 100-character name in four scripts | The name whole, nothing cut, the credits | Agree |
| A level-up of a damaged character with its own rows | The merged sheet is what Review showed; the player's things are kept | Agree |
| Initiative: a 2014 Fighter with DEX 16, a 2024 Rogue, a 2014 Bard 9, a 2014 Champion 7, a Wizard with DEX 8, and a sheet made by hand | Review's total against the app's own roll formula, the PDF's box and print | Agree. Before the fix the app's roll was Review's total plus the Dexterity modifier again |

The app audit adds a device campaign's own record of the character (X12): the coins and items
the campaign holds for her, and its sheet's Armor Class, hit points and initiative, against
Review; unchanged by a level-up and by a repeated save. **Not compared:** a shared room's record,
and what another player's display shows of her.

## 8. Sizes, zoom, keyboard, touch, contrast

Measured on the free page of the local server; "before" is main `178adfa2` on a second local
server. The before and after pictures were sent to the owner in the chat; the audits write their
own screenshots to `test-results/`.

| Window | First choice, px from the top: before | After | Page width: before | After | Pinned: before | After |
|---|---|---|---|---|---|---|
| 320 × 720 | 1,017 | 422 | 368 | 320 | summary and buttons | one strip |
| 390 × 844 | 923 | 400 | 390 | 390 | summary and buttons | one strip |
| 768 × 1024 | 817 | 423 | 768 | 768 | summary and buttons | one strip |
| 1440 × 900 | 865 | 386 | 1440 | 1440 | steps, summary, buttons | the same |
| 1440 × 900 at 200% zoom | 835 | 414 | 720 | 720 | summary and buttons | one strip |
| 768 × 1024 at 200% zoom | 951 | 400 | 384 | 384 | summary and buttons | one strip |

At 200% zoom of a 1440 × 900 window the view is 450 px tall, so the question starts 36 px above
its lower edge: on the first screen, with its answers just below.

| Check | Result |
|---|---|
| Sideways scroll | None at 320, 390, 768 and 1440 px (integrity audit), nor with a 100-character name at 320, 390 and 1440 (measured) |
| Touch | At widths up to 1023 px no control is under 44 px either way on Start, Class and level, Review, Ability scores, Spells, Starting equipment and Options (measured at 390; the integrity audit asserts five steps). At 1440 px, a pointer width, controls keep their desktop sizes |
| Keyboard | Tab reached 7 controls of the Start step at 390 px and 16 at 1440; each showed a focus mark. The four dialogs return the focus (integrity audit) |
| Status announcements | The draft notice, Undo, the status and the gold line are `role="status"`; a refused save is `role="alert"` and is on screen above its buttons at 1280 and 390 px (integrity and app audits). Heard through a screen reader: **not verified** |
| Contrast, clean character | Lowest text contrast 6.85 to 1 across seven steps at two sizes; none under its required ratio |
| Contrast, with a broken rule | The rule's line was 2.17 to 1 in the app and 2.37 to 1 on the page. After the fix the lowest text is 5.61 to 1 in the app and 6.85 on the page, with the exception form open too |
| Long names | A 100-character name in Latin, Chinese, Cyrillic and Greek: whole in Review, the file, the PDF and print (`outputs`); no sideways scroll |
| Reduced motion | **Not measured.** The builder adds no animation of its own |
| Android | **Not tested** |

## 9. The specification's findings and unconfirmed checks

| Engineering finding | Repair | Regression test |
|---|---|---|
| Casting ability read from the primary abilities | The class's own casting ability, per class | `corrections` (three tests), `outputs`, `baseline` |
| Level tables missing a level | A correction for the core classes' schedules | `corrections` (every core class; a generated Cleric 12 and Warlock 16) |
| Monk die | By edition and class level; weapons apart from unarmed strikes | `corrections` (levels 1, 4, 5, 10, 11, 16, 17, 20; a dart keeps 1d4) |
| Gold purchases | Weapon and class pairing | `corrections` (12 classes × 2 editions × 6 seeds). An empty equipment set: not tested |
| Reminder routing | Step and field ids | `corrections`, page audit, integrity audit part 4 |
| PDF edits | A record of the exported fields; the edits listed; the player chooses | `pdf-edits` (4), integrity audit part 6 (the page), app audit (the app's importer) |

| Unconfirmed check | Result |
|---|---|
| Save rejected | **Verified** on the page (integrity audit part 7) and in the app (app audit, a local test account): the editor stays, the edit stays, the reason is on screen, the retry saves once |
| Identity after reload | **Verified**: after a reload a save updates the same account character; one copy (integrity audit part 7; `local-characters`) |
| Edit preview | **Verified**: a character with its own item, damage and changed rows levels up and the saved sheet is what Review showed (`corrections`, `outputs`); on a device campaign her coins and items are unchanged by the level-up (app audit) |
| Budget controls | **Verified**: spent to exactly zero, the list, the details and the basket stop together; one item fewer opens them together; back on the kit the purchases stay and the overspend is a conflict with a link (integrity audit part 10). An exception for an overspend: **not walked** for this conflict |
| Large character | **Verified**: a level 20 caster with long choices and a name in four scripts through import, edit, the PDF's fields, print and the credits (`outputs`, `corrections`) |

## 10. Commands and results

Run on the final tree of this branch, on this machine.

| Command | Result |
|---|---|
| `node --experimental-strip-types --test src/lib/character-builder/*.test.ts` | 187 tests, 187 pass, 0 fail |
| `npm run verify:quick` | 3,027 tests: 3,023 pass, 0 fail, 4 skipped; typecheck clean; lint 0 errors (123 warnings) |
| `npm run build:cloudflare` | Pass |
| `npm run build:mobile` | Pass |
| `node scripts/character-builder-integrity-browser-audit.mjs` | Pass (11 parts) |
| `node scripts/public-character-builder-browser-audit.mjs` | Pass |
| `node scripts/character-builder-browser-audit.mjs` | Pass (1280 and 390 px) |
| `node --test scripts/design-tokens.test.mjs` | 6 pass |
| `node scripts/web-changelog.mjs validate` | Valid |

The audits need `AUDIT_ORIGIN=http://127.0.0.1:8080`, a running `npm run dev` and
`CHROMIUM_EXECUTABLE_PATH`. `verify.yml` runs on the pull request opened 2026-12-30.

## 11. Migration and rollback

- **No database migration and no server change.** Nothing under `cloudflare/` or `android/` is
  touched. The Worker stores a character's sheet as before.
- **What a saved character gains**, all optional and inside the build the sheet already carries:
  `calc` (the builder rules that checked it), `exceptions`, `approval`, `spellbook`, the dice of
  rolled scores, and a Quick character's content revision. A sheet saved by this branch still opens
  in the version on main, which ignores those fields.
- **On the device:** drafts under `lootsplit.builder.drafts.v1` and the shelf of finished
  characters under `lootsplit.public-builder.characters.v1`. The one character the earlier page
  kept (`lootsplit.public-builder.last.v1`) is carried onto the shelf, and its old key is removed
  only after the shelf holding it has been written.
- **Old saves** open unchanged and nothing is rewritten until the player saves. Opened in the
  builder, an old character is worked out by today's rules: Review says which version saved it,
  "What changes" lists what will differ, and "Kept from your sheet" lists what stays. A value the
  player changed by hand on the sheet is kept and reported; a value the builder wrote follows the
  build. An old Wizard's prepared spells stand in for the book until the player fills it.
- **Characters saved with a wrong number before this branch** (initiative with Dexterity twice
  on every built character; a 2014 caster's spell DC and attack bonus worked out with
  Intelligence; a Monk's die or speed; a missing improvement) are corrected when their player
  opens Level up / Edit build and saves. For initiative Review says so in words: "Initiative on
  the sheet +6 → +3: an earlier version of the builder counted Dexterity twice." Until then such
  a character's sheet, and a PDF or print made from it after this branch is live, show the
  doubled number. Nothing repairs characters in bulk, and there is no repair preview beyond
  Review's lists (D08). Whether to repair them without the player is the owner's call (section 15).
- **Rollback** is reverting the merge. There is no data to undo. One thing to know: a device that
  used this branch keeps its finished characters on the shelf, which the version on main does not
  read, so after a rollback the page would show none kept on the device until the branch is live
  again. Characters saved to an account are not affected.
- **When a pull request is opened** it needs a `## Footprint` section: a character's sheet is a
  few fields larger (above), and nothing is added to a request path.

## 12. What the builder carries, and what it does not

Counts are the rows in `src/lib/quire/srd/manifest.json` (Open5e v2, CC-BY-4.0).

| Content | 2014 (SRD 5.1) | 2024 (SRD 5.2.1) | Third-party books |
|---|---|---|---|
| Classes with their subclasses | 24 rows: 12 classes, one subclass each | 24 rows: 12 classes, one subclass each | 134 rows |
| Species or races | 13 | 9 | 41 |
| Backgrounds | 1 | 4 | 53 |
| Feats | 1 | 17 | 73 |
| Spells | 319 | 339 | 1,297 |
| Equipment | 237 | 203 | — |

- **Checked by the builder:** the SRD rows above, with the corrections named under R02.
- **Offered and not checked:** third-party books and a campaign's own index. A character that uses
  one is Manual review, never Rules checked.
- **Absent:** everything only in the Player's Handbooks, among it every subclass but the SRD's
  one per class (College of Valor, Circle of the Moon and the rest), most backgrounds and feats,
  and the 2014 variant human. An absent option is not offered; the builder cannot tell a player
  that an option exists elsewhere.
- **In the data but thin:** the 2024 equipment rows have no Arcane Focus or Spellbook entry, so a
  2024 arcane caster buying with gold gets a Component Pouch, and the class Spellbook is a named
  line with no price or weight.

## 13. What is not verified, and what the builder does not claim

- **The handbooks.** Expected values come from the specification's citations and the SRD class
  tables. Where the two could differ from the printed books, that is unverified.
- **Approval and exception records are not proof.** "Campaign approved" and a DM exception are
  written into the character by the builder when the DM's seat saves. The server does not check
  who wrote them, so a file edited by hand could carry them. They are a record for the table, not
  an authorization. Making them trustworthy means keeping them on the server (R04, T01).
- **The campaign side in a shared room** (X12, E07, T05): on a device campaign the campaign's
  record was compared with Review and a repeated save doubled nothing. In a shared room, what
  another player's display shows, the import request with a builder-made character, and a retry
  after a lost answer rest on the app's existing code and tests; they were not walked.
- **Roles:** a guest and a player in a shared room were not walked. The `privacy-reviewer` pass was
  not run.
- **In a browser:** a DM exception for an overspent budget (the exception control is verified on
  point buy).
- **Screen readers, reduced motion, Android:** not exercised.
- **People:** no usability study.
- **Not built:** campaign policy for sources and score methods (R04, P08), forms and companions
  (P04, P05), a preview of who sees the story (O08).
- **Not modelled:** the order levels were taken in, a later class's reduced training, encumbrance,
  off-hand attacks, copying spells, separate uses when two sources grant one spell.

## 14. Words added

The owner's rule (2026-12-12) is to reuse Lootsplitter's words and to say when one is added. These
labels did not exist on main; "DM exception", "Draft", "Undo", "Resume", "Check these", "Still to
choose" and the step names did, and were reused.

- Statuses: Rules conflict, Manual review, Rules checked, Campaign approved.
- Quick: Suggested build, Draw again, New story seed, New suggestion (keeps what you set), Why these
  choices.
- Steps and drafts: Jump to a step, Starting level, Drafts on this device, Draft saved on this
  device, Download draft file.
- A level-up: Happens by itself, You may also, Kept from your sheet.
- Review: What the builder checks, Rules profile, How these numbers are made, Allow as a DM
  exception, Reason (kept with the character), Record the exception.
- The page's shelf: Changed on this device, not saved to your account yet; Save these changes to my
  account; Save mine as a new character; Remove from this device.
- A hand-edited PDF: This PDF was changed by hand, Open as it was saved, Open with the edits.
- Buying: Not enough gold left. Spells: in the spellbook; Spellbook as the heading over a Wizard's
  levelled spells (2026-12-29, with main's "N of M chosen").
- Who approved: "the DM of" a named campaign, or "the DM".

## 15. Next steps, in order

1. **The owner's decisions.** Taken on 2026-12-30 ("Yes. Finish everything"): this branch's
   pull request; more subclasses, read as both of the legal sources put to him on 2026-12-29
   (the third-party books' subclasses with the 2024 classes too, and a subclass the player names
   and writes), in a pull request of their own after this one; then an Android release, since
   the app carries its own copy of the builder. Still his: for the initiative defect, fixed on
   main (#617), whether older characters should be put right without their player (a notice on
   the sheet, or a correction when it is opened), which neither main nor this branch does.
2. **X12 in a shared room:** a builder-made character joins through the import request, with a
   player's window open; compare the room's record with Review, and repeat the request. This
   closes the rest of E07 and T05 and the campaign half of T01.
3. **Trust for approvals:** decide whether approvals and exceptions should live on the server
   (with R04's campaign policy). Until then the words stay a record, as section 13 says.
4. **A DM exception for an overspent budget** in the app audit.
5. **The order of levels** (C01), which also settles the multiclass checks sent to Manual review
   (C05) and later starts (C08); then a later class's training.
6. **A person with a screen reader** on a phone and a desktop, and a usability session (T08).
7. **Android:** 1.21.6 (versionCode 35) follows this branch and the subclasses, through
   `android-release.yml` only.
