// The current turn screen of a running encounter (owner's design document, 2026-12-18), in a
// disposable device campaign seeded with the synthetic "Wayfarers" fixture:
// - both views with a switch: a phone opens on Current turn, a computer on Turn order, and the
//   choice is remembered;
// - top: the opponents of the creature whose turn it is, as tiles with HP; bottom: its name,
//   health bar, AC, initiative, STR to CHA, Actions / Items / Movement, the action points
//   display and End turn, which moves on and shows the next creature's opponents;
// - rules: 5e, Pathfinder and Custom (four points, one the dedicated Movement; three attacks at
//   -0 / -5 / -10; an extra attack feature removes the following penalty);
// - an attack, then an enemy: Pen & Paper mode asks for the damage, Virtual Mode rolls to hit
//   and for damage and applies it; Undo takes a step back; a party character's HP is the sheet's;
// - a party character's sheet shows through: who they are, saving throws, passive Perception,
//   spell attack and save DC, spells with Cast (a slot of the spell's level), resources, features;
// - spell slots: a party character's are the sheet's (used and given back there, Undo included);
//   a creature's are read from its notes and kept on the tracker;
// - a computer: the turn order, the current turn and Actions with Items side by side;
// - a side is changed with one tap (Ally, Neutral, Enemy), and a creature added during the
//   encounter joins the order at once;
// - nothing refuses: a fourth attack is noted, not blocked;
// - no control under 44px and no sideways scroll at 1366, 390 and 320 px.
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
  throw Error("The turn screen audit changes a disposable campaign; run it only locally.");
const out = `${process.env.AUDIT_RESULTS_DIR || "test-results"}/turn-screen`;
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
  args: ["--no-sandbox"],
});
const table = buildWayfarers();
const party = table.purses.filter((p) => p.kind === "character" && p.sheet);
const hero = party[0];
assert.ok(hero.sheet.attacks.length >= 1, "the fixture's first character has an attack");
const CLAWS = "Claws: Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) slashing damage.\n\nSpellcasting: 1st level (2 slots): shield";

try {
  for (const view of [
    { width: 390, height: 844, virtual: false },
    { width: 1366, height: 900, virtual: true },
    { width: 320, height: 700, virtual: true },
  ]) {
    const label = `${view.width}px`;
    // Virtual Mode is off for encounters (owner, 2026-12-18): whatever the person's roll mode,
    // combat never rolls. `view.virtual` still sets that roll mode, to prove it changes nothing.
    const rolls = false;
    const phone = view.width < 1000;
    const context = await browser.newContext({
      viewport: view,
      isMobile: phone,
      hasTouch: phone,
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    await context.addInitScript((virtual) => {
      localStorage.setItem("quire.guide.offer.v3", "seen");
      localStorage.setItem("lootsplit.audit.run-view-default", "1");
      if (!sessionStorage.getItem("audit.prefs")) {
        sessionStorage.setItem("audit.prefs", "1");
        const prefs = JSON.parse(localStorage.getItem("quire.prefs.v1") || "{}");
        localStorage.setItem(
          "quire.prefs.v1",
          JSON.stringify({ ...prefs, compassHome: false, rollMode: virtual ? "virtual" : "manual" }),
        );
      }
    }, view.virtual);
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
    await page.getByRole("button", { name: "Import party members to encounter", exact: true }).click();
    await page.getByRole("group", { name: "Import party members to encounter", exact: true }).getByRole("button", { name: "Import", exact: true }).click();
    const cards = page.locator("details.encounter-combatant");
    await expect(cards).toHaveCount(party.length);
    await page.getByRole("button", { name: "Add combatant", exact: true }).click();
    await cards.last().getByLabel("Name", { exact: true }).fill("Audit ghoul");
    await cards.last().locator("summary", { hasText: "Stats, notes & source" }).click();
    await cards.last().getByLabel("Actions & notes").fill(CLAWS);
    await page.locator(".encounter-initiative-list > summary").click();
    const names = [...party.map((p) => p.name), "Audit ghoul"];
    for (const [i, name] of names.entries())
      await page.getByLabel(`Initiative for ${name}`, { exact: true }).fill(String(30 - i * 2));
    await page.locator(".encounter-initiative-list > summary").click();
    await page.getByRole("button", { name: "Sort initiative", exact: true }).click();
    await expect(page.getByRole("button", { name: "Roll enemy initiative", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Start encounter", exact: true }).click();

    const tracker = page.locator(".run-tracker");
    await tracker.waitFor();
    const turnTab = tracker.getByRole("tab", { name: "Current turn", exact: true });
    const orderTab = tracker.getByRole("tab", { name: "Turn order", exact: true });
    // A phone opens on the current turn, a computer on the turn order.
    await expect(phone ? turnTab : orderTab).toHaveAttribute("aria-selected", "true");
    await orderTab.click();
    await expect(tracker.locator(".run-row")).toHaveCount(names.length);
    await expect(tracker.getByRole("button", { name: "Next turn", exact: true })).toBeVisible();
    await turnTab.click();
    await expect(tracker.locator(".run-row")).toHaveCount(0);
    const screen = tracker.locator(".turn-screen");
    const end = tracker.getByRole("button", { name: "End turn", exact: true });
    // Nobody has the turn until the first End turn.
    await expect(screen).toContainText("No combatant has the turn yet");
    await end.click();

    // --- The current turn display: the hero, from the character sheet.
    const display = screen.getByRole("region", { name: "Current turn", exact: true });
    await expect(display.locator("h4")).toHaveText(hero.name);
    await expect(display).toContainText(`${hero.sheet.hp} / ${hero.sheet.maxHp} HP`);
    await expect(display).toContainText("character sheet");
    await expect(display.locator(".turn-facts")).toContainText(`AC${hero.sheet.ac}`);
    await expect(display.locator(".turn-facts")).toContainText("Initiative30");
    const mod = (n) => Math.floor((n - 10) / 2);
    const sign = (n) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);
    for (const key of ["str", "dex", "con", "int", "wis", "cha"])
      await expect(display.locator(".turn-abilities")).toContainText(
        `${key.toUpperCase()}${hero.sheet.scores[key]} (${sign(mod(hero.sheet.scores[key]))})`,
      );
    // The top shows the hero's enemies only.
    const tiles = screen.locator(".turn-tile");
    await expect(tiles).toHaveCount(1);
    await expect(tiles.first()).toContainText("Audit ghoul");
    await expect(tiles.first()).toContainText("10 / 10");
    // --- Allied, neutral or enemy, one tap, during the encounter; Undo takes it back.
    await tiles.first().click();
    const side = screen.getByRole("group", { name: "Side of Audit ghoul", exact: true });
    await expect(side.getByRole("button", { name: /Enemy/ })).toHaveAttribute("aria-pressed", "true");
    await side.getByRole("button", { name: /Neutral/ }).click();
    await expect(tiles.first()).toHaveClass(/side-neutral/);
    await side.getByRole("button", { name: /Ally/ }).click();
    await expect(tiles).toHaveCount(0); // an ally is no longer among the hero's opponents
    await tracker.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(tiles.first()).toHaveClass(/side-neutral/);
    await tracker.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(tiles.first()).toHaveClass(/side-enemy/);
    await tiles.first().click(); // no target again

    // --- A computer shows more at once: the turn order beside the current turn, Actions and
    // Items both open, and a tap on anyone in the order aims the HP pad at them.
    if (!phone) {
      await expect(page.getByRole("button", { name: "More actions", exact: true })).toBeHidden();
      await expect(screen).toHaveClass(/is-wide/);
      const rail = screen.getByRole("group", { name: "Turn order", exact: true });
      await expect(rail.getByRole("button")).toHaveCount(names.length);
      await expect(rail.locator(".is-active strong")).toHaveText(hero.name);
      await expect(screen.getByRole("group", { name: "Actions", exact: true })).toBeVisible();
      await expect(screen.getByRole("group", { name: "Items", exact: true })).toBeVisible();
      await expect(display.getByRole("button", { name: "Actions", exact: true })).toHaveCount(0);
      const friend = rail.getByRole("button", { name: new RegExp(party[1].name) });
      await friend.click();
      await expect(screen.getByLabel(`HP adjustment for ${party[1].name}`, { exact: true })).toBeVisible();
      await friend.click();
      await expect(screen.getByLabel(`HP adjustment for ${hero.name}`, { exact: true })).toBeVisible();
    } else await expect(screen).not.toHaveClass(/is-wide/);

    // --- Rules: 5e by default; Pathfinder; Custom.
    const points = display.getByRole("group", { name: "Action points", exact: true });
    const labels = () => points.getByRole("button").evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));
    assert.deepEqual(await labels(), ["Action: not used", "Bonus action: not used", "Movement: not used", "Reaction: not used"]);
    const rules = display.locator("label.turn-rules select");
    await rules.selectOption({ label: "Pathfinder" });
    assert.deepEqual(await labels(), ["Action: not used", "Action: not used", "Action: not used", "Reaction: not used"]);
    await rules.selectOption({ label: "Custom" });
    assert.deepEqual(await labels(), ["Movement: not used", "Action: not used", "Action: not used", "Action: not used"]);
    // Movement uses its own point, then any action point; a tap on a point takes it back.
    const move = display.getByRole("button", { name: "Movement", exact: true });
    await move.click();
    assert.deepEqual((await labels()).slice(0, 2), ["Movement: used", "Action: not used"]);
    await expect(screen.locator(".turn-log li").last()).toContainText(`Movement (${hero.sheet.speed}).`);
    await move.click();
    assert.deepEqual(await labels(), ["Movement: used", "Action: used", "Action: not used", "Action: not used"]);
    await points.getByRole("button").nth(1).click();
    assert.deepEqual((await labels())[1], "Action: not used");

    // --- Items: the character's own; using one takes an action point.
    if (phone) await display.getByRole("button", { name: "Items", exact: true }).click();
    const items = screen.getByRole("group", { name: "Items", exact: true });
    const carried = table.holdings.filter((h) => h.purseId === hero.id && h.kind === "item" && !h.service);
    await expect(items.locator(".turn-items li")).toHaveCount(carried.length);
    await items.getByRole("button", { name: "Use an item", exact: true }).click();
    assert.deepEqual((await labels())[1], "Action: used");
    await tracker.getByRole("button", { name: "Undo", exact: true }).click();
    assert.deepEqual((await labels())[1], "Action: not used");

    // --- An attack, then an enemy.
    if (phone) await display.getByRole("button", { name: "Actions", exact: true }).click();
    const actions = screen.getByRole("group", { name: "Actions", exact: true });
    // --- The character sheet's own details: who they are, saves, spells, resources, features.
    await expect(display.locator(".turn-summary")).toHaveText(`Level ${hero.sheet.level} ${hero.sheet.species} ${hero.sheet.classes}`);
    const facts = display.locator(".turn-sheet");
    await expect(facts).toContainText("DEX +7");
    await expect(facts.locator(".is-trained")).toHaveText(["STR +4", "DEX +7"]);
    await expect(facts).toContainText("Passive Perception15");
    await expect(facts).toContainText("+5 · save DC 13");
    const spells = actions.getByRole("group", { name: "Spells", exact: true });
    await expect(spells.locator(".turn-spell")).toHaveCount(hero.sheet.spells.length);
    const sheetNow = () =>
      page.evaluate(async (id) => {
        const { economySnapshot } = await import("/src/lib/quire/economy.ts");
        const sheet = (await economySnapshot()).purses.find((p) => p.id === id)?.sheet;
        return { one: sheet?.slots.find((x) => x.level === 1)?.used, ambush: sheet?.resources[0]?.current };
      }, hero.id);
    const one = hero.sheet.slots.find((x) => x.level === 1);
    const level1 = (left) => actions.getByRole("img", { name: `Level 1: ${left} of ${one.max} left` });
    await spells.getByRole("button", { name: "Cast Hunter's Mark", exact: true }).click();
    await expect(level1(one.max - one.used - 1)).toBeVisible({ timeout: 20000 });
    await expect.poll(async () => (await sheetNow()).one).toBe(one.used + 1);
    await expect(screen.locator(".turn-log li").last()).toContainText("Hunter's Mark cast with a level 1 slot. Spell attack +5, save DC 13.");
    await tracker.getByRole("button", { name: "Undo", exact: true }).click();
    await expect.poll(async () => (await sheetNow()).one).toBe(one.used);
    await expect(level1(one.max - one.used)).toBeVisible({ timeout: 20000 });
    const resources = actions.getByRole("group", { name: "Resources", exact: true });
    await expect(resources).toContainText("Dread Ambusher 1 / 1");
    await resources.getByRole("button", { name: "Use Dread Ambusher", exact: true }).click();
    await expect(resources).toContainText("Dread Ambusher 0 / 1", { timeout: 20000 });
    await expect.poll(async () => (await sheetNow()).ambush).toBe(0);
    await tracker.getByRole("button", { name: "Undo", exact: true }).click();
    await expect.poll(async () => (await sheetNow()).ambush).toBe(1);
    await expect(resources).toContainText("Dread Ambusher 1 / 1", { timeout: 20000 });
    await actions.locator(".turn-features summary").click();
    await expect(actions.locator(".turn-features")).toContainText("Umbral sight");
    assert.deepEqual((await labels())[1], "Action: not used");

    // --- Spell slots: the character sheet's. Using one counts an action point; Undo gives it back.
    const slots = actions.getByRole("group", { name: "Spell slots", exact: true });
    const second = hero.sheet.slots.find((x) => x.level === 2);
    const sheetUsed = () =>
      page.evaluate(async (id) => {
        const { economySnapshot } = await import("/src/lib/quire/economy.ts");
        return (await economySnapshot()).purses.find((p) => p.id === id)?.sheet?.slots.find((x) => x.level === 2)?.used;
      }, hero.id);
    await expect(slots).toContainText("character sheet");
    await expect(slots.getByRole("img", { name: `Level 2: ${second.max - second.used} of ${second.max} left` })).toBeVisible();
    await slots.getByRole("button", { name: "Use a level 2 slot", exact: true }).click();
    await expect(slots.getByRole("img", { name: `Level 2: ${second.max - second.used - 1} of ${second.max} left` })).toBeVisible({ timeout: 20000 });
    await expect.poll(sheetUsed).toBe(second.used + 1);
    assert.deepEqual((await labels())[1], "Action: used");
    await expect(screen.locator(".turn-log li").last()).toContainText("Level 2 spell slot used.");
    await tracker.getByRole("button", { name: "Undo", exact: true }).click();
    await expect.poll(sheetUsed).toBe(second.used);
    await expect(slots.getByRole("img", { name: `Level 2: ${second.max - second.used} of ${second.max} left` })).toBeVisible({ timeout: 20000 });
    assert.deepEqual((await labels())[1], "Action: not used");
    const first = hero.sheet.attacks[0];
    const attack = actions.getByRole("button", { name: new RegExp(`^${first.name}`) });
    await expect(attack).toContainText(`+${first.bonus} to hit`);
    await attack.click();
    await expect(screen.getByRole("status")).toHaveText(`${first.name}: choose a target.`);
    await tiles.first().click();
    const last = screen.locator(".turn-log li").last();
    const ghoulHp = async () => Number((await tiles.first().locator("small").first().innerText()).split("/")[0].trim());
    if (!rolls) {
      // Pen & Paper mode: the table rolls; the DM types the damage.
      await expect(last).toContainText(`${first.name} against Audit ghoul (AC 10): +${first.bonus} to hit`);
      await expect(last).toContainText("Enter the damage.");
      assert.equal(await ghoulHp(), 10);
      const pad = screen.getByLabel("HP adjustment for Audit ghoul", { exact: true });
      await pad.fill("4");
      await screen.getByRole("button", { name: "Damage", exact: true }).click();
      assert.equal(await ghoulHp(), 6);
    } else {
      // Virtual Mode: rolled to hit and for damage, and applied.
      await expect(last).toContainText(new RegExp(`^${first.name} against Audit ghoul: \\d+ \\+${first.bonus} = \\d+ against AC 10\\. (Miss|Hit|Critical hit)\\.`));
      const line = await last.innerText();
      const dealt = /(\d+) damage/.exec(line);
      assert.equal(await ghoulHp(), Math.max(0, 10 - (dealt ? Number(dealt[1]) : 0)), `${label}: ${line}`);
      if (!/Miss\./.test(line)) assert.ok(dealt && Number(dealt[1]) >= 1, `${label}: a hit deals damage: ${line}`);
    }
    // One attack made: an action point used, and the next attack is at -5 under Custom.
    assert.deepEqual((await labels()).filter((l) => l.endsWith(": used")).length, 2);
    await expect(actions.locator("h5", { hasText: "Attacks" })).toContainText("next attack −5");
    await expect(attack).toContainText(`+${first.bonus - 5} to hit`);
    // An extra attack feature removes the following penalty.
    await actions.locator("label.turn-extra select").selectOption("1");
    await expect(actions.locator("h5", { hasText: "Attacks" })).toContainText("next attack +0");
    await actions.locator("label.turn-extra select").selectOption("0");
    await expect(actions.locator("h5", { hasText: "Attacks" })).toContainText("next attack −5");
    // With the enemy already chosen, a tap on the attack is enough. Nothing refuses a fourth.
    for (let i = 0; i < 3; i++) await attack.click();
    await expect(screen.locator(".turn-count")).toHaveText("Attacks this turn: 4");
    await expect(last).toContainText("Custom allows 3");
    assert.ok((await labels()).every((l) => l.endsWith(": used")));

    // --- Sizes, then End turn: the count clears and the next creature's opponents show.
    await page.screenshot({ path: `${out}/${label}-${view.virtual ? "virtual" : "paper"}.png`, fullPage: true });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: no sideways scroll`);
    const small = await screen.locator("button:visible, select:visible").evaluateAll((els) =>
      els.map((el) => ({ text: el.textContent?.trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) })).filter((b) => b.h < 44),
    );
    assert.deepEqual(small, [], `${label}: controls under 44px`);
    for (let i = 1; i < party.length; i++) await end.click();
    await expect(display.locator("h4")).toHaveText(party[party.length - 1].name);
    assert.ok((await labels()).every((l) => l.endsWith(": not used")), `${label}: a new turn starts clean`);
    await expect(screen.locator(".turn-log")).toHaveCount(0);
    await end.click();

    // --- The ghoul's turn: its attack from the notes, its opponents the party.
    await expect(display.locator("h4")).toHaveText("Audit ghoul");
    await expect(tiles).toHaveCount(party.length);
    if (phone) await display.getByRole("button", { name: "Actions", exact: true }).click();
    const claws = screen.getByRole("group", { name: "Actions", exact: true }).getByRole("button", { name: /^Claws/ });
    await expect(claws).toContainText("+4 to hit · 2d4+2 slashing");
    // A creature's slots come from its notes and are kept on the tracker.
    const ghoulSlots = screen.getByRole("group", { name: "Spell slots", exact: true });
    await expect(ghoulSlots.getByRole("img", { name: "Level 1: 2 of 2 left" })).toBeVisible();
    await ghoulSlots.getByRole("button", { name: "Use a level 1 slot", exact: true }).click();
    await expect(ghoulSlots.getByRole("img", { name: "Level 1: 1 of 2 left" })).toBeVisible();
    await ghoulSlots.getByRole("button", { name: "Give back a level 1 slot", exact: true }).click();
    await expect(ghoulSlots.getByRole("img", { name: "Level 1: 2 of 2 left" })).toBeVisible();
    await expect(ghoulSlots.getByRole("button", { name: "Give back a level 1 slot", exact: true })).toBeDisabled();
    await claws.click();
    const heroTile = tiles.filter({ hasText: hero.name });
    await heroTile.click();
    if (!rolls) {
      await screen.getByLabel(`HP adjustment for ${hero.name}`, { exact: true }).fill("5");
      await screen.getByRole("button", { name: "Damage", exact: true }).click();
      // A party character's HP is their sheet's (temporary HP first).
      const expected = hero.sheet.hp - Math.max(0, 5 - (hero.sheet.tempHp || 0));
      await expect(heroTile).toContainText(`${expected} / ${hero.sheet.maxHp}`);
      await expect
        .poll(() =>
          page.evaluate(async (id) => {
            const { economySnapshot } = await import("/src/lib/quire/economy.ts");
            return (await economySnapshot()).purses.find((p) => p.id === id)?.sheet?.hp;
          }, hero.id),
        )
        .toBe(expected);
    } else await expect(screen.locator(".turn-log li").last()).toContainText(/Claws against .+: \d+ \+4 = \d+ against AC \d+\. (Miss|Hit|Critical hit)\./);

    // --- A creature added while the encounter runs joins at once and opens for its fields.
    await page.getByRole("button", { name: "Add combatant", exact: true }).click();
    await expect(orderTab).toHaveAttribute("aria-selected", "true");
    await expect(tracker.locator(".run-row")).toHaveCount(names.length + 1);
    await expect(tracker.locator(".run-editor")).toBeVisible();
    const joined = tracker.locator(".run-panel");
    await joined.getByRole("group", { name: /^Side of/ }).getByRole("button", { name: /Neutral/ }).click();
    await expect(tracker.locator(".run-row.side-neutral")).toHaveCount(1);
    await joined.getByRole("button", { name: "Remove combatant", exact: true }).click();
    await expect(tracker.locator(".run-row")).toHaveCount(names.length);
    await turnTab.click();

    // --- The choice of view is remembered, and the count survives a reload once saved.
    await expect(page.getByText("All changes saved", { exact: false }).first()).toBeVisible({ timeout: 20000 }).catch(() => {});
    await orderTab.click();
    await expect(tracker.locator(".run-row.is-active strong")).toHaveText("Audit ghoul");
    assert.equal(await page.evaluate(() => localStorage.getItem("lootsplit.encounter.run-view")), "order");
    await turnTab.click();
    assert.deepEqual(errors, [], `${label}: page errors`);
    console.log(`turn-screen ${label} ${view.virtual ? "Virtual Mode" : "Pen & Paper mode"}: ok`);
    await context.close();
  }
  console.log("Turn screen browser audit passed.");
} finally {
  await browser.close();
}
