/**
 * Library → Update from an index workbook (DM only; index-workbook-update.ts). The DM chooses a
 * filled-in campaign index (.xlsx), reviews every addition and what was kept, and applies the ones
 * ticked through the usual DM saves. Planning starts from the campaign as it is now, so applying
 * again (or after a stop) only offers what is still missing.
 */
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "./ui";
import { useEconomy } from "@/lib/quire/economy-context";
import { economySnapshot } from "@/lib/quire/economy";
import { readMarketLocations } from "@/lib/quire/shop-locations";
import { questsOf } from "@/lib/quire/quests";
import { questDraft } from "@/lib/quire/quest-view";
import { readXlsx } from "@/lib/quire/quest-import";
import { planIndexUpdate, type IndexChange, type IndexPlan } from "@/lib/quire/index-workbook-update";
import { useDraftGuard } from "@/lib/quire/use-draft-guard";
import type { CommandRequest } from "@/lib/quire/commands";
import { BOOK_CATEGORIES, bookPacks } from "@/lib/quire/index-book-entries";
import { resourceFingerprint } from "@/lib/quire/resource-packs";

type Group = Exclude<IndexChange["kind"], "book-entry"> | (typeof BOOK_CATEGORIES)[number];
const groupOf = (c: IndexChange): Group => (c.kind === "book-entry" ? c.group : c.kind);
const labels: Record<Group, string> = {
  ...(Object.fromEntries(BOOK_CATEGORIES.map((c) => [c, c])) as Record<(typeof BOOK_CATEGORIES)[number], string>),
  "new-place": "New places",
  "new-npc": "New NPCs",
  "new-shop": "New shops",
  "new-quest": "New quests",
  place: "Places",
  npc: "NPCs",
  shop: "Shops",
  quest: "Quests",
};
const BOOK_HINT = "Added to one resource pack, Index workbook: book entries. Only you see it: Library search (Records & imported data) and, for monsters, the encounter builder's Imported campaign creatures.";
const hints: Partial<Record<Group, string>> = {
  "new-npc": "Hidden from players until you reveal them.",
  "new-quest": "Only you see them until you share them.",
  ...Object.fromEntries(BOOK_CATEGORIES.map((c) => [c, BOOK_HINT])),
};
type Saved = Exclude<IndexChange, { kind: "shop" } | { kind: "new-shop" } | { kind: "book-entry" }>;
/** New records a change points at: a place's parent, an NPC's or shop's place, a quest's giver, places and earlier quests. */
function needs(c: IndexChange): string[] {
  if (c.kind === "new-place" || c.kind === "place") return c.after.parentId ? [c.after.parentId] : [];
  if (c.kind === "new-npc") return [c.npc.locationId];
  if (c.kind === "new-shop") return c.shop.locationId ? [c.shop.locationId] : [];
  if (c.kind === "new-quest" || c.kind === "quest") return [...(c.draft.giverNpcId ? [c.draft.giverNpcId] : []), ...c.draft.locationIds, ...(c.draft.after ?? []).map((a) => a.questId)];
  return [];
}
/** At most this many saves, or this much JSON, in one shared-room batch (the room takes 100, 2 MB). */
const BATCH_ACTIONS = 40;
const BATCH_BYTES = 600_000;
const clip = (s: string, n = 160) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** `file`: a workbook handed over by Import files (import-files.tsx), reviewed here without the chooser. */
export function IndexWorkbookUpdate({ file, onDone }: { file?: File; onDone?: () => void } = {}) {
  const { commandOutcome, commandBatch, updateShop, createShop, ready } = useEconomy();
  const [plan, setPlan] = useState<IndexPlan | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  useDraftGuard(!!plan || !!busy, "index workbook update");
  const key = (c: IndexChange) => `${c.kind}:${c.id}`;
  const groups = useMemo(() => {
    const out = new Map<Group, IndexChange[]>();
    for (const c of plan?.changes ?? []) out.set(groupOf(c), [...(out.get(groupOf(c)) ?? []), c]);
    return [...out];
  }, [plan]);
  const chosen = (plan?.changes ?? []).filter((c) => !off.has(key(c)));

  const read = async (file: File) => {
    setError("");
    setPlan(null);
    setOff(new Set());
    try {
      if (!/\.xlsx$/i.test(file.name) || file.size > 30_000_000) throw Error("Choose an index workbook (.xlsx, up to 30 MB).");
      setBusy("Reading the workbook…");
      const tables = await readXlsx(await file.arrayBuffer());
      // Planned from the campaign as stored now, not from what this screen last showed.
      const t = await economySnapshot();
      const next = planIndexUpdate(tables, {
        market: readMarketLocations(t.journal?.market),
        npcs: t.journal?.world?.npcs ?? [],
        shops: t.shops,
        quests: questsOf(t),
        draftOf: questDraft,
        library: t.journal?.resourceLibrary,
      });
      if (!next.sheets.length)
        throw Error(
          `This workbook has no Places, NPCs, Shops or Quests sheet with a heading row (Place, NPC, Shop, Quest), and no ${BOOK_CATEGORIES.join(", ")} sheet.`,
        );
      setPlan(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The workbook could not be read.");
    } finally {
      setBusy("");
    }
  };

  useEffect(() => {
    if (file && ready) void read(file);
    // Read once per handed-over file.
  }, [file, ready]);

  const apply = async () => {
    if (!plan || busy) return;
    let done = 0;
    setError("");
    const fresh = new Map(plan.changes.filter((c) => c.kind.startsWith("new-")).map((c) => [c.id, c]));
    const unticked = new Set(plan.changes.filter((c) => off.has(key(c))).map((c) => c.id));
    const missing = chosen.flatMap((c) => needs(c).filter((id) => fresh.has(id) && unticked.has(id)).map((id) => `${c.name} needs ${fresh.get(id)!.name}`));
    if (missing.length) {
      setError(`Tick these too, or untick what needs them: ${[...new Set(missing)].slice(0, 8).join("; ")}.`);
      return;
    }
    // Shared rooms allow 120 quick submits, then 30 a minute: hundreds of saves one at a time
    // were refused partway (owner, 2026-12-09: only 29 of 456 descriptions landed). Places, NPCs
    // and quests now go together in batches; each batch is all-or-nothing.
    const request = (c: Saved): CommandRequest[] =>
      (c.kind === "new-place"
        ? [{ id: crypto.randomUUID(), kind: "market-location", locationId: c.id, before: null, after: c.after }]
        : c.kind === "new-npc"
          ? [{ id: crypto.randomUUID(), kind: "npc-create", npc: c.npc, copper: 0, inventory: [] }]
          : c.kind === "new-quest"
            ? [
                { id: c.id, kind: "quest-save", questId: null, revision: null, quest: c.draft },
                ...(c.close ? [{ id: crypto.randomUUID(), kind: "quest-close", questId: c.id, revision: 0, status: c.close, message: false }] : []),
              ]
            : c.kind === "place"
              ? [{ id: crypto.randomUUID(), kind: "market-location", locationId: c.id, before: c.before, after: c.after }]
              : c.kind === "npc"
                ? [{ id: crypto.randomUUID(), kind: "npc-save", before: c.before, npc: c.after }]
                : [{ id: crypto.randomUUID(), kind: "quest-save", questId: c.id, revision: c.revision, quest: c.draft }]) as never;
    try {
      // A new shop's place and a new quest's giver may be new too: places, NPCs and quests go first.
      const commands = chosen.filter((c): c is Saved => c.kind !== "shop" && c.kind !== "new-shop" && c.kind !== "book-entry");
      for (let at = 0; at < commands.length; ) {
        const batch: Saved[] = [];
        let bytes = 0;
        while (at < commands.length && batch.length < BATCH_ACTIONS) {
          const size = JSON.stringify(request(commands[at]!)).length;
          if (batch.length && bytes + size > BATCH_BYTES) break;
          batch.push(commands[at++]!);
          bytes += size;
        }
        setBusy(`Adding ${done + 1}–${done + batch.length} of ${chosen.length}`);
        const inputs = batch.flatMap(request);
        try {
          await commandBatch(crypto.randomUUID(), inputs);
        } catch (e) {
          // On this device (no shared room) only finance batches exist; saves here are unlimited.
          if (!(e instanceof Error && /Not a finance command batch/.test(e.message))) throw e;
          for (const input of inputs) await commandOutcome(input);
          done += batch.length;
          continue;
        }
        done += batch.length;
      }
      for (const c of chosen) {
        if (c.kind !== "new-shop") continue;
        setBusy(`Adding ${done + 1} of ${chosen.length}: ${c.name}`);
        await createShop(c.shop);
        done++;
      }
      for (const c of chosen) {
        if (c.kind !== "shop") continue;
        setBusy(`Adding ${done + 1} of ${chosen.length}: ${c.name}`);
        // The shop save reports a refusal with a message rather than throwing: check it landed.
        await updateShop(c.after);
        const saved = (await economySnapshot()).shops.find((s) => s.id === c.id);
        if (saved?.keeper !== c.after.keeper || saved?.notes !== c.after.notes) throw Error(`${c.name} was not saved`);
        done++;
      }
      // Category-sheet rows: one DM-only resource pack (split only past the pack limits).
      const book = chosen.flatMap((c) => (c.kind === "book-entry" ? [c.entry] : []));
      for (const pack of book.length ? bookPacks(book) : []) {
        setBusy(`Adding ${done + 1}–${done + pack.entries.length} of ${chosen.length}: book entries`);
        const before = resourceFingerprint((await economySnapshot()).journal?.resourceLibrary);
        await commandOutcome({ kind: "resource-pack-import", before, pack });
        done += pack.entries.length;
      }
      toast.success(`${done} ${done === 1 ? "entry" : "entries"} added or updated from the workbook.`);
      setPlan(null);
      onDone?.();
    } catch (e) {
      setError(
        `${done} of ${chosen.length} updated, then: ${e instanceof Error ? e.message : "a save failed"}. Choose the workbook again to add what is still missing.`,
      );
    } finally {
      setBusy("");
    }
  };

  return (
    <section className={file ? "space-y-3" : "mt-6 space-y-3"} aria-label={file ? `Review ${file.name}` : "Update from an index workbook"}>
      {!file && (
        <>
          <h2>Update from an index workbook</h2>
          <p className="text-sm text-muted">
            Bring back a filled-in campaign index (sheets Places, NPCs, Shops and Quests, and any of the book sheets Monsters, Magic Items, Classes, Species, Spells, Backgrounds, Feats, Equipment, Rules and Conditions). Names the campaign doesn't have yet are added: new NPCs stay hidden from players and new quests stay with you. For names it has, only what is missing is added: empty descriptions, keepers and quest text are
            filled, and new notes, sources and quest details go into DM notes. Nothing you wrote is replaced. Lines marked "players read this" (place descriptions, NPC descriptions and lines, shop keepers and notes, quest text and a quest's places) are seen by players once they can see that place, NPC, shop or quest; NPC and quest DM notes stay with you. Review every change before it is saved: check the books and entries in the preview before importing. Your campaign index stays separate from the public rules list.
          </p>
          <label className="block text-sm">
            Index workbook (.xlsx)
            <input
              className="mt-1 block w-full text-sm"
              aria-label="Index workbook"
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={!!busy || !ready}
              onChange={(e) => {
                const chosen = e.target.files?.[0];
                e.target.value = "";
                if (chosen) void read(chosen);
              }}
            />
          </label>
        </>
      )}
      {busy && <p role="status">{busy}</p>}
      {error && (
        <p role="alert" className="text-danger whitespace-pre-wrap break-words">
          {error}
        </p>
      )}
      {plan && (
        <div className="space-y-3 border border-border rounded-sm p-3" aria-label="Index workbook review">
          <p role="status">
            {plan.changes.length ? `${chosen.length} of ${plan.changes.length} entries to add or update` : "Nothing is missing: the campaign already holds everything in this workbook."}
            {plan.skipped.length ? ` · ${plan.skipped.length} not changed` : ""}
          </p>
          {groups.map(([kind, rows]) => (
            <details key={kind} open={groups.length === 1}>
              <summary>
                {labels[kind]}: {rows.filter((c) => !off.has(key(c))).length} of {rows.length}
              </summary>
              {hints[kind] && <p className="text-sm text-muted mt-1">{hints[kind]}</p>}
              <label className="block text-sm mt-1">
                <input
                  type="checkbox"
                  checked={rows.every((c) => !off.has(key(c)))}
                  onChange={(e) => {
                    const next = new Set(off);
                    for (const c of rows) {
                      if (e.target.checked) next.delete(key(c));
                      else next.add(key(c));
                    }
                    setOff(next);
                  }}
                />{" "}
                All {labels[kind].toLowerCase()}
              </label>
              <ul className="index-update-list">
                {rows.map((c) => (
                  <li key={key(c)}>
                    <label className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        aria-label={`${c.kind.startsWith("new-") || c.kind === "book-entry" ? "Add" : "Update"} ${c.name}`}
                        checked={!off.has(key(c))}
                        onChange={(e) => {
                          const next = new Set(off);
                          if (e.target.checked) next.delete(key(c));
                          else next.add(key(c));
                          setOff(next);
                        }}
                      />
                      <span className="grid gap-1 min-w-0">
                        <strong>{c.name}</strong>
                        {c.lines.map((l, i) => (
                          <small key={i} className="break-words">
                            {l.field}
                            {l.players ? " (players read this)" : ""}: {clip(l.field.startsWith("DM notes") && l.now.length > 160 && l.was ? l.now.slice(l.was.length).trim() : l.now)}
                          </small>
                        ))}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </details>
          ))}
          {plan.skipped.length > 0 && (
            <details>
              <summary>Not changed ({plan.skipped.length})</summary>
              <ul className="index-update-list">
                {plan.skipped.map((s, i) => (
                  <li key={i}>
                    <small>
                      <strong>
                        {s.sheet} · {s.name}
                      </strong>
                      : {s.reason}
                    </small>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <div className="flex flex-wrap gap-2">
            {plan.changes.length > 0 && (
              <Button disabled={!!busy || !chosen.length} onClick={() => void apply()}>
                Apply {chosen.length} {chosen.length === 1 ? "update" : "updates"}
              </Button>
            )}
            <Button variant="ghost" disabled={!!busy} onClick={() => { setPlan(null); onDone?.(); }}>
              {plan.changes.length ? "Cancel" : "Close"}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
