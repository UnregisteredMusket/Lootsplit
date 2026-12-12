import { useState } from "react";
import { AppLink } from "@/components/app-link";
import { Disclosure } from "@/components/disclosure";
import { Button, Modal } from "@/components/ui";
import { requestConfirm } from "@/lib/quire/confirm-store";
import { useEconomy } from "@/lib/quire/economy-context";
import { formatCopper } from "@/lib/quire/money";
import { mutationNotice } from "@/lib/quire/mutation-outcome";
import type { Shop } from "@/lib/quire/types";
import { useDraftGuard } from "@/lib/quire/use-draft-guard";

/** Manual restock for one shop: adds units to every finite stock line (the `restock` command). */
export function RestockDialog({
  shop,
  onClose,
  onDone,
}: {
  shop: Shop;
  onClose: () => void;
  onDone?: (notice: string) => void;
}) {
  const { stock, commandOutcome } = useEconomy();
  const [quantity, setQuantity] = useState("5");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useDraftGuard(quantity !== "5", "manual restock");
  const added = Number(quantity);
  const valid = Number.isSafeInteger(added) && added >= 1;
  return (
    <Modal
      open
      title={`Restock ${shop.name || "shop"}`}
      onOpenChange={(open) => {
        if (open) return;
        if (quantity === "5") onClose();
        else
          void requestConfirm({ title: "Discard unsaved restock amount?", tone: "discard" }).then(
            (discard) => discard && onClose(),
          );
      }}
    >
      <p>
        Manual restock adds units to every finite stock line. Existing prices, custom stock, surplus
        and unlimited stock are preserved. Scheduled restock separately tops up to a target.
      </p>
      <label>
        Add units to each finite stock line
        <input
          type="number"
          min="1"
          max="100000"
          step="1"
          required
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
        />
      </label>
      <Disclosure variant="inline" open summary="Manual add-units preview">
        {stock
          .filter((s) => s.shopId === shop.id)
          .map((s) => (
            <p key={s.id}>
              {s.name}:{" "}
              {s.quantity === null ? "Unlimited; unchanged" : `${s.quantity} → ${s.quantity + (valid ? added : 0)}`}
            </p>
          ))}
      </Disclosure>
      {shop.merchantPurse !== undefined ? (
        <p>
          Merchant purse:{" "}
          {shop.merchantPurseRefill === undefined
            ? `${formatCopper(shop.merchantPurse)}; no refill amount set`
            : `${formatCopper(shop.merchantPurse)} → ${formatCopper(Math.max(shop.merchantPurse, shop.merchantPurseRefill))} (tops up to ${formatCopper(shop.merchantPurseRefill)}, never reduces)`}
        </p>
      ) : null}
      {error && <p role="alert">{error}</p>}
      <Button
        disabled={busy || !valid}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            const result = await commandOutcome({ kind: "restock", shopId: shop.id, quantity: added });
            onDone?.(mutationNotice(result, "Manual restock recorded."));
            onClose();
          } catch (e) {
            setError(e instanceof Error ? e.message : "Restock failed. Your amount is retained.");
          } finally {
            setBusy(false);
          }
        }}
      >
        Add units & restock
      </Button>
      <AppLink href="/features/shops">Review scheduled top-up settings</AppLink>
    </Modal>
  );
}
