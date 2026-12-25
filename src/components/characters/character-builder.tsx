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
  classRules,
  equipmentOptions,
  modifier,
  pointBuySpent,
  signed,
  speciesRules,
  type AbilityKey,
  type BackgroundRules,
  type CharacterBuild,
  type ClassRules,
  type SpeciesRules,
} from "@/lib/character-builder/rules";
import { toPlaySheet } from "@/lib/character-builder/play-sheet";
import { Button, Modal } from "@/components/ui";

type Data = { classes: ClassRules[]; species: SpeciesRules[]; backgrounds: BackgroundRules[] };
const rowsOf = (value: unknown) => ((value as { rows?: Record<string, unknown>[] })?.rows ?? (value as Record<string, unknown>[])) ?? [];

/**
 * Build a character (character builder phase 1, owner 2026-12-24: "a character builder similar
 * in functionality to DND beyond with full integration with open5e"). Level 1 from SRD 5.2:
 * species, class, background, ability scores, skills and starting equipment, read from the
 * bundled Open5e rows on this device. Create writes the same character sheet an import makes.
 */
export function CharacterBuilder({ open, onOpenChange, onCreate }: { open: boolean; onOpenChange: (open: boolean) => void; onCreate: (sheet: PlaySheet) => Promise<void> | void }) {
  const [data, setData] = useState<Data>(),
    [error, setError] = useState(""),
    [build, setBuild] = useState<CharacterBuild>(blankBuild),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open || data) return;
    let live = true;
    Promise.all([loadSrdSection("classes-srd-2024"), loadSrdSection("species-srd-2024"), loadSrdSection("backgrounds-srd-2024")])
      .then(([c, s, b]) => {
        if (!live) return;
        setData({
          classes: rowsOf(c).filter((r) => !r.subclass_of).map((r) => classRules(r)),
          species: rowsOf(s).filter((r) => !r.is_subspecies).map((r) => speciesRules(r)),
          backgrounds: rowsOf(b).map((r) => backgroundRules(r)),
        });
      })
      .catch(() => live && setError("The rules couldn't load. Try again."));
    return () => {
      live = false;
    };
  }, [open, data]);
  const cls = data?.classes.find((c) => c.key === build.classKey),
    species = data?.species.find((s) => s.key === build.species),
    background = data?.backgrounds.find((b) => b.key === build.background);
  const result = useMemo(() => buildSheet(build, { cls, species, background }), [build, cls, species, background]);
  const set = (patch: Partial<CharacterBuild>) => setBuild((b) => ({ ...b, ...patch }));
  const setBase = (key: AbilityKey, value: number) => setBuild((b) => ({ ...b, scores: { ...b.scores, base: { ...b.scores.base, [key]: value } } }));
  const used = new Map<number, number>();
  for (const a of ABILITIES) used.set(build.scores.base[a.key], (used.get(build.scores.base[a.key]) ?? 0) + 1);
  const bonusMode = Object.values(build.bonuses).some((v) => v === 2) || Object.keys(build.bonuses).length === 0 ? "2-1" : "1-1-1";
  const plus = (amount: number) => (ABILITIES.find((a) => build.bonuses[a.key] === amount)?.key ?? "") as AbilityKey | "";
  async function create() {
    if (!cls || busy) return;
    setBusy(true);
    setError("");
    try {
      await onCreate(toPlaySheet(build, result, { cls, background }));
      setBuild(blankBuild());
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The character couldn't be created. Your choices are kept.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Build a character">
      <div className="character-builder">
        {!data && !error && <p role="status">Loading the rules…</p>}
        {data && (
          <>
            <p className="text-sm text-muted">Level 1, System Reference Document 5.2 (2024 rules). Everything can still be changed on the sheet afterwards.</p>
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
                <select value={build.species} onChange={(e) => set({ species: e.target.value })}>
                  <option value="">Choose a species</option>
                  {data.species.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              {species && (
                <p className="character-builder-summary">
                  {species.size} · speed {species.speed} ft{species.darkvision ? ` · darkvision ${species.darkvision} ft` : ""} · {species.traits.map((t) => t.name).join(", ")}
                </p>
              )}
            </section>
            <section aria-label="Class">
              <h3>3 · Class</h3>
              <label>
                Class
                <select value={build.classKey} onChange={(e) => set({ classKey: e.target.value, classSkills: [], classEquipment: "A" })}>
                  <option value="">Choose a class</option>
                  {data.classes.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              {cls && (
                <>
                  <p className="character-builder-summary">
                    Hit die d{cls.hitDie} · saves {cls.saves.map((k) => ABILITIES.find((a) => a.key === k)!.name).join(" and ")} · {cls.primary && `primary ${cls.primary} · `}
                    {cls.features.map((f) => f.name).join(", ")}
                  </p>
                  <fieldset>
                    <legend>
                      Class skills: choose {cls.skills.count} ({build.classSkills.length} chosen)
                    </legend>
                    <div className="character-builder-checks">
                      {cls.skills.from.map((s) => (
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
                </>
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
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
              {background && (
                <>
                  <p className="character-builder-summary">
                    Skills {background.skills.join(" and ")} · {background.tools} · feat {background.feat}
                  </p>
                  <fieldset>
                    <legend>Ability bonuses ({background.abilities.map((k) => ABILITIES.find((a) => a.key === k)!.name).join(", ")})</legend>
                    <label>
                      <input type="radio" name="bonus-mode" checked={bonusMode === "2-1"} onChange={() => set({ bonuses: {} })} /> +2 to one and +1 to another
                    </label>
                    <label>
                      <input
                        type="radio"
                        name="bonus-mode"
                        checked={bonusMode === "1-1-1"}
                        onChange={() => set({ bonuses: Object.fromEntries(background.abilities.map((k) => [k, 1])) })}
                      />{" "}
                      +1 to all three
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
                                  {ABILITIES.find((a) => a.key === k)!.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        ))}
                      </div>
                    )}
                  </fieldset>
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
                <p role="status">
                  {POINT_BUDGET - (Number.isFinite(pointBuySpent(build.scores.base)) ? pointBuySpent(build.scores.base) : POINT_BUDGET)} points left
                </p>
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
                        {build.bonuses[a.key] ? `+${build.bonuses[a.key]} → ` : ""}
                        {total} ({signed(modifier(total))})
                        {build.scores.method === "point-buy" && POINT_COST[build.scores.base[a.key]] !== undefined ? ` · ${POINT_COST[build.scores.base[a.key]]} pts` : ""}
                      </small>
                    </label>
                  );
                })}
              </div>
            </section>
            <section aria-label="Equipment">
              <h3>6 · Starting equipment</h3>
              {cls &&
                Object.entries(equipmentOptions(cls.equipment)).map(([k, v]) => (
                  <label key={`c${k}`} className="character-builder-option">
                    <input type="radio" name="class-kit" checked={build.classEquipment === k} onChange={() => set({ classEquipment: k })} /> {cls.name} {k}: {v}
                  </label>
                ))}
              {background &&
                Object.entries(equipmentOptions(background.equipment)).map(([k, v]) => (
                  <label key={`b${k}`} className="character-builder-option">
                    <input type="radio" name="background-kit" checked={build.backgroundEquipment === k} onChange={() => set({ backgroundEquipment: k })} /> {background.name} {k}: {v}
                  </label>
                ))}
              {!cls && !background && <p className="text-sm text-muted">Choose a class and a background first.</p>}
            </section>
            <section aria-label="Review" className="character-builder-review">
              <h3>7 · Review</h3>
              <dl>
                <div>
                  <dt>AC</dt>
                  <dd>{result.sheet.armorClass}</dd>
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
          <Button disabled={!data || busy || !cls || !build.name.trim()} onClick={() => void create()}>
            {busy ? "Creating…" : result.todo.length ? "Create anyway" : "Create character"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
