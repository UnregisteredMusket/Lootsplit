import { AppLink } from "@/components/app-link";
import { TreasuryEntry } from "./gold-counter";
import { SiteAnnouncement } from "./announcement";
import { AreasCarousel, type Area } from "./areas-carousel";
import { PromoVideo } from "./promo-video";
import { Kicker, Shot } from "./parts";
import { ItemLookupSection } from "./items";
import { Website } from "./site";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import release from "@/lib/website/release.json";

// Each card opens its Features section. The captions are the Copybook's short "welcome links"
// (copy concept, 2026-12-28), which replace lists that repeated the Features directory.
const areas: Area[] = [
  ["character", "characters", "Characters & party", "What did you roll on that save? Check your sheet’s roll history."],
  ["market", "markets", "Shops & trade", "You decide what the Brass Lantern sells and what it costs."],
  ["maps", "maps", "Maps & tabletop", "Reveal the next room when the party opens the door."],
  ["encounter", "encounters", "Encounters", "The DM can track hit points alongside the turn order."],
  ["properties", "world", "NPCs, property & ships", "Check the ship’s cargo and passenger list."],
  ["downtime", "downtime", "Downtime & finances", "Preview a week of rent and expenses before you approve it."],
  ["room", "together", "Play together", "Your group can play live or take turns online."],
  ["journal", "library", "Journal & library", "Follow a loot entry back to the encounter receipt."],
];

export function WelcomePage() {
  return (
    <Website>
      <SiteAnnouncement />
      <section className="ls-hero" aria-labelledby="welcome-title">
        <img className="ls-hero-art" src="/art/landscape.webp" alt="" fetchPriority="high" />
        <div className="ls-hero-shade" />
        <div className="ls-wrap ls-hero-grid">
          <div className="ls-stack ls-hero-copy">
            <Kicker>Free campaign tools for 5E and other tabletop RPGs</Kicker>
            <h1 id="welcome-title" className="ls-display ls-display-hero">
              Split loot and <em>track party gold</em>
            </h1>
            <p className="ls-lead">
              Give Mira the longbow and put the gold in the party fund. Lootsplitter records both in
              the same ledger.
            </p>
            <div className="ls-actions">
              <AppLink className="ls-btn ls-btn-gold" href="/">
                Open Lootsplitter
              </AppLink>
              <a className="ls-btn ls-btn-ghost" href="#loot">
                See a sample split
              </a>
            </div>
            <p className="ls-fine ls-free-line">
              DMs need a free account to host. Players can join as guests with a current invite
              link.{" "}
              <Link to="/help" search={{ guide: "player" } as never} hash="first-campaign">
                How to join
              </Link>
            </p>
            {/* The release announcement stays, after the opening (copy concept, 2026-12-28). */}
            <Link className="ls-release-pill ls-self-start" to="/updates" hash={`android-${release.version}`}>
              <span className="ls-sc">New</span> Android {release.version} is here{" "}
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
          <PromoVideo />
        </div>
      </section>

      <section className="ls-paper ls-section" aria-labelledby="loot">
        <div className="ls-wrap ls-split">
          <div className="ls-stack">
            <Kicker ornament>A worked split</Kicker>
            <h2 id="loot" className="ls-display">
              Who gets the <em>last copper?</em>
            </h2>
            <p className="ls-lead">
              Say you split 100 gp from the party fund among three characters. Each gets 33 gp,
              3 sp and 3 cp. By default, the last copper stays in the fund. You can give it to a
              character instead or rotate who gets the extra coin.
            </p>
            <p>
              Check the shares before you confirm. If someone asks about the split next week, open
              Activity to see the receipt.
            </p>
            <p>
              <Link to="/help" hash="currency">
                How coin splits work
              </Link>
            </p>
            <h3 id="sword">And who gets the sword?</h3>
            <p>
              Two players want the same sword? Put it in the treasure pool. Players mark Need,
              Greed or Pass. The DM decides who gets it.
            </p>
            <p>
              <Link to="/features" hash="money">
                See the treasure pool
              </Link>
            </p>
          </div>
          <div className="ls-stack ls-shot-captioned">
            <Shot name="loot" tone="paper" />
            <p className="ls-fine">
              <strong>One encounter, two destinations.</strong> In this encounter preview, Mira gets
              the +1 longbow. The Wayfarers keep 426 gp worth of coins in the party fund.
            </p>
          </div>
        </div>
      </section>

      {/* Owner, 2026-10-23: the maker's note sits right under the loot section. */}
      <section className="ls-ink ls-section" aria-labelledby="why">
        <div className="ls-wrap ls-measure ls-stack ls-gap-lg ls-why">
          <img
            className="ls-why-mascot"
            src="/brand/mascot-chase.webp"
            alt="A grinning kobold sprints off with a giant gold coin while an exasperated fighter lunges after it."
            width={1200}
            height={859}
            loading="lazy"
            decoding="async"
          />
          <div className="ls-stack ls-center">
            <Kicker ornament>A note from the maker</Kicker>
            <h2 id="why" className="ls-display">
              Why I built Lootsplitter
            </h2>
          </div>
          {/* The Copybook's draft of the maker's note (2026-12-28); the maker reviews it first. */}
          <p>I really hate shopping episodes.</p>
          <p>
            The party takes down the big bad without a plan. Then we spend two sessions arguing over
            two copper pieces because Bingo, the party’s pet monkey, needs a hat.
          </p>
          <p>
            I spend enough time prepping as a DM. I built Lootsplitter so I could stock the shop
            before the game and let my players do the shopping. I wanted more time to play.
          </p>
          <p className="ls-why-signature">— UnregisteredMusket</p>
          <p className="ls-center">
            <Link to="/features" hash="markets">
              See how shops work
            </Link>
          </p>
        </div>
      </section>

      {/* #flow and #roles stay link targets (copy concept, 2026-12-28): the session stages and
          the two seats are one "Hosting or joining a game?" section. */}
      <section id="flow" className="ls-paper ls-section" aria-labelledby="roles">
        <div className="ls-wrap ls-stack ls-gap-xl">
          <h2 id="roles" className="ls-display ls-center">
            Hosting or <em>joining a game?</em>
          </h2>
          <div className="ls-seats">
            <figure>
              <Shot name="phone-desk" tone="paper" />
              <figcaption>Desk, for the Dungeon Master</figcaption>
            </figure>
            <figure>
              <Shot name="phone-home" tone="paper" />
              <figcaption>Home, for players</figcaption>
            </figure>
          </div>
          <div className="ls-cols2">
            <div className="ls-card">
              <Kicker>Dungeon Masters</Kicker>
              <p>
                Sign in to host. Open a Live or Turn-based room and send the invitation to your
                players. After the session you can keep the room online for viewing or close it
                and end player access.
              </p>
              <Link className="ls-btn ls-btn-ink ls-self-start" to="/account">
                Sign in to host
              </Link>
            </div>
            <div className="ls-card">
              <Kicker>Players</Kicker>
              <p>
                Open your DM’s current invitation. Pick your assigned character, enter your name
                and select Join room. If the session has closed, ask your DM for a fresh link.
              </p>
              <Link
                className="ls-btn ls-btn-ink ls-self-start"
                to="/help"
                search={{ guide: "player" } as never}
                hash="first-campaign"
              >
                Read the player guide
              </Link>
            </div>
          </div>
        </div>
      </section>

      <ItemLookupSection />

      {/* The free character builder (owner, 2026-12-26: "on the homepage" as well as the menu). */}
      <section className="ls-ink ls-section ls-section-tight" aria-labelledby="builder-home">
        <div className="ls-wrap ls-split">
          <div className="ls-stack">
            <Kicker ornament>No account needed</Kicker>
            <h2 id="builder-home" className="ls-display">
              Build a <em>5E character</em>
            </h2>
            <p className="ls-lead">
              Choose the 2014 or 2024 rules and a level from 1 to 20. Use the openly licensed
              options to build your sheet. Download the character file or save a PDF without
              signing in.
            </p>
            <p>Create a free account to save your character online and bring them into a campaign.</p>
            <div className="ls-actions">
              <Link className="ls-btn ls-btn-gold" to="/character-builder">
                Build a character
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="ls-paper ls-section" aria-labelledby="areas">
        <div className="ls-wrap ls-stack ls-gap-xl">
          <div className="ls-stack ls-measure">
            <h2 id="areas" className="ls-display">
              What else can <em>the party do?</em>
            </h2>
            <p className="ls-lead">
              Reveal the next room on a map as the party explores. When the fighting starts, follow
              the turn order and track hit points. Next week, open the session report for your
              recap.
            </p>
          </div>
          <AreasCarousel areas={areas} />
          <Link className="ls-btn ls-btn-ink ls-self-center" to="/features">
            Browse all features
          </Link>
        </div>
      </section>

      <section className="ls-paper" aria-label="At a glance">
        <div className="ls-wrap ls-ledger">
          <TreasuryEntry />
        </div>
      </section>

      <section className="ls-ink ls-section" aria-labelledby="platforms">
        <div className="ls-wrap ls-stack ls-gap-lg">
          <div className="ls-stack ls-center">
            <h2 id="platforms" className="ls-display">
              Browser <em>or Android?</em>
            </h2>
            <p className="ls-lead ls-measure">
              Play in your browser or install the signed Android app. Shared rooms need internet.
              Your browser and Android app keep separate local saves. Use a shared room or transfer
              a backup to pick up on another device.
            </p>
          </div>
          <div className="ls-actions ls-self-center">
            <AppLink className="ls-btn ls-btn-gold" href="/">
              Open Lootsplitter
            </AppLink>
            <Link className="ls-btn ls-btn-ghost" to="/downloads">
              Android download and setup
            </Link>
          </div>
          <p className="ls-fine ls-center">
            <Link to="/downloads" hash="platform-comparison">
              Compare versions
            </Link>
          </p>
        </div>
      </section>
    </Website>
  );
}
