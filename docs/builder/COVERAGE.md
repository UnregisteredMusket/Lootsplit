# Character builder review (2026-12-28): coverage tracker

Working copy for the owner's review package (`Lootsplitter_Builder_Requirements.md`: 88 requirements,
60 class fixtures, 12 integration cases). Branch `feature/builder-rules-corrections`, local only:
not pushed, merged or deployed (the brief's instruction). Implementation and verification are
tracked separately. "Verified" means a named automated test passes or a browser check was run;
nothing here is a claim about the private handbooks beyond the tables quoted in the tests.

Baseline: main `27717c84` (the review audited `d15b4bf`). `npm run verify:quick` before and after:
2,854 → 2,872 tests, 0 failures.

## Checkpoint 1: pass 1, the character is right (done unless marked)

| Finding (review) | Still applied at baseline? | Fix | Test (all in `src/lib/character-builder/`) | State |
|---|---|---|---|---|
| Casting ability: 2014 Cleric used INT; 2024 Ranger DEX; 2024 Paladin STR | Yes, and wider: every 2014 caster but the Wizard saved INT | The sheet takes the class's own casting ability (`BuildResult.spellAbility`, `castingAbility`); never the primary-ability text | `corrections.test.ts` (ability asserted by name for 8 classes × 2 editions; DC arithmetic), `baseline.test.ts` | Implemented, verified |
| 2014 Cleric 12 and Warlock 16 improvements missing | Yes | Correction layer `CORE_IMPROVEMENT_LEVELS` merged into SRD class records; all 12 classes × 2 editions checked against the class tables | `corrections.test.ts`, `baseline.test.ts` | Implemented, verified |
| 2014 Monk 5: speed 30 ft, unarmed 1d8 | Yes; speed was also wrong for 2024 Monks and for Barbarians (Fast Movement) | `martialArtsDie` by edition and level; `classSpeedBonus` (Unarmored Movement, Fast Movement); monk weapons are melee only, so a dart keeps 1d4 | `corrections.test.ts` (levels 1, 4, 5, 10, 11, 16, 17, 20), `baseline.test.ts` | Implemented, verified |
| Wizard spellbook: 6 in book, 4 prepared, cantrips apart | Yes (no book existed) | `CharacterBuild.spellbook`, `spellbookSize` (6 + 2 per level), `BuildResult.bookOnly`; the Spells step has "in the spellbook" and "Prepared" ticks; the sheet lists unprepared book spells; Quick fills the book | `corrections.test.ts` (levels 1, 5, 20: 6, 14, 44), browser check at 390 px | Implemented, verified |
| Gold: crossbow with arrows, druidic focus for a Wizard, no spellbook | Yes | `ammunitionFor`, `focusesFor`; a Wizard always has the class Spellbook as a grant, apart from shopping | `corrections.test.ts` (12 classes × 2 editions × 6 seeds) | Implemented, verified |
| 20 arrows priced as 20 lots | Yes for 2024 kits ("20 Arrows" matched "Arrows (20)") | `lotAware`: whole lots become lots; loose counts are priced and weighed per piece | `corrections.test.ts` | Implemented, verified. Downstream ledger totals not yet compared (E03 split/merge/sell: not run) |
| Reminders opened Options (species, class, background) | Yes | `BuildResult.issues` (step id + field id on every reminder); `data-field` on the controls; the builder focuses the control. `stepOf` (English parsing) deleted | `corrections.test.ts` (ids), `public-character-builder-browser-audit.mjs` (focus lands in the species, class and background lists and the name box) | Implemented, verified at 1280 px; not yet checked with a filter typed in, or at phone width |
| Old saves | n/a | Old builds load unchanged. A Wizard build without a book treats its prepared spells as the book and shows one reminder for the rest; nothing is rewritten until the player edits | `rules.test.ts` (updated, stricter) | Implemented, verified. "Reversible repair preview" for affected old sheets: not built |

Baseline suite: `baseline.test.ts`, 480 cells (2 editions × 12 classes × 20 levels), **seeded Quick
path only**, 0 discrepancies against hand-written tables for: proficiency bonus, Hit Dice,
improvements earned, spell slots (full and half casters), Pact Magic, casting ability, Martial Arts
die, Monk speed. The guided path is not run per cell.

## Requirement status (only rows touched so far; every other ID: not started)

| ID | Implementation | Verification |
|---|---|---|
| S02 casting arithmetic | Done for the first casting class | Verified (unit). Multiclass: one ability per sheet still (the sheet model has one `spellAbility`) |
| S04 spellbook | Done (book, prepared, cantrips apart; size by level). Copying spells and ritual marking: not done | Verified (unit, browser) |
| C04 improvements | Schedules complete for core classes | Verified (unit, 480 cells) |
| E03 pack arithmetic | Creation and export done | Partly verified (see above) |
| E04 compatibility | Ammunition and focus pairing in Quick | Verified (unit). Hands, armor training and Strength checks existed already; not re-verified |
| E05 attack rows | Martial Arts die, monk weapons, dart as ranged | Verified (unit) |
| A08 AC and speed | Class speed bonuses added | Verified (unit). Encumbrance and heavy-armor Strength penalty remain a warning only |
| U03 direct repairs | Step and field ids, focus | Verified (unit, browser at 1280) |
| T03 exhaustive baseline | Quick path, table-fixed values | 480/480 cells pass; guided path and subclass milestones not run |
| Q03 independent checks | Tests carry their own tables | In place for the items above |

## Not started (next, in the brief's order)

- Pass 1 remainder: draft autosave and resume (D01–D03), stale revision and failed-save handling
  (the five "unconfirmed checks"), PDF edit reconciliation (D05, X11), output labels, per-source
  casting for multiclass (S01, S05–S07), a single budget check across purchase controls (E02).
- Pass 2: first-screen layout, phone step menu and bottom strip, live summary with breakdowns,
  class-first grouping, change previews and undo, Quick locks and selective rerolls.
- Pass 3: validation states (Draft, Rules conflict, Manual review, Rules checked, DM exception,
  Campaign approved), source inventory, multiclass prerequisites in order.
- Pass 4: the 60 class fixtures and 12 integration cases as named tests (several are covered in
  substance above: 14-07, 14-08 improvements, 14-16/17 die and speed, 14-34, 24-13, 24-15, 24-23,
  X08), viewport and zoom checks, before-and-after screens.

## Gaps and cautions

- The private handbooks are not in this workspace. Tables in the tests are the ones the review
  quotes plus the SRD 5.1 / 5.2.1 class tables; book-only options are unverified.
- 2024 item data has no Arcane Focus or Spellbook rows, so a 2024 arcane caster buying with gold
  gets a Component Pouch, and the class Spellbook is a named line without price or weight.
- Help text (`src/lib/help/`) is claimed by the other chat's copy rewrite, so the spellbook and
  reminder changes are not described in Help yet. A website changelog note is also still to add.
- Android: untested.
