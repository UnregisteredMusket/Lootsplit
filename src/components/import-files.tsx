/**
 * Library › Library tools › Import files (DM; owner, 2026-12-11). One place to bring campaign
 * documents in: several files at once, or pasted rows. Each file is recognised (import-detect.ts)
 * and opens the review its own screen already has: the index workbook, quest list, session
 * write-ups and place names are reviewed here; NPC files, commodities, resource packs, property
 * set-ups, encounters, map pins, backups, character sheets and books are named and linked to the
 * screen that imports them. Files are read on this device; nothing is saved until a review's Apply.
 */
import { useState, type DragEvent } from "react";
import { AppLink } from "./app-link";
import { Button, Select } from "./ui";
import { IndexWorkbookUpdate } from "./index-workbook-update";
import { QuestImport } from "./quest-import";
import { SessionJournalImport } from "./session-journal-import";
import { MarketNameImport } from "./market-name-import";
import { useEconomy } from "@/lib/quire/economy-context";
import { readMarketLocations } from "@/lib/quire/shop-locations";
import { readXlsx } from "@/lib/quire/quest-import";
import { detectByName, detectText, detectWorkbook, KIND_LABELS, type Detected, type FileKind } from "@/lib/quire/import-detect";

/** The kinds a DM can say they are bringing in; each narrows what the file chooser offers. */
const OFFERED: readonly (readonly [FileKind | "any", string, string])[] = [
  ["any", "Anything", ".xlsx,.csv,.tsv,.txt,.md,.json,.pdf"],
  ["index", "Index workbook", ".xlsx"],
  ["quests", "Quest list", ".xlsx,.csv,.tsv,.txt"],
  ["sessions", "Session write-ups", ".pdf,.txt,.md"],
  ["names", "Place and shop names", ".txt,.csv,.tsv,.json"],
  ["npcs", "NPC file", ".json"],
  ["commodities", "Commodity list", ".csv,.tsv,.json"],
  ["resource-pack", "Resource pack", ".json"],
];
const MAX_FILES = 12;
const MAX_BYTES = 30_000_000;

/** Where a file this menu doesn't review is imported, and what to press there. */
const ELSEWHERE: Partial<Record<FileKind, { href: string; where: string }>> = {
  npcs: { href: "/features/npcs", where: "NPCs › Import NPCs" },
  commodities: { href: "/features/economy", where: "Trade exchanges › Import commodities" },
  "resource-pack": { href: "/library#resource-packs", where: "Resource packs, below" },
  property: { href: "/features/properties", where: "the property's Reviewed property import" },
  "map-pins": { href: "/maps", where: "Maps › Edit map & anchors › Import pins file" },
  picture: { href: "/maps", where: "Maps, or the picture button where it shows" },
  encounter: { href: "/encounters", where: "Encounters › Import encounter JSON" },
  backup: { href: "/settings", where: "Settings & Management › backups (it replaces the campaign, so it keeps its own screen)" },
  "character-sheet": { href: "/characters", where: "Characters › Import a new character, or the character's Sheet tools" },
  book: { href: "/books", where: "Books › Import PDF (it stays on this device)" },
};
const REVIEWED_HERE: readonly FileKind[] = ["index", "quests", "sessions", "names"];

type Item = { id: string; file: File; found: Detected; picked?: FileKind; open?: boolean };

async function recognise(file: File): Promise<Detected> {
  const byName = detectByName(file.name);
  if (byName) return byName;
  if (file.size > MAX_BYTES) return { kind: "unknown", what: "Larger than 30 MB" };
  if (/\.xlsx$/i.test(file.name)) {
    try {
      return detectWorkbook(await readXlsx(await file.arrayBuffer()));
    } catch {
      return { kind: "unknown", what: "An Excel file that can't be read" };
    }
  }
  return detectText(file.name, await file.text());
}

export function ImportFiles() {
  const { journal, shops, ready } = useEconomy();
  const [kind, setKind] = useState<FileKind | "any">("any");
  const [items, setItems] = useState<Item[]>([]);
  const [pasted, setPasted] = useState("");
  const [busy, setBusy] = useState("");
  const [over, setOver] = useState(false);
  const market = readMarketLocations(journal?.market);
  const accept = OFFERED.find(([k]) => k === kind)![2];

  const add = async (files: File[]) => {
    const room = MAX_FILES - items.length;
    if (!files.length || room <= 0) return;
    setBusy(`Reading ${files.length === 1 ? files[0]!.name : `${Math.min(files.length, room)} files`}…`);
    const next: Item[] = [];
    for (const file of files.slice(0, room)) {
      const found = await recognise(file);
      // A kind chosen above answers "what is this?" when it is one of the choices.
      const picked = found.kind === "ask" && kind !== "any" && found.choices.includes(kind) ? kind : undefined;
      next.push({ id: crypto.randomUUID(), file, found, picked });
    }
    setItems((now) => [...now, ...next]);
    setBusy("");
  };
  const update = (id: string, change: Partial<Item>) => setItems((now) => now.map((i) => (i.id === id ? { ...i, ...change } : i)));
  const remove = (id: string) => setItems((now) => now.filter((i) => i.id !== id));
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void add([...e.dataTransfer.files]);
  };

  return (
    <section className="mt-4 space-y-3" aria-label="Import files" id="import-files">
      <h2>Import files</h2>
      <p className="text-sm text-muted">
        Indexes, quest lists, session write-ups, place names, NPC files, commodity lists and resource packs. Add several files at once: Lootsplitter
        says what each one is and opens its review. Nothing is saved until you apply a review. Files are read on this device.
      </p>
      <label className="block text-sm">
        What are you bringing in?
        <Select className="mt-1 w-full" aria-label="What are you bringing in?" value={kind} onChange={(e) => setKind(e.target.value as FileKind | "any")}>
          {OFFERED.map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </Select>
      </label>
      <label
        className={`import-drop block rounded-md border border-dashed p-4 text-center text-sm ${over ? "border-lead bg-elevated" : "border-border"}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
      >
        <span className="block font-medium">{busy || "Drop files here, or choose them"}</span>
        <span className="block text-muted">{accept.replaceAll(",", "  ")}</span>
        <input
          className="mt-2 block w-full text-sm"
          type="file"
          multiple
          aria-label="Choose files to import"
          accept={accept}
          disabled={!!busy || !ready || items.length >= MAX_FILES}
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            void add(files);
          }}
        />
      </label>
      <details>
        <summary className="text-sm">Paste rows or text instead</summary>
        <label className="mt-2 grid gap-1 text-sm">
          Rows copied from a spreadsheet, a list of names, or session write-ups
          <textarea className="ledger-search" aria-label="Paste rows or text to import" rows={5} value={pasted} onChange={(e) => setPasted(e.target.value)} />
        </label>
        <Button
          variant="secondary"
          className="mt-2"
          disabled={!pasted.trim() || !!busy}
          onClick={() => {
            // Rows copied from a spreadsheet arrive tab-separated.
            const name = pasted.includes("\t") ? "Pasted rows.tsv" : "Pasted text.txt";
            void add([new File([pasted], name, { type: "text/plain" })]);
            setPasted("");
          }}
        >
          Read pasted text
        </Button>
      </details>
      {items.length > 0 && (
        <ul className="import-files-list space-y-2" aria-label="Files to import">
          {items.map((item) => {
            const kindNow: FileKind | undefined = item.found.kind === "ask" ? item.picked : item.found.kind === "unknown" ? undefined : item.found.kind;
            const elsewhere = kindNow && ELSEWHERE[kindNow];
            return (
              <li key={item.id} className="rounded-md border border-border bg-elevated p-3" aria-label={item.file.name}>
                <div className="flex items-start gap-2">
                  <span className="min-w-0 flex-1">
                    <strong className="block break-all">{item.file.name}</strong>
                    <small className="block text-muted">{kindNow && item.found.kind === "ask" ? KIND_LABELS[kindNow] : item.found.what}</small>
                  </span>
                  <Button variant="ghost" aria-label={`Remove ${item.file.name}`} onClick={() => remove(item.id)}>
                    Remove
                  </Button>
                </div>
                {item.found.kind === "ask" && (
                  <fieldset className="mt-2 text-sm">
                    <legend>What is this file?</legend>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {item.found.choices.map((c) => (
                        <Button key={c} variant={item.picked === c ? "primary" : "secondary"} aria-pressed={item.picked === c} onClick={() => update(item.id, { picked: c, open: false })}>
                          {KIND_LABELS[c]}
                        </Button>
                      ))}
                    </div>
                  </fieldset>
                )}
                {item.found.kind === "unknown" && <p className="mt-2 text-sm">Lootsplitter can't tell what this file is. Choose what you are bringing in above and add it again, or import it from its own screen.</p>}
                {elsewhere && (
                  <p className="mt-2 text-sm">
                    Imported from {elsewhere.where}.{" "}
                    {elsewhere.href.startsWith("/library#") ? <a href={elsewhere.href.slice("/library".length)}>Go there</a> : <AppLink href={elsewhere.href}>Open it</AppLink>}
                  </p>
                )}
                {kindNow && REVIEWED_HERE.includes(kindNow) && (
                  <div className="mt-2">
                    {!item.open ? (
                      <Button onClick={() => update(item.id, { open: true })}>{kindNow === "index" ? "Review changes" : "Open its review"}</Button>
                    ) : kindNow === "index" ? (
                      <IndexWorkbookUpdate file={item.file} onDone={() => update(item.id, { open: false })} />
                    ) : kindNow === "quests" ? (
                      <QuestImport file={item.file} />
                    ) : kindNow === "sessions" ? (
                      <SessionJournalImport file={item.file} />
                    ) : (
                      <MarketNameImport market={market} shops={shops} file={item.file} />
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
