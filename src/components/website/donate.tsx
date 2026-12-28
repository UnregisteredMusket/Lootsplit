import { useEffect, useState } from "react";
import { Heart, ArrowUpRight } from "lucide-react";
import { Website } from "./site";
import { PageHero } from "./parts";
import { accountRequest } from "@/lib/account/client";
import { AppLink } from "@/components/app-link";
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from "@/lib/website/contact";

/** The provider is named only when the configured link is Ko-fi's (copy concept, 2026-12-28). */
const isKofi = (url: string) => {
  try {
    return /(^|\.)ko-fi\.com$/.test(new URL(url).hostname);
  } catch {
    return false;
  }
};
export function DonatePage() {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(false);
    accountRequest<{ donationUrl: string | null }>("site-donations")
      .then((data) => {
        if (alive) setUrl(data.donationUrl);
      })
      .catch(() => {
        if (alive) setError(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [attempt]);
  return (
    <Website footer="ink">
      <PageHero kicker="Donations" title="Support Lootsplitter">
        {/* The first sentence is the owner's wording (2026-10-23); the rest is the copy concept's. */}
        <p className="ls-lead ls-measure">
          For the price of one coffee, you can help support the development of Lootsplitter.
          Lootsplitter is free to use. If you’d like to contribute, donations help pay for hosting
          and development.
        </p>
      </PageHero>
      <section className="ls-paper ls-section ls-section-tight" aria-labelledby="donate-title">
        <div className="ls-wrap ls-narrow">
          <article className="ls-card ls-card-raised ls-donation">
            <Heart size={32} aria-hidden="true" className="ls-card-icon" />
            <h2 id="donate-title">{url && isKofi(url) ? "Donate through Ko-fi" : "Make a donation"}</h2>
            {loading ? (
              <p role="status">Loading donation options…</p>
            ) : error ? (
              <div role="alert" className="ls-stack">
                <p>
                  <b>Donation link unavailable.</b> The donation link didn’t load. You can try again
                  later or go straight back to your game.
                </p>
                <div className="ls-actions">
                  <button
                    className="ls-btn ls-btn-ink ls-self-start"
                    onClick={() => setAttempt((n) => n + 1)}
                  >
                    Try again
                  </button>
                  <AppLink className="ls-btn ls-btn-ghost" href="/">
                    Open Lootsplitter
                  </AppLink>
                </div>
                <p className="ls-fine">
                  <a href={SUPPORT_MAILTO}>Email {SUPPORT_EMAIL}</a>
                </p>
              </div>
            ) : url ? (
              <>
                <a
                  className="ls-btn ls-btn-ink ls-self-start"
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {isKofi(url) ? "Donate on Ko-fi" : "Make a donation"}{" "}
                  <ArrowUpRight size={18} aria-hidden="true" />
                </a>
                <p className="ls-fine">
                  {isKofi(url) ? "Ko-fi" : new URL(url).hostname} opens in a new tab and handles
                  your payment. Thanks for helping keep Lootsplitter free for other tables.
                </p>
              </>
            ) : (
              <p className="ls-notice ls-notice-plain">
                Donations aren’t open yet. Check back here for a donation link.
              </p>
            )}
          </article>
        </div>
      </section>
    </Website>
  );
}
