// The Battle tracker while an encounter is active (owner, 2026-12-18: "difficult to use on the
// fly vs paper"), in a disposable device campaign seeded with the synthetic "Wayfarers" fixture:
// - setup: Import party members to encounter brings the party in as allies with their sheet HP and AC, once; Enter
//   initiative fills every score in one list; a combatant can be duplicated;
// - running: one compact row per combatant, the order on screen at once; tapping a row opens its
//   pad; Damage, Heal, +1/+5/+10, Apply to others too, Conditions chips, Undo; Skip defeated
//   enemies; Edit combatant keeps every field; changes save by themselves;
// - a party character's HP is their character sheet's: damage in the tracker reaches the sheet;
// - no control under 44px, no sideways scroll, at 1366, 390 and 320 px.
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
  throw Error("The run tracker audit changes a disposable campaign; run it only locally.");
const out = `${process.env.AUDIT_RESULTS_DIR || "test-results"}/run-tracker`;
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
  args: ["--no-sandbox"],
});
const table = buildWayfarers();
const party = table.purses.filter((p) => p.kind === "character" && p.sheet);
assert.ok(party.length >= 2, "the fixture has a party");
const hero = party[0];

try {
  for (const view of [
    { width: 1366, height: 900 },
    { width: 390, height: 844 },
    { width: 320, height: 700 },
  ]) {
    const label = `${view.width}px`;
    const phone = view.width < 1000;
    const context = await browser.newContext({
      viewport: view,
      isMobile: phone,
      hasTouch: phone,
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    await context.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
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

    // --- Quick encounter (owner, 2026-12-18): running at once, no save or start step; enemies
    // from the index right on the tracker, numbered to match the minis; Remove in plain sight;
    // discarded when ended.
    await page.getByRole("button", { name: "Quick encounter", exact: true }).click();
    const quick = page.locator(".run-tracker");
    await quick.waitFor();
    await expect(page.locator(".encounter-quick-bar")).toContainText("Quick encounter");
    // A quick encounter imports party members too: the option is in the tracker's button row.
    await expect(page.getByRole("button", { name: "Import party members to encounter", exact: true })).toBeVisible();
    await page.locator(".encounter-index-quick > summary").click();
    await page.locator(".encounter-index-quick").getByLabel("Enemy name or type", { exact: true }).fill("goblin");
    await page.locator(".encounter-index-quick").getByRole("button", { name: "Search enemy index", exact: true }).click();
    const addGoblin = page.locator(".encounter-index-quick").getByRole("button", { name: "Add Goblin", exact: true }).first(); // SRD 5.1's leads
    await addGoblin.click();
    await addGoblin.click();
    await page.locator(".encounter-index-quick > summary").click();
    // Two of a kind on the same initiative fold into one row; it unfolds to each of them.
    const pack = quick.locator(".run-group-head");
    await expect(pack).toHaveCount(1);
    await expect(pack.locator("strong")).toHaveText("Goblin ×2");
    await expect(pack.locator(".combat-hp")).toContainText("2 of 2 up");
    await expect(pack.locator(".combat-side")).toHaveText("▲"); // not an "✕"
    await expect(quick.locator(".run-row")).toHaveCount(1);
    await pack.click();
    await expect(quick.locator(".run-group-body .run-row strong")).toHaveText(["Goblin", "Goblin 2"]);
    // Apply to all: the number pad opens for the first with the others ticked.
    await quick.getByRole("button", { name: "Apply to all 2", exact: true }).click();
    const packPad = page.getByRole("dialog", { name: "HP of Goblin", exact: true });
    await expect(packPad.getByRole("button", { name: "Goblin 2", exact: true })).toHaveAttribute("aria-pressed", "true");
    await packPad.getByRole("button", { name: "3", exact: true }).click();
    await packPad.getByRole("button", { name: "Damage", exact: true }).click();
    await expect(quick.locator(".run-group-body .run-hp")).toContainText(["4 / 7", "4 / 7"]);
    await page.screenshot({ path: `${out}/group-${view.width}.png` });
    await quick.locator(".run-group-body .run-row").nth(0).click();
    await quick.locator(".run-panel").getByRole("button", { name: "Remove combatant", exact: true }).click();
    await expect(quick.locator(".run-row")).toHaveCount(1); // one goblin left: no group
    await expect(quick.locator(".run-group-head")).toHaveCount(0);
    await quick.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(quick.locator(".run-group-body .run-row")).toHaveCount(2);
    await page.locator(".encounter-quick-bar").getByRole("button", { name: "End and discard", exact: true }).click();
    await expect(page.locator(".run-tracker")).toHaveCount(0);
    await expect(page.locator(".encounter-library-row", { hasText: "Quick encounter" })).toHaveCount(0);

    await page.getByRole("button", { name: "New encounter", exact: true }).click();

    // --- Setup.
    // The option is on Builder & generator too (owner, 2026-12-19), with the same list.
    await page.getByRole("button", { name: "Builder & generator", exact: true }).click();
    const onBuilder = page.locator(".encounter-build-party").getByRole("button", { name: "Import party members to encounter", exact: true });
    await onBuilder.click();
    await expect(page.getByRole("group", { name: "Import party members to encounter", exact: true }).getByRole("checkbox")).toHaveCount(party.length);
    await onBuilder.click();
    // Generate & add enemies says what it added, right there, and who is in the encounter.
    const roster = page.locator(".encounter-roster");
    await expect(roster).toContainText("Nobody is in this encounter yet.");
    await page.getByRole("button", { name: "Generate & add enemies", exact: true }).click();
    await expect(roster.locator(".encounter-roster-added")).toContainText(/^Added \d+ (enemy|enemies): .+\.$/, { timeout: 30000 });
    await expect(roster).toContainText(/In this encounter \(\d+\): /);
    await roster.getByRole("button", { name: "Open the Battle tracker", exact: true }).click();
    const generated = page.locator("details.encounter-combatant");
    await expect(generated.first()).toBeVisible();
    // Clear them again so the rest of this audit starts from an empty encounter.
    while ((await generated.count()) > 0) {
      const card = generated.first();
      if ((await card.getAttribute("open")) === null) await card.locator("summary.combat-summary").click();
      await card.getByRole("button", { name: "Remove combatant", exact: true }).click();
    }
    // Import party members to encounter: a list to choose from; nobody is imported twice.
    const addParty = page.getByRole("button", { name: "Import party members to encounter", exact: true });
    await addParty.click();
    const chooser = page.getByRole("group", { name: "Import party members to encounter", exact: true });
    await expect(chooser.getByRole("checkbox")).toHaveCount(party.length);
    await chooser.getByRole("checkbox", { name: new RegExp(party[1].name) }).uncheck();
    await chooser.getByRole("button", { name: "Import", exact: true }).click();
    const cards = page.locator("details.encounter-combatant");
    await expect(cards).toHaveCount(party.length - 1);
    await addParty.click();
    await expect(chooser.getByRole("checkbox", { name: new RegExp(hero.name) })).toBeDisabled();
    await expect(chooser).toContainText("Already in this encounter");
    await chooser.getByRole("button", { name: "Import", exact: true }).click();
    await expect(cards).toHaveCount(party.length);
    await addParty.click();
    await expect(chooser.getByRole("button", { name: "Import", exact: true })).toBeDisabled();
    await addParty.click();
    const heroCard = cards.filter({ has: page.locator(".combat-identity strong", { hasText: hero.name }) });
    await expect(heroCard.locator(".combat-hp")).toContainText(`${hero.sheet.hp} / ${hero.sheet.maxHp}`);
    await expect(heroCard).toHaveClass(/side-ally/);
    await page.getByRole("button", { name: "Add combatant", exact: true }).click();
    await cards.last().getByLabel("Name", { exact: true }).fill("Audit ghoul");
    await cards.last().locator("summary", { hasText: "Stats, notes & source" }).click();
    await cards.last().getByLabel("Actions & notes").fill("Claws: +4 to hit, 2d4+2 slashing.");
    await cards.last().getByRole("button", { name: "Duplicate combatant", exact: true }).click();
    await expect(cards).toHaveCount(party.length + 2);
    await expect(cards.last().locator(".combat-identity strong")).toHaveText("Audit ghoul 2");
    await page.locator(".encounter-initiative-list > summary").click();
    const names = [...party.map((p) => p.name), "Audit ghoul", "Audit ghoul 2"];
    for (const [i, name] of names.entries())
      await page.getByLabel(`Initiative for ${name}`, { exact: true }).fill(String(30 - i * 2));
    await page.locator(".encounter-initiative-list > summary").click();
    await page.getByRole("button", { name: "Sort initiative", exact: true }).click();
    // Remove sits beside Set active on the setup card, in plain sight.
    await expect(cards.last().locator(".combat-expanded")).toBeHidden(); // one-line rows until opened
    await cards.last().locator("summary").first().click();
    await expect(cards.last().getByRole("button", { name: "Remove combatant", exact: true })).toBeVisible();
    // Start encounter saves unsaved changes itself: one tap.
    await page.getByRole("button", { name: "Start encounter", exact: true }).click();

    // --- Running: compact rows, all on screen.
    const tracker = page.locator(".run-tracker");
    await tracker.waitFor();
    const rows = tracker.locator(".run-row");
    await expect(rows).toHaveCount(names.length);
    await expect(page.locator("details.encounter-combatant")).toHaveCount(0);
    const row = (name) => rows.filter({ has: page.locator("strong", { hasText: new RegExp(`^${name}$`) }) });
    // A row's HP is its own button beside it (it opens the number pad).
    const hpOf = (name) => tracker.locator(".run-line", { has: page.locator(".run-row strong", { hasText: new RegExp(`^${name}$`) }) }).locator(".run-hp");
    // On a phone the panel comes up from the bottom over the lower rows: close it before picking another.
    const pick = async (name) => {
      const shut = tracker.locator(".run-panel").getByRole("button", { name: "Close", exact: true });
      if (await shut.count()) await shut.click();
      await row(name).click();
    };
    const tab = (name) => tracker.locator(".run-panel").getByRole("tab", { name, exact: true }).click();
    const next = tracker.getByRole("button", { name: "Next turn", exact: true });
    await next.click();
    await expect(rows.first()).toHaveClass(/is-active/);
    // Next turn only moves the marker (owner, 2026-12-21): no panel opens by itself.
    await expect(tracker.locator(".run-panel")).toHaveCount(0);
    const heights = await rows.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
    assert.ok(heights.every((h) => h >= 56 && h <= 96), `${label}: row heights ${heights}`);

    // Damage with the pad: tap, +5 +5, Damage. The amount starts empty every time.
    await pick("Audit ghoul");
    const panel = tracker.locator(".run-panel");
    await expect(panel.getByLabel("HP adjustment", { exact: true })).toHaveValue("");
    await expect(panel.getByRole("button", { name: "Damage", exact: true })).toBeDisabled();
    await panel.getByRole("button", { name: "+5", exact: true }).click();
    await panel.getByRole("button", { name: "+1", exact: true }).click();
    await panel.getByRole("button", { name: "Damage", exact: true }).click();
    await expect(hpOf("Audit ghoul")).toContainText("4 / 10");
    await expect(panel.getByLabel("HP adjustment", { exact: true })).toHaveValue("");
    await tab("Attacks & features");
    await expect(panel.locator(".run-actions")).toContainText("Claws: +4 to hit");
    await tab("HP");
    // Both ghouls at once.
    await panel.locator("summary", { hasText: "Apply to others too" }).click();
    await panel.getByRole("button", { name: "Audit ghoul 2", exact: true }).click();
    await panel.getByLabel("HP adjustment", { exact: true }).fill("3");
    // Enter in this box chooses nothing: no adjustment, and it asks for Damage or Heal
    // (desktop review C01; Enter used to apply damage).
    await panel.getByLabel("HP adjustment", { exact: true }).press("Enter");
    await expect(panel.locator(".run-ask")).toHaveText("Choose Damage or Heal.");
    await expect(hpOf("Audit ghoul")).toContainText("4 / 10");
    await expect(hpOf("Audit ghoul 2")).toContainText("10 / 10");
    await expect(panel.getByLabel("HP adjustment", { exact: true })).toHaveValue("3");
    await panel.getByRole("button", { name: "Damage", exact: true }).click();
    await expect(panel.locator(".run-ask")).toHaveCount(0);
    await expect(hpOf("Audit ghoul")).toContainText("1 / 10");
    await expect(hpOf("Audit ghoul 2")).toContainText("7 / 10");
    // Conditions as chips; what the DM typed is kept.
    await tab("Conditions");
    await panel.getByRole("button", { name: "Prone", exact: true }).click();
    await panel.getByRole("button", { name: "Poisoned", exact: true }).click();
    await expect(row("Audit ghoul").locator(".run-conditions")).toHaveText(["Prone", "Poisoned"]); // badges on the row
    await panel.getByRole("button", { name: "Prone", exact: true }).click();
    await expect(row("Audit ghoul").locator(".run-conditions")).toHaveText(["Poisoned"]);
    // Undo steps back one change at a time.
    const undo = tracker.getByRole("button", { name: "Undo", exact: true });
    await undo.click();
    await expect(row("Audit ghoul").locator(".run-conditions")).toHaveText(["Prone", "Poisoned"]);
    await undo.click();
    await undo.click();
    await expect(row("Audit ghoul").locator(".run-conditions")).toHaveCount(0);
    await undo.click();
    await expect(hpOf("Audit ghoul")).toContainText("4 / 10");
    await expect(hpOf("Audit ghoul 2")).toContainText("10 / 10");

    // Skip defeated enemies, off unless ticked.
    await tab("HP");
    await panel.getByLabel("HP adjustment", { exact: true }).fill("4");
    await panel.getByRole("button", { name: "Damage", exact: true }).click();
    await expect(row("Audit ghoul")).toHaveClass(/is-defeated/);
    // A creature at 0 HP drops under "Defeated" at the bottom of the list; it keeps its turn.
    await expect(tracker.getByRole("list", { name: "Defeated", exact: true }).locator(".run-row strong")).toHaveText(["Audit ghoul"]);
    const lastHero = party[party.length - 1].name;
    await pick(lastHero);
    await tracker.locator(".run-panel").getByRole("button", { name: "Set active", exact: true }).click();
    await next.click();
    await expect(row("Audit ghoul")).toHaveClass(/is-active/); // not ticked: it keeps its turn
    await tracker.getByRole("button", { name: "Previous turn", exact: true }).click();
    await tracker.locator(".run-panel").getByRole("button", { name: "Close", exact: true }).click(); // the panel covers the lower screen on a phone
    await tracker.getByLabel("Skip defeated enemies on Next turn").check();
    await next.click();
    await expect(row("Audit ghoul 2")).toHaveClass(/is-active/);
    await pick("Audit ghoul 2");

    // Edit combatant keeps every field of the setup card.
    await tracker.locator(".run-panel").getByRole("button", { name: "Edit combatant", exact: true }).click();
    const editor = tracker.locator(".run-editor");
    for (const field of ["Name", "Side", "Initiative", "HP", "Max HP", "AC", "Conditions"])
      await expect(editor.locator("label").filter({ hasText: new RegExp(`^${field}`) }).first()).toBeVisible();
    await expect(tracker.locator(".run-panel").getByRole("button", { name: "Remove combatant", exact: true })).toBeVisible();

    // A party character's HP is their sheet's: damage here reaches the sheet (temporary HP first).
    await pick(hero.name);
    const heroPanel = tracker.locator(".run-panel");
    await expect(heroPanel).toContainText("character sheet");
    await heroPanel.getByLabel("HP adjustment", { exact: true }).fill("6");
    await heroPanel.getByRole("button", { name: "Damage", exact: true }).click();
    const expected = hero.sheet.hp - Math.max(0, 6 - (hero.sheet.tempHp || 0));
    await expect(hpOf(hero.name)).toContainText(`${expected} / ${hero.sheet.maxHp}`);
    await expect
      .poll(
        () =>
          page.evaluate(async (id) => {
            const { economySnapshot } = await import("/src/lib/quire/economy.ts");
            return (await economySnapshot()).purses.find((p) => p.id === id)?.sheet?.hp;
          }, hero.id),
        { timeout: 15000 },
      )
      .toBe(expected);

    // Changes save by themselves while the encounter runs.
    await expect(page.locator(".encounter-badge").filter({ hasText: /Saved on this device/ })).toBeVisible({
      timeout: 15000,
    });

    // Touch targets and layout.
    const small = await tracker
      .locator("button, input:not([type=checkbox]), summary")
      .evaluateAll((els) =>
        els
          .filter((el) => {
            const b = el.getBoundingClientRect();
            return b.width > 0 && b.height < 43.5;
          })
          .map((el) => el.textContent || el.getAttribute("aria-label")),
      );
    assert.deepEqual(small, [], `${label}: controls under 44px`);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
      false,
      `${label}: the page scrolls sideways`,
    );
    if (!phone) {
      // A computer shows the order on the left and the chosen combatant beside it.
      const a = await rows.first().boundingBox(),
        b = await tracker.locator(".run-panel").boundingBox();
      assert.ok(b.x >= a.x + a.width - 1, `${label}: the panel sits beside the order`);
    }
    await page.screenshot({ path: `${out}/run-${view.width}.png` });
    assert.deepEqual(errors, [], `${label}: no page errors`);
    await context.close();
    console.log(`run-tracker ${label}: ok`);
  }
  console.log("Run tracker browser audit passed.");
} finally {
  await browser.close();
}
