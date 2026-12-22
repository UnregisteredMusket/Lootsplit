// Loot table tools for the Loot & rewards tab (owner, 2026-12-18): a die with number runs,
// saved tables kept on the campaign's "Saved loot tables" shelf, and regional loot tables built
// from the campaign's catalog, shops and places plus the bundled SRD items.
import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { blankEncounter, blankLoot, type encounterSchema } from "@/lib/encounters/model.mjs";
import { encounterRequest } from "@/lib/encounters/client";
import { localEncounterRequest } from "@/lib/encounters/local";
import {
  buildRegionalTable,
  fitToDie,
  srdCandidate,
  TABLE_DICE,
  tableCover,
  tableRanges,
  type EnemyContext,
  type LootCandidate,
  type RegionalTable,
  type RegionContext,
  type TableDie,
} from "@/lib/encounters/loot-tables";
import { usableInGenerators } from "@/lib/quire/generator-settings";
import { locationPath, readMarketLocations, type MarketLocations } from "@/lib/quire/shop-locations";
import type { CatalogItem, Shop, StockLine } from "@/lib/quire/types";

type Encounter = z.infer<typeof encounterSchema>;
type Table = Encounter["tables"][number];
export const SHELF_NAME = "Saved loot tables";
const RARITY_LABEL = { common: "Common", uncommon: "Uncommon", rare: "Rare", magic: "Magic" } as const;
const span = (from: number, to: number) => (from === to ? String(from) : `${from}–${to}`);
const percent = (chance: number) => `${chance > 0 && chance < 0.01 ? "<1" : Math.round(chance * 100)}%`;

/** The die a table is rolled on, how its results cover it, and a way to make them fit. */
export function TableDieControls({ table, update }: { table: Table; update: (patch: Partial<Table>) => void }) {
  const cover = tableCover(table);
  return (
    <div className="loot-die">
      <label>
        Die
        <select
          value={table.die ?? ""}
          onChange={(e) => update({ selected: null, die: e.target.value ? (Number(e.target.value) as TableDie) : undefined })}
        >
          <option value="">By weight (1d{cover.covered})</option>
          {TABLE_DICE.map((die) => (
            <option key={die} value={die}>
              d{die}
            </option>
          ))}
        </select>
      </label>
      {table.die && cover.state !== "exact" && (
        <p className="loot-die-flag" role="status">
          {cover.state === "short"
            ? `The results cover 1–${cover.covered} of the d${cover.die}: ${span(cover.covered + 1, cover.die)} ${cover.die - cover.covered === 1 ? "has" : "have"} no result.`
            : `The results need ${cover.covered} numbers, more than a d${cover.die} has.`}{" "}
          It cannot be rolled until they cover the die exactly.
        </p>
      )}
      {table.die && cover.state !== "exact" && (
        <button type="button" onClick={() => update({ selected: null, entries: fitToDie(table.entries, cover.die) })}>
          Fit results to the die
        </button>
      )}
    </div>
  );
}
/** "1–3 · 15%" beside a result's weight. */
export function entryRanges(table: Table): string[] {
  return tableRanges(table.entries).map((r) => `${span(r.from, r.to)} · ${percent(r.chance)}`);
}

/** A copy of a table with ids of its own, unresolved, ready to attach somewhere else. */
export function copyTable(table: Table): Table {
  return {
    ...table,
    id: crypto.randomUUID(),
    selected: null,
    entries: table.entries.map((e) => ({ ...e, loot: { ...e.loot, id: crypto.randomUUID(), sourceTableId: "", purseId: "" } })),
  };
}

type Summary = { id: string; code: string; name: string };
type ShelfRow = { id: string; revision: number; body: Encounter };
/**
 * The campaign's shelf of saved loot tables: an ordinary draft encounter named "Saved loot
 * tables" (flagged `tableLibrary`), so it needs no storage of its own and works on a device and
 * online alike. Read when the Loot & rewards tab opens; created on the first save.
 */
export function useSavedTables(code: string | undefined, active: boolean, onChanged: () => void) {
  const [shelf, setShelf] = useState<ShelfRow | null>(null),
    [loaded, setLoaded] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const find = async (): Promise<ShelfRow | null> => {
    // The list has no id or code to route by: a device campaign's is read on the device.
    const list = await (code === "device"
      ? localEncounterRequest<{ encounters: Summary[] }>("encounters")
      : encounterRequest<{ encounters: Summary[] }>("encounters"));
    for (const row of list.encounters.filter((r) => r.code === code && r.name === SHELF_NAME)) {
      const detail = await encounterRequest<ShelfRow>("encounters/detail", { id: row.id });
      if (detail.body.tableLibrary) return { id: row.id, revision: detail.revision, body: detail.body };
    }
    return null;
  };
  useEffect(() => {
    if (!active || !code || loaded) return;
    let live = true;
    find()
      .then((row) => live && (setShelf(row), setLoaded(true)))
      .catch((e) => live && setError(e instanceof Error ? e.message : "The saved loot tables could not be read."));
    return () => {
      live = false;
    };
  }, [active, code, loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  const key = useRef("");
  const save = async (table: Table): Promise<boolean> => {
    if (!code) return false;
    setBusy(true);
    setError("");
    try {
      const current = await find();
      if (current && current.body.tables.length >= 20) throw new Error("The shelf holds 20 saved loot tables. Remove one there first.");
      const copy = copyTable(table);
      if (current) {
        const body = { ...current.body, tables: [...current.body.tables, copy] };
        await encounterRequest("encounters/save", { id: current.id, revision: current.revision, encounter: body });
      } else {
        key.current ||= crypto.randomUUID();
        await encounterRequest("encounters/create", {
          code,
          id: key.current,
          encounter: { ...blankEncounter(), name: SHELF_NAME, tableLibrary: true, tables: [copy] },
        });
        key.current = "";
      }
      setShelf(await find());
      onChanged();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "The loot table could not be saved.");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { tables: shelf?.body.tables ?? [], shelfId: shelf?.id ?? "", busy, error, save };
}

type Stats = ReadonlyMap<string, { type: string; environments: string[] }>;
/** Where the encounter is, from the campaign's places and what its region's shops stock. */
export function regionContext(
  market: MarketLocations,
  placeId: string,
  shops: readonly Shop[],
  stock: readonly StockLine[],
  catalog: readonly CatalogItem[],
): RegionContext {
  const path = locationPath(market, placeId || null);
  const root = path[0];
  const inRegion = new Set<string>();
  if (root)
    for (const location of market.locations)
      if (locationPath(market, location.id)[0]?.id === root.id) inRegion.add(location.id);
  const shopIds = new Set(shops.filter((s) => s.locationId && inRegion.has(s.locationId)).map((s) => s.id));
  const categoryOf = new Map(catalog.map((c) => [c.name.toLowerCase(), c.category as string]));
  const localItems = new Set<string>(),
    localCategories = new Map<string, number>();
  for (const line of stock) {
    if (!shopIds.has(line.shopId) || line.service) continue;
    const name = line.name.toLowerCase();
    localItems.add(name);
    const category = line.category || categoryOf.get(name);
    if (category) localCategories.set(category, (localCategories.get(category) ?? 0) + 1);
  }
  return {
    places: [...path].reverse().map((p) => ({ name: p.name, kind: p.kind, description: p.description })),
    localItems,
    localCategories,
  };
}
/** Who was fought: the enemies' kinds and haunts from the SRD, and the highest challenge. */
export function enemyContext(encounter: Encounter, stats: Stats): EnemyContext {
  const enemies = encounter.combatants.filter((c) => c.side === "enemy" && !c.neutral);
  const known = enemies.map((c) => (c.sourceKey ? stats.get(c.sourceKey) : undefined)).filter((s) => !!s);
  return {
    types: [...new Set(known.map((s) => s.type).filter(Boolean))],
    environments: [...new Set(known.flatMap((s) => s.environments))],
    highestCr: enemies.reduce((max, c) => Math.max(max, c.cr), 0),
  };
}

/** Builds a regional loot table for review, then attaches it. */
export function RegionalTableBuilder({
  encounter,
  journalMarket,
  shops,
  stock,
  catalog,
  stats,
  onAttach,
}: {
  encounter: Encounter;
  journalMarket: unknown;
  shops: readonly Shop[];
  stock: readonly StockLine[];
  catalog: readonly CatalogItem[];
  stats: Stats;
  onAttach: (table: Table) => void;
}) {
  let market: MarketLocations = { locations: [], currentLocationId: null };
  try {
    market = readMarketLocations(journalMarket);
  } catch {
    // Unreadable places: the builder still works without a region.
  }
  const [open, setOpen] = useState(false),
    [placeId, setPlaceId] = useState(market.currentLocationId ?? ""),
    [die, setDie] = useState<TableDie>(20),
    [srd, setSrd] = useState(true),
    // The third-party books' magic items (Vault of Magic and the rest), on by default (2026-12-22).
    [thirdParty, setThirdParty] = useState(true),
    [built, setBuilt] = useState<RegionalTable | null>(null),
    [working, setWorking] = useState(false),
    [error, setError] = useState("");
  const place = market.locations.find((l) => l.id === placeId);
  const build = async () => {
    setWorking(true);
    setError("");
    try {
      const items: LootCandidate[] = catalog
        .filter((c) => !c.service && usableInGenerators(c))
        .map((c) => ({ name: c.name, category: c.category, rarity: c.rarity, copper: c.baseCopper, notes: c.notes, catalogId: c.id, from: "catalog" }));
      if (srd) {
        const { loadSrdSection } = await import("@/lib/quire/srd-reference");
        for (const section of ["items-srd-2014", "magicitems-srd-2014"] as const)
          for (const row of await loadSrdSection(section)) {
            const candidate = srdCandidate(row);
            if (candidate) items.push(candidate);
          }
      }
      if (thirdParty) {
        // After the SRD items, so an item of the same name keeps the SRD's version.
        const [{ loadSrdSection }, { thirdPartyCredit }] = await Promise.all([import("@/lib/quire/srd-reference"), import("@/lib/quire/open5e")]);
        for (const row of await loadSrdSection("magicitems-third-party")) {
          const candidate = srdCandidate(row);
          const doc = (row.document as { key?: unknown } | undefined)?.key;
          if (candidate)
            items.push({ ...candidate, notes: `${thirdPartyCredit(typeof doc === "string" ? doc : "")}\n\n${candidate.notes}`.slice(0, 2000) });
        }
      }
      const table = buildRegionalTable({
        die,
        items,
        region: regionContext(market, placeId, shops, stock, catalog),
        enemies: enemyContext(encounter, stats),
      });
      if (!table.entries.length) throw new Error("There are no items to choose from. Add items to the catalog or include the SRD or third-party items.");
      setBuilt(table);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The table could not be built.");
    } finally {
      setWorking(false);
    }
  };
  const ranges = built ? tableRanges(built.entries) : [];
  return (
    <div className="loot-regional">
      <button type="button" aria-expanded={open} onClick={() => setOpen((was) => !was)}>
        Regional loot table
      </button>
      {open && (
        <div className="loot-regional-panel" role="group" aria-label="Regional loot table">
          <p>
            Builds a table from this campaign's catalog, the SRD items and the third-party books' magic items, weighted by what the region's shops sell,
            the kind of country, the enemies in this encounter and how dangerous they are. Review it, then attach it;
            every result can be edited afterwards.
          </p>
          <label>
            Place
            <select value={placeId} onChange={(e) => setPlaceId(e.target.value)}>
              <option value="">No place</option>
              {market.locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {locationPath(market, l.id)
                    .map((p) => p.name)
                    .join(" / ")}
                </option>
              ))}
            </select>
          </label>
          <label>
            Die
            <select value={die} onChange={(e) => setDie(Number(e.target.value) as TableDie)}>
              {TABLE_DICE.map((d) => (
                <option key={d} value={d}>
                  d{d}
                </option>
              ))}
            </select>
          </label>
          <label className="loot-regional-check">
            <input type="checkbox" checked={srd} onChange={(e) => setSrd(e.target.checked)} />
            Include SRD items (Open5e)
          </label>
          <label className="loot-regional-check">
            <input type="checkbox" checked={thirdParty} onChange={(e) => setThirdParty(e.target.checked)} />
            Include third-party magic items (Vault of Magic and more)
          </label>
          <button type="button" className="primary" disabled={working} onClick={() => void build()}>
            {built ? "Build again" : "Build table"}
          </button>
          {error && <p role="alert">{error}</p>}
          {built && (
            <>
              <p className="loot-regional-basis" role="status">
                Treasure tier {built.tier} (highest challenge {enemyContext(encounter, stats).highestCr}
                ){built.biomes.length ? ` · ${built.biomes.join(", ")} country` : ""}
                {place ? ` · ${place.name}` : ""}
              </p>
              <ol className="loot-regional-results" aria-label="Built results">
                {built.entries.map((entry, index) => (
                  <li key={entry.item.name}>
                    <span className="loot-range">{span(ranges[index].from, ranges[index].to)}</span>
                    <span>
                      <strong>{entry.item.name}</strong>
                      <small>
                        {RARITY_LABEL[entry.item.rarity]}
                        {entry.reasons.length ? ` · ${entry.reasons.join("; ")}` : ""}
                      </small>
                    </span>
                  </li>
                ))}
              </ol>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  onAttach({
                    id: crypto.randomUUID(),
                    name: `${place?.name ?? "Regional"} loot`.slice(0, 120),
                    selected: null,
                    die: built.die,
                    entries: built.entries.map((entry) => ({
                      weight: entry.weight,
                      loot: {
                        ...blankLoot(),
                        name: entry.item.name,
                        unitCopper: entry.item.copper,
                        notes: entry.item.notes.slice(0, 2000),
                        catalogId: entry.item.catalogId,
                      },
                    })),
                  });
                  setBuilt(null);
                  setOpen(false);
                }}
              >
                Attach this table
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
