import { Link } from "@tanstack/react-router";
import { HelpContent } from "../help-content";
import { PageHero } from "./parts";
import { Website } from "./site";
import { SUPPORT_MAILTO } from "@/lib/website/contact";

export function HelpPage() {
  return (
    <Website>
      <PageHero kicker="Help" title="How can we help?">
        <p className="ls-lead ls-measure">
          Choose the guide for your seat at the table. Menu links open your current campaign. What
          you can see or change depends on your role.
        </p>
        <div className="ls-cols2 ls-help-seats">
          <div className="ls-card ls-card-ink">
            <h2>I’m running the game</h2>
            <p>Create a campaign, invite your players or find the rule for a split.</p>
            <p className="ls-fine">
              <Link to="/help" hash="first-campaign">Start a campaign</Link> ·{" "}
              <Link to="/help" hash="modes">Open a room</Link> ·{" "}
              <Link to="/help" hash="currency">Split coins</Link>
            </p>
          </div>
          <div className="ls-card ls-card-ink">
            <h2>I’m playing a character</h2>
            <p>Join your DM’s room, find your sheet or check what you can spend.</p>
            <p className="ls-fine">
              <Link to="/help" search={{ guide: "player" } as never} hash="first-campaign">Join a game</Link> ·{" "}
              <Link to="/help" search={{ guide: "player" } as never} hash="characters">Find my sheet</Link> ·{" "}
              <Link to="/help" search={{ guide: "player" } as never} hash="currency">Party funds</Link>
            </p>
          </div>
        </div>
        <p className="ls-fine">
          <b>Something went wrong?</b> If you can sign in, send a bug report from My account. For
          sign-in issues, email support. <Link to="/help" hash="bugs">Get help with a bug</Link> ·{" "}
          <a href={SUPPORT_MAILTO}>Email support</a>
        </p>
      </PageHero>
      <section className="ls-ink ls-section ls-section-tight">
        <div className="ls-wrap ls-reading ls-help-guide">
          <HelpContent />
        </div>
      </section>
    </Website>
  );
}
