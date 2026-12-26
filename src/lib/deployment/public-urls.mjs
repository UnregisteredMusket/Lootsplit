import { deploymentOrigins } from "./origins.mjs";

/** Public marketing and help pages: the only paths that get a canonical URL (audit section 7). */
const PUBLIC_PAGES = [
  "/welcome",
  "/features",
  "/downloads",
  "/updates",
  "/help",
  "/resources",
  "/donate",
  "/privacy",
  "/community",
  "/items",
  "/character-builder",
];

/** An item page of the public item look-up (`/items/<name>`): lowercase words joined by hyphens. */
const ITEM_PAGE = /^\/items\/[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Host used for absolute share-card URLs. Never taken from Host or X-Forwarded-Host. */
export function publicShareHost() {
  return new URL(deploymentOrigins.website).host;
}

/** True for the public website pages: the only addresses search engines should list. Every other
 * page is a screen of the app (including /features/<name>, which are in-app screens, not the
 * public feature tour at /features).
 * @param {string} pathname */
export function isPublicPage(pathname) {
  const path = String(pathname ?? "").replace(/\/+$/, "") || "/";
  return PUBLIC_PAGES.includes(path) || ITEM_PAGE.test(path);
}

/** Canonical website URL for a public page, or "" for app, account, share and API paths.
 * @param {string} pathname */
export function canonicalPublicUrl(pathname) {
  const path = String(pathname ?? "").replace(/\/+$/, "") || "/";
  return isPublicPage(path) ? new URL(path, deploymentOrigins.website).href : "";
}

/**
 * The robots meta value for a page: "noindex" for every app screen, so search engines list the
 * public pages only and not dozens of app screens that all read alike to a crawler (Search
 * Console, 2026-12-24: 42 duplicates and 22 crawled-not-indexed, with /favorites, /characters and
 * /catalog?… shown in results). "" for a public page. Nothing changes for people using the app.
 * @param {string} pathname */
export function pageRobots(pathname) {
  return isPublicPage(pathname) ? "" : "noindex";
}

/** Plain-text credit files that sit beside the audio they describe. They are for people who
 * open the Credits page, and are kept out of search results with an X-Robots-Tag header.
 * @param {string} pathname */
export function fileRobots(pathname) {
  return /^\/audio\/.+\.txt$/i.test(String(pathname ?? "")) ? "noindex" : "";
}

/**
 * Plain http on one of the site's own hosts is sent to https with a permanent redirect, so search
 * engines stop listing http:// copies. Loopback and any other host (tests, the dev server) are
 * left alone. Returns the https address, or null.
 * @param {string} url */
export function httpsRedirect(url) {
  const parsed = new URL(url);
  if (parsed.protocol !== "http:") return null;
  const hosts = [deploymentOrigins.website, deploymentOrigins.nativeApi, ...deploymentOrigins.legacy].map((o) => new URL(o).host);
  if (!hosts.includes(parsed.host)) return null;
  parsed.protocol = "https:";
  return parsed.href;
}

/** Paths crawlers should skip: APIs, server functions, accounts and private share links. */
const CRAWLER_DISALLOW = ["/api/", "/_serverFn/", "/account", "/share"];

/**
 * robots.txt and sitemap.xml, served by the Worker on every host. Both name the canonical
 * website, so the old address points search engines at the new one after a move (audit P2-9).
 * Returns null for any other request.
 * @param {Request} request
 */
export function crawlerFile(request) {
  if (!["GET", "HEAD"].includes(request.method)) return null;
  const path = new URL(request.url).pathname;
  const website = deploymentOrigins.website;
  if (path === "/robots.txt")
    return {
      type: "text/plain; charset=utf-8",
      body: [
        "User-agent: *",
        "Allow: /",
        ...CRAWLER_DISALLOW.map((p) => `Disallow: ${p}`),
        "",
        `Sitemap: ${new URL("/sitemap.xml", website).href}`,
        // The item look-up's pages, one address each: a static file built with the item index.
        `Sitemap: ${new URL("/sitemap-items.xml", website).href}`,
        "",
      ].join("\n"),
    };
  if (path === "/sitemap.xml")
    return {
      type: "application/xml; charset=utf-8",
      body:
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        PUBLIC_PAGES.map((page) => `  <url><loc>${new URL(page, website).href}</loc></url>\n`).join(
          "",
        ) +
        "</urlset>\n",
    };
  return null;
}

/** Set by the app (not the public website) once a browser has opened it; lets returning players
 * go straight into the app from the bare address. Not a secret and not an identity. */
export const APP_VISITOR_COOKIE = "lootsplit-app";

/**
 * The bare address opens the public home page for first-time visitors and search engines; people
 * who have opened the app (marker cookie) or are signed in (account session cookie) go straight
 * into the app. Only `GET|HEAD /` with no query string and an HTML Accept header is redirected, so
 * invitations (/share?…), app links with a query, the installed web app (start_url /?view=home),
 * API calls and the Android app (bundled files) are never affected.
 * @param {{ method?: string, url: string, accept?: string | null, cookie?: string | null }} request
 * @returns {string | null} the redirect path, or null to serve the app
 */
export function landingRedirect({ method = "GET", url, accept, cookie }) {
  if (!["GET", "HEAD"].includes(method.toUpperCase())) return null;
  const parsed = new URL(url, "http://local.invalid");
  if (parsed.pathname !== "/" || parsed.search) return null;
  if (!String(accept ?? "").includes("text/html")) return null;
  const jar = String(cookie ?? "");
  if (new RegExp(`(?:^|;\\s*)${APP_VISITOR_COOKIE}=1(?:;|$)`).test(jar)) return null;
  if (/(?:^|;\s*)(?:__Secure-)?lootsplit\.session_token=/.test(jar)) return null;
  return "/welcome";
}

/**
 * Title and description per public page: the route head (<title>, meta description) and the
 * share tags (og:title, og:description) read the same text. Descriptions stay under about 155
 * characters so search results show them whole.
 */
/** @type {Readonly<Record<string, {title: string, description: string}>>} */
export const PUBLIC_PAGE_META = Object.freeze({
  "/welcome": {
    title: "Lootsplitter \u2014 free D&D loot splitter and campaign ledger",
    description:
      "Split loot fairly and run your whole tabletop campaign: party funds, character sheets, shops, maps and encounters. 100% free, in the browser and on Android.",
  },
  "/features": {
    title: "Features for DMs and players \u00b7 Lootsplitter",
    description:
      "Loot splits, party funds, character sheets, shops and trade, maps with fog of war, encounters, downtime and live rooms: everything Lootsplitter does.",
  },
  "/downloads": {
    title: "Download Lootsplitter for Android or play in your browser",
    description:
      "Play in your browser on a computer or phone, or install the free signed Android app. Latest version, checksum and install guide.",
  },
  "/updates": {
    title: "Changelog \u00b7 Lootsplitter",
    description:
      "Every Lootsplitter release, newest first: new features, improvements and fixes for the website and the Android app.",
  },
  "/help": {
    title: "Help and guides \u00b7 Lootsplitter",
    description:
      "Guides for Dungeon Masters and players: setting up a campaign, splitting loot, shops, maps, encounters, backups and joining a shared room.",
  },
  "/resources": {
    title: "Resources and credits \u00b7 Lootsplitter",
    description:
      "The open game content, sounds, fonts and art Lootsplitter uses, with their sources and licenses.",
  },
  "/donate": {
    title: "Support Lootsplitter",
    description:
      "Lootsplitter is 100% free, supported by donations. Chip in on Ko-fi to help cover hosting and keep it free for every table.",
  },
  "/community": {
    title: "Find a D&D group or players \u00b7 Lootsplitter",
    description:
      "The Lootsplitter Looking for Group directory: Dungeon Masters looking for players and players looking for a table, by game, role and time zone.",
  },
  "/items": {
    title: "D&D 5e item prices for your world \u00b7 Lootsplitter",
    description:
      "Look up the price of any D&D 5e SRD item, then see what a shop would charge in your world: shop wealth, season, shortage, war and what 1 gp is worth.",
  },
  "/character-builder": {
    title: "Free 5E character builder \u00b7 Lootsplitter",
    description:
      "Build a 5E character, level 1 to 20, with the 2024 or 2014 SRD rules: subclasses, multiclassing, feats and spells. Free, no account; download or print it.",
  },
  "/privacy": {
    title: "Privacy \u00b7 Lootsplitter",
    description:
      "What Lootsplitter stores, where and for how long: no ads, no trackers, campaigns on your device unless you share them, and how to delete your account.",
  },
});

/** The page's own title and description, or null for app, account and other paths.
 * @param {string} pathname */
export function publicPageMeta(pathname) {
  const path = String(pathname ?? "").replace(/\/+$/, "") || "/";
  return PUBLIC_PAGE_META[path] ?? null;
}

/** TanStack route `head()` for a public page: its title and description. @param {string} path */
export function publicPageHead(path) {
  const meta = PUBLIC_PAGE_META[path];
  return { meta: [{ title: meta.title }, { name: "description", content: meta.description }] };
}

/** WebSite and Organization structured data for the home page (no SoftwareApplication markup:
 * Google requires ratings or reviews for that, and Lootsplitter shows none). */
export function homeStructuredData() {
  const url = deploymentOrigins.website;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${url}/#website`,
        name: "Lootsplitter",
        url: `${url}/`,
        publisher: { "@id": `${url}/#organization` },
      },
      {
        "@type": "Organization",
        "@id": `${url}/#organization`,
        name: "Lootsplitter",
        url: `${url}/`,
        logo: `${url}/brand/kobold-icon-circle-512.png`,
        email: "support@lootsplitter.com",
        sameAs: [
          "https://github.com/UnregisteredMusket/Lootsplit",
          "https://www.instagram.com/lootsplitterdev/",
        ],
      },
    ],
  };
}
