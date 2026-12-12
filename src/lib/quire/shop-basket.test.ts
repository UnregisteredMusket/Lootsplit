// Shop basket (page overhaul, 2026-12): several `buy` and `sell` commands, and the `give` that
// moves the party fund's share to the buyer, agreed together on this device. They run through the
// same `applyCommandBatch` a shared room uses (differential: equal results), all apply or none do
// (copper conserved), a retry of the same basket is a no-op, a reused basket ID for different
// items is refused, and a player seat cannot spend an account it does not control.
import "./commands.ts";
import assert from "node:assert/strict";
import test from "node:test";
import "fake-indexeddb/auto";
import { emptyCloudTable, type CloudTable } from "./cloud.ts";
import { applyCommandBatch, type Command, type CommandRequest } from "./commands.ts";
import { readJournal } from "./journal.ts";
import { DM_SEAT, setSeat } from "./table.ts";
import { applyCloudTable, economySnapshot, executeShopBasket } from "./economy.ts";

const coins = (gp: number) => ({ cp: 0, sp: 0, ep: 0, gp, pp: 0 });
const copper = (c: { cp: number; sp: number; ep: number; gp: number; pp: number }) =>
  c.cp + 10 * c.sp + 50 * c.ep + 100 * c.gp + 1000 * c.pp;
const campaign = (): CloudTable => ({
  ...emptyCloudTable(),
  purses: [
    { id: "fund", name: "Party fund", kind: "party", coins: coins(100) },
    { id: "aria", name: "Aria", kind: "character", coins: coins(10) },
    { id: "bram", name: "Bram", kind: "character", coins: coins(10) },
  ] as CloudTable["purses"],
  holdings: [
    { id: "gem", purseId: "aria", name: "Garnet", kind: "item", quantity: 2, unitCopper: 1000, notes: "" },
  ] as CloudTable["holdings"],
  shops: [
    { id: "shop", name: "Stall", keeper: "", place: "", notes: "", sellRate: 1, buyRate: 0.5, wealth: "modest", category: "mixed", priceScale: 1 },
  ] as CloudTable["shops"],
  stock: [
    { id: "rope", shopId: "shop", name: "Rope", copper: 100, baseCopper: 100, quantity: 5, notes: "", rarity: "common" },
    { id: "lamp", shopId: "shop", name: "Lamp", copper: 500, baseCopper: 500, quantity: 1, notes: "", rarity: "common" },
  ] as CloudTable["stock"],
  journal: readJournal({}),
});
const basket = (lampQuantity = 1): CommandRequest[] => [
  { id: "b-sell", kind: "sell", holdingId: "gem", shopId: "shop", quantity: 1, expect: { unit: 500 } },
  { id: "b-fund", kind: "give", fromId: "fund", toId: "aria", copper: 200, holdingId: null, quantity: 0 },
  { id: "b-rope", kind: "buy", stockId: "rope", purseId: "aria", quantity: 2, expect: { unit: 100, name: "Rope" } },
  { id: "b-lamp", kind: "buy", stockId: "lamp", purseId: "aria", quantity: lampQuantity, expect: { unit: 500, name: "Lamp" } },
] as CommandRequest[];
const totals = (t: Pick<CloudTable, "purses" | "stock" | "holdings" | "ledger">) => ({
  aria: copper(t.purses.find((p) => p.id === "aria")!.coins),
  fund: copper(t.purses.find((p) => p.id === "fund")!.coins),
  rope: t.stock.find((s) => s.id === "rope")!.quantity,
  lamp: t.stock.find((s) => s.id === "lamp")!.quantity,
  garnets: t.holdings.find((h) => h.id === "gem")?.quantity ?? 0,
  ledger: t.ledger.length,
});

test("a basket applies every purchase, sale and fund share together, as the shared engine does", async () => {
  setSeat(DM_SEAT);
  await applyCloudTable(campaign());
  await executeShopBasket("basket-1", basket());
  const device = totals(await economySnapshot());
  // 10 gp + 5 gp (garnet at 50%) + 2 gp from the fund − 2 gp rope − 5 gp lamp = 10 gp.
  assert.deepEqual(device, { aria: 1000, fund: 9800, rope: 3, lamp: 0, garnets: 1, ledger: device.ledger });
  const shared = applyCommandBatch(campaign(), { id: "dm", token: "", name: "DM", role: "dm", purseIds: [] }, basket() as Command[]);
  assert.deepEqual(device, totals(shared), "the device and the shared engine agree");
  assert.ok(device.ledger >= 5, "each part keeps its own ledger lines");

  // Replay: the same basket ID with the same items changes nothing.
  await executeShopBasket("basket-1", basket());
  assert.deepEqual(totals(await economySnapshot()), device);
  // The same ID for different items is refused.
  await assert.rejects(executeShopBasket("basket-1", basket().slice(0, 1)), /already used for a different action/);
  assert.deepEqual(totals(await economySnapshot()), device);
});

test("a basket is all or nothing: one refused item leaves coins, stock and items untouched", async () => {
  setSeat(DM_SEAT);
  await applyCloudTable(campaign());
  const before = totals(await economySnapshot());
  await assert.rejects(executeShopBasket("basket-2", basket(2)), /Not enough stock/);
  assert.deepEqual(totals(await economySnapshot()), before);
  // A changed price is refused the same way.
  const repriced = basket().map((c) => (c.id === "b-rope" ? { ...c, expect: { unit: 90, name: "Rope" } } : c)) as CommandRequest[];
  await assert.rejects(executeShopBasket("basket-3", repriced), /The price changed/);
  assert.deepEqual(totals(await economySnapshot()), before);
});

test("only buy, sell and give can be in a basket, and a player cannot spend another account", async () => {
  setSeat(DM_SEAT);
  await applyCloudTable(campaign());
  const before = totals(await economySnapshot());
  await assert.rejects(
    executeShopBasket("basket-4", [{ id: "x", kind: "restock", shopId: "shop", quantity: 5 }] as CommandRequest[]),
    /Not a shop basket/,
  );
  await assert.rejects(executeShopBasket("basket-5", []), /Not a shop basket/);
  setSeat({ role: "player", purseIds: ["bram"], shopIds: ["shop"], openedAt: 1 });
  try {
    // Bram's player: Aria's garnet, the party fund and Aria's purse are not theirs to move.
    await assert.rejects(executeShopBasket("basket-6", basket()));
    await assert.rejects(
      executeShopBasket("basket-7", [
        { id: "p-fund", kind: "give", fromId: "fund", toId: "bram", copper: 200, holdingId: null, quantity: 0 },
        { id: "p-rope", kind: "buy", stockId: "rope", purseId: "bram", quantity: 1, expect: { unit: 100, name: "Rope" } },
      ] as CommandRequest[]),
    );
  } finally {
    setSeat(DM_SEAT);
  }
  assert.deepEqual(totals(await economySnapshot()), before);
});
