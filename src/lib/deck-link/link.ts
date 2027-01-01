/**
 * The window's side of the Stream Deck link (protocol.ts). No browser globals here, so the
 * connection rules are unit-tested; browser.ts supplies the real WebSocket and timers.
 */
import {
  DECK_LINK_URL,
  deckHello,
  deckStateMessage,
  parseDeckCommand,
  type DeckCommand,
  type DeckState,
} from "./protocol.ts";

/**
 * - off: the link is not wanted on this device.
 * - permission: the browser will ask before this site may reach a program on this computer, and
 *   it asks only after a click, so the link waits for Connect.
 * - blocked: the browser was told never to allow it.
 * - connecting / waiting: trying now / will try again shortly (the plugin is not running).
 * - connected: the plugin answered.
 */
export type DeckLinkStatus = "off" | "permission" | "blocked" | "connecting" | "waiting" | "connected";
export type DeckSocket = {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
};
export type DeckLinkEnv = {
  connect(url: string): DeckSocket;
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
  /** The browser's answer for reaching this computer; "unknown" when it has no such permission. */
  permission(): Promise<"granted" | "prompt" | "denied" | "unknown">;
};

const OFF: DeckState = { view: "all", display: "off" };
/** Seconds before each new try while the plugin is not answering: 3, 6, 12, 24, then every 30. */
export const retryDelay = (attempt: number) => Math.min(30, 3 * 2 ** Math.min(attempt, 4)) * 1000;

export function createDeckLink(env: DeckLinkEnv) {
  let wanted = false,
    status: DeckLinkStatus = "off",
    socket: DeckSocket | null = null,
    timer: unknown = null,
    attempt = 0,
    state: DeckState = OFF,
    generation = 0,
    holders = 0;
  const listeners = new Set<() => void>(),
    handlers = new Set<(command: DeckCommand) => void>();
  function set(next: DeckLinkStatus) {
    if (status === next) return;
    status = next;
    for (const listener of [...listeners]) listener();
  }
  function drop() {
    if (timer !== null) env.clearTimeout(timer);
    timer = null;
    const old = socket;
    socket = null;
    if (old) {
      old.onopen = old.onmessage = old.onclose = null;
      try {
        old.close();
      } catch {
        // Already closed.
      }
    }
  }
  function open() {
    drop();
    if (!wanted) return;
    set("connecting");
    let next: DeckSocket;
    try {
      next = env.connect(DECK_LINK_URL);
    } catch {
      return again();
    }
    socket = next;
    next.onopen = () => {
      if (socket !== next) return;
      attempt = 0;
      set("connected");
      next.send(deckHello());
      next.send(deckStateMessage(state));
    };
    next.onmessage = (event) => {
      if (socket !== next) return;
      const command = parseDeckCommand(event.data);
      if (command) for (const handler of [...handlers]) handler(command);
    };
    next.onclose = () => {
      if (socket !== next) return;
      socket = null;
      again();
    };
  }
  function again() {
    if (!wanted) return;
    set("waiting");
    timer = env.setTimeout(open, retryDelay(attempt++));
  }
  const link = {
    status: () => status,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /**
     * Follow the plugin. From a click (`asked`), connect now: the browser may show its permission
     * question. Otherwise connect only when the browser would not need to ask.
     */
    async start(asked = false) {
      wanted = true;
      if (status === "connected" || status === "connecting") return;
      const mine = ++generation;
      if (!asked) {
        const permission = await env.permission().catch(() => "unknown" as const);
        if (mine !== generation || !wanted) return;
        if (permission === "denied" || permission === "prompt") {
          drop();
          return set(permission === "denied" ? "blocked" : "permission");
        }
      }
      attempt = 0;
      open();
    },
    stop() {
      wanted = false;
      generation++;
      drop();
      state = OFF;
      set("off");
    },
    /**
     * A part of the page that needs the link while it is on screen (the owner's Site owner panel,
     * his DM window's Player display controls). Following starts with the first and the
     * connection closes when the last lets go, so no window keeps one it has no use for.
     * Returns the way to let go.
     */
    hold() {
      holders++;
      let held = true;
      void link.start();
      return () => {
        if (!held) return;
        held = false;
        if (--holders === 0) link.stop();
      };
    },
    /** What the Player display is doing; sent now if connected, and again on every reconnect. */
    report(next: DeckState) {
      if (next.view === state.view && next.display === state.display) return;
      state = { view: next.view, display: next.display };
      if (status === "connected") socket?.send(deckStateMessage(state));
    },
    onCommand(handler: (command: DeckCommand) => void) {
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
      };
    },
  };
  return link;
}
export type DeckLink = ReturnType<typeof createDeckLink>;
