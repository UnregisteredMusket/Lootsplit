import { useEffect, useMemo, useState } from "react";
import type { PlaySheet } from "@/lib/characters/model.mjs";
import { loadSrdSection } from "@/lib/quire/srd-reference";
import {
  ABILITIES,
  POINT_BUDGET,
  POINT_COST,
  STANDARD_ARRAY,
  backgroundRules,
  blankBuild,
  buildSheet,
  castingAbility,
  classRules,
  equipmentOptions,
  featRules,
  improvementSlots,
  modifier,
  pointBuySpent,
  signed,
  spellAllowance,
  spellRules,
  speciesRules,
  subclassRules,
  type AbilityKey,
  type BackgroundRules,
  type BuildData,
  type CharacterBuild,
  type ClassRules,
  type FeatRules,
  type Improvement,
  type SpeciesRules,
  type SpellRules,
  type SubclassRules,
} from "@/lib/character-builder/rules";
import { applyBuild, readBuild, toPlaySheet } from "@/lib/character-builder/play-sheet";
import { campaignContent, CAMPAIGN_BOOK, type CampaignContent } from "@/lib/character-builder/custom";
import { thirdPartyCredit } from "@/lib/quire/open5e";
import { useWorldTable } from "@/lib/quire/use-world-table";
import { Button, Modal } from "@/components/ui";

type Data = {
  classes: Map<string, ClassRules>;
  subclasses: Map<string, SubclassRules>;
  feats: Map<string, FeatRules>;
  spells: Map<string, SpellRules>;
  species: SpeciesRules[];
  backgrounds: BackgroundRules[];
};
type Row = Record<string, unknown>;
const byKey = <T extends { key: string }>(list: T[]) => new Map(list.map((x) => [x.key, x]));
const abilityName = (k: AbilityKey) => ABILITIES.find((a) => a.key === k)!.name;

/**
 * The rows the builder reads, loaded once per visit from the bundle (offline): one edition's SRD,
 * plus the third-party books when asked for.
 */
const cache = new Map<string, Promise<Data>>();
function loadData(edition: "2024" | "2014", thirdParty: boolean): Promise<Data> {
  const id = `${edition}:${thirdParty}`;
  let p = cache.get(id);
  if (!p) {
    const kinds = ["classes", "species", "backgrounds", "feats", "spells"] as const;
    const load = (kind: (typeof kinds)[number]) =>
      Promise.all([
        loadSrdSection(`${kind}-srd-${edition}` as never) as Promise<Row[]>,
        thirdParty ? (loadSrdSection(`${kind}-third-party` as never) as Promise<Row[]>).catch(() => [] as Row[]) : Promise.resolve([] as Row[]),
      ]).then(([a, b]) => [...a, ...b]);
    p = Promise.all(kinds.map(load)).then(([c, s, b, f, sp]) => ({
      classes: byKey(c.filter((r) => !r.subclass_of).map((r) => classRules(r))),
      subclasses: byKey(c.filter((r) => r.subclass_of).map((r) => subclassRules(r))),
      feats: byKey(f.map((r) => featRules(r))),
      spells: byKey(sp.map((r) => spellRules(r)).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))),
      species: s.map((r) => speciesRules(r)),
      backgrounds: b.map((r) => backgroundRules(r)),
    }));
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}
/** "Name (Book)" for anything that isn't an SRD. */
const label = (x: { name: string; book: string }) => (x.book ? `${x.name} (${x.book})` : x.name);
/** Add the campaign's own content to the loaded rules (campaign keys never clash with Open5e's). */
function withCampaign(data: Data, content: CampaignContent | undefined): Data {
  if (!content) return data;
  return {
    classes: new Map([...data.classes, ...byKey(content.classes)]),
    subclasses: new Map([...data.subclasses, ...byKey(content.subclasses)]),
    feats: new Map([...data.feats, ...byKey(content.feats)]),
    spells: new Map([...data.spells, ...byKey(content.spells)]),
    species: [...data.species, ...content.species],
    backgrounds: [...data.backgrounds, ...content.backgrounds],
  };
}

/**
 * Build a character (owner, 2026-12-24: "a character builder similar in functionality to DND
 * beyond with full integration with open5e"). SRD 5.2 from the bundled Open5e rows: species,
 * classes by level (multiclassing, subclasses), background, ability scores, Ability Score
 * Improvements and feats, hit points, spells, starting equipment. Create writes the same sheet an
 * import makes; on a sheet the builder made, Edit build / Level up rewrites only the build's parts.
 */
export function CharacterBuilder({
  open,
  onOpenChange,
  onCreate,
  editing,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate?: (sheet: PlaySheet) => Promise<void> | void;
  /** A sheet the builder made: Edit build / Level up. */
  editing?: PlaySheet;
  onSave?: (sheet: PlaySheet) => Promise<void> | void;
}) {
  const original = useMemo(() => (editing ? readBuild(editing.source) : null), [editing]);
  const table = useWorldTable();
  const [loaded, setLoaded] = useState<Data>(),
    [error, setError] = useState(""),
    [build, setBuild] = useState<CharacterBuild>(() => original ?? blankBuild()),
    [busy, setBusy] = useState(false),
    [spellQuery, setSpellQuery] = useState("");
  useEffect(() => {
    if (open && original) setBuild(original);
  }, [open, original]);
  const thirdParty = !!build.sources?.thirdParty,
    useCampaign = !!build.sources?.campaign;
  useEffect(() => {
    if (!open) return;
    let live = true;
    setLoaded(undefined);
    loadData(build.edition, thirdParty)
      .then((d) => live && setLoaded(d))
      .catch(() => live && setError("The rules couldn't load. Try again."));
    return () => {
      live = false;
    };
  }, [open, build.edition, thirdParty]);
  // The campaign's own classes, feats and spells (its resource packs, which only the DM's seat
  // receives), offered when the DM ticks "This campaign's index".
  const library = table.journal?.resourceLibrary;
  const content = useMemo(() => (loaded && library ? campaignContent(library, [...loaded.classes.values()]) : undefined), [loaded, library]);
  const hasCampaign = !!content && (content.classes.length + content.subclasses.length + content.species.length + content.backgrounds.length + content.feats.length + content.spells.length > 0 || content.incomplete.length > 0);
  const data = useMemo(() => (loaded ? withCampaign(loaded, useCampaign ? content : undefined) : undefined), [loaded, content, useCampaign]);
  const lineage = build.lineage ? data?.species.find((s) => s.key === build.lineage) : undefined;
  const species = data?.species.find((s) => s.key === build.species),
    background = data?.backgrounds.find((b) => b.key === build.background),
    first = data?.classes.get(build.classes[0]?.key ?? "");
  const buildData = useMemo<BuildData | undefined>(
    () => data && { classes: data.classes, subclasses: data.subclasses, feats: data.feats, spells: data.spells, species, lineage, background },
    [data, species, lineage, background],
  );
  const result = useMemo(() => (buildData ? buildSheet(build, buildData) : undefined), [build, buildData]);
  const set = (patch: Partial<CharacterBuild>) => setBuild((b) => ({ ...b, ...patch }));
  const setBase = (key: AbilityKey, value: number) => setBuild((b) => ({ ...b, scores: { ...b.scores, base: { ...b.scores.base, [key]: value } } }));
  const setClass = (i: number, patch: Partial<CharacterBuild["classes"][number]>) =>
    setBuild((b) => ({ ...b, classes: b.classes.map((c, j) => (j === i ? { ...c, ...patch } : c)) }));
  const setImprovement = (slot: string, patch: Partial<Improvement>) =>
    setBuild((b) => {
      const current = b.improvements.find((i) => i.slot === slot) ?? { slot, kind: "asi" as const };
      return { ...b, improvements: [...b.improvements.filter((i) => i.slot !== slot), { ...current, ...patch }] };
    });
  const used = new Map<number, number>();
  for (const a of ABILITIES) used.set(build.scores.base[a.key], (used.get(build.scores.base[a.key]) ?? 0) + 1);
  const bonusMode = Object.values(build.bonuses).some((v) => v === 2) || Object.keys(build.bonuses).length === 0 ? "2-1" : "1-1-1";
  const plus = (amount: number) => (ABILITIES.find((a) => build.bonuses[a.key] === amount)?.key ?? "") as AbilityKey | "";
  const level = build.classes.reduce((n, c) => n + c.levels, 0);
  const slots = data ? improvementSlots(build, data.classes) : [];
  const extraLevels = Math.max(0, level - 1);
  const casters = data
    ? build.classes.flatMap((c) => {
        const cls = data.classes.get(c.key);
        if (!cls) return [];
        const cast = castingAbility(cls);
        const allowance = spellAllowance(cls, c.levels, cast && result ? modifier(result.scores[cast]) : 0);
        return allowance.maxLevel || allowance.cantrips ? [{ cls, levels: c.levels, allowance }] : [];
      })
    : [];
  const credits = () => [
    ...(result?.books ?? []).map((k) => thirdPartyCredit(k)),
    ...([species, lineage, background, ...build.classes.map((c) => data?.classes.get(c.key)), ...(result?.spells ?? []), ...(result?.feats ?? [])].some((x) => x?.book === CAMPAIGN_BOOK)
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
        await onSave(applyBuild(editing, build, result, { cls: first, background, credits: credits() }, before ? [before.features, before.proficiencies].filter(Boolean).join("\n\n") : ""));
      } else {
        await onCreate?.(toPlaySheet(build, result, { cls: first, background, credits: credits() }));
        setBuild(blankBuild());
      }
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That couldn't be saved. Your choices are kept.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={editing ? "Edit build" : "Build a character"}>
      <div className="character-builder">
        {!data && !error && <p role="status">Loading the rules…</p>}
        {data && result && (
          <>
            <section aria-label="Rules">
              <h3>Rules</h3>
              <div className="character-builder-row">
                <label className="character-builder-option">
                  <input type="radio" name="edition" checked={build.edition === "2024"} onChange={() => set({ edition: "2024", species: "", lineage: undefined, background: "", bonuses: {}, classes: [{ key: "", levels: build.classes[0]?.levels ?? 1 }], classSkills: [], improvements: [], spells: {} })} /> 2024 rules (SRD 5.2)
                </label>
                <label className="character-builder-option">
                  <input type="radio" name="edition" checked={build.edition === "2014"} onChange={() => set({ edition: "2014", species: "", lineage: undefined, background: "", bonuses: {}, classes: [{ key: "", levels: build.classes[0]?.levels ?? 1 }], classSkills: [], improvements: [], spells: {} })} /> 2014 rules (SRD 5.1)
                </label>
              </div>
              <label className="character-builder-option">
                <input type="checkbox" checked={thirdParty} onChange={(e) => set({ sources: { ...build.sources, thirdParty: e.target.checked } })} /> Also offer the third-party books (Black Flag, Tome of Heroes and the others Open5e carries)
              </label>
              {hasCampaign && (
                <label className="character-builder-option">
                  <input type="checkbox" checked={useCampaign} onChange={(e) => set({ sources: { ...build.sources, campaign: e.target.checked } })} /> Also offer {CAMPAIGN_BOOK}
                </label>
              )}
              {useCampaign && content && content.incomplete.length > 0 && (
                <p className="character-builder-summary">
                  Not usable yet: {content.incomplete.map((i) => `${i.name} (${i.category}: needs ${i.missing})`).join("; ")}. Add the builder columns in your index workbook and import it again.
                </p>
              )}
            </section>
            <p className="text-sm text-muted">
              Nothing is refused: anything off the rules is listed under Check these. Third-party options name their book and are credited on the sheet.
              {editing && " Saving keeps damage taken, equipment, coins, AC, attacks and your own notes and spells."}
            </p>
            <section aria-label="Basics">
              <h3>1 · Name</h3>
              <label>
                Character name
                <input value={build.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} />
              </label>
            </section>
            <section aria-label="Species">
              <h3>2 · Species</h3>
              <label>
                Species
                <select value={build.species} onChange={(e) => set({ species: e.target.value, lineage: undefined, ...(build.edition === "2014" ? { bonuses: {} } : {}) })}>
                  <option value="">Choose a species</option>
                  {data.species
                    .filter((s) => !s.parent)
                    .map((s) => (
                      <option key={s.key} value={s.key}>
                        {label(s)}
                      </option>
                    ))}
                </select>
              </label>
              {species && data.species.some((s) => s.parent === species.key) && (
                <label>
                  Lineage or subrace
                  <select aria-label="Lineage or subrace" value={build.lineage ?? ""} onChange={(e) => set({ lineage: e.target.value || undefined })}>
                    <option value="">None</option>
                    {data.species
                      .filter((s) => s.parent === species.key)
                      .map((s) => (
                        <option key={s.key} value={s.key}>
                          {label(s)}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {species && (
                <p className="character-builder-summary">
                  {species.size} · speed {lineage?.speed && lineage.speed !== 30 ? lineage.speed : species.speed} ft{species.darkvision ? ` · darkvision ${species.darkvision} ft` : ""}
                  {Object.keys({ ...species.bonuses, ...lineage?.bonuses }).length
                    ? ` · ${ABILITIES.filter((a) => (species.bonuses[a.key] ?? 0) + (lineage?.bonuses[a.key] ?? 0))
                        .map((a) => `${a.name} +${(species.bonuses[a.key] ?? 0) + (lineage?.bonuses[a.key] ?? 0)}`)
                        .join(", ")}`
                    : ""}{" "}
                  · {[...species.traits, ...(lineage?.traits ?? [])].map((t) => t.name).join(", ")}
                </p>
              )}
              {build.edition === "2014" && (lineage?.bonusChoice ?? species?.bonusChoice) && (
                <fieldset>
                  <legend>
                    {(lineage ?? species)!.name}: +{(lineage?.bonusChoice ?? species?.bonusChoice)!.amount} to {(lineage?.bonusChoice ?? species?.bonusChoice)!.count} abilities of your choice
                  </legend>
                  <div className="character-builder-checks">
                    {ABILITIES.map((a) => {
                      const c = (lineage?.bonusChoice ?? species?.bonusChoice)!;
                      return (
                        <label key={a.key}>
                          <input
                            type="checkbox"
                            checked={!!build.bonuses[a.key]}
                            onChange={(e) => {
                              const next = { ...build.bonuses };
                              if (e.target.checked) next[a.key] = c.amount;
                              else delete next[a.key];
                              set({ bonuses: next });
                            }}
                          />
                          {a.name}
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              )}
            </section>
            <section aria-label="Classes">
              <h3>3 · Class and level</h3>
              {build.classes.map((c, i) => {
                const cls = data.classes.get(c.key);
                const subs = [...data.subclasses.values()].filter((s) => s.classKey === c.key);
                return (
                  <div key={i} className="character-builder-class" role="group" aria-label={i === 0 ? "Starting class" : `Class ${i + 1}`}>
                    <div className="character-builder-row">
                      <label>
                        {i === 0 ? "Class" : "Another class"}
                        <select
                          aria-label={i === 0 ? "Class" : `Class ${i + 1}`}
                          value={c.key}
                          onChange={(e) =>
                            i === 0
                              ? set({ classes: build.classes.map((x, j) => (j === 0 ? { key: e.target.value, levels: x.levels } : x)), classSkills: [], classEquipment: "A" })
                              : setClass(i, { key: e.target.value, subclass: undefined })
                          }
                        >
                          <option value="">Choose a class</option>
                          {[...data.classes.values()].map((x) => (
                            <option key={x.key} value={x.key}>
                              {label(x)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Levels
                        <input
                          aria-label={i === 0 ? "Levels" : `Class ${i + 1} levels`}
                          type="number"
                          min={1}
                          max={20}
                          value={c.levels}
                          onChange={(e) => setClass(i, { levels: Math.max(1, Math.min(20, Math.round(Number(e.target.value) || 1))) })}
                        />
                      </label>
                    </div>
                    {cls?.subclassLevel && c.levels >= cls.subclassLevel && (
                      <label>
                        Subclass
                        <select aria-label={`${cls.name} subclass`} value={c.subclass ?? ""} onChange={(e) => setClass(i, { subclass: e.target.value || undefined })}>
                          <option value="">Choose a subclass</option>
                          {subs.map((s) => (
                            <option key={s.key} value={s.key}>
                              {label(s)}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {cls && (
                      <p className="character-builder-summary">
                        Hit die d{cls.hitDie}
                        {i === 0 && ` · saves ${cls.saves.map(abilityName).join(" and ")}`} · primary {cls.primary || "—"} · features so far:{" "}
                        {cls.allFeatures
                          .filter((f) => f.level <= c.levels)
                          .map((f) => f.name)
                          .filter((n, k, all) => all.indexOf(n) === k)
                          .join(", ")}
                      </p>
                    )}
                    {i > 0 && (
                      <Button variant="secondary" onClick={() => set({ classes: build.classes.filter((_, j) => j !== i), spells: { ...build.spells, [c.key]: [] } })}>
                        Remove {cls?.name ?? "this class"}
                      </Button>
                    )}
                  </div>
                );
              })}
              {level < 20 && !!build.classes[0]?.key && (
                <Button variant="secondary" onClick={() => set({ classes: [...build.classes, { key: "", levels: 1 }] })}>
                  Add a class (multiclass)
                </Button>
              )}
              <p role="status">Character level {level}</p>
              {first && (
                <fieldset>
                  <legend>
                    {first.name} skills: choose {first.skills.count} ({build.classSkills.length} chosen)
                  </legend>
                  <div className="character-builder-checks">
                    {first.skills.from.map((s) => (
                      <label key={s}>
                        <input
                          type="checkbox"
                          checked={build.classSkills.includes(s)}
                          onChange={() => set({ classSkills: build.classSkills.includes(s) ? build.classSkills.filter((x) => x !== s) : [...build.classSkills, s] })}
                        />
                        {s}
                        {background?.skills.includes(s) && <small> (from background)</small>}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
            </section>
            <section aria-label="Background">
              <h3>4 · Background</h3>
              <label>
                Background
                <select value={build.background} onChange={(e) => set({ background: e.target.value, bonuses: {}, backgroundEquipment: "A" })}>
                  <option value="">Choose a background</option>
                  {data.backgrounds.map((b) => (
                    <option key={b.key} value={b.key}>
                      {label(b)}
                    </option>
                  ))}
                </select>
              </label>
              {background && (
                <>
                  <p className="character-builder-summary">
                    Skills {background.skills.join(" and ") || "—"}
                    {background.tools ? ` · ${background.tools}` : ""}
                    {background.feat ? ` · feat ${background.feat}` : ""}
                  </p>
                  {build.edition === "2024" && background.abilities.length > 0 && (
                  <fieldset>
                    <legend>Ability bonuses ({background.abilities.map(abilityName).join(", ")})</legend>
                    <label>
                      <input type="radio" name="bonus-mode" checked={bonusMode === "2-1"} onChange={() => set({ bonuses: {} })} /> +2 to one and +1 to another
                    </label>
                    <label>
                      <input type="radio" name="bonus-mode" checked={bonusMode === "1-1-1"} onChange={() => set({ bonuses: Object.fromEntries(background.abilities.map((k) => [k, 1])) })} /> +1
                      to all three
                    </label>
                    {bonusMode === "2-1" && (
                      <div className="character-builder-row">
                        {[2, 1].map((amount) => (
                          <label key={amount}>
                            +{amount} to
                            <select
                              aria-label={`+${amount} to`}
                              value={plus(amount)}
                              onChange={(e) => {
                                const next: Partial<Record<AbilityKey, number>> = {};
                                const other = plus(amount === 2 ? 1 : 2);
                                if (other && other !== e.target.value) next[other] = amount === 2 ? 1 : 2;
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
              )}
            </section>
            <section aria-label="Ability scores">
              <h3>5 · Ability scores</h3>
              <label>
                Method
                <select
                  value={build.scores.method}
                  onChange={(e) => {
                    const method = e.target.value as CharacterBuild["scores"]["method"];
                    const base =
                      method === "standard"
                        ? (Object.fromEntries(ABILITIES.map((a, i) => [a.key, STANDARD_ARRAY[i]])) as Record<AbilityKey, number>)
                        : (Object.fromEntries(ABILITIES.map((a) => [a.key, method === "point-buy" ? 8 : 10])) as Record<AbilityKey, number>);
                    set({ scores: { method, base } });
                  }}
                >
                  <option value="standard">Standard array (15, 14, 13, 12, 10, 8)</option>
                  <option value="point-buy">Point buy ({POINT_BUDGET} points)</option>
                  <option value="manual">Enter scores (rolled or your own)</option>
                </select>
              </label>
              {build.scores.method === "point-buy" && (
                <p role="status">{POINT_BUDGET - (Number.isFinite(pointBuySpent(build.scores.base)) ? pointBuySpent(build.scores.base) : POINT_BUDGET)} points left</p>
              )}
              <div className="character-builder-scores">
                {ABILITIES.map((a) => {
                  const total = result.scores[a.key];
                  return (
                    <label key={a.key}>
                      {a.name}
                      {build.scores.method === "standard" ? (
                        <select aria-label={`${a.name} score`} value={build.scores.base[a.key]} onChange={(e) => setBase(a.key, Number(e.target.value))}>
                          {STANDARD_ARRAY.map((v) => (
                            <option key={v} value={v}>
                              {v}
                              {(used.get(v) ?? 0) > 1 && build.scores.base[a.key] === v ? " (twice)" : ""}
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
                      <small>
                        final {total} ({signed(modifier(total))})
                        {build.scores.method === "point-buy" && POINT_COST[build.scores.base[a.key]] !== undefined ? ` · ${POINT_COST[build.scores.base[a.key]]} pts` : ""}
                      </small>
                    </label>
                  );
                })}
              </div>
            </section>
            {slots.length > 0 && (
              <section aria-label="Improvements and feats">
                <h3>6 · Ability Score Improvements and feats</h3>
                {slots.map((s) => {
                  const choice = build.improvements.find((i) => i.slot === s.slot);
                  const kind = s.epic ? "feat" : (choice?.kind ?? "asi");
                  const feat = choice?.feat ? data.feats.get(choice.feat) : undefined;
                  const featList = [...data.feats.values()].filter((f) =>
                    s.epic ? /epic boon/i.test(f.type) : !/epic boon|origin|fighting style/i.test(f.type) && f.name !== "Ability Score Improvement",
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
                    <div key={s.slot} role="group" aria-label={`${s.cls.name} ${s.level}`} className="character-builder-class">
                      <strong>
                        {s.cls.name} {s.level}: {s.epic ? "Epic Boon" : "Ability Score Improvement"}
                      </strong>
                      {!s.epic && (
                        <div className="character-builder-row">
                          <label className="character-builder-option">
                            <input type="radio" name={`kind-${s.slot}`} checked={kind === "asi"} onChange={() => setImprovement(s.slot, { kind: "asi" })} /> Raise ability scores
                          </label>
                          <label className="character-builder-option">
                            <input type="radio" name={`kind-${s.slot}`} checked={kind === "feat"} onChange={() => setImprovement(s.slot, { kind: "feat" })} /> Take a feat
                          </label>
                        </div>
                      )}
                      {kind === "asi" ? (
                        <div className="character-builder-row">
                          <label>
                            Raise
                            <select aria-label={`${s.cls.name} ${s.level} first ability`} value={picked[0] ?? ""} onChange={(e) => setAsi(e.target.value, picked[1] ?? "")}>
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
                            <select aria-label={`${s.cls.name} ${s.level} second ability`} value={picked[1] ?? ""} onChange={(e) => setAsi(picked[0] ?? "", e.target.value)}>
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
                          <label>
                            Feat
                            <select
                              aria-label={`${s.cls.name} ${s.level} feat`}
                              value={choice?.feat ?? ""}
                              onChange={(e) => setImprovement(s.slot, { kind: "feat", feat: e.target.value || undefined, featAbility: undefined })}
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
                                onChange={(e) => setImprovement(s.slot, { featAbility: (e.target.value || undefined) as AbilityKey | undefined })}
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
                          {feat && <p className="character-builder-summary">{feat.desc}</p>}
                        </>
                      )}
                    </div>
                  );
                })}
              </section>
            )}
            {extraLevels > 0 && (
              <section aria-label="Hit points">
                <h3>7 · Hit points</h3>
                <div className="character-builder-row">
                  <label className="character-builder-option">
                    <input type="radio" name="hp-method" checked={build.hp.method === "average"} onChange={() => set({ hp: { ...build.hp, method: "average" } })} /> Take the average
                  </label>
                  <label className="character-builder-option">
                    <input type="radio" name="hp-method" checked={build.hp.method === "rolled"} onChange={() => set({ hp: { ...build.hp, method: "rolled" } })} /> Enter my rolls
                  </label>
                </div>
                {build.hp.method === "rolled" && (
                  <div className="character-builder-scores">
                    {Array.from({ length: extraLevels }, (_, i) => (
                      <label key={i}>
                        Level {i + 2} roll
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
              </section>
            )}
            {casters.length > 0 && (
              <section aria-label="Spells">
                <h3>8 · Spells</h3>
                <input type="search" aria-label="Search spells" placeholder="Search spells" value={spellQuery} onChange={(e) => setSpellQuery(e.target.value)} />
                {casters.map(({ cls, levels, allowance }) => {
                  const chosen = build.spells[cls.key] ?? [];
                  const q = spellQuery.trim().toLowerCase();
                  const list = [...data.spells.values()].filter(
                    (s) => s.classes.includes(cls.name) && s.level <= allowance.maxLevel && (s.level > 0 || allowance.cantrips > 0 || !allowance.counted),
                  );
                  const shown = list.filter((s) => !q || s.name.toLowerCase().includes(q) || chosen.includes(s.key));
                  const count = (cantrip: boolean) => chosen.filter((k) => (data.spells.get(k)?.level === 0) === cantrip).length;
                  const toggle = (key: string) => set({ spells: { ...build.spells, [cls.key]: chosen.includes(key) ? chosen.filter((k) => k !== key) : [...chosen, key] } });
                  return (
                    <fieldset key={cls.key}>
                      <legend>
                        {cls.name} {levels}:{" "}
                        {allowance.counted
                          ? `${allowance.cantrips ? `${count(true)} of ${allowance.cantrips} cantrips · ` : ""}${count(false)} of ${allowance.prepared} ${build.edition === "2014" && !["Cleric", "Druid", "Wizard", "Paladin"].includes(cls.name) ? "spells known" : "prepared spells"}`
                          : `${chosen.length} chosen (no spell table for this class: check its book)`}{" "}
                        (up to level {allowance.maxLevel})
                      </legend>
                      {Array.from(new Set(shown.map((s) => s.level))).map((lv) => (
                        <div key={lv} role="group" aria-label={`${cls.name} ${lv ? `level ${lv}` : "cantrips"}`} className="character-builder-spells">
                          <h4>{lv ? `Level ${lv}` : "Cantrips"}</h4>
                          <div className="character-builder-checks">
                            {shown
                              .filter((s) => s.level === lv)
                              .map((s) => (
                                <label key={s.key} title={s.desc.slice(0, 300)}>
                                  <input type="checkbox" checked={chosen.includes(s.key)} onChange={() => toggle(s.key)} />
                                  {s.name}
                                  {s.book && <small> · {s.book}</small>}
                                  {s.concentration && <small> C</small>}
                                  {s.ritual && <small> R</small>}
                                </label>
                              ))}
                          </div>
                        </div>
                      ))}
                    </fieldset>
                  );
                })}
                <p className="text-sm text-muted">C concentration · R ritual. Spell slots are worked out for you.</p>
              </section>
            )}
            {!editing && (
              <section aria-label="Equipment">
                <h3>9 · Starting equipment</h3>
                {first &&
                  Object.entries(equipmentOptions(first.equipment)).map(([k, v]) => (
                    <label key={`c${k}`} className="character-builder-option">
                      <input type="radio" name="class-kit" checked={build.classEquipment === k} onChange={() => set({ classEquipment: k })} /> {first.name} {k}: {v}
                    </label>
                  ))}
                {background &&
                  Object.entries(equipmentOptions(background.equipment)).map(([k, v]) => (
                    <label key={`b${k}`} className="character-builder-option">
                      <input type="radio" name="background-kit" checked={build.backgroundEquipment === k} onChange={() => set({ backgroundEquipment: k })} /> {background.name} {k}: {v}
                    </label>
                  ))}
                {!first && !background && <p className="text-sm text-muted">Choose a class and a background first.</p>}
              </section>
            )}
            <section aria-label="Review" className="character-builder-review">
              <h3>Review</h3>
              <dl>
                <div>
                  <dt>AC</dt>
                  <dd>{editing ? editing.ac : result.sheet.armorClass}</dd>
                </div>
                <div>
                  <dt>HP</dt>
                  <dd>{result.sheet.hitPoints || "—"}</dd>
                </div>
                <div>
                  <dt>Initiative</dt>
                  <dd>{result.sheet.initiative}</dd>
                </div>
                <div>
                  <dt>Speed</dt>
                  <dd>{result.sheet.speed}</dd>
                </div>
                <div>
                  <dt>Proficiency</dt>
                  <dd>{result.sheet.proficiency}</dd>
                </div>
                <div>
                  <dt>Passive Perception</dt>
                  <dd>{result.sheet.passivePerception}</dd>
                </div>
              </dl>
              {(result.slots.length > 0 || result.pact.count > 0) && (
                <p className="character-builder-summary">
                  Spell slots: {result.slots.map((s) => `${s.max} × level ${s.level}`).join(", ")}
                  {result.pact.count ? `${result.slots.length ? "; " : ""}Pact Magic ${result.pact.count} × level ${result.pact.level}` : ""}
                </p>
              )}
              {result.todo.length > 0 && (
                <ul aria-label="Still to choose">
                  {result.todo.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              )}
              {result.warnings.length > 0 && (
                <ul aria-label="Check these" className="character-builder-warnings">
                  {result.warnings.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="character-builder-actions">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!data || busy || !first || !build.name.trim()} onClick={() => void finish()}>
            {busy ? "Saving…" : editing ? "Save build" : result?.todo.length ? "Create anyway" : "Create character"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
