/**
 * Library → Campaign records (owner, 2026-12-08: descriptions, connections and map summaries).
 * The list shows each entry's summary and place and can be sorted by name, type or place and kept
 * to one place and everything inside it. An open entry shows its whole description, what it is
 * connected to (both ways) and Show on map; the DM can write a place's description here. The
 * Connections view draws the same links as a map. Every record comes from `libraryRecords` for this
 * seat, so a player sees only entries (and links between entries) they may read.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "@tanstack/react-router";
import { toast } from "sonner";
import { AppLink } from "@/components/app-link";
import { SearchSelect } from "@/components/search-select";
import { Button, TextArea } from "@/components/ui";
import { LibraryConnections } from "@/components/library-connections";
import { cn } from "@/lib/cn";
import { useEconomy } from "@/lib/quire/economy-context";
import { appLinkDestination } from "@/lib/quire/feature-navigation";
import {
  arrangeLibraryRecords,
  kindTone,
  libraryEntryHref,
  libraryConnections,
  libraryRecordKey,
  librarySorts,
  recordSummary,
  searchLibraryRecords,
  type LibraryRecord,
  type LibrarySort,
} from "@/lib/quire/library-records";
import { recordMapHref } from "@/lib/quire/place-hub";
import { locationLabel, type readMarketLocations } from "@/lib/quire/shop-locations";

const PAGE = 20;
const sortLabels: Record<LibrarySort, string> = { name: "Name", kind: "Type", place: "Place" };

export function LibraryRecordsSection({
  records,
  record,
  recordKey,
  ready,
  query,
  dm,
  market,
  searchBox,
}: {
  /** The page's one Library search (UI audit L1), shown above the records it filters. */
  searchBox?: ReactNode;
  records: LibraryRecord[];
  record?: LibraryRecord;
  recordKey?: string;
  ready: boolean;
  query: string;
  dm: boolean;
  market: ReturnType<typeof readMarketLocations>;
}) {
  const router = useRouter();
  const go = (href: string) => {
    const url = appLinkDestination(href, router.state.location.href);
    void router.navigate({ to: url.pathname as never, search: router.options.parseSearch!(url.search) as never, hash: url.hash.slice(1) });
  };
  const [kind, setKind] = useState(""),
    [page, setPage] = useState(0),
    [sort, setSort] = useState<LibrarySort>("name"),
    [within, setWithin] = useState(""),
    [view, setView] = useState<"list" | "web">("list");
  // The connections map starts at the open entry, else the party's place, else the best-connected entry.
  const start = useMemo(() => {
    if (record) return record.key;
    const here = market.currentLocationId && libraryRecordKey("location", market.currentLocationId);
    if (here && records.some((r) => r.key === here)) return here;
    return [...records].sort((a, b) => b.relations.length - a.relations.length)[0]?.key ?? "";
  }, [record, market.currentLocationId, records]);
  const [focus, setFocus] = useState("");
  useEffect(() => setPage(0), [query]);
  useEffect(() => setFocus(""), [recordKey]);
  const centre = focus && records.some((r) => r.key === focus) ? focus : start;
  const kinds = useMemo(() => [...new Set(records.map((r) => r.kind))].sort(), [records]);
  const matching = useMemo(
    () => arrangeLibraryRecords(searchLibraryRecords(records, query, kind), { sort, within: within || undefined, market }),
    [records, query, kind, sort, within, market],
  );
  const currentPage = Math.min(page, Math.max(0, Math.ceil(matching.length / PAGE) - 1));
  // Where an entry is: its place's path; for a place, the places it is inside.
  const place = (r: LibraryRecord) => {
    const id = r.kind === "Location" ? market.locations.find((l) => l.id === r.locationId)?.parentId : r.locationId;
    return id && market.locations.some((l) => l.id === id) ? locationLabel(market, id) : "";
  };
  return (
    <section id="records" className="mt-6" aria-label="Campaign library records">
      <h2>{dm ? "Campaign records & imported data" : "Shared campaign records"}</h2>
      <p className="text-sm text-muted">Search your saved entries, open one for its full description, or see how they connect.</p>
      {searchBox}
      {recordKey && !ready ? (
        <p role="status">Loading entry…</p>
      ) : recordKey && !record ? (
        <p role="alert">This entry is unavailable in the current campaign or is not shared with you.</p>
      ) : null}
      {record && (
        <RecordDetail
          record={record}
          records={records}
          dm={dm}
          market={market}
          showConnections={() => {
            setFocus(record.key);
            setView("web");
            requestAnimationFrame(() => document.getElementById("library-views")?.scrollIntoView({ block: "start" }));
          }}
        />
      )}
      <div id="library-views" className="quest-tabs library-view-tabs mt-3" role="tablist" aria-label="Library views">
        {(
          [
            ["list", "List"],
            ["web", "Connections"],
          ] as const
        ).map(([v, label]) => (
          <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}>
            {label}
          </button>
        ))}
      </div>
      {view === "web" ? (
        <LibraryConnections records={records} focus={centre} onFocus={setFocus} onOpen={(key) => go(libraryEntryHref(key))} />
      ) : (
        <>
          <div className="library-record-controls">
            <label className="block">
              Record type
              <SearchSelect
                aria-label="Library record type"
                value={kind}
                onValueChange={(value) => {
                  setKind(value);
                  setPage(0);
                }}
              >
                <option value="">All records</option>
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </SearchSelect>
            </label>
            <label className="block">
              In a place
              <SearchSelect
                aria-label="Library place"
                value={within}
                onValueChange={(value) => {
                  setWithin(value);
                  setPage(0);
                }}
              >
                <option value="">Anywhere</option>
                {market.locations
                  .map((l) => ({ id: l.id, label: locationLabel(market, l.id) }))
                  .sort((a, b) => a.label.localeCompare(b.label))
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label}
                    </option>
                  ))}
              </SearchSelect>
            </label>
            <label className="block">
              Sort by
              <select className="library-sort" aria-label="Sort records by" value={sort} onChange={(e) => setSort(e.target.value as LibrarySort)}>
                {librarySorts.map((s) => (
                  <option key={s} value={s}>
                    {sortLabels[s]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="text-sm text-muted mt-2" role="status">
            {matching.length} matching entries
          </p>
          <div className="library-record-list">
            {matching.slice(currentPage * PAGE, (currentPage + 1) * PAGE).map((r, i) => {
              const where = place(r);
              const summary = recordSummary(r, 140);
              return (
                <AppLink
                  href={libraryEntryHref(r.key)}
                  key={r.key}
                  aria-current={r.key === recordKey ? "true" : undefined}
                  // The name and type name the link; the place and summary describe it.
                  aria-label={`${r.name} ${r.kind}`}
                  aria-describedby={where || summary ? `library-row-${i}` : undefined}
                >
                  <span>
                    <strong>{r.name}</strong>
                    <span id={`library-row-${i}`}>
                      <small>
                        <span className={cn("library-web-dot", kindTone(r.kind))} aria-hidden="true" /> {[r.kind, where].filter(Boolean).join(" · ")}
                      </small>
                      {summary ? <small className="library-record-summary">{summary}</small> : null}
                    </span>
                  </span>
                  <span aria-hidden="true">›</span>
                </AppLink>
              );
            })}
          </div>
          {!matching.length && <p className="mt-3">{records.length ? "No entries match your search." : "No campaign entries are available yet."}</p>}
          {matching.length > PAGE && (
            <div className="flex items-center justify-between gap-2 mt-3">
              <Button variant="ghost" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>
                Previous entries
              </Button>
              <span>
                {currentPage + 1} / {Math.ceil(matching.length / PAGE)}
              </span>
              <Button variant="ghost" disabled={(currentPage + 1) * PAGE >= matching.length} onClick={() => setPage(currentPage + 1)}>
                More entries
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function RecordDetail({
  record,
  records,
  dm,
  market,
  showConnections,
}: {
  record: LibraryRecord;
  records: LibraryRecord[];
  dm: boolean;
  market: ReturnType<typeof readMarketLocations>;
  showConnections: () => void;
}) {
  const { out, into } = useMemo(() => libraryConnections(records, record.key), [records, record.key]);
  const connections = [...out, ...into];
  // A place's description is written here by the DM (the same `market-location` save as Places).
  const placeId = record.kind === "Location" ? record.locationId : undefined;
  const placeRecord = placeId ? market.locations.find((l) => l.id === placeId) : undefined;
  return (
    <article className="world-card library-record-detail" aria-label="Library entry">
      <div className="panel-heading">
        <h2>{record.name}</h2>
        <AppLink href="/library#records">Close entry</AppLink>
      </div>
      <p className="text-muted">{record.kind}</p>
      {record.image && <img src={record.image} alt={record.name} />}
      {record.description ? (
        <p className="whitespace-pre-wrap break-words mt-3 library-record-description">{record.description}</p>
      ) : (
        <p className="text-muted mt-3">No description yet.</p>
      )}
      {dm && placeRecord && <PlaceDescription key={placeRecord.id} location={placeRecord} suggestion={!placeRecord.description?.trim() ? record.description : ""} />}
      <dl className="library-record-fields">
        {record.fields.map(([label, value], i) => (
          <div className="contents" key={i}>
            <dt>{label}</dt>
            <dd>{value || "Not recorded"}</dd>
          </div>
        ))}
      </dl>
      {record.warnings?.map((warning, i) => (
        <p className="text-danger" key={i}>
          {warning}
        </p>
      ))}
      {connections.length > 0 && (
        <section className="library-record-connections" aria-label="Connected entries">
          <h3>Connected entries</h3>
          <ul>
            {connections.slice(0, 40).map(({ record: r, label }) => (
              <li key={r.key}>
                <AppLink href={libraryEntryHref(r.key)}>
                  <span className={cn("library-web-dot", kindTone(r.kind))} aria-hidden="true" />
                  <span>
                    <strong>{r.name}</strong>
                    <small>
                      {out.some((o) => o.record.key === r.key) ? label : `${label} this`} · {r.kind}
                    </small>
                  </span>
                </AppLink>
              </li>
            ))}
          </ul>
          {connections.length > 40 && <p className="text-muted text-sm">{connections.length - 40} more: use Show connections or the list's In a place.</p>}
        </section>
      )}
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" onClick={showConnections}>
          Show connections
        </Button>
        {record.mapRecord && (
          <AppLink className="settings-link" href={recordMapHref(undefined, record.mapRecord)}>
            Show on map →
          </AppLink>
        )}
        {record.links.map((link, i) => (
          <AppLink className="settings-link" key={i} href={link.href}>
            {link.name} →
          </AppLink>
        ))}
      </div>
    </article>
  );
}

function PlaceDescription({ location, suggestion }: { location: ReturnType<typeof readMarketLocations>["locations"][number]; suggestion: string }) {
  const { commandOutcome } = useEconomy();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(location.description ?? "");
  const [busy, setBusy] = useState(false);
  const save = async (description: string) => {
    setBusy(true);
    try {
      await commandOutcome({ kind: "market-location", locationId: location.id, before: location, after: { ...location, description } });
      toast.success("Description saved.");
      setEditing(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The description could not be saved.");
    } finally {
      setBusy(false);
    }
  };
  if (!editing)
    return (
      <div className="flex flex-wrap gap-2 mt-2">
        <Button variant="ghost" onClick={() => setEditing(true)}>
          {location.description?.trim() ? "Edit description" : "Write a description"}
        </Button>
        {suggestion && (
          <Button variant="ghost" disabled={busy} onClick={() => void save(suggestion.slice(0, 4000))}>
            Use the source text as its description
          </Button>
        )}
      </div>
    );
  return (
    <div className="grid gap-2 mt-2">
      <TextArea aria-label={`Description of ${location.name}`} value={text} maxLength={4000} rows={5} onChange={(e) => setText(e.target.value)} />
      <p className="text-muted text-sm">Players read this when they can see the place.</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => void save(text)}>
          Save description
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => setEditing(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
