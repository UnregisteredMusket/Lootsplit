import { chooseOption } from "../search-select-browser.mjs";
import assert from "node:assert/strict";
import { blankEncounter } from "../../src/lib/encounters/model.mjs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import {
  test,
  expect,
  visit as visitPage,
  navigateAccountScenario,
  credentials,
  signedInDevices,
  accountPost,
  createRoom,
  saveCurrentMembership,
  createAndSaveRoom,
  endSession,
  waitForDmCampaign,
} from "./account-fixtures.mjs";
import { continueIntoApp, prepareDmFixture, afterJoining } from "../title-screen-navigation.mjs";
import { answerThemedDialog, autoAnswerThemedDialogs } from "../themed-dialogs.mjs";
import { getWithReset } from "./request-retry.mjs";

test("network-boundary", async ({ devices, baseURL: origin }) => {
  let connections = 0;
  const forbidden = createServer((_request, response) => {
    response.writeHead(200, { "access-control-allow-origin": "*" });
    response.end("This other origin must never be reached.");
  });
  forbidden.on("connection", () => connections++);
  await new Promise((done) => forbidden.listen(0, "127.0.0.1", done));
  const port = forbidden.address().port;
  try {
    const { page: other } = await devices.newDevice();
    await Promise.all(
      [devices.page, other].map(async (page) => {
        await visitPage(page, origin, "/welcome");
        const probe = async () => {
          for (const protocol of ["http", "https"]) {
            const url = `${protocol}://127.0.0.1:${port}/forbidden`;
            const failed = page.waitForEvent("requestfailed", (request) => request.url() === url);
            expect(
              await page.evaluate(
                (url) =>
                  fetch(url).then(
                    () => true,
                    () => false,
                  ),
                url,
              ),
            ).toBe(false);
            expect((await failed).failure().errorText).toMatch(
              /^(inspector|net::ERR_BLOCKED_BY_CLIENT(?:\.Inspector)?)$/,
            );
          }
          const account = await page.evaluate(async () => {
            const response = await fetch("/api/account/auth/get-session");
            return { ok: response.ok, cache: response.headers.get("cache-control") };
          });
          expect(account).toEqual({ ok: true, cache: "no-store" });
        };
        await probe();
        await page.reload();
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await probe();
      }),
    );
    expect(connections, "Blocked origins must not open a network connection").toBe(0);
  } finally {
    await new Promise((done) => forbidden.close(done));
  }
});

// Run the long, independent ownership scenario first so it has the full
// unchanged per-test and suite budgets rather than the final queue remainder.
test("ownership", async ({ devices, baseURL: origin }, testInfo) => {
  const dm = devices.page;
  // Elapsed-time marks for the per-case duration annotation (account-durations.mjs).
  const started = Date.now();
  const phase = (name) =>
    testInfo.annotations.push({
      type: "phase",
      description: `${name} ${((Date.now() - started) / 1000).toFixed(1)}s`,
    });
  // This scenario verifies ownership and recovery, with the optional Help offer
  // already answered on each synthetic device. Dedicated Help audits exercise
  // the offer itself. Keep real title screens, cold entries and all auth gates.
  const guidePreference = () => localStorage.setItem("quire.guide.offer.v3", "seen");
  await devices.context.addInitScript(guidePreference);
  dm.guestAccessAudit = true;
  await visitPage(dm, origin, "/");
  await expect(
    dm.getByText(
      "Create an account or sign in to proceed as a Dungeon Master in your own campaign",
      { exact: true },
    ),
  ).toBeVisible();
  expect(await dm.evaluate(async () => (await indexedDB.databases()).length)).toBe(0);
  // A pre-account device save must survive the migration gate unchanged.
  await dm.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open("quire", 3);
      open.onupgradeneeded = () => {
        for (const name of [
          "books",
          "articles",
          "purses",
          "holdings",
          "shops",
          "stock",
          "ledger",
          "meta",
          "catalog",
          "lexicon",
        ]) {
          const store = open.result.createObjectStore(name, { keyPath: "id" });
          if (name === "articles") store.createIndex("bookId", "bookId");
          if (name === "holdings") store.createIndex("purseId", "purseId");
          if (name === "stock") store.createIndex("shopId", "shopId");
        }
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction(["purses", "meta"], "readwrite");
      tx.objectStore("purses").put({
        id: "legacy-hero",
        name: "Preserved legacy hero",
        kind: "character",
        control: "player",
        coins: { cp: 3, sp: 2, ep: 0, gp: 37, pp: 0 },
      });
      tx.objectStore("meta").put({ id: "seeded" });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  const owner = credentials();
  await accountPost(devices.context, origin, "auth/sign-up/email", owner);
  await visitPage(dm, origin, "/");
  await dm
    .getByRole("button", {
      name: "Claim this device’s existing DM campaign",
      exact: true,
    })
    .click();
  await expect(dm.getByRole("heading", { name: "Desk", exact: true, level: 1 })).toBeVisible();
  await waitForDmCampaign(dm);
  // Reload after the explicit legacy claim to prove ownership and bytes persist.
  await visitPage(dm, origin, "/party");
  await expect(dm.getByText("Preserved legacy hero", { exact: true }).first()).toBeVisible();
  phase("legacy claimed");
  await createRoom(dm, origin, navigateAccountScenario);
  phase("room created");
  await dm.evaluate(() =>
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (data) => {
        window.invitationForTest = data.url;
      },
    }),
  );
  await dm.getByRole("button", { name: "Share join link", exact: true }).click();
  const link = await dm.evaluate(() => window.invitationForTest);
  expect(new URL(link).searchParams.get("session")).toBeTruthy();
  // The real invitation already exists. Its anonymous cold read is independent
  // of the DM saving membership; await both before the guest joins. Keep every
  // real Save/navigation assertion and do not preload any browser modules.
  const [members, { page: guest }] = await Promise.all([
    (async () => {
      const saved = await saveCurrentMembership(dm, origin, navigateAccountScenario);
      await navigateAccountScenario(dm, origin, "/share");
      return saved;
    })(),
    (async () => {
      const device = await devices.newDevice(390);
      await device.context.addInitScript(guidePreference);
      await visitPage(device.page, origin, new URL(link).pathname + new URL(link).search);
      return device;
    })(),
  ]);
  const code = members[0].code;
  await guest.getByRole("button", { name: "Find characters", exact: true }).click();
  await guest.getByPlaceholder("What should the party call you?").fill("Guest adventurer");
  await guest.getByRole("button", { name: "Join room", exact: true }).click();
  await afterJoining(guest);
  await expect(guest.locator(".room-code")).toHaveText(code);
  expect(await guest.evaluate(async () => (await indexedDB.databases()).length)).toBe(0);
  phase("guest joined");
  expect(
    await guest.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("quire.cloud"))),
  ).toBe(false);
  // A failed policy read must be recoverable in the same guest document, without
  // reconnecting, clearing its in-memory campaign, or granting manual rolls.
  const beforeSheetRetry = await guest.evaluate(() =>
    sessionStorage.getItem("lootsplit.player.reconnect.v1"),
  );
  expect(beforeSheetRetry).toBeTruthy();
  let failRollPolicy = true;
  const rejectRollPolicy = (route) =>
    failRollPolicy && route.request().postData()?.includes('"policy"')
      ? route.fulfill({
          status: 503,
          contentType: "application/json",
          body: '{"error":"Synthetic unavailable roll policy"}',
        })
      : route.continue();
  await guest.route("**/_serverFn/**", rejectRollPolicy);
  await guest.getByRole("link", { name: "Home", exact: true }).first().click();
  await guest.getByRole("link", { name: "Character Sheet", exact: true }).click();
  await expect(
    guest.getByRole("button", { name: "Retry character sheet", exact: true }),
  ).toBeVisible();
  await expect(guest.getByRole("alert")).toBeVisible();
  failRollPolicy = false;
  await guest.getByRole("button", { name: "Retry character sheet", exact: true }).click();
  await expect(guest.getByRole("heading", { name: "Dice tray", exact: true })).toBeVisible();
  await expect(guest.getByRole("alert")).toHaveCount(0);
  expect(await guest.evaluate(() => sessionStorage.getItem("lootsplit.player.reconnect.v1"))).toBe(
    beforeSheetRetry,
  );
  expect(await guest.evaluate(async () => (await indexedDB.databases()).length)).toBe(0);
  // The injected outage is over. Routing disables HTTP caching even for an RPC-only
  // pattern; remove this handler before later cold guest reloads and account resumes.
  // The fixture's independent external-network boundary remains in place.
  await guest.unroute("**/_serverFn/**", rejectRollPolicy);
  phase("policy retried");
  await guest.getByRole("link", { name: "Home", exact: true }).first().click();
  await guest
    .getByRole("link", { name: "Campaign, messages & session status →", exact: true })
    .click();
  await guest.reload();
  await continueIntoApp(guest);
  await expect(guest.locator(".room-code")).toHaveText(code);
  await guest.screenshot({
    path: testInfo.outputPath("guest-memory-mobile.png"),
    fullPage: true,
  });
  phase("guest reloaded");
  await endSession(dm, origin, navigateAccountScenario);
  // Closing is acknowledged before either read. The DM can open its library
  // while the guest observes revocation; both finish before the room is reopened.
  await Promise.all([
    (async () => {
      await expect(guest.locator(".room-code")).toBeHidden();
      expect(
        await guest.evaluate(() => sessionStorage.getItem("lootsplit.player.reconnect.v1")),
      ).toBeNull();
    })(),
    navigateAccountScenario(dm, origin, "/account"),
  ]);
  phase("session ended");
});

test("resume-partial", async ({ devices, baseURL: origin }, testInfo) => {
  // This profile must exercise the real startup selector. The shared gameplay
  // navigation helper otherwise claims its local DM campaign automatically.
  devices.page.guestAccessAudit = true;
  const { other: device } = await signedInDevices(devices, origin);
  const firstCode = (await createAndSaveRoom(device, origin, navigateAccountScenario))[0].code;
  async function resumeSaved() {
    // Every caller has deliberately loaded the library, including the reloads
    // after injecting stored queues. Do not add another unrelated document load.
    expect(new URL(device.url()).pathname).toBe("/account");
    await expect(device.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
    const card = device.locator("article.portal-card").filter({ hasText: firstCode });
    await card.getByRole("button", { name: "Resume", exact: true }).click();
    await device.waitForURL((url) => url.origin === origin && url.pathname === "/");
    await waitForDmCampaign(device);
    expect(await device.locator(".loot-opening").count()).toBe(0);
  }
  // The first actual Resume establishes the account cache with the unacknowledged action.
  // Room creation already persisted the source device cache and loaded My account.
  const original = await device.evaluate(() => {
    const key = `quire.cloud.v2.${localStorage.getItem("quire.campaign.v1")}`;
    return { key, session: JSON.parse(localStorage.getItem(key)) };
  });
  const queued = {
    ...original.session,
    pending: [{ id: "audit-resume-noop", kind: "patch", changes: [] }],
    batchId: "audit-original-batch",
  };
  await device.evaluate(({ key, queued }) => localStorage.setItem(key, JSON.stringify(queued)), {
    key: original.key,
    queued,
  });
  await resumeSaved();
  await navigateAccountScenario(device, origin, "/share");
  await device.getByRole("button", { name: /^Connection & recovery/ }).click();
  await expect(
    device
      .getByRole("tabpanel", { name: "Room", exact: true })
      .getByRole("status")
      .filter({ hasText: /1 unsynced change/ }),
  ).toBeVisible();
  const download = device.waitForEvent("download");
  await device.getByRole("button", { name: "Export pending actions", exact: true }).click();
  const exported = JSON.parse(
    await (await import("node:fs/promises")).readFile(await (await download).path(), "utf8"),
  );
  expect(exported.commands[0].id).toBe("audit-resume-noop");
  await device.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(
    device
      .getByRole("tabpanel", { name: "Room", exact: true })
      .getByRole("status")
      .filter({ hasText: /Room online.*Play active.*Saved to room/ }),
  ).toBeVisible();

  // Account Resume selected its canonical copy; subsequent injections must use
  // that active key, not the original device copy retained for recovery.
  original.key = await device.evaluate(
    () => `quire.cloud.v2.${localStorage.getItem("quire.campaign.v1")}`,
  );

  // Partly acknowledged queues must retry with a new receipt on both devices.
  // The command IDs survive; the server applies the new action only once.
  let openedPartial = 0,
    releasePartial;
  const bothPartialOpened = new Promise((resolve) => {
    releasePartial = resolve;
  });
  const submittedDevices = new Set();
  let releaseSubmissions;
  const bothSubmitted = new Promise((resolve) => {
    releaseSubmissions = resolve;
  });
  await Promise.all(
    [
      [device, 1360],
      [devices.page, 390],
    ].map(async ([target, width]) => {
      await target.setViewportSize({ width, height: 900 });
      await navigateAccountScenario(target, origin, "/account");
      const partial = {
        ...queued,
        pending: [...queued.pending, { id: "audit-remaining-noop", kind: "patch", changes: [] }],
      };
      await target.evaluate(
        ({ key, partial }) => localStorage.setItem(key, JSON.stringify(partial)),
        { key: original.key, partial },
      );
      await target
        .locator("article.portal-card")
        .filter({ hasText: firstCode })
        .getByRole("button", { name: "Resume", exact: true })
        .click();
      await target.waitForURL((url) => url.pathname === "/");
      await waitForDmCampaign(target);
      const resumed = await target.evaluate(
        (key) => JSON.parse(localStorage.getItem(key)),
        original.key,
      );
      expect(resumed.pending.map((c) => c.id)).toEqual(["audit-remaining-noop"]);
      expect(resumed.batchId).not.toBe(queued.batchId);
      await navigateAccountScenario(target, origin, "/share");
      await target.getByRole("button", { name: /^Connection & recovery/ }).click();
      // Keep both real submissions pending at the transport boundary until both
      // controls were clicked. Otherwise one receipt can reach the other device
      // through its normal poll and remove Retry before that click is delivered.
      let releaseForwarded;
      const submissionForwarded = new Promise((resolve) => {
        releaseForwarded = resolve;
      });
      const holdSubmission = async (route) => {
        const body = route.request().postData() || "";
        const submission = body.includes('"commands"') && body.includes('"audit-remaining-noop"');
        if (submission) {
          submittedDevices.add(target);
          if (submittedDevices.size === 2) releaseSubmissions();
          await bothSubmitted;
        }
        await route.continue();
        if (submission) releaseForwarded();
      };
      const submissionPattern = `${origin}/_serverFn/**`;
      await target.route(submissionPattern, holdSubmission);
      try {
        const retry = target.getByRole("button", { name: "Retry", exact: true });
        // Scroll the phone control above the fixed bottom tabs, as a user would.
        await retry.evaluate((button) => button.scrollIntoView({ block: "center" }));
        if (++openedPartial === 2) releasePartial();
        await bothPartialOpened;
        await retry.click();
        await submissionForwarded;
      } finally {
        await target.unroute(submissionPattern, holdSubmission);
      }
      await expect
        .poll(() =>
          target.evaluate(
            (key) => JSON.parse(localStorage.getItem(key)).pending.length,
            original.key,
          ),
        )
        .toBe(0);
      await expect(
        target
          .getByRole("tabpanel", { name: "Room", exact: true })
          .getByRole("status")
          .filter({ hasText: /Room online.*Play active.*Saved to room/ }),
      ).toBeVisible();
      await target.screenshot({
        path: testInfo.outputPath(`dm-partial-queue-${width}.png`),
        fullPage: true,
      });
    }),
  );
});

test("invitations", async ({ devices, baseURL: origin }, testInfo) => {
  async function openGuest(page) {
    // Keep the real cold startup and DM claim, then follow the actual router
    // link to invitations in the document that the claim already opened.
    await prepareDmFixture(page, origin, { useAccountLink: true });
    await navigateAccountScenario(page, origin, "/share");
    const guide = page.getByRole("button", { name: "Not now", exact: true });
    if (await guide.isVisible()) await guide.click();
    await expect(page.locator(".role-chip:enabled")).toBeVisible();
  }
  async function host(page) {
    await openGuest(page);
    await page.getByRole("button", { name: "Start a room", exact: true }).click();
    await page.getByRole("button", { name: "Create room", exact: true }).click();
    await expect(page.locator(".room-code")).toBeVisible();
    await expect(page.locator('.multiplayer-hub[aria-busy="false"]')).toBeVisible();
    return page.locator(".room-code").innerText();
  }
  const dm = devices.page;
  const { page: otherDm } = await devices.newDevice();
  const { page: player } = await devices.newDevice(390);
  // These unrelated campaigns/devices do not interact until invitation testing.
  // Keep each initial cold startup, claim and control assertion, while the
  // independent account provisioning and room preparation run together.
  const [target, previous] = await Promise.all([host(dm), host(otherDm), openGuest(player)]);
  expect(previous).not.toBe(target);
  await dm.evaluate(() =>
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (data) => {
        window.auditSharedLink = data.url;
      },
    }),
  );
  await dm.getByRole("button", { name: "Share join link", exact: true }).click();
  await expect.poll(() => dm.evaluate(() => window.auditSharedLink || "")).not.toBe("");
  expect(new URL(await dm.evaluate(() => window.auditSharedLink)).searchParams.get("join")).toBe(
    target,
  );
  // Exercise the actual player-specific copy control, not a hand-built URL.
  await dm.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text) => {
          window.auditCopiedLink = text;
        },
      },
    }),
  );
  await dm.getByText("Manual sharing & files", { exact: true }).click();
  await dm.getByRole("button", { name: "Copy link", exact: true }).first().click();
  await expect.poll(() => dm.evaluate(() => window.auditCopiedLink || "")).not.toBe("");
  const invite = new URL(await dm.evaluate(() => window.auditCopiedLink));
  expect(invite.pathname).toBe("/share");
  expect(invite.searchParams.get("join")).toBe(target);
  expect(invite.searchParams.get("character")).toBeTruthy();
  expect(invite.hash).toBe("");
  await expect(
    dm.getByRole("button", { name: "Copy offline snapshot link", exact: true }),
  ).toHaveCount(0);
  await expect(dm.getByRole("button", { name: "Download file", exact: true })).toHaveCount(0);
  await otherDm.evaluate(() =>
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (data) => {
        window.auditSharedLink = data.url;
      },
    }),
  );
  await otherDm.getByRole("button", { name: "Share join link", exact: true }).click();
  const previousSession = new URL(
    await otherDm.evaluate(() => window.auditSharedLink),
  ).searchParams.get("session");
  await visitPage(player, origin, `/share?join=${previous}&session=${previousSession}`);
  await player.getByRole("button", { name: "Find characters", exact: true }).click();
  await player.getByPlaceholder("What should the party call you?").fill("Invitation player");
  await player.getByRole("button", { name: "Join room", exact: true }).click();
  await afterJoining(player);
  await expect(player.locator(".room-code")).toHaveText(previous);

  // Same-document navigation must update invitation state, including browser back/forward.
  await player.evaluate((url) => history.pushState(null, "", url), invite.href + "&tab=chat");
  const choice = player.getByRole("alertdialog", {
    name: "Invitation to a different room",
  });
  await expect(choice).toBeVisible();
  await expect(choice).toContainText(target);
  await expect(choice).toContainText(previous);
  await expect(player.locator('[role="tab"]').filter({ hasText: /^Room$/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await player.screenshot({
    path: testInfo.outputPath("invite-conflict-mobile.png"),
    fullPage: true,
  });
  await choice.getByRole("button", { name: "Stay in this room", exact: true }).click();
  await expect.poll(() => new URL(player.url()).searchParams.has("join")).toBe(false);
  await expect(player.locator(".room-code")).toHaveText(previous);
  const unavailable = new URL(invite);
  unavailable.searchParams.set("character", "unavailable-character");
  await player.evaluate((url) => history.pushState(null, "", url), unavailable.href);
  await choice.getByRole("button", { name: "Switch rooms…", exact: true }).click();
  await player
    .getByRole("alertdialog", { name: "Switch to the invited room?" })
    .getByRole("button", { name: "Back up and continue", exact: true })
    .click();
  await expect(
    player
      .locator("[data-sonner-toast]")
      .filter({ hasText: "The invited character is unavailable" }),
  ).toBeVisible();
  await expect(player.locator(".room-code")).toHaveText(previous);
  await choice.getByRole("button", { name: "Stay in this room", exact: true }).click();
  await expect.poll(() => new URL(player.url()).searchParams.has("join")).toBe(false);
  await player.evaluate((url) => history.pushState(null, "", url), invite.href);
  await expect(choice).toBeVisible();
  await player.goBack();
  await expect(choice).toBeHidden();
  await player.goForward();
  await expect(choice).toBeVisible();
  await choice.getByRole("button", { name: "Switch rooms…", exact: true }).click();
  await player
    .getByRole("alertdialog", { name: "Switch to the invited room?" })
    .getByRole("button", { name: "Back up and continue", exact: true })
    .click();
  await expect(player.getByPlaceholder("Enter your code")).toHaveValue(target);
  await player.getByRole("button", { name: "Find characters", exact: true }).click();
  await expect(
    player.getByRole("combobox", {
      name: "Choose your character",
      exact: true,
    }),
  ).toHaveValue(invite.searchParams.get("character"));
  await player.getByRole("button", { name: "Join room", exact: true }).click();
  await afterJoining(player);
  await expect(player.locator(".room-code")).toHaveText(target);
  await expect(dm.locator(".room-code")).toHaveText(target);
  await expect(otherDm.locator(".room-code")).toHaveText(previous);
  await expect(
    player.getByRole("status").filter({ hasText: /Room online.*Play active.*Saved to room/ }),
  ).toBeVisible();
  await expect.poll(() => new URL(player.url()).searchParams.has("join")).toBe(false);
});

test("library", async ({ devices, baseURL: origin }, testInfo) => {
  const { page } = devices;
  const visit = (p, path) => visitPage(p, origin, path);
  await page.setViewportSize({ width: 390, height: 900 });
  await visit(page, "/account");
  // Sign-in page: the form comes before Bug reports, and an auth error sits under the form.
  const signIn = page.locator("#account-sign-in");
  const bugCard = page.locator("#bug-reports");
  await bugCard.waitFor();
  assert.ok(
    (await signIn.boundingBox()).y < (await bugCard.boundingBox()).y,
    "the sign-in form precedes Bug reports",
  );
  console.log("Account audit: sign up");
  const email = credentials().email,
    password = "browser testing password 2026";
  // An unknown account fails inline, under the form, and the error clears on a tab switch.
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).last().click();
  const authError = signIn.getByRole("alert");
  await expect(authError).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(1);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByLabel("Display name").fill("Test adventurer");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account", exact: true }).last().click();
  await page.getByRole("heading", { name: "My account", level: 1 }).waitFor();
  await expect(page.getByTestId("account-name")).toHaveText("Test adventurer");
  await page.getByRole("heading", { name: "Keep this recovery key somewhere safe" }).waitFor();
  const key = await page.locator(".portal-key code").innerText();
  assert.equal(key.length, 64);
  await page.getByRole("button", { name: "I have saved it" }).click();
  await prepareDmFixture(page, origin, { useAccountLink: true });
  await navigateAccountScenario(page, origin, "/account");
  console.log("Account audit: sections, character and backup");
  // One section at a time; Campaigns opens first, and each tab keeps a shareable address.
  const sections = page.getByRole("tablist", { name: "Account sections" });
  await expect(sections.getByRole("tab", { name: "Campaigns", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("tabpanel")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "My campaigns", exact: true })).toBeVisible();
  // A new account with no memberships may be about to host, so it still sees DM encounters.
  await expect(page.getByRole("heading", { name: "DM encounters", exact: true })).toBeVisible();
  await expect(sections.getByRole("tab", { name: "Administration" })).toHaveCount(0);
  await sections.getByRole("tab", { name: "Campaigns", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(sections.getByRole("tab", { name: "Characters", exact: true })).toBeFocused();
  await expect(page.getByRole("heading", { name: "My campaigns", exact: true })).toBeHidden();
  expect(new URL(page.url()).hash).toBe("#account-characters");
  await page.getByLabel("Character name", { exact: true }).fill("Browser test hero");
  await page.getByLabel("Notes", { exact: true }).fill("A reusable hero.");
  await page.getByRole("button", { name: "Save profile", exact: true }).click();
  await page.getByRole("heading", { name: "Browser test hero", exact: true }).waitFor();
  await page.getByRole("button", { name: "Add to campaign", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "was added" }).waitFor();
  await sections.getByRole("tab", { name: "Backups", exact: true }).click();
  expect(new URL(page.url()).hash).toBe("#account-backups");
  await page.getByRole("button", { name: "Save current campaign", exact: true }).click();
  await page.getByRole("button", { name: "Restore as new", exact: true }).waitFor();
  await page.screenshot({
    path: testInfo.outputPath("account-library-mobile.png"),
    fullPage: true,
  });
  // A second browser/device sees the same private library, with an independent local campaign.
  // An older deep link (#account-reusable-profiles) still opens the section that holds it.
  const { page: other } = await devices.newDevice();
  await visit(other, "/account");
  await other.evaluate(() => history.replaceState(null, "", "#account-reusable-profiles"));
  await other.getByLabel("Email", { exact: true }).fill(email);
  await other.getByLabel("Password", { exact: true }).fill(password);
  await other.getByRole("button", { name: "Sign in", exact: true }).last().click();
  await other.getByRole("heading", { name: "Browser test hero", exact: true }).waitFor();
  await expect(other.getByRole("tab", { name: "Characters", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  // An in-page link to another section switches to it.
  await other.evaluate(() => (location.hash = "#bug-reports"));
  await expect(other.getByRole("tab", { name: "Support", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(other.locator("#bug-reports")).toBeVisible();
  await other.getByRole("tab", { name: "Backups", exact: true }).click();
  await other.getByRole("button", { name: "Restore as new", exact: true }).waitFor();
  await other.screenshot({
    path: testInfo.outputPath("account-library-desktop.png"),
    fullPage: true,
  });
  await prepareDmFixture(other, origin, { useAccountLink: true });
  await navigateAccountScenario(other, origin, "/account");
  console.log("Account audit: restore into new campaign");
  await other.getByRole("tab", { name: "Backups", exact: true }).click();
  other.on("dialog", (d) => d.accept());
  await other.getByRole("button", { name: "Restore as new", exact: true }).click();
  await answerThemedDialog(other);
  await other.waitForURL((url) => url.origin === origin && url.pathname === "/");
  await continueIntoApp(other);
  await other.getByRole("heading", { name: "Desk", exact: true, level: 1 }).waitFor();
  assert.ok(
    await other.evaluate(() => JSON.parse(localStorage.getItem("quire.campaigns.v1")).length >= 2),
  );
  console.log("Account audit: shared membership resumes on another device");
  // Continue from the restored desk; no account action is needed before hosting.
  await navigateAccountScenario(other, origin, "/share");
  const skip = other.getByRole("button", { name: "Not now", exact: true });
  if (await skip.isVisible()) await skip.click();
  await other.getByRole("button", { name: "Start a room", exact: true }).click();
  await other.getByRole("button", { name: "Create room", exact: true }).click();
  await other.getByRole("button", { name: "Share join link", exact: true }).waitFor();
  await navigateAccountScenario(other, origin, "/account");
  await other.getByRole("button", { name: "Save current membership", exact: true }).click();
  await other.getByRole("button", { name: "Resume", exact: true }).waitFor();
  await visit(page, "/account");
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await page.waitForURL((url) => url.origin === origin && url.pathname === "/");
  await continueIntoApp(page);
  await page.getByRole("heading", { name: "Desk", exact: true, level: 1 }).waitFor();
  assert.ok(
    await page.evaluate(() => localStorage.getItem("quire.campaign.v1").startsWith("account-")),
  );
  assert.ok(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem("quire.campaigns.v1")).some((c) => c.id === "main"),
    ),
  );
});

test("portrait-resume", async ({ devices, baseURL: origin }) => {
  const desktop = devices.page;
  const { other: phone } = await signedInDevices(devices, origin, { deferPrimaryLibrary: true });
  await phone.setViewportSize({ width: 390, height: 844 });
  // First editing is a routine link from My account; the following explicit
  // cold Party visit still proves the uploaded portrait persisted in IndexedDB.
  await navigateAccountScenario(phone, origin, "/party?section=funds");
  const card = phone.locator('details[id^="purse-"]').first();
  await card.locator(":scope > summary").click();
  const id = await card.getAttribute("id");
  const picture = await phone.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#d93025";
    ctx.fillRect(0, 0, 32, 32);
    ctx.fillStyle = "#1a73e8";
    ctx.fillRect(0, 0, 16, 16);
    return c.toDataURL("image/png").split(",")[1];
  });
  await card.locator('.portrait-picker input[type="file"]').setInputFiles({
    name: "synthetic-portrait.png",
    mimeType: "image/png",
    buffer: Buffer.from(picture, "base64"),
  });
  await expect(phone.getByText("Portrait saved on this device", { exact: true })).toBeVisible();
  let portrait = await card.locator(".portrait-picker img").getAttribute("src");
  expect(portrait).toMatch(/^data:image/);
  const sheetPath = `/characters?id=${encodeURIComponent(`party:${id.slice(6)}`)}`;
  async function expectPartyPortrait(page, expected, reload = false) {
    const navigate = reload ? visitPage : navigateAccountScenario;
    await navigate(page, origin, "/party?section=characters");
    const profile = page.locator("article.party-profile").filter({
      has: page
        .getByRole("link", { name: "Open sheet", exact: true })
        .and(page.locator(`a[href="${sheetPath}"]`)),
    });
    const image = profile.locator("img");
    await expect(image).toHaveAttribute("src", expected);
    await expect.poll(() => image.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  }
  // A fresh document proves the first device-local portrait persisted in IDB.
  await expectPartyPortrait(phone, portrait, true);
  const [member] = await createAndSaveRoom(phone, origin, navigateAccountScenario);

  // Keep the desktop's first cold signed-in entry after the phone saves its room.
  await navigateAccountScenario(desktop, origin, "/account");
  await expect(desktop.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
  await desktop.getByRole("button", { name: "Resume", exact: true }).click();
  await desktop.waitForURL((url) => url.pathname === "/");
  await continueIntoApp(desktop);
  await expectPartyPortrait(desktop, portrait);

  // The full character sheet has a separate upload/save path. Verify its saved
  // portrait in the actual Party cards on both devices and the server readout.
  await navigateAccountScenario(phone, origin, sheetPath);
  await phone.getByRole("button", { name: "Edit sheet", exact: true }).click();
  await phone.getByRole("tab", { name: "Character details", exact: true }).click();
  await phone.getByLabel("Character portrait", { exact: true }).setInputFiles({
    name: "synthetic-sheet-portrait.png",
    mimeType: "image/png",
    buffer: Buffer.from(picture, "base64"),
  });
  await phone.getByRole("button", { name: "Save character", exact: true }).click();
  // The save bar shows only while there are unsaved edits (plan P5); then "Saved character".
  await expect(phone.getByText("Saved character", { exact: true })).toBeVisible();
  portrait = `data:image/png;base64,${picture}`;
  // Save is complete before either device reads it. Preserve the server check
  // and both actual Party card/decoded-image assertions without serializing
  // unrelated read-only navigation on the phone and desktop.
  await Promise.all([
    expectPartyPortrait(phone, portrait),
    (async () => {
      const sheetSaved = await accountPost(desktop.context(), origin, "sheets/detail", {
        id: `campaign:${member.code}:${id.slice(6)}`,
      });
      expect(sheetSaved.body.portrait).toBe(portrait);
      await expectPartyPortrait(desktop, portrait);
    })(),
  ]);
  await navigateAccountScenario(desktop, origin, "/party?section=funds");
  const restored = desktop.locator(`#${id}`);
  await restored.locator(":scope > summary").click();
  await expect(restored.locator(".portrait-picker img")).toHaveAttribute("src", portrait);
  await expect
    .poll(() => restored.locator(".portrait-picker img").evaluate((img) => img.naturalWidth))
    .toBeGreaterThan(0);

  // A phone can render its optimistic local portrait even when the upload fails.
  // Account linking must not promise another device can see those pending edits.
  await navigateAccountScenario(phone, origin, "/party?section=funds");
  await phone.locator(`#${id} > summary`).click();
  const replacement = await phone.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#188038";
    ctx.fillRect(0, 0, 32, 32);
    return c.toDataURL("image/png").split(",")[1];
  });
  let blocked = 0;
  const rejectPortrait = async (route) => {
    if (route.request().postData()?.includes('"portrait"')) {
      blocked++;
      return route.abort("failed");
    }
    return route.continue();
  };
  await phone.route("**/_serverFn/**", rejectPortrait);
  await phone.locator(`#${id} .portrait-picker input[type=file]`).setInputFiles({
    name: "replacement-portrait.png",
    mimeType: "image/png",
    buffer: Buffer.from(replacement, "base64"),
  });
  await expect.poll(() => blocked).toBeGreaterThan(0);
  await expect(phone.getByText("Portrait saved", { exact: true })).toHaveCount(0);
  await expect(phone.getByText(/Portrait kept on this device.*not synced/)).toBeVisible();
  await expect(phone.locator(".sync-status").getByRole("button", { name: "Retry", exact: true })).toBeVisible();
  await phone.locator(".sync-status").getByRole("link", { name: "Pending changes →", exact: true }).click();
  await expect(phone.locator("#pending-changes")).toHaveAttribute("open", "");
  await expect(phone.locator("#pending-changes ol li")).toHaveCount(1);
  await navigateAccountScenario(phone, origin, "/party?section=funds");
  await phone.locator(`#${id} > summary`).click();
  const pendingPortrait = await phone.locator(`#${id} .portrait-picker img`).getAttribute("src");
  expect(pendingPortrait).not.toBe(portrait);
  await expect(restored.locator(".portrait-picker img")).toHaveAttribute("src", portrait);
  portrait = pendingPortrait;
  // The failed upload must retain its pending command across a document reload.
  await visitPage(phone, origin, "/account");
  await phone.getByRole("button", { name: "Save current membership", exact: true }).click();
  await expect(phone.getByText(/Campaign changes have not synced/)).toBeVisible();
  await expect(
    phone.getByRole("status").filter({ hasText: "This membership is saved" }),
  ).toHaveCount(0);
  await phone.unroute("**/_serverFn/**", rejectPortrait);
  await phone.getByRole("button", { name: "Save current membership", exact: true }).click();
  await expect(
    phone.getByRole("status").filter({ hasText: "This membership is saved" }),
  ).toBeVisible();

  await expect(restored.locator(".portrait-picker img")).toHaveAttribute("src", portrait);
  await endSession(desktop, origin, navigateAccountScenario);
  await navigateAccountScenario(desktop, origin, "/account");
  await desktop.getByRole("button", { name: "Reopen as DM", exact: true }).click();
  await desktop.waitForURL((url) => url.pathname === "/");
  await continueIntoApp(desktop);
  await navigateAccountScenario(desktop, origin, "/party?section=funds");
  await desktop.locator(`#${id} > summary`).click();
  await expect(desktop.locator(`#${id} .portrait-picker img`)).toHaveAttribute("src", portrait);
  expect(member.role).toBe("dm");

  // Saving account membership must not silently commit or end a turn.
  await navigateAccountScenario(desktop, origin, "/share");
  await expect(desktop.getByRole("button", { name: "Live", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await desktop.getByRole("button", { name: "Turn-based", exact: true }).click();
  await desktop
    .getByRole("alertdialog")
    .getByRole("button", { name: "Change mode", exact: true })
    .click();
  await expect(desktop.getByRole("button", { name: "Turn-based", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await navigateAccountScenario(desktop, origin, "/party?section=funds");
  await desktop.locator(`#${id} > summary`).click();
  await desktop.locator(`#${id} .portrait-picker input[type=file]`).setInputFiles({
    name: "turn-portrait.png",
    mimeType: "image/png",
    buffer: Buffer.from(picture, "base64"),
  });
  await expect(
    desktop.getByText("Portrait queued for your turn. Submit the turn to sync it.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(desktop.locator(".sync-save-detail")).toContainText("Draft saved. The room has your draft. Submit your turn");
  await navigateAccountScenario(desktop, origin, "/account");
  await desktop.getByRole("button", { name: "Save current membership", exact: true }).click();
  await expect(
    desktop.getByRole("status").filter({ hasText: "Your turn still has pending changes" }),
  ).toBeVisible();
  const saved = await accountPost(desktop.context(), origin, "sheets/detail", {
    id: `campaign:${member.code}:${id.slice(6)}`,
  });
  expect(saved.body.portrait).toBe(portrait);
});

test("recovery", async ({ devices, baseURL: origin }) => {
  const { context, page } = devices;
  const visit = (p, path) => visitPage(p, origin, path);
  const { email, other } = await signedInDevices(devices, origin);
  const { key } = await accountPost(context, origin, "recovery-key", {});
  assert.equal(key.length, 64);
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.getByRole("button", { name: "Forgot your password? Use a recovery key" }).click();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Recovery key", { exact: true }).fill(key);
  await page.getByLabel("New password", { exact: true }).fill("new browser testing password 2026");
  await page.getByRole("button", { name: "Reset password", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Password changed" }).waitFor();
  await visit(other, "/account");
  await other.getByRole("button", { name: "Sign in", exact: true }).last().waitFor();
});

// Split from ownership, which had reached 59s of its 60s case limit on CI (2026-10-22).
// Ownership keeps the legacy claim, anonymous guest memory, policy retry and revocation.
// The rest of that journey was one case, returning-player, until it took 55.0s of the same
// limit on CI (main run 42802130504, 2026-11-10). It is split at its "reopened" phase with
// every assertion, cold entry and deadline kept:
// - revoked-guest: a revoked anonymous guest device and the reopened room's expired invitation.
//   It runs first in the second shard so it has the full suite budget.
// - returning-player: rebuilds that revoked anonymous guest, then the same device returns with
//   an account, account resume on a second device, and a cold reload after the DM's tab closes.
//   It is the last case of the first shard (Playwright shards in file order, 8 of 15 cases), on
//   a server that earlier cases have already compiled.

/** Elapsed-time marks for the per-case duration annotation (account-durations.mjs). */
function phaseMarks(testInfo) {
  const started = Date.now();
  return (name) =>
    testInfo.annotations.push({
      type: "phase",
      description: `${name} ${((Date.now() - started) / 1000).toFixed(1)}s`,
    });
}

const guidePreference = () => localStorage.setItem("quire.guide.offer.v3", "seen");

/** Captures the next join link the DM shares from Multiplayer. */
async function shareJoinLink(dm) {
  await dm.evaluate(() =>
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (data) => {
        window.invitationForTest = data.url;
      },
    }),
  );
  await dm.getByRole("button", { name: "Share join link", exact: true }).click();
}

/**
 * A signed-in DM's saved room, an anonymous guest who joined it without persistent storage, and
 * End session revoking that guest. Shared by revoked-guest and returning-player.
 */
async function revokedAnonymousGuest(devices, origin, phase) {
  const dm = devices.page;
  await devices.context.addInitScript(guidePreference);
  // A signed-in DM with a saved room: real cold account entry, app link and room creation.
  await accountPost(devices.context, origin, "auth/sign-up/email", credentials());
  await visitPage(dm, origin, "/account");
  await expect(dm.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
  await prepareDmFixture(dm, origin, { useAccountLink: true });
  await createRoom(dm, origin, navigateAccountScenario);
  phase("room created");
  await shareJoinLink(dm);
  const link = await dm.evaluate(() => window.invitationForTest);
  expect(new URL(link).searchParams.get("session")).toBeTruthy();
  // As in ownership: the anonymous cold read runs beside the DM's membership save.
  const [members, { page: guest }] = await Promise.all([
    (async () => {
      const saved = await saveCurrentMembership(dm, origin, navigateAccountScenario);
      await navigateAccountScenario(dm, origin, "/share");
      return saved;
    })(),
    (async () => {
      const device = await devices.newDevice(390);
      await device.context.addInitScript(guidePreference);
      await visitPage(device.page, origin, new URL(link).pathname + new URL(link).search);
      return device;
    })(),
  ]);
  const code = members[0].code;
  await guest.getByRole("button", { name: "Find characters", exact: true }).click();
  await guest.getByPlaceholder("What should the party call you?").fill("Guest adventurer");
  await guest.getByRole("button", { name: "Join room", exact: true }).click();
  await afterJoining(guest);
  await expect(guest.locator(".room-code")).toHaveText(code);
  expect(await guest.evaluate(async () => (await indexedDB.databases()).length)).toBe(0);
  phase("guest joined");
  await endSession(dm, origin, navigateAccountScenario);
  await Promise.all([
    (async () => {
      await expect(guest.locator(".room-code")).toBeHidden();
      expect(
        await guest.evaluate(() => sessionStorage.getItem("lootsplit.player.reconnect.v1")),
      ).toBeNull();
    })(),
    navigateAccountScenario(dm, origin, "/account"),
  ]);
  phase("session ended");
  await dm.getByRole("button", { name: "Reopen as DM", exact: true }).click();
  await dm.waitForURL((u) => u.pathname === "/");
  return { dm, guest, link, code };
}

/** After Reopen as DM: the DM enters the app again and shares a fresh join link. */
async function shareFreshLink(dm, origin) {
  await continueIntoApp(dm);
  await navigateAccountScenario(dm, origin, "/share");
  await shareJoinLink(dm);
}

test("returning-player", async ({ devices, baseURL: origin }, testInfo) => {
  const phase = phaseMarks(testInfo);
  const { dm, guest, code } = await revokedAnonymousGuest(devices, origin, phase);
  // The old invitation's expiry is revoked-guest's proof; this case needs the fresh link.
  await shareFreshLink(dm, origin);
  phase("reopened");
  const returning = credentials();
  const { page: secondPlayer, context: playerContext } = await devices.newDevice();
  await playerContext.addInitScript(guidePreference);
  await accountPost(guest.context(), origin, "auth/sign-up/email", returning);
  await accountPost(playerContext, origin, "auth/sign-in/email", returning);
  phase("accounts ready");
  const freshLink = new URL(await dm.evaluate(() => window.invitationForTest));
  await visitPage(guest, origin, freshLink.pathname + freshLink.search);
  await guest.getByRole("button", { name: "Find characters", exact: true }).click();
  await guest.getByPlaceholder("What should the party call you?").fill("Returning player");
  await guest.getByRole("button", { name: "Join room", exact: true }).click();
  await afterJoining(guest);
  await expect(guest.locator(".room-code")).toHaveText(code);
  phase("returning joined");
  await visitPage(secondPlayer, origin, "/account");
  // A player-only account: no hosting allowance or DM encounters card, while personal
  // encounter drafts stay one link away; Resume leads each membership's actions.
  const playerCard = secondPlayer.locator("article.portal-card").filter({ hasText: code });
  await expect(playerCard.locator(".portal-actions button").first()).toHaveText(/^Resume/);
  await expect(secondPlayer.getByTestId("hosting-allowance")).toHaveCount(0);
  await expect(secondPlayer.getByRole("heading", { name: "DM encounters" })).toHaveCount(0);
  await expect(
    secondPlayer.getByRole("link", { name: "Open DM encounters", exact: true }),
  ).toBeVisible();
  await secondPlayer.getByRole("button", { name: "Resume", exact: true }).click();
  await secondPlayer.waitForURL((u) => u.pathname === "/");
  await continueIntoApp(secondPlayer);
  // Account resume already entered a fresh player document. Follow the actual
  // player Home link to inspect the resumed room; retain the later cold reload.
  await secondPlayer.evaluate(() => (window.playerResumeDocumentForAudit = "resumed"));
  await secondPlayer
    .getByRole("link", { name: "Campaign, messages & session status →", exact: true })
    .click();
  await secondPlayer.waitForURL((url) => url.pathname === "/share");
  expect(await secondPlayer.evaluate(() => window.playerResumeDocumentForAudit)).toBe("resumed");
  await expect(secondPlayer.locator(".loot-opening")).toHaveCount(0);
  await expect(secondPlayer.locator(".room-code")).toHaveText(code);
  expect(await secondPlayer.evaluate(async () => (await indexedDB.databases()).length)).toBe(0);
  phase("resumed");
  // Closing the DM's tab is not End session; a fresh player reload still reconnects.
  await dm.close();
  await secondPlayer.reload();
  phase("reload started");
  await continueIntoApp(secondPlayer);
  await expect(secondPlayer.locator(".room-code")).toHaveText(code);
});

test("revoked-guest", async ({ devices, baseURL: origin }, testInfo) => {
  const phase = phaseMarks(testInfo);
  const { dm, guest, link } = await revokedAnonymousGuest(devices, origin, phase);
  // Reopen has acknowledged the new session. The old anonymous invitation read
  // and the DM's fresh invitation read can run together. Finish expiry proof
  // before the DM's link is used, and keep all cold entries/title checks.
  await Promise.all([
    (async () => {
      await visitPage(guest, origin, new URL(link).pathname + new URL(link).search);
      // The join link looks up its characters by itself (plan Q15); the expired session is
      // reported once, without a Find characters tap.
      await expect(
        guest.locator("[data-sonner-toast]").filter({ hasText: "invitation has expired" }),
      ).toBeVisible();
    })(),
    shareFreshLink(dm, origin),
  ]);
  phase("reopened");
  const freshLink = new URL(await dm.evaluate(() => window.invitationForTest));
  expect(freshLink.searchParams.get("session")).toBeTruthy();
});

test("campaign-choice", async ({ devices, baseURL: origin }, testInfo) => {
  const desktop = devices.page;
  const { other: phone } = await signedInDevices(devices, origin);
  // These are routine transitions from the already signed-in account pages.
  // Use real links and retain the helper's same-document/startup assertions;
  // the ownership, layout and interrupted-hydration scenarios retain cold loads.
  const visit = (p, path) => navigateAccountScenario(p, origin, path);
  await phone.setViewportSize({ width: 390, height: 844 });
  const members = async () => {
    const response = await getWithReset(desktop.context().request, `${origin}/api/account/library`);
    expect(response.ok()).toBeTruthy();
    return (await response.json()).members;
  };
  await visit(phone, "/share");
  await phone.getByRole("button", { name: "Start a room", exact: true }).click();
  await phone.getByRole("button", { name: "Create room", exact: true }).click();
  await phone.getByRole("button", { name: "Share join link", exact: true }).waitFor();
  // No manual trip to My account: the new room must be available on device two.
  await expect.poll(async () => (await members()).length).toBe(1);
  const firstCode = (await members())[0].code;

  await visit(desktop, "/share");
  await desktop.getByRole("button", { name: "Start a room", exact: true }).click();
  await expect(
    desktop.getByRole("link", { name: "Resume a saved campaign", exact: true }),
  ).toBeVisible();
  await expect(
    desktop.getByRole("heading", {
      name: "You already have saved campaigns",
      exact: true,
    }),
  ).toBeVisible();
  await expect(desktop.getByRole("button", { name: "Create room", exact: true })).toBeDisabled();
  // Online campaign limit (default 2): the host sees the allowance before creating.
  await expect(desktop.getByText("1 of 2 online campaigns", { exact: true })).toBeVisible();
  await desktop.screenshot({
    path: testInfo.outputPath("saved-campaign-choice.png"),
    fullPage: true,
  });
  await desktop
    .getByRole("checkbox", {
      name: "Create a separate room from this device’s copy",
      exact: true,
    })
    .check();

  let blocked = 0;
  const rejectLink = (route) => {
    blocked++;
    return route.abort("failed");
  };
  await desktop.route("**/api/account/link", rejectLink);
  await desktop.getByRole("button", { name: "Create room", exact: true }).click();
  await expect.poll(() => blocked).toBe(1);
  await expect(
    desktop.getByRole("alert").filter({
      hasText: "Room saved to your account, but its display name could not be updated",
    }),
  ).toBeVisible();
  const secondCode = await desktop.locator(".room-code").innerText();
  expect(secondCode).not.toBe(firstCode);
  expect((await members()).length).toBe(2);
  await desktop.unroute("**/api/account/link", rejectLink);
  await desktop.getByRole("button", { name: "Retry account save", exact: true }).click();
  await expect.poll(async () => (await members()).length).toBe(2);
  await expect(desktop.locator(".room-code")).toHaveText(secondCode);

  await visit(phone, "/account");
  await expect(phone.getByTestId("hosting-allowance")).toContainText("2 of 2 online campaigns");
  await expect(phone.getByTestId("hosting-allowance")).toContainText("offline on your device");
  const old = phone.locator("article.portal-card").filter({ hasText: firstCode });
  await expect(
    old.getByText("Open on this device · Current campaign", { exact: true }),
  ).toBeVisible();
  await old.getByRole("button", { name: "Resume", exact: true }).click();
  expect(await answerThemedDialog(phone, { accept: false })).toContain("separate rooms");
  expect(new URL(phone.url()).pathname).toBe("/account");
  await old.getByRole("button", { name: "Resume", exact: true }).click();
  await answerThemedDialog(phone);
  await phone.waitForURL((url) => url.pathname === "/");
  await visit(phone, "/share");
  await expect(phone.locator(".room-code")).toHaveText(firstCode);
  expect((await members()).length).toBe(2);
});

test("layout", async ({ devices, baseURL: origin }, testInfo) => {
  const { page } = devices;
  const { page: desktop } = await devices.newDevice(1280);
  const visit = (p, path) => visitPage(p, origin, path);
  const inspectLayout = async (device, width) => {
    await device.setViewportSize({ width, height: 900 });
    for (const path of ["/welcome", "/downloads", "/help", "/updates", "/account"]) {
      await visit(device, path);
      assert.ok((await device.locator("body").innerText()).length > 200);
      assert.ok(
        await device.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        `Overflow ${path} ${width}`,
      );
      await device.screenshot({
        path: testInfo.outputPath(`website-${path.slice(1)}-${width}.png`),
        fullPage: true,
      });
    }
  };
  // Independent public-page scans retain every cold-load/layout assertion. The
  // phone still performs the original actual-link transitions after both finish.
  await Promise.all([inspectLayout(desktop, 1280), inspectLayout(page, 390)]);
  // Exercise client-side route transitions as well as direct navigation. Providers
  // must stay mounted while the router renders the previous page during a lazy load.
  await page.getByRole("link", { name: "Downloads", exact: true }).first().click();
  await page.getByRole("heading", { name: "One party. Your platform.", exact: true }).waitFor();
  await page.getByRole("link", { name: "My account", exact: true }).first().click();
  await continueIntoApp(page);
  await page.getByRole("heading", { name: "Good to see you again", exact: true }).waitFor();
});

test("resume-queue", async ({ devices, baseURL: origin }, testInfo) => {
  // This profile must exercise the real startup selector. The shared gameplay
  // navigation helper otherwise claims its local DM campaign automatically.
  devices.page.guestAccessAudit = true;
  const { other: device } = await signedInDevices(devices, origin);
  const visit = (p, path) => visitPage(p, origin, path);
  const firstCode = (await createAndSaveRoom(device, origin, navigateAccountScenario))[0].code;
  async function resumeSaved() {
    // Every caller has deliberately loaded the library, including the reloads
    // after injecting stored queues. Do not add another unrelated document load.
    expect(new URL(device.url()).pathname).toBe("/account");
    await expect(device.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
    const card = device.locator("article.portal-card").filter({ hasText: firstCode });
    await card.getByRole("button", { name: "Resume", exact: true }).click();
    await device.waitForURL((url) => url.origin === origin && url.pathname === "/");
    await waitForDmCampaign(device);
    expect(await device.locator(".loot-opening").count()).toBe(0);
  }
  // A lost Live response must remain recoverable, then an acknowledged stale
  // queue must open from both account cards and the startup selector. Room
  // creation already saved the source device cache and opened My account.
  const original = await device.evaluate(() => {
    const key = `quire.cloud.v2.${localStorage.getItem("quire.campaign.v1")}`;
    return { key, session: JSON.parse(localStorage.getItem(key)) };
  });
  const queued = {
    ...original.session,
    pending: [{ id: "audit-resume-noop", kind: "patch", changes: [] }],
    batchId: "audit-original-batch",
  };
  await device.evaluate(({ key, queued }) => localStorage.setItem(key, JSON.stringify(queued)), {
    key: original.key,
    queued,
  });
  await resumeSaved();
  await navigateAccountScenario(device, origin, "/share");
  await device.getByRole("button", { name: /^Connection & recovery/ }).click();
  await expect(
    device
      .getByRole("tabpanel", { name: "Room", exact: true })
      .getByRole("status")
      .filter({ hasText: /1 unsynced change/ }),
  ).toBeVisible();
  const download = device.waitForEvent("download");
  await device.getByRole("button", { name: "Export pending actions", exact: true }).click();
  const exported = JSON.parse(
    await (await import("node:fs/promises")).readFile(await (await download).path(), "utf8"),
  );
  expect(exported.commands[0].id).toBe("audit-resume-noop");
  await device.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(
    device
      .getByRole("tabpanel", { name: "Room", exact: true })
      .getByRole("status")
      .filter({ hasText: /Room online.*Play active.*Saved to room/ }),
  ).toBeVisible();

  // The first queued Resume selected the canonical account copy. Subsequent
  // injections must use its active key; the source copy remains for recovery.
  original.key = await device.evaluate(
    () => `quire.cloud.v2.${localStorage.getItem("quire.campaign.v1")}`,
  );

  // Retry above has already acknowledged this no-op batch. Each entry proof
  // now owns a different device cache and only reads the same server receipt.
  // Complete both independently before testing the changed-seat archive below.
  await Promise.all(
    [
      ["account", 1360],
      ["startup", 390],
    ].map(async ([entry, width]) => {
      const target = entry === "startup" ? devices.page : device;
      if (entry === "account") await visit(target, "/account");
      else {
        // This untouched device still has its signed-in cold account document.
        // The actual cold startup below fetches the new membership after injection.
        expect(new URL(target.url()).pathname).toBe("/account");
        await expect(target.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
      }
      await target.evaluate(
        ({ key, queued }) => {
          localStorage.setItem(key, JSON.stringify(queued));
          localStorage.setItem("quire.guide.offer.v3", "seen");
        },
        { key: original.key, queued },
      );
      await target.setViewportSize({ width, height: 900 });
      if (entry === "account") await resumeSaved();
      else {
        await visit(target, "/");
        await target.getByRole("heading", { name: "Choose your campaign" }).waitFor();
        await target
          .locator("section.ledger-card")
          .filter({ hasText: firstCode })
          .getByRole("button", { name: "Resume", exact: true })
          .click();
        await expect(target.getByRole("heading", { name: "Desk", exact: true, level: 1 })).toBeVisible();
      }
      await expect
        .poll(() =>
          target.evaluate(
            (key) => JSON.parse(localStorage.getItem(key)).pending.length,
            original.key,
          ),
        )
        .toBe(0);
      expect(await target.locator(".loot-opening").count()).toBe(0);
      await target.screenshot({
        path: testInfo.outputPath(`dm-stale-queue-${entry}-${width}.png`),
        fullPage: true,
      });
    }),
  );

  // Changed-seat work is exported separately; never submitted as the new seat.
  await navigateAccountScenario(device, origin, "/account");
  await device.evaluate(
    ({ key, queued }) => {
      localStorage.setItem(
        key,
        JSON.stringify({
          ...queued,
          seatId: "audit-old-seat",
          batchId: "audit-old-seat-batch",
          pending: [{ id: "audit-old-seat-action", kind: "patch", changes: [] }],
        }),
      );
    },
    { key: original.key, queued },
  );
  await visit(device, "/account");
  await resumeSaved();
  await navigateAccountScenario(device, origin, "/account");
  await expect(device.getByRole("heading", { name: "Device recovery copies" })).toBeVisible();
  const recoveryDownload = device.waitForEvent("download");
  await device.getByRole("button", { name: "Export device recovery copy" }).click();
  const recovery = JSON.parse(
    await (
      await import("node:fs/promises")
    ).readFile(await (await recoveryDownload).path(), "utf8"),
  );
  expect(recovery.seatId).toBe("audit-old-seat");
  expect(recovery.commands[0].id).toBe("audit-old-seat-action");
  expect(recovery.token).toBeUndefined();

  // Verify the actual account action and its desk notice, including a cold
  // reload. Only the exact saved DM room authorizes the old work.
  const legacySubmissions = [];
  device.on("request", (request) => {
    if (request.postData()?.includes("audit-legacy-action")) legacySubmissions.push(request.url());
  });
  const legacy = {
    ownedKey: `lootsplit.revoked-recovery:${firstCode}:audit`,
    privateKey: "lootsplit.revoked-recovery:UNSAVED:audit",
    raw: JSON.stringify({
      code: firstCode,
      seatId: "legacy-seat",
      batchId: "legacy-batch",
      commands: [{ id: "audit-legacy-action", kind: "patch", changes: [] }],
      exportedAt: 1,
      token: "legacy-secret-must-stay-private",
    }),
  };
  await device.evaluate(({ ownedKey, privateKey, raw }) => {
    localStorage.setItem(ownedKey, raw);
    localStorage.setItem(privateKey, JSON.stringify({ code: "UNSAVED", commands: [] }));
  }, legacy);
  await visit(device, "/account");
  const deviceRecovery = device.getByRole("region", { name: "Device recovery copies" });
  await deviceRecovery
    .getByRole("button", { name: "Verify older recovery copies", exact: true })
    .click();
  await expect(deviceRecovery.getByRole("status")).toContainText(
    "Ownership checked. 1 recovery copy is available to export.",
  );
  await expect(deviceRecovery.getByRole("status")).toContainText(
    "1 older copy could not be matched",
  );
  await visit(device, "/account");
  const verifiedCopy = deviceRecovery
    .getByText(`${firstCode}: 1 unsent device actions`, { exact: true })
    .locator("..");
  await expect(verifiedCopy).toBeVisible();
  const verifiedDownload = device.waitForEvent("download");
  await verifiedCopy
    .getByRole("button", { name: "Export device recovery copy", exact: true })
    .click();
  const verifiedExport = JSON.parse(await readFile(await (await verifiedDownload).path(), "utf8"));
  expect(verifiedExport.commands[0].id).toBe("audit-legacy-action");
  expect(verifiedExport.seatId).toBe("legacy-seat");
  expect(verifiedExport.batchId).toBe("legacy-batch");
  expect(verifiedExport.token).toBeUndefined();
  expect(await device.evaluate(({ ownedKey }) => localStorage.getItem(ownedKey), legacy)).toBe(
    legacy.raw,
  );
  expect(await device.evaluate(({ privateKey }) => localStorage.getItem(privateKey), legacy)).toBe(
    JSON.stringify({ code: "UNSAVED", commands: [] }),
  );
  await navigateAccountScenario(device, origin, "/");
  const review = device.getByRole("link", {
    name: "Review device recovery copies in My account",
    exact: true,
  });
  await expect(review).toBeVisible();
  await expect(
    device.getByRole("link", { name: "Verify ownership in My account", exact: true }),
  ).toHaveCount(0);
  await device.setViewportSize({ width: 390, height: 844 });
  await device.screenshot({
    path: testInfo.outputPath("legacy-recovery-checked-phone.png"),
    fullPage: true,
  });
  await device.evaluate(() => {
    window.recoveryDocumentForAudit = "same-document";
  });
  await review.click();
  await expect(deviceRecovery).toBeVisible();
  expect(await device.evaluate(() => window.recoveryDocumentForAudit)).toBe("same-document");
  expect(await device.locator(".loot-opening").count()).toBe(0);
  await expect(verifiedCopy).toBeVisible();
  await device.screenshot({
    path: testInfo.outputPath("legacy-recovery-account-phone.png"),
    fullPage: true,
  });
  await device.setViewportSize({ width: 1360, height: 900 });
  await device.screenshot({
    path: testInfo.outputPath("legacy-recovery-account-desktop.png"),
    fullPage: true,
  });
  expect(legacySubmissions).toEqual([]);
});

test("dm-resume", async ({ devices, baseURL: origin }, testInfo) => {
  const { page } = devices;
  const visit = (p, path) => navigateAccountScenario(p, origin, path);
  const { other } = await signedInDevices(devices, origin, { deferPrimaryLibrary: true });
  const firstCode = (await createAndSaveRoom(other, origin, navigateAccountScenario))[0].code;
  // This is the primary device's first cold library entry, after the room exists.
  await visit(page, "/account");
  await expect(page.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
  const beforeTransportError = await page.evaluate(() =>
    Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith("quire."))),
  );
  // A successful server operation may lose its JSON response to a gateway.
  // Recovery rereads the library; it must never clear or replay this queue.
  const loseAccountResponse = async (route) => {
    await route.fetch();
    await route.fulfill({
      status: 502,
      contentType: "text/html",
      body: "<!DOCTYPE html><h1>Gateway error</h1>",
    });
  };
  await page.route("**/api/account/resume", loseAccountResponse);
  await page
    .locator("article.portal-card")
    .filter({ hasText: firstCode })
    .getByRole("button", { name: "Resume", exact: true })
    .click();
  await expect(page.getByRole("alert").filter({ hasText: /unreadable response/ })).toBeVisible();
  expect(
    await page.evaluate(() =>
      Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith("quire."))),
    ),
  ).toEqual(beforeTransportError);
  await page.unroute("**/api/account/resume", loseAccountResponse);
  await page.getByRole("button", { name: "Refresh campaign list", exact: true }).click();
  await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeEnabled();
  await expect(page.getByRole("alert").filter({ hasText: /unreadable response/ })).toHaveCount(0);

  // Simulate navigation/storage interruption during the first account campaign
  // hydration. Its durable revision must remain old so a reload repairs the copy.
  await page.addInitScript(() => {
    const clear = IDBObjectStore.prototype.clear;
    IDBObjectStore.prototype.clear = function (...args) {
      const result = clear.apply(this, args);
      if (
        this.name === "purses" &&
        localStorage.getItem("quire.campaign.v1")?.startsWith("account-") &&
        !sessionStorage.getItem("audit-allow-hydration")
      ) {
        sessionStorage.setItem("audit-interrupted-hydration", "yes");
        queueMicrotask(() => this.transaction.abort());
      }
      return result;
    };
  });
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await page.waitForFunction(() => sessionStorage.getItem("audit-interrupted-hydration") === "yes");
  await expect
    .poll(() =>
      page.evaluate(() => {
        const id = localStorage.getItem("quire.campaign.v1");
        return JSON.parse(localStorage.getItem(`quire.cloud.v2.${id}`)).revision;
      }),
    )
    .toBe(0);
  await page.evaluate(() => sessionStorage.setItem("audit-allow-hydration", "yes"));
  // Deliberately reload after the interrupted IndexedDB hydration above.
  await visitPage(page, origin, "/share");
  await expect(
    page.getByRole("button", {
      name: "DM, dungeon master. Change role.",
      exact: true,
    }),
  ).toBeVisible();
  await endSession(page, origin, navigateAccountScenario);
  const saved = await createAndSaveRoom(page, origin, navigateAccountScenario);
  assert.equal(saved.length, 2);
  const secondCode = saved.find((m) => m.code !== firstCode).code;
  await endSession(page, origin, navigateAccountScenario);
  // Both rooms are closed before these independent device layout checks. Finish
  // both ready libraries/screenshots before any subsequent reopen changes them.
  await Promise.all(
    [
      [page, 390],
      [other, 1360],
    ].map(async ([p, width]) => {
      await p.setViewportSize({ width, height: 900 });
      await visit(p, "/account");
      await p.getByRole("button", { name: "Reopen as DM", exact: true }).nth(1).waitFor();
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        true,
      );
      await p.screenshot({
        path: testInfo.outputPath(`dm-resume-closed-${width}.png`),
        fullPage: true,
      });
    }),
  );
  async function resumeFromAccount(p, code, label) {
    // The card-layout checks already loaded both libraries. Reuse that ready
    // account page; later cross-room resumes still navigate here from the desk.
    if (new URL(p.url()).pathname !== "/account") await visit(p, "/account");
    await expect(p.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
    const card = p.locator("article.portal-card").filter({ hasText: code });
    // A same-named newer room may ask first ("separate rooms"); accept it if it does.
    const acceptSeparate = await autoAnswerThemedDialogs(p);
    await card.getByRole("button", { name: label, exact: true }).click();
    await p.waitForURL((url) => url.origin === origin && url.pathname === "/");
    await acceptSeparate.stop();
    await waitForDmCampaign(p);
    assert.equal(
      await p.locator(".loot-opening").count(),
      0,
      "Account resume must not replay startup",
    );
    const active = await p.evaluate(() => {
      const id = localStorage.getItem("quire.campaign.v1");
      const session = JSON.parse(localStorage.getItem(`quire.cloud.v2.${id}`));
      return { code: session.code, role: session.role };
    });
    assert.deepEqual(active, { code, role: "dm" });
  }
  // Each device reopens a different closed room. Keep both complete UI/role/
  // startup assertions, then wait for both before the cross-room resume checks.
  await Promise.all([
    resumeFromAccount(other, secondCode, "Reopen as DM"),
    resumeFromAccount(page, firstCode, "Reopen as DM"),
  ]);
  // Both saved campaigns also remain resumable after the first reopen, on either device.
  await Promise.all([
    resumeFromAccount(page, secondCode, "Resume"),
    resumeFromAccount(other, firstCode, "Resume"),
  ]);
});

test("shared-recovery", async ({ devices, baseURL: origin }, testInfo) => {
  const { page } = devices;
  // This recovery uses one device. Keep its real signup and cold account entry.
  await accountPost(devices.context, origin, "auth/sign-up/email", credentials());
  await visitPage(page, origin, "/account");
  await expect(page.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
  await prepareDmFixture(page, origin, { useAccountLink: true });
  const [member] = await createAndSaveRoom(page, origin, navigateAccountScenario);
  const encounter = blankEncounter();
  encounter.name = "Complete shared recovery";
  encounter.notes = "Encounter notes survive deletion and shared recovery.";
  const encounterId = crypto.randomUUID();
  await accountPost(page.context(), origin, "encounters/create", {
    id: encounterId,
    code: member.code,
    encounter,
  });
  await accountPost(page.context(), origin, "encounters/roll", {
    id: encounterId,
    revision: 0,
    formula: "1d20",
    manual: true,
    total: 12,
    requestKey: crypto.randomUUID(),
  });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.getByRole("button", { name: "Delete shared campaign", exact: true }).click();
  // Deleting first offers a downloaded copy of the campaign (owner decision 2026-10-28), in the
  // device backup format Import reads.
  const campaignDownload = page.waitForEvent("download");
  const offered = await answerThemedDialog(page);
  assert.match(offered, /safest long-term copy/);
  const campaignFile = JSON.parse(await readFile(await (await campaignDownload).path(), "utf8"));
  assert.equal(campaignFile.kind, "quire");
  assert.equal(campaignFile.campaignRecovery, undefined);
  await answerThemedDialog(page, { value: member.code });
  await expect(
    page.getByRole("status").filter({ hasText: "Shared campaign deleted" }),
  ).toBeVisible();
  const restore = page.getByRole("button", { name: "Restore shared records", exact: true });
  await expect(restore).toBeVisible();
  await restore.click();
  await answerThemedDialog(page);
  await page.waitForURL((url) => url.pathname === "/");
  await expect(page.getByRole("heading", { name: "Desk", exact: true, level: 1 })).toBeVisible();
  await expect(page.locator(".loot-opening")).toHaveCount(0);
  const libraryResponse = await getWithReset(page.context().request, origin + "/api/account/library");
  expect(libraryResponse.ok()).toBeTruthy();
  const library = await libraryResponse.json();
  const restored = library.members.find((m) => m.has_recovery);
  assert.ok(restored);
  assert.notEqual(restored.code, member.code);
  assert.equal(
    library.backups.length,
    1,
    "The complete private backup stays available after restoration",
  );
  await navigateAccountScenario(page, origin, "/encounters");
  await chooseOption(page.getByLabel("Save in", { exact: true }), restored.code);
  await page.getByRole("button", { name: /Complete shared recovery/ }).click();
  await expect(
    page.getByRole("heading", { name: "Complete shared recovery", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Builder & generator", exact: true }).click();
  await expect(page.getByLabel(/Scene & DM notes/)).toHaveValue(encounter.notes);
  await page.getByRole("button", { name: "Roll history", exact: true }).click();
  await expect(page.locator(".encounter-rolls")).toContainText("12");
  await page.screenshot({
    path: testInfo.outputPath("shared-recovery-mobile.png"),
    fullPage: true,
  });
  await navigateAccountScenario(page, origin, "/account");
  await page.setViewportSize({ width: 1280, height: 900 });
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download recovery records", exact: true }).click();
  const download = await downloaded;
  const records = JSON.parse(await readFile(await download.path(), "utf8"));
  assert.equal(records.records.sourceCode, member.code);
  assert.equal(records.records.encounters[0].body.notes, encounter.notes);
  assert.equal(records.records.encounterRolls[0].body.total, 12);
  await page.screenshot({
    path: testInfo.outputPath("shared-recovery-desktop.png"),
    fullPage: true,
  });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
});

// Online backups per campaign (owner decision 2026-10-28): the Backups section states the limit
// and offers Download a copy; once the open campaign has 3 online backups it names the one the
// next save replaces, with Download it first, and Save asks before replacing it.
test("backup-limit", async ({ devices, baseURL: origin }, testInfo) => {
  const { page } = devices;
  await accountPost(devices.context, origin, "auth/sign-up/email", credentials());
  await visitPage(page, origin, "/account");
  await expect(page.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
  await prepareDmFixture(page, origin, { useAccountLink: true });
  await navigateAccountScenario(page, origin, "/account");
  await page.getByRole("tab", { name: "Backups", exact: true }).click();
  const note = page.getByTestId("backup-limit-note");
  await expect(note).toContainText("Online backups are limited to 3 per campaign");
  await expect(note).toContainText("has not downloaded");
  const restoreButtons = page.getByRole("button", { name: "Restore as new", exact: true });
  for (let saved = 1; saved <= 3; saved++) {
    await expect(page.getByTestId("backup-rotation-notice")).toHaveCount(0);
    await page.getByRole("button", { name: "Save current campaign", exact: true }).click();
    await expect(restoreButtons).toHaveCount(saved);
  }
  const rotation = page.getByTestId("backup-rotation-notice");
  await expect(rotation).toContainText("This replaces your oldest online backup of");
  await expect(page.locator(".portal-backup-tag")).toHaveCount(1);
  for (const [width, name] of [
    [320, "backup-limit-320.png"],
    [1280, "backup-limit-desktop.png"],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(rotation).toBeVisible();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `no sideways scroll at ${width}px`);
    await page.screenshot({ path: testInfo.outputPath(name), fullPage: true });
  }
  // Download it first saves the backup that would be replaced, in the format Import reads.
  const firstDownload = page.waitForEvent("download");
  await rotation.getByRole("button", { name: "Download it first", exact: true }).click();
  const oldest = JSON.parse(await readFile(await (await firstDownload).path(), "utf8"));
  assert.equal(oldest.kind, "quire");
  // Download a copy saves the open campaign and updates the reminder.
  const copyDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download a copy", exact: true }).click();
  const copy = JSON.parse(await readFile(await (await copyDownload).path(), "utf8"));
  assert.equal(copy.kind, "quire");
  await expect(note).toContainText("This device last downloaded");
  // Saving again asks first, then replaces only the oldest: still 3 online backups.
  await page.getByRole("button", { name: "Save current campaign", exact: true }).click();
  const asked = await answerThemedDialog(page, { accept: false });
  assert.match(asked, /This replaces your oldest online backup of/);
  await expect(restoreButtons).toHaveCount(3);
  await page.getByRole("button", { name: "Save current campaign", exact: true }).click();
  await answerThemedDialog(page);
  await expect(page.getByRole("status").filter({ hasText: "It replaced" })).toBeVisible();
  await expect(restoreButtons).toHaveCount(3);
  const library = await (await getWithReset(page.context().request, origin + "/api/account/library")).json();
  assert.equal(library.backups.length, 3);
  assert.equal(new Set(library.backups.map((b) => b.campaign_key)).size, 1, "one campaign");
  await page.setViewportSize({ width: 320, height: 900 });
  await page.screenshot({ path: testInfo.outputPath("backup-limit-after-320.png"), fullPage: true });
});
