import { AppLink } from "@/components/app-link";
import { ResourcePacks } from "@/components/resource-packs";
import { IndexWorkbookUpdate } from "@/components/index-workbook-update";
import { ImportFiles } from "@/components/import-files";
import { BlankFiles } from "@/components/blank-files";
import { useWorldTable } from "@/lib/quire/use-world-table";
import { libraryRecords, librarySources, type LibrarySource } from "@/lib/quire/library-records";
import { LibraryRecordsSection } from "@/components/library-records-section";
import { readMarketLocations } from "@/lib/quire/shop-locations";
import { FantasyIcon } from "@/components/fantasy-icon";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Shell } from "@/components/shell";
import { useSeat } from "@/lib/quire/seat";
import { loadHandouts, type Handout } from "@/lib/quire/handouts";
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
const TOOLS_KEY = "quire.library.tools.v1";
// Where the search looks, remembered on this device (owner, 2026-12-22).
const SOURCE_KEY = "quire.library.source.v1";
const TOOL_ANCHORS = ["#library-tools", "#import-files", "#blank-files", "#reference-access", "#index-workbook", "#resource-packs"];
function LibraryHub() {
  const seat = useSeat(),
    dm = seat.role === "dm",
    [query, setQuery] = useState(""),
    [handouts, setHandouts] = useState<Handout[]>([]),
    [toolsOpen, setToolsOpen] = useState(false),
    [source, setSource] = useState<LibrarySource>("all");
  useEffect(() => {
    try {
      const saved = localStorage.getItem(SOURCE_KEY);
      if (librarySources.some(([value]) => value === saved)) setSource(saved as LibrarySource);
    } catch {
      /* storage unavailable */
    }
  }, []);
  const chooseSource = (next: LibrarySource) => {
    setSource(next);
    try {
      localStorage.setItem(SOURCE_KEY, next);
    } catch {
      /* storage unavailable */
    }
  };
  // A link to one of the tools (#resource-packs, #reference-access…) opens the fold first.
  useEffect(() => {
    // The fold remembers being open on this device.
    try {
      if (localStorage.getItem(TOOLS_KEY) === "open") setToolsOpen(true);
    } catch {
      /* storage unavailable */
    }
    const openFor = () => {
      if (TOOL_ANCHORS.includes(window.location.hash)) {
        setToolsOpen(true);
        const id = window.location.hash.slice(1);
        requestAnimationFrame(() =>
          document.getElementById(id)?.scrollIntoView({ block: "start" }),
        );
      }
    };
    openFor();
    window.addEventListener("hashchange", openFor);
    return () => window.removeEventListener("hashchange", openFor);
  }, []);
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
            Search by name. Choose a source to narrow the results to your campaign, an import or an
            Open5e reference.
            {dm ? " Your PDF books, handouts and the name generator are here too." : ""}
          </p>
        </div>
      </div>
      <div className="library-tiles">
        {tiles.map((x) =>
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
        searchBox={
          <label className="hub-search library-records-search">
            <Search size={20} />
            <input
              aria-label="Search library destinations and catalog"
              placeholder={
                source === "open5e"
                  ? "Search Open5e: monsters, spells, classes, rules…"
                  : dm
                    ? "Search locations, NPCs, monsters, spells, items…"
                    : "Search shared locations, people and references…"
              }
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        }
        records={records}
        record={record}
        recordKey={recordKey}
        ready={ready}
        query={query}
        dm={dm}
        market={readMarketLocations(journal?.market)}
        source={source}
        onSource={chooseSource}
      />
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
        // DM setup tools fold away so the page reads as a library (UI audit L4, 2026-12-09).
        <details
          id="library-tools"
          className="library-tools mt-6"
          open={toolsOpen}
          onToggle={(e) => {
            const open = e.currentTarget.open;
            setToolsOpen(open);
            try {
              localStorage.setItem(TOOLS_KEY, open ? "open" : "closed");
            } catch {
              /* storage unavailable */
            }
          }}
        >
          <summary>
            <h2>Library tools</h2>
            <small>
              Import files, blank files, player reference lookup, update from an index workbook,
              resource packs and campaign export
            </small>
          </summary>
          <section className="world-card mt-4">
            <ImportFiles />
            <BlankFiles />
          </section>
          <section className="world-card mt-4" id="reference-access">
            <ReferenceControls />
          </section>
          <div id="index-workbook">
            <IndexWorkbookUpdate />
          </div>
          <ResourcePacks />
        </details>
      )}
      <Link to="/resources" className="settings-link mt-5">
        Sources & licenses →
      </Link>
    </Shell>
  );
}
