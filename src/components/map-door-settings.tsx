import { useState } from "react";
import type { CampaignMap } from "@/lib/quire/world-schema";
import { useEconomy } from "@/lib/quire/economy-context";
import { mutationNotice } from "@/lib/quire/mutation-outcome";
import { resultToast } from "@/lib/quire/result-toast";
import { removeLink, updateLink } from "@/lib/quire/map-links";
import { Fold } from "./ui";

/**
 * A door's settings in its place card, for the DM (map review round 1): where it leads, its name,
 * who sees it, the arrival view, and Remove. One `map-save` each; the Entrance form in the setup
 * rail and Map settings › Connected maps & places are unchanged.
 */
export function DoorSettings({ map, maps, linkId, close }: { map: CampaignMap; maps: CampaignMap[]; linkId: string; close: () => void }) {
  const { commandOutcome } = useEconomy();
  const link = map.connected?.links.find((l) => l.id === linkId);
  const [target, setTarget] = useState(link?.targetMapId ?? ""),
    [label, setLabel] = useState(link?.label ?? ""),
    [dmOnly, setDmOnly] = useState(link?.visibility === "dm"),
    [busy, setBusy] = useState(false),
    [confirming, setConfirming] = useState(false),
    [error, setError] = useState("");
  if (!link) return null;
  const others = maps.filter((m) => m.id !== map.id);
  const dirty = target !== link.targetMapId || label.trim() !== link.label || dmOnly !== (link.visibility === "dm");
  async function run(next: CampaignMap, note: string, after?: () => void) {
    setBusy(true);
    setError("");
    try {
      const outcome = await commandOutcome({ kind: "map-save", mapId: map.id, before: map, map: next });
      resultToast(mutationNotice(outcome, note));
      after?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The door could not be saved. Nothing changed.");
    } finally {
      setBusy(false);
    }
  }
  const destination = others.find((m) => m.id === target);
  return (
    <Fold title="Door settings">
      <div className="map-door-settings">
        <label>
          Leads to
          <select aria-label="Door leads to" value={target} onChange={(e) => setTarget(e.target.value)}>
            {others.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {m.visible ? "" : " (hidden)"}
              </option>
            ))}
          </select>
        </label>
        <label>
          Door name
          <input aria-label="Door name" value={label} maxLength={160} onChange={(e) => setLabel(e.target.value)} />
        </label>
        <label>
          <input type="checkbox" checked={dmOnly} onChange={(e) => setDmOnly(e.target.checked)} /> DM only
        </label>
        <p className="text-muted">
          Arrival: {link.entry ? `a set view (${Math.round(link.entry.x * 100)}%, ${Math.round(link.entry.y * 100)}%, zoom ${link.entry.zoom})` : `where ${destination?.name ?? "the map"} opens`}.
        </p>
        {error && <p role="alert">{error}</p>}
        <div className="map-door-row">
          <button
            type="button"
            className="map-quick-primary"
            disabled={busy || !dirty || !label.trim() || !target}
            onClick={() =>
              void run(
                updateLink(map, link.id, {
                  targetMapId: target,
                  label: label.trim(),
                  visibility: dmOnly ? "dm" : "party",
                  // A new destination arrives where it opens; the old view belonged to the old map.
                  ...(target !== link.targetMapId ? { entry: null } : {}),
                }),
                "Door saved.",
              )
            }
          >
            Save door
          </button>
          {link.entry && (
            <button type="button" className="map-quick-secondary" disabled={busy} onClick={() => void run(updateLink(map, link.id, { entry: null }), "The door now arrives where the map opens.")}>
              Arrive where the map opens
            </button>
          )}
          {confirming ? (
            <button type="button" className="map-quick-secondary" disabled={busy} onClick={() => void run(removeLink(map, link.id), `Removed the door to ${destination?.name ?? "that map"}. The other map keeps its own doors.`, close)}>
              Confirm remove
            </button>
          ) : (
            <button type="button" className="map-quick-secondary" disabled={busy} onClick={() => setConfirming(true)}>
              Remove door…
            </button>
          )}
        </div>
      </div>
    </Fold>
  );
}
