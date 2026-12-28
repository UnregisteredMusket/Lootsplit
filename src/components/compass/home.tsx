import { DmDesk } from "@/components/control-panel/desk";
import { HomeSheet } from "@/components/home-sheet";
import { PlayerHome } from "@/components/player-home";
import { compassAreas } from "@/lib/quire/compass";
import { COMPASS_DICE, type CompassDie } from "@/lib/quire/die-mesh";
import { useEconomy } from "@/lib/quire/economy-context";
import { usePrefs } from "@/lib/quire/prefs";
import { useSeat } from "@/lib/quire/seat";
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
        compass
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
              hint={hasCharacter ? "Tap the die for dice, or drag it to an area" : "Tap an area to see its tools. You can also drag the die to a tool and release it."}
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

/** The Desk for a DM: the compass, then the Desk's own information below it. */
export function DmCompassHome() {
  const { prefs } = usePrefs();
  const open = useOpenScreen();
  const go = useGo();
  const dial = useDial(true);
  return (
    <div className="compass-home">
      <DmDesk
        compass
        top={
          <section className="compass-section" aria-label="Compass">
            <Compass
              areas={compassAreas(true)}
              dial={prefs.compassDial ? dial.screens : null}
              die={prefs.compassDie}
              slot={dial.slot}
              onSlot={dial.setSlot}
              onOpen={open}
              onDieTap={() => go("/share?tab=rolls")}
              dieLabel="Die. Press for the campaign's rolls; drag it to an area, then outward to a screen"
              hint="Tap an area to see its tools. You can also drag the die to a tool and release it."
            />
            <DiePicker />
          </section>
        }
      />
    </div>
  );
}
