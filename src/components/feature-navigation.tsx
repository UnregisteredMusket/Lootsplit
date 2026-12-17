import { useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Fold } from "./ui";
import { AppLink } from "./app-link";
import { useSeat } from "@/lib/quire/seat";
import { useEconomy } from "@/lib/quire/economy-context";
import { readFinance } from "@/lib/quire/finance";
import { formatCopper } from "@/lib/quire/money";
import { featureScreens, featureTitle, safeReturn, type Feature } from "@/lib/quire/feature-navigation";
import { extraSidebarLinks } from "@/lib/quire/compass";
import { questsOf } from "@/lib/quire/quests";
export function FeatureLink({
  feature,
  children,
  campaignCode,
}: {
  feature: Feature;
  children?: ReactNode;
  campaignCode?: string;
}) {
  const href = useRouterState({ select: (s) => s.location.href });
  const dm = useSeat().role === "dm";
  return (
    <AppLink
      className="settings-link"
      href={`/features/${feature}?from=${encodeURIComponent(safeReturn(href))}${campaignCode ? `&code=${encodeURIComponent(campaignCode)}` : ""}`}
    >
      {children || `Open ${featureTitle(feature, dm)}`} →
    </AppLink>
  );
}
export function FeatureCards({
  desktop = false,
  grouped = false,
}: {
  desktop?: boolean;
  grouped?: boolean;
}) {
  const seat = useSeat(),
    dm = seat.role === "dm";
  const { journal, loans, holdings } = useEconomy();
  const f = readFinance(journal.finance);
  const cards = Object.entries(featureScreens).filter(
    ([id, x]) => (!x.dm || dm) && !(dm && id === "finances"),
  );
  if (grouped && dm)
    return (
      <section className="feature-cards dm-tool-groups" aria-label="Campaign features">
        <h2>Campaign tools</h2>
        <FeatureLink feature="music">Music & Ambience</FeatureLink>
        <Fold title="Sessions & records" hint="Journal, quests, factions, reports, downtime, training and reviews." defaultOpen>
          <div className="dm-tool-links">
            {(["journal", "quests", "factions", "reports", "downtime", "time", "review"] as Feature[]).map((id) => (
              <FeatureLink key={id} feature={id}>
                {id === "reports" ? "Reports" : featureScreens[id].title}
              </FeatureLink>
            ))}
          </div>
        </Fold>
        <Fold title="Economy & properties" hint="Bank, shops, property, NPCs, trading and financial rules.">
          <div className="dm-tool-links">
            {(["bank", "shops", "economy", "properties", "npcs", "trading", "financial"] as Feature[]).map((id) => (
              <FeatureLink key={id} feature={id}>
                {featureScreens[id].title}
              </FeatureLink>
            ))}
          </div>
        </Fold>
      </section>
    );
  return (
    <section
      className={desktop ? "feature-desktop-links" : "feature-cards"}
      aria-label="Campaign features"
    >
      {cards.map(([id]) => (
        <div className="journal-entry" key={id}>
          {!desktop && (
            <>
              <h2>{featureTitle(id as Feature, dm)}</h2>
              <p className="text-sm text-muted">
                {id === "npcs" ? "Location encounters & NPC conversations" : id === "trading" ? "Reviewed offers & property deeds" : id === "time" ? "Advance the session clock & award rests" : id === "bank"
                  ? `${loans.filter((l) => l.status === "pending").length + journal.requests.filter((r) => r.status === "pending").length} pending financial requests`
                  : id === "properties"
                    ? `${holdings.filter((h) => h.kind === "property" && h.quantity > 0 && (dm || seat.purseIds.includes(h.purseId))).length} owned properties`
                    : id === "downtime"
                      ? `Campaign day ${f.day} · ${f.downtime.some((d) => d.status === "pending") ? "Approval pending" : "No pending settlement"}`
                      : id === "journal"
                        ? `${journal.entries?.length || 0} visible entries`
                        : id === "quests"
                          ? `${questsOf({ journal }).filter((q) => q.status === "active" && !q.archived).length} active quests`
                        : id === "factions"
                          ? "Renown, Favor and faction prices"
                        : id === "finances"
                          ? `Outstanding debt ${formatCopper(f.loans.reduce((s, l) => s + l.principal + l.interest, 0))}`
                          : id === "financial"
                            ? "Economic settings & recurring agreements"
                            : id === "reports"
                              ? "Sessions, activity & financial analysis"
                              : id === "review"
                                ? "Financial requests & character imports"
                                : id === "music"
                                  ? "Device playlists, playback & audio credits"
                                  : id === "visibility"
                                    ? "Every player-visibility setting, hidden counts & preview"
                                  : id === "economy" ? "Regional trade goods & seasonal supply and demand" : "Shop availability & restocking"}
              </p>
            </>
          )}
          <FeatureLink feature={id as Feature}>{desktop ? featureTitle(id as Feature, dm) : `Open ${featureTitle(id as Feature, dm)}`}</FeatureLink>
        </div>
      ))}
      {/* The classic sidebar's counterparts of the compass selections that are not feature
          screens (access audit, 2026-12-17). */}
      {desktop &&
        extraSidebarLinks(dm).map((link) => (
          <div className="journal-entry" key={link.id}>
            <AppLink className="settings-link" href={link.href}>
              {link.label} →
            </AppLink>
          </div>
        ))}
    </section>
  );
}
