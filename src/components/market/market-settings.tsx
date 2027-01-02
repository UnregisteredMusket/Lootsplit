import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { AppLink } from "@/components/app-link";
import { BlackMarketToggle } from "@/components/black-market";
import { MarketLocationsPanel } from "@/components/market-locations";
import { PriceHarvest } from "@/components/price-harvest";
import { ShopComposer } from "@/components/shop-composer";
import { ShopListsPanel } from "@/components/shop-lists";
import { Button, Fold } from "@/components/ui";
import { requestConfirm } from "@/lib/quire/confirm-store";
import { everyShopLines, everyShopPlaces, schedulesTurnedOff } from "@/lib/quire/every-shop";
import { useEconomy } from "@/lib/quire/economy-context";
import { groupMarket, groupTravelling, partySplit } from "@/lib/quire/party-groups";
import { usePrefs } from "@/lib/quire/prefs";
import { locationPath, readMarketLocations, shopAvailableHere } from "@/lib/quire/shop-locations";
import { useSeatGroups } from "@/lib/quire/use-seat-groups";

/**
 * Market settings (DM): everything that configures the Market, moved off the Market page
 * (owner, 2026-12-11). The tools themselves are the ones the page had; only their place changed.
 */
export function MarketSettings({ book, onBack }: { book: string; onBack: () => void }) {
  const navigate = useNavigate();
  const { ready, shops, journal, createShop, updateShop, commandOutcome } = useEconomy();
  const { prefs } = usePrefs();
  const groups = useSeatGroups();
  const market = readMarketLocations(journal.market);
  const place = locationPath(market, market.currentLocationId).at(-1)?.name ?? "";
  const here = shops.filter((shop) =>
    groups.some((g) => shopAvailableHere(shop, groupMarket({ journal }, g), groupTravelling({ journal }, g))),
  );
  // The three actions reach every shop in `here`: the party's place, the places round it,
  // campaign-wide shops and, while the party is split, each group's place. So the heading, the
  // count and the confirmation say which shops and where, by name.
  const lines = everyShopLines(here, market);
  const places = everyShopPlaces(lines);
  const split = partySplit({ journal });
  const [busy, setBusy] = useState(false);

  async function everyShop(label: string, body: string, work: (shopId: string) => Promise<unknown>, closing?: boolean) {
    if (busy || !here.length) return;
    const off = closing === undefined ? [] : schedulesTurnedOff(lines, closing);
    const unchanged = (closed: boolean) => (closed ? "already closed" : "already open");
    if (
      !(await requestConfirm({
        title: `${label} ${here.length} ${here.length === 1 ? "shop" : "shops"}?`,
        body: (
          <>
            <p>{body}</p>
            <ul className="mt-1 ml-5 list-disc" data-testid="every-shop-list">
              {lines.map((line) => (
                <li key={line.id}>
                  {line.name} · {line.place}
                  {closing !== undefined && line.closed === closing
                    ? ` · ${unchanged(closing)}`
                    : off.some((o) => o.id === line.id)
                      ? " · its schedule will be disabled"
                      : ""}
                </li>
              ))}
            </ul>
          </>
        ),
        confirmLabel: label,
      }))
    )
      return;
    setBusy(true);
    let done = 0;
    try {
      for (const shop of here) {
        await work(shop.id);
        done++;
      }
      toast.success(`${label}: ${done} ${done === 1 ? "shop" : "shops"}.`);
    } catch (error) {
      toast.error(
        `${error instanceof Error ? error.message : "That could not be completed."} ${done} of ${here.length} shops were changed.`,
      );
    } finally {
      setBusy(false);
    }
  }
  const setClosed = (closed: boolean) =>
    everyShop(
      closed ? "Close" : "Open",
      "Manually changing availability disables a shop’s schedule.",
      async (id) => {
        const shop = shops.find((s) => s.id === id);
        if (shop && !!shop.closed !== closed) await updateShop({ ...shop, closed });
      },
      closed,
    );

  return (
    <>
      <header className="shop-header">
        <button type="button" className="shop-header-back tap-link" onClick={onBack}>
          <span aria-hidden="true">← </span>Market
        </button>
        <p className="eyebrow">Shops & trade</p>
        <h1 className="font-display text-3xl leading-tight tracking-tight sm:text-4xl">Market settings</h1>
      </header>

      <h2 className="market-section-title">
        Every shop {split ? "at each group's location" : place ? `in ${place}` : "at the party's location"}
      </h2>
      <p className="mt-1 text-sm text-muted" data-testid="every-shop-count">
        {here.length} {here.length === 1 ? "shop" : "shops"} at {split ? "each group's location" : "the party's location"}
        {places ? `: ${places}.` : "."}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button
          variant="secondary"
          disabled={busy || !here.length}
          onClick={() =>
            void everyShop(
              "Restock",
              "Manual restock adds 5 units to every finite stock line. Existing prices, custom stock, surplus and unlimited stock are preserved.",
              (shopId) => commandOutcome({ kind: "restock", shopId, quantity: 5 }),
            )
          }
        >
          Restock
        </Button>
        <Button variant="secondary" disabled={busy || !here.length} onClick={() => void setClosed(false)}>
          Open all
        </Button>
        <Button variant="secondary" disabled={busy || !here.length} onClick={() => void setClosed(true)}>
          Close all
        </Button>
      </div>

      <h2 className="market-section-title">Shops</h2>
      <Button
        className="mt-2"
        onClick={() => {
          void createShop({
            wealth: prefs.defaultWealth,
            sellRate: prefs.defaultSell,
            buyRate: prefs.defaultBuy,
            priceScale: prefs.defaultScale,
            ...(market.currentLocationId ? { locationId: market.currentLocationId } : {}),
          }).then((id) => navigate({ to: "/shop/$shopId", params: { shopId: id } }));
        }}
      >
        New shop
      </Button>
      <Fold title="Create a shop" hint="Type, wealth, and stock.">
        <ShopComposer />
      </Fold>
      {ready ? (
        <Fold title="Shop lists" hint="Named stock lists to swap into any shop." anchorId="shop-lists">
          <ShopListsPanel />
        </Fold>
      ) : null}
      <BlackMarketToggle />
      <PriceHarvest bookId={book} />

      <h2 className="market-section-title">Places</h2>
      {ready ? <MarketLocationsPanel /> : null}

      <h2 className="market-section-title">Also in Market</h2>
      <AppLink className="settings-link" href="/features/shops?from=%2Fmarket">
        Shop schedules →
      </AppLink>
      <AppLink className="settings-link" href="/features/economy?from=%2Fmarket">
        Trade Exchanges →
      </AppLink>
      <AppLink className="settings-link" href="/catalog">
        Catalog →
      </AppLink>

      <h2 className="market-section-title">Set elsewhere on the compass</h2>
      <AppLink className="settings-link" href="/features/financial">
        Inflation and market events · Treasury › Financial settings →
      </AppLink>
      <AppLink className="settings-link" href="/features/review">
        Review Inbox · Session › Inbox →
      </AppLink>
      <AppLink className="settings-link" href="/features/time">
        Session Time →
      </AppLink>
    </>
  );
}
