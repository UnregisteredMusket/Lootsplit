import test from "node:test";
import assert from "node:assert/strict";
import { crawlerFile } from "../src/lib/deployment/public-urls.mjs";
import { deploymentOrigins } from "../src/lib/deployment/origins.mjs";

const get = (path, init) => crawlerFile(new Request("https://evil.example" + path, init));

test("robots.txt names the configured website sitemap, never the request host", () => {
  const robots = get("/robots.txt");
  assert.match(robots.type, /^text\/plain/);
  assert.match(robots.body, /^User-agent: \*$/m);
  for (const path of ["/api/", "/_serverFn/", "/account", "/share"])
    assert.match(robots.body, new RegExp(`^Disallow: ${path.replace(/\//g, "\\/")}$`, "m"));
  assert.match(robots.body, new RegExp(`^Sitemap: ${deploymentOrigins.website}/sitemap.xml$`, "m"));
  // The item look-up's pages are listed in a static file built with the item index.
  assert.match(robots.body, new RegExp(`^Sitemap: ${deploymentOrigins.website}/sitemap-items.xml$`, "m"));
  assert.doesNotMatch(robots.body, /evil\.example/);
});

test("sitemap.xml lists only the public pages on the configured website", () => {
  const sitemap = get("/sitemap.xml");
  assert.match(sitemap.type, /^application\/xml/);
  const locs = [...sitemap.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(
    locs,
    ["/welcome", "/features", "/downloads", "/updates", "/help", "/resources", "/donate", "/privacy", "/community", "/items", "/character-builder"].map(
      (p) => deploymentOrigins.website + p,
    ),
  );
  assert.doesNotMatch(sitemap.body, /evil\.example|\/account|\/share/);
});

test("other paths and methods are not crawler files", () => {
  assert.equal(get("/robots.txt", { method: "POST" }), null);
  assert.ok(get("/sitemap.xml", { method: "HEAD" }));
  for (const path of ["/", "/robots.txt/x", "/assets/robots.txt", "/sitemap.xml.gz"])
    assert.equal(get(path), null, path);
});

test("only the public pages are offered to search engines; every app screen says noindex", async () => {
  const { pageRobots, isPublicPage, canonicalPublicUrl } = await import("../src/lib/deployment/public-urls.mjs");
  for (const path of ["/welcome", "/features", "/features/", "/downloads", "/updates", "/help", "/resources", "/donate", "/privacy", "/community", "/items", "/items/longsword", "/character-builder"]) {
    assert.equal(pageRobots(path), "", path);
    assert.ok(isPublicPage(path) && canonicalPublicUrl(path), path);
  }
  // App screens Search Console listed on 2026-12-24, in-app feature screens, and the app's own home.
  for (const path of ["/", "/favorites", "/characters", "/catalog", "/market", "/books", "/library", "/encounters", "/features/ships", "/features/reports", "/features/$feature", "/features/nonsense-page", "/community/someone", "/read/x", "/account", "/share"]) {
    assert.equal(pageRobots(path), "noindex", path);
    assert.equal(canonicalPublicUrl(path), "", path);
  }
  // The sitemap and the noindex rule agree: nothing listed is noindex.
  for (const [, loc] of get("/sitemap.xml").body.matchAll(/<loc>([^<]+)<\/loc>/g)) assert.equal(pageRobots(new URL(loc).pathname), "", loc);
});

test("audio credit files are kept out of search results; pages and other files carry no header", async () => {
  const { fileRobots } = await import("../src/lib/deployment/public-urls.mjs");
  for (const path of ["/audio/cc0/CREDITS.txt", "/audio/scenes/CREDITS.txt"]) assert.equal(fileRobots(path), "noindex", path);
  for (const path of ["/robots.txt", "/welcome", "/audio/cc0/rain.ogg", "/licenses/ogl-1.0a.txt", "/brand/kobold-icon-circle-512.png", "/assets/app.js"]) assert.equal(fileRobots(path), "", path);
});

test("plain http on the site's own hosts goes to https; other hosts and https are left alone", async () => {
  const { httpsRedirect } = await import("../src/lib/deployment/public-urls.mjs");
  const site = new URL(deploymentOrigins.website).host, legacy = new URL(deploymentOrigins.nativeApi).host;
  assert.equal(httpsRedirect(`http://${site}/encounters?x=1`), `https://${site}/encounters?x=1`);
  assert.equal(httpsRedirect(`http://${legacy}/`), `https://${legacy}/`);
  for (const url of [`https://${site}/`, "http://localhost:8080/", "http://127.0.0.1:8787/welcome", "http://evil.example/", `http://www.${site}/`]) assert.equal(httpsRedirect(url), null, url);
});
