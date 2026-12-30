/**
 * The finished characters the free builder page keeps on a device (review, 2026-12-28).
 *
 * Before, the page kept one character under `lootsplit.public-builder.last.v1`: Build another
 * removed it, and a reload forgot which account character it was, so saving again made a
 * duplicate. Now it keeps a shelf: each entry is a sheet with, when it came from or went to the
 * account, that character's id and revision, and whether this device has changes the account
 * doesn't. Nothing here is sent anywhere.
 */
import { sheetSchema, type PlaySheet } from "../characters/model.mjs";

export const LOCAL_KEY = "lootsplit.public-builder.characters.v1";
/** The single-character key of the first version, read once and carried onto the shelf. */
export const LEGACY_KEY = "lootsplit.public-builder.last.v1";
/** Characters kept at once. A full shelf refuses a new one and says so; it never drops an old one. */
export const LOCAL_LIMIT = 30;
/** The id of the one character the earlier page kept, once it is carried onto the shelf. */
const CARRIED_OVER = "kept-before-2026-12-28";

export type LocalCharacter = {
  key: string;
  sheet: PlaySheet;
  updatedAt: number;
  /** The account character this is a copy of, and the revision this device last saw. */
  account?: { id: string; revision: number };
  /** This device has changes the account doesn't. */
  unsaved?: boolean;
  /** The account's copy moved on while this device had unsaved changes. */
  stale?: boolean;
};
export type AccountCopy = { id: string; revision: number; sheet: PlaySheet };
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function entry(raw: unknown): LocalCharacter | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<LocalCharacter>;
  const sheet = sheetSchema.safeParse(r.sheet);
  if (!sheet.success || typeof r.key !== "string" || !r.key) return null;
  const account = r.account && typeof r.account.id === "string" && Number.isSafeInteger(r.account.revision) ? { id: r.account.id, revision: r.account.revision } : undefined;
  return {
    key: r.key,
    sheet: sheet.data as PlaySheet,
    updatedAt: Number.isFinite(r.updatedAt) ? Number(r.updatedAt) : 0,
    ...(account ? { account } : {}),
    ...(r.unsaved ? { unsaved: true } : {}),
    ...(r.stale ? { stale: true } : {}),
  };
}

/** The shelf, newest first. `available` is false when the device's storage can't be read. */
export function readLocal(store: Store | undefined | null): { list: LocalCharacter[]; available: boolean } {
  if (!store) return { list: [], available: false };
  try {
    const raw = store.getItem(LOCAL_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    const list = (Array.isArray(parsed) ? parsed : []).map(entry).filter((c): c is LocalCharacter => !!c);
    // The one character an earlier version kept: it joins the shelf; its old key is removed
    // only once the shelf holding it has been written.
    const legacy = store.getItem(LEGACY_KEY);
    if (legacy) {
      const sheet = sheetSchema.safeParse(JSON.parse(legacy));
      if (sheet.success && !list.some((c) => JSON.stringify(c.sheet) === JSON.stringify(sheet.data))) list.unshift({ key: CARRIED_OVER, sheet: sheet.data as PlaySheet, updatedAt: Date.now() });
      if (!sheet.success || writeLocal(store, list)) store.removeItem(LEGACY_KEY);
    }
    return { list: list.sort((a, b) => b.updatedAt - a.updatedAt), available: true };
  } catch {
    return { list: [], available: false };
  }
}

/** Write the shelf. False when the device refuses (blocked or full): the caller says so. */
export function writeLocal(store: Store | undefined | null, list: LocalCharacter[]): boolean {
  if (!store) return false;
  try {
    if (list.length) store.setItem(LOCAL_KEY, JSON.stringify(list));
    else store.removeItem(LOCAL_KEY);
    return true;
  } catch {
    return false;
  }
}

/**
 * The shelf brought in line with the account's characters. A device copy without changes
 * follows the account (a newer revision replaces it). A device copy with changes is never
 * overwritten: if the account moved on meanwhile it is marked stale and the player chooses.
 * A copy whose account character is gone becomes a device-only character. Returns the same
 * array when nothing changed.
 */
export function reconciled(list: LocalCharacter[], account: AccountCopy[]): LocalCharacter[] {
  let changed = false;
  const next = list.map((c) => {
    if (!c.account) return c;
    const theirs = account.find((a) => a.id === c.account!.id);
    if (!theirs) {
      changed = true;
      const { account: _gone, stale: _stale, unsaved: _unsaved, ...rest } = c;
      return rest;
    }
    if (theirs.revision === c.account.revision) {
      if (!c.stale) return c;
      changed = true;
      const { stale: _stale, ...rest } = c;
      return rest;
    }
    changed = true;
    return c.unsaved ? { ...c, stale: true } : { ...c, sheet: theirs.sheet, account: { id: theirs.id, revision: theirs.revision } };
  });
  return changed ? next : list;
}
