// "Import quests" on the DM's Quests screen (quest-import.ts): read a quest list on this device,
// choose what each column means, review the quests and their connections, then create them as
// drafts only the DM sees. Each quest is one `quest-save` whose ID was fixed when the review
// opened, so pressing Import again after an error never makes a quest twice.
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button, Modal, Select, Switch, TextInput } from "./ui";
import { useEconomy } from "@/lib/quire/economy-context";
import { questsOf } from "@/lib/quire/quests";
import { MAX_QUESTS } from "@/lib/quire/quests-schema";
import { readMarketLocations } from "@/lib/quire/shop-locations";
import { questDraft } from "@/lib/quire/quest-view";
import {
  giverCommands,
  giverKey,
  giverMap,
  giverNames,
  matchPlaces,
  parseObjectives,
  closingStatus,
  suggestGiver,
  updateCommands,
  usedGiverKeys,
  type ImportOptions,
  type GiverChoice,
  columnRoleLabels,
  columnRoles,
  importCommands,
  planColumns,
  planQuests,
  readDelimited,
  readXlsx,
  rowsFrom,
  type ColumnPlan,
  type ColumnRole,
  type SheetTable,
} from "@/lib/quire/quest-import";

async function readFile(file: File): Promise<SheetTable[]> {
  if (file.size > 20 * 1024 * 1024) throw Error("Choose a file smaller than 20 MB.");
  if (/\.xlsx$/i.test(file.name)) return readXlsx(await file.arrayBuffer());
  if (/\.xls$/i.test(file.name)) throw Error("Save this workbook as .xlsx (Excel 2007 or later) or CSV, then choose it again.");
  if (/\.(csv|tsv|txt)$/i.test(file.name) || file.type.startsWith("text/")) return [readDelimited(await file.text(), file.name.replace(/\.[^.]+$/, ""))];
  throw Error("Choose an Excel workbook (.xlsx) or a CSV file. From Google Sheets or Numbers, download as .xlsx or CSV.");
}

/** `file`: a quest list handed over by Import files (import-files.tsx): the review opens with it. */
export function QuestImport({ onImported, file }: { onImported?: () => void; file?: File }) {
  const economy = useEconomy();
  const [open, setOpen] = useState(false);
  const [tables, setTables] = useState<SheetTable[] | null>(null);
  const [plans, setPlans] = useState<ColumnPlan[]>([]);
  const [pasted, setPasted] = useState("");
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [importId, setImportId] = useState("");
  const [done, setDone] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const existing = questsOf({ journal: economy.journal });
  const npcs = economy.journal?.world?.npcs ?? [];
  const market = readMarketLocations(economy.journal?.market);
  const rows = useMemo(() => (tables ? rowsFrom(tables, plans) : []), [tables, plans]);
  // Quest givers: one choice per distinct name (existing NPC, new hidden NPC, or DM notes).
  const givers = useMemo(() => giverNames(rows), [rows]);
  const [giverChoices, setGiverChoices] = useState<Map<string, GiverChoice>>(new Map());
  const choices = useMemo(
    () =>
      new Map(
        givers.map((g): [string, GiverChoice] => {
          const picked = giverChoices.get(g.key);
          if (picked) return [g.key, picked];
          const guess = suggestGiver(g.name, npcs);
          // A short form of another name in the file ("Hrafen", "Hrafen av Skeir") is that person,
          // unless one of the campaign's NPCs has exactly this name.
          if (g.aliasOf && !(guess.kind === "npc" && npcs.find((n) => n.id === guess.npcId && giverKey(n.name) === g.key)))
            return [g.key, { kind: "same", key: g.aliasOf }];
          return [g.key, guess];
        }),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [givers, giverChoices],
  );
  const [npcPlace, setNpcPlace] = useState("");
  const place = market.locations.some((l) => l.id === npcPlace) ? npcPlace : (market.currentLocationId ?? market.locations[0]?.id ?? "");
  const planned = useMemo(
    () => planQuests(rows, { importId, existing: existing.map((q) => ({ id: q.id, title: q.title })), npcs, givers: giverMap(choices, importId) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, importId, choices],
  );
  const [hideObjectives, setHideObjectives] = useState(true);
  const places = market.locations.map((l) => ({ id: l.id, name: l.name }));
  const options: ImportOptions = { importId, places, hideObjectives };
  const existingQuests = existing.map((q) => ({ id: q.id, revision: q.revision, status: q.status, draft: questDraft(q) }));
  const chosen = planned.filter((p) => !p.duplicateOf && !p.existingId && !skip.has(p.row.key));
  const ids = new Set([...existing.map((q) => q.id), ...chosen.map((p) => p.id)]);
  // Rows naming a quest already here add to it; a row that adds nothing new can't be ticked.
  const updates = planned.filter((p) => p.existingId).map((p) => ({ p, commands: updateCommands([p], existingQuests, ids, options) }));
  const updating = updates.filter((u) => u.commands.length && !skip.has(u.p.row.key));
  const newNpcs = giverCommands(choices, { importId, locationId: place, usedKeys: usedGiverKeys([...chosen, ...updating.map((u) => u.p)].map((p) => p.row), choices) });
  const needsPlace = newNpcs.length > 0 && !place;
  const commands = [...newNpcs, ...importCommands(chosen, ids, options), ...updating.flatMap((u) => u.commands)];
  const questCount = chosen.length + updating.length;
  const links = chosen.reduce((n, p) => n + p.after.filter((a) => ids.has(a.questId)).length, 0);
  const room = MAX_QUESTS - existing.length;
  const begin = (next: SheetTable[]) => {
    const p = planColumns(next);
    if (!p.length) throw Error('No quest list found. The first rows need headings, one of them naming the quest (like "Quest" or "Title").');
    setTables(next);
    setPlans(p);
    setSkip(new Set());
    setDone(new Set());
    setGiverChoices(new Map());
    setHideObjectives(true);
    setImportId(crypto.randomUUID().slice(0, 8));
  };
  const reset = () => {
    setTables(null);
    setPlans([]);
    setPasted("");
    setError("");
    setBusy("");
  };
  const setRole = (sheet: string, column: number, role: ColumnRole) =>
    setPlans(plans.map((p) => (p.sheet === sheet ? { ...p, roles: p.roles.map((r, i) => (i === column ? role : r)) } : p)));
  const run = async () => {
    setError("");
    const finished = new Set(done);
    try {
      for (const [i, cmd] of commands.entries()) {
        if (finished.has(cmd.id)) continue;
        setBusy(`Importing ${i + 1} of ${commands.length}…`);
        // Closed, or its outcome line written, by an earlier attempt that lost its answer: nothing to do.
        const current = "questId" in cmd && cmd.questId ? questsOf({ journal: economy.journal }).find((q) => q.id === cmd.questId) : undefined;
        if (
          (cmd.kind === "quest-close" && current?.status === cmd.status) ||
          (cmd.kind === "quest-log" && current?.log.some((l) => !l.shared && l.text === cmd.text))
        ) {
          finished.add(cmd.id);
          continue;
        }
        try {
          // The outcome line follows the close: it is sent at the quest's revision now.
          await economy.command(cmd.kind === "quest-log" && current ? { ...cmd, revision: current.revision } : cmd);
        } catch (e) {
          // Already created by an earlier attempt that lost its answer.
          if (!(e instanceof Error && /already exists/.test(e.message))) throw e;
        }
        finished.add(cmd.id);
        setDone(new Set(finished));
      }
      toast.success(
        `${chosen.length} quests imported as drafts${updating.length ? `, ${updating.length} existing quests updated` : ""}${newNpcs.length ? `, with ${newNpcs.length} new hidden NPCs` : ""}. Only you can see new quests until you reveal them.`,
      );
      reset();
      setOpen(false);
      onImported?.();
    } catch (e) {
      setError(`${e instanceof Error ? e.message : "The import stopped."} ${finished.size} of ${commands.length} steps were done. Press Import again to finish; nothing is created twice.`);
    } finally {
      setBusy("");
    }
  };
  const choose = async (chosen: File) => {
    setError("");
    setBusy("Reading the file…");
    try {
      begin(await readFile(chosen));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read this file.");
    } finally {
      setBusy("");
    }
  };
  useEffect(() => {
    if (!file) return;
    setOpen(true);
    void choose(file);
    // Once per handed-over file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {file ? "Review quest list" : "Import quests"}
      </Button>
      <Modal
        open={open}
        onOpenChange={(next) => {
          if (busy) return;
          setOpen(next);
          if (!next) reset();
        }}
        title="Import a quest list"
      >
        <div className="grid gap-3" aria-label="Quest import">
          {!tables ? (
            <>
              <p>
                Choose a spreadsheet of quests: one row per quest, with a heading row. Each sheet of a workbook becomes an arc (Spring, Act II…).
                Columns naming earlier or later quests become connections. The file is read on this device.
              </p>
              <label className="quick-action relative overflow-hidden">
                {busy || "Choose an Excel or CSV file"}
                <input
                  type="file"
                  className="sr-only"
                  aria-label="Choose a quest list"
                  accept=".xlsx,.csv,.tsv,.txt,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  disabled={!!busy}
                  onChange={(e) => {
                    const chosen = e.target.files?.[0];
                    e.target.value = "";
                    if (chosen) void choose(chosen);
                  }}
                />
              </label>
              <label className="grid gap-1">
                Or paste rows copied from a spreadsheet
                <textarea className="ledger-search" aria-label="Paste quest rows" rows={5} value={pasted} onChange={(e) => setPasted(e.target.value)} />
              </label>
              <Button
                variant="secondary"
                disabled={!pasted.trim()}
                onClick={() => {
                  try {
                    setError("");
                    begin([readDelimited(pasted)]);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : "Could not read these rows.");
                  }
                }}
              >
                Find quests
              </Button>
              {error && <p role="alert">{error}</p>}
            </>
          ) : (
            <>
              <details className="quest-import-columns" open={plans.length === 1}>
                <summary>
                  Columns ({plans.map((p) => p.sheet).join(", ")})
                </summary>
                {plans.map((p) => (
                  <fieldset key={p.sheet} className="quest-import-sheet">
                    <legend>{p.sheet}</legend>
                    {p.headings.map((h, i) =>
                      h ? (
                        <label key={i} className="quest-import-column">
                          <span>{h}</span>
                          <Select aria-label={`${p.sheet}: ${h}`} value={p.roles[i]} onChange={(e) => setRole(p.sheet, i, e.target.value as ColumnRole)}>
                            {columnRoles.map((r) => (
                              <option key={r} value={r}>
                                {columnRoleLabels[r]}
                              </option>
                            ))}
                          </Select>
                        </label>
                      ) : null,
                    )}
                  </fieldset>
                ))}
                <p className="quest-muted">
                  Columns left as DM notes are copied into each quest's DM notes. "Where" text links the places of this campaign it names and is kept whole in DM notes. A status of
                  Completed or Failed closes the quest; the actual outcome becomes a DM-only chronicle line you can share later. Nothing is shown to players until you reveal a quest;
                  then they see its name, type, arc, what players read, the promised reward, its objectives that aren't hidden and shared chronicle lines (closing a quest adds
                  Completed or Failed, which players who know an updated quest see straight away).
                </p>
              </details>
              <Switch
                checked={hideObjectives}
                onChange={setHideObjectives}
                label="Imported objectives start hidden from players"
                hint="Reveal each one in play. Untick to show them as soon as you reveal the quest."
              />
              <p role="status">
                {chosen.length} new {chosen.length === 1 ? "quest" : "quests"}
                {updating.length ? ` · ${updating.length} to update` : ""} · {links} connections
                {planned.some((p) => p.duplicateOf) ? " · repeated titles merged" : ""}
              </p>
              {chosen.length > room && <p role="alert">This campaign has room for {room} more quests. Untick some rows.</p>}
              {givers.length > 0 && (
                <details className="quest-import-givers" open>
                  <summary>Quest givers ({givers.length})</summary>
                  <p className="quest-muted">
                    Link each giver to one of your NPCs, create a new NPC hidden from players, or keep the name in the quest's DM notes.
                  </p>
                  {givers.map((g) => {
                    const c = choices.get(g.key)!;
                    const value = c.kind === "npc" ? `npc:${c.npcId}` : c.kind === "same" ? `same:${c.key}` : c.kind;
                    const target = g.aliasOf ? givers.find((x) => x.key === g.aliasOf) : undefined;
                    return (
                      <div key={g.key} className="quest-import-giver">
                        <span>
                          <strong>{g.name}</strong>
                          <small>
                            {g.count} {g.count === 1 ? "row" : "rows"}
                          </small>
                        </span>
                        <Select
                          aria-label={`Giver ${g.name}`}
                          value={value}
                          onChange={(e) => {
                            const v = e.target.value;
                            const next = new Map(giverChoices);
                            next.set(
                              g.key,
                              v === "new" ? { kind: "new", name: g.name } : v === "notes" ? { kind: "notes" } : v.startsWith("same:") ? { kind: "same", key: v.slice(5) } : { kind: "npc", npcId: v.slice(4) },
                            );
                            setGiverChoices(next);
                          }}
                        >
                          <option value="notes">Keep in DM notes</option>
                          <option value="new">Create a hidden NPC</option>
                          {target && <option value={`same:${target.key}`}>Same person as {target.name}</option>}
                          {[...npcs]
                            .sort((a, b) => a.name.localeCompare(b.name))
                            .map((n) => (
                              <option key={n.id} value={`npc:${n.id}`}>
                                {n.name}
                                {n.visible ? "" : " (hidden)"}
                              </option>
                            ))}
                        </Select>
                        {c.kind === "new" && (
                          <TextInput
                            aria-label={`New NPC name for ${g.name}`}
                            maxLength={160}
                            value={c.name}
                            onChange={(e) => setGiverChoices(new Map(giverChoices).set(g.key, { kind: "new", name: e.target.value }))}
                          />
                        )}
                      </div>
                    );
                  })}
                  {newNpcs.length > 0 &&
                    (market.locations.length ? (
                      <label className="quest-import-column">
                        <span>Place new NPCs at</span>
                        <Select aria-label="Place new NPCs at" value={place} onChange={(e) => setNpcPlace(e.target.value)}>
                          {market.locations.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.name}
                            </option>
                          ))}
                        </Select>
                      </label>
                    ) : (
                      <p role="alert">New NPCs need a place. Add one in World → Places, or keep these givers in notes.</p>
                    ))}
                </details>
              )}
              <ol className="quest-import-rows" aria-label="Quests found">
                {planned.map((p) => {
                  const update = p.existingId ? updates.find((u) => u.p === p) : undefined;
                  const upToDate = !!update && !update.commands.length;
                  const disabled = !!p.duplicateOf || upToDate;
                  const objectives = parseObjectives(p.row.objectives).items.length;
                  const placeNames = matchPlaces(p.row.location, places).map((id) => places.find((x) => x.id === id)!.name);
                  const giverText = [
                    ...[p.giverNpcId, ...p.otherGiverNpcIds].flatMap((id) => {
                      if (!id) return [];
                      const known = npcs.find((n) => n.id === id)?.name;
                      if (known) return [known];
                      const made = newNpcs.find((c) => c.npc.id === id)?.npc.name;
                      return made ? [`${made} (new)`] : [];
                    }),
                    ...p.giversInNotes.filter(Boolean).map((n) => `${n} (in notes)`),
                  ].join(", ");
                  const closing = closingStatus(p.row.status);
                  return (
                    <li key={p.row.key}>
                      <label className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          aria-label={`Import ${p.row.title} (${p.row.sheet} row ${p.row.line})`}
                          disabled={disabled}
                          checked={!disabled && !skip.has(p.row.key)}
                          onChange={(e) => {
                            const next = new Set(skip);
                            if (e.target.checked) next.delete(p.row.key);
                            else next.add(p.row.key);
                            setSkip(next);
                          }}
                        />
                        <span className="grid gap-1">
                          <strong>{p.row.title}</strong>
                          <small>{[p.row.category, p.row.arc, giverText && `Giver: ${giverText}`].filter(Boolean).join(" · ")}</small>
                          {!p.duplicateOf && (
                            <small>
                              {[
                                objectives ? `${objectives} ${objectives === 1 ? "objective" : "objectives"}` : "",
                                p.row.reward ? "reward" : "",
                                placeNames.length ? `at ${placeNames.join(", ")}` : p.row.location ? "place in notes" : "",
                                closing ? (closing === "completed" ? "closes as completed" : "closes as failed") : "",
                                p.row.mergedFrom?.length ? `merged with ${p.row.mergedFrom.join(", ")}` : "",
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </small>
                          )}
                          {p.duplicateOf && <small>Same quest as another row: merged into it.</small>}
                          {update && <small>{upToDate ? "Already in this campaign, up to date." : "Already in this campaign: adds this row to it."}</small>}
                          {p.after.length > 0 && !p.duplicateOf && <small>Comes after: {p.after.map((a) => a.title).join(", ")}</small>}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ol>
              {error && <p role="alert">{error}</p>}
              <div className="flex flex-wrap gap-2">
                <Button disabled={!!busy || !questCount || chosen.length > room || needsPlace} onClick={run}>
                  {busy ||
                    `${chosen.length ? `Import ${chosen.length} ${chosen.length === 1 ? "quest" : "quests"} as drafts` : ""}${chosen.length && updating.length ? " and " : ""}${updating.length ? `${chosen.length ? "u" : "U"}pdate ${updating.length}` : ""}${newNpcs.length ? ` and create ${newNpcs.length} ${newNpcs.length === 1 ? "NPC" : "NPCs"}` : ""}`}
                </Button>
                <Button variant="secondary" disabled={!!busy} onClick={reset}>
                  Choose another file
                </Button>
              </div>
            </>
          )}
        </div>
      </Modal>
    </>
  );
}
