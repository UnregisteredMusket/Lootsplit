import { MapRecordStrip } from "./map-record-strip";
import { BlacksmithServices } from "@/components/blacksmith-services";
import { ShopServices } from "@/components/service-providers";
import { ShopEditor } from "@/components/shop-editor";
import { ShopStockLists } from "@/components/shop-lists";
import { ShopCounter } from "@/components/shop/counter";
import { DmInventory, ShopActivity } from "@/components/shop/dm";
import { RestockDialog } from "@/components/shop/restock";
import { Button, Confirm, Segmented } from "@/components/ui";
import "./shop-counter.css";
import { requestConfirm } from "@/lib/quire/confirm-store";
import { copyName, shelfCopy, shopSettingsCopy } from "@/lib/quire/duplicate";
import { useEconomy } from "@/lib/quire/economy-context";
import { blackMarketPremium, markupDisplay, shopMarkupNote } from "@/lib/quire/market-markup";
import { hasMerchantPurse, offListPercent, revealPurse } from "@/lib/quire/merchant";
import { formatCopper } from "@/lib/quire/money";
import { useShowDollars } from "@/lib/quire/prefs";
import type { SettlementSaleLimit } from "@/lib/quire/price-breakdown";
import { useSeat } from "@/lib/quire/seat";
import { settlementSaleLimit } from "@/lib/quire/settlements";
import { readMarketLocations, locationLabel } from "@/lib/quire/shop-locations";
import { downloadShopPdf } from "@/lib/quire/shop-pdf";
import type { Shop } from "@/lib/quire/types";
import { useSeatGroups } from "@/lib/quire/use-seat-groups";
import { shopVisible } from "@/lib/quire/world";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { Settings } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

type DmTab = "inventory" | "activity" | "services";

/**
 * A shop. Players get the counter (Buy, Sell, Services). The DM gets a management view: Shop
 * inventory (edit the stock), Activity (the shop's trades, with Undo) and Services; buying and
 * selling for a character sits behind Counter, which is off by default (owner, 2026-12-12).
 * Everything that configures the shop is on Shop settings, opened from the gear.
 */
export function ShopContent({
  shopId,
  onRemoved,
  mapStrip = true,
  sellHoldingId,
}: {
  shopId: string;
  /** Opens the counter's Sell tab with this holding chosen. */
  sellHoldingId?: string;
  onRemoved?: () => void;
  /** False inside the map's place card, which is already on the map. */
  mapStrip?: boolean;
}) {
  const navigate = useNavigate();
  const economy = useEconomy();
  const showDollars = useShowDollars();
  const seat = useSeat();
  const groups = useSeatGroups();
  const shop = economy.shops.find((item) => item.id === shopId);
  const lines = economy.stock.filter((line) => line.shopId === shopId);
  const [view, setView] = useState<"shop" | "settings">("shop");
  // Links elsewhere open a tab by anchor: `#sell` (a fence's "Services · Fence") and `#services`.
  const hash = useRouterState({ select: (s) => s.location.hash });
  const [counter, setCounter] = useState(!!sellHoldingId || hash === "sell");
  const [tab, setTab] = useState<DmTab>(hash === "services" ? "services" : "inventory");
  const [editDirty, setEditDirty] = useState(false);
  const [restocking, setRestocking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [duplicating, setDuplicating] = useState(false);

  if (!economy.ready) return <p className="text-muted">Opening the shop…</p>;
  if (!shop) {
    return (
      <>
        <h1 className="font-display text-4xl tracking-tight">Missing shop</h1>
        <Link to="/market" search={{ book: "" }} className="mt-4 inline-flex min-h-11 items-center text-sm">
          Back to the market
        </Link>
      </>
    );
  }
  if (
    seat.role === "player" &&
    (!seat.shopIds.includes(shop.id) || !shopVisible(shop, { journal: economy.journal }, groups))
  ) {
    return (
      <>
        <h1 className="font-display text-4xl tracking-tight">Shop not included</h1>
        <p className="mt-2 text-sm text-muted">This shop is not available at the party's current location.</p>
      </>
    );
  }

  const dm = seat.role === "dm";
  const region = shop.locationId ? locationLabel(readMarketLocations(economy.journal.market), shop.locationId) : "";
  /** Duplicate (design Q9): a new shop with the same settings and stock, via the shop composer's
   * create path; trade-exchange links and the restock schedule stay with the original. */
  async function duplicate() {
    if (!shop || duplicating) return;
    setDuplicating(true);
    try {
      const name = copyName(shop.name);
      const result = await economy.openShelfOutcome({
        ...(shop.locationId ? { locationId: shop.locationId } : {}),
        ...(shop.image ? { image: shop.image } : {}),
        name,
        keeper: shop.keeper,
        place: shop.place,
        notes: shop.notes,
        sellRate: shop.sellRate,
        buyRate: shop.buyRate,
        wealth: shop.wealth,
        category: shop.category,
        priceScale: shop.priceScale,
        lines: shelfCopy(lines),
      });
      // The remaining settings (accepted categories, black market, open/closed) as saved.
      await economy.updateShop(shopSettingsCopy(shop, result.id, name));
      toast.success(
        result.status === "pending"
          ? "Copy accepted as pending. Submit your turn or check sync before repeating it."
          : `${name} created with ${lines.length} stock ${lines.length === 1 ? "line" : "lines"}.`,
      );
      void navigate({ to: "/shop/$shopId", params: { shopId: result.id } });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The shop could not be duplicated.");
    } finally {
      setDuplicating(false);
    }
  }
  const pdf = (
    <Button
      variant="secondary"
      onClick={() => {
        void downloadShopPdf({
          shop,
          lines,
          showDollars,
          gpDollars: economy.realm.gpDollars,
        })
          .then((saved) => {
            if (saved) toast.success("Shop sheet downloaded.");
          })
          .catch((error: unknown) =>
            toast.error(error instanceof Error ? error.message : "Could not share the shop sheet."),
          );
      }}
    >
      Share as PDF
    </Button>
  );


  async function leaveSettings() {
    if (editDirty && !(await requestConfirm({ title: "Discard unsaved shop edits?", tone: "discard" }))) return;
    setEditDirty(false);
    setView("shop");
  }

  if (dm && view === "settings")
    return (
      <>
        <header className="shop-header">
          <button type="button" className="shop-header-back tap-link" onClick={() => void leaveSettings()}>
            <span aria-hidden="true">← </span>
            {shop.name}
          </button>
          <div className="shop-header-title">
            <div className="min-w-0 flex-1">
              <p className="text-sm text-muted">{shop.name}</p>
              <h1 className="font-display text-3xl leading-tight tracking-tight sm:text-4xl">Shop settings</h1>
            </div>
            <OpenSwitch shop={shop} />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setRestocking(true)}>
              Restock
            </Button>
            {pdf}
          </div>
        </header>
        <ShopEditor key={shop.id} shop={shop} onDirtyChange={setEditDirty} />
        <ShopStockLists shop={shop} disabled={editDirty} />
        <Button
          variant="secondary"
          className="mt-8"
          disabled={duplicating || editDirty}
          title={editDirty ? "Save the shop first: the copy is made from the saved shop." : undefined}
          onClick={() => void duplicate()}
        >
          {duplicating ? "Duplicating…" : "Duplicate shop"}
        </Button>
        <div>
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="mt-8 inline-flex min-h-11 items-center text-sm text-muted"
          >
            Remove shop
          </button>
        </div>
        {restocking ? <RestockDialog shop={shop} onClose={() => setRestocking(false)} onDone={(notice) => toast.success(notice)} /> : null}
        <Confirm
          open={confirming}
          onOpenChange={setConfirming}
          title="Remove this shop?"
          body="The shop and its stock are deleted. Purchases already in the ledger stay."
          confirmLabel="Remove"
          onConfirm={() => {
            void economy
              .deleteShop(shop.id)
              .then(() => (onRemoved ? onRemoved() : navigate({ to: "/market", search: { book: "" } })));
          }}
        />
      </>
    );

  return (
    <>
      <header className="shop-header">
        <Link to="/market" search={{ book: "" }} className="shop-header-back tap-link">
          <span aria-hidden="true">← </span>Market
        </Link>
        <div className="shop-header-title">
          {shop.image ? <img src={shop.image} alt={shop.name} className="shop-header-image" /> : null}
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-3xl leading-tight tracking-tight sm:text-4xl">{shop.name}</h1>
            <p className="mt-1 text-sm text-muted">
              {[shop.keeper, shop.place].filter(Boolean).join(" · ") || "No owner or location"}
              {region && region !== shop.place ? ` · ${region}` : ""}
            </p>
            <p className="text-sm text-muted">
              Sells at {Math.round(shop.sellRate * 100)}%, buys at {Math.round(shop.buyRate * 100)}%
              {shop.blackMarket ? (
                <span data-testid="shop-markup">
                  {" · black market: "}
                  {shopMarkupNote(blackMarketPremium(shop), markupDisplay(economy.journal), dm)}
                </span>
              ) : (
                ""
              )}
            </p>
            <MerchantTerms shop={shop} dm={dm} limit={settlementSaleLimit(economy.journal, shop)} />
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <span className={shop.closed ? "shop-status text-muted" : "shop-status text-positive"}>
              {shop.closed ? (dm ? "Closed" : "Closed · browsing only") : "Open"}
            </span>
            {dm ? (
              <button
                type="button"
                className="inline-flex size-11 items-center justify-center rounded-md border border-border bg-subtle"
                aria-label="Shop settings"
                onClick={() => setView("settings")}
              >
                <Settings className="size-5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      </header>
      {mapStrip && <MapRecordStrip reference={{ kind: "shop", id: shop.id }} hideUnplacedForPlayers />}
      {dm ? (
        <label className="mt-3 flex items-center gap-3 text-sm">
          <input
            type="checkbox"
            className="size-6"
            aria-label="Counter"
            checked={counter}
            onChange={(event) => setCounter(event.target.checked)}
          />
          <span>
            <span className="block">Counter</span>
            <span className="block text-muted">Off by default. Buying and selling belong to the players.</span>
          </span>
        </label>
      ) : null}
      {!dm || counter ? (
        <ShopCounter
          shop={shop}
          lines={lines}
          dm={dm}
          sellHoldingId={sellHoldingId}
          initialTab={hash === "sell" ? "sell" : hash === "services" ? "services" : undefined}
        />
      ) : (
        <>
          <div className="mt-3">
            <Segmented
              label="Shop mode"
              value={tab}
              onChange={setTab}
              options={[
                { value: "inventory", label: "Shop inventory" },
                { value: "activity", label: "Activity" },
                { value: "services", label: "Services" },
              ]}
            />
          </div>
          {tab === "inventory" ? <DmInventory shop={shop} lines={lines} /> : null}
          {tab === "activity" ? <ShopActivity shop={shop} /> : null}
          {tab === "services" ? (
            <>
              <BlacksmithServices shop={shop} purseId="" />
              <ShopServices shop={shop} purseId="" />
            </>
          ) : null}
        </>
      )}
      <div className="mt-6 flex flex-col gap-2">
        {!dm ? (
          <p className="text-sm text-muted">You can buy and sell. Only the dungeon master can change prices.</p>
        ) : null}
        <div>{pdf}</div>
      </div>
    </>
  );
}

/** The DM's Open/Closed switch in the shop header. */
function OpenSwitch({ shop }: { shop: Shop }) {
  const { updateShop } = useEconomy();
  const open = !shop.closed;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={open}
      aria-label="Open for trading"
      className="shop-open-switch"
      onClick={async () => {
        if (
          shop.schedule &&
          !(await requestConfirm({
            title: shop.closed ? "Open this shop by hand?" : "Close this shop by hand?",
            body: "Manually changing availability disables this shop’s schedule.",
            confirmLabel: shop.closed ? "Open shop" : "Close shop",
          }))
        )
          return;
        void updateShop({ ...shop, closed: !shop.closed });
      }}
    >
      <span className="shop-open-track" aria-hidden="true">
        <span className="shop-open-thumb" />
      </span>
      <span aria-hidden="true">{open ? "Open" : "Closed"}</span>
    </button>
  );
}

/** The shop's buying terms: purse (where this seat may read it), per-item limit, off-list rate. */
function MerchantTerms({ shop, dm, limit }: { shop: Shop; dm: boolean; limit?: SettlementSaleLimit }) {
  const parts: string[] = [];
  if (hasMerchantPurse(shop) && revealPurse(shop, dm ? "dm" : "player"))
    parts.push(`Purse ${formatCopper(shop.merchantPurse)}${dm && !shop.showPurse ? " (DM only)" : ""}`);
  else if (hasMerchantPurse(shop) || shop.purseLimited) parts.push("Limited purse");
  if (shop.purchaseLimit !== undefined) parts.push(`pays at most ${formatCopper(shop.purchaseLimit)} per item`);
  // Settlement limits (S2): the place's per-item cap, which players may see for this shop.
  if (limit && (shop.purchaseLimit === undefined || shop.purchaseLimit > limit.copper))
    parts.push(
      `shops in ${limit.place} ${limit.mode === "refuse" ? "won't buy an item worth more than" : "pay at most"} ${formatCopper(limit.copper)} per item`,
    );
  if (offListPercent(shop) && !shop.acceptAnyCategory && shop.category !== "mixed")
    parts.push(`buys anything else at ${offListPercent(shop)}% of its rate`);
  return parts.length ? <p className="text-sm text-muted">{parts.join(" · ")}</p> : null;
}
