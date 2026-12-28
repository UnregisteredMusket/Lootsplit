import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowDownToLine, ArrowRight, ShieldCheck } from "lucide-react";
import { AppLink } from "@/components/app-link";
import changelog from "@/lib/website/changelog.json";
import { formatReleaseDate } from "@/lib/website/format";
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from "@/lib/website/contact";
import release from "@/lib/website/release.json";
import { AboutLootsplit } from "./about";
import { Kicker, PageHero } from "./parts";
import { Website } from "./site";

/** Version, checksum and release history, folded by default for players; links to
 * #release-details (every page footer) open it. Nothing inside is removed. */
function TechnicalDetails({ children }: { children: ReactNode }) {
  const hash = useRouterState({ select: (s) => s.location.hash });
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (hash === "release-details") {
      setOpen(true);
      document.getElementById("release-details")?.scrollIntoView({ block: "start" });
    }
  }, [hash]);
  return (
    <details
      className="ls-tech"
      open={open}
      onToggle={(event) => setOpen((event.currentTarget as HTMLDetailsElement).open)}
    >
      <summary>Check your download and version</summary>
      {children}
    </details>
  );
}

const currentChanges = changelog.find((entry) => entry.version === release.version)!;

// The Copybook's two paragraphs (copy concept, 2026-12-28), kept as the table so each fact is
// said once. The home-screen widgets are the site owner's only, so they are not offered here.
const comparison: [string, string, string][] = [
  ["Getting started", "Open the website. There’s no desktop installer.", "Install the signed APK"],
  ["Updates", "You always get the latest web version", "Install each published APK over your current version"],
  [
    "Campaign play",
    "Live, Turn-based and the DM’s own device campaigns",
    "The same play modes and server permissions; shared rooms need internet",
  ],
  [
    "Files and sharing",
    "Your browser’s downloads and available sharing options",
    "Saves files on your phone and opens Android’s sharing menu",
  ],
  ["Navigation", "Your browser’s Back button", "Android’s Back button and file controls"],
  [
    "Notifications",
    "Alerts while you play; a supported browser can also send notifications if you allow them",
    "Alerts while you play; no native push notifications",
  ],
];

/** The release's own short summary for the Downloads page (copy concept, 2026-12-28); a
 * release without one shows its changelog summary. */
const WHATS_NEW: Record<string, string> = {
  "1.21.4":
    "Build a character one step at a time or start with Quick character. DMs can draw and link maps, build stat blocks for NPCs and import book sheets from an index workbook as a private resource pack.",
};

/**
 * What the published APK cannot do yet (audit 2026-11-10, E6). Shown only while that version is
 * the published one, so it never outlives the release it describes.
 */
const APK_GAPS: Record<string, string> = {
  "1.19.0":
    "Android 1.19.0 doesn’t have shop lists or settlement sale and rarity limits. In a shared campaign, a sale a settlement’s limit pays less for is refused in that app with a request to update, and the DM doesn’t see the limit’s sale warnings there. Use the website for these.",
};

export function DownloadsPage() {
  return (
    <Website>
      <PageHero kicker="Downloads" title="Use Lootsplitter" accent="in your browser or on Android">
        <p className="ls-lead ls-measure">
          Both versions are free. Sign in to host a game. If you’re a player, your DM’s current
          invitation lets you join as a guest.
        </p>
      </PageHero>

      <section className="ls-paper ls-section ls-section-tight" aria-label="Platforms">
        <div className="ls-wrap ls-stack ls-gap-lg">
          {/* Backup guidance comes before the APK action (owner's implementation prompt). */}
          <aside className="ls-notice" aria-labelledby="update-safety">
            <ShieldCheck size={26} aria-hidden="true" />
            <div>
              <h2 id="update-safety">Updating?</h2>
              <p>
                Export a backup, check it and keep a copy outside the app. Leave Lootsplitter
                installed and keep its data. Install the new APK over your current version. If you
                have an early test build, read the installation guide first.
              </p>
            </div>
          </aside>
          <div className="ls-cols2">
            <article className="ls-card ls-card-raised">
              <div className="ls-card-top">
                <Kicker>Android 7.0 or later</Kicker>
              </div>
              <h2>Download for Android 7.0 or later</h2>
              <p className="ls-sc ls-latest">
                Version {release.version} ·{" "}
                <time dateTime={currentChanges.date}>{formatReleaseDate(currentChanges.date)}</time> ·
                Signed APK
              </p>
              <p>
                The Android app saves files on your phone and opens Android’s sharing menu. New
                features may reach the website first.
              </p>
              {APK_GAPS[release.version] && <p className="ls-fine">{APK_GAPS[release.version]}</p>}
              <a className="ls-btn ls-btn-ink ls-self-start" href="/download/android">
                <ArrowDownToLine size={18} aria-hidden="true" /> Download the Android APK
              </a>
              <Link className="ls-text-link" to="/help" hash="android">
                Install or update Lootsplitter <ArrowRight size={16} aria-hidden="true" />
              </Link>
              <details className="ls-fine ls-play-note">
                <summary>Installing outside Google Play</summary>
                <p>
                  Lootsplitter has no Google Play listing. When you open the APK, Android may ask
                  for permission to install apps from your browser or file manager. Published
                  builds use the same signing key so you can update in place. Some early test
                  builds used a different key.
                </p>
                <p>
                  If the download stalls, try this page in Chrome or get the same file from GitHub.
                  Keep the existing app installed while you troubleshoot.
                </p>
                <p>
                  <a href={release.apkUrl}>Download {release.version} from GitHub</a> ·{" "}
                  <a href="https://drive.google.com/file/d/1MT4by-7mNe7-7PANKbTwcbBOcd2CSKrr/view">
                    Earlier Android release on Google Drive
                  </a>{" "}
                  · <a href={SUPPORT_MAILTO}>Email {SUPPORT_EMAIL}</a>
                </p>
              </details>
            </article>
            <article className="ls-card ls-card-raised">
              <div className="ls-card-top">
                <Kicker>No download</Kicker>
              </div>
              <h2>Play in your browser</h2>
              <p>
                Open Lootsplitter on Windows, macOS, Linux or your phone. You’ll get the latest web
                version. There’s no desktop installer.
              </p>
              <AppLink className="ls-btn ls-btn-ink ls-self-start" href="/">
                Open Lootsplitter
              </AppLink>
              <Link className="ls-text-link" to="/help" hash="desktop">
                Using Lootsplitter on a computer <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </article>
          </div>
          <div className="ls-whats-new">
            <h2 id="where-campaign">Where will my campaign be?</h2>
            <p>
              Your browser and the Android app keep separate local saves, even on the same phone.
              To move a local campaign, export a backup in one version and import it in the other.
            </p>
            <p>
              Live and Turn-based rooms use the same server permissions on both platforms. You can
              still view a campaign between sessions if the DM leaves the room online. You need an
              internet connection to join a shared room, sign in or restore a cloud backup. As the
              DM, you can keep playing offline on a device where you’ve already saved and claimed
              the campaign. Connect before you open or reload the website.
            </p>
            <Link className="ls-text-link" to="/help" hash="backups">
              Back up or restore a campaign <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
          <div className="ls-whats-new">
            <h2 id="whats-new">What changed in Android {release.version}?</h2>
            <p>{WHATS_NEW[release.version] ?? currentChanges.summary}</p>
            <Link className="ls-text-link" to="/updates" hash={`android-${release.version}`}>
              Read the {release.version} release notes <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      <section className="ls-ink ls-section" aria-labelledby="platform-comparison">
        <div className="ls-wrap ls-stack ls-gap-lg">
          <div className="ls-stack ls-center">
            <h2 id="platform-comparison" className="ls-display ls-anchor">
              Compare the two versions
            </h2>
          </div>
          <p className="ls-fine ls-scroll-hint" aria-hidden="true">
            Scroll the table sideways to compare →
          </p>
          <div
            className="ls-table-wrap ls-paper"
            role="region"
            aria-labelledby="platform-comparison"
            tabIndex={0}
          >
            <table className="ls-compare">
              <thead>
                <tr>
                  <th scope="col">Capability</th>
                  <th scope="col">Browser</th>
                  <th scope="col">Android app</th>
                </tr>
              </thead>
              <tbody>
                {comparison.map(([capability, browser, android]) => (
                  <tr key={capability}>
                    <th scope="row">{capability}</th>
                    <td>{browser}</td>
                    <td>{android}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section
        id="release-details"
        className="ls-ink ls-section ls-section-flush ls-anchor"
        aria-labelledby="release-details-title"
      >
        <div className="ls-wrap">
          <TechnicalDetails>
          <div className="ls-card ls-card-ink ls-release-details">
            <h2 id="release-details-title">Check your download and version</h2>
            <p>
              Compare the SHA-256 checksum of your file with the published value below. If they
              differ, stop and download a fresh copy.
            </p>
            <p>
              Opening the site in an Android browser gives you the web version. The installed app
              changes when you install another APK. Matching version labels alone can’t tell you
              whether the features match or whether the installed app works with the current
              server.
            </p>
            <dl className="ls-meta">
              <dt>Version</dt>
              <dd>
                {release.version} (version code {release.versionCode})
              </dd>
              <dt>Published</dt>
              <dd>
                <time dateTime={currentChanges.date}>{formatReleaseDate(currentChanges.date)}</time>
              </dd>
              <dt>File</dt>
              <dd>{release.filename}</dd>
              <dt>SHA-256</dt>
              <dd>
                <code className="ls-hash">{release.sha256}</code>
              </dd>
              <dt>Links</dt>
              <dd>
                <a href={release.checksumUrl}>Download the checksum file ↗</a> ·{" "}
                <a href={release.releaseUrl}>View Android {release.version} on GitHub ↗</a> ·{" "}
                <Link to="/updates" hash="android-releases">
                  Android release history
                </Link>{" "}
                ·{" "}
                <Link to="/updates" hash="web-backend">
                  Website and server history
                </Link>
              </dd>
            </dl>
            <AboutLootsplit />
          </div>
          </TechnicalDetails>
        </div>
      </section>
    </Website>
  );
}
