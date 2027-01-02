import { useState } from "react";
import { Dices } from "lucide-react";
import { Button } from "./ui";
import { AppLink } from "./app-link";
import { useEconomy } from "@/lib/quire/economy-context";
import { useWorldTable } from "@/lib/quire/use-world-table";
import { readWorld } from "@/lib/quire/world-schema";
import { readMarketLocations } from "@/lib/quire/shop-locations";
import { readQuests } from "@/lib/quire/quests-schema";
import { rngFrom } from "@/lib/quire/names";
import { QUEST_TIERS, type QuestTier } from "@/lib/quire/quest-generator";
import { PREP_ATTRIBUTION, PREP_LIMIT, PREP_STEPS, prepOver, prepText, stepsToSuggest, suggest, type PrepKey, type PrepNotes } from "@/lib/quire/session-prep";
import { requestConfirm } from "@/lib/quire/confirm-store";

const LINKS: Partial<Record<PrepKey, { href: string; label: string }[]>> = {
  locations: [
    { href: "/maps", label: "Generate a dungeon (Maps → map settings)" },
    { href: "/market", label: "Create a shop (Market)" },
  ],
  npcs: [{ href: "/features/npcs", label: "Generate an NPC (People & NPCs)" }],
  monsters: [{ href: "/encounters", label: "Build an encounter (Encounters)" }],
  secrets: [{ href: "/features/quests", label: "Generate a quest (Quests)" }],
};

/** Said instead of saving when the whole entry would not fit: nothing is cut and nothing is saved. */
const overText = (over: number) =>
  `${over.toLocaleString("en-US")} ${over === 1 ? "character" : "characters"} over the journal's limit of ${PREP_LIMIT.toLocaleString("en-US")}. Nothing was saved. Shorten an answer, then save.`;

/**
 * Journal → Prepare a session (owner, 2026-12-08: generators, no AI). The eight Lazy DM steps with
 * suggestions from this campaign; Save keeps the prep as one DM-only journal entry.
 */
export function SessionPrep() {
  const t = useWorldTable();
  const { catalog, commandOutcome } = useEconomy();
  const [tier, setTier] = useState<QuestTier>(1),
    [notes, setNotes] = useState<PrepNotes>(() => Object.fromEntries(PREP_STEPS.map((s) => [s.key, ""])) as PrepNotes),
    [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e9)),
    [title, setTitle] = useState(() => `Session prep · ${new Date().toLocaleDateString()}`),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState("");
  const sources = () => ({
    characters: t.purses.filter((p) => p.kind === "character" && p.control !== "npc").map((p) => ({ name: p.name, detail: "" })),
    quests: readQuests(t.journal?.quests).quests,
    npcs: readWorld(t.journal?.world).npcs,
    places: readMarketLocations(t.journal?.market).locations,
    catalog,
    tier,
  });
  const fillStep = (key: PrepKey, n: number) => {
    setNotes((current) => ({ ...current, [key]: suggest(key, sources(), rngFrom(n)) }));
  };
  // Fills the steps left empty. With every step written, replacing them all is asked first.
  const fillAll = async () => {
    const keys = stepsToSuggest(notes);
    if (
      keys.length === PREP_STEPS.length &&
      PREP_STEPS.some((s) => notes[s.key].trim()) &&
      !(await requestConfirm({
        title: "Replace all eight answers?",
        body: "Every step already has an answer. Suggestions would replace what you wrote.",
        confirmLabel: "Replace",
        tone: "discard",
      }))
    )
      return;
    const next = seed + PREP_STEPS.length;
    setSeed(next);
    const src = sources();
    setNotes((current) => ({
      ...current,
      ...Object.fromEntries(keys.map((key) => [key, suggest(key, src, rngFrom(next + PREP_STEPS.findIndex((s) => s.key === key)))])),
    }));
  };
  const over = prepOver(notes);
  const length = prepText(notes).length;

  async function save() {
    if (over) {
      setStatus(overText(over));
      return;
    }
    setBusy(true);
    setStatus("");
    try {
      await commandOutcome({
        kind: "journal-note",
        title: title.trim().slice(0, 100) || "Session prep",
        text: prepText(notes),
        visibility: "dm",
        purseId: "",
        reportIds: [],
      });
      setStatus("Prep saved to the journal. Only you can read it.");
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "The prep could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="npc-generator session-prep" aria-label="Prepare a session">
      <p className="text-sm text-muted">
        Use the eight prompts to plan the session. Fill in your own notes or generate suggestions
        from your campaign, then edit any that don’t fit. Save keeps it as a journal entry only you
        can read. {PREP_ATTRIBUTION}
      </p>
      <div className="npc-generator-grid">
        <label>
          Party level
          <select aria-label="Prep party level" value={tier} onChange={(e) => setTier(Number(e.target.value) as QuestTier)}>
            {QUEST_TIERS.map((q) => (
              <option key={q.value} value={q.value}>
                {q.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Entry title
          <input aria-label="Prep title" maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
      </div>
      <Button onClick={() => void fillAll()}>
        <Dices className="size-4" aria-hidden="true" /> Suggest every step
      </Button>
      <p className="text-sm text-muted">Fills the steps you left empty.</p>
      <ol className="session-prep-steps">
        {PREP_STEPS.map((step, i) => (
          <li key={step.key}>
            <label>
              {step.title}
              <textarea
                aria-label={step.title}
                maxLength={3000}
                value={notes[step.key]}
                onChange={(e) => setNotes({ ...notes, [step.key]: e.target.value })}
              />
            </label>
            <div className="world-toolbar">
              <Button
                variant="secondary"
                aria-label={`Suggest: ${step.title}`}
                onClick={() => {
                  const next = seed + 101 + i;
                  setSeed(next);
                  fillStep(step.key, next);
                }}
              >
                <Dices className="size-4" aria-hidden="true" /> Suggest
              </Button>
              {LINKS[step.key]?.map((l) => (
                <AppLink key={l.href} className="settings-link" href={l.href}>
                  {l.label} →
                </AppLink>
              ))}
            </div>
          </li>
        ))}
      </ol>
      <p className="text-sm text-muted" data-testid="prep-length">
        {length.toLocaleString("en-US")} of {PREP_LIMIT.toLocaleString("en-US")} characters, step titles and the closing line included.
      </p>
      {over > 0 && <p role="alert">{overText(over)}</p>}
      <Button onClick={() => void save()} disabled={busy}>
        {busy ? "Saving…" : "Save prep to the journal"}
      </Button>
      {status && !over && <p role="status">{status}</p>}
    </section>
  );
}
