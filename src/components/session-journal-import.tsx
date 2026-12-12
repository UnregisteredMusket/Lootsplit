// "Import sessions" on the Session journal (DM): read a document of session write-ups on this
// device, review what was found, and write one journal entry per chosen session. The parser is
// session-journal-import.ts; entries are ordinary `journal-note` commands, sent in batches with IDs
// fixed when the review opens, so a retried import never writes an entry twice.
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button, Modal } from "./ui";
import { useEconomy } from "@/lib/quire/economy-context";
import {
  entryTitle,
  importBatches,
  importCommands,
  parseSessionDocument,
  playedLine,
  type ImportedSession,
  type SessionImport,
} from "@/lib/quire/session-journal-import";

type Row = ImportedSession & { chosen: boolean; title: string; existing: boolean };
const PREFACE_KEY = "preface";

async function documentText(file: File, onProgress: (message: string) => void) {
  if (file.size > 20 * 1024 * 1024) throw Error("Choose a file smaller than 20 MB.");
  if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") {
    // Loaded on demand: the PDF reader stays out of the journal page's code.
    const { readPdfText } = await import("@/lib/quire/pdf");
    return readPdfText(file, onProgress);
  }
  if (/\.(txt|md|markdown|text)$/i.test(file.name) || file.type.startsWith("text/"))
    return { text: await file.text(), warnings: [] };
  throw Error("Choose a PDF or a text file (.txt or .md). From Google Docs or Word, download as PDF or plain text.");
}

/** `file`: a document handed over by Import files (import-files.tsx): the review opens with it. */
export function SessionJournalImport({ file }: { file?: File } = {}) {
  const { journal, commandBatch } = useEconomy();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [pasted, setPasted] = useState("");
  const [parsed, setParsed] = useState<(SessionImport & { warnings: string[] }) | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [visibility, setVisibility] = useState<"dm" | "party">("dm");
  const [importId, setImportId] = useState("");
  const [sent, setSent] = useState(0);
  const existingTitles = useMemo(
    () => new Set((journal.entries ?? []).map((e) => e.title.trim().toLowerCase())),
    [journal.entries],
  );
  const review = (text: string, warnings: string[] = []) => {
    const result = parseSessionDocument(text);
    const found: Row[] = result.sessions.map((s) => {
      const title = entryTitle(s);
      const existing = existingTitles.has(title.toLowerCase());
      return { ...s, title, existing, chosen: s.kind === "session" && !existing };
    });
    if (result.preface.trim())
      found.unshift({
        key: PREFACE_KEY,
        kind: "note",
        name: "Campaign notes",
        heading: "",
        text: result.preface,
        title: "Campaign notes",
        existing: existingTitles.has("campaign notes"),
        chosen: false,
      });
    setParsed({ ...result, warnings: [...warnings, ...result.warnings] });
    setRows(found);
    setImportId(crypto.randomUUID());
    setSent(0);
  };
  const reset = () => {
    setParsed(null);
    setRows([]);
    setPasted("");
    setError("");
    setBusy("");
    setSent(0);
  };
  const chosen = rows.filter((r) => r.chosen);
  const commands = importCommands(chosen, { importId, visibility });
  const batches = importBatches(commands);
  const write = async () => {
    setBusy("Writing journal entries…");
    setError("");
    try {
      let pending = false;
      for (let i = sent; i < batches.length; i++) {
        const outcome = await commandBatch(`jimport-${importId}-batch-${i}`, batches[i]!);
        pending ||= outcome.status === "pending";
        setSent(i + 1);
      }
      const count = `${commands.length} journal ${commands.length === 1 ? "entry" : "entries"}`;
      toast.success(pending ? `${count} sent; they appear when the room accepts them.` : `${count} imported.`);
      reset();
      setOpen(false);
    } catch (e) {
      setError(
        `${e instanceof Error ? e.message : "The import stopped."} ${sent ? "Entries already written stay; " : ""}Import again to finish: nothing is written twice.`,
      );
    } finally {
      setBusy("");
    }
  };
  const choose = async (chosen: File) => {
    setBusy("Reading the document…");
    setError("");
    try {
      const read = await documentText(chosen, setBusy);
      review(read.text, read.warnings);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read this document.");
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
        {file ? "Review session write-ups" : "Import sessions"}
      </Button>
      <Modal
        open={open}
        onOpenChange={(next) => {
          if (busy) return;
          setOpen(next);
          if (!next) reset();
        }}
        title="Import session journal entries"
      >
        <div className="grid gap-3" aria-label="Session journal import">
          {!parsed ? (
            <>
              <p>
                Choose a document with your session write-ups. Each session should start on its own
                line, like <q>Session 4: The Runestone 9/17/25</q>. The file is read on this device;
                only the entries you keep are saved.
              </p>
              <label className="quick-action relative overflow-hidden">
                {busy || "Choose a PDF or text file"}
                <input
                  type="file"
                  className="sr-only"
                  aria-label="Choose a session document"
                  accept=".pdf,.txt,.md,.markdown,application/pdf,text/plain,text/markdown"
                  disabled={!!busy}
                  onChange={(e) => {
                    const chosen = e.target.files?.[0];
                    e.target.value = "";
                    if (chosen) void choose(chosen);
                  }}
                />
              </label>
              <label className="grid gap-1">
                Or paste the text
                <textarea
                  className="ledger-search"
                  aria-label="Paste session write-ups"
                  rows={6}
                  value={pasted}
                  onChange={(e) => setPasted(e.target.value)}
                />
              </label>
              <Button variant="secondary" disabled={!pasted.trim()} onClick={() => review(pasted)}>
                Find sessions
              </Button>
            </>
          ) : (
            <>
              <p role="status">
                Found {rows.filter((r) => r.kind === "session").length} sessions
                {rows.some((r) => r.kind === "note") ? " and other notes" : ""}. Untick anything you
                don't want, and fix titles before importing.
              </p>
              {parsed.warnings.map((w) => (
                <p key={w} className="text-sm" role="note">
                  {w}
                </p>
              ))}
              <label>
                Who can read the entries
                <select
                  aria-label="Imported entries visibility"
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value as "dm" | "party")}
                >
                  <option value="dm">DM private</option>
                  <option value="party">Party shared</option>
                </select>
              </label>
              <ol className="grid gap-2" aria-label="Sessions found">
                {rows.map((r) => (
                  <li key={r.key} className="journal-entry">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        aria-label={`Import ${r.title}`}
                        checked={r.chosen}
                        onChange={(e) =>
                          setRows(rows.map((x) => (x.key === r.key ? { ...x, chosen: e.target.checked } : x)))
                        }
                      />
                      <input
                        className="ledger-search flex-1"
                        aria-label={`Title for ${r.heading || r.title}`}
                        maxLength={100}
                        value={r.title}
                        onChange={(e) =>
                          setRows(rows.map((x) => (x.key === r.key ? { ...x, title: e.target.value } : x)))
                        }
                      />
                    </label>
                    <small>
                      {[
                        playedLine(r.date) || (r.kind === "session" ? "No date in the heading" : "Not a session"),
                        `${r.text.length.toLocaleString()} characters`,
                        r.existing ? "Already in the journal" : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                    <details>
                      <summary>Read the text</summary>
                      <p className="whitespace-pre-wrap">{r.text || "(No text under this heading.)"}</p>
                    </details>
                  </li>
                ))}
              </ol>
              {error && <p role="alert">{error}</p>}
              <div className="flex flex-wrap gap-2">
                <Button disabled={!!busy || !commands.length || chosen.some((r) => !r.title.trim())} onClick={write}>
                  {busy ||
                    `Import ${commands.length} ${commands.length === 1 ? "entry" : "entries"}`}
                </Button>
                <Button variant="secondary" disabled={!!busy} onClick={reset}>
                  Choose another document
                </Button>
              </div>
            </>
          )}
          {!parsed && error && <p role="alert">{error}</p>}
        </div>
      </Modal>
    </>
  );
}
