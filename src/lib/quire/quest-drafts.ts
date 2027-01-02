/**
 * Unsaved quest edits, kept for the DM (desktop review Q01). List, Connections and choosing another
 * quest are navigation, not an instruction to discard: the editor is removed and made again each
 * time, and what was typed used to go with it. A draft is now kept by campaign and quest (or "new"
 * for a quest not yet saved) until it is saved or the DM discards it, and comes back when the quest
 * is opened again, after a reload too.
 *
 * Where it lives (docs/FOOTPRINT.md, place 2, the device): this tab's session storage, under a key
 * that names the campaign and the DM role, so another campaign, a player seat or another person's
 * tab never reads it. It holds DM notes and hidden objectives, so it is never sent anywhere and
 * ends with the tab. At most QUEST_DRAFT_LIMIT drafts are stored; more than that, or a device that
 * refuses the write, stay in memory for this visit.
 */
import { activeCampaignId } from "./campaign-context.ts";
import type { QuestDraft } from "./quests-schema.ts";

export type KeptQuestDraft = {
  draft: QuestDraft;
  /** The quest's revision when these edits were made; null for a quest not yet saved. */
  revision: number | null;
  /** When it was last kept (ms since epoch). */
  at: number;
};
export type KeptQuestDrafts = Readonly<Record<string, KeptQuestDraft>>;
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** The key a quest not yet saved is kept under. Quest ids are UUIDs, so it cannot be one. */
export const NEW_QUEST_DRAFT = "new";
export const QUEST_DRAFT_LIMIT = 12;

export const questDraftsKey = (campaign = activeCampaignId()) => `quire.quest-drafts.v1.${campaign}.dm`;

/** Nothing kept: one shared object, so a screen that reads it is not redrawn for nothing. */
export const NO_QUEST_DRAFTS: KeptQuestDrafts = Object.freeze({});
const EMPTY = NO_QUEST_DRAFTS;
const memory = new Map<string, KeptQuestDrafts>();
const listeners = new Set<() => void>();

const sessionStore = (): Store | null => {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null; // storage blocked (a private window): memory only
  }
};

/** A stored record is used only if it still has the shape the editor needs; anything else is left out. */
function usable(value: unknown): value is KeptQuestDraft {
  if (!value || typeof value !== "object") return false;
  const kept = value as Partial<KeptQuestDraft>;
  const d = kept.draft as Partial<QuestDraft> | undefined;
  return (
    !!d &&
    typeof d === "object" &&
    typeof d.title === "string" &&
    typeof d.summary === "string" &&
    Array.isArray(d.locationIds) &&
    Array.isArray(d.markers) &&
    Array.isArray(d.areas) &&
    Array.isArray(d.objectives) &&
    d.objectives.every((o) => !!o && typeof o.id === "string" && typeof o.text === "string") &&
    (kept.revision === null || Number.isSafeInteger(kept.revision)) &&
    typeof kept.at === "number"
  );
}

/** The drafts kept under `key`: this visit's, or what the tab stored before a reload. */
export function keptQuestDrafts(key: string, store: Store | null = sessionStore()): KeptQuestDrafts {
  const held = memory.get(key);
  if (held) return held;
  let read: KeptQuestDrafts = EMPTY;
  try {
    const raw = store?.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
      read = Object.freeze(Object.fromEntries(Object.entries(parsed as Record<string, unknown>).filter(([, v]) => usable(v)))) as KeptQuestDrafts;
  } catch {
    // Unreadable storage: start with nothing kept rather than fail the screen.
  }
  memory.set(key, read);
  return read;
}

function write(key: string, next: KeptQuestDrafts, store: Store | null) {
  memory.set(key, next);
  try {
    // The newest drafts are stored; older ones past the limit stay in memory for this visit.
    const stored = Object.entries(next)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, QUEST_DRAFT_LIMIT);
    if (stored.length) store?.setItem(key, JSON.stringify(Object.fromEntries(stored)));
    else store?.removeItem(key);
  } catch {
    // The device refused the write: kept in memory for this visit.
  }
  for (const listener of listeners) listener();
}

/** Keep (or replace) the unsaved edits of one quest. */
export function keepQuestDraft(key: string, id: string, kept: KeptQuestDraft, store: Store | null = sessionStore()) {
  const before = keptQuestDrafts(key, store);
  const was = before[id];
  if (was && was.revision === kept.revision && JSON.stringify(was.draft) === JSON.stringify(kept.draft)) return;
  write(key, Object.freeze({ ...before, [id]: kept }), store);
}

/** Forget one quest's kept edits: they were saved, or the DM chose to discard them. */
export function dropQuestDraft(key: string, id: string, store: Store | null = sessionStore()) {
  const before = keptQuestDrafts(key, store);
  if (!(id in before)) return;
  const next = { ...before };
  delete next[id];
  write(key, Object.keys(next).length ? Object.freeze(next) : EMPTY, store);
}

export function subscribeQuestDrafts(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Tests only: forget what this module holds in memory, as a reload does. */
export function forgetQuestDraftMemory() {
  memory.clear();
}
