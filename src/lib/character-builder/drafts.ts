/**
 * Unfinished characters, kept on the device (review, 2026-12-28: "I selected Human, opened the
 * class step and reloaded. The live page returned to step 1 with no choice retained").
 *
 * A draft is a versioned snapshot of the builder's decisions and where the player was. Several
 * are kept, so starting a second character never costs the first; nothing here is sent
 * anywhere. Storage can be missing or full (private windows, blocked storage): every function
 * says so instead of pretending, and a draft can always leave as a file.
 */
import { blankBuild, upgradeBuild, type CharacterBuild } from "./rules.ts";

export const DRAFTS_KEY = "lootsplit.builder.drafts.v1";
/** The format marker of a draft file (Download draft file / Open a character file). */
export const DRAFT_FORMAT = "lootsplitter-builder-draft";
export const DRAFT_VERSION = 1;
/** Drafts kept at once. A full shelf refuses a new draft and says so; it never drops an old one. */
export const DRAFT_LIMIT = 20;

export type BuilderDraft = {
  format: typeof DRAFT_FORMAT;
  v: typeof DRAFT_VERSION;
  id: string;
  /** Milliseconds since the epoch of the last change. */
  updatedAt: number;
  /** The step to reopen at. */
  step: string;
  mode: "steps" | "quick";
  /** What the list shows: "Mira · Dwarf · Fighter 3 · 2024 rules". */
  label: string;
  build: CharacterBuild;
};
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const usable = (store: Store | undefined | null): store is Store => !!store;
const sameChoice = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Whether anything has been decided yet (an untouched builder is not a draft). */
export function hasDecisions(build: CharacterBuild): boolean {
  const blank = blankBuild();
  return (Object.keys(blank) as (keyof CharacterBuild)[]).some((k) => k !== "edition" && k !== "sources" && !sameChoice(build[k], blank[k])) || !!build.spellbook || !!build.story;
}

/** A draft read from storage or a file, or null when it isn't one this version understands. */
export function parseDraft(raw: unknown): BuilderDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Partial<BuilderDraft>;
  if (d.format !== DRAFT_FORMAT || d.v !== DRAFT_VERSION || typeof d.id !== "string" || !d.id) return null;
  // A version 1 build (level 1, one class key) or a version 2 build (a list of classes).
  const b = d.build as { v?: unknown; classes?: unknown; classKey?: unknown } | undefined;
  if (!b || typeof b !== "object") return null;
  if (!(b.v === 2 && Array.isArray(b.classes)) && !(b.v === 1 && typeof b.classKey === "string")) return null;
  try {
    return {
      format: DRAFT_FORMAT,
      v: DRAFT_VERSION,
      id: d.id.slice(0, 80),
      updatedAt: Number.isFinite(d.updatedAt) ? Number(d.updatedAt) : 0,
      step: typeof d.step === "string" ? d.step.slice(0, 40) : "rules",
      mode: d.mode === "quick" ? "quick" : "steps",
      label: typeof d.label === "string" ? d.label.slice(0, 200) : "",
      build: upgradeBuild(b as Parameters<typeof upgradeBuild>[0]),
    };
  } catch {
    return null;
  }
}

/** The drafts on this device, newest first. `available` is false when storage can't be read. */
export function readDrafts(store: Store | undefined | null): { drafts: BuilderDraft[]; available: boolean } {
  if (!usable(store)) return { drafts: [], available: false };
  try {
    const raw = store.getItem(DRAFTS_KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    const drafts = (Array.isArray(list) ? list : []).map(parseDraft).filter((d): d is BuilderDraft => !!d);
    return { drafts: drafts.sort((a, b) => b.updatedAt - a.updatedAt), available: true };
  } catch {
    return { drafts: [], available: false };
  }
}

export type DraftSave = "saved" | "full" | "unavailable";
/**
 * Keep a draft (a new one, or the newer state of one already kept). "full" when the shelf holds
 * DRAFT_LIMIT other drafts; "unavailable" when the device refuses the write. Other drafts are
 * never touched.
 */
export function saveDraft(store: Store | undefined | null, draft: BuilderDraft): DraftSave {
  const { drafts, available } = readDrafts(store);
  if (!available || !usable(store)) return "unavailable";
  const others = drafts.filter((d) => d.id !== draft.id);
  if (others.length >= DRAFT_LIMIT) return "full";
  try {
    store.setItem(DRAFTS_KEY, JSON.stringify([draft, ...others]));
    return "saved";
  } catch {
    return "unavailable";
  }
}

/** Remove one draft (finished, or discarded after the player confirmed). */
export function discardDraft(store: Store | undefined | null, id: string): boolean {
  const { drafts, available } = readDrafts(store);
  if (!available || !usable(store)) return false;
  try {
    const rest = drafts.filter((d) => d.id !== id);
    if (rest.length) store.setItem(DRAFTS_KEY, JSON.stringify(rest));
    else store.removeItem(DRAFTS_KEY);
    return true;
  } catch {
    return false;
  }
}

/** A draft as a file's contents: the same record, so a file and the shelf can never disagree. */
export const draftFile = (draft: BuilderDraft) => draft;
