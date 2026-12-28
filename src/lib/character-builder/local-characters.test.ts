import assert from "node:assert/strict";
import test from "node:test";
import { blankSheet, sheetSchema, type PlaySheet } from "../characters/model.mjs";
import { LEGACY_KEY, LOCAL_KEY, readLocal, reconciled, writeLocal, type LocalCharacter } from "./local-characters.ts";

function memory(fail: "read" | "write" | "" = "") {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => {
      if (fail === "read") throw new Error("blocked");
      return data.get(k) ?? null;
    },
    setItem: (k: string, v: string) => {
      if (fail === "write") throw new Error("quota");
      data.set(k, v);
    },
    removeItem: (k: string) => void data.delete(k),
  };
}
const sheet = (name: string, patch: Partial<PlaySheet> = {}) => sheetSchema.parse({ ...blankSheet(), name, ...patch }) as PlaySheet;
const local = (key: string, name: string, extra: Partial<LocalCharacter> = {}): LocalCharacter => ({ key, sheet: sheet(name), updatedAt: 1, ...extra });

test("several characters are kept, with the account identity each one had", () => {
  const store = memory();
  assert.equal(writeLocal(store, [local("a", "Mira", { account: { id: "acc-1", revision: 4 } }), local("b", "Tov", { updatedAt: 9 })]), true);
  const { list, available } = readLocal(store);
  assert.equal(available, true);
  assert.deepEqual(list.map((c) => [c.key, c.sheet.name, c.account]), [["b", "Tov", undefined], ["a", "Mira", { id: "acc-1", revision: 4 }]]);
});

test("the character an earlier version kept joins the shelf once, and nothing is lost if the write fails", () => {
  const store = memory();
  store.data.set(LEGACY_KEY, JSON.stringify(sheet("Old Faithful")));
  assert.deepEqual(readLocal(store).list.map((c) => c.sheet.name), ["Old Faithful"]);
  assert.equal(store.data.has(LEGACY_KEY), false, "carried over, then removed");
  assert.deepEqual(readLocal(store).list.map((c) => c.sheet.name), ["Old Faithful"], "not added twice");
  // A device that refuses the write keeps the old record where it was.
  const stuck = memory("write");
  stuck.data.set(LEGACY_KEY, JSON.stringify(sheet("Still Here")));
  assert.deepEqual(readLocal(stuck).list.map((c) => c.sheet.name), ["Still Here"]);
  assert.equal(stuck.data.has(LEGACY_KEY), true);
});

test("storage that fails is reported; damaged entries are left out, not guessed at", () => {
  assert.deepEqual(readLocal(undefined), { list: [], available: false });
  assert.equal(readLocal(memory("read")).available, false);
  assert.equal(writeLocal(memory("write"), [local("a", "Mira")]), false);
  const store = memory();
  store.data.set(LOCAL_KEY, JSON.stringify([local("ok", "Mira"), { key: "bad", sheet: { nonsense: true } }, "x"]));
  assert.deepEqual(readLocal(store).list.map((c) => c.key), ["ok"]);
});

test("an untouched device copy follows the account; a changed one is never overwritten, only marked", () => {
  const list = [
    local("same", "Same", { account: { id: "1", revision: 2 } }),
    local("behind", "Behind", { account: { id: "2", revision: 2 } }),
    local("mine", "Mine (edited here)", { account: { id: "3", revision: 2 }, unsaved: true }),
    local("gone", "Deleted in the account", { account: { id: "4", revision: 1 }, unsaved: true }),
    local("device", "Device only"),
  ];
  const account = [
    { id: "1", revision: 2, sheet: sheet("Same") },
    { id: "2", revision: 5, sheet: sheet("Behind, newer in the account") },
    { id: "3", revision: 3, sheet: sheet("Mine, as the account has it") },
  ];
  const next = reconciled(list, account);
  const by = Object.fromEntries(next.map((c) => [c.key, c]));
  assert.equal(by.same, list[0], "unchanged entries are the same objects");
  assert.equal(by.behind!.sheet.name, "Behind, newer in the account");
  assert.deepEqual(by.behind!.account, { id: "2", revision: 5 });
  assert.equal(by.mine!.sheet.name, "Mine (edited here)", "the device's changes stay");
  assert.equal(by.mine!.stale, true);
  assert.deepEqual(by.mine!.account, { id: "3", revision: 2 }, "the revision this device saw, so a save is refused as stale, not forced");
  assert.equal(by.gone!.account, undefined);
  assert.equal(by.gone!.sheet.name, "Deleted in the account", "the sheet itself is kept on the device");
  assert.equal(by.device, list[4]);
  // Nothing to do: the very same array comes back.
  const settled = [local("same", "Same", { account: { id: "1", revision: 2 } })];
  assert.equal(reconciled(settled, account), settled);
  // Once the account and the device agree again, the stale mark goes.
  assert.equal(reconciled([local("x", "X", { account: { id: "1", revision: 2 }, stale: true, unsaved: true })], account)[0]!.stale, undefined);
});
