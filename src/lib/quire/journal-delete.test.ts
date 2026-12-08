// Deleting journal entries (owner, 2026-12-08): the DM any entry, everyone else only entries they
// wrote; all or nothing. Invented campaign data only.
import "./commands.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { applyCommand } from "./commands.ts";
import { emptyCloudTable, type CloudSeat, type CloudTable } from "./cloud.ts";
import { readJournal } from "./journal.ts";
import { projectRecord } from "./session-records.ts";

const coins = () => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
const dm: CloudSeat = { id: "dm", token: "", name: "DM", role: "dm", purseIds: [] };
const aria: CloudSeat = { id: "seat-aria", token: "", name: "A", role: "player", purseIds: ["aria"] };
const bram: CloudSeat = { id: "seat-bram", token: "", name: "B", role: "player", purseIds: ["bram"] };

function campaign(): CloudTable {
  return {
    ...emptyCloudTable(),
    purses: [
      { id: "fund", name: "Party fund", kind: "party", coins: coins() },
      { id: "aria", name: "Aria", kind: "character", coins: coins() },
      { id: "bram", name: "Bram", kind: "character", coins: coins() },
    ],
    journal: readJournal({ sessions: [{ id: "s1", name: "Session 1", startedAt: 1 }] }),
  };
}
const note = (id: string, visibility: "dm" | "party" | "player", purseId = "") => ({
  id,
  kind: "journal-note" as const,
  title: `Entry ${id}`,
  text: "Something happened at the mill.",
  visibility,
  purseId,
  reportIds: [],
});
const ids = (t: CloudTable) => (t.journal?.entries ?? []).map((e) => e.id);

test("the DM deletes any entries; players only their own; all or nothing", () => {
  let t = campaign();
  t = applyCommand(t, dm, note("dm-secret", "dm"));
  t = applyCommand(t, dm, note("dm-party", "party"));
  t = applyCommand(t, aria, note("aria-own", "player", "aria"));
  t = applyCommand(t, aria, note("aria-party", "party", "aria"));
  t = applyCommand(t, bram, note("bram-own", "player", "bram"));
  // Aria can't delete the DM's or Bram's entries, and a mixed list deletes nothing.
  for (const entryIds of [["dm-party"], ["bram-own"], ["aria-own", "bram-own"], ["no-such-entry"]])
    assert.throws(() => applyCommand(t, aria, { id: `x-${entryIds.join()}`, kind: "journal-delete", entryIds }), /only journal entries you wrote\. Nothing was deleted/);
  assert.equal(ids(t).length, 5);
  assert.throws(() => applyCommand(t, aria, { id: "dup", kind: "journal-delete", entryIds: ["aria-own", "aria-own"] }), /once/);
  t = applyCommand(t, aria, { id: "del-aria", kind: "journal-delete", entryIds: ["aria-own", "aria-party"] });
  assert.deepEqual(ids(t), ["dm-secret", "dm-party", "bram-own"]);
  // The DM can delete any entry, including a player's private one.
  t = applyCommand(t, dm, { id: "del-dm", kind: "journal-delete", entryIds: ["dm-secret", "bram-own"] });
  assert.deepEqual(ids(t), ["dm-party"]);
  // Seats sharing one device are all "local": a player there still can't delete the DM's entries.
  const local = { ...aria, id: "local" };
  let d = applyCommand(campaign(), { ...dm, id: "local" }, note("dm-local", "party"));
  d = applyCommand(d, local, note("aria-local", "party", "aria"));
  assert.throws(() => applyCommand(d, local, { id: "x", kind: "journal-delete", entryIds: ["dm-local"] }), /only journal entries you wrote/);
  assert.doesNotThrow(() => applyCommand(d, local, { id: "y", kind: "journal-delete", entryIds: ["aria-local"] }));
  const events = (t.journal?.events ?? []).filter((e) => /journal entr/.test(e.summary));
  assert.deepEqual(events.map((e) => [e.summary, e.dmOnly]), [["2 journal entries were deleted.", true], ["2 journal entries were deleted.", true]]);
  // The DM-only activity lines are not sent to players.
  assert.equal(JSON.stringify(projectRecord(t, bram)).includes("journal entries were deleted"), false);
});

test("deleting a session recap lets the DM post it again", () => {
  let t = campaign();
  const recap = { ...note("recap:s1", "party") };
  t = applyCommand(t, dm, recap);
  assert.throws(() => applyCommand(t, dm, { ...recap, id: "recap:s1" }), /already shared/);
  t = applyCommand(t, dm, { id: "del-recap", kind: "journal-delete", entryIds: ["recap:s1"] });
  assert.doesNotThrow(() => applyCommand(t, dm, recap));
});
