import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { AppLink } from "@/components/app-link";
import { BlacksmithServices } from "@/components/blacksmith-services";
import { FantasyIcon } from "@/components/fantasy-icon";
import { FinanceReadiness } from "@/components/finance-input";
import { PriceWhy } from "@/components/price-why";
import { SearchSelect } from "@/components/search-select";
import { ShopServices } from "@/components/service-providers";
import { Button, Modal, Segmented } from "@/components/ui";
import { showActionReceipt } from "@/lib/quire/action-receipt";
import { activeCampaignId } from "@/lib/quire/campaign-context";
import { getCloudTable } from "@/lib/quire/cloud-client";
import { subCommandId } from "@/lib/quire/command-id";
import type { CommandRequest } from "@/lib/quire/commands";
import { useCommandId, useEconomy } from "@/lib/quire/economy-context";
import { factionBuyRate, factionEffects } from "@/lib/quire/factions";
import { knownUnitCopper } from "@/lib/quire/item-identity";
import { eventRate, lineEvents } from "@/lib/quire/market-events";
import { markupDisplay } from "@/lib/quire/market-markup";
import {
  assertMerchantSale,
  hasMerchantPurse,
  merchantName,
  merchantSaleNotice,
  offListPercent,
  onBuyList,
  revealPurse,
} from "@/lib/quire/merchant";
import { charismaOffPercent, formatCopper, toCopper } from "@/lib/quire/money";
import { mutationNotice } from "@/lib/quire/mutation-outcome";
import { useDollarText } from "@/lib/quire/prefs";
import {
  charismaFor,
  listPriceDerivation,
  negotiatorFor,
  shopBuyBreakdown,
  type PriceBreakdown,
} from "@/lib/quire/price-breakdown";
import { resultToast } from "@/lib/quire/result-toast";
import { shopSale } from "@/lib/quire/sale-split";
import { useSeat } from "@/lib/quire/seat";
import { initialPayer, rememberPayer, rememberedPayer } from "@/lib/quire/shop-counter-memory";
import { getSeat } from "@/lib/quire/table";
import type { Holding, Purse, Shop, StockLine } from "@/lib/quire/types";
import { shopAsking } from "@/lib/quire/vendors";
import { useFinanceReadiness } from "@/lib/quire/use-finance-readiness";
import { Pills, ShopStockGroups, pill, stockCategory } from "./stock-list";

type BasketItem = { kind: "buy"; id: string; qty: number } | { kind: "sell"; id: string; qty: number };
type Tab = "buy" | "sell" | "services";
type Sheet =
  | { kind: "buy"; id: string }
  | { kind: "sell"; id: string }
  | { kind: "basket" }
  | null;

export function turnIsLocked() {
  const table = getCloudTable();
  return table.joined && !table.live && !table.mine;
}

function sellable(holding: Holding, shop: Shop) {
  try {
    assertMerchantSale(holding, shop);
    return true;
  } catch {
    return false;
  }
}

/** Whole quantity of at least one, or 0 when the text is not one. */
const whole = (text: string) => {
  const n = Number(text);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};

/**
 * The shop counter: what a player sees, and what the DM sees with Counter turned on. Buy and Sell
 * are tabs; a row opens the item with its price, the reasons for it and the balance afterward.
 * Several items can go in a basket and be agreed together.
 */
export function ShopCounter({
  shop,
  lines,
  dm,
  sellHoldingId,
}: {
  shop: Shop;
  lines: StockLine[];
  dm: boolean;
  sellHoldingId?: string;
}) {
  const economy = useEconomy();
  const seat = useSeat();
  const spendable = useMemo(
    () => (seat.role === "player" ? economy.purses.filter((purse) => seat.purseIds.includes(purse.id)) : economy.purses),
    [economy.purses, seat],
  );
  const [tab, setTab] = useState<Tab>(sellHoldingId ? "sell" : "buy");
  const [sellTo, setSellTo] = useState(false);
  const [purseId, setPurseId] = useState(() => {
    const held = sellHoldingId ? economy.holdings.find((h) => h.id === sellHoldingId)?.purseId : undefined;
    return held && spendable.some((p) => p.id === held)
      ? held
      : initialPayer(spendable, rememberedPayer(activeCampaignId(), shop.id));
  });
  const [sheet, setSheet] = useState<Sheet>(sellHoldingId ? { kind: "sell", id: sellHoldingId } : null);
  const [basket, setBasket] = useState<BasketItem[]>([]);
  const characters = spendable.filter((purse) => purse.kind === "character");
  const choices = sellTo && characters.length ? characters : spendable;
  useEffect(() => {
    if (!choices.some((purse) => purse.id === purseId) && choices[0])
      setPurseId(initialPayer(choices, rememberedPayer(activeCampaignId(), shop.id)));
  }, [choices, purseId, shop.id]);
  const payer = economy.purses.find((purse) => purse.id === purseId);
  const locked = !!shop.closed || turnIsLocked();
  // What the chosen account holds, with what this shop buys listed first.
  const held = useMemo(
    () =>
      economy.holdings
        .filter((h) => h.purseId === purseId && h.quantity > 0 && !h.service)
        .sort((a, b) => Number(sellable(b, shop)) - Number(sellable(a, shop)) || a.name.localeCompare(b.name)),
    [economy.holdings, purseId, shop],
  );
  const providers = economy.journal.services?.providers?.filter((p: { shopId?: string }) => p.shopId === shop.id).length ?? 0;
  const smith = economy.journal.blacksmith?.profiles.some((p) => p.shopId === shop.id) ? 1 : 0;
  const services = providers + smith;

  function choosePayer(id: string) {
    setPurseId(id);
    setBasket([]);
    rememberPayer(activeCampaignId(), shop.id, id);
  }
  function add(item: BasketItem) {
    setBasket((current) => {
      const same = current.find((x) => x.kind === item.kind && x.id === item.id);
      return same
        ? current.map((x) => (x === same ? { ...x, qty: x.qty + item.qty } : x))
        : [...current, item];
    });
    setSheet(null);
  }

  const sorted = [...choices].sort(
    (a, b) => Number(b.kind === "party") - Number(a.kind === "party") || a.name.localeCompare(b.name),
  );
  const purseLabel = (purse: Purse) =>
    `${purse.kind === "party" ? `Party · ${purse.name}` : purse.name} · ${formatCopper(toCopper(purse.coins))}`;
  const trading = tab !== "services";
  return (
    <>
      <div className="mt-3">
        <Segmented
          label="Counter"
          value={tab}
          onChange={setTab}
          options={[
            { value: "buy", label: "Buy" },
            { value: "sell", label: held.length ? `Sell ${held.length}` : "Sell" },
            { value: "services", label: services ? `Services ${services}` : "Services" },
          ]}
        />
      </div>
      <div className="shop-paybar" role="group" aria-label="Counter purse">
        <span className="shop-paybar-label">{sellTo ? "Sell to" : tab === "sell" ? "Selling from" : "Paying from"}</span>
        {sorted.length <= 6 ? (
          <div className="shop-pills flex min-w-0 flex-1 basis-full gap-2 overflow-x-auto text-sm" role="group" aria-label={sellTo ? "Sell to" : "Paying from"}>
            {sorted.map((purse) => (
              <button
                key={purse.id}
                type="button"
                data-purse={purse.id}
                aria-pressed={purse.id === purseId}
                className={pill(purse.id === purseId)}
                onClick={() => choosePayer(purse.id)}
              >
                {purseLabel(purse)}
              </button>
            ))}
          </div>
        ) : (
          <SearchSelect
            aria-label={sellTo ? "Sell to" : "Paying from"}
            value={purseId}
            onValueChange={choosePayer}
            className="min-h-11 w-full min-w-0 rounded-sm border border-border bg-subtle px-3 text-base text-fg"
          >
            {sorted.map((purse) => (
              <option key={purse.id} value={purse.id}>
                {purseLabel(purse)}
              </option>
            ))}
          </SearchSelect>
        )}
        {dm && tab === "buy" ? (
          <label className="shop-paybar-mode">
            <input type="checkbox" className="size-6" checked={sellTo} onChange={(event) => setSellTo(event.target.checked)} />
            Sell to a character
          </label>
        ) : null}
      </div>
      {tab === "buy" ? (
        <p className="mt-1 text-sm text-muted">
          <CharismaNote purse={payer} dm={dm} />
          {sellTo && payer ? ` Each Sell button charges ${payer.name} for one item through the usual purchase.` : ""}
        </p>
      ) : null}
      <TurnLockNote />
      {basket.length && trading ? (
        <div className="mt-3 flex items-center gap-3 rounded-xl border border-lead/40 bg-elevated px-3 py-2">
          <span className="min-w-0 flex-1 font-medium">
            Basket · {basket.reduce((n, x) => n + x.qty, 0)} {basket.reduce((n, x) => n + x.qty, 0) === 1 ? "item" : "items"}
          </span>
          <Button onClick={() => setSheet({ kind: "basket" })}>Review</Button>
        </div>
      ) : null}
      {tab === "buy" ? (
        <ShopStockGroups
          lines={lines}
          renderRow={(line) => (
            <BuyRow
              key={line.id}
              line={line}
              shop={shop}
              payer={payer}
              dm={dm}
              locked={locked}
              sellToName={dm && sellTo ? (payer?.name ?? "") : ""}
              held={held}
              onOpen={() => setSheet({ kind: "buy", id: line.id })}
            />
          )}
        />
      ) : null}
      {tab === "sell" ? (
        <SellList shop={shop} held={held} dm={dm} onOpen={(id) => setSheet({ kind: "sell", id })} />
      ) : null}
      {tab === "services" ? (
        <>
          <BlacksmithServices shop={shop} purseId={purseId} />
          <ShopServices shop={shop} purseId={purseId} />
          {!services && !dm && shop.category !== "smith" ? (
            <p className="mt-4 text-sm text-muted">This shop offers no services.</p>
          ) : null}
        </>
      ) : null}
      {sheet?.kind === "buy" && payer ? (
        <BuySheet
          key={sheet.id + purseId}
          line={lines.find((l) => l.id === sheet.id)}
          shop={shop}
          payer={payer}
          dm={dm}
          locked={locked}
          held={held}
          onClose={() => setSheet(null)}
          onAdd={(qty) => add({ kind: "buy", id: sheet.id, qty })}
        />
      ) : null}
      {sheet?.kind === "sell" ? (
        <SellSheet
          key={sheet.id}
          holding={economy.holdings.find((h) => h.id === sheet.id)}
          shop={shop}
          locked={locked}
          onClose={() => setSheet(null)}
          onAdd={(qty) => add({ kind: "sell", id: sheet.id, qty })}
        />
      ) : null}
      {sheet?.kind === "basket" && payer ? (
        <BasketSheet
          basket={basket}
          setBasket={setBasket}
          shop={shop}
          lines={lines}
          payer={payer}
          locked={locked}
          spendable={spendable}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </>
  );
}

function TurnLockNote() {
  const table = getCloudTable();
  if (table.joined && table.viewOnly)
    return (
      <p className="mt-3 text-sm text-muted">
        Between sessions · players view only. Buying waits until the DM resumes play.
      </p>
    );
  if (!table.joined || table.live || table.mine) return null;
  return <p className="mt-3 text-sm text-muted">It is {table.who}'s turn. Buying waits.</p>;
}

function CharismaNote({ purse, dm }: { purse: Purse | undefined; dm: boolean }) {
  const { sheets } = useEconomy();
  if (!purse) return null;
  if (purse.kind !== "character") return <>The party fund pays the listed price from the shared account.</>;
  const score = charismaFor(purse, sheets);
  // Importing a sheet is the DM's setup step; players are not shown it.
  if (score === null) return dm ? <>Import this character's 2014 sheet to take the Charisma discount.</> : null;
  const percent = charismaOffPercent(score);
  if (percent <= 0) return <>Charisma {score} pays the listed price.</>;
  return (
    <>
      Charisma {score} takes {percent}% off every purchase.
    </>
  );
}

/** The `buy` command's own price for one line and payer: list × markup, events, factions, Charisma. */
function useBuyQuote(shop: Shop, line: StockLine | undefined, payer: Purse | undefined, quantity: number, dm: boolean) {
  const { journal, purses, sheets, realm } = useEconomy();
  if (!line) return null;
  const negotiator = negotiatorFor(payer, sheets);
  const charisma = negotiator?.cha ?? null;
  const events = lineEvents(journal, shop, line);
  const factions = factionEffects(journal, purses, shop);
  const breakdown = shopBuyBreakdown(shop, line.copper, charisma, quantity > 0 ? quantity : 1, {
    negotiator,
    markup: markupDisplay(journal),
    events,
    factions,
    ...(dm ? { listDerivation: listPriceDerivation(shop, line, realm) } : {}),
  });
  const asking = shopAsking(shop, line.copper, eventRate(events), factionBuyRate(factions));
  return { breakdown, asking, unit: breakdown.unit, percent: charisma === null ? 0 : charismaOffPercent(charisma) };
}

function BuyRow({
  line,
  shop,
  payer,
  dm,
  locked,
  sellToName,
  held,
  onOpen,
}: {
  line: StockLine;
  shop: Shop;
  payer: Purse | undefined;
  dm: boolean;
  locked: boolean;
  sellToName: string;
  held: Holding[];
  onOpen: () => void;
}) {
  const quote = useBuyQuote(shop, line, payer, 1, dm);
  const { buy, undoPurchase } = useEconomy();
  const action = useCommandId(`${payer?.id}|${line.id}|one`);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  if (!quote) return null;
  const available = payer ? toCopper(payer.coins) : 0;
  const gone = line.quantity === 0;
  const own = held.filter((h) => h.name === line.name).reduce((n, h) => n + h.quantity, 0);
  const notes = [
    gone ? "Sold out" : line.quantity !== null && line.quantity <= 2 ? `Only ${line.quantity} left` : "",
    own ? `You own ${own}` : "",
    !gone && quote.unit > available ? "Can't afford" : "",
  ].filter(Boolean);
  async function sellOne() {
    if (pending.current || !payer) return;
    pending.current = true;
    setBusy(true);
    try {
      const commandId = action.commandId;
      const outcome = await buy(line.id, payer.id, 1, { commandId, expect: { unit: quote!.unit, name: line.name } });
      action.renew();
      resultToast(mutationNotice(outcome, `Sold 1 to ${sellToName}.`), {
        receipt: () => showActionReceipt({ title: "Purchase receipt", commandId, holdingId: commandId + "-item" }),
        ...(outcome.status === "committed" && getSeat().role === "dm" ? { undo: () => void undoPurchase(commandId) } : {}),
      });
    } catch {
      // The economy action already showed the refusal.
    } finally {
      // An accidental double tap is one sale, so the row rests briefly.
      window.setTimeout(() => {
        pending.current = false;
        setBusy(false);
      }, 700);
    }
  }
  const text = (
    <>
      <FantasyIcon entry={line} size={32} className="shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{line.name}</span>
        <span className="block truncate text-sm text-muted">
          {line.quantity === null ? "Unlimited" : `${line.quantity} left`}
          {line.notes ? ` · ${line.notes}` : ""}
        </span>
        {notes.length ? <span className="block text-sm text-lead">{notes.join(" · ")}</span> : null}
      </span>
      <span className="shrink-0 text-right">
        <span className="block font-semibold">{formatCopper(quote.unit)}</span>
        {quote.unit !== quote.asking ? (
          <span className="block text-sm text-muted line-through">{formatCopper(quote.asking)}</span>
        ) : null}
      </span>
    </>
  );
  if (sellToName)
    return (
      <li className="shop-row flex items-center gap-3 py-3" style={gone ? { opacity: 0.55 } : undefined}>
        {text}
        <Button disabled={busy || locked || gone || quote.unit > available} onClick={() => void sellOne()}>
          Sell 1 · {formatCopper(quote.unit)}
        </Button>
      </li>
    );
  return (
    <li className="shop-row" style={gone ? { opacity: 0.55 } : undefined}>
      <button type="button" className="flex w-full items-center gap-3 py-3 text-left" onClick={onOpen}>
        {text}
        <ChevronRight className="size-4 shrink-0 text-lead" aria-hidden="true" />
      </button>
    </li>
  );
}

function Quantity({
  label,
  value,
  onChange,
  max,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  max?: number;
}) {
  const n = whole(value);
  return (
    <div className="mt-3 flex items-center justify-center gap-3">
      <Button variant="secondary" aria-label="One fewer" disabled={n <= 1} onClick={() => onChange(String(Math.max(1, n - 1)))}>
        −
      </Button>
      <input
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        inputMode="numeric"
        className="h-12 w-20 rounded-sm border border-border bg-subtle px-2 text-center font-display text-2xl text-fg"
      />
      <Button variant="secondary" aria-label="One more" disabled={max !== undefined && n >= max} onClick={() => onChange(String(n + 1))}>
        +
      </Button>
    </div>
  );
}

function BuySheet({
  line,
  shop,
  payer,
  dm,
  locked,
  held,
  onClose,
  onAdd,
}: {
  line: StockLine | undefined;
  shop: Shop;
  payer: Purse;
  dm: boolean;
  locked: boolean;
  held: Holding[];
  onClose: () => void;
  onAdd: (quantity: number) => void;
}) {
  const { buy, undoPurchase } = useEconomy();
  const dollars = useDollarText();
  const { locked: readinessLocked } = useFinanceReadiness();
  const [qty, setQty] = useState("1");
  const asked = whole(qty);
  const quote = useBuyQuote(shop, line, payer, asked, dm);
  const action = useCommandId(`${payer.id}|${line?.id}|${qty}`);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ notice: string; commandId: string; undo: boolean } | null>(null);
  if (!line || !quote) return null;
  const available = toCopper(payer.coins);
  const price = quote.unit * asked;
  const modern = dollars(quote.unit);
  const carried = held.filter((h) => (h.category ?? "") === (line.category ?? "") && h.name !== line.name).slice(0, 3);
  const own = held.filter((h) => h.name === line.name).reduce((n, h) => n + h.quantity, 0);
  const short = price > available;
  const out = line.quantity !== null && asked > line.quantity;
  const blocked = busy || readinessLocked || locked || !asked || short || out;
  async function purchase() {
    // A second tap before React re-renders the disabled button must not start another buy.
    if (pending.current || !line || !quote) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const commandId = action.commandId;
      // The price and item shown: a reprice or a swapped line is refused with nothing charged.
      const outcome = await buy(line.id, payer.id, asked, { commandId, expect: { unit: quote.unit, name: line.name } });
      action.renew();
      setDone({
        notice: mutationNotice(outcome, "Purchase recorded."),
        commandId,
        undo: outcome.status === "committed" && getSeat().role === "dm",
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Purchase failed.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <Modal open title={done ? done.notice : line.name} onOpenChange={(open) => !open && onClose()}>
      {done ? (
        <>
          <p role="status" className="sr-only">
            {done.notice}
          </p>
          <p className="text-sm text-muted">
            {asked} × {line.name} · {formatCopper(price)} from {payer.name}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              variant="secondary"
              onClick={() => showActionReceipt({ title: "Purchase receipt", commandId: done.commandId, holdingId: done.commandId + "-item" })}
            >
              View receipt
            </Button>
            {done.undo ? (
              <Button variant="secondary" onClick={() => void undoPurchase(done.commandId).then((ok) => ok && onClose())}>
                Undo
              </Button>
            ) : null}
            <Button className="flex-1" onClick={onClose}>
              Done
            </Button>
          </div>
          <AppLink className="tap-link mt-2 inline-flex min-h-11 items-center text-sm" href="/party?section=funds">
            Open inventory & ledger
          </AppLink>
        </>
      ) : (
        <>
          <p className="text-sm text-muted">
            {stockCategory(line)} · {line.rarity}
            {line.quantity === null ? " · Unlimited" : ` · ${line.quantity} left`}
            {own ? ` · You own ${own}` : ""}
          </p>
          {line.notes ? <p className="mt-2 text-sm">{line.notes}</p> : null}
          {carried.length ? (
            <p className="mt-2 text-sm text-muted">
              {payer.name} carries: {carried.map((h) => h.name).join(", ")}
            </p>
          ) : null}
          <Quantity label={`Quantity of ${line.name}`} value={qty} onChange={setQty} max={line.quantity ?? undefined} />
          <div className="mt-2">
            <PriceWhy breakdown={quote.breakdown} dm={dm} />
          </div>
          <p className="mt-2 text-sm" aria-live="polite">
            {asked
              ? `${asked} × ${formatCopper(quote.unit)} = ${formatCopper(price)}. Available ${formatCopper(available)}; afterward ${formatCopper(available - price)}.`
              : "Choose a whole quantity of at least one."}
            {quote.unit !== quote.asking ? ` ${quote.percent}% off · was ${formatCopper(quote.asking)}.` : ""}
          </p>
          {modern ? <p className="text-sm text-faint">{modern}</p> : null}
          <FinanceReadiness />
          {shop.closed ? <p className="mt-2 text-sm text-muted">Closed · browsing only</p> : null}
          {error ? (
            <p role="alert" className="mt-2 text-sm text-negative">
              {error}
            </p>
          ) : null}
          <div className="mt-3 flex gap-2">
            <Button variant="secondary" className="flex-1" disabled={blocked} onClick={() => onAdd(asked)}>
              Add to basket
            </Button>
            <Button className="flex-1" disabled={blocked} onClick={() => void purchase()}>
              Buy {formatCopper(price)}
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}

/** What this shop would pay for a holding, with the refusals a sale would meet. */
function useSaleQuote(shop: Shop, holding: Holding | undefined, quantity: number) {
  const { journal, purses, sheets } = useEconomy();
  const seat = useSeat();
  if (!holding) return null;
  let eligibility = "";
  try {
    assertMerchantSale(holding, shop);
  } catch (e) {
    eligibility = e instanceof Error ? e.message : "This sale is unavailable.";
  }
  const asked = quantity > 0 ? quantity : 1;
  // The same shopSale every sale path charges, so a refusal or a capped payout shows before
  // confirming. The DM is exempt from the settlement cap and sees a warning instead.
  const sale: PriceBreakdown = shopSale(holding, shop, asked, journal, purses, seat.role === "dm" ? "dm" : "player", sheets);
  const refused = !eligibility && sale.refused ? sale.refused : "";
  const warning = !eligibility && sale.warning ? sale.warning : "";
  const payout = sale.unit * asked;
  const purseNotice = !eligibility ? merchantSaleNotice(shop, holding, payout, asked, seat.role) : null;
  const purseRefuses = !!purseNotice && (hasMerchantPurse(shop) || shop.merchantAffords?.[holding.id] === "none");
  const affordable = hasMerchantPurse(shop) && sale.unit > 0 ? Math.floor(shop.merchantPurse / sale.unit) : null;
  return { sale, eligibility, refused, warning, payout, unit: sale.unit, purseNotice, purseRefuses, affordable };
}

function SellList({
  shop,
  held,
  dm,
  onOpen,
}: {
  shop: Shop;
  held: Holding[];
  dm: boolean;
  onOpen: (id: string) => void;
}) {
  if (!held.length) return <p className="mt-6 text-sm text-muted">This account has nothing this shop will buy.</p>;
  return (
    <section aria-label="Sell to this shop">
      <p className="mt-4 text-sm text-muted">Sell to this shop</p>
      <ul className="mt-1 divide-y divide-border border-y border-border">
        {held.map((holding) => (
          <SellRow key={holding.id} holding={holding} shop={shop} dm={dm} onOpen={() => onOpen(holding.id)} />
        ))}
      </ul>
    </section>
  );
}

function SellRow({ holding, shop, onOpen }: { holding: Holding; shop: Shop; dm: boolean; onOpen: () => void }) {
  const quote = useSaleQuote(shop, holding, 1);
  if (!quote) return null;
  const stop = quote.eligibility || quote.refused;
  return (
    <li className="shop-row" style={stop ? { opacity: 0.6 } : undefined}>
      <button type="button" className="flex w-full items-center gap-3 py-3 text-left" onClick={onOpen}>
        <FantasyIcon entry={holding} size={32} className="shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block truncate">
            {holding.name} × {holding.quantity}
          </span>
          <span className="block truncate text-sm text-muted">
            {stop ||
              `Lot value each ${formatCopper(knownUnitCopper(holding) ?? 0)} · merchant rate ${Math.round(shop.buyRate * 100)}%${
                !onBuyList(holding, shop) && offListPercent(shop) ? ` × ${offListPercent(shop)}% (not on its buy list)` : ""
              }`}
          </span>
        </span>
        {stop ? null : <span className="shrink-0 font-semibold text-positive">{formatCopper(quote.unit)}</span>}
        <ChevronRight className="size-4 shrink-0 text-lead" aria-hidden="true" />
      </button>
    </li>
  );
}

function SellSheet({
  holding,
  shop,
  locked,
  onClose,
  onAdd,
}: {
  holding: Holding | undefined;
  shop: Shop;
  locked: boolean;
  onClose: () => void;
  onAdd: (quantity: number) => void;
}) {
  const { sell } = useEconomy();
  const seat = useSeat();
  const { locked: readinessLocked } = useFinanceReadiness();
  const [qty, setQty] = useState("1");
  const asked = whole(qty);
  const quote = useSaleQuote(shop, holding, asked);
  // One command ID per sale, reused if the same sale is retried.
  const action = useCommandId(`${holding?.id}|${qty}`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ notice: string; commandId: string; text: string } | null>(null);
  if (done)
    return (
      <Modal open title={done.notice} onOpenChange={(open) => !open && onClose()}>
        <p role="status" className="sr-only">
          {done.notice}
        </p>
        <p className="text-sm text-muted">{done.text}</p>
        <div className="mt-3 flex gap-2">
          <Button variant="secondary" onClick={() => showActionReceipt({ title: "Sale receipt", commandId: done.commandId })}>
            View receipt
          </Button>
          <Button className="flex-1" onClick={onClose}>
            Done
          </Button>
        </div>
        <AppLink className="tap-link mt-2 inline-flex min-h-11 items-center text-sm" href="/party?section=funds">
          Open original inventory & ledger
        </AppLink>
      </Modal>
    );
  if (!holding || !quote) return null;
  const blocked =
    locked ||
    readinessLocked ||
    busy ||
    !!quote.eligibility ||
    !!quote.refused ||
    quote.purseRefuses ||
    !asked ||
    asked > holding.quantity;
  async function submit() {
    if (!holding || !quote || blocked) return;
    setBusy(true);
    setError("");
    try {
      const commandId = action.commandId;
      // The payout shown: a changed rate or price is refused with nothing sold.
      const result = await sell(holding.id, shop.id, asked, { commandId, expect: { unit: quote.unit } });
      action.renew();
      // No Undo: a shop sale has no goods-return receipt for the ledger void to reverse.
      setDone({
        notice: mutationNotice(result, "Sale recorded."),
        commandId,
        text: `${asked} × ${holding.name} · ${formatCopper(quote.payout)}`,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sale failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open title={`Sell ${holding.name}`} onOpenChange={(open) => !open && onClose()}>
      <p className="text-sm text-muted">
        Lot value each {formatCopper(knownUnitCopper(holding) ?? 0)} · merchant rate {Math.round(shop.buyRate * 100)}%
        {!quote.eligibility && !onBuyList(holding, shop) && offListPercent(shop)
          ? ` × ${offListPercent(shop)}% (not on its buy list)`
          : ""}
        {!quote.eligibility && shop.purchaseLimit !== undefined && quote.sale.factors.some((f) => f.key === "purchase-limit")
          ? ` · pays at most ${formatCopper(shop.purchaseLimit)} for one item`
          : ""}
        .
      </p>
      <Quantity label="Quantity to sell" value={qty} onChange={setQty} max={holding.quantity} />
      {holding.quantity > 1 && asked < holding.quantity ? (
        <div className="text-center">
          <button type="button" className="price-why-toggle" onClick={() => setQty(String(holding.quantity))}>
            Sell all {holding.quantity}
          </button>
        </div>
      ) : null}
      <div className="mt-2">
        <PriceWhy breakdown={quote.sale} dm={seat.role === "dm"} label="Why this payout?" />
      </div>
      <p className="mt-2 text-sm" aria-live="polite">
        {asked
          ? `Preview payout ${formatCopper(quote.payout)}; quantity remaining ${holding.quantity - asked}.`
          : "Choose a whole quantity of at least one."}
      </p>
      <FinanceReadiness />
      {quote.eligibility ? <p role="status">{quote.eligibility}</p> : null}
      {quote.refused ? (
        <p role="status" data-testid="settlement-sale-refused">
          {quote.refused}
        </p>
      ) : null}
      {quote.warning ? (
        <p role="status" data-testid="settlement-sale-dm-warning">
          {quote.warning}
        </p>
      ) : null}
      {quote.purseNotice ? (
        <p role="status">
          {quote.purseNotice}
          {quote.purseRefuses && quote.affordable !== null && quote.affordable > 0 && revealPurse(shop, seat.role)
            ? ` ${merchantName(shop)} can buy up to ${quote.affordable}.`
            : ""}
        </p>
      ) : null}
      {shop.closed ? <p className="mt-2 text-sm text-muted">Closed · browsing only</p> : null}
      {error ? (
        <p role="alert" className="mt-2 text-sm text-negative">
          {error}
        </p>
      ) : null}
      <div className="mt-3 flex gap-2">
        <Button variant="secondary" className="flex-1" disabled={blocked} onClick={() => onAdd(asked)}>
          Add to basket
        </Button>
        <Button className="flex-1" disabled={blocked} onClick={() => void submit()}>
          Sell
        </Button>
      </div>
    </Modal>
  );
}

const SHARES = [
  ["0", "None"],
  ["25", "¼"],
  ["50", "Half"],
  ["100", "All"],
] as const;

function BasketSheet({
  basket,
  setBasket,
  shop,
  lines,
  payer,
  locked,
  spendable,
  onClose,
}: {
  basket: BasketItem[];
  setBasket: (next: BasketItem[]) => void;
  shop: Shop;
  lines: StockLine[];
  payer: Purse;
  locked: boolean;
  spendable: Purse[];
  onClose: () => void;
}) {
  const economy = useEconomy();
  const seat = useSeat();
  const { locked: readinessLocked } = useFinanceReadiness();
  const [share, setShare] = useState<(typeof SHARES)[number][0]>("0");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const action = useCommandId(JSON.stringify([payer.id, basket, share]));
  const negotiator = negotiatorFor(payer, economy.sheets);
  const gets = basket.flatMap((item) => {
    if (item.kind !== "buy") return [];
    const line = lines.find((l) => l.id === item.id);
    if (!line) return [];
    const unit = shopBuyBreakdown(shop, line.copper, negotiator?.cha ?? null, item.qty, {
      negotiator,
      markup: markupDisplay(economy.journal),
      events: lineEvents(economy.journal, shop, line),
      factions: factionEffects(economy.journal, economy.purses, shop),
    }).unit;
    return [{ item, line, unit, total: unit * item.qty, short: line.quantity !== null && item.qty > line.quantity }];
  });
  const gives = basket.flatMap((item) => {
    if (item.kind !== "sell") return [];
    const holding = economy.holdings.find((h) => h.id === item.id);
    if (!holding) return [];
    const unit = shopSale(holding, shop, item.qty, economy.journal, economy.purses, seat.role === "dm" ? "dm" : "player", economy.sheets).unit;
    return [{ item, holding, unit, total: unit * item.qty, short: item.qty > holding.quantity }];
  });
  const cost = gets.reduce((n, x) => n + x.total, 0);
  const payout = gives.reduce((n, x) => n + x.total, 0);
  const net = cost - payout;
  const fund = spendable.find((p) => p.kind === "party" && p.id !== payer.id);
  const canSplit = payer.kind === "character" && !!fund && net > 0;
  const fundPays = canSplit ? Math.floor((net * Number(share)) / 100) : 0;
  const available = toCopper(payer.coins);
  const dShort = net - fundPays > available;
  const fundShort = !!fund && fundPays > toCopper(fund.coins);
  const out = gets.some((x) => x.short) || gives.some((x) => x.short);
  const missing = gets.length + gives.length !== basket.length;
  const netText = net > 0 ? `You pay ${formatCopper(net - fundPays)}` : net < 0 ? `You receive ${formatCopper(-net)}` : "Even trade";
  const blocked = busy || locked || readinessLocked || !basket.length || dShort || fundShort || out || missing;
  const drop = (item: BasketItem) => setBasket(basket.filter((x) => x !== item));
  async function agree() {
    if (blocked) return;
    setBusy(true);
    setError("");
    try {
      const batchId = action.commandId;
      // Sales first, so their coin can pay for the purchases; the fund's share arrives before them.
      const commands: CommandRequest[] = [
        ...gives.map((x, i) => ({
          id: subCommandId(batchId, `sell-${i}`),
          kind: "sell" as const,
          holdingId: x.holding.id,
          shopId: shop.id,
          quantity: x.item.qty,
          expect: { unit: x.unit },
        })),
        ...(fundPays && fund
          ? [
              {
                id: subCommandId(batchId, "fund"),
                kind: "give" as const,
                fromId: fund.id,
                toId: payer.id,
                copper: fundPays,
                holdingId: null,
                quantity: 0,
              },
            ]
          : []),
        ...gets.map((x, i) => ({
          id: subCommandId(batchId, `buy-${i}`),
          kind: "buy" as const,
          stockId: x.line.id,
          purseId: payer.id,
          quantity: x.item.qty,
          expect: { unit: x.unit, name: x.line.name },
        })),
      ];
      const outcome = await economy.shopBasket(batchId, commands);
      action.renew();
      setBasket([]);
      setDone(mutationNotice(outcome, gets.length ? "Purchase recorded." : "Sale recorded."));
    } catch (e) {
      setError(e instanceof Error ? e.message : "The basket could not be agreed. Nothing was charged.");
    } finally {
      setBusy(false);
    }
  }
  if (done)
    return (
      <Modal open title={done} onOpenChange={(open) => !open && onClose()}>
        <p role="status" className="sr-only">
          {done}
        </p>
        <AppLink className="tap-link inline-flex min-h-11 items-center text-sm" href="/party?section=funds">
          Open inventory & ledger
        </AppLink>
        <Button className="mt-2 w-full" onClick={onClose}>
          Done
        </Button>
      </Modal>
    );
  const row = (key: string, name: string, qty: number, total: number, item: BasketItem, short: boolean) => (
    <li key={key} className="flex items-center gap-3 py-2">
      <span className="min-w-0 flex-1">
        <span className="block truncate">
          {qty} × {name}
        </span>
        {short ? <span className="block text-negative">Not enough stock. Refresh and choose a smaller quantity.</span> : null}
      </span>
      <span className="shrink-0">{formatCopper(total)}</span>
      <button type="button" className="price-why-toggle" aria-label={`Remove ${name} from the basket`} onClick={() => drop(item)}>
        Remove
      </button>
    </li>
  );
  return (
    <Modal open title="Basket" onOpenChange={(open) => !open && onClose()}>
      <p className="text-sm text-muted">
        {shop.name} · {payer.name}
      </p>
      {gets.length ? (
        <>
          <p className="mt-3 text-sm text-muted">You get</p>
          <ul className="mt-1 divide-y divide-border border-y border-border text-sm">
            {gets.map((x) => row(x.line.id, x.line.name, x.item.qty, x.total, x.item, x.short))}
          </ul>
        </>
      ) : null}
      {gives.length ? (
        <>
          <p className="mt-3 text-sm text-muted">You give</p>
          <ul className="mt-1 divide-y divide-border border-y border-border text-sm">
            {gives.map((x) => row(x.holding.id, x.holding.name, x.item.qty, x.total, x.item, x.short))}
          </ul>
        </>
      ) : null}
      {missing ? <p className="mt-2 text-sm text-negative">An item in the basket is no longer available. Remove it to continue.</p> : null}
      {canSplit ? (
        <>
          <p className="mt-3 text-sm text-muted">Party fund pays part</p>
          <Pills label="Party fund share" value={share} onChange={setShare} options={SHARES} />
          {fundPays ? (
            <p className="mt-1 text-sm text-muted">
              {fund!.name} pays {formatCopper(fundPays)}
              {fundShort ? ". The party fund does not hold that much." : "."}
            </p>
          ) : null}
        </>
      ) : null}
      <p className="mt-3 flex items-baseline justify-between font-display text-xl" aria-live="polite">
        <span>{netText}</span>
      </p>
      <p className="text-sm text-muted">
        Available {formatCopper(available)}; afterward {formatCopper(available - (net - fundPays))}.
      </p>
      <FinanceReadiness />
      {error ? (
        <p role="alert" className="mt-2 text-sm text-negative">
          {error}
        </p>
      ) : null}
      <div className="mt-3 flex gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button className="flex-1" disabled={blocked} onClick={() => void agree()}>
          {shop.closed ? "Closed · browsing only" : dShort ? "Not enough coin" : `Agree · ${netText}`}
        </Button>
      </div>
    </Modal>
  );
}
