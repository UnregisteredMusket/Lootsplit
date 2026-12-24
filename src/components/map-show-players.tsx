import { useState } from "react";
import { MonitorPlay, MonitorOff } from "lucide-react";
import type { CampaignMap } from "@/lib/quire/world-schema";
import { useWorldTable } from "@/lib/quire/use-world-table";
import { readTabletopSession } from "@/lib/quire/tabletop";
import { useEconomy } from "@/lib/quire/economy-context";
import { mutationNotice } from "@/lib/quire/mutation-outcome";
import { resultToast } from "@/lib/quire/result-toast";

/**
 * Show players, in the map's top bar for the DM (map review round 2, owner 2026-12-24): whether
 * players see this map, and the one step that shows it to them. A hidden map is shared first
 * (its own `map-save`), then made the players' scene with the same `tabletop-session` command as
 * Activate for players, which stays where it was in Map settings › Players & display.
 */
export function MapShowPlayers({ map }: { map: CampaignMap }) {
  const table = useWorldTable(),
    { commandOutcome } = useEconomy(),
    session = readTabletopSession(table),
    [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const showing = session.activeMapId === map.id && map.visible,
    other = table.journal.world?.maps.find((m) => m.id === session.activeMapId && m.id !== map.id);
  const state = showing ? "Players see this map" : map.visible ? "Players don't see this map" : "This map is hidden from players";
  async function setScene(activeMapId: string | null, share: boolean) {
    setBusy(true);
    setError("");
    try {
      if (share) await commandOutcome({ kind: "map-save", mapId: map.id, before: map, map: { ...map, visible: true } });
      const outcome = await commandOutcome({
        kind: "tabletop-session",
        before: table.journal.world?.tabletop ?? null,
        session: { ...session, activeMapId, activationId: crypto.randomUUID(), camera: null },
      });
      resultToast(mutationNotice(outcome, activeMapId ? `Players now see ${map.name}.` : "Players no longer have a scene to follow."));
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't save. Nothing changed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="map-show-players">
      <button
        className="map-glass map-icon-button"
        aria-label={`Show players: ${state}`}
        title={state}
        aria-expanded={open}
        aria-pressed={showing}
        data-showing={showing || undefined}
        onClick={() => setOpen(!open)}
      >
        {showing ? <MonitorPlay size={19} /> : <MonitorOff size={19} />}
      </button>
      {open && (
        <section
          className="map-show-players-panel map-glass"
          aria-label="Show players"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setOpen(false);
            }
          }}
        >
          <strong>{state}</strong>
          {!showing && other && <p>Players' scene now: {other.name}.</p>}
          {!map.visible && <p>Showing it also shares it, so players can open it from their map list.</p>}
          {error && <p role="alert">{error}</p>}
          {showing ? (
            <button type="button" className="map-quick-secondary" disabled={busy} onClick={() => void setScene(null, false)}>
              Stop showing
            </button>
          ) : (
            <button type="button" className="map-quick-primary" disabled={busy} onClick={() => void setScene(map.id, !map.visible)}>
              {map.visible ? `Show ${map.name} to players` : `Share and show ${map.name}`}
            </button>
          )}
        </section>
      )}
    </div>
  );
}
