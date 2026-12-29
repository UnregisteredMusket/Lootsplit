import { openApplication, continueIntoApp, waitForHydration, NOT_FOUND_AUDIT_PATH } from "./title-screen-navigation.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { verifyAndroidDownload } from "./android-download-audit.mjs";
import { readFileSync } from "node:fs";
import { PUBLIC_PAGE_META } from "../src/lib/deployment/public-urls.mjs";
const release = JSON.parse(readFileSync("src/lib/website/release.json", "utf8"));
const origin = process.env.AUDIT_ORIGIN || "http://127.0.0.1:8080";
const output = process.env.WEBSITE_SCREENSHOTS || "test-results/website";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const failures = [];
/** Product screenshots whose load was cancelled by navigation; each must still exist. */
const abortedShots = new Set();
const externalFailures = [];
try {
  // Public pages are drawn in the server HTML, not "Checking campaign access…" while the
  // account check runs (QA pass 2026-11). My account still waits for it, so it is not listed.
  for (const [path, heading] of [
    ["welcome", "Split loot and"],
    ["features", "What do you need to do"],
    ["help", "How can we help?"],
    ["privacy", "Privacy at Lootsplitter"],
    ["updates", "Lootsplitter release notes"],
    ["resources", "Lootsplitter sources, credits and licenses"],
    ["donate", "Support Lootsplitter"],
    // The public item look-up (2026-12-24): the list and an item page arrive whole, price included.
    ["items", "Look up"],
    ["items/longsword", "You pay at this shop"],
  ]) {
    const html = await (await fetch(`${origin}/${path}`, { headers: { accept: "text/html" } })).text();
    // The gate's placeholder (a status <main>), not the words: the Updates page may quote them.
    assert.ok(!/role="status"[^>]*>\s*Checking campaign access/.test(html), `${path} server HTML waits for the account check`);
    assert.ok(html.includes(heading), `${path} server HTML lacks its heading`);
  }
  {
    // An item page names its own address to search engines (the tag is written into the server
    // HTML, so it is read there and not after an in-app move from another page).
    const html = await (await fetch(`${origin}/items/gauntlets-of-ogre-power`, { headers: { accept: "text/html" } })).text();
    assert.ok(html.includes('<link rel="canonical" href="https://lootsplitter.com/items/gauntlets-of-ogre-power">'), "item page canonical");
    assert.ok(!/<meta name="robots"/.test(html), "item page is not noindex");
  }
  // Phones (320, 390), tablet (768) and desktop: no horizontal page scroll anywhere.
  const widths = [1280, 768, 390, 320];
  for (const width of widths) {
    // Each viewport is its own simulated visitor on disposable local servers, so
    // 32 public page loads do not spend the shared per-address account limit
    // that later audit steps rely on. Live audits never send this header.
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname);
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      extraHTTPHeaders: local
        ? { "cf-connecting-ip": `2001:db8:${crypto.randomUUID().slice(0, 4)}:${crypto.randomUUID().slice(0, 4)}::1` }
        : {},
    });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on("pageerror", (e) => failures.push(e.message));
    page.on("requestfailed", (r) => {
      const entry = { url: r.url(), error: r.failure()?.errorText };
      // A lazy product screenshot still loading when the audit navigates away is cancelled by
      // the browser (net::ERR_ABORTED), which is not a broken asset. Each one is fetched again
      // at the end and must answer 200.
      if (entry.error === "net::ERR_ABORTED" && r.resourceType() === "image" && new URL(r.url()).pathname.startsWith("/product/"))
        return abortedShots.add(new URL(r.url()).pathname);
      // Likewise the promo video, which streams in chunks and is cancelled by any navigation
      // (live audit of 055851e, 2026-10-28). It is checked again at the end with a HEAD request.
      if (entry.error === "net::ERR_ABORTED" && r.resourceType() === "media" && new URL(r.url()).pathname.startsWith("/media/"))
        return abortedShots.add(new URL(r.url()).pathname);
      (r.url().startsWith(origin) ? failures : externalFailures).push(entry);
    });
    for (const [path, heading] of [
      ["welcome", "Split loot and"],
      ["features", "What do you need to do"],
      ["downloads", "Use Lootsplitter"],
      ["updates", "Lootsplitter release notes"],
      ["help", "How can we help?"],
      ["resources", "Lootsplitter sources, credits and licenses"],
      ["donate", "Support Lootsplitter"],
      ["privacy", "Privacy at Lootsplitter"],
      ["community", "Find a group"],
      ["account", "Sign in to Lootsplitter"],
    ]) {
      // The live /account page loads Cloudflare Turnstile, whose challenge traffic can keep the
      // network busy well past 20 s, so that page waits for load plus its heading instead of
      // networkidle (the 2026-10-28 release audit timed out there after a successful deploy).
      const response = await openApplication(page, `${origin}/${path}`, {
        waitUntil: path === "account" ? "load" : "networkidle",
      });
      assert.equal(response.status(), 200);
      await page.getByRole("heading", { level: 1 }).filter({ hasText: heading }).waitFor();
      // Each public page carries its own title, one description and matching share tags (W3).
      const meta = PUBLIC_PAGE_META[`/${path}`];
      if (meta && width === 1280) {
        assert.equal(await page.title(), meta.title, `${path} title`);
        const descriptions = await page.locator('meta[name="description"]').evaluateAll((els) => els.map((e) => e.getAttribute("content")));
        assert.deepEqual(descriptions, [meta.description], `${path} description`);
        assert.equal(await page.locator('meta[property="og:title"]').getAttribute("content"), meta.title);
        assert.equal(await page.locator('meta[property="og:description"]').getAttribute("content"), meta.description);
      }
      if (path === "welcome" && width === 1280) {
        const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
        assert.equal(ld.length, 1, "one JSON-LD block on the home page");
        assert.deepEqual(JSON.parse(ld[0])["@graph"].map((n) => n["@type"]), ["WebSite", "Organization"]);
        await page.getByText("DMs need a free account to host.", { exact: false }).first().waitFor();
      }
      if (path === "welcome") {
        // Refresh (owner, 2026-12-25; copy concept 2026-12-28): the first line says what
        // Lootsplitter is, the compass Desk and Home stand side by side, and the joining steps
        // live in the player guide.
        await page.getByText("Free campaign tools for 5E and other tabletop RPGs", { exact: true }).first().waitFor();
        assert.equal(await page.getByRole("list", { name: "How joining works", exact: true }).count(), 0);
        assert.deepEqual(await page.locator(".ls-seats figcaption").allInnerTexts(), ["Desk, for the Dungeon Master", "Home, for players"]);
        assert.deepEqual(
          await page.locator(".ls-seats img").evaluateAll((a) => a.map((n) => new URL(n.currentSrc || n.src).pathname)),
          ["/product/phone-desk.webp", "/product/phone-home.webp"],
        );
        // On a phone the maker's note folds after its second paragraph; one tap shows the rest.
        const more = page.getByRole("button", { name: "Read the whole note", exact: true });
        if (width <= 700) {
          assert.equal(await page.locator(".ls-why-rest-text p").first().isVisible(), false);
          await more.click();
          assert.equal(await page.locator(".ls-why-rest-text p").first().isVisible(), true);
          assert.equal(await more.count(), 0);
        } else {
          assert.equal(await more.isVisible(), false);
          assert.equal(await page.locator(".ls-why-rest-text p").first().isVisible(), true);
        }
        assert.match(
          await page.getByRole("link", { name: "Read the player guide", exact: true }).getAttribute("href"),
          /^\/help\?guide=player#first-campaign$/,
        );
        // The maker's note, signed with the owner's public handle.
        const why = page.locator("section#why, section[aria-labelledby='why']");
        assert.equal(await why.getByRole("heading", { name: "Why did I create Lootsplitter?", level: 2 }).count(), 1);
        assert.equal(await why.locator(".ls-why-signature").innerText(), "— UnregisteredMusket");
        // The kobold mascot heads the note; the kobold mark is the header logo (owner's brand set, 2026-10-23).
        assert.match(await why.locator("img.ls-why-mascot").getAttribute("alt"), /kobold/);
        assert.equal(await page.locator(".ls-header .ls-brand img").getAttribute("src"), "/brand/kobold-icon-128.png");
        await why.getByText("That’s why I created Lootsplitter: to save you time, and to smite shopping episodes forever.", { exact: true }).waitFor();
        // Owner, 2026-10-23: the note sits right under "Where it all began" (the loot section).
        assert.equal(
          await page.locator("main > section[aria-labelledby='loot'] + section").getAttribute("aria-labelledby"),
          "why",
        );
        // Copy concept (owner's implementation prompt, 2026-12-28): the eight-card catalog is a
        // short route into Features; the free item look-up sits right under its heading.
        assert.equal(await page.locator(".ls-carousel").count(), 0);
        assert.equal(
          await page.locator("section[aria-labelledby='areas']").getByRole("link", { name: "Browse all features", exact: true }).getAttribute("href"),
          "/features",
        );
        assert.equal(
          await page.locator("#item-lookup + .ls-card").getByLabel("Item name", { exact: true }).count(),
          1,
          "the look-up follows its heading",
        );
        // The worked split and the picture's caption stay separate examples.
        await page.getByText(/Each gets 33 gp, 3 sp and 3 cp\./).waitFor();
        await page.getByText(/The Wayfarers keep 426 gp worth of coins/).waitFor();
        assert.equal(await page.locator("#flow").count(), 1);
        assert.equal(await page.locator("#roles").count(), 1);
        // Phones get phone-sized captures through <picture media> (W-4).
        const sources = await page.locator("section[aria-labelledby='loot'] picture source").evaluateAll((els) =>
          els.map((e) => ({ media: e.getAttribute("media"), src: e.getAttribute("srcset") })),
        );
        assert.deepEqual(sources, [{ media: "(max-width: 699px)", src: "/product/loot-phone.webp" }]);
      }
      if (path === "privacy" && width === 1280) {
        // Owner decisions 2026-10-23: named as UnregisteredMusket, 30-day deletion, under-13 line.
        const policy = await page.locator("main").innerText();
        assert.match(policy, /run by one person, UnregisteredMusket/);
        assert.match(policy, /deleted within 30 days/);
        assert.match(policy, /not directed at children under 13/);
        assert.doesNotMatch(policy, /Oliver|Storie|UnregisteredMusket_Owner/i);
        for (const id of ["device", "server", "security", "cookies", "others", "deleting", "children", "changes"])
          assert.equal(await page.locator(`h2#${id}`).count(), 1, id);
      }
      if (path === "welcome" && width === 1280) {
        // The owner's promo video plays muted and looped in the hero, and can be paused (WCAG 2.2.2).
        const video = page.locator(".ls-hero video.ls-promo-video");
        assert.deepEqual(
          await video.evaluate((v) => ({ muted: v.muted, loop: v.loop, inline: v.playsInline, poster: v.getAttribute("poster") })),
          { muted: true, loop: true, inline: true, poster: "/media/lootsplitter-promo-poster.webp" },
        );
        await page.waitForFunction(() => document.querySelector(".ls-promo-video")?.currentTime > 0.5);
        await page.getByRole("button", { name: "Pause video", exact: true }).click();
        assert.equal(await video.evaluate((v) => v.paused), true);
        await page.getByRole("button", { name: "Play video", exact: true }).click();
        assert.equal(await video.evaluate((v) => v.paused), false);
        // Visitors who ask for reduced motion see the poster until they press play.
        const calm = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
        await openApplication(calm, `${origin}/welcome`, { waitUntil: "networkidle" });
        await calm.waitForTimeout(1500);
        assert.equal(await calm.locator(".ls-promo-video").evaluate((v) => v.paused), true);
        await calm.getByRole("button", { name: "Play video", exact: true }).waitFor();
        await calm.close();
        // W-5: the video waits until it is on screen (preload="none").
        assert.equal(await video.getAttribute("preload"), "none");
      }
      if (path === "welcome" && width === 390) {
        // W-5: phones see the poster only; the video downloads and plays only after a tap.
        const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
        const media = [];
        phone.on("request", (r) => {
          if (/\/media\/lootsplitter-promo\.(webm|mp4)/.test(r.url())) media.push(r.url());
        });
        await openApplication(phone, `${origin}/welcome`, { waitUntil: "networkidle" });
        const start = phone.getByRole("button", { name: "Play video", exact: true });
        await start.waitFor();
        await phone.waitForTimeout(1500);
        assert.equal(await phone.locator(".ls-promo-video").evaluate((v) => v.paused), true);
        assert.deepEqual(media, [], "no promo video download before the tap");
        assert.ok((await start.boundingBox()).height >= 44);
        await start.click();
        await phone.waitForFunction(() => document.querySelector(".ls-promo-video")?.currentTime > 0.3);
        await phone.getByRole("button", { name: "Pause video", exact: true }).click();
        assert.equal(await phone.locator(".ls-promo-video").evaluate((v) => v.paused), true);
        await phone.close();
        // Data saver on a large screen also gets the poster first.
        const saver = await browser.newPage({ viewport: { width: 1280, height: 900 } });
        await saver.addInitScript(() =>
          Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true } }),
        );
        await openApplication(saver, `${origin}/welcome`, { waitUntil: "networkidle" });
        await saver.getByRole("button", { name: "Play video", exact: true }).waitFor();
        assert.equal(await saver.locator(".ls-promo-video").evaluate((v) => v.paused), true);
        await saver.close();
      }
      // One header, one consistent app link label, and a footer route to release details.
      assert.equal(await page.locator(".ls-header").count(), 1);
      assert.equal(await page.locator(".portal-header").count(), 0);
      const appLink = page.getByRole("link", { name: "Open the app", exact: true }).first();
      assert.equal(await appLink.isVisible(), true, `${path} app link hidden at ${width}`);
      assert.ok((await appLink.boundingBox()).height >= 44, `${path} app link target ${width}`);
      for (const old of ["Open app", "Open browser app", "Start your ledger"])
        assert.equal(await page.getByRole("link", { name: old, exact: true }).count(), 0);
      const footerNav = page.getByRole("navigation", { name: "Website footer" });
      for (const label of ["Home", "Features", "Downloads", "Release notes", "Help", "Resources and credits", "Donate", "Privacy"])
        assert.equal(await footerNav.getByRole("link", { name: label, exact: true }).count(), 1, `${path} footer ${label}`);
      assert.equal(
        await footerNav.getByRole("link", { name: "Instagram ↗", exact: true }).getAttribute("href"),
        "https://www.instagram.com/lootsplitterdev/",
      );
      const identity = page.locator(".ls-footer-identity");
      assert.match(
        await identity.innerText(),
        new RegExp(`Android ${release.version.replaceAll(".", "\\.")} \\(build ${release.versionCode}\\)`),
      );
      assert.match(await identity.getAttribute("href"), /\/downloads#release-details$/);
      assert.equal(await page.getByText("About this app & releases", { exact: true }).count(), path === "downloads" ? 1 : 0);
      if (path === "donate")
        // Owner's wording, 2026-10-23.
        await page.getByText(/^For the price of one coffee, you can help support the development of Lootsplitter\./).waitFor();
      // Home is a header tab too (owner request 2026-10-23), marked current on the home page.
      assert.equal(
        await page.locator('.ls-header nav a[href="/welcome"]').getAttribute("aria-current"),
        path === "welcome" ? "page" : null,
      );
      const current = path === "welcome" ? null : `/${path}`;
      // Changelog, Resources and Privacy are marked current in the footer; the rest in the header too.
      const marked = ["/updates", "/resources", "/privacy"].includes(current ?? "") ? ".ls-footer-nav" : ".ls-header nav";
      if (current)
        assert.equal(
          await page.locator(`${marked} a[href="${current}"]`).getAttribute("aria-current"),
          "page",
        );
      if (width <= 768) {
        // The header collapses into an accessible menu button on phones and tablets.
        // Its name says what it does: Open menu, then Close menu (copy concept, 2026-12-28).
        const menu = page.locator(".ls-menu-button");
        assert.equal(await menu.getAttribute("aria-label"), "Open menu");
        const nav = page.locator(".ls-header nav");
        assert.equal(await nav.isVisible(), false);
        assert.equal(await menu.getAttribute("aria-expanded"), "false");
        await menu.click();
        assert.equal(await menu.getAttribute("aria-expanded"), "true");
        assert.equal(await menu.getAttribute("aria-label"), "Close menu");
        for (const label of ["Home", "Features", "Downloads", "Help", "Donate", "My account"])
          await nav.getByRole("link", { name: label, exact: true }).waitFor();
        // Changelog and Resources moved to the footer (owner decision 2026-10-23), beside Home.
        for (const label of ["Release notes", "Resources and credits", "Privacy"])
          assert.equal(await nav.getByRole("link", { name: label, exact: true }).count(), 0);
        await page.keyboard.press("Escape");
        assert.equal(await menu.getAttribute("aria-expanded"), "false");
        assert.equal(await nav.isVisible(), false);
      }
      if (path === "account") {
        // W-1: My account has its own tab title and never shows the app's title screen.
        assert.equal(await page.title(), "My account · Lootsplitter");
        assert.equal(await page.locator(".loot-opening").count(), 0, "account shows no title screen");
        const theme = await page.evaluate(() => {
          const site = getComputedStyle(document.querySelector(".ls-site"));
          const account = getComputedStyle(document.querySelector(".ls-account"));
          return {
            siteBackground: site.backgroundColor,
            accountBackground: account.backgroundColor,
            siteFont: site.fontFamily,
            accountFont: account.fontFamily,
            headingFont: getComputedStyle(document.querySelector(".ls-account h1")).fontFamily,
          };
        });
        assert.equal(theme.accountBackground, theme.siteBackground);
        assert.equal(theme.accountFont, theme.siteFont);
        assert.match(theme.headingFont, /Cormorant Garamond/);
      }
      if (path === "features") {
        // Owner request 2026-10-23: one tab per area instead of a long scroll, major features as
        // expandable cards, smaller ones listed, search and an audience filter.
        const tabs = page.getByRole("tab");
        const ids = ["money", "characters", "markets", "world", "maps", "encounters", "downtime", "together", "library", "platforms"];
        assert.equal(await tabs.count(), ids.length);
        for (const id of ids) {
          assert.equal(await page.locator(`#${id}-panel h2#${id}`).count(), 1, id);
          assert.ok((await page.locator(`#${id}-panel .ls-feature-card`).count()) >= 3, `${id} major`);
          assert.ok((await page.locator(`#${id}-panel .ls-feature-minor li`).count()) >= 3, `${id} minor`);
        }
        // One area at a time: a short page, not a long scroll.
        assert.equal(await page.locator("[role=tabpanel]:not([hidden])").count(), 1);
        await page.getByRole("tab", { name: "Shops & trade", exact: true }).click();
        assert.match(page.url(), /#markets$/);
        const panel = page.locator("#markets-panel");
        assert.equal(await panel.isVisible(), true);
        await page.keyboard.press("ArrowRight");
        assert.equal(await page.getByRole("tab", { name: "World", exact: true }).getAttribute("aria-selected"), "true");
        // Cards expand to their details; Expand all opens every card.
        const world = page.locator("#world-panel");
        const card = world.locator(".ls-feature-card").first();
        await card.locator("summary").click();
        assert.equal(await card.evaluate((d) => d.open), true);
        await world.getByRole("button", { name: "Expand all" }).click();
        assert.equal(await world.locator(".ls-feature-card:not([open])").count(), 0);
        // Audience filter: DM tools only shows DM-tagged items.
        await page.getByRole("radio", { name: "DM tools" }).click();
        const tagged = await world.locator(".ls-feature-card, .ls-feature-minor li").evaluateAll((els) =>
          els.every((el) => el.querySelector(".ls-dm")),
        );
        assert.ok(tagged, "DM filter shows only DM tools");
        await page.getByRole("radio", { name: "All features" }).click();
        // Every word counts, so a job described in plain words finds its feature.
        await page.getByRole("searchbox").fill("split coins");
        assert.ok((await page.locator(".ls-feature-results button").count()) > 0, "split coins finds a feature");
        // Search finds a feature in another area and opens it.
        await page.getByRole("searchbox").fill("fog");
        await page.locator(".ls-feature-results button").first().click();
        assert.match(page.url(), /#maps$/);
        assert.equal(await page.locator('#maps-panel [data-feature="Fog, walls and vision"]').evaluate((d) => d.open), true);
        // Deep links from the home page open their area.
        await page.goto(`${origin}/features#downtime`, { waitUntil: "networkidle" });
        await waitForHydration(page);
        await page.getByRole("tab", { name: "Downtime", exact: true, selected: true }).waitFor();
        const images = await page.locator("main img[src^='/product/']").evaluateAll((nodes) =>
          nodes.map((img) => ({ alt: img.alt, width: img.getAttribute("width"), loading: img.loading })),
        );
        assert.ok(images.length >= 10);
        for (const image of images.filter((i) => i.width))
          assert.ok(image.alt.length > 20 && image.loading === "lazy", JSON.stringify(image));
      }
      if (path === "updates") {
        const latest = page.locator(`#android-${release.version.replaceAll(".", "\\.")}`);
        await latest
          .getByRole("heading", { name: `Version ${release.version}`, exact: true })
          .waitFor();
        const categories = [];
        for (const category of ["Added features", "Improvements", "Bug fixes"])
          if (await latest.getByRole("heading", { name: category, exact: true }).count())
            categories.push(category);
        assert.ok(categories.length >= 1);
        assert.equal(await latest.locator("ul").count(), categories.length);
        // Filters are real client state with aria-pressed.
        const all = page.getByRole("button", { name: "All releases", exact: true });
        const android = page.getByRole("button", { name: "Android", exact: true });
        const web = page.getByRole("button", { name: "Website and server", exact: true });
        assert.equal(await all.getAttribute("aria-pressed"), "true");
        const webEntries = page.locator('article[id^="web-"]');
        const androidEntries = page.locator('article[id^="android-"]');
        assert.ok((await webEntries.count()) >= 1 && (await androidEntries.count()) >= 1);
        // Website and backend history runs from October 7 with no gap (owner rule 2026-10-23);
        // every entry names its deployed commit and its verification and live checks.
        assert.ok((await webEntries.count()) >= 14);
        // Older releases are folded (W-7), so count the links whether or not they are open.
        for (const label of ["Complete main verification", "Publication and live checks"])
          assert.equal(
            await webEntries.locator("a").filter({ hasText: new RegExp(`^${label}$`) }).count(),
            await webEntries.count(),
          );
        // The provenance links fold to one "How this was checked" line per release.
        assert.equal(await webEntries.locator("details.ls-checked").count(), await webEntries.count());
        assert.equal(
          await webEntries.first().locator("details.ls-checked").evaluate((d) => d.open),
          false,
        );
        await android.click();
        assert.equal(await android.getAttribute("aria-pressed"), "true");
        assert.equal(await all.getAttribute("aria-pressed"), "false");
        assert.equal(await webEntries.first().isVisible(), false);
        assert.equal(await androidEntries.first().isVisible(), true);
        await web.click();
        assert.equal(await webEntries.first().isVisible(), true);
        assert.equal(await androidEntries.first().isVisible(), false);
        await all.click();
        assert.equal(await androidEntries.first().isVisible(), true);
        // W-7: the newest two releases (and the latest Android download) are in full; older
        // ones fold to their summary line and keep their content and anchors.
        const changelog = JSON.parse(readFileSync("src/lib/website/changelog.json", "utf8"));
        const versions = changelog
          .map((entry) => entry.version)
          .filter((v) => v.localeCompare(release.version, undefined, { numeric: true }) <= 0);
        assert.equal(await androidEntries.count(), versions.length, "every Android release is listed");
        const entriesAll = page.locator("article.ls-release");
        const folded = page.locator("article.ls-entry-folded");
        assert.ok((await folded.count()) >= (await entriesAll.count()) - 3, "older releases fold");
        assert.equal(await entriesAll.nth(0).locator("details.ls-fold").count(), 0, "newest release in full");
        assert.equal(await entriesAll.nth(1).locator("details.ls-fold").count(), 0, "second release in full");
        const older = folded.first();
        assert.equal(await older.locator("details.ls-fold").evaluate((d) => d.open), false);
        // Web releases fold their provenance (and long releases their later changes) inside.
        await older.locator("details.ls-fold > summary").click();
        assert.equal(await older.locator("details.ls-fold").evaluate((d) => d.open), true);
        assert.ok((await older.locator("li").count()) > 0);
        // The jump list links every Android version; opening an anchor expands its release.
        const jump = page.getByRole("navigation", { name: "Jump to a release" });
        assert.equal(await jump.locator('a[href^="#android-"]').count(), versions.length);
        const oldest = versions.at(-1);
        await jump.getByRole("link", { name: oldest, exact: true }).click();
        const target = page.locator(`#android-${oldest.replaceAll(".", "\\.")}`);
        await page.waitForFunction((id) => document.getElementById(id)?.querySelector("details.ls-fold")?.open === true, `android-${oldest}`);
        assert.equal(await target.isVisible(), true);
        await page.goto(`${origin}/updates#android-${versions[2] ?? oldest}`, { waitUntil: "networkidle" });
        await page.waitForFunction((id) => {
          const el = document.getElementById(id);
          return el && !el.hidden && (!el.querySelector("details.ls-fold") || el.querySelector("details.ls-fold").open);
        }, `android-${versions[2] ?? oldest}`);
        await page.goto(`${origin}/updates`, { waitUntil: "networkidle" });
        await waitForHydration(page);
      }
      if (path === "downloads") {
        // Technical details are folded for players (W8); the summary opens them.
        const tech = page.locator("details.ls-tech");
        assert.equal(await tech.evaluate((el) => el.open), false);
        await tech.locator("summary").click();
        const details = page.locator("#release-details");
        await details.getByText(/Browser · Client release label/).waitFor();
        const identityText = await details.innerText();
        assert.ok(
          identityText.includes(`Version ${release.version} · version code ${release.versionCode}`),
        );
        assert.equal(identityText.includes("Installed app version"), false);
        await details.getByRole("link", { name: "Web & backend history", exact: true }).waitFor();
        assert.equal(await page.locator(".ls-hash").textContent(), release.sha256);
        await page.getByText("Compare the SHA-256 checksum of your file", { exact: false }).waitFor();
        await page.getByRole("heading", { name: "Compare the two versions", exact: true }).waitFor();
        // The owner-only home-screen widgets are not offered to the public (copy concept, 2026-12-28).
        assert.equal(await page.locator(".ls-compare tbody tr").count(), 6);
        assert.equal(await page.locator(".ls-compare").getByText(/widget/i).count(), 0);
        // The update notice keeps its guidance without naming old versions.
        const notice = await page.locator(".ls-notice").innerText();
        assert.match(notice, /Export a backup, check it/);
        assert.doesNotMatch(notice, /1\.3\.[01]/);
      }
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
        `${path} overflows ${width}`,
      );
      await page.screenshot({ path: `${output}/${path}-${width}.png`, fullPage: true });
    }
    // The public item look-up: from the home page's box to an item page, where the price
    // modifiers move the shop's price; an unknown item is a 404, never a made-up page.
    await page.goto(`${origin}/welcome`, { waitUntil: "networkidle" });
    await waitForHydration(page);
    await page.getByLabel("Item name", { exact: true }).fill("ogre pow");
    const found = page.locator(".ls-item-results a").first();
    await found.waitFor();
    assert.match(await found.innerText(), /Gauntlets of Ogre Power[\s\S]*400 gp/);
    await found.click();
    await page.getByRole("heading", { level: 1, name: "Gauntlets of Ogre Power", exact: true }).waitFor();
    assert.equal(await page.title(), "Gauntlets of Ogre Power · 5E item price · Lootsplitter");
    assert.equal(await page.locator("meta[name=robots]").count(), 0, "an item page is offered to search engines");
    assert.equal(await page.locator(".loot-opening").count(), 0, "an item page shows no title screen");
    {
      // What the item is and its quick facts come first, before the price modifiers (owner,
      // 2026-12-29: "they don't have their quick facts at the top of the page").
      await page.locator(".ls-item-type").first().waitFor();
      assert.equal(await page.locator(".ls-item-type").first().innerText(), "Wondrous item, uncommon (requires attunement)");
      const card = page.locator(".ls-item-card");
      assert.deepEqual(await card.locator(".ls-item-facts > div").allInnerTexts().then((rows) => rows.map((r) => r.replace(/\s+/g, " ").trim())), ["Rarity Uncommon", "Attunement Required", "Book price 400 gp"]);
      const top = (selector) => page.locator(selector).first().evaluate((e) => e.getBoundingClientRect().top + scrollY);
      assert.ok((await top("#item-facts")) < (await top("#item-economy")), `${width}: Item details is above What changes the price?`);
      // The hero's link goes down to the price modifiers.
      await page.getByRole("link", { name: "What changes the price? ↓", exact: true }).click();
      await page.waitForFunction(() => { const r = document.getElementById("item-economy").getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; });
    }
    const shopPrice = page.locator(".ls-item-big");
    // The look-up starts at the book price (no scarcity markup) and the standard $100 gold piece.
    assert.equal(await shopPrice.innerText(), "400 gp");
    assert.match(await page.getByText(/^About \$40,000 at \$100 to the gold piece\.$/).innerText(), /\$100/);
    await page.getByRole("button", { name: "Princely", exact: true }).click();
    await page.getByLabel("Sold on the black market").check();
    assert.equal(await shopPrice.innerText(), "1,650 gp");
    assert.match(await page.locator(".ls-item-why").innerText(), /Princely shop\s+\+175%[\s\S]*Black market\s+\+50%/);
    assert.equal(await page.locator(".ls-item-seasons li").count(), 5);
    await page.getByRole("button", { name: "Reset the modifiers", exact: true }).click();
    assert.equal(await shopPrice.innerText(), "400 gp");
    assert.match(await page.locator(".ls-item-credit").innerText(), /System Reference Document 5\.2 .*Creative Commons Attribution 4\.0/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `item page overflows ${width}`);
    await page.screenshot({ path: `${output}/item-${width}.png`, fullPage: true });
    await page.getByRole("link", { name: "← All item prices", exact: true }).click();
    await page.getByRole("heading", { level: 1 }).filter({ hasText: "Look up" }).waitFor();
    assert.ok((await page.locator(".ls-item-group a").count()) > 1000);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `item list overflows ${width}`);
    {
      // The list is its categories, folded: Equipment then Magic items, weapons and armour first.
      await waitForHydration(page);
      const browse = page.getByRole("navigation", { name: "Browse by category" });
      assert.deepEqual(await browse.getByRole("heading", { level: 2 }).allInnerTexts().then((h) => h.map((t) => t.toLowerCase())), ["equipment", "magic items"]);
      assert.deepEqual((await browse.locator("section").first().getByRole("heading", { level: 3 }).allInnerTexts()).slice(0, 3).map((t) => t.toLowerCase()), ["weapon", "armor", "adventuring gear"]);
      const longbow = browse.getByRole("link", { name: "Longbow", exact: true });
      assert.equal(await longbow.isVisible(), false, `${width}: categories start folded`);
      assert.ok((await page.evaluate(() => document.documentElement.scrollHeight)) < 9000, `${width}: the folded list is short`);
      const weapons = browse.locator("details").filter({ has: page.getByRole("heading", { name: "Equipment: Weapon", exact: true }) });
      await weapons.locator("summary").click();
      await longbow.waitFor();
      // A row says the item's quick facts under its name, and its book price.
      assert.equal((await weapons.locator("li").filter({ has: page.getByRole("link", { name: "Longbow", exact: true }) }).innerText()).replace(/\s+/g, " ").trim(), "Longbow 50 gp 1d8 piercing · Ammunition (150/600), Heavy, Two-Handed · 2 lb");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `open item list overflows ${width}`);
      await page.screenshot({ path: `${output}/item-list-${width}.png` });
      // An address that names a category opens it.
      await page.goto(`${origin}/items#kind-equipment-armor`, { waitUntil: "networkidle" });
      await page.getByRole("link", { name: "Chain Mail", exact: true }).waitFor();
      assert.equal((await page.locator(".ls-item-group li").filter({ has: page.getByRole("link", { name: "Chain Mail", exact: true }) }).innerText()).replace(/\s+/g, " ").trim(), "Chain Mail 75 gp AC 16 · Str 13 · Stealth disadvantage · 55 lb");
      // A weapon's page: what it is and its numbers under the name, then the card's rows.
      await page.goto(`${origin}/items/longbow`, { waitUntil: "networkidle" });
      await page.getByRole("heading", { level: 1, name: "Longbow", exact: true }).waitFor();
      assert.equal(await page.locator(".ls-item-type").first().innerText(), "Martial ranged weapon");
      assert.equal(await page.locator(".ls-item-key").innerText(), "1d8 piercing · Ammunition (150/600), Heavy, Two-Handed");
      assert.deepEqual(
        await page.locator(".ls-item-card .ls-item-facts > div").allInnerTexts().then((rows) => rows.map((r) => r.replace(/\s+/g, " ").trim())),
        ["Damage 1d8", "Damage type Piercing", "Properties Ammunition (Range 150/600; Arrow), Heavy, Two-Handed", "Range 150/600 ft", "Mastery Slow", "Weight 2 lb", "Book price 50 gp"],
      );
      // SRD 5.1's own numbers sit with its text (it has no weapon mastery).
      assert.doesNotMatch(await page.locator(".ls-item-other").innerText(), /Mastery/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `weapon page overflows ${width}`);
      await page.screenshot({ path: `${output}/item-weapon-${width}.png` });
    }
    assert.equal((await page.goto(`${origin}/items/no-such-item`, { waitUntil: "networkidle" })).status(), 404);
    // W-1: an unknown address shows the website's not-found page with a way on, never the
    // app's title screen or sign-in gate.
    const missing = await page.goto(`${origin}${NOT_FOUND_AUDIT_PATH}`, { waitUntil: "networkidle" });
    assert.equal(missing.status(), 404);
    await page.getByRole("heading", { level: 1, name: "Page unavailable", exact: true }).waitFor();
    await waitForHydration(page);
    assert.equal(await page.title(), "Page not found · Lootsplitter");
    assert.equal(await page.locator(".loot-opening").count(), 0, "404 shows no title screen");
    assert.equal(await page.getByText("Sign in or create an account", { exact: false }).count(), 0);
    const onward = page.getByRole("navigation", { name: "Where to go next" });
    for (const label of ["Return to Welcome", "Open Help", "Open the app"])
      assert.equal(await onward.getByRole("link", { name: label, exact: true }).count(), 1, `404 ${label}`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `404 overflows ${width}`);
    await page.screenshot({ path: `${output}/not-found-${width}.png`, fullPage: true });
    // A website link into My account keeps the document and shows no title screen.
    await onward.getByRole("link", { name: "Return to Welcome", exact: true }).click();
    await page.getByRole("heading", { level: 1 }).filter({ hasText: "Split loot and" }).waitFor();
    await page.evaluate(() => (window.websiteAuditMarker = "account"));
    await page.getByRole("navigation", { name: "Website footer" }).getByRole("link", { name: "My account", exact: true }).click();
    await page.getByRole("heading", { level: 1 }).filter({ hasText: "Sign in to Lootsplitter" }).waitFor();
    assert.equal(await page.evaluate(() => window.websiteAuditMarker), "account");
    assert.equal(await page.locator(".loot-opening").count(), 0, "My account link replayed the title screen");
    await page.getByRole("link", { name: "Downloads", exact: true }).first().click();
    await page.getByRole("heading", { level: 1 }).filter({ hasText: "Use Lootsplitter" }).waitFor();
    const download = page.getByRole("link", { name: "Download the Android APK", exact: true });
    assert.equal(await download.getAttribute("href"), "/download/android");
    await page.getByText("Installing outside Google Play", { exact: true }).waitFor();
    await page.getByText("There’s no desktop installer.", { exact: false }).first().waitFor();
    // The footer's release link opens the folded technical details.
    await page.locator(".ls-footer-identity").click();
    await page.waitForURL(/\/downloads#release-details$/);
    await page.locator(".ls-hash").waitFor({ state: "visible" });
    assert.equal(await page.locator(".ls-hash").textContent(), release.sha256);
    await page.getByRole("link", { name: "Install or update Lootsplitter" }).click();
    assert.match(page.url(), /\/help#android$/);
    // Client-side navigation to the public Features tour keeps the document.
    await page.evaluate(() => (window.websiteAuditMarker = "kept"));
    await page.getByRole("link", { name: "Features", exact: true }).first().click();
    await page.getByRole("heading", { level: 1, name: /What do you need to do/ }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/features");
    assert.equal(await page.evaluate(() => window.websiteAuditMarker), "kept");
    assert.equal(await page.locator(".loot-opening").count(), 0);
    await page.getByRole("link", { name: "Open the app", exact: true }).first().click();
    await continueIntoApp(page);
    await page
      .getByText(
        "DMs sign in to create or claim a campaign. Players can join with the current invitation from their DM.",
        { exact: true },
      )
      .waitFor();
    await page.getByRole("link", { name: "Sign in or create an account", exact: true }).waitFor();
    assert.equal(await page.evaluate(async () => (await indexedDB.databases()).length), 0);
    assert.equal(new URL(page.url()).pathname, "/");
    // Opening the app marks this browser, so the bare address now goes straight into the app.
    await page.waitForFunction(() => document.cookie.includes("lootsplit-app=1"));
    await page.waitForLoadState("networkidle");
    const returning = await context.newPage();
    await returning.goto(origin + "/");
    assert.equal(new URL(returning.url()).pathname, "/");
    await context.close();
  }
  // A first visit to the bare address (a new visitor or a search engine) opens the home page.
  {
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname);
    const first = await browser.newContext({
      extraHTTPHeaders: local
        ? { "cf-connecting-ip": `2001:db8:${crypto.randomUUID().slice(0, 4)}:${crypto.randomUUID().slice(0, 4)}::1` }
        : {},
    });
    const visitor = await first.newPage();
    await visitor.goto(origin + "/");
    assert.equal(new URL(visitor.url()).pathname, "/welcome");
    await visitor.getByRole("link", { name: "Open the app", exact: true }).first().waitFor();
    assert.equal(await visitor.locator(".loot-opening").count(), 0);
    await first.close();
  }
  for (const path of abortedShots) {
    // HEAD: a cancelled video must exist, but the audit need not download it again.
    const response = await fetch(origin + path, { method: path.startsWith("/media/") ? "HEAD" : "GET" });
    assert.equal(response.status, 200, `${path} exists`);
  }
  assert.deepEqual(failures, []);
  // Local fixtures keep their existing route checks; remote live audits also hash the APK bytes.
  if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname)) {
    const downloadReport = await verifyAndroidDownload(origin, release);
    await writeFile(`${output}/android-download.json`, JSON.stringify(downloadReport, null, 2));
    console.log(`PASS live Android ${release.version}: ${downloadReport.sha256}`);
  }
  console.log(
    JSON.stringify({ ok: true, widths: [1280, 768, 390, 320], pages: 10, externalFailures }, null, 2),
  );
} finally {
  await browser.close();
}
