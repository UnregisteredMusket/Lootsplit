import test from "node:test";
import assert from "node:assert/strict";
import { DISPLAY_VIEWS } from "../quire/player-display.ts";
import { createDeckLink, retryDelay, type DeckLinkEnv, type DeckSocket } from "./link.ts";
import {
  DECK_LINK_URL,
  DECK_VIEWS,
  deckHello,
  deckStateMessage,
  parseDeckCommand,
  type DeckState,
} from "./protocol.ts";

type FakeSocket = DeckSocket & { sent: string[]; closed: boolean; url: string };
function harness(permission: "granted" | "prompt" | "denied" | "unknown" | "fails" = "granted") {
  const sockets: FakeSocket[] = [],
    timers: Array<{ run: () => void; ms: number; cleared: boolean }> = [];
  const env: DeckLinkEnv = {
    connect(url) {
      const socket: FakeSocket = {
        url,
        sent: [],
        closed: false,
        onopen: null,
        onmessage: null,
        onclose: null,
        send(data) {
          this.sent.push(data);
        },
        close() {
          this.closed = true;
        },
      };
      sockets.push(socket);
      return socket;
    },
    setTimeout(run, ms) {
      const timer = { run, ms, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimeout(timer) {
      (timer as { cleared: boolean }).cleared = true;
    },
    permission: () => (permission === "fails" ? Promise.reject(new Error("no")) : Promise.resolve(permission)),
  };
  const link = createDeckLink(env);
  const seen: string[] = [];
  link.subscribe(() => seen.push(link.status()));
  return { link, sockets, timers, seen, last: () => sockets[sockets.length - 1] };
}

test("the link's view list is the Player display's view list", () => {
  assert.deepEqual([...DECK_VIEWS], [...DISPLAY_VIEWS]);
});

test("only a well-formed view command is accepted", () => {
  for (const view of DECK_VIEWS)
    assert.deepEqual(parseDeckCommand(JSON.stringify({ type: "view", view })), { type: "view", view });
  // Extra fields are dropped, not passed on.
  assert.deepEqual(parseDeckCommand('{"type":"view","view":"party","campaign":"x","command":"buy"}'), {
    type: "view",
    view: "party",
  });
  for (const bad of [
    "",
    "view",
    "{",
    "null",
    "[]",
    '["view","map"]',
    '{"type":"view"}',
    '{"type":"view","view":"dm"}',
    '{"type":"view","view":["map"]}',
    '{"type":"buy","view":"map"}',
    '{"type":"state","view":"map","display":"live"}',
    `{"type":"view","view":"map","pad":"${"x".repeat(200)}"}`,
    42,
    null,
    undefined,
    { type: "view", view: "map" },
  ])
    assert.equal(parseDeckCommand(bad), null, String(bad));
});

test("a state message holds the view and the display state and nothing else", () => {
  const state = { view: "market", display: "live", campaign: "SECRET", purses: [1] } as unknown as DeckState;
  assert.deepEqual(JSON.parse(deckStateMessage(state)), { type: "state", view: "market", display: "live" });
  assert.deepEqual(JSON.parse(deckHello()), { type: "hello", app: "lootsplitter", protocol: 1 });
  assert.match(DECK_LINK_URL, /^ws:\/\/127\.0\.0\.1:\d+\//);
});

test("it connects by itself only when the browser would not have to ask", async () => {
  const asking = harness("prompt");
  await asking.link.start();
  assert.equal(asking.link.status(), "permission");
  assert.equal(asking.sockets.length, 0);
  // A click may ask: Connect goes ahead.
  await asking.link.start(true);
  assert.equal(asking.link.status(), "connecting");
  assert.equal(asking.last().url, DECK_LINK_URL);

  const denied = harness("denied");
  await denied.link.start();
  assert.deepEqual([denied.link.status(), denied.sockets.length], ["blocked", 0]);

  for (const answer of ["granted", "unknown", "fails"] as const) {
    const h = harness(answer);
    await h.link.start();
    assert.deepEqual([h.link.status(), h.sockets.length], ["connecting", 1], answer);
  }
});

test("on connecting it says hello and what the display is doing, then only what changes", async () => {
  const h = harness();
  h.link.report({ view: "tracker", display: "waiting" });
  await h.link.start();
  assert.deepEqual(h.last().sent, []);
  h.last().onopen?.();
  assert.equal(h.link.status(), "connected");
  assert.deepEqual(h.last().sent.map((m) => JSON.parse(m)), [
    { type: "hello", app: "lootsplitter", protocol: 1 },
    { type: "state", view: "tracker", display: "waiting" },
  ]);
  h.link.report({ view: "tracker", display: "waiting" });
  assert.equal(h.last().sent.length, 2);
  h.link.report({ view: "tracker", display: "live" });
  assert.deepEqual(JSON.parse(h.last().sent[2]), { type: "state", view: "tracker", display: "live" });
  // Starting again while connected opens nothing new.
  await h.link.start(true);
  assert.equal(h.sockets.length, 1);
});

test("commands reach the handlers; anything else is ignored", async () => {
  const h = harness();
  const got: unknown[] = [];
  const off = h.link.onCommand((c) => got.push(c));
  await h.link.start();
  h.last().onopen?.();
  h.last().onmessage?.({ data: '{"type":"view","view":"market"}' });
  h.last().onmessage?.({ data: '{"type":"view","view":"everything"}' });
  h.last().onmessage?.({ data: '{"type":"command","kind":"buy"}' });
  h.last().onmessage?.({ data: new Uint8Array([1, 2, 3]) });
  assert.deepEqual(got, [{ type: "view", view: "market" }]);
  off();
  h.last().onmessage?.({ data: '{"type":"view","view":"map"}' });
  assert.equal(got.length, 1);
});

test("while the plugin is not answering it waits longer between tries, up to 30 seconds", async () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 50].map(retryDelay), [3000, 6000, 12000, 24000, 30000, 30000, 30000]);
  const h = harness();
  await h.link.start();
  const waits: number[] = [];
  for (let i = 0; i < 6; i++) {
    h.last().onclose?.();
    assert.equal(h.link.status(), "waiting");
    const timer = h.timers[h.timers.length - 1];
    waits.push(timer.ms);
    timer.run();
    assert.equal(h.link.status(), "connecting");
  }
  assert.deepEqual(waits, [3000, 6000, 12000, 24000, 30000, 30000]);
  // Once it answers, the waiting starts from the beginning again, and the state is sent anew.
  h.link.report({ view: "party", display: "blank" });
  h.last().onopen?.();
  assert.deepEqual(JSON.parse(h.last().sent[1]), { type: "state", view: "party", display: "blank" });
  h.last().onclose?.();
  assert.equal(h.timers[h.timers.length - 1].ms, 3000);
});

test("stopping closes the connection, cancels the next try and forgets the state", async () => {
  const h = harness();
  h.link.report({ view: "map", display: "live" });
  await h.link.start();
  const first = h.last();
  first.onopen?.();
  first.onclose?.();
  const timer = h.timers[h.timers.length - 1];
  h.link.stop();
  assert.deepEqual([h.link.status(), timer.cleared], ["off", true]);
  // A late event from the old connection, or the cancelled timer firing anyway, changes nothing.
  first.onopen?.();
  first.onmessage?.({ data: '{"type":"view","view":"map"}' });
  timer.run();
  assert.equal(h.link.status(), "off");
  assert.equal(h.sockets.length, 1);

  await h.link.start();
  h.last().onopen?.();
  assert.deepEqual(JSON.parse(h.last().sent[1]), { type: "state", view: "all", display: "off" });
  const open = h.last();
  h.link.stop();
  assert.equal(open.closed, true);
  assert.deepEqual(h.seen.slice(-1), ["off"]);
});

test("stopping while the browser is still answering about permission does not connect afterwards", async () => {
  const h = harness("granted");
  const starting = h.link.start();
  h.link.stop();
  await starting;
  assert.deepEqual([h.link.status(), h.sockets.length], ["off", 0]);
});

/** Lets the link's own awaits (the permission answer) run. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

test("the connection stays open only while a part of the page holds it", async () => {
  const h = harness();
  const panel = h.link.hold();
  await settle();
  const socket = h.last();
  socket.onopen?.();
  assert.deepEqual([h.link.status(), h.sockets.length], ["connected", 1]);

  // A second holder (the owner's DM window) shares the one connection.
  const controls = h.link.hold();
  await settle();
  assert.equal(h.sockets.length, 1);
  panel();
  assert.deepEqual([h.link.status(), socket.closed], ["connected", false]);
  // Letting go twice counts once.
  panel();
  assert.equal(h.link.status(), "connected");

  controls();
  assert.deepEqual([h.link.status(), socket.closed], ["off", true]);
  // Nothing reconnects by itself afterwards.
  for (const timer of h.timers) if (!timer.cleared) timer.run();
  assert.equal(h.sockets.length, 1);
});

test("holding does not get past the browser's permission question; a click does", async () => {
  const h = harness("prompt");
  const release = h.link.hold();
  await settle();
  assert.deepEqual([h.link.status(), h.sockets.length], ["permission", 0]);
  await h.link.start(true);
  assert.deepEqual([h.link.status(), h.sockets.length], ["connecting", 1]);
  release();
  assert.deepEqual([h.link.status(), h.last().closed], ["off", true]);
});

test("after a forced stop (the account changed) a holder left over cannot reopen it; a new one can", async () => {
  const h = harness();
  const stale = h.link.hold();
  await settle();
  h.last().onopen?.();
  h.link.stop();
  assert.deepEqual([h.link.status(), h.last().closed, h.sockets.length], ["off", true, 1]);
  for (const timer of h.timers) if (!timer.cleared) timer.run();
  assert.equal(h.sockets.length, 1);

  // The owner, checked again, holds it anew.
  const fresh = h.link.hold();
  await settle();
  assert.deepEqual([h.link.status(), h.sockets.length], ["connecting", 2]);
  // The stale holder letting go does not close the fresh holder's connection.
  stale();
  assert.equal(h.link.status(), "connecting");
  fresh();
  assert.deepEqual([h.link.status(), h.last().closed], ["off", true]);
});
