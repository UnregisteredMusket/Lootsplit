import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { AppLink } from "@/components/app-link";
import { DmDesk } from "@/components/control-panel/desk";
import { HomeSheet } from "@/components/home-sheet";
import { PlayerHome } from "@/components/player-home";
import { compassAreas, pinToDial, type CompassArea, type CompassScreen } from "@/lib/quire/compass";
import { COMPASS_DICE, type CompassDie } from "@/lib/quire/die-mesh";
import { useEconomy } from "@/lib/quire/economy-context";
import { readFinance } from "@/lib/quire/finance";
import { usePrefs } from "@/lib/quire/prefs";
import { questsOf } from "@/lib/quire/quests";
import { useSeat } from "@/lib/quire/seat";
import { useReviewCount } from "@/lib/quire/use-review-count";
import { Compass } from "./compass";
import { useGo, useOpenScreen } from "./use-go";
import { requestSheetSection } from "./sheet-section";
import { useDial } from "./use-dial";

/** Which die sits in the compass and on the die button. */
function DiePicker() {
  const { prefs, setPrefs } = usePrefs();
  return (
    <div className="compass-dice" role="group" aria-label="Die shown in the compass">
      {COMPASS_DICE.map((sides) => (
        <button key={sides} type="button" aria-pressed={prefs.compassDie === sides} onClick={() => setPrefs({ compassDie: sides as CompassDie })}>
          d{sides}
        </button>
      ))}
    </div>
  );
}

/** Home for a player: the compass, then everything Home and the character sheet already had. */
export function PlayerCompassHome() {
  const { prefs } = usePrefs();
  const seat = useSeat();
  const { purses } = useEconomy();
  const open = useOpenScreen();
  const dial = useDial(false);
  const hasCharacter = purses.some((p) => p.kind === "character" && seat.purseIds.includes(p.id));
  return (
    <div className="compass-home">
      <PlayerHome
        top={
          <section className="compass-section" aria-label="Compass">
            <Compass
              areas={compassAreas(false)}
              dial={prefs.compassDial ? dial.screens : null}
              die={prefs.compassDie}
              slot={dial.slot}
              onSlot={dial.setSlot}
              onOpen={open}
              onDieTap={() => requestSheetSection("dice")}
              dieLabel={hasCharacter ? "Die. Press for your dice tray; drag it to an area, then outward to a screen" : "Die. Drag it to an area, then outward to a screen"}
              hint={hasCharacter ? "Tap the die for dice, or drag it to an area" : "Tap an area, or drag the die to it"}
            />
            <DiePicker />
          </section>
        }
      />
      {hasCharacter && (
        <section className="compass-sheet" aria-label="Character sheet">
          <HomeSheet />
        </section>
      )}
    </div>
  );
}

/** One line about a screen, from what this device already has loaded. Nothing is fetched. */
function useSummary(screen: CompassScreen | undefined): string {
  const { journal, loans, holdings, purses } = useEconomy();
  const review = useReviewCount(true);
  if (!screen) return "";
  const f = readFinance(journal.finance);
  switch (screen.id) {
    case "review":
      return review ? `${review} waiting for your review` : "Nothing is waiting for review";
    case "bank":
      return `${loans.filter((l) => l.status === "pending").length + journal.requests.filter((r) => r.status === "pending").length} pending financial requests`;
    case "properties":
      return `${holdings.filter((h) => h.kind === "property" && h.quantity > 0).length} owned properties`;
    case "downtime":
      return `Campaign day ${f.day} · ${f.downtime.some((d) => d.status === "pending") ? "Approval pending" : "No pending settlement"}`;
    case "time":
      return `Campaign day ${f.day} · advance the session clock and award rests`;
    case "journal":
      return `${journal.entries?.length || 0} entries`;
    case "quests":
      return `${questsOf({ journal }).filter((q) => q.status === "active" && !q.archived).length} active quests`;
    case "party":
    case "characters":
      return `${purses.filter((p) => p.kind === "character").length} characters in the party`;
    default:
      return SUMMARY[screen.id] ?? "";
  }
}
const SUMMARY: Record<string, string> = {
  encounters: "Plan, run and review encounters, and award their loot",
  music: "Device playlists, playback and audio credits",
  display: "The player display for a TV or second screen",
  visibility: "Every player-visibility setting, hidden counts and a preview",
  npcs: "Location encounters and NPC conversations",
  factions: "Renown, Favor and faction prices",
  trading: "Reviewed offers and property deeds",
  market: "Shops, stock and what the party can buy",
  shops: "Shop availability and restocking",
  economy: "Regional trade goods and seasonal supply and demand",
  catalog: "Every item the campaign knows",
  funds: "The party's shared funds",
  financial: "Economic settings and recurring agreements",
  reports: "Sessions, activity and financial analysis",
  library: "Places, people, items and lore",
  maps: "Campaign maps, tokens and rooms",
  packs: "Resource packs for the Library",
  books: "Your books and PDFs, kept on this device",
  favorites: "Records you have starred",
  chat: "Messages with your party",
  rolls: "The campaign's roll log",
  multiplayer: "Local, live and turn-based play; room members",
  notifications: "Message and turn alerts",
};

/**
 * The DM's preview tab: a card for whatever the compass has chosen. Swipe it up to read, swipe
 * it down (or press the arrow) to leave only the compass.
 */
function PreviewTab({ screen, area, pinned, onPin }: { screen: CompassScreen | undefined; area: CompassArea | undefined; pinned: boolean; onPin: () => void }) {
  const [minimised, setMinimised] = useState(false);
  const summary = useSummary(screen);
  const swipe = useRef<{ id: number; y: number } | null>(null);
  const seen = useRef(screen?.id);
  useEffect(() => {
    // Choosing something new brings the card back up.
    if (screen?.id !== seen.current) setMinimised(false);
    seen.current = screen?.id;
  }, [screen?.id]);
  if (!screen) return null;
  const down = (e: ReactPointerEvent<HTMLButtonElement>) => {
    swipe.current = { id: e.pointerId, y: e.clientY };
  };
  const up = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s || s.id !== e.pointerId) return;
    const dy = e.clientY - s.y;
    if (Math.abs(dy) > 18) {
      setMinimised(dy > 0);
      // The click that follows a swipe must not toggle it back.
      e.currentTarget.dataset.swiped = "1";
    }
  };
  return (
    <section className="compass-preview" data-min={minimised || undefined} aria-label="Preview">
      <button
        type="button"
        className="compass-preview-handle"
        aria-expanded={!minimised}
        onPointerDown={down}
        onPointerUp={up}
        onClick={(e) => {
          if (e.currentTarget.dataset.swiped) return void delete e.currentTarget.dataset.swiped;
          setMinimised((v) => !v);
        }}
      >
        <span className="compass-preview-grip" aria-hidden="true" />
        <span className="compass-preview-name">
          <span className="eyebrow">{area?.title ?? "Shortcut"}</span>
          <strong>{screen.title}</strong>
        </span>
        {minimised ? <ChevronUp aria-hidden="true" size={20} /> : <ChevronDown aria-hidden="true" size={20} />}
        <span className="sr-only">{minimised ? "Show the preview" : "Hide the preview"}</span>
      </button>
      {!minimised && (
        <div className="compass-preview-body">
          {summary && <p>{summary}</p>}
          <div className="compass-preview-actions">
            <AppLink className="compass-preview-open" href={screen.href}>
              Open {screen.title} →
            </AppLink>
            <button type="button" className="settings-link" disabled={pinned} onClick={onPin}>
              {pinned ? "★ On your dial" : "☆ Pin to dial"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/** The Desk for a DM: the compass and its preview tab, then everything the Desk already had. */
export function DmCompassHome() {
  const { prefs } = usePrefs();
  const open = useOpenScreen();
  const go = useGo();
  const dial = useDial(true);
  const areas = compassAreas(true);
  const [pointed, setPointed] = useState(-1);
  const [picked, setPicked] = useState<string | null>(null);
  // With nothing picked on the rings, the preview follows the dial.
  const dialScreen = prefs.compassDial ? dial.screens[dial.slot] : undefined;
  const screen = (picked ? areas.flatMap((a) => a.screens).find((s) => s.id === picked) : undefined) ?? dialScreen;
  const area = picked ? areas.find((a) => a.screens.some((s) => s.id === picked)) : undefined;
  return (
    <div className="compass-home">
      <DmDesk
        top={
          <section className="compass-section" aria-label="Compass">
            <Compass
              areas={areas}
              dial={prefs.compassDial ? dial.screens : null}
              die={prefs.compassDie}
              slot={dial.slot}
              onSlot={(k) => {
                dial.setSlot(k);
                setPicked(null);
                setPointed(-1);
              }}
              pointed={pointed}
              onPointed={(i) => {
                setPointed(i);
                // Pointing at an area previews the screen last looked at there, or its first.
                if (i < 0) setPicked(null);
                else if (!areas[i].screens.some((s) => s.id === picked)) setPicked(areas[i].screens[0].id);
              }}
              chosen={picked ?? undefined}
              onOpen={open}
              onPreview={(s) => setPicked(dial.screens.includes(s) && pointed < 0 ? null : s.id)}
              onDieTap={() => go("/share?tab=rolls")}
              dieLabel="Die. Press for the campaign's rolls; drag it to an area, then outward to a screen"
              hint="Tap an area to preview it, or drag the die straight to a screen"
            />
            <DiePicker />
            <PreviewTab screen={screen} area={area} pinned={!!screen && dial.ids.includes(screen.id)} onPin={() => screen && dial.save(pinToDial(dial.ids, screen.id, true))} />
          </section>
        }
      />
    </div>
  );
}
