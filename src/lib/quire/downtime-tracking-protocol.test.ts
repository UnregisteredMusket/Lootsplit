// Tabletop protocol 35 (owner, 2026-12-04): an NPC's "Track downtime hours" reaches only current
// clients; older apps keep the stored choice when they save the NPC.
import test from "node:test";
import assert from "node:assert/strict";
import { emptyCloudTable, type CloudSeat, type CloudTable } from "./cloud.ts";
import { applyCommand } from "./commands.ts";
import { readJournal } from "./journal.ts";
import { fromCopper } from "./money.ts";
import { readWorld, type Npc } from "./world-schema.ts";
import { projectRecord } from "./session-records.ts";
import {
  CURRENT_TABLETOP_PROTOCOL,
  DOWNTIME_TRACKING_PROTOCOL,
  hasDowntimeTracking,
  tableForProtocol,
  tabletopResponse,
} from "./tabletop-protocol.ts";

const dm: CloudSeat = { id: "dm", token: "", name: "DM", role: "dm", purseIds: [] };
const squire: Npc = {
  id: "squire",
  name: "Squire",
  description: "",
  locationId: "here",
  visible: true,
  barterAllowed: false,
  controllerPurseId: null,
  downtimeTracked: true,
};
function fixture(withReport = false): CloudTable {
  const t: CloudTable = {
    ...emptyCloudTable(),
    purses: [{ id: "squire", name: "Squire", kind: "character", control: "npc", nonParty: true, coins: fromCopper(0) }],
    journal: readJournal(undefined),
  };
  t.journal!.market = {
    ...(t.journal!.market as object),
    locations: [{ id: "here", kind: "region", parentId: null, name: "Coast", description: "" }],
    currentLocationId: null,
  } as never;
  t.journal!.world = readWorld({ npcs: [squire] });
  // An archived report's snapshot (only its text matters to the protocol pass).
  if (withReport)
    t.journal!.reports = [{ id: "r1", snapshot: JSON.stringify({ journal: { world: { npcs: [squire] } } }) } as never];
  return t;
}

test("protocol 35 introduced downtime tracking; current clients declare a later protocol", () => {
  assert.equal(DOWNTIME_TRACKING_PROTOCOL, 35);
  assert.ok(CURRENT_TABLETOP_PROTOCOL >= DOWNTIME_TRACKING_PROTOCOL);
});

test("protocols 0-34 receive NPCs and archived snapshots without the choice", () => {
  const t = fixture(true);
  assert.ok(hasDowntimeTracking(t));
  for (const protocol of [11, 31, 34]) {
    const old = tableForProtocol(t, protocol);
    assert.equal(old.journal!.world!.npcs[0]!.downtimeTracked, undefined, `protocol ${protocol}`);
    assert.ok(!old.journal!.reports![0]!.snapshot.includes("downtimeTracked"), `protocol ${protocol} report`);
    const response = tabletopResponse({ table: t, draft: "[]" }, protocol);
    assert.equal(JSON.stringify(response.table).includes("downtimeTracked"), false, `protocol ${protocol} response`);
  }
  assert.equal(tableForProtocol(t, 35).journal!.world!.npcs[0]!.downtimeTracked, true);
  assert.equal(tabletopResponse({ table: t, draft: "[]" }, 35).table.journal!.world!.npcs[0]!.downtimeTracked, true);
  // The stored table is untouched.
  assert.equal(t.journal!.world!.npcs[0]!.downtimeTracked, true);
});

test("an older app's NPC save keeps the stored choice; a current one can change it", () => {
  const t = fixture();
  const legacy = { ...squire, description: "Keen" };
  delete legacy.downtimeTracked;
  const before = { ...squire };
  delete before.downtimeTracked;
  const saved = applyCommand(t, dm, { id: "save-old", kind: "npc-save", before, npc: legacy } as never);
  assert.equal(saved.journal!.world!.npcs[0]!.description, "Keen");
  assert.equal(saved.journal!.world!.npcs[0]!.downtimeTracked, true);
  const off = applyCommand(saved, dm, {
    id: "save-new",
    kind: "npc-save",
    before: saved.journal!.world!.npcs[0]!,
    npc: { ...saved.journal!.world!.npcs[0]!, downtimeTracked: false },
  } as never);
  assert.equal(off.journal!.world!.npcs[0]!.downtimeTracked, false);
});

test("an older app with a staged save carrying the choice is asked to finish on the website", () => {
  const draft = JSON.stringify([{ id: "x", kind: "npc-save", before: squire, npc: squire }]);
  assert.throws(() => tabletopResponse({ table: fixture(), draft }, 34), /unfinished actions/);
  assert.doesNotThrow(() => tabletopResponse({ table: fixture(), draft }, 35));
});

test("players never receive the DM's tracking choice", () => {
  const t = fixture();
  const player: CloudSeat = { id: "p", token: "", name: "P", role: "player", purseIds: [] };
  const view = projectRecord(t, player);
  assert.equal(JSON.stringify(view).includes("downtimeTracked"), false);
  assert.equal(JSON.stringify(projectRecord(t, dm)).includes("downtimeTracked"), true);
});
