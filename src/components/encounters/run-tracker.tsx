// The Battle tracker while an encounter is active. One compact row per combatant, all visible at
// once; the DM picks anyone at any time, edits them in the panel that opens (HP, side,
// conditions, lasting effects, every field under "Edit combatant"), and presses Next turn to keep
// track (owner, 2026-12-21: "let's keep it simple and once the initiative is set and deployed,
// the DM should be able to freely select creatures/ players in the list and edit them, then
// advance the turn to keep track"). The creature-by-creature Current turn screen of 2026-12-18
// is retired by that instruction. Pen and paper: nothing here rolls or decides an outcome.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { z } from "zod";
import type { combatantSchema, encounterSchema } from "@/lib/encounters/model.mjs";
import {
  addEffect,
  buildEffect,
  EFFECT_DAMAGE_TYPES,
  EFFECT_DICE,
  EFFECT_MAX_TURNS,
  effectDiceCount,
  effectTakesDice,
  adjustHp,
  advanceTurn,
  dueEffects,
  effectLabel,
  removeEffect,
  resolveEffect,
  CONDITION_CHOICES,
  conditionList,
  hasCondition,
  retreatTurn,
  setSide,
  SIDE_LABEL,
  SIDE_MARK,
  sideOf,
  toggleCondition,
} from "@/lib/encounters/tracker";
import { FantasyIcon } from "@/components/fantasy-icon";
import { HpBar } from "@/components/control-panel/readouts";
import { SideSwitch } from "./side-switch";
import { AbilityScores, CombatantReference, type SheetSlot, type TurnStats } from "./combatant-reference";
import { changeSlot } from "@/lib/encounters/turn";

type Combatant = z.infer<typeof combatantSchema>;
type Encounter = z.infer<typeof encounterSchema>;
/** One step back: the tracker as it was, and any character-sheet HP that changed with it. */
type Step = { draft: Encounter; sheets: { purseId: string; delta: number }[]; slots: SheetSlot[] };

export function RunTracker({
  draft,
  change,
  disabled,
  linked,
  onSheetHp,
  editor,
  onSheetSlot,
  stats,
  saveState,
}: {
  draft: Encounter;
  change: (next: Encounter) => void;
  disabled: boolean;
  /** Combatants that are party characters: their HP is the character sheet's. */
  linked: ReadonlySet<string>;
  /** Applies damage (negative) or healing to a party character's sheet. */
  onSheetHp: (purseId: string, delta: number) => void;
  /** The full field set for one combatant (the setup card's fields). */
  editor: (c: Combatant) => ReactNode;
  /** Uses or gives back one spell slot on a party character's sheet. */
  onSheetSlot: (purseId: string, level: number, delta: 1 | -1, resource?: string) => void;
  /** Scores, attacks, spell slots and, for a party character, what their sheet says. */
  stats: (c: Combatant) => TurnStats;
  /** Whether the tracker is saved, shown on the turn bar where it is always in sight. */
  saveState: "saved" | "saving" | "unsaved" | "retrying";
}) {
  const [selected, setSelected] = useState(draft.activeId),
    [amount, setAmount] = useState(""),
    [also, setAlso] = useState<string[]>([]),
    [editing, setEditing] = useState(false),
    [history, setHistory] = useState<Step[]>([]);
  // The set-up box for a lasting effect (owner, 2026-12-22): conditions as word blocks, a bar
  // for the number of turns, dice as word blocks, a modifier, then Confirm or ✕.
  const [setupFor, setSetupFor] = useState(""),
    [setupConditions, setSetupConditions] = useState<string[]>([]),
    [setupDamage, setSetupDamage] = useState<string[]>([]),
    [setupTurns, setSetupTurns] = useState(1),
    [setupDie, setSetupDie] = useState(""),
    [setupCount, setSetupCount] = useState(1),
    [countFor, setCountFor] = useState(""),
    [countText, setCountText] = useState(""),
    [setupModifier, setSetupModifier] = useState(""),
    [popupFor, setPopupFor] = useState(""),
    [rolled, setRolled] = useState<Record<string, string>>({}),
    [said, setSaid] = useState("");
  const root = useRef<HTMLDivElement>(null);
  // Starting the encounter brings the turn order to the top of the screen, once.
  useEffect(() => {
    root.current?.scrollIntoView?.({ block: "start", behavior: "auto" });
  }, []);
  // A creature added while the encounter runs joins the order at once; a blank one (Add
  // combatant) still needs its fields, so it is picked out and opened for editing.
  const known = useRef<Set<string> | null>(null);
  const ids = draft.combatants.map((c) => c.id).join("|");
  useEffect(() => {
    const before = known.current;
    known.current = new Set(draft.combatants.map((c) => c.id));
    if (!before) return;
    const added = draft.combatants.filter((c) => !before.has(c.id));
    if (added.length !== 1) return;
    const fresh = added[0];
    // One from the index or the party is complete as it comes; a blank one needs its fields.
    if (fresh.sourceKey || linked.has(fresh.id) || fresh.notes.trim()) return;
    setSelected(fresh.id);
    setAmount("");
    setAlso([]);
    setEditing(true);
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = draft.combatants.find((c) => c.id === selected) ?? null;
  const skip = draft.skipDefeated === true;
  const select = (id: string) => {
    const opening = selected !== id;
    setSelected(opening ? id : "");
    setAmount("");
    setAlso([]);
    setEditing(false);
    // A lasting effect that came due this round is put in front of the DM when they pick its
    // subject (owner, 2026-12-21).
    const picked = draft.combatants.find((c) => c.id === id);
    if (opening && picked && dueEffects(picked).length) {
      setRolled({});
      setPopupFor(id);
    }
  };
  const apply = (next: Encounter, sheets: Step["sheets"] = [], slots: SheetSlot[] = []) => {
    if (next === draft && !sheets.length && !slots.length) return;
    setHistory((steps) => [...steps.slice(-29), { draft, sheets, slots }]);
    change(next);
  };
  // Next turn and Previous turn only move the marker: whoever the DM has open stays open.
  const turn = (moved: Encounter) => {
    apply(moved === draft ? moved : { ...moved, turn: undefined });
    if (moved.round > draft.round) {
      const due = moved.combatants.filter((c) => dueEffects(c).length);
      setSaid(due.length ? `Round ${moved.round}. Lasting effects are due on ${due.map((c) => c.name).join(", ")}.` : "");
    }
  };
  const openSetup = (id: string) => {
    setSetupConditions([]);
    setSetupDamage([]);
    setSetupCount(1);
    setCountFor("");
    setSetupTurns(1);
    setSetupDie("");
    setSetupModifier("");
    setSetupFor(id);
  };
  const setupTarget = draft.combatants.find((c) => c.id === setupFor) ?? null;
  const setupDice = effectTakesDice({ conditions: setupConditions, damage: setupDamage });
  const setupBuilt = buildEffect({
    conditions: setupConditions,
    damage: setupDamage,
    turns: setupTurns,
    die: setupDie,
    count: setupCount,
    modifier: Number(setupModifier) || 0,
  });
  const confirmSetup = () => {
    if (!setupTarget || !setupBuilt) return;
    apply(addEffect(draft, setupTarget.id, setupBuilt, crypto.randomUUID()));
    setSetupFor("");
  };
  // The pop-up for one due effect: the DM types what was rolled (or nothing) and it is done for
  // this round. Damage reaches a party character's sheet the same way as from the pad.
  const settle = (c: Combatant, effectId: string, damage: number) => {
    const r = resolveEffect(draft, c.id, effectId);
    const sheets = damage && linked.has(c.id) ? [{ purseId: c.id, delta: -damage }] : [];
    for (const s of sheets) onSheetHp(s.purseId, s.delta);
    apply(damage ? adjustHp(r.encounter, [c.id], -damage) : r.encounter, sheets);
    const left = r.encounter.combatants.find((row) => row.id === c.id);
    if (!left || !dueEffects(left).length) setPopupFor("");
  };
  const popup = draft.combatants.find((c) => c.id === popupFor) ?? null;
  const popupDue = popup ? dueEffects(popup) : [];
  const value = Math.max(0, Math.min(1000000, Math.floor(Number(amount) || 0)));
  const hit = (sign: 1 | -1) => {
    if (!current || !value) return;
    const ids = [current.id, ...also.filter((id) => draft.combatants.some((c) => c.id === id))];
    const sheets = ids.filter((id) => linked.has(id)).map((purseId) => ({ purseId, delta: sign * value }));
    for (const s of sheets) onSheetHp(s.purseId, s.delta);
    apply(adjustHp(draft, ids, sign * value), sheets);
    setAmount("");
    setAlso([]);
  };
  const undo = () => {
    const step = history[history.length - 1];
    if (!step) return;
    setHistory((steps) => steps.slice(0, -1));
    for (const s of step.sheets) onSheetHp(s.purseId, -s.delta);
    for (const s of step.slots) onSheetSlot(s.purseId, s.level, s.delta > 0 ? -1 : 1, s.resource);
    change(step.draft);
  };
  const activeName = draft.combatants.find((c) => c.id === draft.activeId)?.name ?? "";
  return (
    <div className="run-tracker" ref={root}>
      <div className="run-order" role="list" aria-label="Turn order">
        {draft.combatants.map((c) => {
          const defeated = c.hp === 0;
          const open = current?.id === c.id;
          return (
            <div key={c.id} role="listitem" className="run-item">
              <button
                type="button"
                className={`run-row side-${sideOf(c)}${draft.activeId === c.id ? " is-active" : ""}${defeated ? " is-defeated" : ""}`}
                aria-expanded={open}
                aria-current={draft.activeId === c.id ? "true" : undefined}
                onClick={() => select(c.id)}
              >
                <span className="combat-side" role="img" aria-label={SIDE_LABEL[sideOf(c)]}>
                  {SIDE_MARK[sideOf(c)]}
                </span>
                <span className="initiative-number">{c.initiative ?? "—"}</span>
                <span className="run-name">
                  <strong>{c.name}</strong>
                  <HpBar hp={c.hp} max={c.maxHp} />
                  {c.conditions && <small className="run-conditions">{c.conditions}</small>}
                  {c.effects?.length ? (
                    <small className={`run-effects${dueEffects(c).length ? " is-due" : ""}`}>
                      {dueEffects(c).length ? "Due: " : ""}
                      {c.effects.map(effectLabel).join(" · ")}
                    </small>
                  ) : null}
                </span>
                <span className="combat-hp">
                  {c.hp} / {c.maxHp}
                  <small>{defeated ? "Defeated" : `AC ${c.ac}`}</small>
                </span>
              </button>
              {open && (
                <section className="run-panel" aria-label={c.name}>
                  <div className="run-panel-head">
                    <span className="combat-portrait">
                      <FantasyIcon entry={{ ...c, kind: "creatures" }} size={36} />
                    </span>
                    <h4>
                      {c.name}
                      <small>
                        {c.hp} / {c.maxHp} HP · AC {c.ac}
                        {linked.has(c.id) ? " · character sheet" : ""}
                      </small>
                    </h4>
                    <button
                      type="button"
                      disabled={disabled}
                      aria-pressed={draft.activeId === c.id}
                      onClick={() => apply({ ...draft, activeId: c.id, turn: undefined })}
                    >
                      {draft.activeId === c.id ? "Current turn" : "Set active"}
                    </button>
                  </div>
                  <AbilityScores scores={c.scores ?? stats(c).scores} />
                  <SideSwitch name={c.name} value={sideOf(c)} disabled={disabled} onChange={(side) => apply(setSide(draft, c.id, side))} />
                  <div className="run-pad">
                    <label>
                      HP adjustment
                      <input
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="0"
                        value={amount}
                        disabled={disabled}
                        onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 7))}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") hit(-1);
                        }}
                      />
                    </label>
                    <button type="button" className="run-damage" disabled={disabled || !value} onClick={() => hit(-1)}>
                      Damage
                    </button>
                    <button type="button" className="run-heal" disabled={disabled || !value} onClick={() => hit(1)}>
                      Heal
                    </button>
                    <div className="run-quick" role="group" aria-label="Add to the amount">
                      {[1, 5, 10].map((step) => (
                        <button
                          key={step}
                          type="button"
                          disabled={disabled}
                          onClick={() => setAmount(String(Math.min(1000000, value + step)))}
                        >
                          +{step}
                        </button>
                      ))}
                      <button type="button" disabled={disabled || !amount} onClick={() => setAmount("")}>
                        Clear
                      </button>
                    </div>
                  </div>
                  {draft.combatants.length > 1 && (
                    <details className="run-also">
                      <summary>Apply to others too{also.length ? ` (${also.length})` : ""}</summary>
                      <div className="run-chips">
                        {draft.combatants
                          .filter((other) => other.id !== c.id)
                          .map((other) => (
                            <button
                              key={other.id}
                              type="button"
                              disabled={disabled}
                              aria-pressed={also.includes(other.id)}
                              onClick={() =>
                                setAlso((ids) =>
                                  ids.includes(other.id) ? ids.filter((id) => id !== other.id) : [...ids, other.id],
                                )
                              }
                            >
                              {other.name}
                            </button>
                          ))}
                      </div>
                    </details>
                  )}
                  <details className="run-also">
                    <summary>
                      Conditions{c.conditions ? `: ${c.conditions}` : ""}
                    </summary>
                  <div className="run-chips" role="group" aria-label="Conditions">
                    {CONDITION_CHOICES.map((name) => (
                      <button
                        key={name}
                        type="button"
                        disabled={disabled}
                        aria-pressed={hasCondition(c.conditions, name)}
                        onClick={() =>
                          apply({
                            ...draft,
                            combatants: draft.combatants.map((row) =>
                              row.id === c.id ? { ...row, conditions: toggleCondition(row.conditions, name) } : row,
                            ),
                          })
                        }
                      >
                        {name}
                      </button>
                    ))}
                    {conditionList(c.conditions)
                      .filter((name) => !CONDITION_CHOICES.some((known) => known.toLowerCase() === name.toLowerCase()))
                      .map((name) => (
                        <button
                          key={name}
                          type="button"
                          disabled={disabled}
                          aria-pressed="true"
                          onClick={() =>
                            apply({
                              ...draft,
                              combatants: draft.combatants.map((row) =>
                                row.id === c.id ? { ...row, conditions: toggleCondition(row.conditions, name) } : row,
                              ),
                            })
                          }
                        >
                          {name}
                        </button>
                      ))}
                  </div>
                  </details>
                  <div className="run-lasting" role="group" aria-label="Lasting effects">
                    <button
                      type="button"
                      className="run-lasting-add"
                      disabled={disabled || (c.effects?.length ?? 0) >= 12}
                      onClick={() => openSetup(c.id)}
                    >
                      Add lasting effect
                    </button>
                    {(c.effects ?? []).map((x) => (
                      <div key={x.id} className={`run-effect${x.due ? " is-due" : ""}`}>
                        <span>
                          {effectLabel(x)}
                          {x.due ? " · due this round" : ""}
                        </span>
                        {x.due && (
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => {
                              setRolled({});
                              setPopupFor(c.id);
                            }}
                          >
                            Deal with it
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={disabled}
                          aria-label={`Remove ${x.name}`}
                          onClick={() => apply(removeEffect(draft, c.id, x.id))}
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                  <CombatantReference
                    info={stats(c)}
                    disabled={disabled}
                    onSlot={(level, delta) => {
                      const info = stats(c);
                      const row = info.slots.find((x) => x.level === level);
                      if (!row || (delta > 0 ? row.used >= row.max : row.used <= 0)) return;
                      if (linked.has(c.id)) {
                        onSheetSlot(c.id, level, delta);
                        apply(draft, [], [{ purseId: c.id, level, delta }]);
                      } else
                        apply({
                          ...draft,
                          combatants: draft.combatants.map((other) =>
                            other.id === c.id ? { ...other, slots: changeSlot(info.slots, level, delta) } : other,
                          ),
                        });
                    }}
                    onResource={(name, delta) => {
                      onSheetSlot(c.id, 0, delta, name);
                      apply(draft, [], [{ purseId: c.id, level: 0, delta, resource: name }]);
                    }}
                  />
                  {c.notes.trim() && (
                    <div className="run-actions">
                      <h5>Actions & notes</h5>
                      <p>{c.notes}</p>
                    </div>
                  )}
                  <div className="run-panel-foot">
                    <button type="button" className="run-edit" aria-expanded={editing} onClick={() => setEditing((on) => !on)}>
                      Edit combatant
                    </button>
                    {/* Undo brings a removed combatant back. */}
                    <button
                      type="button"
                      className="run-remove"
                      disabled={disabled}
                      onClick={() => {
                        apply({
                          ...draft,
                          combatants: draft.combatants.filter((row) => row.id !== c.id),
                          activeId: draft.activeId === c.id ? "" : draft.activeId,
                        });
                        setSelected("");
                      }}
                    >
                      Remove combatant
                    </button>
                  </div>
                  {editing && <div className="run-editor">{editor(c)}</div>}
                </section>
              )}
            </div>
          );
        })}
      </div>
      {said && (
        <p className="run-said" role="status">
          {said}
        </p>
      )}
      {setupTarget && countFor && (
        <div className="effect-popup-backdrop effect-count-backdrop">
          <form
            className="effect-popup effect-count"
            role="dialog"
            aria-modal="true"
            aria-label={`Number of ${countFor}`}
            onSubmit={(e) => {
              e.preventDefault();
              setSetupCount(effectDiceCount(countText));
              setSetupDie(countFor);
              setCountFor("");
            }}
          >
            <label>
              Number of {countFor}
              <input autoFocus inputMode="numeric" placeholder="1" value={countText} onChange={(e) => setCountText(e.target.value.replace(/\D/g, "").slice(0, 2))} />
            </label>
            <div className="effect-setup-buttons">
              <button type="submit" className="primary">
                Confirm
              </button>
              <button type="button" aria-label="Cancel" onClick={() => setCountFor("")}>
                ✕
              </button>
            </div>
          </form>
        </div>
      )}
      {setupTarget && (
        <div className="effect-popup-backdrop">
          <div className="effect-popup effect-setup" role="dialog" aria-modal="true" aria-label={`Lasting effect on ${setupTarget.name}`}>
            <h4>Lasting effect on {setupTarget.name}</h4>
            <p className="effect-setup-key" aria-hidden="true">
              <span className="is-damage">Damage types</span>
              <span className="is-condition">Conditions</span>
            </p>
            <div className="run-chips is-damage" role="group" aria-label="Damage types">
              {EFFECT_DAMAGE_TYPES.map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={setupDamage.includes(name)}
                  onClick={() => setSetupDamage((was) => (was.includes(name) ? was.filter((n) => n !== name) : [...was, name]))}
                >
                  {name}
                </button>
              ))}
            </div>
            <div className="run-chips is-condition" role="group" aria-label="Conditions">
              {CONDITION_CHOICES.map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={setupConditions.includes(name)}
                  onClick={() => setSetupConditions((was) => (was.includes(name) ? was.filter((n) => n !== name) : [...was, name]))}
                >
                  {name}
                </button>
              ))}
            </div>
            <label className="effect-setup-turns">
              <span>
                Turns: <strong>{setupTurns}</strong>
              </span>
              <input
                type="range"
                min={1}
                max={EFFECT_MAX_TURNS}
                step={1}
                value={setupTurns}
                aria-label="Turns"
                onChange={(e) => setSetupTurns(Number(e.target.value))}
              />
            </label>
            <div className={`run-chips${setupDice ? "" : " is-off"}`} role="group" aria-label="Dice" aria-disabled={!setupDice}>
              {EFFECT_DICE.map((die) => (
                <button
                  key={die}
                  type="button"
                  disabled={!setupDice}
                  aria-pressed={setupDice && setupDie === die}
                  onClick={() => {
                    if (setupDie === die) return setSetupDie("");
                    setCountText("");
                    setCountFor(die);
                  }}
                >
                  {setupDie === die ? `${setupCount}${die}` : die}
                </button>
              ))}
            </div>
            <label className={setupDice ? "" : "is-off"}>
              Modifier
              <input
                disabled={!setupDice}
                inputMode="numeric"
                placeholder="0"
                value={setupModifier}
                onChange={(e) => setSetupModifier(e.target.value.replace(/[^0-9+-]/g, "").replace(/(?!^)[+-]/g, "").slice(0, 4))}
              />
            </label>
            <p className="effect-setup-summary" role="status">
              {setupBuilt
                ? `${setupBuilt.dice ? `${setupBuilt.dice} ` : ""}${setupBuilt.name}, ${setupBuilt.rounds} ${setupBuilt.rounds === 1 ? "turn" : "turns"}`
                : "Pick a damage type, a condition or a die."}
            </p>
            <div className="effect-setup-buttons">
              <button type="button" className="primary" disabled={disabled || !setupBuilt} onClick={confirmSetup}>
                Confirm
              </button>
              <button type="button" aria-label="Cancel" onClick={() => setSetupFor("")}>
                ✕
              </button>
            </div>
          </div>
        </div>
      )}
      {popup && popupDue.length > 0 && (
        <div className="effect-popup-backdrop">
          <div className="effect-popup" role="dialog" aria-modal="true" aria-label={`Lasting effects on ${popup.name}`}>
            <h4>
              {popup.name}: round {draft.round}
            </h4>
            {popupDue.map((x) => {
              const typed = Math.max(0, Math.min(1000000, Math.floor(Number(rolled[x.id]) || 0)));
              const last = x.rounds === 1;
              return (
                <div key={x.id} className="effect-popup-row">
                  <p>
                    <strong>{x.name}</strong>
                    {x.dice ? `: roll ${x.dice}.` : "."}{" "}
                    {x.rounds === undefined ? "It lasts until you remove it." : last ? "This is its last turn." : `${x.rounds} turns left, this one included.`}
                  </p>
                  {x.dice ? (
                    <>
                      <label>
                        Damage rolled
                        <input
                          inputMode="numeric"
                          pattern="[0-9]*"
                          placeholder="0"
                          value={rolled[x.id] ?? ""}
                          onChange={(e) => setRolled((was) => ({ ...was, [x.id]: e.target.value.replace(/\D/g, "").slice(0, 7) }))}
                        />
                      </label>
                      <div className="effect-popup-buttons">
                        <button type="button" className="run-damage" disabled={disabled || !typed} onClick={() => settle(popup, x.id, typed)}>
                          Apply damage
                        </button>
                        <button type="button" disabled={disabled} onClick={() => settle(popup, x.id, 0)}>
                          No damage
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="effect-popup-buttons">
                      <button type="button" className="primary" disabled={disabled} onClick={() => settle(popup, x.id, 0)}>
                        {last ? "It ends" : "Still in effect"}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            <button type="button" className="effect-popup-later" onClick={() => setPopupFor("")}>
              Later
            </button>
          </div>
        </div>
      )}
      <label className="run-skip">
        <input
          type="checkbox"
          checked={skip}
          disabled={disabled}
          onChange={(e) => apply({ ...draft, skipDefeated: e.target.checked })}
        />
        Skip defeated enemies on Next turn
      </label>
      <div className="encounter-turn-bar run-turn-bar" role="group" aria-label="Turn order">
        <button
          type="button"
          disabled={disabled || !draft.combatants.length}
          aria-label="Previous turn"
          onClick={() => turn(retreatTurn(draft, skip))}
        >
          <span aria-hidden="true">◀ Prev</span>
        </button>
        <span className="encounter-turn-round" aria-live="polite">
          Round {draft.round}
          {activeName ? <small>{activeName}</small> : null}
          <small className={`run-save is-${saveState}`}>
            {saveState === "saved" ? "Saved" : saveState === "saving" ? "Saving…" : saveState === "retrying" ? "Not saved, trying again" : "Not saved yet"}
          </small>
        </span>
        <button type="button" disabled={disabled || !history.length} onClick={undo}>
          Undo
        </button>
        <button type="button" disabled={disabled || !draft.combatants.length} onClick={() => turn(advanceTurn(draft, skip))}>
          Next turn <span aria-hidden="true">▶</span>
        </button>
      </div>
    </div>
  );
}
