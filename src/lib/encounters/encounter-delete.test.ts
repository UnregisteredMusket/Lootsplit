// Encounters back to draft and deleted (owner, 2026-12-08: "Encounters can be saved to drafts or
// deleted"), on the device (local.ts) and the shared Worker (cloudflare/encounters.mjs), with the
// same rules: awarded encounters stay, a repeat delete is a success, back to draft removes the loot
// that concluding took from loot tables. Invented data only.
import "../quire/commands.ts";
import assert from "node:assert/strict";
import test from "node:test";
import "fake-indexeddb/auto";
import { localEncounterRequest } from "./local.ts";
import { blankEncounter, blankLoot } from "./model.mjs";
import { applyCloudTable } from "../quire/economy.ts";
import { emptyCloudTable, type CloudTable } from "../quire/cloud.ts";
import { readJournal } from "../quire/journal.ts";
import { DM_SEAT, setSeat } from "../quire/table.ts";

const coins = () => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
const campaign = (): CloudTable => ({
  ...emptyCloudTable(),
  purses: [
    { id: "party", name: "Fund", kind: "party", coins: coins() },
    { id: "aria", name: "Aria", kind: "character", coins: coins() },
  ],
  journal: readJournal({}),
});
function draft() {
  const e = blankEncounter();
  e.name = "Bandits at the ford";
  e.loot = [{ ...blankLoot(), id: "l1", name: "Lantern", quantity: 1, unitCopper: 500, purseId: "aria" }];
  e.tables = [
    {
      id: "t1",
      name: "Pockets",
      selected: 0,
      entries: [
        { weight: 1, loot: { ...blankLoot(), id: "x1", name: "Copper ring", quantity: 1, unitCopper: 100, purseId: "aria" } },
        { weight: 1, loot: { ...blankLoot(), id: "x2", name: "Bone dice", quantity: 1, unitCopper: 10, purseId: "aria" } },
      ],
    },
  ] as never;
  return e;
}
type Detail = { status: string; revision: number; body: { loot: { name: string }[] } };

async function exercise(call: <T>(path: string, body: Record<string, unknown>) => Promise<T>, code: string) {
  const id = crypto.randomUUID();
  const { id: made } = await call<{ id: string }>("/create", { id, code });
  await call("/save", { id: made, revision: 0, encounter: draft() });
  await call("/start", { id: made, revision: 1 });
  await call("/conclude", { id: made, revision: 2 });
  let d = await call<Detail>("/detail", { id: made });
  assert.equal(d.status, "review");
  assert.deepEqual(d.body.loot.map((l) => l.name), ["Lantern", "Copper ring"]);
  await call("/to-draft", { id: made, revision: d.revision });
  d = await call<Detail>("/detail", { id: made });
  assert.equal(d.status, "draft");
  assert.deepEqual(d.body.loot.map((l) => l.name), ["Lantern"], "table loot is resolved again on the next conclude");
  await assert.rejects(call("/delete", { id: made, revision: d.revision + 5 }), /changed/);
  await call("/delete", { id: made, revision: d.revision });
  await assert.rejects(call("/detail", { id: made }), /not found/i);
  // A repeat after a lost answer is the same success.
  assert.deepEqual(await call("/delete", { id: made }), { id: made, deleted: true });
  // Awarded encounters stay.
  const kept = await call<{ id: string }>("/create", { id: crypto.randomUUID(), code });
  await call("/save", { id: kept.id, revision: 0, encounter: { ...draft(), tables: [] } });
  await call("/conclude", { id: kept.id, revision: 1 });
  await call("/award", { id: kept.id, revision: 2 });
  await assert.rejects(call("/delete", { id: kept.id }), /awarded/);
  await assert.rejects(call("/to-draft", { id: kept.id, revision: 3 }), /awarded/);
}

test("device: back to draft, delete, repeat delete, awarded stays", async () => {
  setSeat(DM_SEAT);
  await applyCloudTable(campaign());
  await exercise((path, body) => localEncounterRequest("encounters" + path, body), "device");
});

test("shared campaign: the same rules on the Worker", async () => {
  const { handleEncounters } = await import(new URL("../../../cloudflare/encounters.mjs", import.meta.url).href);
  const { localAccountDb } = await import(new URL("../../../scripts/account-dev-db.mjs", import.meta.url).href);
  const db = localAccountDb();
  await db.prepare("INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES (?,?,?,0,0,0)").bind("dm", "dm", "dm@example.com").run();
  const room = {
    code: "FORDS",
    revision: 1,
    turn: 0,
    live: true,
    seats: [{ id: "dmseat", token: "dm-token", role: "dm", name: "DM", purseIds: [] }],
    table: { ...campaign(), journal: {} },
    drafts: {},
  };
  await db.prepare("INSERT INTO campaign_rooms (code,revision,body) VALUES (?,1,?)").bind("FORDS", JSON.stringify(room)).run();
  await db.prepare("INSERT INTO library_members VALUES (?,?,?,?,?,0,0)").bind("dm", "FORDS", "dmseat", "dm-token", "Fords").run();
  await exercise((path, body) => handleEncounters(db, "dm", "encounters" + path, body), "FORDS");
  db.close();
});
