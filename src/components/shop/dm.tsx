import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { AppLink } from "@/components/app-link";
import { FantasyIcon } from "@/components/fantasy-icon";
import { CatalogStockPicker } from "@/components/shop-stock-manager";
import { Button, Field, Modal, TextInput } from "@/components/ui";
import { purchaseUndoable, showActionReceipt } from "@/lib/quire/action-receipt";
import { useEconomy } from "@/lib/quire/economy-context";
import { formatCopper, parsePrice } from "@/lib/quire/money";
import { mutationNotice } from "@/lib/quire/mutation-outcome";
import type { LedgerLine, Shop, StockLine } from "@/lib/quire/types";
import { useDraftGuard } from "@/lib/quire/use-draft-guard";
import { shopAsking } from "@/lib/quire/vendors";
import { ShopStockGroups } from "./stock-list";

const QUANTITY_ERROR = "Enter a whole quantity of zero or more, or leave it blank for unlimited stock.";

/** "" → unlimited (null); a whole number of zero or more; anything else → undefined. */
function parseQuantity(text: string): number | null | undefined {
  const raw = text.trim();
  if (raw === "") return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 0 ? n : undefined;
}

/**
 * The DM's Shop inventory: what the shop holds and asks. A row opens the item to change its name,
 * price and quantity or to remove it; New item and Add from catalog add stock.
 */
export function DmInventory({ shop, lines }: { shop: Shop; lines: StockLine[] }) {
  const [editing, setEditing] = useState("");
  const [adding, setAdding] = useState<"" | "new" | "catalog">("");
  const line = lines.find((l) => l.id === editing);
  return (
    <>
      <ShopStockGroups
        lines={lines}
        tools={
          <>
            <div className="mt-3 flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={() => setAdding("new")}>
                New item
              </Button>
              <Button variant="secondary" className="flex-1" onClick={() => setAdding("catalog")}>
                Add from catalog
              </Button>
            </div>
            <p className="mt-2 text-sm text-muted">Open an item to change its name, price and quantity, or to remove it.</p>
          </>
        }
        renderRow={(row) => (
          <li key={row.id} className="shop-row" style={row.quantity === 0 ? { opacity: 0.55 } : undefined}>
            <button
              type="button"
              className="flex w-full items-center gap-3 py-3 text-left"
              aria-label={`Edit ${row.name}`}
              onClick={() => setEditing(row.id)}
            >
              <FantasyIcon entry={row} size={32} className="shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{row.name}</span>
                <span className="block truncate text-sm text-muted">
                  {row.quantity === null ? "Unlimited" : row.quantity === 0 ? "Sold out" : `${row.quantity} left`} ·{" "}
                  {row.rarity}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block font-semibold">{formatCopper(row.copper)}</span>
                <span className="block text-sm text-muted">sells at {formatCopper(shopAsking(shop, row.copper))}</span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-lead" aria-hidden="true" />
            </button>
          </li>
        )}
      />
      {line ? <StockEditor key={line.id} shop={shop} line={line} onClose={() => setEditing("")} /> : null}
      {adding === "new" ? <NewItem shop={shop} onClose={() => setAdding("")} /> : null}
      <Modal open={adding === "catalog"} title="Add from catalog" onOpenChange={(open) => !open && setAdding("")}>
        {adding === "catalog" ? (
          <CatalogStockPicker key={`catalog-${shop.id}`} shop={shop} bare onAdded={() => setAdding("")} />
        ) : null}
      </Modal>
    </>
  );
}

function StockEditor({ shop, line, onClose }: { shop: Shop; line: StockLine; onClose: () => void }) {
  const { editStock, deleteStock } = useEconomy();
  // The values the form opened with: each save sends them as the edit's baseline, so an edit made
  // against a sold or repriced line is refused rather than writing old stock or an old price back.
  const [base] = useState({ name: line.name, copper: line.copper, quantity: line.quantity });
  const [name, setName] = useState(line.name);
  const [price, setPrice] = useState(formatCopper(line.copper));
  const [qty, setQty] = useState(line.quantity === null ? "" : String(line.quantity));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState(false);
  const copper = parsePrice(price);
  const quantity = parseQuantity(qty);
  const dirty = name.trim() !== base.name || copper !== base.copper || quantity !== base.quantity;
  useDraftGuard(dirty, "shop item");
  async function save() {
    const typed = name.trim();
    if (!typed || copper === null) return setError(`Enter a price for ${typed || "this item"}, such as 2 gp or 15 cp.`);
    if (quantity === undefined) return setError(QUANTITY_ERROR);
    setBusy(true);
    setError("");
    try {
      let saved = true;
      if (typed !== base.name) saved = (await editStock(line.id, { field: "name", shown: base.name, value: typed })) && saved;
      if (saved && copper !== base.copper)
        saved = await editStock(line.id, { field: "copper", shown: base.copper, value: copper });
      if (saved && quantity !== base.quantity)
        saved = await editStock(line.id, { field: "quantity", shown: base.quantity, value: quantity });
      if (saved) onClose();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open title={removing ? `Remove ${line.name}?` : line.name} onOpenChange={(open) => !open && onClose()}>
      {removing ? (
        <>
          <p>This removes the item from this shop. It stays in the catalog.</p>
          <div className="mt-3 flex gap-2">
            <Button variant="secondary" onClick={() => setRemoving(false)}>
              Cancel
            </Button>
            <Button variant="danger" className="flex-1" onClick={() => void deleteStock(line.id).then(onClose)}>
              Remove
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-muted">{shop.name}</p>
          <Field label="Good">
            <TextInput aria-label="Good" value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Field label="Price">
              <TextInput aria-label="Price" value={price} placeholder="2 gp" onChange={(event) => setPrice(event.target.value)} />
            </Field>
            <Field label="Quantity" hint="Blank if unlimited.">
              <TextInput
                aria-label="Quantity, blank if unlimited"
                inputMode="numeric"
                value={qty}
                onChange={(event) => setQty(event.target.value)}
              />
            </Field>
          </div>
          {copper !== null ? (
            <p className="mt-2 text-sm text-muted">
              Sells at {Math.round(shop.sellRate * 100)}%: {formatCopper(shopAsking(shop, copper))} · {line.rarity}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="mt-2 text-sm text-negative">
              {error}
            </p>
          ) : null}
          <button type="button" className="tap-link mt-2 inline-flex min-h-11 items-center text-sm text-muted" onClick={() => setRemoving(true)}>
            Remove item
          </button>
          <div className="mt-2 flex gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button className="flex-1" disabled={busy || !dirty} onClick={() => void save()}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}

function NewItem({ shop, onClose }: { shop: Shop; onClose: () => void }) {
  const { addStock } = useEconomy();
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [qty, setQty] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useDraftGuard(!!name || !!price || !!qty, "shop item");
  return (
    <Modal open title="New item" onOpenChange={(open) => !open && onClose()}>
      <form
        className="flex flex-col gap-2"
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          const copper = parsePrice(price);
          if (!name.trim() || copper === null)
            return setError(`Enter a price for ${name.trim() || "this item"}, such as 2 gp or 15 cp.`);
          const quantity = parseQuantity(qty);
          if (quantity === undefined) return setError("Choose a whole quantity of zero or more, or leave blank for unlimited.");
          setBusy(true);
          setError("");
          setNotice("");
          try {
            const result = await addStock(shop.id, name.trim(), copper, quantity);
            setNotice(mutationNotice(result, "Item added."));
            setName("");
            setPrice("");
            setQty("");
          } catch (e) {
            setError(e instanceof Error ? e.message : "Item save failed. Your draft is retained.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="New item">
          <TextInput value={name} onChange={(event) => setName(event.target.value)} aria-label="New item" />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Price">
            <TextInput value={price} onChange={(event) => setPrice(event.target.value)} placeholder="2 gp" aria-label="New price" />
          </Field>
          <Field label="Quantity" hint="Blank if unlimited.">
            <TextInput value={qty} onChange={(event) => setQty(event.target.value)} aria-label="New quantity" />
          </Field>
        </div>
        {error ? <p role="alert">{error}</p> : null}
        {notice ? <p role="status">{notice}</p> : null}
        <div className="mt-1 flex gap-2">
          <Button variant="secondary" onClick={onClose}>
            {notice ? "Done" : "Cancel"}
          </Button>
          <Button type="submit" className="flex-1" disabled={busy}>
            Add item
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** This shop's trades from the ledger, newest first, with Undo where the ledger void can apply. */
export function ShopActivity({ shop }: { shop: Shop }) {
  const { ledger, purses, undoPurchase } = useEconomy();
  const [shown, setShown] = useState(25);
  const lines = ledger.filter((l) => l.shopId === shop.id).sort((a, b) => b.at - a.at);
  const voided = (line: LedgerLine) =>
    ledger.some((l) => l.reversalOf === line.id || l.summary.includes("(void:" + line.id + ")"));
  return (
    <section aria-label="Activity">
      <p className="mt-4 text-sm text-muted">
        Purchases and sales at this shop. Undo returns the coins and the shop stock.
      </p>
      {!lines.length ? <p className="mt-3 text-sm text-muted">No activity at this shop yet.</p> : null}
      <ul className="mt-3 divide-y divide-border border-y border-border">
        {lines.slice(0, shown).map((line) => {
          const undoable = !!purchaseUndoable(ledger, line.id, "dm");
          const gone = voided(line) || !!line.reversalOf;
          return (
            <li key={line.id} className="flex items-center gap-3 py-3" style={gone ? { opacity: 0.55 } : undefined}>
              <span className="min-w-0 flex-1">
                <span className="block">{line.summary}</span>
                <span className="block truncate text-sm text-muted">
                  {purses.find((p) => p.id === line.purseId)?.name ?? "Account"} · {new Date(line.at).toLocaleString()}
                </span>
              </span>
              <span className={`shrink-0 font-semibold ${line.copper < 0 ? "text-negative" : "text-positive"}`}>
                {line.copper < 0 ? "−" : "+"}
                {formatCopper(Math.abs(line.copper))}
              </span>
              {undoable ? (
                <Button variant="secondary" className="shrink-0" onClick={() => void undoPurchase(line.id)}>
                  Undo
                </Button>
              ) : !gone && !line.reversalOf ? (
                <Button
                  variant="ghost"
                  className="shrink-0"
                  onClick={() =>
                    showActionReceipt({ title: line.copper < 0 ? "Purchase receipt" : "Sale receipt", commandId: line.id })
                  }
                >
                  View receipt
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {lines.length > shown ? (
        <Button variant="secondary" className="mt-3" onClick={() => setShown(shown + 25)}>
          Show 25 more of {lines.length - shown}
        </Button>
      ) : null}
      <AppLink className="settings-link mt-4" href="/party?section=funds">
        Open inventory & ledger →
      </AppLink>
    </section>
  );
}
