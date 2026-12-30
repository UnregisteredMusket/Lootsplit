import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import type { CloudTable } from "@/lib/quire/cloud";
import type { CampaignMap } from "@/lib/quire/world-schema";
import { useEconomy } from "@/lib/quire/economy-context";
import { mutationNotice } from "@/lib/quire/mutation-outcome";
import { resultToast } from "@/lib/quire/result-toast";
import { canNest, linkMaps, pinRecord, recordChoices, searchRecordChoices, type RecordChoice } from "@/lib/quire/map-links";
import { RecordIcon } from "./map-record-icon";

/**
 * Link a map and Pin here, from the map wheel's outer ring (map review round 1, owner 2026-12-24).
 * Each saves with ordinary `map-save` commands; the server validates the doors, pins and parent
 * maps as it always has. The Entrance and Place record forms in the setup rail are unchanged.
 */

function Panel({ id, title, close, children }: { id: string; title: string; close: () => void; children: React.ReactNode }) {
  return (
    <aside
      className="map-side-panel map-setup-panel map-quick-panel map-link-panel map-glass"
      role="dialog"
      aria-modal="false"
      aria-labelledby={id}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          close();
        }
      }}
    >
      <div className="map-panel-heading">
        <h2 id={id}>{title}</h2>
        <button className="map-icon-button" aria-label={`Close ${title}`} onClick={close}>
          <X size={16} />
        </button>
      </div>
      {children}
    </aside>
  );
}

const ICON_KIND: Record<RecordChoice["kind"], string> = {
  location: "Location",
  shop: "Shop",
  npc: "NPC",
  character: "Character",
  property: "Property",
  listing: "Listing",
  exchange: "Exchange",
  facility: "Dock",
  entry: "Journal",
  handout: "Handout",
};
const matches = (name: string, q: string) => name.toLowerCase().includes(q.trim().toLowerCase());

export function LinkMapPanel({
  map,
  maps,
  point,
  close,
  open,
}: {
  map: CampaignMap;
  maps: CampaignMap[];
  point: { x: number; y: number };
  close: () => void;
  /** Go to a map (after linking, "Go there"). */
  open: (id: string) => void;
}) {
  const { commandOutcome } = useEconomy();
  const [query, setQuery] = useState(""),
    [targetId, setTargetId] = useState(""),
    [label, setLabel] = useState(""),
    [twoWay, setTwoWay] = useState(true),
    [dmOnly, setDmOnly] = useState(!map.visible),
    [inside, setInside] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    searchRef = useRef<HTMLInputElement>(null),
    // Kept for a retry, so a door is never added twice.
    ids = useRef<string[]>([]);
  useEffect(() => searchRef.current?.focus(), []);
  const others = maps.filter((m) => m.id !== map.id);
  const shown = others.filter((m) => matches(m.name, query)).slice(0, 60);
  const target = others.find((m) => m.id === targetId);
  const nestable = !!target && canNest(maps, map, target);
  const already = new Set((map.connected?.links ?? []).map((l) => l.targetMapId));
  async function save() {
    if (!target || busy) return;
    setBusy(true);
    setError("");
    try {
      let n = 0;
      const id = () => (ids.current[n] ??= crypto.randomUUID(), ids.current[n++]);
      const next = linkMaps(maps, map, target, point, { label, twoWay, visibility: dmOnly ? "dm" : "party", inside: inside && nestable }, id);
      await commandOutcome({ kind: "map-save", mapId: map.id, before: map, map: next.from });
      let note = `Linked to ${target.name}`;
      if (next.to) {
        const outcome = await commandOutcome({ kind: "map-save", mapId: target.id, before: target, map: next.to });
        note = mutationNotice(
          outcome,
          `${note}${next.returnAdded ? `, with a door back in the middle of ${target.name}` : ""}${inside && nestable ? `; ${target.name} sits inside ${map.name}` : ""}.`,
        );
      } else if (twoWay) note += `. ${target.name} already had a door back.`;
      else note += ".";
      ids.current = [];
      resultToast(note);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The maps could not be linked. Nothing changed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel id="map-link-heading" title="Link a map here" close={close}>
      <p>Choose a destination map for this entrance. Players can follow it when your sharing settings allow.</p>
      <input
        ref={searchRef}
        className="map-quick-search"
        type="search"
        aria-label="Search maps"
        placeholder="Search maps"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {!others.length && <p>This campaign has one map. Import, generate or build another first.</p>}
      <ul className="map-link-choices" role="radiogroup" aria-label="Destination map">
        {shown.map((m) => (
          <li key={m.id}>
            <label className={m.id === targetId ? "is-chosen" : undefined}>
              <input type="radio" name="map-link-target" checked={m.id === targetId} onChange={() => setTargetId(m.id)} />
              {m.image ? <img src={m.image} alt="" loading="lazy" /> : <span className="map-link-thumb" aria-hidden="true">{m.name.slice(0, 1).toUpperCase()}</span>}
              <span>
                {m.name}
                <small>{[m.visible ? "" : "hidden from players", already.has(m.id) ? "already linked" : ""].filter(Boolean).join(" · ")}</small>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {target && (
        <div className="map-link-options">
          <label>
            Door name
            <input value={label} maxLength={160} placeholder={target.name} onChange={(e) => setLabel(e.target.value)} />
          </label>
          <label>
            <input type="checkbox" checked={twoWay} onChange={(e) => setTwoWay(e.target.checked)} /> Two-way: a door back on {target.name}
          </label>
          <label>
            <input type="checkbox" checked={dmOnly} onChange={(e) => setDmOnly(e.target.checked)} /> DM only
          </label>
          {nestable && (
            <label>
              <input type="checkbox" checked={inside} onChange={(e) => setInside(e.target.checked)} /> {target.name} is inside {map.name}
            </label>
          )}
          <p>Players see a door once they can open both maps. Tap a door later to change where it leads or how it arrives.</p>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="map-link-actions">
        <button type="button" className="map-quick-primary" disabled={!target || busy} onClick={() => void save()}>
          {busy ? "Linking…" : target ? `Link to ${target.name}` : "Choose a map"}
        </button>
        {target && (
          <button type="button" className="map-quick-secondary" onClick={() => open(target.id)}>
            Open {target.name}
          </button>
        )}
      </div>
    </Panel>
  );
}

export function PinHerePanel({ map, table, point, close }: { map: CampaignMap; table: CloudTable; point: { x: number; y: number }; close: () => void }) {
  const { commandOutcome } = useEconomy();
  const choices = useMemo(() => recordChoices(table, map), [table, map]);
  const [query, setQuery] = useState(""),
    [chosen, setChosen] = useState<RecordChoice>(),
    [dmOnly, setDmOnly] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    searchRef = useRef<HTMLInputElement>(null),
    id = useRef(crypto.randomUUID());
  useEffect(() => searchRef.current?.focus(), []);
  const shown = searchRecordChoices(choices, query, 60);
  const groups = [...new Set(shown.map((c) => c.group))];
  async function save() {
    if (!chosen || busy) return;
    setBusy(true);
    setError("");
    try {
      const next = pinRecord(map, { kind: chosen.kind, id: chosen.id }, point, dmOnly ? "dm" : "party", () => id.current);
      const outcome = await commandOutcome({ kind: "map-save", mapId: map.id, before: map, map: next.map });
      resultToast(mutationNotice(outcome, next.moved ? `Moved ${chosen.name}'s pin here.` : `Pinned ${chosen.name} here.`));
      id.current = crypto.randomUUID();
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The pin could not be saved. Nothing changed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel id="map-pin-heading" title="Pin here" close={close}>
      <input
        ref={searchRef}
        className="map-quick-search"
        type="search"
        aria-label="Search places, shops, NPCs and more"
        placeholder="Search places, shops, NPCs…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {!choices.length && <p>Nothing to pin yet. Add places, shops or NPCs first.</p>}
      <div className="map-link-groups" role="radiogroup" aria-label="Record to pin">
        {groups.map((g) => (
          <section key={g} aria-label={g}>
            <h3>{g}</h3>
            <ul className="map-link-choices">
              {shown
                .filter((c) => c.group === g)
                .map((c) => (
                  <li key={`${c.kind}:${c.id}`}>
                    <label className={chosen?.kind === c.kind && chosen.id === c.id ? "is-chosen" : undefined}>
                      <input type="radio" name="map-pin-record" checked={chosen?.kind === c.kind && chosen.id === c.id} onChange={() => setChosen(c)} />
                      <RecordIcon kind={ICON_KIND[c.kind]} />
                      <span>
                        {c.name}
                        {c.onMap && <small>on this map · will move</small>}
                      </span>
                    </label>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
      {choices.length > shown.length && !query && <p>Showing 60 of {choices.length}. Search to find the rest.</p>}
      {chosen && (
        <label>
          <input type="checkbox" checked={dmOnly} onChange={(e) => setDmOnly(e.target.checked)} /> DM only
        </label>
      )}
      <p>A pin changes only the map. Who can use a shop or see an NPC stays as the record says.</p>
      {error && <p role="alert">{error}</p>}
      <button type="button" className="map-quick-primary" disabled={!chosen || busy} onClick={() => void save()}>
        {busy ? "Saving…" : chosen ? `Pin ${chosen.name} here` : "Choose a record"}
      </button>
    </Panel>
  );
}
