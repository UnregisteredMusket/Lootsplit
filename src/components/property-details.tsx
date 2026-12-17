import { HistoryCoverage } from "./history-loader";
import { useArchiveReaderSeat } from "@/lib/quire/use-archive-reader-seat";
import { MapRecordStrip } from "./map-record-strip";
import { readArchiveResult } from "@/lib/quire/archive-reader";
import { currentPropertyRules } from "@/lib/quire/finance-record-links";
import { nextFinancePeriod } from "@/lib/quire/finance-presentation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { getCloudTable, getServerCloudTable, subscribeCloudTable } from "@/lib/quire/cloud-client";
import { useEconomy } from "@/lib/quire/economy-context";
import { useSeat } from "@/lib/quire/seat";
import { useDraftGuard } from "@/lib/quire/use-draft-guard";
import { formatCopper } from "@/lib/quire/money";
import type { Holding } from "@/lib/quire/types";
import { Button, TextInput, TextArea } from "./ui";
import { FeatureLink } from "./feature-navigation";
import { PropertyFinancialPlan } from "./campaign-operations";
import { readFinance } from "@/lib/quire/finance";
import { mutationNotice } from "@/lib/quire/mutation-outcome";
import { AppLink } from "./app-link";
import { PropertyFacts, OwnedPropertyProfile } from "./property-profile";
import { LedgerArt } from "./ledger-art";
import { locationLabel, readMarketLocations } from "@/lib/quire/shop-locations";
import { EstateWorkshop, PropertyOperations } from "./property-operations";
import { canAccessEstate, estateSetupNeeds } from "@/lib/quire/estate";
import { readEstate } from "@/lib/quire/estate-schema";
import { requestConfirm } from "@/lib/quire/confirm-store";
export function PropertyDetails({ plans = false, propertyId }: { plans?: boolean; propertyId?: string }) {
  const { holdings, purses, journal, ledger, listings } = useEconomy(),
    seat = useSeat();
  const rows = holdings.filter(
    (h) =>
      (!propertyId || h.id === propertyId) &&
      h.kind === "property" &&
      h.quantity > 0 &&
      (seat.role === "dm" ||
        seat.purseIds.includes(h.purseId) ||
        canAccessEstate(
          { holdings, purses, journal },
          readEstate(journal.propertyOperations),
          h.id,
          seat,
        )),
  );
  const finance = readFinance(journal.finance),
    archiveSeat = useArchiveReaderSeat(seat),
    setup = estateSetupNeeds({ holdings, listings, ledger, journal }, seat).filter((n) =>
      rows.some((h) => h.id === n.holding.id),
    );
  const records = [...ledger];
  let unavailable = 0;
  for (const report of journal.reports || []) {
    const result = readArchiveResult(report, archiveSeat);
    if (result.available) records.push(...result.snapshot.ledger);
    // Archived sessions not loaded yet (history on demand) are offered by HistoryCoverage below.
    else if (!("deferred" in result && result.deferred)) unavailable++;
  }
  // One owned property opened by itself is shown whatever it is; the full list is split.
  const vessels = new Set((journal.fleet?.vessels ?? []).map((v) => v.propertyId));
  const estates = propertyId ? rows : rows.filter((h) => !vessels.has(h.id)),
    ships = propertyId ? [] : rows.filter((h) => vessels.has(h.id));
  const card = (h: (typeof rows)[number]) => (
        <article className="journal-entry" key={h.id} id={`property-${encodeURIComponent(h.id)}`}>
          <div className="owned-property-heading">
            <LedgerArt kind="property" src={h.image} entry={h} />
            <div>
              <h3>{h.name}</h3>
              <p>{locationLabel(readMarketLocations(journal.market), h.locationId)}</p>
              <PropertyFacts profile={h.property} />
            </div>
          </div>
          {!propertyId && <MapRecordStrip reference={{ kind: "property", id: h.id }} />}
          <p>
            Owner: {purses.find((p) => p.id === h.purseId)?.name || "Missing account"} · Property
            record {h.id}
          </p>
          {(seat.role === "dm" || seat.purseIds.includes(h.purseId)) && (
            <PropertyEditor holding={h} />
          )}
          {seat.role === "dm" && <OwnedPropertyProfile holding={h} />}
          {h.deed && (
            <p className="text-sm">
              Deed held by {h.deed.ownerName}.{" "}
              <AppLink href="/party?section=funds&action=give">
                Transfer to another character
              </AppLink>{" "}
              · <AppLink href="/market">Sell through an eligible shop</AppLink>
            </p>
          )}
          {plans &&
            (seat.role === "dm" ? (
              finance.rules.some((r) => r.holdingId === h.id && r.estateOperation) ? (
                <p>
                  Reviewed tenancy and staff schedules are managed in this property's operating
                  sections below.{" "}
                  <AppLink href="/features/financial">View all financial schedules</AppLink>
                </p>
              ) : (
                <PropertyFinancialPlan holding={h} />
              )
            ) : (
              <PropertyFinancialReadout holding={h} finance={finance} />
            ))}
          <PropertyHistory holding={h} records={records} finance={finance} />
          <PropertyOperations holding={h} />
        </article>
  );
  return (
    <section id="campaign-operations">
      <h2 id="owned-properties">Owned properties</h2>
      <p>Edit descriptive details. Ownership, value, revenue and upkeep remain under DM control.</p>
      {!propertyId && <EstateWorkshop />}
      {setup.length > 0 && (
        <p role="status" className="estate-setup-summary">
          {setup.length === 1 ? "1 bought property needs" : `${setup.length} bought properties need`}{" "}
          operations set up: {setup.map((n) => n.holding.name).join(", ")}. Open “Set up
          operations” under each property.
        </p>
      )}
      {estates.map(card)}
      {!propertyId && (
        <>
          {/* Ships are owned property with a vessel record. They get their own part of this
              screen so the compass's Ships selection has somewhere to land (owner, 2026-12-17:
              "Add a ships section under property"). */}
          <h2 id="ships" style={{ scrollMarginTop: "6rem" }}>
            Ships
          </h2>
          {ships.length ? ships.map(card) : <p>No ships yet.</p>}
        </>
      )}
      {!rows.length && (
        <p>
          No owned properties yet.{" "}
          {seat.role === "dm" ? (
            <AppLink href="/party?section=funds">Add a property in Funds & inventory</AppLink>
          ) : (
            <AppLink href="/market">View available Market property listings</AppLink>
          )}
        </p>
      )}
      <HistoryCoverage what="Property records" />
      {unavailable > 0 && (
        <p role="status">
          {unavailable} archived report{unavailable === 1 ? " is" : "s are"} unavailable; no history
          is fabricated from active records.
        </p>
      )}
      {seat.role === "dm" && (
        <AppLink href="/features/financial">Open the complete recurring rule editor</AppLink>
      )}
      <FeatureLink feature={seat.role === "dm" ? "reports" : "finances"}>
        View financial results
      </FeatureLink>
    </section>
  );
}
function PropertyEditor({ holding: h }: { holding: Holding }) {
  const { commandOutcome } = useEconomy();
  const seat = useSeat();
  const room = useSyncExternalStore(subscribeCloudTable, getCloudTable, getServerCloudTable);
  const viewOnly = room.joined && room.viewOnly && seat.role === "player";
  const [draft, setDraft] = useState({ name: h.name, notes: h.notes }),
    [before, setBefore] = useState(draft),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const dirty = JSON.stringify(before) !== JSON.stringify(draft);
  useDraftGuard(dirty, "property");
  const changed = h.name !== before.name || h.notes !== before.notes;
  useEffect(() => {
    if (!dirty && !busy) {
      const next = { name: h.name, notes: h.notes };
      setDraft(next);
      setBefore(next);
    }
  }, [h.name, h.notes, dirty, busy]);
  return (
    <form
      className="journal-entry grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || viewOnly) return;
        setBusy(true);
        setError("");
        try {
          const result = await commandOutcome({
            kind: "property-details",
            holdingId: h.id,
            before,
            ...draft,
          });
          setNotice(mutationNotice(result, "Property details saved."));
          setBefore(draft);
        } catch (e) {
          setError(e instanceof Error ? e.message : "Could not save property.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2>{h.name}</h2>
      {viewOnly && (
        <p role="status">
          This room is view-only until the DM resumes play. Your draft is kept in this view.
        </p>
      )}
      <p>
        Quantity {h.quantity} · Value each {formatCopper(h.unitCopper)}
      </p>
      <label className="grid gap-2 text-sm">
        Property name
        <TextInput
          required
          maxLength={160}
          value={draft.name}
          disabled={viewOnly}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        />
      </label>
      <label className="grid gap-2 text-sm">
        Description & notes
        <TextArea
          maxLength={4000}
          value={draft.notes}
          disabled={viewOnly}
          onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
        />
      </label>
      {changed && dirty && (
        <p role="status">
          Stored details changed. Your draft is retained. Reload to compare before saving.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <Button type="submit" disabled={busy || !dirty || viewOnly || changed}>
        Save property details
      </Button>
      <Button
        type="button"
        variant="secondary"
        onClick={async () => {
          if (
            dirty &&
            !(await requestConfirm({
              title: "Discard unsaved property description changes?",
              body: "Current details reload.",
              tone: "discard",
            }))
          )
            return;
          const next = { name: h.name, notes: h.notes };
          setDraft(next);
          setBefore(next);
        }}
      >
        Reload details
      </Button>
    </form>
  );
}

function PropertyHistory({
  holding,
  records,
  finance,
}: {
  holding: Holding;
  records: import("@/lib/quire/types").LedgerLine[];
  finance: ReturnType<typeof readFinance>;
}) {
  const ruleIds = new Set(finance.rules.filter((r) => r.holdingId === holding.id).map((r) => r.id));
  const settlementIds = new Set(
    finance.downtime
      .filter((d) => d.status === "applied")
      .flatMap((d) => d.quote.lines.filter((l) => ruleIds.has(l.id)).map((l) => `${d.id}-${l.id}`)),
  );
  const unique = new Map(
    records
      .filter(
        (r) =>
          r.purseId === holding.purseId &&
          (r.purchase?.holding?.id === holding.id ||
            r.listingPurchase?.holding.id === holding.id ||
            settlementIds.has(r.id)),
      )
      .map((r) => [r.id, r]),
  );
  return (
    <details>
      <summary>Linked original property records · {unique.size}</summary>
      {[...unique.values()]
        .sort((a, b) => b.at - a.at)
        .map((r) => (
          <article key={r.id}>
            <p>
              {new Date(r.at).toLocaleString()} · {r.summary} · {formatCopper(r.copper)}
            </p>
            <small>Original record {r.id}</small>
          </article>
        ))}
      {!unique.size && (
        <p>
          No original transaction link is stored for this property. Full authorized history remains
          in financial reports; names are not used to invent a link.
        </p>
      )}
    </details>
  );
}

function PropertyFinancialReadout({
  holding,
  finance,
}: {
  holding: Holding;
  finance: ReturnType<typeof readFinance>;
}) {
  const rules = currentPropertyRules(holding, finance.rules);
  return (
    <section className="journal-entry" aria-label={`Financial plan for ${holding.name}`}>
      <h3>Current-owner financial plan</h3>
      {rules.map((rule) => (
        <p key={rule.id}>
          {rule.kind === "income" ? "Revenue" : "Upkeep"}: {formatCopper(rule.copper)} every{" "}
          {rule.periodDays} in-game days · {rule.active ? "Active" : "Paused"} · {rule.carryDays}{" "}
          days carried{rule.arrears ? ` · Unpaid ${formatCopper(rule.arrears)}` : ""}.
          {rule.active
            ? ` Next full period at campaign day ${nextFinancePeriod(finance.day, rule.periodDays, rule.carryDays, true)}, conditional on approved in-game days.`
            : " Pausing preserves carried days and unpaid amounts."}{" "}
          <AppLink href={`/features/finances#rule-${encodeURIComponent(rule.id)}`}>
            View original recurring rule
          </AppLink>
        </p>
      ))}
      {!rules.length && <p>No current-owner financial plan is recorded for this property.</p>}
      <p className="text-sm text-muted">
        Scheduled revenue is not available cash. The DM controls these agreements.
      </p>
    </section>
  );
}
