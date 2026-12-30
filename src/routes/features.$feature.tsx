import { LocationNpcs } from "@/components/location-npcs";
import { CampaignTrading } from "@/components/campaign-trading";
import { SessionTime } from "@/components/session-time";
import { PinToDesk } from "@/components/control-panel/pins";
import { PinToDial } from "@/components/compass/pin-to-dial";
import { compassLayout } from "@/lib/quire/compass-prefs";
import { usePrefs } from "@/lib/quire/prefs";
import { useDesktopLayout } from "@/lib/quire/use-desktop";
import { getCampaigns, serverCampaigns, subscribeCampaigns } from "@/lib/quire/campaigns";
import { CampaignReports } from "@/components/campaign-reports";
import { EconomyHealth } from "@/components/economy-health";
import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useSyncExternalStore } from "react";
import { Shell } from "@/components/shell";
import { AppLink } from "@/components/app-link";
import {
  featureScreens,
  featureTitle,
  safeReturn,
  screenName,
  type Feature,
} from "@/lib/quire/feature-navigation";
import { useSeat } from "@/lib/quire/seat";
import { CampaignFinance } from "@/components/campaign-finance";
import { CampaignJournal, PriceHistory } from "@/components/campaign-journal";
import { CampaignOperations } from "@/components/campaign-operations";
import { JournalNotes } from "@/components/journal-notes";
import { LoanAskForm } from "@/components/market-board";
import { PersonalFinances } from "@/components/personal-finances";
import { PropertyDetails } from "@/components/property-details";
import { PropertyOperationReviews } from "@/components/property-operations";
import { PropertyMarketplace } from "@/components/property-marketplace";
import { CharacterImportReviews } from "@/components/character-import-reviews";
import { getCloudTable, getServerCloudTable, subscribeCloudTable } from "@/lib/quire/cloud-client";
import { SettingsPage } from "@/components/settings-page";
import { LocalAudioPanel } from "@/components/local-audio-panel";
import { DowntimeActivities } from "@/components/downtime-activities";
import { DowntimeJourneys } from "@/components/map-journeys";
import { QuestsScreen } from "@/components/quests";
import { FactionsScreen } from "@/components/factions";
import { ReviewInbox } from "@/components/review-inbox";
import { FeatureHeader } from "@/components/feature-header";
import { VisibilityCenter } from "@/components/visibility-center";
import { SessionPrep } from "@/components/session-prep";
import { Fold } from "@/components/ui";
// Load exchange editors only for this screen. Downtime shares the small review
// without pulling every market editor into startup.
const TradeEconomyPanel = lazy(() =>
  import("@/components/trade-economy").then((m) => ({ default: m.TradeEconomyPanel })),
);
/** The section each feature screen belongs to, shown above its title (one FeatureHeader). */
const FEATURE_EYEBROWS: Record<Feature, string> = {
  economy: "Shops & trade",
  trading: "Shops & trade",
  shops: "Shops & trade",
  npcs: "World",
  quests: "World",
  factions: "World",
  journal: "World",
  time: "Time & downtime",
  downtime: "Time & downtime",
  bank: "Money",
  finances: "Money",
  financial: "Money",
  properties: "Money",
  reports: "Records",
  review: "Records",
  music: "Table",
  visibility: "Players & permissions",
};
/** One line under each screen's title saying what to do there (copy concept, 2026-12-28,
 * chapters 25 and 28–31). `player` replaces `dm` for players; an empty line shows nothing. */
const FEATURE_INTROS: Record<Feature, { dm: string; player?: string }> = {
  economy: { dm: "Check how much the exchange will buy or sell, then review the quote for your quantity." },
  npcs: {
    dm: "Find someone the party has met, check where they are and see what you can do here.",
    player: "Choose someone you’ve met here to open a conversation. A different character may know different people.",
  },
  trading: {
    dm: "Review both sides before you accept. If someone proposes a change, read the new terms before accepting or making another offer.",
  },
  time: { dm: "Advance the running session. Check the end time and any rest before you confirm." },
  bank: {
    dm: "",
    player: "Check the lender, amount, installment and repayment schedule before you send the request to the DM.",
  },
  finances: { dm: "", player: "Review your character’s balance, scheduled payments and loan requests." },
  downtime: {
    dm: "Choose a period to review planned work, travel and expenses. Check the preview before approving time.",
    player: "Open an activity to see how many hours it needs. Requested training holds the hours until the DM decides.",
  },
  financial: { dm: "Set the due date, repeat interval, payer and recipient. Check the next occurrence before saving." },
  properties: { dm: "Open a property to see who manages it, what’s in storage and which jobs are underway." },
  reports: { dm: "Choose a session to compare income and expenses. Open the ledger to trace an amount to its receipt." },
  review: {
    dm: "Open a request to check who sent it and what would change. Check the amount, affected character and result before you decide.",
  },
  journal: {
    dm: "Choose who should read an entry before you save it. Attach a session report if the party will need the details.",
    player: "",
  },
  quests: {
    dm: "Choose who can see each quest. Review the objectives, map pins and promised reward before sharing it.",
    player: "Open a quest to see the current objective and any locations your DM has shared.",
  },
  factions: {
    dm: "",
    player: "Check your renown with each faction and see which favors you can request.",
  },
  shops: { dm: "Choose when each shop restocks. For a one-time change, edit the shop’s stock in Market." },
  music: { dm: "Choose the tracks for this scene. Set music, background sound and effects separately." },
  visibility: { dm: "Check who can see each record. Open a hidden entry to review it before sharing." },
};
export const Route = createFileRoute("/features/$feature")({
  validateSearch: (
    s: Record<string, unknown>,
  ): {
    from: string;
    code: string | undefined;
    npc?: string;
    exchange?: string;
    commodity?: string;
    bank?: string;
    lesson?: string;
    quest?: string;
    hours?: string;
  } => ({
    from: safeReturn(s.from),
    code: typeof s.code === "string" ? s.code.slice(0, 24) : undefined,
    npc: typeof s.npc === "string" ? s.npc.slice(0, 150) : undefined,
    exchange: typeof s.exchange === "string" ? s.exchange.slice(0, 150) : undefined,
    commodity: typeof s.commodity === "string" ? s.commodity.slice(0, 150) : undefined,
    bank: typeof s.bank === "string" ? s.bank.slice(0, 150) : undefined,
    lesson: typeof s.lesson === "string" ? s.lesson.slice(0, 150) : undefined,
    quest: typeof s.quest === "string" ? s.quest.slice(0, 150) : undefined,
    // Session Time: hours to enter in advance (1–24); the DM still approves the advance.
    hours:
      (typeof s.hours === "string" || typeof s.hours === "number") &&
      /^(?:[1-9]|1\d|2[0-4])$/.test(String(s.hours))
        ? String(s.hours)
        : undefined,
  }),
  component: FeaturePage,
});
function FeaturePage() {
  const { feature } = Route.useParams(),
    { from, code, bank, lesson, quest, hours } = Route.useSearch(),
    seat = useSeat(),
    dm = seat.role === "dm";
  const { prefs: layoutPrefs, ready: prefsReady } = usePrefs();
  const desktop = useDesktopLayout();
  const compass = prefsReady && compassLayout(layoutPrefs, desktop);
  const campaigns = useSyncExternalStore(subscribeCampaigns, getCampaigns, serverCampaigns);
  const room = useSyncExternalStore(subscribeCloudTable, getCloudTable, getServerCloudTable);
  const screen = Object.hasOwn(featureScreens, feature)
    ? featureScreens[feature as Feature]
    : undefined;
  return (
    <Shell>
      <div
        className="feature-screen"
        key={`${campaigns.activeId}:${room.code}:${room.sessionId}:${seat.role}:${seat.purseIds.join(",")}:${feature}`}
      >
        <FeatureHeader
          eyebrow={screen ? FEATURE_EYEBROWS[feature as Feature] : undefined}
          title={screen ? featureTitle(feature as Feature, dm) : "Feature unavailable"}
          subtitle={
            screen
              ? (dm
                  ? FEATURE_INTROS[feature as Feature].dm
                  : (FEATURE_INTROS[feature as Feature].player ?? FEATURE_INTROS[feature as Feature].dm)) ||
                undefined
              : undefined
          }
          primary={
            screen && dm ? (
              // The compass layout has no Pinned row on the Desk; there the pin goes to the dial.
              compass ? (
                <PinToDial feature={feature} />
              ) : (
                <PinToDesk feature={feature} />
              )
            ) : undefined
          }
        />
        {!screen || (screen.dm && !dm) ? (
          <p>This screen is available to the campaign DM.</p>
        ) : (
          <>
            {feature === "npcs" && <LocationNpcs />}
            {feature === "economy" && (
              <Suspense fallback={<p role="status">Loading trade exchanges…</p>}>
                <TradeEconomyPanel />
              </Suspense>
            )}
            {feature === "trading" && <CampaignTrading />}
            {feature === "time" && <SessionTime initialHours={hours} />}
            {feature === "music" && <LocalAudioPanel />}
            {feature === "visibility" && <VisibilityCenter />}
            {feature === "bank" && (
              <>
                <p>
                  {dm
                    ? "Loan officer desk · applications, terms and repayments"
                    : "Banking services · loans, repayments and financial requests"}
                </p>
                {dm ? (
                  <CampaignFinance section="bank" />
                ) : (
                  <>
                    <PersonalFinances bank />
                    <h2 id="apply-loan" style={{ scrollMarginTop: "6rem" }}>
                      Apply for a loan
                    </h2>
                    <LoanAskForm bankProviderId={bank} />
                  </>
                )}
                <CampaignJournal section="bank" />
              </>
            )}
            {feature === "finances" &&
              (dm ? <CampaignJournal section="reports" /> : <PersonalFinances />)}
            {feature === "downtime" && (
              <>
                <DowntimeJourneys />
                <DowntimeActivities initialLessonId={lesson} />
                <AppLink className="settings-link" href="/features/properties">
                  Property Management →
                </AppLink>
                <CampaignFinance section="downtime" />
                {dm && <CampaignJournal section="sessions" />}
              </>
            )}
            {feature === "financial" && (
              <>
                <CampaignFinance section="settings" />
                <SettingsPage financial />
              </>
            )}
            {feature === "properties" && (
              <>
                <AppLink
                  className="settings-link"
                  href="/features/economy?from=%2Ffeatures%2Fproperties"
                >
                  Trade Exchanges · stored goods & seasonal prices →
                </AppLink>
                <PropertyMarketplace />
                <PropertyDetails plans />
              </>
            )}
            {feature === "shops" && (
              <>
                <AppLink className="settings-link" href="/market">
                  Open Market & stock →
                </AppLink>
                <CampaignOperations section="shops" />
              </>
            )}
            {feature === "journal" && (
              <>
                <AppLink className="settings-link" href="/features/quests">
                  {dm ? "Quests" : "Quest log"} →
                </AppLink>
                {dm && (
                  <Fold title="Prepare a session" hint="Eight steps, filled from your campaign.">
                    <SessionPrep />
                  </Fold>
                )}
                <JournalNotes />
              </>
            )}
            {feature === "quests" && <QuestsScreen key={quest ?? ""} initialQuest={quest} />}
            {feature === "factions" && <FactionsScreen />}
            {feature === "reports" && (
              <>
                <CampaignReports />
                {dm && <EconomyHealth />}
                <CampaignJournal section="reports" />
                <PriceHistory />
                <AppLink className="settings-link" href="/party?section=funds">
                  Open full ledger & funds →
                </AppLink>
              </>
            )}
            {feature === "review" && (
              <>
                {!code || code === room.code ? (
                  <ReviewInbox />
                ) : (
                  // A link for another shared campaign's imports: only what can be read here.
                  <>
                    <PropertyOperationReviews />
                    <CharacterImportReviews code={code} />
                  </>
                )}
                <AppLink className="settings-link" href="/party">
                  Character permissions & editing →
                </AppLink>
                <AppLink className="settings-link" href="/share">
                  Manual report imports & recovery →
                </AppLink>
              </>
            )}
          </>
        )}
        <footer className="feature-return">
          <AppLink className="quick-action" href={from} returnLink>
            Return to {screenName(from, dm)}
          </AppLink>
        </footer>
      </div>
    </Shell>
  );
}
