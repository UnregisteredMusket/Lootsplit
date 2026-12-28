// The free character builder on the website (owner, 2026-12-26: "add the character builder as a
// free to use option in this menu, as well as on the homepage. Users should be able to build and
// export their characters, with the option to save them if they register an account").
//
// No account and no campaign: the builder runs on the device from the bundled, openly licensed
// rules. The finished character can be downloaded as a character file (Characters › Import a new
// character reads it back) or printed / saved as a PDF. A signed-in visitor can also save it to
// their account's character library, the same one Characters › My characters shows in the app.
// The last finished character is kept on this device only, so a reload doesn't lose it.
import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { AppLink } from "@/components/app-link";
import { CharacterBuilder } from "@/components/characters/character-builder";
import { Kicker } from "./parts";
import { Website } from "./site";
import { accountRequest } from "@/lib/account/client";
import { downloadJson } from "@/lib/quire/table";
import { readBuild } from "@/lib/character-builder/play-sheet";
import { parseDraft, type BuilderDraft } from "@/lib/character-builder/drafts";
import type { PdfEdit } from "@/lib/character-builder/pdf-embed";
import { INDEPENDENCE_NOTICE, SRD_ATTRIBUTION, printableSheet, sheetFileName, sheetNumbers } from "@/lib/character-builder/printable";
import { sheetSchema, type PlaySheet } from "@/lib/characters/model.mjs";
import {
  LOCAL_LIMIT,
  readLocal,
  reconciled,
  writeLocal,
  type AccountCopy,
  type LocalCharacter,
} from "@/lib/character-builder/local-characters";

type Saved = { id: string; revision: number; campaign_code: string; body: PlaySheet };
type Stage = { kind: "build"; draft?: BuilderDraft } | { kind: "edit"; key: string } | { kind: "done"; key: string };
/** Why an account save didn't happen, and what the player can do about it. */
type SaveProblem = { key: string; kind: "stale" | "offline" | "signed-out" | "other"; message: string };

const storage = () => {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
};
const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");
const problemOf = (key: string, e: unknown): SaveProblem => {
  const status = (e as { status?: number } | null)?.status;
  if (status === 409) return { key, kind: "stale", message: "Your account has a newer version of this character, saved from somewhere else." };
  if (status === 401) return { key, kind: "signed-out", message: "You are signed out. Sign in again, then save." };
  // No answer at all: the save may or may not have reached the account.
  if (status === undefined) return { key, kind: "offline", message: "We couldn’t confirm the account save. Download a character file before you leave this page, then check My characters." };
  return { key, kind: "other", message: errorText(e) };
};

/** Print the sheet through a hidden frame: the browser's print dialog also offers Save as PDF. */
function printSheet(sheet: PlaySheet) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.title = "Printable character sheet";
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;right:0;bottom:0";
  document.body.append(frame);
  const doc = frame.contentDocument;
  if (!doc) return frame.remove();
  doc.open();
  doc.write(printableSheet(sheet));
  doc.close();
  frame.contentWindow?.focus();
  frame.contentWindow?.print();
  setTimeout(() => frame.remove(), 60_000);
}

export function CharacterBuilderPage() {
  const [stage, setStage] = useState<Stage>({ kind: "build" });
  const [local, setLocal] = useState<LocalCharacter[]>([]);
  const [kept, setKept] = useState(true);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<SaveProblem | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [replacing, setReplacing] = useState(false);
  // A PDF sheet whose visible fields were changed by hand: nothing is opened until the player chooses.
  const [edited, setEdited] = useState<{ sheet: PlaySheet; edited: PlaySheet; edits: PdfEdit[] } | null>(null);
  const top = useRef<HTMLDivElement>(null);

  /** Keep the list on the device and on screen. Says so when the device refuses. */
  const store = (next: LocalCharacter[]) => {
    setLocal(next);
    const ok = writeLocal(storage(), next);
    setKept(ok);
    return ok;
  };
  // The characters finished on this device come back after a reload, the latest one open.
  useEffect(() => {
    const read = readLocal(storage());
    setLocal(read.list);
    setKept(read.available);
    if (read.list[0]) setStage({ kind: "done", key: read.list[0].key });
  }, []);
  const refresh = () =>
    accountRequest<{ characters: Saved[] }>("sheets")
      .then((d) => {
        const mine = d.characters.filter((c) => !c.campaign_code);
        setSaved(mine);
        // Bring each device copy in line with its account copy: untouched ones follow the
        // account; changed ones are never overwritten, only marked.
        setLocal((list) => {
          const next = reconciled(list, mine.map((c): AccountCopy => ({ id: c.id, revision: c.revision, sheet: c.body })));
          if (next !== list) setKept(writeLocal(storage(), next));
          return next;
        });
      })
      .catch(() => setSaved([]));
  useEffect(() => {
    accountRequest<{ user?: { id: string } } | null>("auth/get-session")
      .then((s) => {
        const ok = !!s?.user;
        setSignedIn(ok);
        if (ok) void refresh();
      })
      .catch(() => setSignedIn(false));
  }, []);
  const show = (next: Stage) => {
    setStage(next);
    setNotice("");
    setError("");
    setProblem(null);
    setRemoving(null);
    setReplacing(false);
    requestAnimationFrame(() => top.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  const find = (key: string) => local.find((c) => c.key === key);
  /** Add a character to this device (a new entry: opening or finishing one never replaces another). */
  function add(sheet: PlaySheet, account?: LocalCharacter["account"]) {
    if (local.length >= LOCAL_LIMIT) {
      setError(`This device already keeps ${LOCAL_LIMIT} characters. Remove one under On this device (download it first if you want it), then try again.`);
      return null;
    }
    const entry: LocalCharacter = { key: crypto.randomUUID(), sheet, updatedAt: Date.now(), ...(account ? { account } : {}) };
    store([entry, ...local]);
    return entry;
  }
  const update = (key: string, patch: Partial<LocalCharacter>) =>
    store(local.map((c) => (c.key === key ? { ...c, ...patch, updatedAt: Date.now() } : c)).sort((a, b) => b.updatedAt - a.updatedAt));

  /**
   * Save a device character to the account. Returns the problem instead of hiding it: the
   * device copy is kept either way, marked as changed until the account has it.
   */
  async function saveToAccount(key: string, sheet: PlaySheet, asNew = false): Promise<SaveProblem | null> {
    const entry = find(key);
    setBusy(true);
    setError("");
    setProblem(null);
    try {
      const r = await accountRequest<{ id: string; revision: number }>(
        "sheets/save",
        entry?.account && !asNew ? { id: entry.account.id, revision: entry.account.revision, sheet } : { sheet },
      );
      update(key, { sheet, account: { id: r.id, revision: r.revision }, unsaved: false, stale: false });
      setNotice(`${sheet.name} is in My characters. Open the app to add them to a campaign.`);
      void refresh();
      return null;
    } catch (e) {
      const found = problemOf(key, e);
      update(key, { sheet, unsaved: true, ...(found.kind === "stale" ? { stale: true } : {}) });
      setProblem(found);
      return found;
    } finally {
      setBusy(false);
    }
  }
  /** Drop this device's changes and take the account's version (asked for, and confirmed, by the player). */
  function takeAccountVersion(key: string) {
    const entry = find(key);
    const mine = saved.find((c) => c.id === entry?.account?.id);
    if (!entry || !mine) return setError("The account's version couldn't be read. Refresh the page and try again.");
    update(key, { sheet: mine.body, account: { id: mine.id, revision: mine.revision }, unsaved: false, stale: false });
    setProblem(null);
    setReplacing(false);
    setNotice("This device now has the account's version.");
  }
  async function pdfSheet(sheet: PlaySheet | null) {
    setError("");
    try {
      const { downloadCharacterSheetPdf } = await import("@/lib/character-builder/sheet-pdf");
      await downloadCharacterSheetPdf(sheet, sheet ? sheetFileName(sheet, "pdf") : "blank-character-sheet.pdf");
    } catch (e) {
      setError(errorText(e));
    }
  }
  function opened(sheet: PlaySheet) {
    const entry = add(sheet);
    if (entry) show({ kind: "done", key: entry.key });
  }
  async function openFile(file: File) {
    setError("");
    setEdited(null);
    try {
      if (file.size > 20 * 1024 * 1024) throw Error("Choose a character file smaller than 20 MB.");
      if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") {
        // A Lootsplitter PDF sheet carries the whole character; other PDFs open in the app's importer.
        const [{ readPdfPlain }, { embeddedCharacter, pdfVisibleEdits }] = await Promise.all([import("@/lib/quire/pdf"), import("@/lib/character-builder/pdf-embed")]);
        const { fields } = await readPdfPlain(file);
        const parsed = sheetSchema.safeParse(embeddedCharacter(fields));
        if (!parsed.success) throw Error("That file didn’t open. Choose a character file or PDF sheet you downloaded from Lootsplitter. Other PDF sheets belong in the app’s sheet import: Characters › Import a new character.");
        const sheet = parsed.data as PlaySheet;
        // Anything typed onto the sheet since it was made: shown, and chosen, before it opens.
        const found = pdfVisibleEdits(fields, sheet);
        const withEdits = found && found.edits.length ? sheetSchema.safeParse(found.edited) : null;
        if (found && found.edits.length) {
          setEdited({ sheet, edited: withEdits?.success ? (withEdits.data as PlaySheet) : sheet, edits: withEdits?.success ? found.edits : found.edits.map((e) => ({ ...e, applies: false })) });
          requestAnimationFrame(() => top.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
          return;
        }
        opened(sheet);
        if (!found) setNotice("This sheet was made before Lootsplitter could notice edits typed onto a PDF, so it opens as it was saved.");
        return;
      }
      if (file.size > 2 * 1024 * 1024) throw Error("Choose a character file smaller than 2 MB.");
      const raw: unknown = JSON.parse(await file.text());
      // An unfinished character saved with Download draft file goes back into the builder.
      const draft = parseDraft(raw);
      if (draft) return show({ kind: "build", draft: { ...draft, id: crypto.randomUUID() } });
      const parsed = sheetSchema.safeParse(raw);
      if (!parsed.success) throw Error("That file didn’t open. Choose a character file you downloaded from Lootsplitter.");
      opened(parsed.data as PlaySheet);
    } catch (e) {
      setError(e instanceof SyntaxError ? "That file didn’t open. Choose a character file you downloaded from Lootsplitter." : errorText(e));
    }
  }

  const current = stage.kind === "build" ? undefined : find(stage.key);
  const sheet = current?.sheet;
  const stateOf = (c: LocalCharacter) =>
    c.stale
      ? "Your account has a newer version"
      : c.account
        ? c.unsaved
          ? "Changed on this device, not saved to your account yet"
          : "Saved to your account"
        : "On this device only";
  return (
    <Website footer="paper">
      <section className="ls-ink ls-builder-head" aria-labelledby="builder-title">
        <div className="ls-wrap">
          <Kicker>No account needed</Kicker>
          <h1 id="builder-title" className="ls-display">
            Build a <em>5E character</em>
          </h1>
          <p className="ls-builder-lead">
            Pick the 2014 or 2024 rules and a level from 1 to 20. Build the sheet yourself or start with Quick character and
            change the result. You can download a file or print a PDF without an account.
          </p>
        </div>
      </section>

      <section className="ls-ink ls-section ls-builder-section" aria-label="Character builder">
        <div className="ls-wrap ls-stack ls-gap-lg" ref={top}>
          {edited && (
            <article className="ls-card ls-builder-conflict" aria-labelledby="pdf-edits">
              <Kicker>Before this opens</Kicker>
              <h2 id="pdf-edits" className="ls-display">This PDF was changed by hand</h2>
              <p>
                {edited.edits.length === 1 ? "One field differs" : `${edited.edits.length} fields differ`} from the character saved inside the file.
                Choose which to open. Nothing on this device is replaced either way.
              </p>
              <ul aria-label="Changes typed onto the PDF">
                {edited.edits.map((e) => (
                  <li key={e.field}>
                    <b>{e.label}</b>: {e.before || "(empty)"} → {e.after || "(empty)"}
                    {!e.applies && <span> · can't be read back; the saved value is kept</span>}
                  </li>
                ))}
              </ul>
              <div className="ls-actions">
                {edited.edits.some((e) => e.applies) && (
                  <button
                    type="button"
                    className="ls-btn ls-btn-gold"
                    onClick={() => {
                      const next = edited.edited;
                      setEdited(null);
                      opened(next);
                    }}
                  >
                    Open with the edits
                  </button>
                )}
                <button
                  type="button"
                  className="ls-btn ls-btn-ink"
                  onClick={() => {
                    const next = edited.sheet;
                    setEdited(null);
                    opened(next);
                  }}
                >
                  Open as it was saved
                </button>
                <button type="button" className="ls-btn ls-btn-ink" onClick={() => setEdited(null)}>
                  Cancel
                </button>
              </div>
            </article>
          )}

          {(stage.kind === "build" || (stage.kind === "edit" && sheet)) && (
            <div className="ls-builder-host">
              <CharacterBuilder
                key={stage.kind === "build" ? `new:${stage.draft?.id ?? ""}` : `edit:${stage.key}`}
                inline
                open
                createLabel="Finish character"
                draft={stage.kind === "build" ? stage.draft : undefined}
                editing={stage.kind === "edit" ? sheet : undefined}
                onOpenChange={(open) => {
                  // Cancel while editing goes back to the character. After a failed account save
                  // that is the changed copy kept on this device, marked as not saved yet.
                  if (!open) setStage((s) => (s.kind === "edit" ? { kind: "done", key: s.key } : s));
                }}
                onCreate={(next) => {
                  const entry = add(next);
                  if (!entry) throw Error(`This device already keeps ${LOCAL_LIMIT} characters. Download this one from Review (Download draft file), or remove one under On this device.`);
                  show({ kind: "done", key: entry.key });
                }}
                onSave={async (next) => {
                  if (stage.kind !== "edit") return;
                  const entry = find(stage.key);
                  // The device copy first, so the edit survives whatever the account says.
                  update(stage.key, { sheet: next, ...(entry?.account ? { unsaved: true } : {}) });
                  if (entry?.account && signedIn) {
                    const failed = await saveToAccount(stage.key, next);
                    // Keep the editor open on a failed save: the builder shows this message.
                    if (failed) throw Error(`${failed.kind === "offline" ? "" : "Not saved to your account. "}${failed.message} Your changes are kept on this device.`);
                  }
                  show({ kind: "done", key: stage.key });
                }}
              />
            </div>
          )}

          {stage.kind === "done" && current && sheet && (
            <article className="ls-card ls-builder-result" aria-labelledby="built-name">
              <Kicker>Your character</Kicker>
              <h2 id="built-name" className="ls-display">{sheet.name}</h2>
              <p>{[sheet.species, sheet.classes, sheet.background].filter(Boolean).join(" · ")} · Level {sheet.level}</p>
              <p className="ls-builder-state">{stateOf(current)}</p>
              <dl className="ls-builder-stats">
                {[
                  ["AC", sheet.ac],
                  ["HP", sheet.maxHp],
                  ["Speed", sheet.speed],
                  // The Dexterity modifier and the sheet's own initiative value, as the app shows it.
                  ["Initiative", `${sheetNumbers(sheet).initiative >= 0 ? "+" : ""}${sheetNumbers(sheet).initiative}`],
                  ["Proficiency", `+${sheet.proficiency}`],
                  ["Passive Perception", sheetNumbers(sheet).passivePerception],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              <dl className="ls-builder-scores" aria-label="Ability scores">
                {(["str", "dex", "con", "int", "wis", "cha"] as const).map((k) => (
                  <div key={k}>
                    <dt>{k.toUpperCase()}</dt>
                    <dd>{sheet.scores[k]}</dd>
                  </div>
                ))}
              </dl>
              {/* Each way out, named for what it is for and whether it comes back. */}
              <p className="ls-fine">
                <b>Keep your character.</b>
              </p>
              <ul className="ls-builder-outputs" aria-label="Keep your character">
                <li>
                  <button type="button" className="ls-btn ls-btn-ink" onClick={() => void downloadJson(sheetFileName(sheet, "json"), sheet)}>
                    Download character file
                  </button>
                  <span>Download the character file to open it again here or in Lootsplitter.</span>
                </li>
                <li>
                  <button type="button" className="ls-btn ls-btn-ink" onClick={() => void pdfSheet(sheet)}>
                    Download PDF sheet
                  </button>
                  <span>
                    The PDF sheet is fillable and prints for the table; it keeps the whole character inside it, so it opens here with Open a
                    character file and in the app with Characters › Import a new character. Anything typed onto it is shown for you to accept first.
                  </span>
                </li>
                <li>
                  <button type="button" className="ls-btn ls-btn-ink" onClick={() => printSheet(sheet)}>
                    Print or save as PDF
                  </button>
                  <span>Print or save as PDF uses your browser’s print dialog. A printed sheet can’t be opened again.</span>
                </li>
              </ul>
              <div className="ls-actions">
                {readBuild(sheet.source) && (
                  <button type="button" className="ls-btn ls-btn-ink" onClick={() => show({ kind: "edit", key: current.key })}>
                    Level up / edit
                  </button>
                )}
                <button type="button" className="ls-btn ls-btn-ink" onClick={() => show({ kind: "build" })}>
                  Build another
                </button>
              </div>
              {signedIn ? (
                current.account && !current.unsaved ? (
                  <p>
                    Saved to your account. <AppLink href={`/characters?id=${encodeURIComponent(current.account.id)}`}>Open it in the app →</AppLink>
                  </p>
                ) : (
                  <p>
                    <button type="button" className="ls-btn ls-btn-gold" disabled={busy} onClick={() => void saveToAccount(current.key, sheet)}>
                      {busy ? "Saving…" : current.account ? "Save these changes to my account" : "Save to my account"}
                    </button>
                  </p>
                )
              ) : signedIn === false ? (
                <p>
                  To keep a copy online, <Link to="/account">sign in or create an account</Link> and choose Save to my account. Until then it stays on
                  this device: the character file brings it back anywhere.
                </p>
              ) : null}
              {(problem?.key === current.key || current.stale) && (
                <div role="alert" className="ls-builder-problem">
                  <p>
                    {!(problem?.key === current.key && problem.kind === "offline") && <b>Not saved to your account. </b>}
                    {problem?.key === current.key ? problem.message : "Your account has a newer version of this character, saved from somewhere else."} Your changes are kept on this device.
                  </p>
                  {current.stale ? (
                    replacing ? (
                      <div className="ls-actions" role="group" aria-label="Use the account's version?">
                        <span>This drops the changes made on this device.</span>
                        <button type="button" className="ls-btn ls-btn-ink" onClick={() => setReplacing(false)}>
                          Keep my changes
                        </button>
                        <button type="button" className="ls-btn ls-btn-gold" onClick={() => takeAccountVersion(current.key)}>
                          Use the account's version
                        </button>
                      </div>
                    ) : (
                      <div className="ls-actions">
                        <button type="button" className="ls-btn ls-btn-gold" disabled={busy} onClick={() => void saveToAccount(current.key, sheet, true)}>
                          Save mine as a new character
                        </button>
                        <button type="button" className="ls-btn ls-btn-ink" onClick={() => setReplacing(true)}>
                          Use the account's version…
                        </button>
                      </div>
                    )
                  ) : (
                    <div className="ls-actions">
                      <button type="button" className="ls-btn ls-btn-gold" disabled={busy} onClick={() => void saveToAccount(current.key, sheet)}>
                        {busy ? "Saving…" : "Try again"}
                      </button>
                    </div>
                  )}
                </div>
              )}
              {notice && <p role="status">{notice}</p>}
            </article>
          )}
          {error && (
            <p role="alert" className="ls-builder-error">
              {error}
            </p>
          )}
          {!kept && (
            <p role="status" className="ls-builder-error">
              This browser isn't keeping characters between visits (its storage is blocked or full). Download the character file before closing the page.
            </p>
          )}

          <p className="ls-fine">
            <b>Already have a file?</b> Choose Open a character file to load a sheet you previously downloaded. For a character already in a
            campaign, open that campaign to change their gear or coins.
          </p>
          <div className="ls-builder-tools">
            <label className="ls-btn ls-btn-ghost ls-builder-file">
              Open a character file
              <input
                type="file"
                accept=".json,application/json,.pdf,application/pdf"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void openFile(file);
                }}
              />
            </label>
            <button type="button" className="ls-btn ls-btn-ghost" onClick={() => void pdfSheet(null)}>
              Blank character sheet (PDF)
            </button>
            <span className="ls-fine">Open a character file reads a character file, a Lootsplitter PDF sheet or a draft file. The blank sheet is an empty one to fill in by hand.</span>
          </div>

          {local.length > 0 && (
            <section className="ls-builder-saved" aria-labelledby="device-characters">
              <h2 id="device-characters" className="ls-display">On this device</h2>
              <ul>
                {local.map((c) => (
                  <li key={c.key}>
                    <span>
                      <b>{c.sheet.name}</b> {[c.sheet.classes, `level ${c.sheet.level}`].filter(Boolean).join(" · ")}
                      <small> · {stateOf(c)}</small>
                    </span>
                    {removing === c.key ? (
                      <span className="ls-builder-saved-actions" role="group" aria-label={`Remove ${c.sheet.name} from this device?`}>
                        <span>{c.account && !c.unsaved ? "It stays in your account." : "It isn't saved anywhere else."}</span>
                        <button type="button" onClick={() => setRemoving(null)}>
                          Keep it
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const rest = local.filter((x) => x.key !== c.key);
                            store(rest);
                            setRemoving(null);
                            if (stage.kind !== "build" && stage.key === c.key) setStage(rest[0] ? { kind: "done", key: rest[0].key } : { kind: "build" });
                          }}
                        >
                          Remove from this device
                        </button>
                      </span>
                    ) : (
                      <span className="ls-builder-saved-actions">
                        <button type="button" onClick={() => show({ kind: "done", key: c.key })} aria-label={`Open ${c.sheet.name}`}>
                          Open
                        </button>
                        <button type="button" onClick={() => setRemoving(c.key)} aria-label={`Remove ${c.sheet.name}`}>
                          Remove
                        </button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              <p className="ls-fine">These stay in this browser only. A character file or an account keeps one for good.</p>
            </section>
          )}

          {signedIn && saved.length > 0 && (
            <section className="ls-builder-saved" aria-labelledby="saved-characters">
              <h2 id="saved-characters" className="ls-display">Saved to your account</h2>
              <ul>
                {saved.map((c) => (
                  <li key={c.id}>
                    <span>
                      <b>{c.body.name}</b> {[c.body.classes, `level ${c.body.level}`].filter(Boolean).join(" · ")}
                    </span>
                    <span className="ls-builder-saved-actions">
                      <button
                        type="button"
                        onClick={() => {
                          // The device copy of this account character, if there is one (it may hold unsaved changes).
                          const have = local.find((x) => x.account?.id === c.id);
                          const entry = have ?? add(c.body, { id: c.id, revision: c.revision });
                          if (entry) show({ kind: "done", key: entry.key });
                        }}
                      >
                        Open
                      </button>
                      <AppLink href={`/characters?id=${encodeURIComponent(c.id)}`}>In the app</AppLink>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="ls-fine">Characters already in a campaign are edited in the app, where the campaign keeps their money and items.</p>
            </section>
          )}
        </div>
      </section>

      <section className="ls-paper ls-section" aria-labelledby="builder-licences">
        <div className="ls-wrap ls-measure ls-stack">
          <Kicker>Rules and licences</Kicker>
          <h2 id="builder-licences" className="ls-display">Rules and licenses</h2>
          <p>
            The builder uses openly licensed options. Each third-party choice names its book, and the sheet credits the
            sources you used. The rules text is bundled with Lootsplitter, so the builder works offline.
            Third-party Open Game Content is used under the <a href="https://lootsplitter.com/licenses/ogl-1.0a.txt" target="_blank" rel="noreferrer">Open Game License v1.0a</a> (full
            text and Section 15) or the ORC License, as each book requires.
          </p>
          <p className="ls-fine">{SRD_ATTRIBUTION["2024"]}</p>
          <p className="ls-fine">{SRD_ATTRIBUTION["2014"]}</p>
          <p className="ls-fine">{INDEPENDENCE_NOTICE}</p>
          <p className="ls-fine">
            Your character stays on this device unless you save it to your account. See <Link to="/privacy">Privacy</Link> and{" "}
            <Link to="/resources">Resources</Link> for every source.
          </p>
        </div>
      </section>
    </Website>
  );
}
