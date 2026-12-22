// The look-up on the Encounters page (owner, 2026-12-22 02:53 ET): "a side scrolling expandable
// tab in the encounters page … that allows the DM to look up anything on open5e for reference.
// For the players include everything but hide data relative to that current combat to block
// metagaming. For example if a goblin is currently in the encounter, block the goblin from being
// searchable." A tab on the right edge slides a panel in. Reading only.
import { useEffect, useId, useRef, useState } from "react";
import { useEconomy } from "@/lib/quire/economy-context";
import { useSeat } from "@/lib/quire/seat";
import { OPEN5E_KINDS, type OpenEdition, type OpenEntry, type OpenKind } from "@/lib/quire/open5e";
import { referenceAccess, referenceSection } from "@/lib/quire/reference-access";
import { searchEncounterLookupSeat } from "@/lib/quire/cloud-client";
import { OpenResult } from "@/components/open5e-browser";
import { LOOKUP_LIMIT, blockedCreatureNames, creatureNamesFor, withoutBlocked } from "@/lib/encounters/lookup-block";
import "./encounter-lookup.css";

type EditionChoice = "both" | OpenEdition;
// Every bundled Open5e book (2026-12-22), as in the Library's Open5e Source filter.
const EDITIONS: [EditionChoice | "all", string][] = [
  ["all", "All sources"],
  ["both", "Both SRDs"],
  ["srd-2024", "2024 · SRD 5.2"],
  ["srd-2014", "2014 · SRD 5.1"],
  ["third-party", "Third-party books"],
];
type Found = { entries: OpenEntry[]; more: boolean; missing: number };

export function EncounterLookup() {
  const seat = useSeat(),
    economy = useEconomy();
  const id = useId();
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState(""),
    [kind, setKind] = useState<"all" | OpenKind>("all"),
    [edition, setEdition] = useState<EditionChoice | "all">("all"),
    [found, setFound] = useState<Found | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const player = seat.role !== "dm";
  const policy = economy.journal.referenceAccess;
  // The encounter pause does not apply to this look-up: it answers during a fight, without the fight.
  const allowed = referenceAccess(seat.role, policy, false);
  const kinds = OPEN5E_KINDS.filter((k) => referenceAccess(seat.role, policy, false, referenceSection(k.value)).allowed);
  const wanted = (kind === "all" ? kinds.map((k) => k.value) : kinds.some((k) => k.value === kind) ? [kind] : []) as OpenKind[];
  const wantedKey = wanted.join(",");
  const partyKey = economy.purses.map((p) => p.id).join(",");

  useEffect(() => {
    if (!open) return;
    const needle = query.trim();
    if (needle.length < 2 || !allowed.allowed || !wantedKey) {
      setFound(null);
      setError("");
      setBusy(false);
      return;
    }
    let live = true;
    setBusy(true);
    const timer = setTimeout(async () => {
      const request = { query: needle, kinds: wantedKey.split(",") as OpenKind[], editions: (edition === "all" ? ["srd-2024", "srd-2014", "third-party"] : edition === "both" ? ["srd-2024", "srd-2014"] : [edition]) as OpenEdition[] };
      try {
        // A player seated in a shared campaign is answered by the server, which leaves out the
        // creatures of the running encounter without sending their names here.
        const seated = player ? await searchEncounterLookupSeat(request) : null;
        let result: Found;
        if (seated) result = { entries: seated.entries, more: seated.more, missing: seated.missing.length };
        else {
          const { searchSrdEverything, loadSrdSection } = await import("@/lib/quire/srd-reference");
          const all = await searchSrdEverything(request);
          let entries = all.entries;
          if (player) {
            // A campaign kept on this device: the same rule, applied here.
            const { activeLocalCombatants } = await import("@/lib/encounters/local");
            const combatants = await activeLocalCombatants();
            if (combatants.length) {
              const names = await creatureNamesFor(combatants, loadSrdSection);
              entries = withoutBlocked(entries, blockedCreatureNames([{ combatants }], { srdName: (key) => names.get(key), partyIds: new Set(partyKey.split(",")) }));
            }
          }
          result = { entries: entries.slice(0, LOOKUP_LIMIT), more: entries.length > LOOKUP_LIMIT, missing: all.missing.length };
        }
        if (!live) return;
        setFound(result);
        setError("");
      } catch (e) {
        if (!live) return;
        setFound(null);
        setError(e instanceof Error ? e.message : "The reference could not be searched.");
      } finally {
        if (live) setBusy(false);
      }
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [open, query, wantedKey, edition, player, allowed.allowed, partyKey]);

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button type="button" className={`lookup-tab${open ? " is-open" : ""}`} aria-expanded={open} aria-controls={id} onClick={() => setOpen((was) => !was)}>
        <span>Reference lookup</span>
      </button>
      <aside id={id} className={`lookup-drawer${open ? " is-open" : ""}`} aria-label="Reference lookup" inert={!open}>
        <div className="lookup-head">
          <h2>Reference lookup</h2>
          <button type="button" aria-label="Close" onClick={() => setOpen(false)}>
            ✕
          </button>
        </div>
        {!allowed.allowed ? (
          <p className="lookup-note">{allowed.reason}</p>
        ) : (
          <>
            <label className="lookup-search">
              Search Open5e
              <input ref={input} type="search" value={query} maxLength={100} placeholder="Name of a creature, spell or item" onChange={(e) => setQuery(e.target.value)} />
            </label>
            <div className="lookup-kinds" role="radiogroup" aria-label="Section">
              {([["all", "All"], ...kinds.map((k) => [k.value, k.label])] as [string, string][]).map(([value, label]) => (
                <button key={value} type="button" role="radio" aria-checked={kind === value} onClick={() => setKind(value as "all" | OpenKind)}>
                  {label}
                </button>
              ))}
            </div>
            <label className="lookup-edition">
              Source
              <select value={edition} onChange={(e) => setEdition(e.target.value as EditionChoice | "all")}>
                {EDITIONS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {player && <p className="lookup-note">Creatures in a running encounter are left out.</p>}
            <p className="lookup-status" role="status">
              {error
                ? error
                : query.trim().length < 2
                  ? "Type two letters or more."
                  : busy && !found
                    ? "Searching…"
                    : found
                      ? found.entries.length
                        ? `${found.entries.length}${found.more ? " or more" : ""} ${found.entries.length === 1 && !found.more ? "result" : "results"}${found.more ? "; type more to narrow them" : ""}.`
                        : "Nothing found."
                      : ""}
              {found && found.missing > 0 ? " Some sections could not be loaded." : ""}
            </p>
            {found && found.entries.length > 0 && (
              <ul className="lookup-results">
                {found.entries.map((entry) => (
                  <OpenResult key={`${entry.edition}:${entry.kind}:${entry.key}`} entry={entry} showKind />
                ))}
              </ul>
            )}
          </>
        )}
      </aside>
    </>
  );
}
