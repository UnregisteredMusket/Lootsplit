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
    title: "Lootsplitter \u00b7 Free 5E Loot Splitter & Party Gold Tracker",
    description:
      "Split coins down to the last copper, assign treasure and track party gold in Lootsplitter. Run shops for your 5E group in a browser or on Android.",
  },
  "/features": {
    title: "5E campaign tools for DMs and players \u00b7 Lootsplitter",
    description:
      "Explore Lootsplitter\u2019s 5E tools for players and DMs. Find party funds, shops, encounters, maps, session reports and backup options.",
  },
  "/downloads": {
    title: "Android download and browser setup \u00b7 Lootsplitter",
    description:
      "Use Lootsplitter in a browser or get the free Android APK. Check the current version, back up a campaign and learn how to update without losing local saves.",
  },
  "/updates": {
    title: "Android and website release notes \u00b7 Lootsplitter",
    description:
      "Read Lootsplitter\u2019s Android release notes by version and website changes by date. Check new tools, fixes and downloads for the version you use.",
  },
  "/help": {
    title: "Player and DM guides \u00b7 Lootsplitter",
    description:
      "Find Lootsplitter instructions for inviting players, joining a room, sharing loot, running shops and recovering campaign work.",
  },
  "/resources": {
    title: "Sources, licenses and credits \u00b7 Lootsplitter",
    description:
      "Find the sources and licenses for Lootsplitter\u2019s 5E rules, shop prices, map symbols, music, artwork, software and fonts.",
  },
  "/donate": {
    title: "Support the project \u00b7 Lootsplitter",
    description:
      "Donations through Ko-fi help cover Lootsplitter\u2019s hosting and development costs. Lootsplitter is free to use whether or not you donate.",
  },
  "/community": {
    title: "Find a tabletop group or players \u00b7 Lootsplitter",
    description:
      "Look for a tabletop group, find players or choose who can see your own Lootsplitter profile. Browse public listings and sign in for members-only profiles.",
  },
  "/items": {
    title: "5E item prices and shop estimates \u00b7 Lootsplitter",
    description:
      "Find a 5E item\u2019s book price and estimate the cost at a local shop. Compare seasons, shortages and shop wealth in Lootsplitter.",
  },
  "/character-builder": {
    title: "Free 5E character builder for 2014 and 2024 \u00b7 Lootsplitter",
    description:
      "Build a level 1\u201320 character with the 2014 or 2024 rules. Edit a quick character, download a character file or print a sheet without signing in.",
  },
  "/privacy": {
    title: "Privacy notice \u00b7 Lootsplitter",
    description:
      "Read Lootsplitter\u2019s privacy policy. Find local and shared campaign storage, profile visibility, cookies, outside services and account deletion instructions.",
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
