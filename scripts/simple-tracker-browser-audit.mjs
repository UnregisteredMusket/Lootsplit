// The simple battle tracker (owner, 2026-12-21, after running a real game), in a disposable
// device campaign seeded with the synthetic "Wayfarers" fixture:
// - while an encounter runs the screen is the tracker alone; the rest of the Encounters screen
//   is under "Encounter tools", one tap away, and that choice is remembered;
// - the DM picks anyone in the list at any time and edits them; Next turn only moves the marker
//   (whoever is open stays open); there is no creature-by-creature Current turn screen;
// - a creature added from the index shows its ability scores with modifiers, as does a party
//   character (from the sheet), in the list's panel;
// - a lasting effect is set up in a box (condition blocks, a bar for up to 20 turns, dice blocks,
//   a modifier, Confirm or X); at the start of the next
//   round it is due, the row says so, and picking the subject brings a pop-up where the DM types
//   what was rolled; it ends by itself when its rounds run out;
// - a turn order that had not been saved when the page reloaded is put back from this device;
// - the turn bar says whether the tracker is saved.
// Never targets a real campaign.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { expect } from "playwright/test";
import { continueIntoApp, openApplication } from "./title-screen-navigation.mjs";
import { autoAnswerThemedDialogs } from "./themed-dialogs.mjs";
import { buildWayfarers } from "./product-screenshot-fixture.mjs";

const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
if (!["localhost", "127.0.0.1"].includes(new URL(origin).hostname))
  throw Error("The simple tracker audit changes a disposable campaign; run it only locally.");
const out = `${process.env.AUDIT_RESULTS_DIR || "test-results"}/simple-tracker`;
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox"] });
const table = buildWayfarers();
const party = table.purses.filter((p) => p.kind === "character" && p.sheet);
const hero = party[0];

try {
  for (const view of [
    { width: 390, height: 844 },
    { width: 1366, height: 900 },
  ]) {
    const label = `${view.width}px`;
    const phone = view.width < 1000;
    const context = await browser.newContext({ viewport: view, isMobile: phone, hasTouch: phone, reducedMotion: "reduce", serviceWorkers: "block" });
    await context.addInitScript(() => {
      localStorage.setItem("quire.guide.offer.v3", "seen");
      localStorage.setItem("lootsplit.audit.run-view-default", "1"); // the untouched default: the tracker alone
      if (!sessionStorage.getItem("audit.prefs")) {
        sessionStorage.setItem("audit.prefs", "1");
        const prefs = JSON.parse(localStorage.getItem("quire.prefs.v1") || "{}");
        localStorage.setItem("quire.prefs.v1", JSON.stringify({ ...prefs, compassHome: false }));
      }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(45000);
    await autoAnswerThemedDialogs(page);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await openApplication(page, origin + "/", { waitUntil: "networkidle" });
    await page.evaluate(async (t) => {
      const { applyCloudTable } = await import("/src/lib/quire/economy.ts");
      await applyCloudTable(t);
    }, table);
    await page.goto(origin + "/encounters");
    await continueIntoApp(page);
    await page.getByRole("button", { name: "New encounter", exact: true }).click();
    await page.getByRole("button", { name: "Import party members to encounter", exact: true }).first().click();
    await page.getByRole("group", { name: "Import party members to encounter", exact: true }).getByRole("button", { name: "Import", exact: true }).click();
    // A creature from the index: it brings its ability scores.
    await page.locator(".encounter-index-quick > summary").click();
    await page.locator(".encounter-index-quick-search input").first().fill("Goblin");
    await page.locator(".encounter-index-quick-search").getByRole("button").first().click();
    await page.getByRole("button", { name: "Add Goblin", exact: true }).first().click(); // several books have one; SRD 5.1's leads
    const names = [...party.map((p) => p.name), "Goblin"];
    await page.locator(".encounter-initiative-list > summary").click();
    for (const [i, name] of names.entries()) await page.getByLabel(`Initiative for ${name}`, { exact: true }).fill(String(30 - i * 2));
    await page.locator(".encounter-initiative-list > summary").click();
    await page.getByRole("button", { name: "Sort initiative", exact: true }).click();
    // Before the encounter starts, an opened combatant shows its scores too.
    const goblinCard = page.locator("details.encounter-combatant", { hasText: "Goblin" });
    await goblinCard.locator("summary.combat-summary").click();
    await expect(goblinCard.locator(".turn-abilities")).toContainText("DEX14 (+2)");
    await page.getByRole("button", { name: "Start encounter", exact: true }).click();

    // --- The screen is the tracker alone.
    const tracker = page.locator(".run-tracker");
    await tracker.waitFor();
    await expect(page.locator(".encounter-editor")).toHaveClass(/is-running tools-closed/);
    const rows = tracker.locator(".run-row");
    await expect(rows).toHaveCount(names.length);
    await expect(page.getByRole("tab", { name: "Current turn" })).toHaveCount(0);
    for (const hidden of ["Save encounter", "Sort initiative", "Battle tracker", "Loot & rewards", "New encounter"])
      await expect(page.getByRole("button", { name: hidden, exact: true }), `${label}: ${hidden} is under Encounter tools`).toBeHidden();
    await expect(page.locator(".run-strip strong")).not.toHaveText("");
    await expect(page.getByRole("button", { name: "Conclude & review loot", exact: true })).toBeVisible();
    const tools = page.getByRole("button", { name: "Encounter tools", exact: true });
    await tools.click();
    for (const shown of ["Save encounter", "Sort initiative", "Loot & rewards"])
      await expect(page.getByRole("button", { name: shown, exact: true }).first(), `${label}: ${shown} comes back`).toBeVisible();
    await expect(tools).toHaveAttribute("aria-expanded", "true");
    await tools.click();
    await expect(page.getByRole("button", { name: "Save encounter", exact: true })).toBeHidden();
    assert.equal(await page.evaluate(() => localStorage.getItem("lootsplit.encounter.run-tools")), "closed");

    // --- Pick anyone, at any time; Next turn only moves the marker.
    const row = (name) => tracker.locator(".run-item", { has: page.locator(".run-name strong", { hasText: new RegExp(`^${name}$`) }) });
    const next = tracker.getByRole("button", { name: "Next turn", exact: true });
    const goblin = row("Goblin");
    await goblin.locator(".run-row").click();
    await expect(goblin.locator(".run-panel .turn-abilities")).toContainText("STR8 (−1)");
    await expect(goblin.locator(".run-panel .turn-abilities")).toContainText("DEX14 (+2)");
    // The panel's parts: HP first, then Conditions, then what the creature can do.
    const part = (r, name) => r.locator(".run-panel").getByRole("tab", { name, exact: true }).click();
    await expect(goblin.locator(".run-panel").getByRole("tab")).toHaveText(["HP", "Conditions", "Attacks & features"]);
    await part(goblin, "Attacks & features");
    await expect(goblin.locator(".run-reference")).toContainText("Scimitar +4 to hit · 1d6+2 slashing reach 5 ft.");
    await expect(goblin.locator(".run-reference")).toContainText("Nimble Escape. The goblin can take the Disengage or Hide action");
    await page.screenshot({ path: `${out}/${label}-panel.png` });
    await goblin.getByRole("button", { name: "Close", exact: true }).click();
    await expect(goblin.locator(".run-panel")).toHaveCount(0);
    // The arrow opens the creature in place: scores, attacks, features, as the index has them.
    const arrow = goblin.getByRole("button", { name: "Attacks and features of Goblin", exact: true });
    await arrow.click();
    const info = goblin.locator(".run-info");
    await expect(info.locator(".turn-abilities")).toContainText("STR8 (−1)");
    const attacks = info.getByRole("group", { name: "Attacks", exact: true });
    await expect(attacks.locator(".info-row").first()).toContainText("Scimitar");
    await expect(attacks.locator(".info-row").first()).toContainText("reach 5 ft.");
    await expect(attacks.locator(".info-row").first()).toContainText("+4 · 1d6+2 slashing");
    await expect(attacks.locator(".info-row").nth(1)).toContainText("+4 · 1d6+2 piercing");
    await expect(info.getByRole("group", { name: "Features", exact: true })).toContainText("Nimble Escape. The goblin can take the Disengage or Hide action");
    await expect(info.locator(".run-reference-about")).toContainText("Speed 30 ft.");
    await expect(info.locator(".run-info-buttons button")).toHaveText(["Damage", "Heal", "Add lasting effect"]);
    await info.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: `${out}/${label}-enemy.png` });
    // Damage there, or the row's HP, opens the number pad: big keys, then Damage or Heal.
    const pad = page.getByRole("dialog", { name: "HP of Goblin", exact: true });
    await info.getByRole("button", { name: "Damage", exact: true }).click();
    await expect(pad.getByRole("button", { name: "Damage", exact: true })).toBeDisabled(); // nothing typed
    await pad.getByRole("button", { name: "3", exact: true }).click();
    await pad.getByRole("button", { name: "9", exact: true }).click();
    await expect(pad.locator("output")).toHaveText("39");
    await pad.getByRole("button", { name: "Delete the last digit", exact: true }).click();
    await pad.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(pad.locator("output")).toHaveText("0");
    await pad.getByRole("button", { name: "2", exact: true }).click();
    await page.screenshot({ path: `${out}/${label}-pad.png` });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: the pad fits the screen`);
    await pad.getByRole("button", { name: "Damage", exact: true }).click();
    await expect(pad).toHaveCount(0);
    await expect(goblin.locator(".run-hp")).toContainText("5 / 7");
    await goblin.locator(".run-hp").click();
    await page.keyboard.type("2"); // a keyboard works too
    await pad.getByRole("button", { name: "Heal", exact: true }).click();
    await expect(goblin.locator(".run-hp")).toContainText("7 / 7");
    await goblin.locator(".run-hp").click();
    await pad.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(pad).toHaveCount(0);
    // Enter follows the operation the pad was opened with (desktop review C01). The goblin is
    // at 7 of 7; bring it to 3 of 7, the review's wounded target.
    await info.getByRole("button", { name: "Damage", exact: true }).click();
    await expect(pad.locator(".hp-pad-amount span")).toHaveText("Damage"); // the pad names its operation
    await expect(pad.locator(".hp-pad-buttons .run-damage")).toHaveClass(/is-chosen/);
    await page.keyboard.type("4");
    await page.keyboard.press("Enter");
    await expect(pad).toHaveCount(0);
    await expect(goblin.locator(".run-hp")).toContainText("3 / 7");
    // Heal, 2, Enter: one adjustment of +2. It used to take the damage path.
    await info.getByRole("button", { name: "Heal", exact: true }).click();
    await expect(pad.locator(".hp-pad-amount span")).toHaveText("Heal");
    await expect(pad.locator(".hp-pad-buttons .run-heal")).toHaveClass(/is-chosen/);
    await page.keyboard.type("2");
    await page.screenshot({ path: `${out}/${label}-pad-heal.png` });
    await page.keyboard.press("Enter");
    await expect(pad).toHaveCount(0);
    await expect(goblin.locator(".run-hp")).toContainText("5 / 7");
    // Damage, 2, Enter: one adjustment of -2.
    await info.getByRole("button", { name: "Damage", exact: true }).click();
    await page.keyboard.type("2");
    await page.keyboard.press("Enter");
    await expect(goblin.locator(".run-hp")).toContainText("3 / 7");
    // Heal, 2, Escape: back at the row, nothing changed.
    await info.getByRole("button", { name: "Heal", exact: true }).click();
    await page.keyboard.type("2");
    await page.keyboard.press("Escape");
    await expect(pad).toHaveCount(0);
    await expect(goblin.locator(".run-hp")).toContainText("3 / 7");
    // The row's HP opens the pad with no operation: Enter changes nothing and asks for one.
    await goblin.locator(".run-hp").click();
    await expect(pad.locator(".hp-pad-amount span")).toHaveText("HP adjustment");
    await expect(pad.locator(".hp-pad-buttons .is-chosen")).toHaveCount(0);
    await page.keyboard.type("2");
    await page.keyboard.press("Enter");
    await expect(pad).toHaveCount(1);
    await expect(pad.locator(".hp-pad-ask")).toHaveText("Choose Damage or Heal.");
    await expect(goblin.locator(".run-hp")).toContainText("3 / 7");
    // A focused button acts for itself, once: Heal here, and the key handler adds no damage.
    await pad.getByRole("button", { name: "Heal", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(pad).toHaveCount(0);
    await expect(goblin.locator(".run-hp")).toContainText("5 / 7");
    // A number key that was just clicked keeps the focus; Enter is still the pad's, and the
    // digit is not typed a second time.
    await info.getByRole("button", { name: "Heal", exact: true }).click();
    await pad.getByRole("button", { name: "2", exact: true }).click();
    await page.keyboard.press("Enter");
    await expect(pad).toHaveCount(0);
    await expect(goblin.locator(".run-hp")).toContainText("7 / 7");
    await arrow.click(); // it folds away
    await expect(info).toHaveCount(0);
    await goblin.locator(".run-row").click(); // the panel again
    await next.click(); // nobody -> the first in the order
    await expect(row(hero.name).locator(".run-row")).toHaveClass(/is-active/);
    await expect(goblin.locator(".run-row")).toHaveAttribute("aria-expanded", "true"); // still open
    await expect(row(hero.name).locator(".run-row")).toHaveAttribute("aria-expanded", "false");
    // The coming turns, pinned at the top: who is up first, the next round marked where it begins.
    const strip = tracker.getByRole("group", { name: "Coming turns", exact: true });
    await expect(strip.locator(".run-turnchip").first()).toHaveClass(/is-now/);
    await expect(strip.locator(".run-turnchip").first()).toContainText("Current turn");
    await expect(strip.locator(".run-turnchip")).toHaveCount(names.length);
    await expect(strip.locator(".run-turnstrip-round")).toHaveCount(0); // the first in the order is up: the whole round is ahead

    // --- A lasting effect, set up in a box: condition blocks, a bar for the turns, dice blocks,
    // a modifier, then Confirm or the X.
    const lasting = goblin.getByRole("group", { name: "Lasting effects", exact: true });
    const setup = page.getByRole("dialog", { name: "Lasting effect on Goblin", exact: true });
    await part(goblin, "Conditions");
    await lasting.getByRole("button", { name: "Add lasting effect", exact: true }).click();
    await expect(setup.getByRole("group", { name: "Conditions", exact: true }).getByRole("button")).toHaveCount(16);
    await expect(setup.getByRole("group", { name: "Dice", exact: true }).getByRole("button")).toHaveText(["d4", "d6", "d8", "d10", "d12", "d20", "d100"]);
    await expect(setup.getByRole("button", { name: "Confirm", exact: true })).toBeDisabled(); // nothing picked yet
    await setup.getByRole("button", { name: "Poisoned", exact: true }).click();
    await setup.getByRole("button", { name: "Cancel", exact: true }).click(); // the X
    await expect(setup).toHaveCount(0);
    await expect(lasting.locator(".run-effect")).toHaveCount(0);
    await lasting.getByRole("button", { name: "Add lasting effect", exact: true }).click();
    await expect(setup.getByRole("button", { name: "Poisoned", exact: true })).toHaveAttribute("aria-pressed", "false"); // a clean box each time
    const turns = setup.getByRole("slider", { name: "Turns", exact: true });
    assert.deepEqual([await turns.getAttribute("min"), await turns.getAttribute("max")], ["1", "20"]);
    await turns.fill("2");
    // Picking a die asks how many of it; the block then reads that number.
    const count = page.getByRole("dialog", { name: "Number of d6", exact: true });
    await setup.getByRole("button", { name: "d6", exact: true }).click();
    await expect(count.getByLabel("Number of d6", { exact: true })).toHaveValue(""); // a blank box
    await count.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(setup.getByRole("button", { name: "d6", exact: true })).toHaveAttribute("aria-pressed", "false");
    await setup.getByRole("button", { name: "d6", exact: true }).click();
    await count.getByLabel("Number of d6", { exact: true }).fill("2");
    await page.screenshot({ path: `${out}/${label}-count.png` });
    await count.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(count).toHaveCount(0);
    await expect(setup.getByRole("button", { name: "2d6", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(setup.getByRole("group", { name: "Dice", exact: true }).getByRole("button")).toHaveText(["d4", "2d6", "d8", "d10", "d12", "d20", "d100"]);
    await setup.getByLabel("Modifier", { exact: true }).fill("2");
    await expect(setup.locator(".effect-setup-summary")).toHaveText("2d6+2 Damage, 2 turns");
    // A condition on its own deals no damage: the dice and the modifier grey out and are left out.
    const dice = setup.getByRole("group", { name: "Dice", exact: true });
    await setup.getByRole("button", { name: "Poisoned", exact: true }).click();
    await expect(dice.getByRole("button", { name: "2d6", exact: true })).toBeDisabled();
    await expect(setup.getByLabel("Modifier", { exact: true })).toBeDisabled();
    await expect(setup.locator(".effect-setup-summary")).toHaveText("Poisoned, 2 turns");
    // With a damage type as well, the amount is back as it was set.
    const kinds = setup.getByRole("group", { name: "Damage types", exact: true });
    await expect(kinds.getByRole("button")).toHaveText(["Acid", "Bludgeoning", "Cold", "Fire", "Force", "Lightning", "Necrotic", "Piercing", "Poison", "Psychic", "Radiant", "Slashing", "Thunder"]);
    await kinds.getByRole("button", { name: "Poison", exact: true }).click();
    await expect(dice.getByRole("button", { name: "2d6", exact: true })).toBeEnabled();
    await expect(setup.locator(".effect-setup-summary")).toHaveText("2d6+2 Poison, Poisoned, 2 turns");
    await setup.getByRole("button", { name: "Poisoned", exact: true }).click();
    await kinds.getByRole("button", { name: "Poison", exact: true }).click();
    await kinds.getByRole("button", { name: "Fire", exact: true }).click();
    await expect(setup.locator(".effect-setup-summary")).toHaveText("2d6+2 Fire, 2 turns");
    // The two kinds are told apart by colour.
    const edge = (group, name) => group.getByRole("button", { name, exact: true }).evaluate((el) => getComputedStyle(el).borderColor);
    assert.notEqual(await edge(kinds, "Acid"), await edge(setup.getByRole("group", { name: "Conditions", exact: true }), "Blinded"), `${label}: damage types and conditions differ in colour`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: the box fits the screen`);
    await page.screenshot({ path: `${out}/${label}-setup.png` });
    await setup.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(setup).toHaveCount(0);
    await expect(lasting.locator(".run-effect")).toHaveText(/2d6\+2 Fire, 2 turns left/);
    await expect(goblin.locator(".run-row .run-effects")).toHaveText("2d6+2 Fire · 2"); // a badge on the row, red for damage
    await expect(goblin.locator(".run-row .run-effects")).toHaveClass(/is-damage/);
    await goblin.getByRole("button", { name: "Close", exact: true }).click();
    // The hero is stunned for one turn: a condition with nothing to roll.
    await row(hero.name).locator(".run-row").click();
    await part(row(hero.name), "Conditions");
    await row(hero.name).getByRole("button", { name: "Add lasting effect", exact: true }).click();
    const heroSetup = page.getByRole("dialog", { name: `Lasting effect on ${hero.name}`, exact: true });
    await heroSetup.getByRole("button", { name: "Stunned", exact: true }).click();
    await heroSetup.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(row(hero.name).locator(".run-row .run-effects")).toHaveText("Stunned · 1");
    await expect(row(hero.name).locator(".run-row .run-effects")).not.toHaveClass(/is-damage/);
    await part(row(hero.name), "HP");
    // The hero's panel reads their character sheet.
    await expect(row(hero.name).locator(".run-panel .turn-abilities")).toContainText(`DEX${hero.sheet.scores.dex}`);
    await part(row(hero.name), "Character sheet");
    await expect(row(hero.name).locator(".run-reference")).toContainText("Saving throws");
    await expect(row(hero.name).getByRole("group", { name: "Spell slots", exact: true })).toBeVisible();
    await row(hero.name).getByRole("button", { name: "Close", exact: true }).click();

    // --- Nothing is due inside the round; at the start of the next it is, and the row says so.
    const dialog = page.getByRole("dialog", { name: /^Lasting effects on / });
    for (let i = 1; i < names.length; i++) await next.click(); // to the last in the order
    await expect(tracker.locator(".encounter-turn-round")).toContainText("Round 1");
    await expect(goblin.locator(".run-effects")).not.toHaveClass(/is-due/);
    await goblin.locator(".run-row").click();
    await expect(dialog).toHaveCount(0);
    await goblin.getByRole("button", { name: "Close", exact: true }).click();
    await next.click(); // round 2
    await expect(tracker.locator(".encounter-turn-round")).toContainText("Round 2");
    await expect(tracker.locator(".run-said")).toHaveText(new RegExp(`^Round 2\\. Lasting effects are due on .*Goblin`));
    await expect(goblin.locator(".run-effects")).toHaveClass(/is-due/);
    await expect(goblin.locator(".run-effects")).toContainText("Due: 2d6+2 Fire");
    await expect(tracker.getByRole("group", { name: "Due this round", exact: true })).toContainText("Due this round: 2");
    await expect(tracker.getByRole("group", { name: "Due this round", exact: true })).toContainText("Goblin: 2d6+2 Fire");
    await expect(strip.locator(".run-turnstrip-round")).toHaveCount(0);
    // Picking the subject brings the pop-up; the DM types what was rolled.
    await goblin.locator(".run-row").click();
    await expect(dialog).toHaveAccessibleName("Lasting effects on Goblin");
    await expect(dialog).toContainText("Fire: roll 2d6+2. 2 turns left, this one included.");
    await expect(dialog.getByRole("button", { name: "Apply damage", exact: true })).toBeDisabled();
    await dialog.getByLabel("Damage rolled", { exact: true }).fill("4");
    await dialog.getByRole("button", { name: "Apply damage", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(goblin.locator(".run-hp")).toContainText("3 / 7");
    await expect(goblin.locator(".run-row .run-effects")).toHaveText("2d6+2 Fire · 1");
    await expect(goblin.locator(".run-badges")).toContainText("Bloodied"); // at half or fewer: a label only
    await goblin.getByRole("button", { name: "Close", exact: true }).click();
    // A condition with nothing to roll: one tap, and it ends when its rounds are over.
    await row(hero.name).locator(".run-row").click();
    await expect(dialog).toContainText("Stunned. This is its last turn.");
    await page.screenshot({ path: `${out}/${label}-effect.png` });
    await dialog.getByRole("button", { name: "It ends", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(row(hero.name).locator(".run-row .run-effects")).toHaveCount(0);
    await row(hero.name).getByRole("button", { name: "Close", exact: true }).click();
    // "Later" leaves it due; the last round ends the effect; Undo brings a step back.
    for (let i = 0; i < names.length; i++) await next.click(); // round 3
    await expect(tracker.locator(".encounter-turn-round")).toContainText("Round 3");
    await goblin.locator(".run-row").click();
    await dialog.getByRole("button", { name: "Later", exact: true }).click();
    await expect(goblin.locator(".run-row .run-effects")).toHaveClass(/is-due/);
    await part(goblin, "Conditions");
    await goblin.getByRole("button", { name: "Deal with it", exact: true }).click();
    await expect(dialog).toContainText("This is its last turn.");
    await dialog.getByRole("button", { name: "No damage", exact: true }).click();
    await expect(goblin.locator(".run-row .run-effects")).toHaveCount(0);
    await expect(goblin.locator(".run-hp")).toContainText("3 / 7");
    await tracker.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(goblin.locator(".run-row .run-effects")).toContainText("2d6+2 Fire · 1");

    // --- Saved, and said so where it is always in sight.
    await expect(tracker.locator(".run-save")).toHaveText("Saved", { timeout: 20000 });

    // --- A reload before the save lands loses nothing: the tracker is put back from the device.
    const active = () => tracker.locator(".run-row.is-active .run-name strong").innerText();
    const before = await active();
    await next.click();
    const moved = await active();
    assert.notEqual(moved, before);
    await expect(tracker.locator(".run-save")).not.toHaveText("Saved");
    assert.ok(await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("lootsplit.encounter.unsaved."))), `${label}: kept on the device`);
    await page.reload();
    await continueIntoApp(page);
    await tracker.waitFor(); // the running encounter opens by itself
    await expect(tracker.locator(".run-row.is-active .run-name strong")).toHaveText(moved);
    await expect(page.locator(".run-strip")).toContainText("put back as it stood on this device");
    await expect(tracker.locator(".encounter-turn-round")).toContainText("Round 3");
    await expect(goblin.locator(".run-hp")).toContainText("3 / 7");
    await expect(tracker.locator(".run-save")).toHaveText("Saved", { timeout: 20000 });
    await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("lootsplit.encounter.unsaved.")).length)).toBe(0);

    await page.screenshot({ path: `${out}/${label}.png`, fullPage: true });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: no sideways scroll`);
    const small = await tracker.locator("button:visible").evaluateAll((els) =>
      els.map((el) => ({ text: el.textContent?.trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) })).filter((b) => b.h < 44),
    );
    assert.deepEqual(small, [], `${label}: controls under 44px`);
    assert.deepEqual(errors, [], `${label}: page errors`);
    console.log(`simple-tracker ${label}: ok`);
    await context.close();
  }
  console.log("Simple tracker browser audit passed.");
} finally {
  await browser.close();
}
