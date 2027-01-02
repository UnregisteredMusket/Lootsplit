import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { PlaySheet } from "@/lib/characters/model.mjs";
import {
  ABILITIES,
  POINT_BUDGET,
  POINT_COST,
  STANDARD_ARRAY,
  STATUS_LABEL,
  affordable,
  blankBuild,
  buildStatus,
  CALC_VERSION,
  OWN_SUBCLASS_NAME_MAX,
  OWN_SUBCLASS_TEXT_MAX,
  choosable,
  ownSubclassKey,
  rolledTotals,
  buildSheet,
  equipmentOptions,
  improvementSlots,
  modifier,
  pointBuySpent,
  signed,
  type AbilityKey,
  type BuildData,
  type BuildFinding,
  type BuildResult,
  type CharacterBuild,
  type FeatRules,
  type Improvement,
  type SpellRules,
} from "@/lib/character-builder/rules";
import {
  applyBuild,
  initiativeCorrection,
  isSameBuild,
  mergeCombat,
  readBuild,
  toPlaySheet,
} from "@/lib/character-builder/play-sheet";
import {
  campaignContent,
  CAMPAIGN_BOOK,
  type CampaignContent,
} from "@/lib/character-builder/custom";
import {
  STARTING_WEALTH_2014,
  unsplit,
  type Choice,
  type ItemInfo,
} from "@/lib/character-builder/game-ready";
import {
  abilityOrder,
  quickFromSeed,
  rollDice,
  storyText,
} from "@/lib/character-builder/generator";
import { nameBatch } from "@/lib/character-builder/names";
import {
  changeBackground,
  changeClass,
  changeEdition,
  changeSpecies,
  type ChangePlan,
} from "@/lib/character-builder/changes";
import {
  DRAFT_FORMAT,
  DRAFT_VERSION,
  discardDraft,
  hasDecisions,
  readDrafts,
  saveDraft,
  type BuilderDraft,
  type DraftSave,
} from "@/lib/character-builder/drafts";
import { createOutcome, keptAfter } from "@/lib/character-builder/create-outcome";
import { initiativeChange, levelUpSummary } from "@/lib/character-builder/level-up";
import { downloadJson } from "@/lib/quire/table";
import { detailsOf, keepSetDetails } from "@/lib/character-builder/details";
import { BuilderDetails } from "@/components/characters/builder-details";
import { thirdPartyCredit } from "@/lib/quire/open5e";
import { formatCopper } from "@/lib/quire/money";
import { loadBuilderData, type BuilderData } from "@/lib/character-builder/load";
import type { ResourceLibrary } from "@/lib/quire/resource-packs";
import { Button, Modal } from "@/components/ui";

type Data = BuilderData;
const abilityName = (k: AbilityKey) => ABILITIES.find((a) => a.key === k)!.name;
const byKey = <T extends { key: string }>(list: T[]) => new Map(list.map((x) => [x.key, x]));
/** "Name (Book)" for anything that isn't an SRD. */
const label = (x: { name: string; book: string }) => (x.book ? `${x.name} (${x.book})` : x.name);
/** The first sentence of a text, for a card. */
const firstSentence = (text: string, max = 140) => {
  const s = text.replace(/\s+/g, " ").trim();
  const cut = /^(.{20,}?[.!?])\s/.exec(s)?.[1] ?? s;
  return cut.length > max ? `${cut.slice(0, max - 1)}…` : cut;
};
/** "Medium (about 4–7 feet tall) or Small (about 2–4 feet tall), chosen…" → "Medium or Small". */
const shortSize = (size: string) =>
  size
    .replace(/\([^)]*\)/g, "")
    .replace(/,.*$/, "")
    .replace(/\s+/g, " ")
    .trim();
/** Add the campaign's own content to the loaded rules (campaign keys never clash with Open5e's). */
function withCampaign(data: Data, content: CampaignContent | undefined): Data {
  if (!content) return data;
  return {
    ...data,
    classes: new Map([...data.classes, ...byKey(content.classes)]),
    subclasses: new Map([...data.subclasses, ...byKey(content.subclasses)]),
    feats: new Map([...data.feats, ...byKey(content.feats)]),
    spells: new Map([...data.spells, ...byKey(content.spells)]),
    species: [...data.species, ...content.species],
    backgrounds: [...data.backgrounds, ...content.backgrounds],
  };
}

type StepId =
  | "rules"
  | "species"
  | "class"
  | "background"
  | "scores"
  | "choices"
  | "improvements"
  | "hp"
  | "spells"
  | "equipment"
  | "review";
/**
 * The steps in groups (review, 2026-12-28: class, origin, abilities, options, spells when
 * relevant, equipment and review). A group with one step shows no heading of its own.
 */
const STEP_GROUP: Record<StepId, string> = {
  rules: "",
  class: "",
  species: "Origin",
  background: "Origin",
  scores: "",
  choices: "Options",
  improvements: "Options",
  hp: "Options",
  spells: "",
  equipment: "",
  review: "",
};
/** What each core class is about, in three words (the owner's prototype, 2026-12-28). */
const CLASS_TAGLINE: Record<string, string> = {
  Barbarian: "Rage & melee",
  Bard: "Music & support",
  Cleric: "Faith & healing",
  Druid: "Nature magic",
  Fighter: "Arms & armor",
  Monk: "Unarmed combat",
  Paladin: "Sacred oath",
  Ranger: "Tracking & archery",
  Rogue: "Stealth & skill",
  Sorcerer: "Innate magic",
  Warlock: "Pact magic",
  Wizard: "Arcane study",
};
const STEP_LABEL: Record<StepId, string> = {
  rules: "Start",
  species: "Species",
  class: "Class and level",
  background: "Background",
  scores: "Ability scores",
  choices: "Options",
  improvements: "Improvements and feats",
  hp: "Hit points",
  spells: "Spells",
  equipment: "Starting equipment",
  review: "Review",
};

/** One line under each step's heading (copy concept, 2026-12-28). */
const STEP_INTRO: Record<StepId, string> = {
  rules:
    "Which edition does your group use? Choose the 2024 or 2014 rules. Turn on third-party books if your DM allows them. You’ll see the source beside each option.",
  species: "Pick a species to see its traits. Choose a lineage if the rules ask for one.",
  class:
    "Choose your starting class and its level. If you’re multiclassing, add your other classes and check the total level.",
  background:
    "Choose how your character spent their time before adventuring. Open a background to see what it adds to the sheet.",
  scores: "Assign your scores. The larger number includes bonuses from your character choices.",
  choices:
    "Choose the skills, tools, languages and other options your build calls for. Open a choice to read the full rule.",
  improvements:
    "Review each eligible level. Pick an improvement or a feat from the options for that class.",
  hp: "Review hit points for the levels you’ve added. Check the total on your sheet before you move on.",
  spells:
    "Choose spells for each class. Spells already granted by your build are listed separately. C means concentration. R means ritual.",
  equipment:
    "Take the starting kit or spend the starting gold on gear. Any unspent coins stay on your sheet.",
  review:
    "Check the name, hit points, attacks, spells and equipment. Read any notes under Check these before you finish.",
};

/** The full source text of something, shown in the "Read more" panel. */
type ReadMore = {
  title: string;
  meta?: string;
  sections: { heading?: string; text: string }[];
  choose?: { label: string; chosen: boolean; run: () => void; disabled?: boolean };
};

/** Text that keeps its line breaks (SRD tables stay readable). */
function SourceText({ text }: { text: string }) {
  return <div className="cb-source">{text}</div>;
}

/**
 * Build a character (owner, 2026-12-24: "a character builder similar in functionality to DND
 * beyond with full integration with open5e"), step by step (2026-12-26 concept: one step per
 * screen, cards with details and Read more for the full source text, a sticky summary), with a
 * quick character mode that makes a whole legal character at once. SRD 5.2 / 5.1 from the bundled
 * Open5e rows. Create writes the same sheet an import makes; on a sheet the builder made, Edit
 * build / Level up rewrites only the build's parts.
 */
export function CharacterBuilder({
  open,
  onOpenChange,
  onCreate,
  editing,
  onSave,
  resourceLibrary,
  inline = false,
  createLabel = "Create character",
  approver,
  draft: openedDraft,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Saves the new character. Answering false means none was created (the person backed out): the
   * draft is kept. Throwing means it was refused: the draft is kept and the reason is shown. */
  onCreate?: (sheet: PlaySheet) => Promise<boolean | void> | boolean | void;
  /** A sheet the builder made: Edit build / Level up. */
  editing?: PlaySheet;
  onSave?: (sheet: PlaySheet) => Promise<void> | void;
  /**
   * The campaign's resource library (DM seat only receives it), for "This campaign's index".
   * Passed by the app; the public builder page has no campaign and passes nothing.
   */
  resourceLibrary?: ResourceLibrary;
  /** Drawn in the page instead of a dialog (the public builder page, 2026-12-26). */
  inline?: boolean;
  createLabel?: string;
  /**
   * The DM's name, when the builder runs in a campaign this person runs. Only then can a rules
   * conflict be recorded as a DM exception, and a saved character be marked approved.
   */
  approver?: string;
  /** A draft opened from a file: the builder starts from it (new builds only). */
  draft?: BuilderDraft;
}) {
  // A sheet being edited brings its own Personality & background text, so Review shows the
  // personal details as they are on the sheet now and a save writes back what was changed.
  const original = useMemo(() => {
    const built = editing ? readBuild(editing.source) : null;
    return built && editing ? { ...built, story: editing.description } : built;
  }, [editing]);
  const [loaded, setLoaded] = useState<Data>(),
    [error, setError] = useState(""),
    [build, setBuild] = useState<CharacterBuild>(() => original ?? blankBuild()),
    [busy, setBusy] = useState(false),
    [step, setStep] = useState<StepId>(editing ? "class" : "rules"),
    [more, setMore] = useState<ReadMore | null>(null),
    [summaryOpen, setSummaryOpen] = useState(false),
    [query, setQuery] = useState(""),
    [shopQuery, setShopQuery] = useState(""),
    [quick, setQuick] = useState({
      level: 1,
      classKey: "",
      speciesKey: "",
      backgroundKey: "",
      gold: false,
      rolled: false,
    }),
    // New builds pick a way to build on the Rules step, so the two never share a screen.
    [mode, setMode] = useState<"steps" | "quick">("steps"),
    [names, setNames] = useState<string[]>([]),
    // Drafts on this device (new builds), a change waiting for the player's yes, and the build
    // as it was before the last such change (Undo).
    [shelf, setShelf] = useState<{ drafts: BuilderDraft[]; available: boolean }>({
      drafts: [],
      available: true,
    }),
    [draftSaved, setDraftSaved] = useState<DraftSave | "">(""),
    [discarding, setDiscarding] = useState<string | null>(null),
    [plan, setPlan] = useState<{
      title: string;
      confirm: string;
      done: string;
      plan: ChangePlan;
    } | null>(null),
    [undo, setUndo] = useState<{ build: CharacterBuild; done: string } | null>(null),
    [pickingClass, setPickingClass] = useState<number | null>(null),
    [menuOpen, setMenuOpen] = useState(false),
    [quickNotes, setQuickNotes] = useState<string[]>([]),
    [exceptionFor, setExceptionFor] = useState<{ finding: string; reason: string } | null>(null);
  const top = useRef<HTMLDivElement>(null);
  // A dialog opened from here (the step menu, the summary, a change to confirm, Read more) gives
  // the focus back to the control that opened it. The dialogs open from state, so the control
  // last pressed is marked when one opens, and the dialog returns the focus to that mark.
  const pressed = useRef<HTMLElement | null>(null);
  const dialogOpen = menuOpen || summaryOpen || !!plan || !!more;
  useEffect(() => {
    if (!dialogOpen) return;
    document
      .querySelectorAll("[data-cb-opener]")
      .forEach((n) => n.removeAttribute("data-cb-opener"));
    pressed.current?.setAttribute("data-cb-opener", "");
  }, [dialogOpen]);
  const draftId = useRef<string | null>(null);
  const storage = () => {
    try {
      return window.localStorage;
    } catch {
      return undefined;
    }
  };
  // Saving keeps the changed sheet before the account has answered (the page's device copy, the
  // app's own sheet). When that sheet comes back as the character being edited it carries this
  // builder's own build, so a refused save leaves the player on their step with their edit.
  const latest = useRef(build);
  latest.current = build;
  const wasOpen = useRef(false);
  useEffect(() => {
    const opening = open && !wasOpen.current;
    wasOpen.current = open;
    if (open && !opening && original && isSameBuild(original, latest.current)) return;
    if (open && original) setBuild(original);
    if (open) setStep(original ? "class" : "rules");
    if (open && !original) {
      setShelf(readDrafts(storage()));
      if (openedDraft) {
        draftId.current = openedDraft.id;
        setBuild(openedDraft.build);
        setMode(openedDraft.mode);
        setStep(openedDraft.step as StepId);
      }
    }
  }, [open, original, openedDraft]);
  const thirdParty = !!build.sources?.thirdParty,
    useCampaign = !!build.sources?.campaign;
  useEffect(() => {
    if (!open) return;
    let live = true;
    setLoaded(undefined);
    loadBuilderData(build.edition, thirdParty)
      .then((d) => live && setLoaded(d))
      .catch(() => live && setError("The rules couldn't load. Try again."));
    return () => {
      live = false;
    };
  }, [open, build.edition, thirdParty]);
  // The campaign's own classes, feats and spells (its resource packs, which only the DM's seat
  // receives), offered when the DM ticks "This campaign's index".
  const content = useMemo(
    () =>
      loaded && resourceLibrary
        ? campaignContent(resourceLibrary, [...loaded.classes.values()])
        : undefined,
    [loaded, resourceLibrary],
  );
  const hasCampaign =
    !!content &&
    (content.classes.length +
      content.subclasses.length +
      content.species.length +
      content.backgrounds.length +
      content.feats.length +
      content.spells.length >
      0 ||
      content.incomplete.length > 0);
  const data = useMemo(
    () => (loaded ? withCampaign(loaded, useCampaign ? content : undefined) : undefined),
    [loaded, content, useCampaign],
  );
  const lineage = build.lineage ? data?.species.find((s) => s.key === build.lineage) : undefined;
  const species = data?.species.find((s) => s.key === build.species),
    background = data?.backgrounds.find((b) => b.key === build.background),
    first = data?.classes.get(build.classes[0]?.key ?? "");
  const buildData = useMemo<BuildData | undefined>(
    () =>
      data && {
        classes: data.classes,
        subclasses: data.subclasses,
        feats: data.feats,
        spells: data.spells,
        items: data.items,
        species,
        lineage,
        lineages: species ? data.species.filter((s) => s.parent === species.key) : [],
        background,
      },
    [data, species, lineage, background],
  );
  const result = useMemo(
    () => (buildData ? buildSheet(build, buildData) : undefined),
    [build, buildData],
  );
  // What the build worked out last time (Level up / Edit build), from its own species and
  // background, so the merge can tell the builder's values from the ones changed on the sheet.
  const previousResult = useMemo(
    () =>
      original && data
        ? buildSheet(original, {
            classes: data.classes,
            subclasses: data.subclasses,
            feats: data.feats,
            spells: data.spells,
            items: data.items,
            species: data.species.find((x) => x.key === original.species),
            lineage: original.lineage
              ? data.species.find((x) => x.key === original.lineage)
              : undefined,
            lineages: data.species.filter((x) => x.parent === original.species),
            background: data.backgrounds.find((b) => b.key === original.background),
          })
        : undefined,
    [original, data],
  );
  const set = (patch: Partial<CharacterBuild>) => setBuild((b) => ({ ...b, ...patch }));
  const setChoice = (id: string, values: string[]) =>
    setBuild((b) => ({ ...b, choices: { ...b.choices, [id]: values } }));
  const setBase = (key: AbilityKey, value: number) =>
    setBuild((b) => ({ ...b, scores: { ...b.scores, base: { ...b.scores.base, [key]: value } } }));
  const setClass = (i: number, patch: Partial<CharacterBuild["classes"][number]>) =>
    setBuild((b) => ({
      ...b,
      classes: b.classes.map((c, j) => (j === i ? { ...c, ...patch } : c)),
    }));
  const setImprovement = (slot: string, patch: Partial<Improvement>) =>
    setBuild((b) => {
      const current = b.improvements.find((i) => i.slot === slot) ?? { slot, kind: "asi" as const };
      return {
        ...b,
        improvements: [...b.improvements.filter((i) => i.slot !== slot), { ...current, ...patch }],
      };
    });
  const level = build.classes.reduce((n, c) => n + c.levels, 0);
  const slots = data ? improvementSlots(build, data.classes) : [];
  const equipmentChoices = (result?.choices ?? []).filter((c) => c.id.startsWith("kit2014:"));
  const optionChoices = (result?.choices ?? []).filter((c) => !c.id.startsWith("kit2014:"));
  const steps: StepId[] = [
    "rules",
    // Class first: it decides which scores, skills and spells matter (the review's default).
    "class",
    "species",
    "background",
    "scores",
    ...(optionChoices.length ? (["choices"] as const) : []),
    ...(slots.length ? (["improvements"] as const) : []),
    ...(level > 1 ? (["hp"] as const) : []),
    ...(result?.spellNeeds.length ? (["spells"] as const) : []),
    ...(!editing ? (["equipment"] as const) : []),
    "review",
  ];
  const current = steps.includes(step) ? step : "review";
  const index = steps.indexOf(current);
  // A reminder names its step and its field (ids from the rules engine). After the step is
  // drawn, the field's first control is scrolled into view and focused, so the player lands on
  // the thing to fix rather than on the reminder they tapped.
  const [focusField, setFocusField] = useState<{ field: string; n: number } | null>(null);
  useEffect(() => {
    if (!focusField) return;
    const root = top.current;
    if (!root) return;
    const tries = [focusField.field, focusField.field.split(":")[0]!];
    const esc = (v: string) => v.replace(/["\\]/g, "\\$&");
    const host =
      tries.map((f) => root.querySelector<HTMLElement>(`[data-field="${esc(f)}"]`)).find(Boolean) ??
      root.querySelector<HTMLElement>(".cb-main");
    if (!host) return;
    const control = host.matches("input, select, textarea, button")
      ? host
      : (host.querySelector<HTMLElement>(
          "input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])",
        ) ?? host);
    if (control === host && !host.hasAttribute("tabindex")) host.setAttribute("tabindex", "-1");
    control.scrollIntoView?.({ block: "center" });
    control.focus({ preventScroll: true });
  }, [focusField]);
  const go = (to: StepId, field?: string) => {
    // A reminder followed from a dialog sends the focus to its control, not back to the opener.
    if (field)
      document
        .querySelectorAll("[data-cb-opener]")
        .forEach((n) => n.removeAttribute("data-cb-opener"));
    setFocusField(field ? { field, n: Date.now() } : null);
    setStep(to);
    setQuery("");
    setSummaryOpen(false);
    top.current?.scrollIntoView?.({ block: "start" });
  };
  const credits = () => [
    ...(result?.books ?? []).map((k) => thirdPartyCredit(k)),
    ...([
      species,
      lineage,
      background,
      ...build.classes.map((c) => data?.classes.get(c.key)),
      ...(result?.spells ?? []),
      ...(result?.feats ?? []),
    ].some((x) => x?.book === CAMPAIGN_BOOK)
      ? [`Some options come from ${CAMPAIGN_BOOK} (the DM's own workbook).`]
      : []),
  ];
  /**
   * The sheet this build makes: a new one, or the existing sheet with the build merged in
   * (damage, equipment, coins, notes and anything changed on the sheet are kept). Review and
   * the save both use it, so what is shown is what is saved. Throws when the sheet can't hold it.
   */
  function finishedSheet(): PlaySheet | undefined {
    if (!first || !result) return undefined;
    const sheetData = { cls: first, background, credits: credits() };
    // A DM saving a character into their own campaign approves it for that campaign.
    const stamped: CharacterBuild = {
      ...build,
      calc: CALC_VERSION,
      ...(approver
        ? { approval: { by: approver, at: new Date().toISOString().slice(0, 10) } }
        : {}),
    };
    return editing
      ? applyBuild(
          editing,
          stamped,
          result,
          sheetData,
          previousResult ? { result: previousResult } : "",
        )
      : toPlaySheet(stamped, result, sheetData);
  }
  async function finish() {
    if (!first || !result || busy) return;
    setBusy(true);
    setError("");
    try {
      // The same sheet Review showed: built by the one function, from the same inputs.
      const sheet = finishedSheet();
      if (!sheet) return;
      if (editing && onSave) await onSave(sheet);
      else {
        // Only a character that now exists ends the draft: a refusal, a failure or a "no" to the
        // screen's own question keeps the builder open with its choices, and says so.
        const outcome = await createOutcome(() => onCreate?.(sheet));
        if (!outcome.created) {
          setError(outcome.message);
          return;
        }
        // Finished: it is a character now, no longer a draft.
        if (draftId.current) discardDraft(storage(), draftId.current);
        draftId.current = null;
        setShelf(readDrafts(storage()));
        setDraftSaved("");
        setBuild(blankBuild());
        setStep("rules");
      }
      onOpenChange(false);
    } catch (e) {
      setError(keptAfter(e instanceof Error ? e.message : ""));
    } finally {
      setBusy(false);
    }
  }
  const quickOptions = () => ({
    edition: build.edition,
    level: quick.level,
    classKey: quick.classKey || undefined,
    speciesKey: quick.speciesKey || undefined,
    backgroundKey: quick.backgroundKey || undefined,
    gold: quick.gold,
    scores: quick.rolled ? ("rolled" as const) : ("standard" as const),
  });
  const newSeed = () => Math.floor(Math.random() * 0xffffffff);
  /** What the Quick form fixes, in words. */
  const lockedText = () =>
    [
      `level ${quick.level}`,
      data?.classes.get(quick.classKey)?.name,
      data?.species.find((x) => x.key === quick.speciesKey)?.name,
      data?.backgrounds.find((b) => b.key === quick.backgroundKey)?.name,
      quick.gold ? "starting gold" : "",
      quick.rolled ? "rolled scores" : "",
      `the ${build.edition} rules`,
    ]
      .filter(Boolean)
      .join(", ");
  /** A suggested build from a fresh seed: what the player fixed is kept, the rest is drawn. */
  function makeQuick(options = quickOptions()) {
    if (!data) return;
    const made = quickFromSeed(data, options, newSeed());
    if (hasDecisions(build)) setUndo({ build, done: "A quick character replaced the choices." });
    // Who plays the character, and an alignment already chosen, are the player's own.
    setBuild({
      ...made.build,
      story: keepSetDetails(made.build.story ?? "", build.story ?? "") || undefined,
      sources: build.sources,
    });
    setQuickNotes(made.notes);
    go("review");
  }

  // ── Changes that would clear other choices: shown first, applied only on a yes ───────────
  /** Apply a plan now if it loses nothing; otherwise ask, naming what stays and what goes. */
  function propose(next: ChangePlan, title: string, confirm: string, done: string) {
    if (next.next === build) return;
    if (!next.cleared.length) {
      setBuild(next.next);
      return;
    }
    setPlan({ title, confirm, done, plan: next });
  }
  function applyPlan() {
    if (!plan) return;
    setUndo({ build, done: plan.done });
    setBuild(plan.plan.next);
    setPlan(null);
    setPickingClass(null);
  }
  async function proposeEdition(ed: "2024" | "2014") {
    if (!data || ed === build.edition) return;
    if (!hasDecisions(build)) {
      set({ edition: ed });
      return;
    }
    try {
      // The other edition's rules, to match this character's choices by name.
      const target = await loadBuilderData(ed, thirdParty);
      propose(
        changeEdition(build, ed, data, target),
        `Change to the ${ed} rules?`,
        "Change the rules",
        `Changed to the ${ed} rules.`,
      );
    } catch {
      setError("The rules couldn't load. Try again.");
    }
  }
  function chooseClass(i: number, key: string) {
    if (!data) return;
    const old = build.classes[i];
    const to = data.classes.get(key);
    if (!old?.key || !data.classes.get(old.key)) {
      // Nothing chosen in this row yet: nothing to carry or lose.
      if (i === 0)
        set({
          classes: build.classes.map((y, j) => (j === 0 ? { key, levels: y.levels } : y)),
          classSkills: [],
          classEquipment: "A",
        });
      else setClass(i, { key, subclass: undefined, own: undefined });
      setPickingClass(null);
      return;
    }
    const was = data.classes.get(old.key)!.name;
    const next = changeClass(build, i, key, data);
    if (!next.cleared.filter((c) => c !== `Class: ${was} ${old.levels}`).length) {
      setBuild(next.next);
      setPickingClass(null);
      return;
    }
    propose(
      next,
      `Change ${was} to ${to?.name ?? "another class"}?`,
      "Change class",
      `Changed ${was} to ${to?.name ?? "another class"}.`,
    );
  }
  const chooseSpecies = (key: string) =>
    data &&
    propose(
      changeSpecies(build, key, data),
      "Change species?",
      "Change species",
      "Changed species.",
    );
  const chooseBackground = (key: string) =>
    data &&
    propose(
      changeBackground(build, key, data),
      "Change background?",
      "Change background",
      "Changed background.",
    );

  // ── Drafts on this device (new builds) ───────────────────────────────────────────────────
  const draftLabel = () =>
    [
      build.name.trim() || "Unnamed",
      (lineage ?? species)?.name,
      build.classes
        .map((c) => {
          const cls = data?.classes.get(c.key);
          return cls ? `${cls.name} ${c.levels}` : "";
        })
        .filter(Boolean)
        .join(" / "),
      `${build.edition} rules`,
    ]
      .filter(Boolean)
      .join(" · ");
  const draftNow = (): BuilderDraft => ({
    format: DRAFT_FORMAT,
    v: DRAFT_VERSION,
    id: draftId.current ?? (draftId.current = crypto.randomUUID()),
    updatedAt: Date.now(),
    step,
    mode,
    label: draftLabel(),
    build,
  });
  // Autosave shortly after a change. A new character becomes a draft with its first decision.
  useEffect(() => {
    if (!open || editing || !data || !hasDecisions(build)) return;
    const timer = setTimeout(() => {
      const outcome = saveDraft(storage(), draftNow());
      setDraftSaved(outcome);
      if (outcome === "saved") setShelf(readDrafts(storage()));
    }, 400);
    return () => clearTimeout(timer);
    // The draft is the build, the step and the mode; the label follows the build.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [build, step, mode, open, editing, !!data]);
  function resume(d: BuilderDraft) {
    draftId.current = d.id;
    setBuild(d.build);
    setMode(d.mode);
    setUndo(null);
    setQuickNotes([]);
    go(d.step as StepId);
  }
  /** A fresh character. The one in progress stays on the shelf as a draft. */
  function startAnother() {
    draftId.current = null;
    setBuild({ ...blankBuild(), edition: build.edition, sources: build.sources });
    setUndo(null);
    setQuickNotes([]);
    setDraftSaved("");
    go("rules");
  }
  function discard(id: string) {
    discardDraft(storage(), id);
    setShelf(readDrafts(storage()));
    setDiscarding(null);
    if (draftId.current === id) {
      draftId.current = null;
      setBuild({ ...blankBuild(), edition: build.edition, sources: build.sources });
      setDraftSaved("");
    }
  }
  const downloadDraft = () =>
    void downloadJson(
      `${(build.name.trim() || "character").replace(/[^\p{L}\p{N}]+/gu, "_")}-draft.json`,
      draftNow(),
    );

  // ── Read more ────────────────────────────────────────────────────────────────────────────
  const featByName = (name: string) =>
    data && [...data.feats.values()].find((f) => f.name.toLowerCase() === name.toLowerCase());
  const spellByName = (name: string) =>
    data && [...data.spells.values()].find((s) => s.name.toLowerCase() === name.toLowerCase());
  const featMore = (f: FeatRules, choose?: ReadMore["choose"]): ReadMore => ({
    title: f.name,
    meta: [f.type && `${f.type} feat`, f.prerequisite && `Prerequisite: ${f.prerequisite}`, f.book]
      .filter(Boolean)
      .join(" · "),
    sections: [{ text: f.desc }],
    choose,
  });
  const spellMore = (s: SpellRules, choose?: ReadMore["choose"]): ReadMore => ({
    title: s.name,
    meta: [
      s.level ? `Level ${s.level} ${s.school}` : `${s.school} cantrip`,
      s.concentration && "Concentration",
      s.ritual && "Ritual",
      s.classes.join(", "),
      s.book,
    ]
      .filter(Boolean)
      .join(" · "),
    sections: [{ text: s.desc }],
    choose,
  });
  const itemMore = (i: ItemInfo, choose?: ReadMore["choose"]): ReadMore => ({
    title: i.name,
    meta: [formatCopper(i.copper), i.weight ? `${i.weight} lb` : "", i.category]
      .filter(Boolean)
      .join(" · "),
    sections: [
      ...(i.weapon
        ? [
            {
              heading: "Weapon",
              text: [
                `${i.weapon.dice} ${i.weapon.type}`,
                i.weapon.simple ? "Simple" : "Martial",
                i.weapon.ranged ? `ranged ${i.weapon.range} ft` : "melee",
                i.weapon.finesse && "finesse",
                i.weapon.light && "light",
                i.weapon.heavy && "heavy",
                i.weapon.twoHanded && "two-handed",
                i.weapon.versatile && `versatile ${i.weapon.versatile}`,
                i.weapon.thrown && `thrown ${i.weapon.thrown}`,
                i.weapon.mastery && `mastery ${i.weapon.mastery}`,
              ]
                .filter(Boolean)
                .join(" · "),
            },
          ]
        : []),
      ...(i.armor
        ? [
            {
              heading: "Armor",
              text:
                i.armor.category === "shield"
                  ? `Shield: +${i.armor.base} AC`
                  : `${i.armor.category} armor · AC ${i.armor.base}${i.armor.addDex ? ` + Dex${i.armor.dexCap != null ? ` (max ${i.armor.dexCap})` : ""}` : ""}${i.armor.strength ? ` · Strength ${i.armor.strength}` : ""}${i.armor.stealth ? " · Stealth disadvantage" : ""}`,
            },
          ]
        : []),
    ],
    choose,
  });
  /** Read more for a choice's option: a feat or a spell when it is one, else nothing. */
  const optionMore = (value: string): ReadMore | null => {
    const f = featByName(value);
    if (f) return featMore(f);
    const s = spellByName(value);
    if (s) return spellMore(s);
    const i = data?.items.get(value.toLowerCase().replace(/[^a-z0-9]/g, ""));
    return i ? itemMore(i) : null;
  };

  // ── Pieces ───────────────────────────────────────────────────────────────────────────────
  const card = ({
    id,
    name,
    blurb,
    chosen,
    onChoose,
    readMore,
    tags,
  }: {
    id: string;
    name: string;
    blurb: ReactNode;
    chosen: boolean;
    onChoose: () => void;
    readMore?: () => void;
    tags?: string[];
  }) => (
    <article
      key={id}
      className={chosen ? "cb-card is-chosen" : "cb-card"}
      role="listitem"
      aria-label={name}
    >
      <h4>{name}</h4>
      {tags && tags.length > 0 && (
        <p className="cb-tags">
          {tags.map((t) => (
            <span key={t}>{t}</span>
          ))}
        </p>
      )}
      <p className="cb-blurb">{blurb}</p>
      <div className="cb-card-actions">
        <Button variant={chosen ? "primary" : "secondary"} aria-pressed={chosen} onClick={onChoose}>
          {chosen ? `${name} ✓` : `Choose ${name}`}
        </Button>
        {readMore && (
          <button
            type="button"
            className="cb-link"
            onClick={readMore}
            aria-label={`Read more about ${name}`}
          >
            Read more
          </button>
        )}
      </div>
    </article>
  );
  const search = (placeholder: string) => (
    <input
      type="search"
      className="cb-search"
      aria-label={placeholder}
      placeholder={placeholder}
      value={query}
      onChange={(e) => setQuery(e.target.value)}
    />
  );
  const matches = (text: string) =>
    !query.trim() || text.toLowerCase().includes(query.trim().toLowerCase());
  /**
   * A chip in a list that takes a fixed number (owner, 2026-12-29: "You can select more than you
   * are supposed to"): once the number is reached the others close until one is unticked.
   */
  const chipClass = (chosen: boolean, full: boolean) =>
    chosen ? "cb-chip is-chosen" : full ? "cb-chip is-closed" : "cb-chip";

  function choiceField(c: Choice) {
    const picked = build.choices?.[c.id] ?? [];
    const one = c.count === 1;
    const toggle = (v: string) =>
      setChoice(
        c.id,
        one
          ? [v]
          : picked.includes(v)
            ? picked.filter((x) => x !== v)
            : picked.length >= c.count
              ? [...picked.slice(1), v]
              : [...picked, v],
      );
    return (
      <fieldset key={c.id} className="cb-choice" aria-label={c.label} data-field={`choice:${c.id}`}>
        <legend>
          {c.label} {c.count > 1 ? `(choose ${c.count}: ${picked.length} chosen)` : ""}
        </legend>
        <div className="cb-chips">
          {c.options.map((o) => {
            const info = optionMore(o.value);
            return (
              <span
                key={o.value}
                className={picked.includes(o.value) ? "cb-chip is-chosen" : "cb-chip"}
              >
                <label>
                  <input
                    type={one ? "radio" : "checkbox"}
                    name={c.id}
                    checked={picked.includes(o.value)}
                    onChange={() => toggle(o.value)}
                  />
                  {o.label}
                  {o.hint && <small> · {o.hint}</small>}
                </label>
                {info && (
                  <button
                    type="button"
                    className="cb-link"
                    aria-label={`Read more about ${o.label}`}
                    onClick={() =>
                      setMore({
                        ...info,
                        choose: {
                          label: picked.includes(o.value) ? "Chosen" : `Choose ${o.label}`,
                          chosen: picked.includes(o.value),
                          run: () => toggle(o.value),
                        },
                      })
                    }
                  >
                    ⓘ
                  </button>
                )}
              </span>
            );
          })}
        </div>
      </fieldset>
    );
  }

  // ── Steps ────────────────────────────────────────────────────────────────────────────────
  const stepBody = (): ReactNode => {
    if (!data || !result) return null;
    switch (current) {
      case "rules": {
        const others = shelf.drafts.filter((d) => d.id !== draftId.current);
        const when = (at: number) =>
          at
            ? new Date(at).toLocaleString(undefined, {
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
              })
            : "";
        const firstClass = build.classes[0];
        return (
          <>
            {!editing && others.length > 0 && (
              <section className="cb-drafts" aria-label="Drafts on this device">
                <h4>Resume a draft</h4>
                <ul>
                  {others.map((d) => (
                    <li key={d.id}>
                      <span>
                        <strong>{d.label || "Unnamed"}</strong>
                        <small>Changed {when(d.updatedAt)}</small>
                      </span>
                      {discarding === d.id ? (
                        <span
                          className="cb-draft-actions"
                          role="group"
                          aria-label="Discard this draft?"
                        >
                          <span>Discard this draft?</span>
                          <Button variant="secondary" onClick={() => setDiscarding(null)}>
                            Keep it
                          </Button>
                          <Button onClick={() => discard(d.id)}>Discard draft</Button>
                        </span>
                      ) : (
                        <span className="cb-draft-actions">
                          <Button
                            onClick={() => resume(d)}
                            aria-label={`Resume ${d.label || "Unnamed"}`}
                          >
                            Resume
                          </Button>
                          <Button
                            variant="secondary"
                            onClick={() => setDiscarding(d.id)}
                            aria-label={`Discard ${d.label || "Unnamed"}`}
                          >
                            Discard
                          </Button>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {!editing && hasDecisions(build) && (
              <p className="cb-note">
                In progress: {draftLabel()}.{" "}
                <button type="button" className="cb-link" onClick={startAnother}>
                  Start another character
                </button>{" "}
                (this one stays as a draft).
              </p>
            )}
            {!editing && !shelf.available && (
              <p className="cb-note" role="status">
                This browser isn't keeping drafts (its storage is blocked), so an unfinished
                character would be lost with the page. Download draft file on the Review step keeps
                it.
              </p>
            )}
            {!editing && (
              <fieldset className="cb-choice" data-field="mode">
                <legend>How do you want to build?</legend>
                <div className="cb-switch">
                  {(["steps", "quick"] as const).map((m) => (
                    <label key={m} className={mode === m ? "is-chosen" : ""}>
                      <input
                        type="radio"
                        name="build-mode"
                        checked={mode === m}
                        onChange={() => setMode(m)}
                      />{" "}
                      {m === "steps" ? "Step by step" : "Quick character"}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {/* The step's intro (copy concept) is about the rules, so it sits with them. */}
            <p className="cb-note cb-intro">{STEP_INTRO.rules}</p>
            <div className="cb-row cb-start-row">
              <fieldset className="cb-choice" data-field="edition">
                <legend>Which rules?</legend>
                <div className="cb-switch">
                  {(["2024", "2014"] as const).map((ed) => (
                    <label key={ed} className={build.edition === ed ? "is-chosen" : ""}>
                      <input
                        type="radio"
                        name="edition"
                        checked={build.edition === ed}
                        onChange={() => void proposeEdition(ed)}
                      />{" "}
                      {ed === "2024" ? "2024 rules (SRD 5.2)" : "2014 rules (SRD 5.1)"}
                    </label>
                  ))}
                </div>
              </fieldset>
              {!editing && mode === "steps" && build.classes.length === 1 && firstClass && (
                <label>
                  Starting level
                  <select
                    aria-label="Starting level"
                    value={firstClass.levels}
                    onChange={(e) => setClass(0, { levels: Number(e.target.value) })}
                  >
                    {Array.from({ length: 20 }, (_, n) => n + 1).map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <label className="cb-check">
              <input
                type="checkbox"
                checked={thirdParty}
                onChange={(e) =>
                  set({ sources: { ...build.sources, thirdParty: e.target.checked } })
                }
              />{" "}
              Also offer the third-party books (Black Flag, Tome of Heroes and the others Open5e
              carries)
            </label>
            {hasCampaign && (
              <label className="cb-check">
                <input
                  type="checkbox"
                  checked={useCampaign}
                  onChange={(e) =>
                    set({ sources: { ...build.sources, campaign: e.target.checked } })
                  }
                />{" "}
                Also offer {CAMPAIGN_BOOK}
              </label>
            )}
            {useCampaign && content && content.incomplete.length > 0 && (
              <p className="cb-note">
                Not usable yet:{" "}
                {content.incomplete
                  .map((i) => `${i.name} (${i.category}: needs ${i.missing})`)
                  .join("; ")}
                . Add the builder columns in your index workbook and import it again.
              </p>
            )}
            <p className="cb-note">
              You can’t choose more than a choice allows. Anything else off the rules is listed
              under Check these. Third-party options name their book and are credited on the sheet.
              {editing &&
                " Saving keeps damage taken, equipment, coins, your own notes and spells, and any Armor Class or attack you changed on the sheet."}
            </p>
            {!editing && mode === "steps" && (
              <p className="cb-note">
                Choose each part yourself, one step at a time. Start with Next:{" "}
                {STEP_LABEL[steps[1]!]}.
              </p>
            )}
            {!editing && mode === "quick" && (
              <section className="cb-quick" aria-label="Quick character">
                <p className="cb-note">
                  Choose a level. Set a class or species if you have one in mind, or leave either
                  open. Lootsplitter fills in the sheet and suggests a name and a starting story.
                  You can change the result before you finish.
                </p>
                <div className="cb-row">
                  <label>
                    Level
                    <select
                      aria-label="Quick character level"
                      value={quick.level}
                      onChange={(e) => setQuick({ ...quick, level: Number(e.target.value) })}
                    >
                      {Array.from({ length: 20 }, (_, n) => n + 1).map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Class
                    <select
                      aria-label="Quick character class"
                      value={quick.classKey}
                      onChange={(e) => setQuick({ ...quick, classKey: e.target.value })}
                    >
                      <option value="">Any class</option>
                      {[...data.classes.values()].map((c) => (
                        <option key={c.key} value={c.key}>
                          {label(c)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Species
                    <select
                      aria-label="Quick character species"
                      value={quick.speciesKey}
                      onChange={(e) => setQuick({ ...quick, speciesKey: e.target.value })}
                    >
                      <option value="">Any species</option>
                      {data.species
                        .filter((x) => !x.parent)
                        .map((x) => (
                          <option key={x.key} value={x.key}>
                            {label(x)}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Background
                    <select
                      aria-label="Quick character background"
                      value={quick.backgroundKey}
                      onChange={(e) => setQuick({ ...quick, backgroundKey: e.target.value })}
                    >
                      <option value="">Any background</option>
                      {data.backgrounds.map((b) => (
                        <option key={b.key} value={b.key}>
                          {label(b)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="cb-check">
                  <input
                    type="checkbox"
                    checked={quick.gold}
                    onChange={(e) => setQuick({ ...quick, gold: e.target.checked })}
                  />{" "}
                  Take the starting gold and buy the gear
                </label>
                <label className="cb-check">
                  <input
                    type="checkbox"
                    checked={quick.rolled}
                    onChange={(e) => setQuick({ ...quick, rolled: e.target.checked })}
                  />{" "}
                  Roll the scores (4d6, drop the lowest)
                </label>
                <p className="cb-note" role="status">
                  Kept as you set it: {lockedText()}. Chosen for you: everything else.
                </p>
                <Button onClick={() => makeQuick()}>Make a quick character</Button>
              </section>
            )}
          </>
        );
      }
      case "species": {
        const roots = data.species.filter(
          (s) => !s.parent && matches(`${s.name} ${s.traits.map((t) => t.name).join(" ")}`),
        );
        const lineages = species ? data.species.filter((s) => s.parent === species.key) : [];
        const choice = lineage?.bonusChoice ?? species?.bonusChoice;
        const speciesMore = (s: (typeof roots)[number]): ReadMore => ({
          title: label(s),
          meta: [
            s.size,
            `speed ${s.speed} ft`,
            s.darkvision ? `darkvision ${s.darkvision} ft` : "",
            Object.entries(s.bonuses)
              .map(([k, v]) => `${abilityName(k as AbilityKey)} +${v}`)
              .join(", "),
          ]
            .filter(Boolean)
            .join(" · "),
          sections: [
            ...s.traits.map((t) => ({ heading: t.name, text: t.desc })),
            ...(data.species.some((l) => l.parent === s.key)
              ? [
                  {
                    heading: "Lineages",
                    text: data.species
                      .filter((l) => l.parent === s.key)
                      .map((l) => l.name)
                      .join(", "),
                  },
                ]
              : []),
          ],
          choose: {
            label: build.species === s.key ? "Chosen" : `Choose ${s.name}`,
            chosen: build.species === s.key,
            run: () => chooseSpecies(s.key),
          },
        });
        return (
          <>
            {search("Search species")}
            <div
              className="cb-cards"
              role="list"
              aria-label="Species to choose from"
              data-field="species"
            >
              {roots.map((s) =>
                card({
                  id: s.key,
                  name: label(s),
                  tags: [
                    shortSize(s.size),
                    `${s.speed} ft`,
                    ...(s.darkvision ? [`darkvision ${s.darkvision}`] : []),
                  ],
                  blurb: s.traits.map((t) => t.name).join(" · "),
                  chosen: build.species === s.key,
                  onChoose: () => chooseSpecies(s.key),
                  readMore: () => setMore(speciesMore(s)),
                }),
              )}
            </div>
            {lineages.length > 0 && (
              <>
                <h4>Lineage or subrace</h4>
                <div className="cb-cards" role="list" aria-label="Lineages" data-field="lineage">
                  {lineages.map((l) =>
                    card({
                      id: l.key,
                      name: label(l),
                      tags: Object.entries(l.bonuses).map(
                        ([k, v]) => `${abilityName(k as AbilityKey)} +${v}`,
                      ),
                      blurb: l.traits.map((t) => t.name).join(" · "),
                      chosen: build.lineage === l.key,
                      onChoose: () => set({ lineage: build.lineage === l.key ? undefined : l.key }),
                      readMore: () =>
                        setMore({
                          ...speciesMore(l),
                          choose: {
                            label: build.lineage === l.key ? "Chosen" : `Choose ${l.name}`,
                            chosen: build.lineage === l.key,
                            run: () => set({ lineage: l.key }),
                          },
                        }),
                    }),
                  )}
                </div>
              </>
            )}
            {build.edition === "2014" && choice && (
              <fieldset className="cb-choice" data-field="species-bonuses">
                <legend>
                  {(lineage ?? species)!.name}: +{choice.amount} to {choice.count} abilities of your
                  choice
                </legend>
                <div className="cb-chips">
                  {ABILITIES.map((a) => (
                    <span
                      key={a.key}
                      className={chipClass(
                        !!build.bonuses[a.key],
                        Object.keys(build.bonuses).length >= choice.count,
                      )}
                    >
                      <label>
                        <input
                          type="checkbox"
                          checked={!!build.bonuses[a.key]}
                          disabled={
                            !build.bonuses[a.key] &&
                            Object.keys(build.bonuses).length >= choice.count
                          }
                          onChange={(e) => {
                            const next = { ...build.bonuses };
                            if (e.target.checked) next[a.key] = choice.amount;
                            else delete next[a.key];
                            set({ bonuses: next });
                          }}
                        />
                        {a.name}
                      </label>
                    </span>
                  ))}
                </div>
              </fieldset>
            )}
          </>
        );
      }
      case "class": {
        const classMore = (key: string): ReadMore => {
          const cls = data.classes.get(key)!;
          const byLevel = new Map<number, string[]>();
          for (const f of cls.allFeatures)
            byLevel.set(f.level, [...(byLevel.get(f.level) ?? []), f.name]);
          return {
            title: label(cls),
            meta: [
              `Hit die d${cls.hitDie}`,
              `saves ${cls.saves.map(abilityName).join(" and ")}`,
              cls.primary && `primary ${cls.primary}`,
            ]
              .filter(Boolean)
              .join(" · "),
            sections: [
              {
                heading: "Proficiencies",
                text: [
                  `Armor: ${cls.armor || "none"}`,
                  `Weapons: ${cls.weapons || "none"}`,
                  `Skills: choose ${cls.skills.count} from ${cls.skills.from.join(", ")}`,
                ].join("\n"),
              },
              { heading: "Starting equipment", text: cls.equipmentText || cls.equipment },
              {
                heading: "Features by level",
                text: [...byLevel]
                  .sort((a, b) => a[0] - b[0])
                  .map(([l, n]) => `${l}: ${[...new Set(n)].join(", ")}`)
                  .join("\n"),
              },
              ...cls.allFeatures
                .filter((f, i, all) => all.findIndex((g) => g.name === f.name) === i)
                .map((f) => ({ heading: `${f.name} (level ${f.level})`, text: f.desc })),
            ],
          };
        };
        const subMore = (key: string, onChoose: () => void, chosen: boolean): ReadMore => {
          const sub = data.subclasses.get(key)!;
          return {
            title: label(sub),
            meta: `${data.classes.get(sub.classKey)?.name ?? ""} subclass${sub.writtenFor ? ` · written for the ${sub.writtenFor} rules` : ""}`,
            sections: [
              ...(sub.writtenFor
                ? [
                    {
                      heading: `With the ${build.edition} rules`,
                      text: `Taken at level ${data.classes.get(sub.classKey)?.subclassLevel ?? 3}, with everything it gives before then. Where it repeats something the class already has, your DM decides. Review sends it to Manual review.`,
                    },
                  ]
                : []),
              ...sub.features.map((f) => ({
                heading: `${f.name} (level ${f.level})`,
                text: f.desc,
              })),
            ],
            choose: { label: chosen ? "Chosen" : `Choose ${sub.name}`, chosen, run: onChoose },
          };
        };
        return (
          <>
            {build.classes.map((c, i) => {
              const cls = data.classes.get(c.key);
              const subs = [...data.subclasses.values()].filter((s) => s.classKey === c.key);
              return (
                <div
                  key={i}
                  className="cb-class"
                  role="group"
                  aria-label={i === 0 ? "Starting class" : `Class ${i + 1}`}
                >
                  {cls ? (
                    <div className="cb-class-head">
                      <div>
                        <h4>{label(cls)}</h4>
                        <p className="cb-note">
                          Hit die d{cls.hitDie}
                          {i === 0 && ` · saves ${cls.saves.map(abilityName).join(" and ")}`} ·
                          primary {cls.primary || "—"}
                        </p>
                      </div>
                      <label className="cb-stepper">
                        Levels
                        <span>
                          <button
                            type="button"
                            aria-label={`One level less${i ? ` (class ${i + 1})` : ""}`}
                            onClick={() => setClass(i, { levels: Math.max(1, c.levels - 1) })}
                          >
                            −
                          </button>
                          <input
                            aria-label={i === 0 ? "Levels" : `Class ${i + 1} levels`}
                            type="number"
                            min={1}
                            max={20}
                            value={c.levels}
                            onChange={(e) =>
                              setClass(i, {
                                levels: Math.max(
                                  1,
                                  Math.min(20, Math.round(Number(e.target.value) || 1)),
                                ),
                              })
                            }
                          />
                          <button
                            type="button"
                            aria-label={`One level more${i ? ` (class ${i + 1})` : ""}`}
                            onClick={() => setClass(i, { levels: Math.min(20, c.levels + 1) })}
                          >
                            +
                          </button>
                        </span>
                      </label>
                      <button
                        type="button"
                        className="cb-link"
                        onClick={() => setMore(classMore(c.key))}
                      >
                        Read more about {cls.name}
                      </button>
                      <button
                        type="button"
                        className="cb-link"
                        aria-expanded={pickingClass === i}
                        onClick={() => setPickingClass(pickingClass === i ? null : i)}
                      >
                        {pickingClass === i ? `Keep ${cls.name}` : "Change class"}
                      </button>
                      {i > 0 && (
                        <button
                          type="button"
                          className="cb-link"
                          onClick={() => {
                            setUndo({ build, done: `Removed ${cls.name}.` });
                            set({
                              classes: build.classes.filter((_, j) => j !== i),
                              spells: { ...build.spells, [c.key]: [] },
                            });
                          }}
                        >
                          Remove {cls.name}
                        </button>
                      )}
                    </div>
                  ) : null}
                  {(!cls || pickingClass === i) && (
                    <>
                      {i === 0 && search("Search classes")}
                      <div
                        className="cb-cards"
                        role="list"
                        data-field="class"
                        aria-label={
                          i === 0 ? "Classes to choose from" : `Class ${i + 1} to choose from`
                        }
                      >
                        {[...data.classes.values()]
                          .filter((x) => matches(x.name))
                          .map((x) =>
                            card({
                              id: x.key,
                              name: label(x),
                              tags: [
                                `d${x.hitDie}`,
                                x.primary,
                                ...(x.caster !== "NONE" ? ["spells"] : []),
                              ].filter(Boolean),
                              blurb: [
                                !x.book && CLASS_TAGLINE[x.name],
                                firstSentence(
                                  x.allFeatures
                                    .filter((f) => f.level === 1)
                                    .map((f) => f.name)
                                    .join(", ") || x.primary,
                                ),
                              ]
                                .filter(Boolean)
                                .join(". "),
                              chosen: x.key === c.key,
                              onChoose: () => chooseClass(i, x.key),
                              readMore: () =>
                                setMore({
                                  ...classMore(x.key),
                                  choose: {
                                    label: x.key === c.key ? "Chosen" : `Choose ${x.name}`,
                                    chosen: x.key === c.key,
                                    run: () => chooseClass(i, x.key),
                                  },
                                }),
                            }),
                          )}
                      </div>
                    </>
                  )}
                  {cls?.subclassLevel && c.levels >= cls.subclassLevel && (
                    <>
                      <h4>Subclass</h4>
                      {/* The SRDs hold one subclass a class (owner, 2026-12-29: "Only 1 subclass
                          is available for each class."): say where more come from. */}
                      {!thirdParty && (
                        <p className="cb-note">
                          The System Reference Document has one {cls.name} subclass.{" "}
                          <button
                            type="button"
                            className="cb-link"
                            onClick={() =>
                              set({ sources: { ...build.sources, thirdParty: true } })
                            }
                          >
                            Also offer the third-party books
                          </button>{" "}
                          for more, or write your own.
                        </p>
                      )}
                      <div
                        className="cb-cards"
                        role="list"
                        aria-label={`${cls.name} subclass`}
                        data-field={`subclass:${cls.key}`}
                      >
                        {subs.map((s) =>
                          card({
                            id: s.key,
                            name: label(s),
                            tags: s.writtenFor ? [`Written for the ${s.writtenFor} rules`] : undefined,
                            blurb: s.features
                              .map((f) => f.name)
                              .filter((n, k, all) => all.indexOf(n) === k)
                              .slice(0, 4)
                              .join(" · "),
                            chosen: !c.own && c.subclass === s.key,
                            onChoose: () => setClass(i, { subclass: s.key, own: undefined }),
                            readMore: () =>
                              setMore(
                                subMore(
                                  s.key,
                                  () => setClass(i, { subclass: s.key, own: undefined }),
                                  !c.own && c.subclass === s.key,
                                ),
                              ),
                          }),
                        )}
                        {card({
                          id: ownSubclassKey(cls.key),
                          name: "Your own subclass",
                          blurb:
                            "Name it and write what it gives. The builder can't check it, so Review sends it to Manual review for your DM.",
                          chosen: !!c.own,
                          onChoose: () =>
                            setClass(i, {
                              subclass: undefined,
                              own: c.own ?? { name: "", text: "" },
                            }),
                        })}
                      </div>
                      {c.own && (
                        <div className="cb-own-subclass" role="group" aria-label={`Your own ${cls.name} subclass`}>
                          <label>
                            Subclass name
                            <input
                              aria-label="Subclass name"
                              maxLength={OWN_SUBCLASS_NAME_MAX}
                              value={c.own.name}
                              onChange={(e) =>
                                setClass(i, { own: { name: e.target.value, text: c.own?.text ?? "" } })
                              }
                            />
                          </label>
                          <label>
                            Features
                            <textarea
                              aria-label="Subclass features"
                              rows={c.own.text ? 8 : 4}
                              maxLength={OWN_SUBCLASS_TEXT_MAX}
                              value={c.own.text}
                              onChange={(e) =>
                                setClass(i, { own: { name: c.own?.name ?? "", text: e.target.value } })
                              }
                            />
                          </label>
                          <p className="cb-note">
                            Written on the sheet under Features as you write it here.
                          </p>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
            {level < 20 && !!build.classes[0]?.key && build.classes.every((c) => c.key) && (
              <Button
                variant="secondary"
                onClick={() => set({ classes: [...build.classes, { key: "", levels: 1 }] })}
              >
                Add a class (multiclass)
              </Button>
            )}
            <p role="status">Character level {level}</p>
            {first && (
              <fieldset className="cb-choice" data-field="class-skills">
                <legend>
                  {first.name} skills: choose {first.skills.count} ({build.classSkills.length}{" "}
                  chosen)
                </legend>
                <div className="cb-chips">
                  {first.skills.from.map((s) => (
                    <span
                      key={s}
                      className={chipClass(
                        build.classSkills.includes(s),
                        build.classSkills.length >= first.skills.count,
                      )}
                    >
                      <label>
                        <input
                          type="checkbox"
                          checked={build.classSkills.includes(s)}
                          disabled={
                            !build.classSkills.includes(s) &&
                            build.classSkills.length >= first.skills.count
                          }
                          onChange={() =>
                            set({
                              classSkills: build.classSkills.includes(s)
                                ? build.classSkills.filter((x) => x !== s)
                                : [...build.classSkills, s],
                            })
                          }
                        />
                        {s}
                        {background?.skills.includes(s) && <small> (from background)</small>}
                      </label>
                    </span>
                  ))}
                </div>
              </fieldset>
            )}
          </>
        );
      }
      case "background": {
        const bgMore = (key: string): ReadMore => {
          const b = data.backgrounds.find((x) => x.key === key)!;
          const feat = b.feat ? featByName(b.feat.replace(/\s*\(.*\)\s*$/, "")) : undefined;
          return {
            title: label(b),
            meta: b.abilities.length
              ? `Ability scores: ${b.abilities.map(abilityName).join(", ")}`
              : undefined,
            sections: [
              { heading: "Skills", text: b.skills.join(", ") || "—" },
              ...(b.tools ? [{ heading: "Tools", text: b.tools }] : []),
              ...(b.languages ? [{ heading: "Languages", text: b.languages }] : []),
              ...(b.feat ? [{ heading: `Feat: ${b.feat}`, text: feat?.desc ?? "" }] : []),
              { heading: "Equipment", text: b.equipment || "—" },
            ],
            choose: {
              label: build.background === key ? "Chosen" : `Choose ${b.name}`,
              chosen: build.background === key,
              run: () => chooseBackground(key),
            },
          };
        };
        const bonusMode =
          Object.values(build.bonuses).some((v) => v === 2) ||
          Object.keys(build.bonuses).length === 0
            ? "2-1"
            : "1-1-1";
        const plus = (amount: number) =>
          (ABILITIES.find((a) => build.bonuses[a.key] === amount)?.key ?? "") as AbilityKey | "";
        // A background from an older book lists no abilities: with the 2024 rules any may be raised.
        const anyAbility = !!background && background.abilities.length === 0;
        const bonusAbilities = anyAbility
          ? ABILITIES.map((a) => a.key)
          : (background?.abilities ?? []);
        return (
          <>
            {search("Search backgrounds")}
            <div
              className="cb-cards"
              role="list"
              aria-label="Backgrounds to choose from"
              data-field="background"
            >
              {data.backgrounds
                .filter((b) => matches(`${b.name} ${b.skills.join(" ")}`))
                .map((b) =>
                  card({
                    id: b.key,
                    name: label(b),
                    tags: b.abilities.map((k) => abilityName(k).slice(0, 3)),
                    blurb: [b.skills.join(", "), b.feat && `feat ${b.feat}`]
                      .filter(Boolean)
                      .join(" · "),
                    chosen: build.background === b.key,
                    onChoose: () => chooseBackground(b.key),
                    readMore: () => setMore(bgMore(b.key)),
                  }),
                )}
            </div>
            {background && build.edition === "2024" && (
              <fieldset className="cb-choice" data-field="bonuses">
                <legend>
                  Ability bonuses (
                  {anyAbility
                    ? "any abilities: this background is from an older book"
                    : background.abilities.map(abilityName).join(", ")}
                  )
                </legend>
                <div className="cb-switch">
                  <label className={bonusMode === "2-1" ? "is-chosen" : ""}>
                    <input
                      type="radio"
                      name="bonus-mode"
                      checked={bonusMode === "2-1"}
                      onChange={() => set({ bonuses: {} })}
                    />{" "}
                    +2 to one and +1 to another
                  </label>
                  <label className={bonusMode === "1-1-1" ? "is-chosen" : ""}>
                    <input
                      type="radio"
                      name="bonus-mode"
                      checked={bonusMode === "1-1-1"}
                      onChange={() =>
                        set({
                          bonuses: Object.fromEntries(
                            bonusAbilities.slice(0, 3).map((k) => [k, 1]),
                          ),
                        })
                      }
                    />{" "}
                    {anyAbility ? "+1 to three abilities" : "+1 to all three"}
                  </label>
                </div>
                {bonusMode === "1-1-1" && anyAbility && (
                  <div className="cb-row">
                    {[0, 1, 2].map((i) => {
                      const picked = bonusAbilities.filter((k) => build.bonuses[k] === 1);
                      return (
                        <label key={i}>
                          +1 to
                          <select
                            aria-label={`+1 to, ${i + 1} of 3`}
                            value={picked[i] ?? ""}
                            onChange={(e) => {
                              const next = [...picked];
                              next[i] = e.target.value as AbilityKey;
                              set({ bonuses: Object.fromEntries(next.map((k) => [k, 1])) });
                            }}
                          >
                            {bonusAbilities
                              .filter((k) => k === picked[i] || !picked.includes(k))
                              .map((k) => (
                                <option key={k} value={k}>
                                  {abilityName(k)}
                                </option>
                              ))}
                          </select>
                        </label>
                      );
                    })}
                  </div>
                )}
                {bonusMode === "2-1" && (
                  <div className="cb-row">
                    {[2, 1].map((amount) => (
                      <label key={amount}>
                        +{amount} to
                        <select
                          aria-label={`+${amount} to`}
                          value={plus(amount)}
                          onChange={(e) => {
                            const next: Partial<Record<AbilityKey, number>> = {};
                            const other = plus(amount === 2 ? 1 : 2);
                            if (other && other !== e.target.value)
                              next[other] = amount === 2 ? 1 : 2;
                            if (e.target.value) next[e.target.value as AbilityKey] = amount;
                            set({ bonuses: next });
                          }}
                        >
                          <option value="">Choose</option>
                          {bonusAbilities.map((k) => (
                            <option key={k} value={k}>
                              {abilityName(k)}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                )}
              </fieldset>
            )}
          </>
        );
      }
      case "scores": {
        const used = new Map<number, number>();
        for (const a of ABILITIES)
          used.set(build.scores.base[a.key], (used.get(build.scores.base[a.key]) ?? 0) + 1);
        const setMethod = (method: CharacterBuild["scores"]["method"]) => {
          const base =
            method === "standard"
              ? (Object.fromEntries(ABILITIES.map((a, i) => [a.key, STANDARD_ARRAY[i]])) as Record<
                  AbilityKey,
                  number
                >)
              : (Object.fromEntries(
                  ABILITIES.map((a) => [a.key, method === "point-buy" ? 8 : 10]),
                ) as Record<AbilityKey, number>);
          set({ scores: { method, base } });
        };
        // The dice the builder rolled, when it did: the set of totals the scores must use.
        const dice = build.scores.method === "rolled" ? build.scores.rolls : undefined;
        const totals = rolledTotals(dice);
        const pool = build.scores.method === "standard" ? [...STANDARD_ARRAY] : totals;
        /**
         * Give an ability one of the set's values. If another ability holds it, the two trade,
         * so the set stays whole (each value used once) whatever is picked.
         */
        const assign = (key: AbilityKey, value: number) => {
          const mine = build.scores.base[key];
          const holder = ABILITIES.find((a) => a.key !== key && build.scores.base[a.key] === value);
          set({
            scores: {
              ...build.scores,
              base: {
                ...build.scores.base,
                [key]: value,
                ...(holder ? { [holder.key]: mine } : {}),
              },
            },
          });
        };
        const roll = () => {
          const rolled = rollDice(Math.random);
          const order = first ? abilityOrder(first) : ABILITIES.map((a) => a.key);
          set({
            scores: {
              method: "rolled",
              rolls: rolled,
              base: Object.fromEntries(
                order.map((k, i) => [k, rolled[i]![1]! + rolled[i]![2]! + rolled[i]![3]!]),
              ) as Record<AbilityKey, number>,
            },
          });
        };
        const suggest = () => {
          const order = abilityOrder(first);
          const values =
            build.scores.method === "standard"
              ? [...STANDARD_ARRAY]
              : ABILITIES.map((a) => build.scores.base[a.key]).sort((a, b) => b - a);
          set({
            scores: {
              ...build.scores,
              base: Object.fromEntries(order.map((k, i) => [k, values[i]!])) as Record<
                AbilityKey,
                number
              >,
            },
          });
        };
        return (
          <>
            <div className="cb-switch" role="radiogroup" aria-label="Method" data-field="scores">
              {(
                [
                  ["standard", "Standard array"],
                  ["point-buy", `Point buy (${POINT_BUDGET})`],
                  ["manual", "Rolled or your own"],
                ] as const
              ).map(([m, text]) => (
                <label
                  key={m}
                  className={
                    build.scores.method === m ||
                    (m === "manual" && build.scores.method === "rolled")
                      ? "is-chosen"
                      : ""
                  }
                >
                  <input
                    type="radio"
                    name="score-method"
                    checked={
                      build.scores.method === m ||
                      (m === "manual" && build.scores.method === "rolled")
                    }
                    onChange={() => setMethod(m)}
                  />{" "}
                  {text}
                </label>
              ))}
            </div>
            {build.scores.method === "point-buy" && (
              <p role="status">
                {POINT_BUDGET -
                  (Number.isFinite(pointBuySpent(build.scores.base))
                    ? pointBuySpent(build.scores.base)
                    : POINT_BUDGET)}{" "}
                points left
              </p>
            )}
            {(build.scores.method === "manual" || build.scores.method === "rolled") && (
              <div className="cb-rolls">
                <div className="cb-chips">
                  <Button variant="secondary" onClick={roll}>
                    {totals ? "Roll again" : "Roll 4d6 for me"}
                  </Button>
                  {totals && (
                    <Button
                      variant="secondary"
                      onClick={() => set({ scores: { method: "manual", base: build.scores.base } })}
                    >
                      Type my own scores
                    </Button>
                  )}
                </div>
                {totals && dice ? (
                  <ul aria-label="Rolled dice" className="cb-dice">
                    {dice.map((d, n) => (
                      <li key={n}>
                        <strong>{totals[n]}</strong> = {d[3]} + {d[2]} + {d[1]}{" "}
                        <small>(dropped {d[0]})</small>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="cb-note">
                    Scores typed in here can't be confirmed by the builder, so the character goes to
                    Manual review. Rolling here keeps the dice with the character.
                  </p>
                )}
              </div>
            )}
            {first && (
              <Button variant="secondary" onClick={suggest}>
                Place them for a {first.name}
              </Button>
            )}
            <div className="cb-scores">
              {ABILITIES.map((a) => {
                const total = result.scores[a.key];
                return (
                  <label key={a.key} className="cb-score">
                    <span>{a.name}</span>
                    {pool ? (
                      <select
                        aria-label={`${a.name} score`}
                        value={build.scores.base[a.key]}
                        onChange={(e) => assign(a.key, Number(e.target.value))}
                      >
                        {/* A value outside the set (an older build) stays selectable until changed. */}
                        {[...new Set([...pool, build.scores.base[a.key]])]
                          .sort((x, y) => y - x)
                          .map((v) => (
                            <option key={v} value={v}>
                              {v}
                              {(used.get(v) ?? 0) > 1 && build.scores.base[a.key] === v
                                ? " (twice)"
                                : ""}
                            </option>
                          ))}
                      </select>
                    ) : (
                      <input
                        aria-label={`${a.name} score`}
                        type="number"
                        min={build.scores.method === "point-buy" ? 8 : 3}
                        max={build.scores.method === "point-buy" ? 15 : 20}
                        value={build.scores.base[a.key]}
                        onChange={(e) => setBase(a.key, Math.round(Number(e.target.value) || 0))}
                      />
                    )}
                    <strong>
                      {total} <small>({signed(modifier(total))})</small>
                    </strong>
                    <small className="cb-parts">{result.explain.scores[a.key]}</small>
                    {build.scores.method === "point-buy" &&
                      POINT_COST[build.scores.base[a.key]] !== undefined && (
                        <small>{POINT_COST[build.scores.base[a.key]]} pts</small>
                      )}
                  </label>
                );
              })}
            </div>
            <p className="cb-note">
              The large number is the final score, with species, background, improvement and feat
              bonuses included. The line under it shows where each part comes from. Picking a value
              another ability holds trades the two.
            </p>
            {result.explain.spells.map((line) => (
              <p key={line} className="cb-note">
                {line}
              </p>
            ))}
          </>
        );
      }
      case "choices": {
        const groups = [...new Set(optionChoices.map((c) => c.group))];
        return (
          <>
            <p className="cb-note">
              Everything the species, background and class ask you to pick. ⓘ shows the full text of
              a feat, spell or item.
            </p>
            {groups.map((g) => (
              <section key={g} className="cb-group" aria-label={g}>
                <h4>{g}</h4>
                {optionChoices.filter((c) => c.group === g).map((c) => choiceField(c))}
              </section>
            ))}
          </>
        );
      }
      case "improvements":
        return (
          <>
            {slots.map((s) => {
              const choice = build.improvements.find((i) => i.slot === s.slot);
              const kind = s.epic ? "feat" : (choice?.kind ?? "asi");
              const feat = choice?.feat ? data.feats.get(choice.feat) : undefined;
              const featList = [...data.feats.values()].filter((f) =>
                s.epic
                  ? /epic boon/i.test(f.type)
                  : !/epic boon|origin|fighting style/i.test(f.type) &&
                    f.name !== "Ability Score Improvement",
              );
              const asi = choice?.asi ?? {};
              const picked = ABILITIES.filter((a) => (asi[a.key] ?? 0) > 0).map((a) => a.key);
              const setAsi = (one: string, two: string) => {
                const next: Partial<Record<AbilityKey, number>> = {};
                if (one) next[one as AbilityKey] = two && two !== one ? 1 : 2;
                if (two && two !== one) next[two as AbilityKey] = 1;
                setImprovement(s.slot, { kind: "asi", asi: next });
              };
              return (
                <div
                  key={s.slot}
                  role="group"
                  data-field={`improvement:${s.slot}`}
                  aria-label={`${s.cls.name} ${s.level}`}
                  className="cb-class"
                >
                  <h4>
                    {s.cls.name} {s.level}: {s.epic ? "Epic Boon" : "Ability Score Improvement"}
                  </h4>
                  {!s.epic && (
                    <div className="cb-switch">
                      <label className={kind === "asi" ? "is-chosen" : ""}>
                        <input
                          type="radio"
                          name={`kind-${s.slot}`}
                          checked={kind === "asi"}
                          onChange={() => setImprovement(s.slot, { kind: "asi" })}
                        />{" "}
                        Raise ability scores
                      </label>
                      <label className={kind === "feat" ? "is-chosen" : ""}>
                        <input
                          type="radio"
                          name={`kind-${s.slot}`}
                          checked={kind === "feat"}
                          onChange={() => setImprovement(s.slot, { kind: "feat" })}
                        />{" "}
                        Take a feat
                      </label>
                    </div>
                  )}
                  {kind === "asi" ? (
                    <div className="cb-row">
                      <label>
                        Raise
                        <select
                          aria-label={`${s.cls.name} ${s.level} first ability`}
                          value={picked[0] ?? ""}
                          onChange={(e) => setAsi(e.target.value, picked[1] ?? "")}
                        >
                          <option value="">Choose</option>
                          {ABILITIES.map((a) => (
                            <option key={a.key} value={a.key}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        and +1 to
                        <select
                          aria-label={`${s.cls.name} ${s.level} second ability`}
                          value={picked[1] ?? ""}
                          onChange={(e) => setAsi(picked[0] ?? "", e.target.value)}
                        >
                          <option value="">Nothing (+2 to the first)</option>
                          {ABILITIES.map((a) => (
                            <option key={a.key} value={a.key}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  ) : (
                    <>
                      <div className="cb-row">
                        <label>
                          Feat
                          <select
                            aria-label={`${s.cls.name} ${s.level} feat`}
                            value={choice?.feat ?? ""}
                            onChange={(e) =>
                              setImprovement(s.slot, {
                                kind: "feat",
                                feat: e.target.value || undefined,
                                featAbility: undefined,
                              })
                            }
                          >
                            <option value="">Choose a feat</option>
                            {featList.map((f) => (
                              <option key={f.key} value={f.key}>
                                {label(f)}
                                {f.prerequisite ? ` · ${f.prerequisite}` : ""}
                              </option>
                            ))}
                          </select>
                        </label>
                        {feat && feat.abilityChoice.length > 1 && (
                          <label>
                            {feat.name} raises
                            <select
                              aria-label={`${feat.name} raises`}
                              value={choice?.featAbility ?? ""}
                              onChange={(e) =>
                                setImprovement(s.slot, {
                                  featAbility: (e.target.value || undefined) as
                                    AbilityKey | undefined,
                                })
                              }
                            >
                              <option value="">Choose</option>
                              {feat.abilityChoice.map((k) => (
                                <option key={k} value={k}>
                                  {abilityName(k)}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                      </div>
                      {feat && (
                        <p className="cb-note">
                          {firstSentence(feat.desc, 220)}{" "}
                          <button
                            type="button"
                            className="cb-link"
                            onClick={() => setMore(featMore(feat))}
                          >
                            Read more about {feat.name}
                          </button>
                        </p>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </>
        );
      case "hp": {
        const extraLevels = Math.max(0, level - 1);
        return (
          <>
            <div className="cb-switch">
              <label className={build.hp.method === "average" ? "is-chosen" : ""}>
                <input
                  type="radio"
                  name="hp-method"
                  checked={build.hp.method === "average"}
                  onChange={() => set({ hp: { ...build.hp, method: "average" } })}
                />{" "}
                Take the average
              </label>
              <label className={build.hp.method === "rolled" ? "is-chosen" : ""}>
                <input
                  type="radio"
                  name="hp-method"
                  checked={build.hp.method === "rolled"}
                  onChange={() => set({ hp: { ...build.hp, method: "rolled" } })}
                />{" "}
                Enter my rolls
              </label>
            </div>
            {build.hp.method === "rolled" && (
              <div className="cb-scores">
                {Array.from({ length: extraLevels }, (_, i) => (
                  <label key={i} className="cb-score" data-field={`hp:${i}`}>
                    <span>Level {i + 2} roll</span>
                    <input
                      aria-label={`Level ${i + 2} hit point roll`}
                      type="number"
                      min={1}
                      max={12}
                      value={build.hp.rolls[i] ?? ""}
                      onChange={(e) => {
                        const rolls = [...build.hp.rolls];
                        rolls[i] = Math.round(Number(e.target.value) || 0);
                        set({ hp: { ...build.hp, rolls } });
                      }}
                    />
                  </label>
                ))}
              </div>
            )}
            <p role="status">Hit points {result.sheet.hitPoints}</p>
          </>
        );
      }
      case "spells":
        return (
          <>
            {search("Search spells")}
            {result.spellNeeds.map((need) => {
              const cls = data.classes.get(need.classKey);
              if (!cls) return null;
              const levels = build.classes.find((c) => c.key === need.classKey)?.levels ?? 1;
              const chosen = build.spells[cls.key] ?? [];
              // The class's own list, what a subclass adds to it, and (a Bard's Magical Secrets)
              // other classes' lists. Those others would bury the list, so they show when searched
              // for by name, or once chosen.
              const lists = result.spellLists[cls.key];
              const own = (s: SpellRules) =>
                s.classes.includes(cls.name) || !!lists?.expanded.includes(s.key);
              const list = [...data.spells.values()].filter(
                (s) =>
                  choosable(s, cls, lists) &&
                  s.level <= need.maxLevel &&
                  (s.level > 0 || need.cantrips > 0 || !need.counted),
              );
              const shown = list.filter(
                (s) =>
                  (own(s) ? matches(s.name) : !!query.trim() && matches(s.name)) ||
                  chosen.includes(s.key),
              );
              const added = list.filter((s) => lists?.expanded.includes(s.key));
              const count = (cantrip: boolean) =>
                chosen.filter((k) => (data.spells.get(k)?.level === 0) === cantrip).length;
              // A spellbook (Wizard): levelled spells go into the book first, and the prepared
              // ones are picked from it. A build from before the book treats its prepared spells
              // as the book until the player changes it.
              const levelOf = (key: string) => data.spells.get(key)?.level ?? 0;
              const book = need.book
                ? (build.spellbook?.[cls.key] ?? chosen.filter((k) => levelOf(k) > 0))
                : [];
              const inBook = (key: string) => book.includes(key);
              // Cantrips, the prepared or known spells and the spellbook each stop at their
              // number (owner, 2026-12-29: "You can select more than you are supposed to"). A
              // character that already holds more keeps them, to untick.
              const limit = (cantrip: boolean) => (cantrip ? need.cantrips : need.prepared);
              const full = (cantrip: boolean) => need.counted && count(cantrip) >= limit(cantrip);
              const bookFull = !!need.book && book.length >= need.book;
              // Preparing a spell that isn't in the book writes it in, so it needs room there too.
              const closed = (s: SpellRules) =>
                !chosen.includes(s.key) &&
                (full(s.level === 0) || (s.level > 0 && !inBook(s.key) && bookFull));
              const toggle = (key: string) => {
                const spell = data.spells.get(key);
                if (spell && closed(spell)) return;
                set({
                  spells: {
                    ...build.spells,
                    [cls.key]: chosen.includes(key)
                      ? chosen.filter((k) => k !== key)
                      : [...chosen, key],
                  },
                  // Preparing a spell that isn't in the book yet writes it in as well.
                  ...(need.book && levelOf(key) > 0 && !chosen.includes(key) && !inBook(key)
                    ? { spellbook: { ...build.spellbook, [cls.key]: [...book, key] } }
                    : {}),
                });
              };
              const toggleBook = (key: string) => {
                if (!inBook(key) && bookFull) return;
                set({
                  spellbook: {
                    ...build.spellbook,
                    [cls.key]: inBook(key) ? book.filter((k) => k !== key) : [...book, key],
                  },
                  // A spell taken out of the book can't stay prepared.
                  ...(inBook(key) && chosen.includes(key)
                    ? { spells: { ...build.spells, [cls.key]: chosen.filter((k) => k !== key) } }
                    : {}),
                });
              };
              const known =
                build.edition === "2014" &&
                !["Cleric", "Druid", "Wizard", "Paladin"].includes(cls.name);
              const granted = result.granted.filter((g) => list.some((s) => s.key === g.spell.key));
              const shownLevels = Array.from(new Set(shown.map((s) => s.level))).sort(
                (x, y) => x - y,
              );
              // "5 of 5 chosen", and what to do about it once the number is reached or passed.
              const tallyOf = (have: number, max: number) =>
                need.counted && (
                  <small>
                    {have} of {max} chosen
                  </small>
                );
              const limitNote = (have: number, max: number) => {
                const over = have - max;
                if (!need.counted || over < 0) return null;
                return (
                  <p className={over > 0 ? "cb-note cb-over" : "cb-note"} role="status">
                    {over > 0
                      ? `${over} too many: untick ${over}.`
                      : "Untick one to choose another."}
                  </p>
                );
              };
              const tally = (cantrip: boolean) => tallyOf(count(cantrip), limit(cantrip));
              const atLimit = (cantrip: boolean) => limitNote(count(cantrip), limit(cantrip));
              const chips = (lv: number) => {
                // In a spellbook class a levelled spell's own tick writes it in the book, and a
                // second tick prepares it.
                const booked = !!need.book && lv > 0;
                return (
                  <div className="cb-chips">
                    {shown
                      .filter((s) => s.level === lv)
                      .map((s) => {
                        const on = booked ? inBook(s.key) : chosen.includes(s.key);
                        const shut = booked ? !on && bookFull : closed(s);
                        return (
                          <span
                            key={s.key}
                            className={chipClass(on || chosen.includes(s.key), shut)}
                          >
                            <label>
                              <input
                                type="checkbox"
                                aria-label={booked ? `${s.name}, in the spellbook` : undefined}
                                checked={on}
                                disabled={shut}
                                onChange={() => (booked ? toggleBook(s.key) : toggle(s.key))}
                              />
                              {s.name}
                              {s.book && <small> · {s.book}</small>}
                              {!own(s) && <small> · {s.classes.join(", ")}</small>}
                              {s.concentration && <small> C</small>}
                              {s.ritual && <small> R</small>}
                            </label>
                            {booked && on && (
                              <label>
                                <input
                                  type="checkbox"
                                  aria-label={`${s.name}, prepared`}
                                  checked={chosen.includes(s.key)}
                                  disabled={closed(s)}
                                  onChange={() => toggle(s.key)}
                                />
                                Prepared
                              </label>
                            )}
                            <button
                              type="button"
                              className="cb-link"
                              aria-label={`Read more about ${s.name}`}
                              onClick={() =>
                                setMore(
                                  spellMore(
                                    s,
                                    closed(s)
                                      ? undefined
                                      : {
                                          label: chosen.includes(s.key)
                                            ? "Remove"
                                            : `Choose ${s.name}`,
                                          chosen: chosen.includes(s.key),
                                          run: () => toggle(s.key),
                                        },
                                  ),
                                )
                              }
                            >
                              ⓘ
                            </button>
                          </span>
                        );
                      })}
                  </div>
                );
              };
              return (
                <fieldset key={cls.key} className="cb-choice" data-field={`spells:${cls.key}`}>
                  <legend>
                    {cls.name} {levels}:{" "}
                    {need.counted
                      ? `${need.cantrips ? `${count(true)} of ${need.cantrips} cantrips · ` : ""}${count(false)} of ${need.prepared} ${known ? "spells known" : "prepared spells"}${need.book ? ` · ${book.length} of ${need.book} in the spellbook` : ""}`
                      : `${chosen.length} chosen (no spell table for this class: check its book)`}{" "}
                    (up to level {need.maxLevel})
                  </legend>
                  {granted.length > 0 && (
                    <p className="cb-note">
                      Always prepared, free: {granted.map((g) => g.spell.name).join(", ")}.
                    </p>
                  )}
                  {added.length > 0 && (
                    <p className="cb-note">
                      Added to the {cls.name} list for you: {added.map((s) => s.name).join(", ")}.
                    </p>
                  )}
                  {lists?.offList && (
                    <p className="cb-note">
                      {lists.offList.from}:{" "}
                      {lists.offList.count === null
                        ? "spells"
                        : `up to ${lists.offList.count} spells`}{" "}
                      may come from{" "}
                      {lists.offList.lists
                        ? `the ${lists.offList.lists.join(", ")} lists`
                        : "any class's list"}
                      . Search for one by name.
                    </p>
                  )}
                  {/* Cantrips in their own box, squared, apart from the levelled spells (owner,
                      2026-12-29: "I can't easily differentiate between a cantrip and spell"). */}
                  {shownLevels.includes(0) && (
                    <div
                      className="cb-spells is-cantrips"
                      role="group"
                      aria-label={`${cls.name} cantrips`}
                    >
                      <h4>Cantrips {tally(true)}</h4>
                      {atLimit(true)}
                      {chips(0)}
                    </div>
                  )}
                  {shownLevels.some((lv) => lv > 0) && (
                    <div className="cb-spells">
                      {!!need.book && (
                        <>
                          <h4>Spellbook {tallyOf(book.length, need.book)}</h4>
                          {limitNote(book.length, need.book)}
                          <p className="cb-note">
                            Tick a spell to write it in the spellbook, then tick Prepared on the
                            ones you prepare. Cantrips are not kept in the book.
                          </p>
                        </>
                      )}
                      <h4>
                        {known ? "Spells known" : "Prepared spells"} {tally(false)}
                      </h4>
                      {atLimit(false)}
                      {shownLevels
                        .filter((lv) => lv > 0)
                        .map((lv) => (
                          <div key={lv} role="group" aria-label={`${cls.name} level ${lv}`}>
                            <h5>Level {lv}</h5>
                            {chips(lv)}
                          </div>
                        ))}
                    </div>
                  )}
                </fieldset>
              );
            })}
            <p className="cb-note">
              C concentration · R ritual. Spell slots are worked out for you.
            </p>
          </>
        );
      case "equipment": {
        const classOpts = first?.equipmentText
          ? {}
          : first
            ? equipmentOptions(first.equipment)
            : {};
        const bgOpts = background ? equipmentOptions(background.equipment) : {};
        const left = result.budget.copper - result.budget.spent;
        // One question for every way of buying: the list, an item's details and "one more".
        const canBuy = (copper: number) => affordable(result.budget, copper);
        const shopItems = [...new Map([...data.items.values()].map((i) => [i.key, i])).values()]
          .filter((i) => i.copper > 0 && !/vehicle/i.test(i.category) && matchesShop(i.name))
          // What the gold can buy first, then the rest; alphabetical within each.
          .sort(
            (a, b) =>
              Number(a.copper > left) - Number(b.copper > left) || a.name.localeCompare(b.name),
          )
          .slice(0, 80);
        const basket = build.purchases ?? [];
        const setQty = (name: string, quantity: number) =>
          set({
            purchases: [
              ...basket.filter((p) => p.name !== name),
              ...(quantity > 0 ? [{ name, quantity }] : []),
            ].sort((a, b) => a.name.localeCompare(b.name)),
          });
        return (
          <>
            {first && (
              <fieldset className="cb-choice">
                <legend>{first.name} equipment</legend>
                {Object.entries(classOpts).map(([k, v]) => (
                  <label
                    key={`c${k}`}
                    className={build.classEquipment === k ? "cb-option is-chosen" : "cb-option"}
                  >
                    <input
                      type="radio"
                      name="class-kit"
                      checked={build.classEquipment === k}
                      onChange={() => set({ classEquipment: k })}
                    />{" "}
                    {first.name} {k}: {unsplit(v)}
                  </label>
                ))}
                {first.equipmentText && (
                  <>
                    <label
                      className={
                        build.classEquipment !== "GOLD" ? "cb-option is-chosen" : "cb-option"
                      }
                    >
                      <input
                        type="radio"
                        name="class-kit"
                        checked={build.classEquipment !== "GOLD"}
                        onChange={() => set({ classEquipment: "A" })}
                      />{" "}
                      The {first.name}'s starting equipment
                    </label>
                    <label
                      className={
                        build.classEquipment === "GOLD" ? "cb-option is-chosen" : "cb-option"
                      }
                    >
                      <input
                        type="radio"
                        name="class-kit"
                        checked={build.classEquipment === "GOLD"}
                        onChange={() => set({ classEquipment: "GOLD" })}
                      />{" "}
                      Starting gold instead ({STARTING_WEALTH_2014[first.name] ?? 100} gp, the
                      average of the class's roll)
                    </label>
                    {build.classEquipment !== "GOLD" && equipmentChoices.map((c) => choiceField(c))}
                  </>
                )}
              </fieldset>
            )}
            {background && Object.keys(bgOpts).length > 0 && (
              <fieldset className="cb-choice">
                <legend>{background.name} equipment</legend>
                {Object.entries(bgOpts).map(([k, v]) => (
                  <label
                    key={`b${k}`}
                    className={
                      build.backgroundEquipment === k ? "cb-option is-chosen" : "cb-option"
                    }
                  >
                    <input
                      type="radio"
                      name="background-kit"
                      checked={build.backgroundEquipment === k}
                      onChange={() => set({ backgroundEquipment: k })}
                    />{" "}
                    {background.name} {k}: {unsplit(v)}
                  </label>
                ))}
              </fieldset>
            )}
            {!first && !background && (
              <p className="cb-note">Choose a class and a background first.</p>
            )}
            <section className="cb-shop" aria-label="Buy equipment">
              <h4>Buy equipment</h4>
              <p role="status">
                Gold to spend: {formatCopper(result.budget.copper)} · spent{" "}
                {formatCopper(result.budget.spent)} ·{" "}
                {left >= 0 ? `left ${formatCopper(left)}` : `over by ${formatCopper(-left)}`}
              </p>
              {basket.length > 0 && (
                <ul className="cb-basket" aria-label="Bought">
                  {basket.map((p) => {
                    const info = data.items.get(p.name.toLowerCase().replace(/[^a-z0-9]/g, ""));
                    return (
                      <li key={p.name}>
                        <span>
                          {p.quantity} × {p.name}{" "}
                          {info && <small>({formatCopper(info.copper * p.quantity)})</small>}
                        </span>
                        <span className="cb-qty">
                          <button
                            type="button"
                            aria-label={`One fewer ${p.name}`}
                            onClick={() => setQty(p.name, p.quantity - 1)}
                          >
                            −
                          </button>
                          <button
                            type="button"
                            aria-label={`One more ${p.name}`}
                            disabled={!info || !canBuy(info.copper)}
                            title={
                              !info || !canBuy(info.copper) ? "Not enough gold left" : undefined
                            }
                            onClick={() => setQty(p.name, p.quantity + 1)}
                          >
                            +
                          </button>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
              <input
                type="search"
                className="cb-search"
                aria-label="Search equipment"
                placeholder="Search equipment (SRD, Open5e)"
                value={shopQuery}
                onChange={(e) => setShopQuery(e.target.value)}
              />
              <ul className="cb-shop-list" aria-label="Equipment for sale">
                {shopItems.map((i) => (
                  <li key={i.key}>
                    <button
                      type="button"
                      className="cb-link"
                      onClick={() =>
                        setMore(
                          itemMore(i, {
                            label: canBuy(i.copper) ? `Buy a ${i.name}` : "Not enough gold left",
                            chosen: false,
                            disabled: !canBuy(i.copper),
                            run: () =>
                              setQty(
                                i.name,
                                (basket.find((p) => p.name === i.name)?.quantity ?? 0) + 1,
                              ),
                          }),
                        )
                      }
                    >
                      {i.name}
                    </button>
                    <small>
                      {formatCopper(i.copper)}
                      {i.weight ? ` · ${i.weight} lb` : ""}
                    </small>
                    <Button
                      variant="secondary"
                      disabled={!canBuy(i.copper)}
                      onClick={() =>
                        setQty(i.name, (basket.find((p) => p.name === i.name)?.quantity ?? 0) + 1)
                      }
                      aria-label={`Buy ${i.name}`}
                    >
                      Buy
                    </Button>
                  </li>
                ))}
              </ul>
              <p className="cb-note">
                Prices are the System Reference Document's. Whatever isn't spent is kept as coins on
                the sheet.
              </p>
            </section>
          </>
        );
      }
      case "review":
        return review(result);
    }
  };
  function matchesShop(name: string) {
    const q = shopQuery.trim().toLowerCase();
    return !q || name.toLowerCase().includes(q);
  }

  function review(result: BuildResult) {
    // The quick character's hook: its trait, ideal, bond and flaw are in the boxes above it.
    const storyRest = detailsOf(build.story ?? "").rest;
    // The sheet as it will be saved. When editing, that is the existing sheet with the build
    // merged in, so the numbers here are the ones the save writes.
    let saved: PlaySheet | undefined;
    let refused = "";
    try {
      saved = finishedSheet();
    } catch (e) {
      refused = e instanceof Error ? e.message : "This build can't be saved to the sheet.";
    }
    const kept = editing ? mergeCombat(editing, result, previousResult).kept : [];
    const stand = buildStatus(result, build.exceptions);
    const levelUp =
      editing && previousResult
        ? levelUpSummary(
            previousResult,
            result,
            build.classes.flatMap((c) => {
              const cls = data?.classes.get(c.key);
              return cls ? [{ cls, levels: c.levels }] : [];
            }),
          )
        : undefined;
    // What happens by itself, with the initiative the sheet shows when this save changes it. A
    // sheet an earlier builder saved holds the whole bonus where the sheet keeps what it adds to
    // Dexterity, so the app showed Dexterity twice: the save puts it right, and the line says why.
    const initiativeLine =
      editing && saved
        ? ((previousResult
            ? initiativeCorrection(editing, previousResult.sheet.initiative, result)
            : undefined) ?? initiativeChange(editing, saved, false))
        : undefined;
    const gains = [...(levelUp?.gains ?? []), ...(initiativeLine ? [initiativeLine] : [])];
    /** One finding: what is wrong, the rule behind it, the way to the control that fixes it. */
    const finding = (f: BuildFinding, waived: boolean) => {
      const exception = build.exceptions?.find((e) => e.finding === f.text);
      return (
        <li key={`${f.kind}:${f.text}`} className="cb-finding" data-kind={f.kind}>
          <span>{f.text}</span>
          <small>{f.rule}</small>
          {waived && exception && (
            <small className="cb-exception">
              DM exception by {exception.by}, {exception.at}: {exception.reason}{" "}
              {approver && (
                <button
                  type="button"
                  className="cb-link"
                  onClick={() =>
                    set({ exceptions: build.exceptions?.filter((e) => e.finding !== f.text) })
                  }
                >
                  Withdraw
                </button>
              )}
            </small>
          )}
          <span className="cb-finding-actions">
            {f.field !== "review" && (
              <button
                type="button"
                className="cb-link"
                data-issue-step={f.step}
                data-issue-field={f.field}
                onClick={() => go(f.step, f.field)}
              >
                Go to {STEP_LABEL[f.step as StepId] ?? "the step"}
              </button>
            )}
            {approver && f.kind === "conflict" && !waived && exceptionFor?.finding !== f.text && (
              <button
                type="button"
                className="cb-link"
                onClick={() => setExceptionFor({ finding: f.text, reason: "" })}
              >
                Allow as a DM exception
              </button>
            )}
          </span>
          {approver && exceptionFor?.finding === f.text && (
            <span className="cb-exception-form">
              <label>
                Reason (kept with the character)
                <input
                  value={exceptionFor.reason}
                  maxLength={200}
                  onChange={(e) => setExceptionFor({ finding: f.text, reason: e.target.value })}
                />
              </label>
              <Button
                disabled={!exceptionFor.reason.trim()}
                onClick={() => {
                  set({
                    exceptions: [
                      ...(build.exceptions ?? []).filter((e) => e.finding !== f.text),
                      {
                        finding: f.text,
                        reason: exceptionFor.reason.trim(),
                        by: approver,
                        at: new Date().toISOString().slice(0, 10),
                      },
                    ],
                  });
                  setExceptionFor(null);
                }}
              >
                Record the exception
              </Button>
              <Button variant="secondary" onClick={() => setExceptionFor(null)}>
                Cancel
              </Button>
            </span>
          )}
        </li>
      );
    };
    const damage = editing && saved ? saved.maxHp - saved.hp : 0;
    const attacks = editing && saved ? saved.attacks : result.attacks;
    return (
      <>
        <div className="cb-row">
          <label data-field="name">
            Character name
            <input
              value={build.name}
              maxLength={120}
              onChange={(e) => set({ name: e.target.value })}
            />
          </label>
          <div className="cb-names">
            <Button
              variant="secondary"
              onClick={() => setNames(nameBatch(lineage?.name ?? species?.name ?? "", 6))}
            >
              Suggest names
            </Button>
            {names.length > 0 && (
              <div className="cb-chips" role="group" aria-label="Suggested names">
                {names.map((n) => (
                  <button
                    key={n}
                    type="button"
                    className="cb-chip"
                    onClick={() => set({ name: n })}
                  >
                    {n}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="cb-review">
          <p className="cb-status" data-status={stand.status} role="status">
            <strong>{STATUS_LABEL[stand.status]}</strong>
            {stand.status === "draft" &&
              `: ${result.issues.length} ${result.issues.length === 1 ? "choice" : "choices"} left. You can save it as it is and finish later.`}
            {stand.status === "conflict" &&
              `: ${stand.conflicts.length} ${stand.conflicts.length === 1 ? "rule is" : "rules are"} broken (Check these).`}
            {stand.status === "manual" &&
              ": everything the builder can check passes; the rest is listed under Manual review."}
            {stand.status === "exception" &&
              ": legal at this table by the DM's recorded exception."}
            {stand.status === "checked" && `: every check for the ${build.edition} rules passes.`}
            {build.approval && ` Campaign approved by ${build.approval.by}, ${build.approval.at}.`}
          </p>
          <p className="cb-note">
            Rules profile: {build.edition} rules (SRD {build.edition === "2024" ? "5.2.1" : "5.1"})
            {result.books.length > 0 &&
              `, with ${result.books.length} third-party ${result.books.length === 1 ? "book" : "books"}`}
            {useCampaign && ", and this campaign's index"} · builder rules of {CALC_VERSION}.
            {editing &&
              original &&
              original.calc !== CALC_VERSION &&
              ` This character was last saved with ${original.calc ? `the builder rules of ${original.calc}` : "an earlier version of the builder"}: what those rules now work out differently is under What changes, and nothing is rewritten until you save.`}
          </p>
          {build.quick && !editing && (
            <section className="cb-suggested" aria-label="Suggested build">
              <h4>Suggested build</h4>
              <p className="cb-note">
                Made by Quick character (seed {build.quick.seed}). Kept as you set it:{" "}
                {build.quick.locked.join(", ")}. The rest is a suggestion: change any of it, or draw
                again.
              </p>
              {quickNotes.length > 0 && (
                <ul aria-label="Why these choices">
                  {quickNotes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              )}
              <div className="cb-chips" role="group" aria-label="Draw again">
                <button
                  type="button"
                  className="cb-chip"
                  onClick={() =>
                    set({
                      name: nameBatch(lineage?.name ?? species?.name ?? "", 1)[0] ?? build.name,
                    })
                  }
                >
                  New name
                </button>
                <button
                  type="button"
                  className="cb-chip"
                  onClick={() =>
                    set({
                      story: keepSetDetails(storyText(build.name || "They"), build.story ?? ""),
                    })
                  }
                >
                  New story seed
                </button>
                <button
                  type="button"
                  className="cb-chip"
                  onClick={() =>
                    makeQuick({
                      ...build.quick!.options,
                      edition: build.edition,
                      level: build.quick!.options.level,
                      gold: !!build.quick!.options.gold,
                      scores: build.quick!.options.scores ?? "standard",
                      classKey: build.quick!.options.classKey,
                      speciesKey: build.quick!.options.speciesKey,
                      backgroundKey: build.quick!.options.backgroundKey,
                    })
                  }
                >
                  New suggestion (keeps what you set)
                </button>
              </div>
            </section>
          )}
          {levelUp && (gains.length > 0 || levelUp.optional.length > 0) && (
            <section className="cb-levelup" aria-label="What changes">
              <h4>What changes</h4>
              {gains.length > 0 && (
                <>
                  <h5>Happens by itself</h5>
                  <ul aria-label="Happens by itself">
                    {gains.map((g) => (
                      <li key={g}>{g}</li>
                    ))}
                  </ul>
                </>
              )}
              {levelUp.choices.length > 0 && (
                <p className="cb-note">
                  To choose: {levelUp.choices.length} (listed under Still to choose).
                </p>
              )}
              {levelUp.optional.length > 0 && (
                <>
                  <h5>You may also</h5>
                  <ul aria-label="You may also">
                    {levelUp.optional.map((o) => (
                      <li key={o}>{o}</li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}
          <dl>
            {(
              [
                ["AC", saved ? String(saved.ac) : result.sheet.armorClass],
                [
                  "HP",
                  damage > 0 && saved
                    ? `${saved.hp} of ${saved.maxHp}`
                    : result.sheet.hitPoints || "—",
                ],
                ["Initiative", result.sheet.initiative],
                ["Speed", result.sheet.speed],
                ["Proficiency", result.sheet.proficiency],
                ["Passive Perception", result.sheet.passivePerception],
              ] as const
            ).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          {refused && <p role="alert">{refused}</p>}
          {kept.length > 0 && (
            <>
              <h4>Kept from your sheet</h4>
              <ul aria-label="Kept from your sheet" className="cb-kept">
                {kept.map((k) => (
                  <li key={k}>{k}</li>
                ))}
              </ul>
            </>
          )}
          {attacks.length > 0 && (
            <>
              <h4>Attacks</h4>
              <ul className="cb-attacks">
                {attacks.map((a) => (
                  <li key={a.name}>
                    <strong>{a.name}</strong> {signed(a.bonus)} · {a.damage}
                    {a.notes && <small> · {a.notes}</small>}
                  </li>
                ))}
              </ul>
            </>
          )}
          {(result.slots.length > 0 || result.pact.count > 0) && (
            <p className="cb-note">
              Spell slots: {result.slots.map((s) => `${s.max} × level ${s.level}`).join(", ")}
              {result.pact.count
                ? `${result.slots.length ? "; " : ""}Pact Magic ${result.pact.count} × level ${result.pact.level}`
                : ""}
            </p>
          )}
          {result.resources.length > 0 && (
            <p className="cb-note">
              Resources:{" "}
              {result.resources
                .map(
                  (r) =>
                    `${r.name} ${r.max}/${r.recovery === "short" ? "short rest" : r.recovery === "long" ? "long rest" : "—"}`,
                )
                .join(" · ")}
            </p>
          )}
          {result.items.length > 0 && (
            <p className="cb-note">
              Equipment:{" "}
              {result.items
                .map((i) => `${i.quantity > 1 ? `${i.quantity} × ` : ""}${i.name}`)
                .join(", ")}{" "}
              · coins {formatCopper(result.copper)}
            </p>
          )}
          <BuilderDetails story={build.story ?? ""} onChange={(story) => set({ story })} />
          {!editing && storyRest && (
            <>
              <h4>Story seed</h4>
              <SourceText text={storyRest} />
            </>
          )}
          {result.todo.length > 0 && (
            <>
              <h4>Still to choose</h4>
              <ul aria-label="Still to choose">
                {result.issues.map((t) => (
                  <li key={t.text}>
                    <button
                      type="button"
                      className="cb-link"
                      data-issue-step={t.step}
                      data-issue-field={t.field}
                      onClick={() => go(t.step, t.field)}
                    >
                      {t.text}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {(stand.conflicts.length > 0 || stand.waived.length > 0) && (
            <>
              <h4>Check these</h4>
              <p className="cb-note">
                These choices may fall outside the selected rules. You can keep them. Check with
                your DM if your table uses different rules.
              </p>
              <ul aria-label="Check these" className="cb-warnings">
                {[...stand.conflicts, ...stand.waived].map((f) =>
                  finding(f, stand.waived.includes(f)),
                )}
              </ul>
            </>
          )}
          {stand.manual.length > 0 && (
            <>
              <h4>Manual review</h4>
              <p className="cb-note">
                The builder can't check these itself. The DM, or the book they come from, decides.
              </p>
              <ul aria-label="Manual review">{stand.manual.map((f) => finding(f, false))}</ul>
            </>
          )}
          {stand.advisory.length > 0 && (
            <>
              <h4>Worth knowing</h4>
              <ul aria-label="Worth knowing">{stand.advisory.map((f) => finding(f, false))}</ul>
            </>
          )}
          <details className="cb-explain">
            <summary>What the builder checks</summary>
            <p className="cb-note">
              Checked against the System Reference Document for the {build.edition} rules: required
              choices, class and subclass levels, the improvement schedule, ability score methods
              and limits, class skills, spell lists, spell levels and how many spells a class knows
              or prepares, the Wizard's spellbook, spell slots and Pact Magic, feat slots and the
              prerequisites the builder can read, multiclass ability requirements, and the starting
              gold.
            </p>
            <p className="cb-note">
              Not checked, and left to the table: options from third-party books or a campaign's own
              index, dice rolled away from the builder, the level each class was taken at, and
              features that work at the table rather than on the sheet (forms, companions,
              conditions). Rules checked never means more than this.
            </p>
          </details>
          {!editing && (
            <p className="cb-note">
              <button type="button" className="cb-link" onClick={downloadDraft}>
                Download draft file
              </button>{" "}
              keeps this build as it stands, to finish later or on another device (Open a character
              file reads it back).
            </p>
          )}
        </div>
      </>
    );
  }

  // With Quick character chosen, its button is the Rules step's only way forward.
  const quickOnRules = !editing && mode === "quick" && current === "rules";
  // Where the build stands, and how many reminders each step still has.
  const standing = result ? buildStatus(result, build.exceptions) : undefined;
  const pending = (id: StepId) => (result?.issues ?? []).filter((i) => i.step === id).length;
  const savedAc = result
    ? editing
      ? mergeCombat(editing, result, previousResult).ac
      : Number(result.sheet.armorClass)
    : 0;
  const summaryBody = result && standing && (
    <div className="cb-summary-body">
      <p className="cb-status" data-status={standing.status}>
        <strong>{STATUS_LABEL[standing.status]}</strong>
        {standing.status === "draft" && ` · ${result.issues.length} to choose`}
        {build.quick && standing.status !== "checked" ? " · Suggested build" : ""}
      </p>
      <dl className="cb-tiles">
        <div>
          <dt>AC</dt>
          <dd>{savedAc}</dd>
        </div>
        <div>
          <dt>HP</dt>
          <dd>{result.sheet.hitPoints || "—"}</dd>
        </div>
        <div>
          <dt>Speed</dt>
          <dd>{result.sheet.speed}</dd>
        </div>
      </dl>
      <dl>
        {ABILITIES.map((a) => (
          <div key={a.key} title={result.explain.scores[a.key]}>
            <dt>{a.name.slice(0, 3)}</dt>
            <dd>
              {result.scores[a.key]} <small>{signed(modifier(result.scores[a.key]))}</small>
            </dd>
          </div>
        ))}
      </dl>
      {first && (
        <details className="cb-explain">
          <summary>How these numbers are made</summary>
          <ul>
            <li>
              <strong>AC {result.sheet.armorClass}</strong> = {result.explain.ac}
              {editing && savedAc !== Number(result.sheet.armorClass)
                ? ` (the sheet keeps its own ${savedAc})`
                : ""}
            </li>
            {result.explain.hp && (
              <li>
                <strong>HP {result.sheet.hitPoints}</strong> = {result.explain.hp}
              </li>
            )}
            <li>
              <strong>Speed {result.sheet.speed}</strong> = {result.explain.speed}
            </li>
            <li>
              <strong>Initiative {result.sheet.initiative}</strong> = {result.explain.initiative}
            </li>
            {result.explain.spells.map((line) => (
              <li key={line}>{line}</li>
            ))}
            {ABILITIES.filter((a) =>
              result.explain.scores[a.key].includes(
                " ",
                result.explain.scores[a.key].indexOf("base") + 4,
              ),
            ).map((a) => (
              <li key={a.key}>
                <strong>
                  {a.name} {result.scores[a.key]}
                </strong>{" "}
                = {result.explain.scores[a.key]}
              </li>
            ))}
          </ul>
        </details>
      )}
      {result.todo.length > 0 && (
        <ul aria-label="To choose">
          {result.issues.slice(0, 8).map((t) => (
            <li key={t.text}>
              <button
                type="button"
                className="cb-link"
                data-issue-step={t.step}
                data-issue-field={t.field}
                onClick={() => go(t.step, t.field)}
              >
                {t.text}
              </button>
            </li>
          ))}
          {result.todo.length > 8 && <li>…and {result.todo.length - 8} more (see Review)</li>}
        </ul>
      )}
    </div>
  );
  const identity = result && (
    <>
      <strong>{build.name || "Your character"}</strong>
      <span>
        {[result.sheet.race, result.sheet.classLevel].filter(Boolean).join(" · ") ||
          "Nothing chosen yet"}
      </span>
    </>
  );
  // On a computer the summary sits beside the steps; on a phone it opens from the bottom strip.
  const summary = result && (
    <aside className="cb-summary" aria-label="Summary">
      <div className="cb-summary-bar">{identity}</div>
      {summaryBody}
    </aside>
  );

  const body = (
    <div
      className={inline ? "cb cb-inline" : "cb"}
      ref={top}
      onClickCapture={(e) => {
        pressed.current = (e.target as HTMLElement).closest<HTMLElement>(
          "button, a[href], summary",
        );
      }}
    >
      {!data && !error && <p role="status">Loading the rules…</p>}
      {data && result && (
        <>
          <nav className="cb-rail" aria-label="Steps">
            <div className="cb-progress" aria-hidden="true">
              <span style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
            </div>
            <p className="cb-stepcount">
              Step {index + 1} of {steps.length}
            </p>
            {/* Phones: one named button opens the list of steps (no row of bare numbers). */}
            <button
              type="button"
              className="cb-stepmenu"
              aria-haspopup="dialog"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(true)}
            >
              Step {index + 1} of {steps.length} · {STEP_LABEL[current]} ▾
            </button>
            {!editing && draftSaved && (
              <p className="cb-draft-state" role="status">
                {draftSaved === "saved"
                  ? "Draft saved on this device"
                  : draftSaved === "full"
                    ? "Drafts are full on this device: discard one to keep this one"
                    : "Not kept: this browser blocks storage"}
              </p>
            )}
            <ol>
              {steps.map((s, i) => (
                <li key={s} className={STEP_GROUP[s] ? "cb-grouped" : undefined}>
                  {STEP_GROUP[s] && STEP_GROUP[s] !== STEP_GROUP[steps[i - 1] ?? "rules"] && (
                    <span className="cb-group-name">{STEP_GROUP[s]}</span>
                  )}
                  <button
                    type="button"
                    aria-current={s === current ? "step" : undefined}
                    onClick={() => go(s)}
                  >
                    <span>{i + 1}</span> {STEP_LABEL[s]}
                    {pending(s) > 0 && (
                      <small aria-label={`${pending(s)} to choose`}>{pending(s)}</small>
                    )}
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          <section className="cb-main" aria-label={STEP_LABEL[current]}>
            <h3>{STEP_LABEL[current]}</h3>
            {current !== "rules" && <p className="cb-note cb-intro">{STEP_INTRO[current]}</p>}
            {undo && (
              <p className="cb-undo" role="status">
                {undo.done}{" "}
                <button
                  type="button"
                  className="cb-link"
                  onClick={() => {
                    setBuild(undo.build);
                    setUndo(null);
                  }}
                >
                  Undo
                </button>
              </p>
            )}
            {stepBody()}
          </section>
          {!quickOnRules && summary}
        </>
      )}
      {/* One strip at the bottom: back, the character so far (phones), and the way forward.
          What a save answered is its first row, in view with the buttons it is about. */}
      <div className="cb-actions">
        {error && <p role="alert">{error}</p>}
        {(!inline || editing) && (
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
        )}
        {index > 0 && (
          <Button variant="secondary" onClick={() => go(steps[index - 1]!)} aria-label="Back">
            <span aria-hidden="true">← </span>
            <span className="cb-back-word">Back</span>
          </Button>
        )}
        {result && !quickOnRules && (
          <button
            type="button"
            className="cb-preview"
            aria-haspopup="dialog"
            aria-expanded={summaryOpen}
            onClick={() => setSummaryOpen(true)}
          >
            <strong>{build.name || first?.name || "Your character"} ↑</strong>
            <span>
              AC {savedAc} · HP {result.sheet.hitPoints || "—"}
              {result.todo.length ? ` · ${result.todo.length} to choose` : ""}
            </span>
          </button>
        )}
        {quickOnRules ? null : current !== "review" ? (
          <Button onClick={() => go(steps[index + 1]!)}>
            Next: {STEP_LABEL[steps[index + 1]!]}
          </Button>
        ) : (
          <Button
            disabled={!data || busy || !first || !build.name.trim()}
            onClick={() => void finish()}
          >
            {busy
              ? "Saving…"
              : editing
                ? "Save build"
                : result?.todo.length
                  ? `${createLabel} anyway`
                  : createLabel}
          </Button>
        )}
      </div>
      {menuOpen && (
        <Modal
          open
          onOpenChange={(o) => !o && setMenuOpen(false)}
          title="Jump to a step"
          returnFocus="[data-cb-opener]"
        >
          <ol className="cb-steplist">
            {steps.map((s, i) => (
              <li key={s}>
                {STEP_GROUP[s] && STEP_GROUP[s] !== STEP_GROUP[steps[i - 1] ?? "rules"] && (
                  <span className="cb-group-name">{STEP_GROUP[s]}</span>
                )}
                <button
                  type="button"
                  aria-current={s === current ? "step" : undefined}
                  onClick={() => {
                    setMenuOpen(false);
                    go(s);
                  }}
                >
                  <span>
                    {i + 1} · {STEP_LABEL[s]}
                  </span>
                  <small>
                    {s === current ? "Current" : pending(s) ? `${pending(s)} to choose` : ""}
                  </small>
                </button>
              </li>
            ))}
          </ol>
        </Modal>
      )}
      {summaryOpen && result && (
        <Modal
          open
          onOpenChange={(o) => !o && setSummaryOpen(false)}
          title="Summary"
          returnFocus="[data-cb-opener]"
        >
          <div className="cb-summary cb-summary-sheet">
            <div className="cb-summary-bar">{identity}</div>
            {summaryBody}
          </div>
        </Modal>
      )}
      {plan && (
        <Modal
          open
          onOpenChange={(o) => !o && setPlan(null)}
          title={plan.title}
          returnFocus="[data-cb-opener]"
        >
          <div className="cb-more">
            <section>
              <h4>This clears</h4>
              <ul aria-label="This clears">
                {plan.plan.cleared.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </section>
            {plan.plan.kept.length > 0 && (
              <section>
                <h4>This keeps</h4>
                <ul aria-label="This keeps">
                  {["Name, ability scores and story", ...plan.plan.kept].map((k) => (
                    <li key={k}>{k}</li>
                  ))}
                </ul>
              </section>
            )}
            <p className="cb-note">You can undo this straight afterwards.</p>
            <div className="cb-actions">
              <Button variant="secondary" onClick={() => setPlan(null)}>
                Cancel
              </Button>
              <Button onClick={applyPlan}>{plan.confirm}</Button>
            </div>
          </div>
        </Modal>
      )}
      {more && (
        <Modal
          open
          onOpenChange={(o) => !o && setMore(null)}
          title={more.title}
          returnFocus="[data-cb-opener]"
        >
          <div className="cb-more">
            {more.meta && <p className="cb-note">{more.meta}</p>}
            {more.sections
              .filter((s) => s.text.trim())
              .map((s, i) => (
                <section key={i}>
                  {s.heading && <h4>{s.heading}</h4>}
                  <SourceText text={s.text} />
                </section>
              ))}
            <div className="cb-actions">
              <Button variant="secondary" onClick={() => setMore(null)}>
                Close
              </Button>
              {more.choose && !more.choose.chosen && (
                <Button
                  disabled={more.choose.disabled}
                  onClick={() => {
                    more.choose!.run();
                    setMore(null);
                  }}
                >
                  {more.choose.label}
                </Button>
              )}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
  if (inline) return open ? body : null;
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? "Edit build" : "Build a character"}
    >
      {body}
    </Modal>
  );
}
