import { AppLink } from "@/components/app-link";
import { ResourcePacks } from "@/components/resource-packs";
import { IndexWorkbookUpdate } from "@/components/index-workbook-update";
import { useWorldTable } from "@/lib/quire/use-world-table";
import { libraryRecords, libraryRecordHref } from "@/lib/quire/library-records";
import { LibraryRecordsSection } from "@/components/library-records-section";
import { readMarketLocations } from "@/lib/quire/shop-locations";
import { FantasyIcon } from "@/components/fantasy-icon";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Shell } from "@/components/shell";
import { useSeat } from "@/lib/quire/seat";
import { loadHandouts, type Handout } from "@/lib/quire/handouts";
import { LedgerArt } from "@/components/ledger-art";
import { useEconomy } from "@/lib/quire/economy-context";
import { useReferenceAccess } from "@/lib/quire/use-reference-access";
import { ReferenceControls } from "@/components/reference-controls";
import type { ReferenceSection } from "@/lib/quire/reference-access";
export const Route = createFileRoute("/library")({
  validateSearch: (s: Record<string, unknown>) => ({
    record: typeof s.record === "string" && s.record.length <= 800 ? s.record : undefined,
  }),
  component: LibraryHub,
});
function LibraryHub() {
  const seat = useSeat(),
    dm = seat.role === "dm",
    [query, setQuery] = useState(""),
    [handouts, setHandouts] = useState<Handout[]>([]);
  const { catalog, lexicon, ready } = useEconomy();
  const lookup = useReferenceAccess();
  const table = useWorldTable(),
    { record: recordKey } = Route.useSearch();
  const { journal, purses, holdings, shops } = table,
    { role, purseIds } = seat;
  const records = useMemo(
      () =>
        libraryRecords({ journal, purses, holdings, shops }, { role, purseIds }, catalog, lexicon),
      [journal, purses, holdings, shops, role, purseIds, catalog, lexicon],
    ),
    record = records.find((r) => r.key === recordKey);
  useEffect(() => {
    void loadHandouts()
      .then(setHandouts)
      .catch(() => setHandouts([]));
  }, []);
  const tiles = [
    {
      name: "Catalog",
      icon: "Catalog",
      url: dm ? "/catalog?pane=goods" : "/catalog?pane=open5e",
      note: dm ? "Items & services" : "Read-only reference indices",
    },
    ...(!dm
      ? [
          {
            name: "Items",
            icon: "Catalog",
            url: "/catalog?pane=open5e&kind=items",
            note: "Equipment & magic items",
            section: "items" as ReferenceSection,
          },
        ]
      : []),
    {
      name: "Creatures",
      icon: "Creatures",
      url: "/catalog?pane=open5e&kind=creatures",
      note: "Open5e index",
      section: "creatures" as ReferenceSection,
    },
    {
      name: "Spells",
      icon: "Spells",
      url: "/catalog?pane=open5e&kind=spells",
      note: "Rules & references",
      section: "spells" as ReferenceSection,
    },
    ...(dm
      ? [
          {
            name: "Books",
            icon: "Books",
            url: "/books",
            note: "Private PDF library",
          },
          {
            name: "Resource packs",
            icon: "Books",
            url: "/library#resource-packs",
            note: "Reviewed JSON imports",
          },
        ]
      : []),
    {
      name: "Handouts",
      icon: "Handouts",
      url: "/library#handouts",
      note: "Campaign references",
    },
    {
      name: "Names",
      icon: "Names",
      url: "/catalog?pane=names",
      note: "Generator & lexicon",
    },
  ];
  return (
    <Shell>
      <div className="library-banner">
        <FantasyIcon ui="Library" size={40} />
        <div>
          <h1>Library</h1>
          <p>
            {dm
              ? "Rules references, your PDF books, handouts and the name generator."
              : "Search shared campaign records and read the available reference indices."}
          </p>
        </div>
      </div>
      <label className="hub-search">
        <Search size={20} />
        <input
          aria-label="Search library destinations and catalog"
          placeholder={
            dm
              ? "Search locations, NPCs, monsters, items…"
              : "Search shared locations, people and references…"
          }
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
          }}
        />
      </label>
      <div className="library-tiles">
        {tiles
          .filter((x) => (x.name + " " + x.note).toLowerCase().includes(query.toLowerCase()))
          .map((x) =>
            !dm &&
            !["Handouts"].includes(x.name) &&
            !lookup.access("section" in x ? x.section : undefined).allowed ? (
              <div aria-disabled="true" className="library-tile-disabled" key={x.name}>
                <FantasyIcon ui={x.icon} size={36} />
                <strong>{x.name}</strong>
                <small>{lookup.access("section" in x ? x.section : undefined).reason}</small>
              </div>
            ) : (
              <AppLink href={x.url} key={x.name}>
                <FantasyIcon ui={x.icon} size={36} />
                <strong>{x.name}</strong>
                <small>{x.note}</small>
              </AppLink>
            ),
          )}
      </div>
      <LibraryRecordsSection
        records={records}
        record={record}
        recordKey={recordKey}
        ready={ready}
        query={query}
        dm={dm}
        market={readMarketLocations(journal?.market)}
      />
      {dm && (
        <>
          <div className="panel-heading mt-6">
            <h2>Catalog references</h2>
            <AppLink href="/catalog">View all →</AppLink>
          </div>
          <div className="reference-list">
            {catalog
              .filter((x) => x.name.toLowerCase().includes(query.toLowerCase()))
              .slice(0, 6)
              .map((x) => (
                <AppLink href={libraryRecordHref("catalog", x.id)} key={x.id}>
                  <LedgerArt kind="item" entry={x} />
                  <span>
                    <strong>{x.name}</strong>
                    <small>
                      {x.category} · {x.rarity}
                    </small>
                  </span>
                  <span>›</span>
                </AppLink>
              ))}
          </div>
          <AppLink href="/books" className="gold-link mt-4">
            Open books & import PDF
          </AppLink>
          <p className="text-sm text-muted mt-2">Private PDFs stay on this device.</p>
        </>
      )}
      <section className="mt-6" id="handouts">
        <h2>Shared handouts</h2>
        {handouts
          .filter((x) => (x.title + " " + x.text).toLowerCase().includes(query.toLowerCase()))
          .map((h) => (
            <details className="reference-handout" key={h.id}>
              <summary>{h.title}</summary>
              <p className="whitespace-pre-wrap">{h.text}</p>
            </details>
          ))}
        {!handouts.length && (
          <p className="text-muted mt-2">
            {dm
              ? "Mark an entry as a handout in your PDF reader, then include it in a player link or file."
              : "No shared handouts are available yet."}
          </p>
        )}
      </section>
      {dm && (
        <section className="world-card mt-6" id="reference-access">
          <ReferenceControls />
        </section>
      )}
      {dm && <IndexWorkbookUpdate />}
      {dm && <ResourcePacks />}
      <Link to="/resources" className="settings-link mt-5">
        Sources & licenses →
      </Link>
    </Shell>
  );
}
