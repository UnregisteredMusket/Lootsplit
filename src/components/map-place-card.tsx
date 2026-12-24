import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { libraryKeyFromHref, libraryRecords, recordSummary, type LibraryRecord } from "@/lib/quire/library-records";
import { groupInfo, groupPlace, partySplit, seatGroups } from "@/lib/quire/party-groups";
import { useCanGoBack, useRouter } from "@tanstack/react-router";
import { ChevronDown, ChevronUp, Link2, X } from "lucide-react";
import type { MapRecord } from "@/lib/quire/map-signals";
import type { MapRecordReference } from "@/lib/quire/connected-maps-schema";
import type { CampaignMap } from "@/lib/quire/world-schema";
import type { CloudTable } from "@/lib/quire/cloud";
import { useSeat } from "@/lib/quire/seat";
import { readServices } from "@/lib/quire/services-schema";
import { approvedOffers, serviceLabel } from "@/lib/quire/services";
import { locationLabel, locationPath, readMarketLocations } from "@/lib/quire/shop-locations";
import { settlementAt, settlementLabel } from "@/lib/quire/settlements";
import {
  mapServiceAllowed,
  partyAt,
  placementPortrait,
  placementSave,
  portraitKinds,
  recordLocationId,
  recordMapHref,
  sameRecord,
} from "@/lib/quire/place-hub";
import { CommandButton } from "./world-tools";
import { DoorSettings } from "./map-door-settings";
import { AppLink } from "./app-link";
import { Button } from "./ui";
import { RecordIcon } from "./map-record-icon";

const MapServicePanel = lazy(() =>
  import("./map-service-panel").then((m) => ({ default: m.MapServicePanel })),
);

/**
 * The place card (docs/MAP-TILES.md "Place hub"): a thin header over the existing service panel.
 * One record with a service opens straight into its card; several records at one point list
 * their names, and each row opens that record's card. Nothing is bought, sent or moved here:
 * the panel is the canonical shop, NPC, property, listing, exchange or postal component.
 * Desktop: an overlay on the right of the canvas. 650px and narrower: a bottom sheet.
 */
export function MapPlaceCard({
  records,
  map,
  table,
  service,
  openService,
  expanded,
  setExpanded,
  close,
  selectMap,
  locationMaps,
  focusKey,
  deepLinked,
  maps = [],
}: {
  records: MapRecord[];
  map: CampaignMap;
  table: CloudTable;
  service?: MapRecordReference;
  openService: (record: MapRecord) => void;
  expanded: boolean;
  setExpanded: (expanded: boolean) => void;
  close: () => void;
  selectMap: (id: string, entry?: { x: number; y: number; zoom: number }) => void;
  locationMaps: (id: string) => CampaignMap[];
  /** Changes when the card should take focus (a deep link or a search result). */
  focusKey?: string;
  /** Opened from a `record=` link: offer Back to where the viewer came from. */
  deepLinked?: boolean;
  /** Every map (the DM's door settings choose a destination from them). */
  maps?: CampaignMap[];
}) {
  const seat = useSeat(),
    dm = seat.role === "dm",
    router = useRouter(),
    canGoBack = useCanGoBack();
  const heading = useRef<HTMLHeadingElement>(null),
    [copied, setCopied] = useState("");
  const card = records.length === 1 && records[0].reference && sameRecord(records[0].reference, service)
    ? records[0]
    : undefined;
  useEffect(() => {
    if (focusKey) heading.current?.focus();
  }, [focusKey]);
  useEffect(() => setCopied(""), [card?.reference?.kind, card?.reference?.id]);
  // Library entries for this seat (the table is already this seat's view): each record's quick summary.
  const library = useMemo(() => {
    const byKey = new Map<string, LibraryRecord>();
    for (const r of libraryRecords(table, seat)) byKey.set(r.key, r);
    return byKey;
  }, [table, seat]);
  const entry = (r: MapRecord) => {
    const key = libraryKeyFromHref(r.href);
    return key ? library.get(key) : undefined;
  };
  const market = readMarketLocations(table.journal?.market);
  const reference = card?.reference;
  const locationId = reference ? recordLocationId(table, reference) : undefined;
  const trail = locationPath(market, locationId)
    .map((l) => l.name)
    .join(" › ");
  const allowed = reference ? mapServiceAllowed(table, reference, seat) : false;
  // Split the party: which of this viewer's groups is here (the DM: any group).
  const hereGroups = reference && reference.kind !== "location"
    ? seatGroups(table, seat).filter((g) => partyAt(table, locationId, [g]))
    : [];
  const here = hereGroups.length > 0;
  // The DM can open any card; say where the party actually is when it isn't here (UI audit N1).
  const partyElsewhere =
    dm && reference && reference.kind !== "location" && !here
      ? [
          ...new Set(
            seatGroups(table, seat).map((g) => {
              const at = groupPlace(table, g).locationId;
              return at ? locationLabel(market, at) : "on the road";
            }),
          ),
        ].join("; ")
      : "";
  const pin = reference
    ? map.connected?.placements.find((p) => sameRecord(p.record, reference))
    : undefined;
  const shop = reference?.kind === "shop" ? table.shops.find((s) => s.id === reference.id) : undefined;
  // Settlement tiers: a place's size (a district shows its city's), from the viewer's own table.
  const settlement = reference?.kind === "location" ? settlementAt(table.journal, reference.id) : undefined;
  // Temple, workshop and inn providers at this shop (docs/SERVICES.md); a player's table holds only
  // providers with approved offers.
  const shopServices = shop
    ? readServices(table.journal?.services)
        .providers.filter((p) => p.shopId === shop.id && approvedOffers(p).length)
        .map((p) => serviceLabel(p).replace(/^Workshop · /, ""))
    : [];
  const portrait = reference ? placementPortrait(table, reference) : undefined;
  async function copyLink() {
    if (!reference) return;
    const link = new URL(recordMapHref(map.id, reference), window.location.origin).toString();
    try {
      await navigator.clipboard.writeText(link);
      setCopied("Link copied. It opens only for people who may see this place.");
    } catch {
      setCopied(`Copy this link: ${link}`);
    }
  }
  const title = card
    ? card.label
    : records.length === 1
      ? records[0].label
      : `${records.length} places here`;
  const subtitle = card
    ? [trail, card.kind].filter(Boolean).join(" · ")
    : records.length === 1
      ? records[0].kind
      : `${records[0].kind} · ${records.length} records`;
  return (
    <section
      className={`map-record-details map-place-card ${card ? "map-service-open" : ""} ${card && expanded ? "map-service-expanded" : ""}`}
      aria-label="Map record details"
    >
      <header className="map-place-header">
        <span className="map-place-glyph" aria-hidden="true">
          {portrait ? <img src={portrait} alt="" /> : <RecordIcon kind={card?.kind ?? records[0].kind} />}
        </span>
        <div className="map-place-title">
          <h2 ref={heading} tabIndex={-1}>
            {title}
          </h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {card && (
          <>
            <button
              type="button"
              className="map-icon-button"
              aria-label="Copy link to this place"
              title="Copy link to this place"
              onClick={() => void copyLink()}
            >
              <Link2 size={17} />
            </button>
            <button
              type="button"
              className="map-icon-button map-place-grip"
              aria-label={expanded ? "Collapse service" : "Expand service"}
              title={expanded ? "Collapse service" : "Expand service"}
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? <ChevronDown size={17} /> : <ChevronUp size={17} />}
            </button>
          </>
        )}
        <button
          type="button"
          className="map-icon-button"
          aria-label="Close details"
          title="Close"
          onClick={close}
        >
          <X size={17} />
        </button>
      </header>
      {copied && (
        <p role="status" className="map-place-copied">
          {copied}
        </p>
      )}
      {card && reference ? (
        <>
          <ul className="map-place-chips" aria-label="Status">
            {shop && <li>{shop.closed ? "Closed" : "Open"}</li>}
            {settlement && (
              <li data-testid="settlement-tier">
                {settlement.inherited ? `${settlement.location.name}: ` : ""}
                {settlementLabel(settlement)}
              </li>
            )}
            {here && (
              <li className="map-place-chip-here">
                {partySplit(table) ? `${hereGroups.map((g) => groupInfo(table, g).name).join(", ")} ${hereGroups.length === 1 ? "is" : "are"} here` : "The party is here"}
              </li>
            )}
            {shopServices.length > 0 && (
              <li className="map-place-chip-here">Services: {shopServices.join(" · ")}</li>
            )}
            {!allowed && <li>Viewing only</li>}
            {partyElsewhere && (
              <li className="map-place-chip-away">
                Party elsewhere: {partyElsewhere}
              </li>
            )}
            {dm && pin?.visibility === "dm" && <li>DM only pin</li>}
            {dm && !pin && reference.kind !== "location" && <li>Shown at its location</li>}
          </ul>
          <div className="map-place-links">
            {deepLinked && canGoBack && (
              <Button onClick={() => router.history.back()}>Back</Button>
            )}
            {reference.kind === "location" &&
              locationMaps(reference.id)
                .filter((m) => m.id !== map.id)
                .map((m) => (
                  <Button key={m.id} onClick={() => selectMap(m.id)}>
                    Open {m.name}
                  </Button>
                ))}
          </div>
          <PlaceSummary record={card} entry={entry(card)} />
          {dm && (
            <section className="map-place-dm" aria-label="DM · this pin">
              <h3>DM · this pin</h3>
              {pin ? (
                <>
                  <div className="map-place-dm-actions">
                    <CommandButton
                      input={placementSave(map, reference, {
                        visibility: pin.visibility === "party" ? "dm" : "party",
                      })}
                    >
                      {pin.visibility === "party" ? "Make pin DM only" : "Let the party see this pin"}
                    </CommandButton>
                    {portraitKinds.has(reference.kind) && (
                      <CommandButton
                        input={placementSave(map, reference, {
                          style: pin.style === "portrait" ? "icon" : "portrait",
                        })}
                      >
                        {pin.style === "portrait" ? "Use icon pin" : "Use portrait pin"}
                      </CommandButton>
                    )}
                    <AppLink
                      className="settings-link"
                      href={recordMapHref(map.id, reference, "place")}
                    >
                      Move pin
                    </AppLink>
                    <CommandButton input={placementSave(map, reference, null)}>
                      Remove exact pin
                    </CommandButton>
                  </div>
                  <p className="map-here-note">
                    {pin.visibility === "party" ? "Party can see this pin." : "Only you can see this pin."}{" "}
                    Moving a pin only changes where it is drawn. Removing it puts the record back at its
                    location's anchor. Neither changes where it belongs.
                  </p>
                </>
              ) : reference.kind !== "location" ? (
                <AppLink className="settings-link" href={recordMapHref(map.id, reference, "place")}>
                  Place exactly on {map.name}
                </AppLink>
              ) : null}
            </section>
          )}
          {allowed ? (
            <Suspense fallback={<p role="status">Opening service…</p>}>
              <MapServicePanel
                key={`${reference.kind}:${reference.id}`}
                reference={reference}
                table={table}
                close={close}
                titled={false}
              />
            </Suspense>
          ) : (
            <p className="map-place-readonly">
              {reference.kind === "property"
                ? "Private property."
                : "Viewing only. Using this needs the party to be here; the map doesn't grant remote access."}
            </p>
          )}
        </>
      ) : (
        <ul className="map-place-list">
          {records.map((r) => (
            <li key={`${r.kind}:${r.id}`}>
              <span>
                {r.href ? (
                  <AppLink className="settings-link" href={r.href}>
                    {r.label} →
                  </AppLink>
                ) : (
                  <strong>{r.label}</strong>
                )}
                {records.length > 1 && <small>{r.kind}</small>}
              </span>
              {r.reference && (
                <Button onClick={() => openService(r)}>Open in map</Button>
              )}
              {r.targetMapId && (
                <Button onClick={() => selectMap(r.targetMapId!, r.entry)}>Open map</Button>
              )}
              {dm && r.targetMapId && map.connected?.links.some((l) => l.id === r.id) && (
                <DoorSettings key={r.id} map={map} maps={maps} linkId={r.id} close={close} />
              )}
              {r.reference?.kind === "location" &&
                locationMaps(r.reference.id)
                  .filter((m) => m.id !== map.id)
                  .map((m) => (
                    <Button key={m.id} onClick={() => selectMap(m.id)}>
                      Open {m.name}
                    </Button>
                  ))}
              <PlaceSummary record={r} entry={entry(r)} compact />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The quick summary on the map (owner, 2026-12-08): the first sentences of the entry's description
 * and a couple of its details, with "See more in the Library" for the whole entry.
 */
function PlaceSummary({ record, entry, compact = false }: { record: MapRecord; entry?: LibraryRecord; compact?: boolean }) {
  const text = entry ? recordSummary(entry, compact ? 140 : 220) : recordSummary({ description: record.description ?? "" }, compact ? 140 : 220);
  const details = (entry?.fields ?? []).filter(([label, value]) => value && !["Location", "Visibility", "Party"].includes(label)).slice(0, compact ? 0 : 2);
  if (!text && !details.length && (compact || !record.href)) return null;
  return (
    <div className={compact ? "map-place-summary compact" : "map-place-summary"} aria-label={`Summary of ${record.label}`}>
      {text ? <p>{text}</p> : !compact && entry ? <p className="map-place-summary-empty">No description yet.</p> : null}
      {details.length > 0 && (
        <dl>
          {details.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {/* In a list of several, the name above already opens the entry. */}
      {record.href && !compact && (
        <AppLink className="settings-link" href={record.href}>
          See more in the Library →
        </AppLink>
      )}
    </div>
  );
}
