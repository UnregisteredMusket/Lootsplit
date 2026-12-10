import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { accountSessionKnown, signedInAccountRequest } from "@/lib/account/client";
import { compassScreens, defaultDial, normalizeDial, type CompassScreen } from "@/lib/quire/compass";

/**
 * The compass dial's six shortcuts. They follow the account (owner, 2026-12-09): a signed-in
 * visitor's dial is read from and saved to their account, per role; this device keeps a copy so
 * the dial is right at once and still works signed out or offline.
 */
type Role = "dm" | "player";
type Saved = { dial: string[]; revision: number };
const key = (role: Role) => `lootsplit.compass-dial.v1.${role}`;
const state: Record<Role, { ids: string[] | null; revision: number; synced: boolean }> = {
  dm: { ids: null, revision: 0, synced: false },
  player: { ids: null, revision: 0, synced: false },
};
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

function readDevice(role: Role): string[] {
  try {
    return normalizeDial(JSON.parse(window.localStorage.getItem(key(role)) || "null"), role === "dm");
  } catch {
    return normalizeDial(null, role === "dm");
  }
}
function keep(role: Role, ids: string[]) {
  state[role].ids = normalizeDial(ids, role === "dm");
  try {
    window.localStorage.setItem(key(role), JSON.stringify(state[role].ids));
  } catch {
    /* Blocked storage keeps the dial for this page only. */
  }
  notify();
}
const same = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

/** Read the account's dial once per page; a dial made on this device before signing in is sent up. */
async function sync(role: Role) {
  const entry = state[role];
  if (entry.synced || !accountSessionKnown()) return;
  entry.synced = true;
  try {
    const saved = await signedInAccountRequest<Saved>(`compass-dial?role=${role}`);
    entry.revision = saved.revision;
    const device = entry.ids ?? readDevice(role);
    if (saved.revision > 0) {
      if (!same(saved.dial, device)) keep(role, saved.dial);
    } else if (!same(device, defaultDial(role === "dm"))) {
      const first = await signedInAccountRequest<Saved>("compass-dial", { role, revision: 0, dial: device });
      entry.revision = first.revision;
    }
  } catch {
    // Offline or signed out: the device copy carries on, and the next page tries again.
    entry.synced = false;
  }
}
async function push(role: Role, ids: string[]) {
  if (!accountSessionKnown()) return;
  const entry = state[role];
  try {
    const saved = await signedInAccountRequest<Saved>("compass-dial", { role, revision: entry.revision, dial: ids });
    entry.revision = saved.revision;
  } catch (error) {
    if ((error as { status?: number }).status !== 409) return;
    // Changed on another device since this page read it: that newer dial wins.
    try {
      const saved = await signedInAccountRequest<Saved>(`compass-dial?role=${role}`);
      entry.revision = saved.revision;
      keep(role, saved.dial);
    } catch {
      /* Keep the device copy. */
    }
  }
}
/** Save a new dial: at once on this device, then to the account. */
export function saveDial(dm: boolean, ids: string[]) {
  const role: Role = dm ? "dm" : "player";
  keep(role, ids);
  void push(role, state[role].ids ?? ids);
}

/** The six dial shortcuts for a role, and which one is at the pointer. */
export function useDial(dm: boolean) {
  const role: Role = dm ? "dm" : "player";
  const [mounted, setMounted] = useState(false);
  const stored = useSyncExternalStore(
    subscribe,
    () => state[role].ids,
    () => null,
  );
  const [slot, setSlot] = useState(0);
  useEffect(() => {
    if (!state[role].ids) state[role].ids = readDevice(role);
    setMounted(true);
    notify();
    void sync(role);
    // Another tab of this browser changed the dial.
    const storage = (e: StorageEvent) => {
      if (e.key !== key(role)) return;
      state[role].ids = readDevice(role);
      notify();
    };
    window.addEventListener("storage", storage);
    return () => window.removeEventListener("storage", storage);
  }, [role]);
  const ids = useMemo(() => (mounted && stored ? stored : defaultDial(dm)), [mounted, stored, dm]);
  const screens = useMemo(() => {
    const all = compassScreens(dm);
    return ids.map((id) => all.find((s) => s.id === id)).filter((s): s is CompassScreen => !!s);
  }, [ids, dm]);
  const save = useCallback((next: string[]) => saveDial(dm, next), [dm]);
  return { ids, screens, slot, setSlot, save };
}
