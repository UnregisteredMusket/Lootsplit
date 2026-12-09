import { canonicalJson } from "@/lib/quire/canonical-json";
import { SearchSelect } from "@/components/search-select";
import { useState } from "react";
import { toast } from "sonner";
import { useEconomy } from "@/lib/quire/economy-context";
import { useSeat } from "@/lib/quire/seat";
import { useDraftGuard } from "@/lib/quire/use-draft-guard";
import { mutationNotice } from "@/lib/quire/mutation-outcome";
import {
  locationLabel,
  locationPath,
  readMarketLocations,
  type MarketLocation,
  type MarketLocations,
} from "@/lib/quire/shop-locations";
import type { Shop } from "@/lib/quire/types";
import { Button, Fold, Select, TextInput } from "./ui";
import { MarketImageUpload } from "./market-image-upload";
import { MarketNameImport } from "./market-name-import";
import { requestConfirm } from "@/lib/quire/confirm-store";
import { settlementKind } from "@/lib/quire/settlements";
import { SettlementLadderForm, SettlementLimitsForm, SettlementProfileEditor, SettlementTierText } from "./settlement-tiers";

export function LocationOptions({ market }: { market: MarketLocations }) {
  const byId = new Map(market.locations.map((l) => [l.id, l]));
  const choices = market.locations.map((l) => {
    const names: string[] = [],
      seen = new Set<string>();
    let current: MarketLocation | undefined = l;
    while (current && !seen.has(current.id)) {
      names.unshift(current.name);
      seen.add(current.id);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    return { id: l.id, label: names.join(" / "), kind: l.kind };
  });
  return choices
    .sort((a, b) => a.label.localeCompare(b.label))
    .map((location) => (
      <option key={location.id} value={location.id}>
        {location.label} · {location.kind}
      </option>
    ));
}

export function MarketLocationsPanel() {
  const { journal, commandOutcome, shops } = useEconomy(),
    seat = useSeat();
  const market = readMarketLocations(journal.market);
  const path = locationPath(market, market.currentLocationId);
  const [editing, setEditing] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const selected = market.locations.find((location) => location.id === editing);
  return (
    <section id="market-locations" aria-label="Market locations" className="mt-5 space-y-3">
      <div className="rounded-lg border border-border bg-subtle p-4">
        {seat.role === "dm" ? (
          <label className="block text-sm font-medium">
            Party location
            <SearchSelect
              className="mt-1"
              aria-label="Party location"
              value={market.currentLocationId ?? ""}
              disabled={busy}
              onValueChange={async (selectedValue) => {
                const locationId = selectedValue || null;
                setBusy(true);
                setError("");
                try {
                  const result = await commandOutcome({
                    kind: "party-location",
                    beforePosition: canonicalJson(journal.world?.partyPosition ?? null),
                    before: market.currentLocationId,
                    locationId,
                  });
                  toast.success(mutationNotice(result, "Party location saved."));
                } catch (failure) {
                  setError(
                    failure instanceof Error ? failure.message : "The party could not move.",
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              <option value="">All campaign shops · no location set</option>
              {LocationOptions({ market: market })}
            </SearchSelect>
          </label>
        ) : (
          <p className="font-medium">
            Party location:{" "}
            {market.currentLocationId
              ? locationLabel(market, market.currentLocationId)
              : "All campaign shops"}
          </p>
        )}
        <p className="mt-2 text-sm text-muted">
          {market.currentLocationId
            ? "Shops in this location and its parent locations are available, along with campaignwide shops."
            : "All shops are available until the Dungeon Master sets a location."}
        </p>
        {error ? (
          <p role="alert" className="mt-2 text-sm text-danger">
            {error}
          </p>
        ) : null}
      </div>
      {path.length ? (
        <div className="grid gap-3 sm:grid-cols-3">
          {path.map((location) => (
            <article
              key={location.id}
              className="overflow-hidden rounded-lg border border-border bg-subtle"
            >
              {location.image ? (
                <img
                  src={location.image}
                  alt={location.name}
                  className="aspect-[4/3] w-full object-cover"
                />
              ) : null}
              <div className="p-3">
                <p className="text-sm capitalize text-muted">
                  {location.kind}
                  {location.graveyard ? " · graveyard" : ""}
                </p>
                <h2 className="font-display text-xl">{location.name}</h2>
                {settlementKind(location) ? <SettlementTierText locationId={location.id} /> : null}
                {location.description ? (
                  <p className="mt-1 whitespace-pre-wrap text-sm">{location.description}</p>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      ) : null}
      {seat.role === "dm" ? (
        <Fold
          title="Manage regions, cities, towns and areas"
          hint={`${market.locations.length} locations · images and descriptions are player facing`}
          actions={<MarketNameImport market={market} shops={shops} disabled={!!editing} />}
        >
          <div className="space-y-3">
            <label className="block text-sm">
              Edit location
              <SearchSelect
                aria-label="Edit location"
                value={editing ?? ""}
                disabled={!!editing}
                onValueChange={(selectedValue) => setEditing(selectedValue || null)}
              >
                <option value="">Choose a location</option>
                {LocationOptions({ market: market })}
              </SearchSelect>
            </label>
            <Button variant="secondary" disabled={!!editing} onClick={() => setEditing("new")}>
              Create location
            </Button>
            {editing ? (
              <LocationEditor
                key={editing}
                location={selected}
                market={market}
                shops={shops}
                onClose={() => setEditing(null)}
              />
            ) : null}
            {/* Settlement tiers: a saved city's or town's size, saved by its own command. */}
            {selected && settlementKind(selected) ? (
              <SettlementProfileEditor key={`settlement-${selected.id}`} location={selected} />
            ) : null}
            <SettlementLadderForm />
            <SettlementLimitsForm />
          </div>
        </Fold>
      ) : null}
    </section>
  );
}

function LocationEditor({
  location,
  market,
  shops,
  onClose,
}: {
  location?: MarketLocation;
  market: MarketLocations;
  shops: Shop[];
  onClose: () => void;
}) {
  const { commandOutcome } = useEconomy();
  const [original] = useState(location ?? null);
  const [kind, setKind] = useState<MarketLocation["kind"]>(location?.kind ?? "region");
  const [parentId, setParentId] = useState(location?.parentId ?? ""),
    [name, setName] = useState(location?.name ?? "");
  const [description, setDescription] = useState(location?.description ?? ""),
    [image, setImage] = useState(location?.image),
    [graveyard, setGraveyard] = useState(location?.graveyard === true);
  const [busy, setBusy] = useState(false),
    [imageBusy, setImageBusy] = useState(false),
    [error, setError] = useState("");
  const draft = {
    id: location?.id ?? "new",
    kind,
    parentId: kind === "region" ? null : parentId || null,
    name,
    description,
    ...(image ? { image } : {}),
    ...(graveyard ? { graveyard: true as const } : {}),
  };
  useDraftGuard(
    !busy &&
      (imageBusy ||
        JSON.stringify(draft) !==
          JSON.stringify(
            original ?? { id: "new", kind: "region", parentId: null, name: "", description: "" },
          )),
    "location configuration",
  );
  // A room goes inside any place or room except itself and the rooms inside it.
  const inside = (candidate: MarketLocation) => {
    for (let at: MarketLocation | undefined = candidate, n = 0; at && n < 64; n++) {
      if (location && at.id === location.id) return true;
      at = at.parentId ? market.locations.find((l) => l.id === at!.parentId) : undefined;
    }
    return false;
  };
  const parents = market.locations.filter((candidate) =>
    kind === "room"
      ? !inside(candidate)
      : kind === "area"
        ? candidate.kind === "city" || candidate.kind === "town"
        : candidate.kind === "region",
  );
  const parentLabel = kind === "room" ? "Inside" : kind === "area" ? "City or town" : "Region";
  const used =
    !!location &&
    (market.currentLocationId === location.id ||
      market.locations.some((child) => child.parentId === location.id) ||
      shops.some((shop) => shop.locationId === location.id));
  async function save(remove = false) {
    setBusy(true);
    setError("");
    try {
      const locationId = location?.id ?? crypto.randomUUID();
      const result = await commandOutcome({
        kind: "market-location",
        locationId,
        before: original,
        after: remove ? null : { ...draft, id: locationId },
      });
      toast.success(mutationNotice(result, remove ? "Location removed." : "Location saved."));
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The location could not be saved.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      aria-label="Location configuration"
      className="space-y-3 rounded-sm border border-border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <label className="block text-sm">
        Location type
        <Select
          aria-label="Location type"
          value={kind}
          disabled={busy}
          onChange={(event) => {
            setKind(event.target.value as typeof kind);
            setParentId("");
          }}
        >
          <option value="region">Region</option>
          <option value="city">City</option>
          <option value="town">Town</option>
          <option value="area">Area</option>
          <option value="room">Room (inside any place or room)</option>
        </Select>
      </label>
      {kind !== "region" ? (
        <label className="block text-sm">
          {parentLabel}
          <SearchSelect
            aria-label="Parent location"
            value={parentId}
            disabled={busy}
            onValueChange={(selectedValue) => setParentId(selectedValue)}
          >
            <option value="">{kind === "room" ? "Choose the place it is inside" : `Choose a ${kind === "area" ? "city or town" : "region"}`}</option>
            {parents.map((parent) => (
              <option key={parent.id} value={parent.id}>
                {locationLabel(market, parent.id)}
              </option>
            ))}
          </SearchSelect>
          {!parents.length ? (
            <span className="mt-1 block text-muted">Create the parent location first.</span>
          ) : null}
        </label>
      ) : null}
      <label className="block text-sm">
        Location name
        <TextInput
          aria-label="Location name"
          value={name}
          maxLength={160}
          disabled={busy}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label className="block text-sm">
        Player description
        <textarea
          aria-label="Location description"
          className="ledger-search mt-1 min-h-24 w-full"
          value={description}
          maxLength={4000}
          disabled={busy}
          onChange={(event) => setDescription(event.target.value)}
        />
      </label>
      <label className="block text-sm">
        <input
          type="checkbox"
          checked={graveyard}
          disabled={busy}
          onChange={(event) => setGraveyard(event.target.checked)}
        />{" "}
        Graveyard
        <span className="mt-1 block text-muted">
          Deceased NPCs can rest here. Place it on a map like any location, or keep it only in the
          list to sort the dead.
        </span>
      </label>
      <MarketImageUpload
        label="Location image"
        disabled={busy}
        value={image}
        onChange={setImage}
        onBusyChange={setImageBusy}
      />
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          disabled={busy || imageBusy || !name.trim() || (kind !== "region" && !parentId)}
        >
          Save location
        </Button>
        <Button variant="secondary" disabled={busy || imageBusy} onClick={onClose}>
          Cancel
        </Button>
        {location ? (
          <Button
            variant="danger"
            disabled={busy || imageBusy || used}
            onClick={async () => {
              if (
                await requestConfirm({
                  title: `Remove ${location.name}?`,
                  tone: "danger",
                  confirmLabel: "Remove location",
                })
              )
                void save(true);
            }}
          >
            Remove location
          </Button>
        ) : null}
      </div>
      {used ? (
        <p className="text-sm text-muted">
          Move assigned shops, child locations and the party before removing this location.
        </p>
      ) : null}
    </form>
  );
}
