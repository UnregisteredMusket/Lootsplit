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
import { Kicker, PageHero } from "./parts";
import { Website } from "./site";
import { accountRequest } from "@/lib/account/client";
import { downloadJson } from "@/lib/quire/table";
import { readBuild } from "@/lib/character-builder/play-sheet";
import { INDEPENDENCE_NOTICE, SRD_ATTRIBUTION, printableSheet, sheetFileName, sheetNumbers } from "@/lib/character-builder/printable";
import { sheetSchema, type PlaySheet } from "@/lib/characters/model.mjs";

const KEPT = "lootsplit.public-builder.last.v1";
type Saved = { id: string; revision: number; campaign_code: string; body: PlaySheet };
type Stage = { kind: "build" } | { kind: "edit"; sheet: PlaySheet; saved?: Saved } | { kind: "done"; sheet: PlaySheet; saved?: Saved };

function keep(sheet: PlaySheet | null) {
  try {
    if (sheet) localStorage.setItem(KEPT, JSON.stringify(sheet));
    else localStorage.removeItem(KEPT);
  } catch {
    // Storage blocked: the character stays on screen and can still be downloaded.
  }
}
function kept(): PlaySheet | null {
  try {
    const raw = localStorage.getItem(KEPT);
    const parsed = raw ? sheetSchema.safeParse(JSON.parse(raw)) : null;
    return parsed?.success ? (parsed.data as PlaySheet) : null;
  } catch {
    return null;
  }
}
const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");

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
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const top = useRef<HTMLDivElement>(null);

  // The last character finished on this device comes back after a reload.
  useEffect(() => {
    const last = kept();
    if (last) setStage({ kind: "done", sheet: last });
  }, []);
  const refresh = () =>
    accountRequest<{ characters: Saved[] }>("sheets")
      .then((d) => setSaved(d.characters.filter((c) => !c.campaign_code)))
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
    requestAnimationFrame(() => top.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  async function saveToAccount(sheet: PlaySheet, existing?: Saved) {
    setBusy(true);
    setError("");
    try {
      const r = await accountRequest<{ id: string; revision: number }>(
        "sheets/save",
        existing ? { id: existing.id, revision: existing.revision, sheet } : { sheet },
      );
      const next: Saved = { id: r.id, revision: r.revision, campaign_code: "", body: sheet };
      setStage({ kind: "done", sheet, saved: next });
      setNotice(`${sheet.name} is in My characters. Open the app to add them to a campaign.`);
      await refresh();
    } catch (e) {
      setError(
        `We couldn’t confirm the account save. Download a character file before you leave this page, then check My characters.${e instanceof Error && e.message ? ` (${e.message})` : ""}`,
      );
    } finally {
      setBusy(false);
    }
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
  async function openFile(file: File) {
    setError("");
    try {
      if (file.size > 20 * 1024 * 1024) throw Error("Choose a character file smaller than 20 MB.");
      if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") {
        // A Lootsplitter PDF sheet carries the whole character; other PDFs open in the app's importer.
        const [{ readPdfPlain }, { embeddedCharacter }] = await Promise.all([import("@/lib/quire/pdf"), import("@/lib/character-builder/pdf-embed")]);
        const parsed = sheetSchema.safeParse(embeddedCharacter((await readPdfPlain(file)).fields));
        if (!parsed.success) throw Error("That file didn’t open. Choose a character file or PDF sheet you downloaded from Lootsplitter. Other PDF sheets belong in the app’s sheet import: Characters › Import a new character.");
        keep(parsed.data as PlaySheet);
        show({ kind: "done", sheet: parsed.data as PlaySheet });
        return;
      }
      if (file.size > 2 * 1024 * 1024) throw Error("Choose a character file smaller than 2 MB.");
      const parsed = sheetSchema.safeParse(JSON.parse(await file.text()));
      if (!parsed.success) throw Error("That file didn’t open. Choose a character file you downloaded from Lootsplitter.");
      const sheet = parsed.data as PlaySheet;
      keep(sheet);
      show({ kind: "done", sheet });
    } catch (e) {
      setError(e instanceof SyntaxError ? "That file didn’t open. Choose a character file you downloaded from Lootsplitter." : errorText(e));
    }
  }

  const sheet = stage.kind === "build" ? null : stage.sheet;
  const current = stage.kind === "done" ? stage : null;
  return (
    <Website footer="paper">
      <PageHero kicker="No account needed" title="Build a" accent="5E character">
        <p className="ls-lead">
          Pick the 2014 or 2024 rules and a level from 1 to 20. Build the sheet yourself or start with Quick character and
          change the result. You can download a file or print a PDF without an account.
        </p>
      </PageHero>

      <section className="ls-ink ls-section ls-builder-section" aria-label="Character builder">
        <div className="ls-wrap ls-stack ls-gap-lg" ref={top}>
          {(stage.kind === "build" || stage.kind === "edit") && (
            <div className="ls-builder-host">
              <CharacterBuilder
                inline
                open
                createLabel="Finish character"
                editing={stage.kind === "edit" ? stage.sheet : undefined}
                onOpenChange={(open) => {
                  // Cancel while editing goes back to the character as it was. After a save the
                  // stage is already "done", so this leaves it alone.
                  if (!open) setStage((s) => (s.kind === "edit" ? { kind: "done", sheet: s.sheet, saved: s.saved } : s));
                }}
                onCreate={(next) => {
                  keep(next);
                  show({ kind: "done", sheet: next });
                }}
                onSave={async (next) => {
                  keep(next);
                  if (stage.kind === "edit" && stage.saved && signedIn) await saveToAccount(next, stage.saved);
                  else show({ kind: "done", sheet: next });
                }}
              />
            </div>
          )}

          {current && sheet && (
            <article className="ls-card ls-builder-result" aria-labelledby="built-name">
              <Kicker>Your character</Kicker>
              <h2 id="built-name" className="ls-display">{sheet.name}</h2>
              <p>{[sheet.species, sheet.classes, sheet.background].filter(Boolean).join(" · ")} · Level {sheet.level}</p>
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
              <div className="ls-actions">
                <button type="button" className="ls-btn ls-btn-ink" onClick={() => void downloadJson(sheetFileName(sheet, "json"), sheet)}>
                  Download character file
                </button>
                <button type="button" className="ls-btn ls-btn-ink" onClick={() => void pdfSheet(sheet)}>
                  Download PDF sheet
                </button>
                <button type="button" className="ls-btn ls-btn-ink" onClick={() => printSheet(sheet)}>
                  Print or save as PDF
                </button>
                {readBuild(sheet.source) && (
                  <button type="button" className="ls-btn ls-btn-ink" onClick={() => show({ kind: "edit", sheet, saved: current.saved })}>
                    Level up / edit
                  </button>
                )}
                <button
                  type="button"
                  className="ls-btn ls-btn-ink"
                  onClick={() => {
                    keep(null);
                    show({ kind: "build" });
                  }}
                >
                  Build another
                </button>
              </div>
              {signedIn ? (
                current.saved ? (
                  <p>
                    Saved to your account. <AppLink href={`/characters?id=${encodeURIComponent(current.saved.id)}`}>Open it in the app →</AppLink>
                  </p>
                ) : (
                  <p>
                    <button type="button" className="ls-btn ls-btn-gold" disabled={busy} onClick={() => void saveToAccount(sheet)}>
                      {busy ? "Saving…" : "Save to my account"}
                    </button>
                  </p>
                )
              ) : signedIn === false ? (
                <p>
                  To keep a copy online, <Link to="/account">sign in or create an account</Link> and choose Save to my account. Until then it stays on
                  this device: the character file brings it back anywhere.
                </p>
              ) : null}
              {notice && <p role="status">{notice}</p>}
              <p className="ls-fine">
                <b>Keep your character.</b> Download the character file to open it again here or in Lootsplitter. The PDF sheet is fillable and
                prints for the table; it keeps the whole character inside it, so it opens here with Open a character file and in the app with
                Characters › Import a new character. Print or save as PDF uses your browser’s print dialog.
              </p>
            </article>
          )}
          {error && (
            <p role="alert" className="ls-builder-error">
              {error}
            </p>
          )}

          <p className="ls-fine">
            <b>Already have a file?</b> Choose Open a character file to load a sheet you previously downloaded. For a character already in a
            campaign, open that campaign to change their gear or coins.
          </p>
          <div className="ls-builder-tools">
            <button type="button" className="ls-btn ls-btn-ghost" onClick={() => void pdfSheet(null)}>
              Blank character sheet (PDF)
            </button>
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
          </div>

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
                      <button type="button" onClick={() => show({ kind: "done", sheet: c.body, saved: c })}>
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
