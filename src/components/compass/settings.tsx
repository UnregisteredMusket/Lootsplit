import { AppLink } from "@/components/app-link";
import { compassAreas } from "@/lib/quire/compass";
import { usePrefs } from "@/lib/quire/prefs";
import { useDesktopLayout } from "@/lib/quire/use-desktop";
import { FANTASY_LOOKS } from "@/lib/quire/theme";
import { useDial } from "./use-dial";

/**
 * Quick settings at the top of Settings & Management (compass design, owner 2026-12-09): the
 * theme, Classic UI mode, where the die button sits, the dial and its six shortcuts, and for a
 * player the way to edit the sheet. All but the dial's shortcuts are kept on this device.
 * On desktop the compass is never shown (compassLayout, owner 2026-12-11), so the theme, a line
 * saying so and the Steward's Desk layout switch (desk-frame.ts, owner 2027-01-02) are shown
 * there; the Classic UI mode setting itself is kept for this device's narrow screens.
 */
export function CompassSettings({ dm, onNavigate }: { dm: boolean; onNavigate: () => void }) {
  const { prefs, setPrefs } = usePrefs();
  const dial = useDial(dm);
  const areas = compassAreas(dm);
  const desktop = useDesktopLayout();
  return (
    <section className="compass-settings" aria-label="Quick settings">
      <label>
        Theme
        <select
          aria-label="Theme (quick setting)"
          value={prefs.appearance}
          onChange={(e) => {
            const appearance = e.target.value as "dark" | "light";
            const look = FANTASY_LOOKS[appearance];
            setPrefs({ appearance, accent: look.accent, ground: look.ground });
          }}
        >
          <option value="dark">Dark · Ironbound Dragon</option>
          <option value="light">Light · Adventurer’s Ledger</option>
        </select>
      </label>
      {desktop ? (
        <>
        <p className="text-xs text-muted">
          On a computer (1024 pixels and wider, or a browser set to its desktop site) Lootsplitter uses the classic layout unless Steward’s Desk layout is ticked. The compass and Classic UI mode are for phones and tablets.
        </p>
        {/* Steward's Desk (owner, 2027-01-02: "build "concept A""): off until ticked, on this device. */}
        <label className="flex gap-3 items-center">
          <input type="checkbox" checked={prefs.stewardDesk} onChange={(e) => setPrefs({ stewardDesk: e.target.checked })} />
          Steward’s Desk layout
        </label>
        <p className="text-xs text-muted">
          A new layout for computers, still being built: the seven main screens in a rail, every other screen in four groups under them, and Search in the top bar.{" "}
          {prefs.stewardDesk ? "It shows at 1024 pixels and wider. Untick for the classic layout." : "Kept on this device; the classic layout stays until you tick it."}
        </p>
        </>
      ) : (
      <>
      <label className="flex gap-3 items-center">
        <input type="checkbox" checked={!prefs.compassHome} onChange={(e) => setPrefs({ compassHome: !e.target.checked })} />
        Classic UI mode
      </label>
      <p className="text-xs text-muted">
        {prefs.compassHome
          ? `${dm ? "The Desk" : "Home"} shows the compass, and a die button on every other screen brings you back. Classic UI mode returns the bottom tab bar.`
          : `The earlier layout, with the bottom tab bar. Untick for the compass: every screen from ${dm ? "the Desk" : "Home"}, and a die button on other screens.`}
      </p>
      {prefs.compassHome && (
        <>
          {!dm && (
            <AppLink href="/characters" className="settings-link" onClick={onNavigate}>
              Edit sheet, my characters, import & export<span aria-hidden="true">›</span>
            </AppLink>
          )}
          <label>
            Die button
            <select aria-label="Die button side" value={prefs.compassSide} onChange={(e) => setPrefs({ compassSide: e.target.value as "left" | "center" | "right" })}>
              <option value="left">Left</option>
              <option value="center">Centre</option>
              <option value="right">Right</option>
            </select>
          </label>
          <label className="flex gap-3 items-center">
            <input type="checkbox" checked={prefs.compassDial} onChange={(e) => setPrefs({ compassDial: e.target.checked })} />
            Shortcut dial round the compass
          </label>
          {prefs.compassDial && (
            <fieldset className="compass-dial-edit">
              <legend>Dial shortcuts</legend>
              {dial.ids.map((id, k) => (
                <label key={k}>
                  <span className="sr-only">Shortcut {k + 1}</span>
                  <select
                    aria-label={`Dial shortcut ${k + 1}`}
                    value={id}
                    onChange={(e) => {
                      // Choosing a screen that is already on the dial swaps the two.
                      const next = [...dial.ids];
                      const other = next.indexOf(e.target.value);
                      if (other >= 0) next[other] = id;
                      next[k] = e.target.value;
                      dial.save(next);
                    }}
                  >
                    {areas.map((area) => (
                      <optgroup key={area.id} label={area.title}>
                        {area.screens.map((screen) => (
                          <option key={screen.id} value={screen.id}>
                            {screen.title}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
              ))}
            </fieldset>
          )}
        </>
      )}
      </>
      )}
    </section>
  );
}
