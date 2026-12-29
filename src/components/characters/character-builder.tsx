import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { PlaySheet } from "@/lib/characters/model.mjs";
import {
  ABILITIES,
  POINT_BUDGET,
  POINT_COST,
  STANDARD_ARRAY,
  blankBuild,
  buildSheet,
  equipmentOptions,
  improvementSlots,
  modifier,
  pointBuySpent,
  signed,
  type AbilityKey,
  type BuildData,
  type BuildResult,
  type CharacterBuild,
  type FeatRules,
  type Improvement,
  type SpellRules,
} from "@/lib/character-builder/rules";
import {
  applyBuild,
  initiativeCorrection,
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
import { abilityOrder, quickCharacter } from "@/lib/character-builder/generator";
import { nameBatch, storySeed } from "@/lib/character-builder/names";
import { detailsOf } from "@/lib/character-builder/details";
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
const STEP_LABEL: Record<StepId, string> = {
  rules: "Rules",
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
  improvements: "Review each eligible level. Pick an improvement or a feat from the options for that class.",
  hp: "Review hit points for the levels you’ve added. Check the total on your sheet before you move on.",
  spells:
    "Choose spells for each class. Spells already granted by your build are listed separately. C means concentration. R means ritual.",
  equipment: "Take the starting kit or spend the starting gold on gear. Any unspent coins stay on your sheet.",
  review:
    "Check the name, hit points, attacks, spells and equipment. Read any notes under Check these before you finish.",
};

/** The full source text of something, shown in the "Read more" panel. */
type ReadMore = {
  title: string;
  meta?: string;
  sections: { heading?: string; text: string }[];
  choose?: { label: string; chosen: boolean; run: () => void };
};

/** Which step settles a "Still to choose" line. */
function stepOf(todo: string, choices: Choice[]): StepId {
  if (/^Starting equipment/.test(todo)) return "equipment";
  if (choices.some((c) => todo.startsWith(c.label))) return "choices";
  if (/^Name the/.test(todo)) return "review";
  if (/subclass|class skills|at least one level/i.test(todo)) return "class";
  if (/ability bonuses|ability scores? for \+|Point buy|score/i.test(todo)) return "scores";
  if (/Ability Score Improvement|Epic Boon|\(feat\)|Choose .+ \d+ \(/i.test(todo))
    return "improvements";
  if (/cantrips|prepared spells|spells known/i.test(todo)) return "spells";
  if (/Enter roll/i.test(todo)) return "hp";
  return "choices";
}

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
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate?: (sheet: PlaySheet) => Promise<void> | void;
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
      gold: false,
      rolled: false,
    }),
    // New builds pick a way to build on the Rules step, so the two never share a screen.
    [mode, setMode] = useState<"steps" | "quick">("steps"),
    [names, setNames] = useState<string[]>([]);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open && original) setBuild(original);
    if (open) setStep(original ? "class" : "rules");
  }, [open, original]);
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
        background,
      },
    [data, species, lineage, background],
  );
  const result = useMemo(
    () => (buildData ? buildSheet(build, buildData) : undefined),
    [build, buildData],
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
    "species",
    "class",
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
  const go = (to: StepId) => {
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
  async function finish() {
    if (!first || !result || busy) return;
    setBusy(true);
    setError("");
    try {
      if (editing && onSave) {
        // The features text the builder wrote last time, so the player's own additions stay.
        const before = original && buildData ? buildSheet(original, buildData).sheet : undefined;
        await onSave(
          applyBuild(
            editing,
            build,
            result,
            { cls: first, background, credits: credits() },
            before ? [before.features, before.proficiencies].filter(Boolean).join("\n\n") : "",
          ),
        );
      } else {
        await onCreate?.(
          toPlaySheet(build, result, { cls: first, background, credits: credits() }),
        );
        setBuild(blankBuild());
        setStep("rules");
      }
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That couldn't be saved. Your choices are kept.");
    } finally {
      setBusy(false);
    }
  }
  function makeQuick() {
    if (!data) return;
    const made = quickCharacter(
      data,
      {
        edition: build.edition,
        level: quick.level,
        classKey: quick.classKey || undefined,
        speciesKey: quick.speciesKey || undefined,
        gold: quick.gold,
        scores: quick.rolled ? "rolled" : "standard",
      },
      Math.random,
    );
    const seed = storySeed(made.build.name);
    const story = [
      `Trait: ${seed.trait}`,
      `Ideal: ${seed.ideal}`,
      `Bond: ${seed.bond}`,
      `Flaw: ${seed.flaw}`,
      `Hook: ${seed.hook}`,
    ].join("\n");
    setBuild({ ...made.build, sources: build.sources, story });
    go("review");
  }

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
    readMore: () => void;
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
        <button
          type="button"
          className="cb-link"
          onClick={readMore}
          aria-label={`Read more about ${name}`}
        >
          Read more
        </button>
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
      <fieldset key={c.id} className="cb-choice" aria-label={c.label}>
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
      case "rules":
        return (
          <>
            <fieldset className="cb-choice">
              <legend>Which rules?</legend>
              <div className="cb-switch">
                {(["2024", "2014"] as const).map((ed) => (
                  <label key={ed} className={build.edition === ed ? "is-chosen" : ""}>
                    <input
                      type="radio"
                      name="edition"
                      checked={build.edition === ed}
                      onChange={() =>
                        set({
                          edition: ed,
                          species: "",
                          lineage: undefined,
                          background: "",
                          bonuses: {},
                          classes: [{ key: "", levels: build.classes[0]?.levels ?? 1 }],
                          classSkills: [],
                          improvements: [],
                          spells: {},
                          choices: {},
                          purchases: [],
                        })
                      }
                    />{" "}
                    {ed === "2024" ? "2024 rules (SRD 5.2)" : "2014 rules (SRD 5.1)"}
                  </label>
                ))}
              </div>
            </fieldset>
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
                " Saving keeps damage taken, equipment, coins, AC, attacks and your own notes and spells."}
            </p>
            {!editing && (
              <fieldset className="cb-choice">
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
                  open. Lootsplitter fills in the sheet and suggests a name and a starting story. You
                  can change the result before you finish.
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
                        .filter((s) => !s.parent)
                        .map((s) => (
                          <option key={s.key} value={s.key}>
                            {label(s)}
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
                <Button onClick={makeQuick}>Make a quick character</Button>
              </section>
            )}
          </>
        );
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
            run: () =>
              set({
                species: s.key,
                lineage: undefined,
                ...(build.edition === "2014" ? { bonuses: {} } : {}),
              }),
          },
        });
        return (
          <>
            {search("Search species")}
            <div className="cb-cards" role="list" aria-label="Species to choose from">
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
                  onChoose: () =>
                    set({
                      species: s.key,
                      lineage: undefined,
                      ...(build.edition === "2014" ? { bonuses: {} } : {}),
                    }),
                  readMore: () => setMore(speciesMore(s)),
                }),
              )}
            </div>
            {lineages.length > 0 && (
              <>
                <h4>Lineage or subrace</h4>
                <div className="cb-cards" role="list" aria-label="Lineages">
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
              <fieldset className="cb-choice">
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
            meta: `${data.classes.get(sub.classKey)?.name ?? ""} subclass`,
            sections: sub.features.map((f) => ({
              heading: `${f.name} (level ${f.level})`,
              text: f.desc,
            })),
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
                        onClick={() =>
                          i === 0
                            ? set({
                                classes: build.classes.map((x, j) =>
                                  j === 0 ? { key: "", levels: x.levels } : x,
                                ),
                                classSkills: [],
                                classEquipment: "A",
                              })
                            : setClass(i, { key: "", subclass: undefined })
                        }
                      >
                        Change class
                      </button>
                      {i > 0 && (
                        <button
                          type="button"
                          className="cb-link"
                          onClick={() =>
                            set({
                              classes: build.classes.filter((_, j) => j !== i),
                              spells: { ...build.spells, [c.key]: [] },
                            })
                          }
                        >
                          Remove {cls.name}
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      {i === 0 && search("Search classes")}
                      <div
                        className="cb-cards"
                        role="list"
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
                              blurb: firstSentence(
                                x.allFeatures
                                  .filter((f) => f.level === 1)
                                  .map((f) => f.name)
                                  .join(", ") || x.primary,
                              ),
                              chosen: false,
                              onChoose: () =>
                                i === 0
                                  ? set({
                                      classes: build.classes.map((y, j) =>
                                        j === 0 ? { key: x.key, levels: y.levels } : y,
                                      ),
                                      classSkills: [],
                                      classEquipment: "A",
                                    })
                                  : setClass(i, { key: x.key, subclass: undefined }),
                              readMore: () =>
                                setMore({
                                  ...classMore(x.key),
                                  choose: {
                                    label: `Choose ${x.name}`,
                                    chosen: false,
                                    run: () =>
                                      i === 0
                                        ? set({
                                            classes: build.classes.map((y, j) =>
                                              j === 0 ? { key: x.key, levels: y.levels } : y,
                                            ),
                                            classSkills: [],
                                            classEquipment: "A",
                                          })
                                        : setClass(i, { key: x.key, subclass: undefined }),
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
                      <div className="cb-cards" role="list" aria-label={`${cls.name} subclass`}>
                        {subs.map((s) =>
                          card({
                            id: s.key,
                            name: label(s),
                            blurb: s.features
                              .map((f) => f.name)
                              .filter((n, k, all) => all.indexOf(n) === k)
                              .slice(0, 4)
                              .join(" · "),
                            chosen: c.subclass === s.key,
                            onChoose: () => setClass(i, { subclass: s.key }),
                            readMore: () =>
                              setMore(
                                subMore(
                                  s.key,
                                  () => setClass(i, { subclass: s.key }),
                                  c.subclass === s.key,
                                ),
                              ),
                          }),
                        )}
                      </div>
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
              <fieldset className="cb-choice">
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
              run: () =>
                set({
                  background: key,
                  bonuses: build.edition === "2024" ? {} : build.bonuses,
                  backgroundEquipment: "A",
                }),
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
        return (
          <>
            {search("Search backgrounds")}
            <div className="cb-cards" role="list" aria-label="Backgrounds to choose from">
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
                    onChoose: () =>
                      set({
                        background: b.key,
                        bonuses: build.edition === "2024" ? {} : build.bonuses,
                        backgroundEquipment: "A",
                      }),
                    readMore: () => setMore(bgMore(b.key)),
                  }),
                )}
            </div>
            {background && build.edition === "2024" && background.abilities.length > 0 && (
              <fieldset className="cb-choice">
                <legend>
                  Ability bonuses ({background.abilities.map(abilityName).join(", ")})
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
                          bonuses: Object.fromEntries(background.abilities.map((k) => [k, 1])),
                        })
                      }
                    />{" "}
                    +1 to all three
                  </label>
                </div>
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
                          {background.abilities.map((k) => (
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
            <div className="cb-switch" role="radiogroup" aria-label="Method">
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
                    {build.scores.method === "standard" ? (
                      <select
                        aria-label={`${a.name} score`}
                        value={build.scores.base[a.key]}
                        onChange={(e) => setBase(a.key, Number(e.target.value))}
                      >
                        {STANDARD_ARRAY.map((v) => (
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
              bonuses included.
            </p>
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
                  <label key={i} className="cb-score">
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
              const list = [...data.spells.values()].filter(
                (s) =>
                  s.classes.includes(cls.name) &&
                  s.level <= need.maxLevel &&
                  (s.level > 0 || need.cantrips > 0 || !need.counted),
              );
              const shown = list.filter((s) => matches(s.name) || chosen.includes(s.key));
              const count = (cantrip: boolean) =>
                chosen.filter((k) => (data.spells.get(k)?.level === 0) === cantrip).length;
              // Cantrips and levelled spells each stop at their number (owner, 2026-12-29: "You
              // can select more than you are supposed to"). A character that already holds more
              // keeps them, to untick.
              const limit = (cantrip: boolean) => (cantrip ? need.cantrips : need.prepared);
              const full = (cantrip: boolean) => need.counted && count(cantrip) >= limit(cantrip);
              const closed = (s: SpellRules) => !chosen.includes(s.key) && full(s.level === 0);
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
              const tally = (cantrip: boolean) =>
                need.counted && (
                  <small>
                    {count(cantrip)} of {limit(cantrip)} chosen
                  </small>
                );
              const atLimit = (cantrip: boolean) => {
                const over = count(cantrip) - limit(cantrip);
                if (!need.counted || over < 0) return null;
                return (
                  <p className={over > 0 ? "cb-note cb-over" : "cb-note"} role="status">
                    {over > 0
                      ? `${over} too many: untick ${over}.`
                      : "Untick one to choose another."}
                  </p>
                );
              };
              const chips = (lv: number) => (
                <div className="cb-chips">
                  {shown
                    .filter((s) => s.level === lv)
                    .map((s) => (
                      <span key={s.key} className={chipClass(chosen.includes(s.key), closed(s))}>
                        <label>
                          <input
                            type="checkbox"
                            checked={chosen.includes(s.key)}
                            disabled={closed(s)}
                            onChange={() => toggle(s.key)}
                          />
                          {s.name}
                          {s.book && <small> · {s.book}</small>}
                          {s.concentration && <small> C</small>}
                          {s.ritual && <small> R</small>}
                        </label>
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
                                      label: chosen.includes(s.key) ? "Remove" : `Choose ${s.name}`,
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
                    ))}
                </div>
              );
              return (
                <fieldset key={cls.key} className="cb-choice">
                  <legend>
                    {cls.name} {levels}:{" "}
                    {need.counted
                      ? `${need.cantrips ? `${count(true)} of ${need.cantrips} cantrips · ` : ""}${count(false)} of ${need.prepared} ${known ? "spells known" : "prepared spells"}`
                      : `${chosen.length} chosen (no spell table for this class: check its book)`}{" "}
                    (up to level {need.maxLevel})
                  </legend>
                  {granted.length > 0 && (
                    <p className="cb-note">
                      Always prepared, free: {granted.map((g) => g.spell.name).join(", ")}.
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
                            label: `Buy a ${i.name}`,
                            chosen: false,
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
                      disabled={i.copper > left}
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
    // The quick character's hook: its trait, ideal, bond and flaw are in the boxes above.
    const storyRest = detailsOf(build.story ?? "").rest;
    // A sheet an earlier builder saved holds the whole initiative bonus where the sheet keeps
    // what it adds to Dexterity, so the app showed Dexterity twice. Saving puts that right;
    // Review says so first.
    const initiativeNote =
      editing && original && buildData
        ? initiativeCorrection(
            editing,
            buildSheet(original, buildData).sheet.initiative,
            result,
          )
        : undefined;
    return (
      <>
        <div className="cb-row">
          <label>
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
          <dl>
            {(
              [
                ["AC", editing ? String(editing.ac) : result.sheet.armorClass],
                ["HP", result.sheet.hitPoints || "—"],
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
          {initiativeNote && <p className="cb-note">{initiativeNote}</p>}
          {result.attacks.length > 0 && (
            <>
              <h4>Attacks</h4>
              <ul className="cb-attacks">
                {result.attacks.map((a) => (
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
                {result.todo.map((t) => (
                  <li key={t}>
                    <button
                      type="button"
                      className="cb-link"
                      onClick={() => go(stepOf(t, result.choices))}
                    >
                      {t}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {result.warnings.length > 0 && (
            <>
              <h4>Check these</h4>
              <p className="cb-note">
                These choices may fall outside the selected rules. You can keep them. Check with your
                DM if your table uses different rules.
              </p>
              <ul aria-label="Check these" className="cb-warnings">
                {result.warnings.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      </>
    );
  }

  // With Quick character chosen, its button is the Rules step's only way forward.
  const quickOnRules = !editing && mode === "quick" && current === "rules";
  const summary = result && (
    <aside className={summaryOpen ? "cb-summary is-open" : "cb-summary"} aria-label="Summary">
      <button
        type="button"
        className="cb-summary-bar"
        aria-expanded={summaryOpen}
        onClick={() => setSummaryOpen(!summaryOpen)}
      >
        <strong>{build.name || "Your character"}</strong>
        <span>
          {[result.sheet.race, result.sheet.classLevel].filter(Boolean).join(" · ") ||
            "Nothing chosen yet"}
        </span>
        <span>
          AC {editing ? editing.ac : result.sheet.armorClass} · HP {result.sheet.hitPoints || "—"}
          {result.todo.length ? ` · ${result.todo.length} to choose` : " · ready"}
        </span>
      </button>
      <div className="cb-summary-body">
        <dl>
          {ABILITIES.map((a) => (
            <div key={a.key}>
              <dt>{a.name.slice(0, 3)}</dt>
              <dd>
                {result.scores[a.key]} <small>{signed(modifier(result.scores[a.key]))}</small>
              </dd>
            </div>
          ))}
        </dl>
        {result.todo.length > 0 && (
          <ul aria-label="To choose">
            {result.todo.slice(0, 8).map((t) => (
              <li key={t}>
                <button
                  type="button"
                  className="cb-link"
                  onClick={() => go(stepOf(t, result.choices))}
                >
                  {t}
                </button>
              </li>
            ))}
            {result.todo.length > 8 && <li>…and {result.todo.length - 8} more (see Review)</li>}
          </ul>
        )}
      </div>
    </aside>
  );

  const body = (
    <div className={inline ? "cb cb-inline" : "cb"} ref={top}>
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
            <ol>
              {steps.map((s, i) => (
                <li key={s}>
                  <button
                    type="button"
                    aria-current={s === current ? "step" : undefined}
                    onClick={() => go(s)}
                  >
                    <span>{i + 1}</span> {STEP_LABEL[s]}
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          <section className="cb-main" aria-label={STEP_LABEL[current]}>
            <h3>{STEP_LABEL[current]}</h3>
            <p className="cb-note cb-intro">{STEP_INTRO[current]}</p>
            {stepBody()}
          </section>
          {!quickOnRules && summary}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="cb-actions">
        {(!inline || editing) && (
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
        )}
        {index > 0 && (
          <Button variant="secondary" onClick={() => go(steps[index - 1]!)}>
            Back
          </Button>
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
      {more && (
        <Modal open onOpenChange={(o) => !o && setMore(null)} title={more.title}>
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
