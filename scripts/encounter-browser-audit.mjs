import { chooseOption } from "./search-select-browser.mjs";
import { checkManualInitiative, expectInitiativeOrder } from "./initiative-browser-check.mjs";
import { finishAuditLiveness } from "./audit-liveness.mjs";
import { scanFixture, scannedPdf } from "./ocr-browser-fixtures.mjs";
import { characterPdf, characterPdfFields } from "./character-pdf-fixtures.mjs";
import { expect } from "playwright/test";
import { continueIntoApp, openApplication, reloadApplication } from "./title-screen-navigation.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { generateEncounter } from "../src/lib/encounters/model.mjs";
import { blankSheet } from "../src/lib/characters/model.mjs";
import { localAccountDb } from "./account-dev-db.mjs";
import { autoAnswerThemedDialogs } from "./themed-dialogs.mjs";
const origin = process.env.ENCOUNTER_ORIGIN || process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const output = process.env.ENCOUNTER_SCREENSHOTS || "test-results/encounters";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
  args: ["--no-sandbox"],
});
const db = localAccountDb("data/account-dev.sqlite");
const errors = [],
  code = "E" + Date.now().toString().slice(-10),
  users = [];
try {
  async function actor(name, ip) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      extraHTTPHeaders: { "cf-connecting-ip": ip },
    });
    const res = await context.request.post(origin + "/api/account/auth/sign-up/email", {
      headers: { origin },
      data: {
        email: `encounter-${name}-${Date.now()}@example.com`,
        name,
        password: "Disposable encounter test password 123",
      },
    });
    assert.equal(res.status(), 200, await res.text());
    const id = (await res.json()).user.id;
    users.push(id);
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.accept());
    await autoAnswerThemedDialogs(page); // themed confirmations (window.confirm is banned)
    return { context, page, id };
  }
  const dm = await actor("DM", "192.0.2.221"),
    player = await actor("Player", "192.0.2.222");
  const room = {
    code,
    revision: 1,
    turn: 0,
    live: true,
    seats: [
      { id: "dmseat", token: "dm-token", role: "dm", name: "DM", purseIds: [] },
      {
        id: "playerseat",
        token: "player-token",
        role: "player",
        name: "Hero",
        purseIds: ["hero"],
      },
    ],
    table: {
      purses: [
        {
          id: "party",
          name: "Party fund",
          kind: "party",
          coins: { cp: 0, sp: 0, ep: 0, gp: 10, pp: 0 },
        },
        {
          id: "hero",
          name: "Hero",
          kind: "character",
          coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
          sheet: { ...blankSheet(), name: "Hero", level: 3 },
        },
        {
          id: "scout",
          name: "Scout",
          kind: "character",
          coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
          sheet: { ...blankSheet(), name: "Scout", level: 5, edition: "custom" },
        },
      ],
      holdings: [],
      ledger: [],
      shops: [],
      stock: [],
      notes: [],
      sheets: [],
      loans: [],
      listings: [],
      journal: {
        sessions: [{ id: "session-explicit", name: "Recorded session", startedAt: Date.now() }],
        requests: [],
        events: [],
      },
    },
    drafts: {},
    seen: { gifts: [], sales: [] },
  };
  await db
    .prepare("INSERT INTO campaign_rooms (code,revision,body) VALUES (?,1,?)")
    .bind(code, JSON.stringify(room))
    .run();
  for (const [a, s, t] of [
    [dm, "dmseat", "dm-token"],
    [player, "playerseat", "player-token"],
  ])
    await db
      .prepare("INSERT INTO library_members VALUES (?,?,?,?,?,0,0)")
      .bind(a.id, code, s, t, "The northern road")
      .run();
  const p = dm.page;
  // A deterministic index keeps browser interaction tests independent of Open5e uptime.
  // Server authorization, normalization and generation are exercised in encounters.test.mjs.
  if (process.env.ENCOUNTER_LIVE_INDEX !== "1") {
    const goblin = {
      id: "audit-goblin",
      name: "Goblin",
      side: "enemy",
      hp: 7,
      maxHp: 7,
      ac: 15,
      initiative: null,
      initiativeBonus: 2,
      conditions: "",
      cr: 0.25,
      xp: 50,
      sourceKey: "audit-goblin",
      source: "Browser test fixture",
      notes: "",
      type: "Humanoid",
      environments: "Forest",
    };
    await p.route("**/api/account/encounters/index", async (route) => {
      assert.equal(route.request().postDataJSON().filters.enemy, "goblin");
      await route.fulfill({ json: { creatures: [goblin], more: false } });
    });
    await p.route("**/api/account/encounters/generate", async (route) => {
      const input = route.request().postDataJSON().filters;
      await route.fulfill({
        json: { combatants: generateEncounter([goblin], input) },
      });
    });
  }
  // Resume the real saved membership through the account controls before reviewing
  // current-party data or writing a receipt-linked journal note.
  await openApplication(p, origin + "/account");
  await p
    .locator("article.portal-card")
    .filter({ hasText: code })
    .getByRole("button", { name: "Resume", exact: true })
    .click();
  await p.waitForURL((url) => url.pathname === "/");
  await continueIntoApp(p);
  await p.getByRole("heading", { name: "Desk", exact: true, level: 1 }).waitFor();
  await openApplication(p, origin + "/encounters");
  await chooseOption(p.getByLabel("Save in", { exact: true }), code);
  await p.getByRole("button", { name: "New encounter", exact: true }).click();
  await p.getByRole("button", { name: "Add combatant", exact: true }).waitFor();
  await p.locator(".quire-dawn").waitFor({ state: "hidden" });
  const skip = p.getByRole("button", { name: /skip for now/i });
  if (await skip.isVisible()) await skip.click();
  await p.getByRole("button", { name: "Add combatant", exact: true }).click();
  await p.getByLabel("Name", { exact: true }).fill("Rimrock ghoul");
  await p.getByLabel("Initiative", { exact: true }).fill("17");
  await p.getByLabel("HP", { exact: true }).fill("8");
  await p.getByLabel("Conditions", { exact: true }).fill("Prone");
  const initiativeOrder = await checkManualInitiative(p, "Rimrock ghoul", output);
  await p.getByRole("button", { name: "Save encounter", exact: true }).click();
  await p.getByText("Encounter saved.", { exact: true }).waitFor();
  await reloadApplication(p);
  await chooseOption(p.getByLabel("Save in", { exact: true }), code);
  await p
    .locator(".encounter-library")
    .getByRole("button", { name: /New encounter/ })
    .click();
  await expectInitiativeOrder(p, initiativeOrder);
  await p.getByRole("button", { name: "Start encounter", exact: true }).click();
  await p.getByRole("button", { name: "Next turn", exact: true }).click();
  await p.getByRole("button", { name: "Save encounter", exact: true }).click();
  await p.getByText("Encounter saved.", { exact: true }).waitFor();
  await p.screenshot({ path: output + "/desktop-battle.png", fullPage: true });
  await p.getByRole("button", { name: "Roll history", exact: true }).click();
  await chooseOption(p.getByLabel("Roll source", { exact: true }), "manual");
  await p.getByLabel("Manual total", { exact: true }).fill("18");
  await p.getByRole("button", { name: "Record manual roll", exact: true }).click();
  await p.getByText(/Encounter roll: 18/).waitFor();
  assert.ok((await p.locator(".encounter-rolls").innerText()).includes("Manual"));
  await p.getByRole("button", { name: "Builder & generator", exact: true }).click();
  await p.getByRole("button", { name: "Use current party", exact: true }).click();
  const partyReview = p.getByRole("region", { name: "Current party planning", exact: true });
  await expect(partyReview).toContainText("Hero · Level 3 · 2014");
  await expect(partyReview).toContainText("Scout · Level 5 · custom");
  await expect(partyReview).toContainText("mixed levels");
  await partyReview.getByRole("checkbox", { name: /Scout/ }).uncheck();
  await partyReview.getByLabel("Reviewed common level", { exact: true }).fill("4");
  await partyReview
    .getByRole("button", { name: "Use reviewed party size & level", exact: true })
    .click();
  await expect(p.getByLabel("Party size", { exact: true })).toHaveValue("1");
  await expect(p.getByLabel("Party level", { exact: true })).toHaveValue("4");
  await expect(
    p.getByRole("combobox", { name: "Desired difficulty", exact: true }),
  ).toHaveAttribute("data-value", "medium");
  const scan = await scanFixture(p, [
    "Goblin",
    "Small humanoid, neutral evil",
    "Armor Class 15 (leather armor)",
    "Hit Points 7 (2d6)",
    "Speed 30 ft.",
    "Challenge 1/4 (50 XP)",
    "Actions",
    "Scimitar. +4 to hit, 1d6+2 slashing.",
  ]);
  await p
    .getByLabel("Import statblock picture", { exact: true })
    .setInputFiles({ name: "goblin.png", mimeType: "image/png", buffer: scan });
  const review = p.getByRole("dialog", { name: "Review statblock" });
  await expect(review).toBeVisible({ timeout: 90000 });
  await expect(review).toContainText("Goblin · AC 15 · HP 7");
  await review.getByRole("button", { name: "Add reviewed creature", exact: true }).click();
  await p.getByRole("button", { name: "Builder & generator", exact: true }).click();
  await p.getByLabel("Encounter name", { exact: true }).fill("Ambush on the northern road");
  await p.getByLabel("Party size", { exact: true }).fill("5");
  await p.getByLabel("Party level", { exact: true }).fill("3");
  await p.getByLabel("Enemy name or type", { exact: true }).fill("goblin");
  await p.getByRole("button", { name: "Search enemy index", exact: true }).click();
  await p.getByRole("button", { name: "Add Goblin", exact: true }).first().waitFor({ timeout: 90000 });
  await p.getByRole("button", { name: "Generate & add enemies", exact: true }).click();
  await p.getByText(/Added \d+ enemies\. Review/).waitFor({ timeout: 90000 });
  await p.getByRole("button", { name: "Save encounter", exact: true }).click();
  await p.getByText("Encounter saved.", { exact: true }).waitFor();
  await p.setViewportSize({ width: 390, height: 844 });
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.screenshot({ path: output + "/mobile-builder.png", fullPage: true });
  await p.getByRole("button", { name: "Loot & rewards", exact: true }).click();
  await p.getByLabel("GP", { exact: true }).fill("25");
  await p.getByRole("button", { name: "Add custom loot", exact: true }).click();
  await p.getByLabel("Item name", { exact: true }).fill("Silver signet");
  await p.getByRole("button", { name: "Assign all to party inventory", exact: true }).click();
  await p.getByRole("button", { name: "Attach loot table", exact: true }).click();
  await p.getByLabel("Result name", { exact: true }).fill("Hidden gem");
  await p.getByRole("button", { name: "Save encounter", exact: true }).click();
  await p.getByText("Encounter saved.", { exact: true }).waitFor();
  await expect(
    p.getByRole("button", { name: "Conclude & review loot", exact: true }),
  ).toBeDisabled();
  await expect(p.getByLabel("Before concluding", { exact: true })).toContainText(
    "Choose or roll a result for Loot table",
  );
  await chooseOption(p.getByLabel(/^Selected result/), "0");
  await p.getByRole("button", { name: "Save encounter", exact: true }).click();
  await p.getByText("Encounter saved.", { exact: true }).waitFor();
  await p.getByRole("button", { name: "Conclude & review loot", exact: true }).click();
  await p.getByRole("button", { name: "Transfer loot once", exact: true }).waitFor();
  await expect(p.getByRole("button", { name: "Transfer loot once", exact: true })).toBeDisabled();
  await expect(
    p.getByRole("region", { name: "Recipient award preview", exact: true }),
  ).toContainText("Unassigned item: Hidden gem");
  await p.getByRole("button", { name: "Assign all to party inventory", exact: true }).click();
  await p.getByRole("button", { name: "Save encounter", exact: true }).click();
  await p.getByText("Encounter saved.", { exact: true }).waitFor();
  const recipientPreview = p.getByRole("region", { name: "Recipient award preview", exact: true });
  await expect(recipientPreview).toContainText("Party fund");
  await expect(recipientPreview).toContainText("Coins: 25 gp");
  await expect(recipientPreview).toContainText("Silver signet × 1");
  await expect(recipientPreview).toContainText("Hidden gem × 1");
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.screenshot({
    path: output + "/mobile-loot-review.png",
    fullPage: true,
  });
  const d = await db
    .prepare("SELECT id,revision FROM dm_encounters WHERE user_id=?")
    .bind(dm.id)
    .first();
  let lost = false;
  await p.route("**/api/account/encounters/award", async (route) => {
    if (!lost) {
      lost = true;
      await route.fetch();
      await route.abort("failed");
    } else await route.continue();
  });
  await p.getByRole("button", { name: "Transfer loot once", exact: true }).click();
  await p.getByRole("alert").waitFor();
  assert.equal(
    await p.getByText("Add a party journal summary", { exact: true }).count(),
    0,
    "lost response does not claim a confirmed award",
  );
  await p.getByRole("button", { name: "Transfer loot once", exact: true }).click();
  await p.getByText(/locked against a second award/).waitFor();
  await p.getByText("Add a party journal summary", { exact: true }).click();
  const chronicle = p.locator(".encounter-chronicle");
  await expect(chronicle.locator("pre")).toContainText("Items awarded: 2 across 2 item entries");
  for (const privateText of ["Silver signet", "Hidden gem", "Party fund", "Rimrock ghoul", "25 gp"])
    assert.ok(!(await chronicle.locator("pre").innerText()).includes(privateText));
  await expect(
    chronicle.getByRole("combobox", { name: "Link to session (optional)", exact: true }),
  ).toHaveAttribute("data-value", "");
  await chooseOption(
    chronicle.getByRole("combobox", { name: "Link to session (optional)", exact: true }),
    "session-explicit",
  );
  await chronicle
    .getByRole("button", { name: "Add reviewed summary to party journal", exact: true })
    .click();
  await p.getByText("Loot summary saved in the party journal.", { exact: true }).waitFor();
  await expect(
    chronicle.getByRole("button", { name: "Add reviewed summary to party journal", exact: true }),
  ).toBeDisabled();
  // Click the stable receipt destination without reloading/replaying the opening.
  await p.getByRole("link", { name: "Open this confirmed award", exact: true }).click();
  await p.waitForURL((url) => url.searchParams.get("encounter") === d.id);
  assert.equal(await p.locator(".loot-opening").count(), 0);
  const updated = JSON.parse(
    (await db.prepare("SELECT body FROM campaign_rooms WHERE code=?").bind(code).first()).body,
  );
  assert.equal(updated.table.holdings.length, 2);
  assert.equal(updated.table.purses[0].coins.gp, 35);
  const receiptNotes = updated.table.journal.entries.filter(
    (entry) => entry.provenance?.kind === "encounter-loot",
  );
  assert.equal(receiptNotes.length, 1);
  assert.equal(receiptNotes[0].provenance.encounterId, d.id);
  assert.equal(receiptNotes[0].provenance.sessionId, "session-explicit");
  const noteId = receiptNotes[0].id;
  const noteHref = `/features/journal#journal-entry-${encodeURIComponent(noteId)}`;
  const sessionHash = "journal-session-session-explicit";
  await p.evaluate(() => {
    window.receiptNavigationDocument = true;
  });
  const noteLink = p.getByRole("link", { name: "Open campaign journal", exact: true });
  const linkedNote = new URL(await noteLink.getAttribute("href"), p.url());
  assert.equal(linkedNote.pathname, "/features/journal");
  assert.equal(linkedNote.hash, new URL(noteHref, p.url()).hash);
  assert.equal(new URL(linkedNote.searchParams.get("from"), p.url()).pathname, "/encounters");
  // An existing party summary never proves that a different receipt belongs to it.
  let mismatchedReceiptReads = 0;
  const wrongReceipt = async (route) => {
    if (route.request().postDataJSON()?.id !== d.id) return route.continue();
    mismatchedReceiptReads++;
    const response = await route.fetch();
    const detail = await response.json();
    await route.fulfill({
      json: { ...detail, award: { ...detail.award, receiptId: "different-receipt" } },
    });
  };
  await p.route("**/api/account/encounters/detail", wrongReceipt);
  await noteLink.click();
  await p.getByRole("heading", { name: "Journal", exact: true }).waitFor();
  await expect(p.locator(".journal-reading")).toContainText(receiptNotes[0].text);
  await expect(
    p.getByText("The original receipt is unavailable in this campaign access.", { exact: true }),
  ).toBeVisible();
  assert.ok(mismatchedReceiptReads > 0);
  await expect(
    p.getByRole("link", { name: "Open original encounter receipt", exact: true }),
  ).toHaveCount(0);
  await p.unroute("**/api/account/encounters/detail", wrongReceipt);
  await p.getByRole("button", { name: "Retry receipt access", exact: true }).click();
  await expect(
    p.getByRole("link", { name: "Open original encounter receipt", exact: true }),
  ).toHaveAttribute("href", `/encounters?encounter=${encodeURIComponent(d.id)}`);
  await p.setViewportSize({ width: 1440, height: 1000 });
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.getByRole("link", { name: "Open linked recorded session", exact: true }).click();
  await p.waitForURL((url) => url.hash === `#${sessionHash}`);
  const sessionReader = p.getByRole("dialog", { name: "Recorded session", exact: true });
  await expect(sessionReader).toContainText("Recorded session");
  await expect(sessionReader).toContainText("Campaign · Received 25 gp");
  await sessionReader.screenshot({ path: output + "/linked-session-dm.png" });
  const exactNote = sessionReader.getByRole("link", {
    name: `Read linked journal entry · ${receiptNotes[0].title}`,
    exact: true,
  });
  const linkedSessionNote = new URL(await exactNote.getAttribute("href"), p.url());
  assert.equal(linkedSessionNote.pathname, "/features/journal");
  assert.equal(linkedSessionNote.hash, new URL(noteHref, p.url()).hash);
  await exactNote.click();
  await expect(sessionReader).toBeHidden();
  await p.goBack();
  await expect(sessionReader).toBeVisible();
  await p.goForward();
  await expect(sessionReader).toBeHidden();
  await expect(p.locator(".journal-reading")).toContainText(receiptNotes[0].text);
  await p.locator(".journal-book").screenshot({ path: output + "/linked-journal-dm.png" });
  // Hash-only record navigation retains a journal draft; leaving its screen still asks.
  await p.getByRole("button", { name: "Write an entry", exact: true }).click();
  await p.getByLabel("Journal entry title", { exact: true }).fill("Unsubmitted journal draft");
  await p
    .getByLabel("Journal entry text", { exact: true })
    .fill("Preserve this text while reading linked records.");
  await p.locator(".journal-contents button").filter({ hasText: receiptNotes[0].title }).click();
  await p.getByRole("link", { name: "Open linked recorded session", exact: true }).click();
  await sessionReader
    .getByRole("link", {
      name: `Read linked journal entry · ${receiptNotes[0].title}`,
      exact: true,
    })
    .click();
  await p.getByRole("button", { name: "Write an entry", exact: true }).click();
  await expect(p.getByLabel("Journal entry title", { exact: true })).toHaveValue(
    "Unsubmitted journal draft",
  );
  await expect(p.getByLabel("Journal entry text", { exact: true })).toHaveValue(
    "Preserve this text while reading linked records.",
  );
  // The themed draft warning is answered "Discard changes" by the actor's auto-answer.
  const warningsBefore = (await p.evaluate(() => window.__themedDialogs?.log ?? [])).length;
  // The campaign's ordinary session card also reaches this exact entry.
  await p.getByRole("link", { name: "Return to Desk", exact: true }).click();
  await p.getByRole("heading", { name: "Desk", exact: true, level: 1 }).waitFor();
  const draftWarnings = (await p.evaluate(() => window.__themedDialogs?.log ?? [])).slice(
    warningsBefore,
  );
  assert.ok(draftWarnings.some((message) => /Your edits to journal haven’t been saved/.test(message)));
  await p.getByRole("link", { name: "Open session controls →", exact: true }).click();
  await p
    .locator("#sessions")
    .getByRole("link", {
      name: `Read linked journal entry · ${receiptNotes[0].title}`,
      exact: true,
    })
    .click();
  await p.getByRole("heading", { name: "Journal", exact: true }).waitFor();
  await expect(p.locator(".journal-reading")).toContainText(receiptNotes[0].text);
  await p.getByRole("link", { name: "Open original encounter receipt", exact: true }).click();
  await p.waitForURL((url) => url.searchParams.get("encounter") === d.id);
  await p.getByText(/locked against a second award/).waitFor();
  assert.equal(await p.evaluate(() => window.receiptNavigationDocument), true);
  assert.equal(await p.locator(".loot-opening").count(), 0);
  // Read the same explicit party summary through a separately resumed player context.
  // Its authenticated cookie is synthetic; its campaign/tab storage is isolated.
  const readerContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    extraHTTPHeaders: { "cf-connecting-ip": "192.0.2.223" },
    storageState: await player.context.storageState(),
  });
  const reader = await readerContext.newPage();
  reader.setDefaultTimeout(30000);
  reader.on("pageerror", (error) => errors.push(error.message));
  await openApplication(reader, origin + "/account");
  await reader
    .locator("article.portal-card")
    .filter({ hasText: code })
    .getByRole("button", { name: "Resume", exact: true })
    .click();
  await reader.waitForURL((url) => url.pathname === "/");
  await continueIntoApp(reader);
  await reader.getByRole("heading", { name: "Home", exact: true }).waitFor();
  await reader.evaluate(() => {
    window.receiptNavigationDocument = true;
  });
  let privateReceiptRequests = 0;
  const observeReceipt = (request) => {
    if (new URL(request.url()).pathname === "/api/account/encounters/detail")
      privateReceiptRequests++;
  };
  reader.on("request", observeReceipt);
  await reader.getByRole("link", { name: "Journal", exact: true }).click();
  await reader.getByRole("heading", { name: "Journal", exact: true }).waitFor();
  await expect(reader.locator(".journal-reading")).toContainText(receiptNotes[0].text);
  await expect(
    reader.getByRole("link", { name: "Open original encounter receipt", exact: true }),
  ).toHaveCount(0);
  await expect(
    reader.getByRole("link", { name: "Open my authorized financial history", exact: true }),
  ).toBeVisible();
  for (const privateText of ["Silver signet", "Hidden gem", "Party fund", "Rimrock ghoul", "25 gp"])
    assert.ok(!(await reader.locator(".journal-reading").innerText()).includes(privateText));
  await reader.getByRole("link", { name: "Open linked recorded session", exact: true }).click();
  const playerSession = reader.getByRole("dialog", { name: "Recorded session", exact: true });
  await expect(playerSession).toContainText("Your assigned accounts · Received 0 cp");
  await expect(playerSession).not.toContainText("25 gp");
  assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await playerSession.screenshot({ path: output + "/linked-session-player.png" });
  await playerSession
    .getByRole("link", {
      name: `Read linked journal entry · ${receiptNotes[0].title}`,
      exact: true,
    })
    .click();
  await expect(playerSession).toBeHidden();
  await reader.locator(".journal-book").screenshot({ path: output + "/linked-journal-player.png" });
  assert.equal(
    privateReceiptRequests,
    0,
    "a player note/session reader never requests the DM receipt endpoint",
  );
  assert.equal(await reader.evaluate(() => window.receiptNavigationDocument), true);
  assert.equal(await reader.locator(".loot-opening").count(), 0);
  await readerContext.close();
  await reloadApplication(p);
  await p.getByText(/locked against a second award/).waitFor();
  await chooseOption(p.getByLabel("Save in", { exact: true }), code);
  await p.getByRole("button", { name: /Ambush on the northern road/ }).click();
  await p.getByText(/locked against a second award/).waitFor();
  await openApplication(player.page, origin + "/encounters");
  await chooseOption(player.page.getByLabel("Save in", { exact: true }), "personal");
  assert.equal(
    await player.page
      .getByLabel("Save in", { exact: true })
      .locator(`option[value="${code}"]`)
      .count(),
    0,
  );
  const denied = await player.context.request.post(origin + "/api/account/encounters/detail", {
    headers: { origin },
    data: { id: d.id },
  });
  assert.equal(denied.status(), 404);
  // A website account can prepare its own drafts even while its local campaign seat is a player.
  await player.page.evaluate(async () => {
    const t = await import("/src/lib/quire/table.ts");
    const e = await import("/src/lib/quire/economy.ts");
    const purses = await e.listPurses();
    t.setSeat({
      ...t.getSeat(),
      role: "player",
      purseIds: [purses.find((p) => p.kind === "character").id],
    });
  });
  await openApplication(player.page, origin + "/account");
  await player.page.getByRole("link", { name: "Open DM encounters", exact: true }).click();
  // The select mounts before the account request populates its options. Its
  // DOM value is temporarily empty even though the requested scope is personal.
  await expect(player.page.getByLabel("Save in", { exact: true })).toHaveAttribute(
    "data-value",
    "personal",
  );
  assert.equal(
    await player.page
      .getByLabel("Save in", { exact: true })
      .locator('option[value="device"]')
      .count(),
    0,
  );
  await player.page.getByRole("button", { name: "New encounter", exact: true }).click();
  await player.page.getByRole("button", { name: "Builder & generator", exact: true }).click();
  await player.page.getByLabel("Encounter name", { exact: true }).fill("Account-only preparation");
  await player.page.getByRole("button", { name: "Save encounter", exact: true }).click();
  await player.page.getByText("Encounter saved.", { exact: true }).waitFor();
  const downloaded = player.page.waitForEvent("download");
  await player.page.getByRole("button", { name: "Export draft", exact: true }).click();
  const portable = await (await downloaded).path();
  const guest = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await guest.addInitScript(() => localStorage.setItem("quire.guide.offer.v3", "seen"));
  const app = await guest.newPage();
  await openApplication(app, origin + "/encounters");
  await app.getByLabel("Import encounter JSON").setInputFiles(portable);
  await app.getByRole("heading", { name: "Account-only preparation", exact: true }).waitFor();
  await app.getByText("Saved on this device", { exact: true }).waitFor();
  await guest.close();
  // A signed-in player can find and import a personal sheet; no campaign grant is required.
  await openApplication(player.page, origin + "/characters");
  const characterScan = await scanFixture(
    player.page,
    [
      "Character Name: Scan Hero",
      "Class and Level: Fighter 4",
      "Race: Human",
      "Armor Class: 19",
      "Hit Points: 47 / 53",
      "Strength: 20",
      "Dexterity: 18",
      "Constitution: 20",
      "Intelligence: 8",
      "Wisdom: 9",
      "Charisma: 12",
      "Equipment:",
      "Shield",
      "Potion x 2",
    ],
    "image/jpeg",
  );
  await player.page.getByLabel("Import a new character", { exact: true }).setInputFiles({
    name: "scanned-sheet.pdf",
    mimeType: "application/pdf",
    buffer: scannedPdf(characterScan),
  });
  const characterReview = player.page.getByRole("dialog", { name: "Review imported character" });
  await expect(characterReview).toBeVisible({ timeout: 90000 });
  await expect(characterReview).toContainText("Scan Hero");
  await expect(characterReview).toContainText("HP 47/53 · AC 19");
  // Unpriced imported equipment takes its SRD value; names without a match stay unpriced.
  await expect(characterReview).toContainText(/Item values: 1 of 2 unpriced items matched/);
  await expect(characterReview).toContainText(/Shield: 10 gp each/);
  await expect(characterReview).toContainText(/No SRD match, left without a value: Potion/);
  const scanned = JSON.parse(await characterReview.locator("pre").textContent());
  assert.equal(scanned.equipment.find((i) => i.name === "Shield")?.unitCopper, 1000);
  await characterReview
    .getByRole("button", { name: "Use reviewed character", exact: true })
    .click();
  await expect(characterReview).toBeHidden();
  await expect(
    player.page.getByRole("heading", { name: "Scan Hero", exact: true, level: 2 }),
  ).toBeVisible();
  await player.page.getByRole("button", { name: "Edit sheet", exact: true }).click();
  await expect(player.page.getByLabel("Maximum HP", { exact: true })).toHaveValue("53");
  // Both normal form indexes and orphaned filled page widgets must work through the real picker.
  for (const indexed of [false, true]) {
    const name = indexed ? "Indexed hero" : "Widget hero";
    await openApplication(player.page, origin + "/characters");
    await player.page.getByLabel("Import a new character", { exact: true }).setInputFiles({
      name: "filled-sheet.pdf",
      mimeType: "application/pdf",
      buffer: characterPdf({ indexed, fields: { ...characterPdfFields, CharacterName: name } }),
    });
    const review = player.page.getByRole("dialog", { name: "Review imported character" });
    await expect(review).toBeVisible();
    const extracted = JSON.parse(await review.locator("pre").textContent());
    assert.equal(extracted.name, name);
    assert.equal(extracted.classes, "Fighter 4");
    assert.equal(extracted.species, "Variant Human");
    assert.deepEqual(extracted.scores, { str: 19, dex: 10, con: 18, int: 8, wis: 10, cha: 12 });
    assert.equal(extracted.hitDice, "4d10");
    assert.equal(extracted.maxHp, 44);
    assert.equal(extracted.attacks[0].damage, "5");
    assert.deepEqual(extracted.equipment, []);
    assert.deepEqual(extracted.spells, []);
    assert.match(extracted.features, /First feature[\s\S]*Third feature/);
    assert.match(extracted.notes, /First action[\s\S]*Second action/);
    await review.getByRole("button", { name: "Use reviewed character", exact: true }).click();
    // The review also contains the name: wait for its async save before reloading.
    await expect(review).toBeHidden();
    await expect(player.page.getByRole("heading", { name, exact: true, level: 2 })).toBeVisible();
    await reloadApplication(player.page);
    await expect(player.page.getByRole("heading", { name, exact: true, level: 2 })).toBeVisible();
  }
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      ok: true,
      desktop: true,
      mobile: true,
      manualRoll: true,
      generator: true,
      lootReview: true,
      lostResponseExactlyOnce: true,
      playerDenied: true,
      screenshots: output,
    }),
  );
} catch (error) {
  for (const context of browser.contexts())
    for (const page of context.pages()) {
      await page.screenshot({ path: output + "/failure.png", fullPage: true }).catch(() => {});
      console.error((await page.locator("body").innerText()).slice(-5000));
    }
  throw error;
} finally {
  try {
    await browser.close();
    await db
      .prepare(
        "DELETE FROM dm_encounter_rolls WHERE encounter_id IN (SELECT id FROM dm_encounters WHERE code=?)",
      )
      .bind(code)
      .run();
    await db
      .prepare(
        "DELETE FROM dm_encounter_awards WHERE encounter_id IN (SELECT id FROM dm_encounters WHERE code=?)",
      )
      .bind(code)
      .run();
    await db.prepare("DELETE FROM dm_encounters WHERE code=?").bind(code).run();
    await db.prepare("DELETE FROM library_members WHERE code=?").bind(code).run();
    await db.prepare("DELETE FROM campaign_rooms WHERE code=?").bind(code).run();
    for (const id of users) await db.prepare("DELETE FROM user WHERE id=?").bind(id).run();
    db.close();
  } finally {
    finishAuditLiveness();
  }
}
