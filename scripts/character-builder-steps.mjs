// Shared steps for the character builder audits (the step-by-step builder, 2026-12-26): build
// "Mira Ashfall", a level 1 Human Soldier Fighter, through every step, choosing every option a
// legal 2024 character makes, and check the Review numbers. `scope` is the builder's dialog (app)
// or the page's builder host (website).
import { expect } from "playwright/test";

/**
 * Go to a step by its name: in the step rail on a computer, through "Jump to a step" on a phone
 * (2026-12-28: phones have one named step button instead of a row of numbers). A step with
 * reminders left carries their count in its name.
 */
export async function goToStep(scope, name) {
  const steps = scope.getByRole("navigation", { name: "Steps" });
  const inRail = steps.getByRole("button", { name: new RegExp(`^\\d+ ${name}( \\d+ to choose)?$`) });
  const onPhone = steps.getByRole("button", { name: /^Step \d+ of \d+ · / });
  // Wait for the step list to be drawn before choosing which kind it is. Looking once, at the
  // instant after the rules or the books were changed, could find neither and then wait 30 s for
  // a phone's button on a computer (pull request 636's first run, 2027-01-02).
  await expect.poll(async () => (await inRail.isVisible()) || (await onPhone.isVisible()), { timeout: 30000 }).toBe(true);
  if (await inRail.isVisible()) await inRail.click();
  else {
    await onPhone.click();
    await scope.page().getByRole("dialog", { name: "Jump to a step" }).getByRole("button", { name: new RegExp(`^\\d+ · ${name}( Current| \\d+ to choose)?$`) }).click();
  }
  await expect(scope.getByRole("region", { name, exact: true })).toBeVisible();
}

/** Next: <step>. */
export async function next(scope, name) {
  await scope.getByRole("button", { name: `Next: ${name}`, exact: true }).click();
  await expect(scope.getByRole("region", { name, exact: true })).toBeVisible();
}

/** The Review step's stat tile. */
export const stat = (scope, page, name) => scope.getByRole("region", { name: "Review" }).locator("dl > div").filter({ has: page.getByText(name, { exact: true }) }).locator("dd");

export async function buildMiraFighter(scope, page) {
  // Class first (2026-12-28), then the origin: species and background.
  await expect(scope.getByRole("region", { name: "Start", exact: true })).toBeVisible({ timeout: 60000 });
  await next(scope, "Class and level");
  await scope.getByRole("button", { name: "Choose Fighter", exact: true }).click();
  await scope.getByRole("checkbox", { name: "Perception", exact: true }).check();
  await scope.getByRole("checkbox", { name: "Survival", exact: true }).check();
  await next(scope, "Species");
  // Read more shows the full SRD text, and can choose from there.
  await scope.getByRole("button", { name: "Read more about Human", exact: true }).click();
  const more = page.getByRole("dialog", { name: "Human", exact: true });
  await expect(more).toContainText("Resourceful");
  await more.getByRole("button", { name: "Choose Human", exact: true }).click();
  await expect(more).toHaveCount(0);
  await expect(scope.getByRole("button", { name: "Human ✓" })).toHaveAttribute("aria-pressed", "true");
  await next(scope, "Background");
  await scope.getByRole("button", { name: "Choose Soldier", exact: true }).click();
  const bonuses = scope.getByRole("group", { name: /Ability bonuses/ });
  await bonuses.getByLabel("+2 to", { exact: true }).selectOption({ label: "Strength" });
  await bonuses.getByLabel("+1 to", { exact: true }).selectOption({ label: "Constitution" });
  await next(scope, "Ability scores");
  // Standard array: Str 15, Dex 14, Con 13, Int 8, Wis 12, Cha 10.
  for (const [ability, value] of [["Strength", 15], ["Dexterity", 14], ["Constitution", 13], ["Intelligence", 8], ["Wisdom", 12], ["Charisma", 10]])
    await scope.getByLabel(`${ability} score`, { exact: true }).selectOption(String(value));
  await next(scope, "Options");
  // Every option a 2024 Human Soldier Fighter picks.
  await pickOne(scope, "Skillful: one skill", "Insight");
  await pickOne(scope, "Versatile: an Origin feat", "Alert");
  await pickOne(scope, "Size", "Medium");
  await pickMany(scope, "Languages (Common already)", ["Dwarvish", "Elvish"]);
  await pickOne(scope, "Tool Proficiency: a Gaming Set", "Dice Set");
  await pickOne(scope, "Fighting Style", "Great Weapon Fighting");
  await pickMany(scope, "Weapon Mastery: 3 kinds of weapon", [/^Greatsword/, /^Javelin/, /^Longsword/]);
  await next(scope, "Starting equipment");
  await scope.getByRole("radio", { name: /^Fighter A: Chain Mail/ }).check();
  await next(scope, "Review");
  await scope.getByLabel("Character name", { exact: true }).fill("Mira Ashfall");
  await expect(scope.getByRole("list", { name: "Still to choose" })).toHaveCount(0);
  await expect(stat(scope, page, "AC")).toHaveText("16");
  await expect(stat(scope, page, "HP")).toHaveText("12");
  await expect(stat(scope, page, "Passive Perception")).toHaveText("13");
  // Game-ready: the kit's weapons are attacks.
  await expect(scope.getByRole("region", { name: "Review" })).toContainText("Greatsword +5");
}

export async function pickOne(scope, choice, option) {
  await scope.getByRole("group", { name: choice, exact: true }).getByRole("radio", { name: option, exact: typeof option === "string" }).check();
}
export async function pickMany(scope, choice, options) {
  const group = scope.getByRole("group", { name: choice, exact: true });
  for (const o of options) await group.getByRole("checkbox", { name: o, exact: typeof o === "string" }).check();
}
