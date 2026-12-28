import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronRight, MapPin, Search, Settings, Star } from "lucide-react";
import { AppLink } from "@/components/app-link";
import { BlackMarketToggle } from "@/components/black-market";
import { BlacksmithOrders } from "@/components/blacksmith-services";
import { RecordedChange } from "@/components/campaign-journal";
import { Disclosure } from "@/components/disclosure";
import { FantasyIcon } from "@/components/fantasy-icon";
import { FeatureHeader } from "@/components/feature-header";
import { LedgerArt } from "@/components/ledger-art";
import { MarketBoard } from "@/components/market-board";
import { MarketEventsList } from "@/components/market-events";
import { TradeExchangeSection } from "@/components/market-exchange-section";
import { LocationOptions, MarketLocationsPanel } from "@/components/market-locations";
import { SearchSelect } from "@/components/search-select";
import { ServiceOrders } from "@/components/service-providers";
import { Pills } from "@/components/shop/stock-list";
import { EmptyState } from "@/components/terminal";
import { Button, Segmented } from "@/components/ui";
import { purchaseUndoable } from "@/lib/quire/action-receipt";
import { activeCampaignId } from "@/lib/quire/campaign-context";
import { useEconomy } from "@/lib/quire/economy-context";
import { CATEGORIES } from "@/lib/quire/labels";
import { campaignDay } from "@/lib/quire/market-events";
import { blackMarketPremium, markupDisplay, shopMarkupNote } from "@/lib/quire/market-markup";
import {
  itemHits,
  priceIndexSeries,
  priceIndexWindow,
  shopSummary,
  sortShops,
  type PricePoint,
  type ShopSort,
} from "@/lib/quire/market-view";
import { formatCopper, toCopper } from "@/lib/quire/money";
import { groupMarket, groupTravelling } from "@/lib/quire/party-groups";
import { reviewItems, reviewTotal } from "@/lib/quire/review-inbox";
import { pressureFor } from "@/lib/quire/scale";
import { useSeat } from "@/lib/quire/seat";
import { pinnedShops, togglePinnedShop } from "@/lib/quire/shop-counter-memory";
import { locationLabel, locationPath, readMarketLocations, shopAvailableHere } from "@/lib/quire/shop-locations";
import type { Shop, ShopCategory } from "@/lib/quire/types";
import { useSeatGroups } from "@/lib/quire/use-seat-groups";
import { shopVisible } from "@/lib/quire/world";

const DAY = 86_400_000;
const labelKind = (category: ShopCategory) => CATEGORIES.find((item) => item.value === category)?.label ?? "Mixed";

/**
 * The Market as an information page (owner, 2026-12-11): what prices are doing, the shops, the
 * trade exchange, listings and what happened lately. Everything the DM configures is on Market
 * settings, opened from the gear.
 */
export function MarketHome({ onSettings }: { onSettings: () => void }) {
  const economy = useEconomy();
  const { ready, shops, stock, realm, journal, purses } = economy;
  const market = readMarketLocations(journal.market);
  const seat = useSeat();
  const dm = seat.role === "dm";
  const groups = useSeatGroups();
  const [location, setLocation] = useState<string | null>(null);
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  const [state, setState] = useState<"all" | "open" | "empty" | "sold-out" | "purse">("all");
  const [sort, setSort] = useState<ShopSort>("name");
  const [tools, setTools] = useState(false);
  const [pinned, setPinned] = useState(() => pinnedShops(activeCampaignId()));
  const shown = useMemo(
    () => (dm ? shops : shops.filter((shop) => seat.shopIds.includes(shop.id) && shopVisible(shop, { journal }, groups))),
    [dm, shops, seat, journal, groups],
  );
  const here = (shop: Shop) =>
    groups.some((g) => shopAvailableHere(shop, groupMarket({ journal }, g), groupTravelling({ journal }, g)));
  // At the party's location when a shop is there; every location otherwise. A choice overrides it.
  const where = location ?? (shown.some(here) ? "party" : "");
  const needle = query.trim().toLowerCase();
  const summaries = useMemo(() => new Map(shown.map((shop) => [shop.id, shopSummary(shop, stock)])), [shown, stock]);
  const filtered = sortShops(
    shown.filter((shop) => {
      if (where === "campaignwide" && shop.locationId) return false;
      if (where.startsWith("location:") && shop.locationId !== where.slice(9)) return false;
      if (where.startsWith("place:") && shop.place !== where.slice(6)) return false;
      if (where === "party" && !here(shop)) return false;
      if (category && shop.category !== category) return false;
      if (state === "open" && shop.closed) return false;
      if (state === "empty" && !shop.closed) return false;
      if (state === "sold-out" && !summaries.get(shop.id)?.soldOut) return false;
      if (state === "purse" && !summaries.get(shop.id)?.purseLow) return false;
      if (!needle) return true;
      const names = stock.filter((line) => line.shopId === shop.id).map((line) => line.name.toLowerCase());
      return [shop.name, shop.keeper, shop.place, locationLabel(market, shop.locationId), shop.category, ...names]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    }),
    stock,
    sort,
    pinned,
  );
  const hits = itemHits(shown, stock, query);
  const conditions = useMemo(
    () =>
      CATEGORIES.map((item) => ({ label: item.label, percent: Math.round((pressureFor(item.value, realm) - 1) * 100) })).filter(
        (row) => row.percent !== 0,
      ),
    [realm],
  );
  const place = locationPath(market, market.currentLocationId).at(-1)?.name ?? "";
  const soldOut = [...summaries.values()].filter((s) => s.soldOut).length;
  const purseLow = [...summaries.values()].filter((s) => s.purseLow).length;
  const pending = dm ? reviewTotal(reviewItems({ purses, holdings: economy.holdings, journal, loans: economy.loans })) : 0;
  const mine = dm
    ? purses.filter((p) => (p.kind === "party" || p.kind === "character") && !p.nonParty)
    : purses.filter((p) => seat.purseIds.includes(p.id));
  const funds = (
    <ul className="mt-2">
      {mine.map((purse) => (
        <li key={purse.id} className="flex items-baseline justify-between gap-3 border-b border-border/70 py-2">
          <span className="min-w-0 truncate">{dm ? purse.name : `Available · ${purse.name}`}</span>
          <span className="shrink-0 font-semibold tabular-nums">{formatCopper(toCopper(purse.coins))}</span>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <FeatureHeader
        eyebrow="Shops & trade"
        title="Market"
        subtitle={[place, `day ${campaignDay(journal)}`].filter(Boolean).join(" · ")}
        primary={
          dm ? (
            <button
              type="button"
              className="inline-flex size-11 items-center justify-center rounded-md border border-border bg-subtle"
              aria-label="Market settings"
              onClick={onSettings}
            >
              <Settings className="size-5" aria-hidden="true" />
            </button>
          ) : null
        }
      />
      {dm ? (
        <div className="shop-totals mt-3" role="group" aria-label="Shops that need attention">
          <Tile value={soldOut} label="sold out" pressed={state === "sold-out"} onClick={() => setState(state === "sold-out" ? "all" : "sold-out")} />
          <Tile value={purseLow} label="purse nearly empty" pressed={state === "purse"} onClick={() => setState(state === "purse" ? "all" : "purse")} />
          <AppLink className="shop-total" href="/features/review">
            <span className="min-w-0 text-sm text-muted">requests pending</span>
            <span className="font-display text-lg tabular-nums">{pending}</span>
          </AppLink>
        </div>
      ) : mine.length ? (
        <section aria-label="Available">{funds}</section>
      ) : null}
      {ready ? <PriceIndex /> : null}
      {dm && mine.length ? (
        <section aria-labelledby="market-funds-title">
          <h2 className="market-section-title" id="market-funds-title">
            Party funds
          </h2>
          {funds}
        </section>
      ) : null}
      {conditions.length > 0 ? (
        <section className="mt-5">
          <h2 className="text-sm font-medium text-muted">Market conditions</h2>
          <ul className="mt-2">
            {conditions.map((row) => (
              <li key={row.label} className="flex items-baseline justify-between border-b border-border/70 py-2 text-sm">
                <span>{row.label}</span>
                <span className={row.percent > 0 ? "text-negative" : "text-positive"}>
                  {row.percent > 0 ? "▲" : "▼"} {Math.abs(row.percent)}%
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {ready ? <MarketEventsList /> : null}

      <h2 className="market-section-title" id="shops-here">
        {where === "party" ? "Shops here" : "Shops"}
      </h2>
      <label className="relative mt-3 block">
        <Search className="absolute left-4 top-3.5 size-5 text-faint" aria-hidden="true" />
        <span className="sr-only">Search the market</span>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search items or shops"
          className="min-h-11 w-full rounded-xl border border-lead/30 bg-elevated pl-12 pr-3 text-base text-fg outline-none placeholder:text-faint"
        />
      </label>
      <div className="mt-3 flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <Segmented
            label="Shops shown"
            value={where === "party" ? "party" : where === "" ? "" : "other"}
            onChange={(next) => next !== "other" && setLocation(next)}
            options={[
              { value: "party", label: "At the party's location" },
              { value: "", label: "All locations" },
            ]}
          />
        </div>
        <Button variant="secondary" aria-expanded={tools} onClick={() => setTools(!tools)}>
          Sort
        </Button>
      </div>
      {tools ? (
        <div className="mt-2 rounded-lg border border-border bg-subtle p-3">
          <p className="text-sm text-muted">Market location</p>
          <SearchSelect aria-label="Market location" className="ledger-search mt-1" value={where} onValueChange={setLocation}>
            <option value="">All locations</option>
            <option value="party">At the party's location</option>
            {dm && <option value="campaignwide">Campaignwide shops</option>}
            {dm &&
              LocationOptions({ market }).map((option) => (
                <option key={option.key} value={`location:${option.props.value}`}>
                  {option.props.children}
                </option>
              ))}
            {[...new Set(shown.map((x) => x.place).filter(Boolean))].map((x) => (
              <option key={`place:${x}`} value={`place:${x}`}>
                {x} (shop's place)
              </option>
            ))}
          </SearchSelect>
          <p className="mt-3 text-sm text-muted">Sort</p>
          <Pills
            label="Sort"
            value={sort}
            onChange={setSort}
            options={[
              ["name", "Name"],
              ["cheapest", "Cheapest"],
              ["stock", "Most stock"],
            ]}
          />
          <p className="mt-3 text-sm text-muted">Shop category</p>
          <Pills
            label="Shop category"
            value={category}
            onChange={setCategory}
            options={[["", "All categories"], ...[...new Set(shown.map((x) => x.category))].map((x) => [x as string, labelKind(x)] as const)]}
          />
          {dm ? (
            <Pills
              label="Shop status"
              value={state}
              onChange={setState}
              options={[
                ["all", "All"],
                ["open", "Open"],
                ["empty", "Closed"],
                ["sold-out", "Sold out"],
                ["purse", "Purse nearly empty"],
              ]}
            />
          ) : null}
        </div>
      ) : null}
      {!ready ? <p className="mt-6 text-muted">Opening the market…</p> : null}
      {hits.length ? (
        <section aria-label="Items">
          <ul className="mt-3 divide-y divide-border border-y border-border">
            {hits.map((hit, index) => (
              <li key={hit.line.id}>
                <Link
                  to="/shop/$shopId"
                  params={{ shopId: hit.shop.id }}
                  className="flex items-center gap-3 py-3"
                  style={hit.line.quantity === 0 ? { opacity: 0.6 } : undefined}
                >
                  <FantasyIcon entry={hit.line} size={32} className="shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{hit.line.name}</span>
                    <span className="block truncate text-sm text-muted">
                      {hit.shop.name}
                      {hit.shop.place ? ` · ${hit.shop.place}` : ""}
                      {hit.line.quantity === 0 ? " · Sold out" : hit.shop.closed ? " · Closed" : ""}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-semibold">{formatCopper(hit.asking)}</span>
                    {index === 0 && hits.length > 1 && hit.line.quantity !== 0 ? (
                      <span className="block text-sm text-positive">Cheapest</span>
                    ) : null}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {ready && filtered.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            title={shown.length === 0 ? (dm ? "No shops are open" : "No open shops here") : "Nothing matches"}
            body={
              shown.length === 0
                ? dm
                  ? "Name your shop, choose its location and set a buying rate in Market settings. Add your own stock or generate a starting list."
                  : "There are no open shops you can use here. Check your party’s location or ask the DM when the market opens."
                : where === "party"
                  ? "No shop here matches. Try All locations."
                  : "Try another name."
            }
          />
        </div>
      ) : null}
      <ul className="market-grid mt-3 divide-y divide-border border-y border-border" aria-labelledby="shops-here">
        {filtered.map((shop) => {
          const summary = summaries.get(shop.id)!;
          const isPinned = pinned.includes(shop.id);
          return (
            <li key={shop.id} className="shop-tile-row flex items-center gap-1">
              <Link to="/shop/$shopId" params={{ shopId: shop.id }} className="market-shop-row flex min-w-0 flex-1 items-center gap-3 py-3">
                <LedgerArt kind="shop" src={shop.image} />
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-xl leading-tight">{shop.name}</span>
                  <span className="block text-sm text-muted">
                    {shop.blackMarket
                      ? `Black market (${shopMarkupNote(blackMarketPremium(shop), markupDisplay(journal), dm)}) · `
                      : ""}
                    {shop.closed ? "Closed" : "Open"} · {labelKind(shop.category)} · {summary.lines} stock lines
                    {dm && summary.soldOut ? ` · ${summary.soldOut} sold out` : ""}
                    {dm && summary.purseLow ? " · purse nearly empty" : ""}
                  </span>
                  {shop.place || shop.locationId ? (
                    <span className="mt-1 flex items-center gap-1 text-sm text-faint">
                      <MapPin className="size-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {[shop.place, shop.locationId ? locationLabel(market, shop.locationId) : ""].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                  ) : null}
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-semibold tabular-nums">{Math.round(shop.sellRate * 100)}%</span>
                  <span className="block text-sm text-muted">
                    {shop.sellRate > 1.15 ? "High prices" : shop.sellRate < 0.9 ? "Low prices" : "Fair prices"}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-lead" aria-hidden="true" />
              </Link>
              <button
                type="button"
                className="inline-flex size-11 shrink-0 items-center justify-center"
                aria-pressed={isPinned}
                aria-label={isPinned ? `Unpin ${shop.name}` : `Pin ${shop.name}`}
                onClick={() => setPinned(togglePinnedShop(activeCampaignId(), shop.id))}
              >
                <Star className={isPinned ? "size-5 fill-current text-lead" : "size-5 text-faint"} aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      {ready ? <TradeExchangeSection /> : null}
      <MarketBoard plain />
      {ready && <BlacksmithOrders />}
      {ready && <ServiceOrders />}
      {ready ? <RecentActivity shopIds={shown.map((shop) => shop.id)} /> : null}
      {!dm && ready ? <MarketLocationsPanel /> : null}
      {!dm ? <BlackMarketToggle /> : null}
    </>
  );
}

function Tile({ value, label, pressed, onClick }: { value: number; label: string; pressed: boolean; onClick: () => void }) {
  return (
    <button type="button" className="shop-total text-left" aria-pressed={pressed} style={pressed ? { borderColor: "var(--color-lead)" } : undefined} onClick={onClick}>
      <span className="min-w-0 text-sm text-muted">{label}</span>
      <span className="font-display text-lg tabular-nums">{value}</span>
    </button>
  );
}

/** Inflation as a percent of list price, drawn from the recorded changes; the changes listed below. */
function PriceIndex() {
  const { journal, realm } = useEconomy();
  const dm = useSeat().role === "dm";
  const [range, setRange] = useState<"7" | "30" | "all">("30");
  const [now] = useState(() => Date.now());
  // DM-only log lines (secret market events) never reach a player seat's list or chart.
  const visible = useMemo(() => journal.events.filter((x) => dm || !x.dmOnly), [journal.events, dm]);
  const all = useMemo(() => priceIndexSeries(visible, realm.inflation, now), [visible, realm.inflation, now]);
  const points = range === "all" ? all : priceIndexWindow(all, now - Number(range) * DAY);
  const percent = Math.round(realm.inflation * 100);
  const line = percent - 100;
  const changes = visible.filter((x) => x.kind === "prices");
  return (
    <section className="mt-5" aria-labelledby="price-history-title">
      <h2 className="text-sm font-medium text-muted" id="price-history-title">
        Price-change history
      </h2>
      <p className="font-display text-4xl leading-tight tabular-nums">{percent}%</p>
      <p className={line > 0 ? "text-sm text-negative" : line < 0 ? "text-sm text-positive" : "text-sm text-muted"}>
        {line !== 0 ? `Prices ${line > 0 ? "+" : ""}${line}% from inflation` : "No inflation"}
      </p>
      <PriceChart points={points} from={range === "all" ? (points[0]?.at ?? now) : now - Number(range) * DAY} to={now} />
      <div className="mt-2 max-w-xl">
        <Segmented
          label="Price-change history range"
          value={range}
          onChange={setRange}
          options={[
            { value: "7", label: "7 days" },
            { value: "30", label: "30 days" },
            { value: "all", label: "All" },
          ]}
        />
      </div>
      <p className="mt-2 text-sm text-muted">Recorded changes only; earlier prices are not reconstructed.</p>
      {changes.length ? (
        <Disclosure variant="inline" summary={`Recorded changes · ${changes.length}`}>
          {changes
            .slice()
            .reverse()
            .map((x, i) => (
              <div className="journal-entry" key={`${x.id}-${i}`}>
                <p>{x.summary}</p>
                {dm && x.change ? <RecordedChange change={x.change} /> : null}
                <small>{new Date(x.at).toLocaleString()}</small>
              </div>
            ))}
        </Disclosure>
      ) : null}
    </section>
  );
}

function PriceChart({ points, from, to }: { points: PricePoint[]; from: number; to: number }) {
  const W = 340,
    H = 96,
    pad = 6;
  const values = points.map((p) => p.percent);
  const low = Math.min(100, ...values) - 2,
    high = Math.max(100, ...values) + 2;
  const span = Math.max(1, to - from);
  const x = (at: number) => pad + ((Math.min(Math.max(at, from), to) - from) / span) * (W - pad * 2);
  const y = (percent: number) => pad + (1 - (percent - low) / (high - low)) * (H - pad * 2);
  // A step line: a level holds until the next recorded change.
  let path = "";
  points.forEach((p, i) => {
    if (i === 0) path = `M ${pad} ${y(p.percent).toFixed(1)} L ${x(p.at).toFixed(1)} ${y(p.percent).toFixed(1)}`;
    else path += ` L ${x(p.at).toFixed(1)} ${y(points[i - 1]!.percent).toFixed(1)} L ${x(p.at).toFixed(1)} ${y(p.percent).toFixed(1)}`;
  });
  const last = points[points.length - 1];
  const marks = points.slice(1, -1).filter((p, i) => p.percent !== points[i]!.percent);
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="mt-2 w-full max-w-xl"
      role="img"
      aria-label={`Inflation from ${Math.min(...values)}% to ${Math.max(...values)}% of list price; now ${last?.percent ?? 100}%.`}
    >
      <line x1={pad} x2={W - pad} y1={y(100)} y2={y(100)} stroke="var(--color-border)" strokeDasharray="3 4" />
      <path d={path} fill="none" stroke="var(--color-lead)" strokeWidth="2" strokeLinejoin="round" />
      {marks.map((p, i) => (
        <circle key={i} cx={x(p.at)} cy={y(p.percent)} r="3.5" fill="var(--color-bg)" stroke="var(--color-lead)" strokeWidth="2" />
      ))}
      {last ? <circle cx={x(last.at)} cy={y(last.percent)} r="3.5" fill="var(--color-lead)" /> : null}
    </svg>
  );
}

/** The latest shop trades this seat may read: the DM's with Undo, a player's for their own accounts. */
function RecentActivity({ shopIds }: { shopIds: string[] }) {
  const { ledger, purses, shops, undoPurchase } = useEconomy();
  const seat = useSeat();
  const dm = seat.role === "dm";
  const lines = ledger
    .filter(
      (l) =>
        l.shopId &&
        shopIds.includes(l.shopId) &&
        !l.reversalOf &&
        (dm || seat.purseIds.includes(l.purseId)) &&
        !ledger.some((v) => v.reversalOf === l.id),
    )
    .sort((a, b) => b.at - a.at)
    .slice(0, 5);
  return (
    <section aria-labelledby="market-activity-title">
      <h2 className="market-section-title" id="market-activity-title">
        Recent activity
      </h2>
      {!lines.length ? <p className="mt-2 text-sm text-muted">No activity yet.</p> : null}
      <ul className="mt-2 divide-y divide-border border-y border-border">
        {lines.map((line) => (
          <li key={line.id} className="flex items-center gap-3 py-3">
            <span className="min-w-0 flex-1">
              <span className="block">{line.summary}</span>
              <span className="block truncate text-sm text-muted">
                {purses.find((p) => p.id === line.purseId)?.name ?? "Account"} · {new Date(line.at).toLocaleDateString()}
              </span>
            </span>
            <span className={`shrink-0 font-semibold ${line.copper < 0 ? "text-negative" : "text-positive"}`}>
              {line.copper < 0 ? "−" : "+"}
              {formatCopper(Math.abs(line.copper))}
            </span>
            {dm && purchaseUndoable(ledger, line.id, "dm") ? (
              <Button variant="secondary" className="shrink-0" onClick={() => void undoPurchase(line.id)}>
                Undo
              </Button>
            ) : !dm && line.purchase && shops.some((s) => s.id === line.shopId) ? (
              <Link to="/shop/$shopId" params={{ shopId: line.shopId! }} className="tap-link shrink-0 text-sm">
                Buy again
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
      <AppLink className="settings-link mt-2" href={dm ? "/features/reports" : "/features/finances"}>
        Activity →
      </AppLink>
    </section>
  );
}
