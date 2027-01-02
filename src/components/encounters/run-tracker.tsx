// The Battle tracker while an encounter is active. One compact row per combatant, all visible at
// once; the DM picks anyone at any time, edits them in the panel that opens (HP, side,
// conditions, lasting effects, every field under "Edit combatant"), and presses Next turn to keep
// track (owner, 2026-12-21: "let's keep it simple and once the initiative is set and deployed,
// the DM should be able to freely select creatures/ players in the list and edit them, then
// advance the turn to keep track"). The creature-by-creature Current turn screen of 2026-12-18
// is retired by that instruction. Pen and paper: nothing here rolls or decides an outcome.
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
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
  comingTurns,
  effectBadge,
  isBloodied,
  orderBlocks,
} from "@/lib/encounters/tracker";
import { CHOOSE_OPERATION, hpEnter, hpEnterFocus, type HpOperation } from "@/lib/encounters/hp-pad";
import { FantasyIcon } from "@/components/fantasy-icon";
import { HpBar } from "@/components/control-panel/readouts";
import { SideSwitch } from "./side-switch";
import { AbilityScores, CombatantReference, CreatureInfo, type SheetSlot, type TurnStats } from "./combatant-reference";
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
  // Nobody is opened when the tracker appears: on a phone the panel would cover the lower screen.
  const [selected, setSelected] = useState(""),
    [amount, setAmount] = useState(""),
    [also, setAlso] = useState<string[]>([]),
    [editing, setEditing] = useState(false),
    [history, setHistory] = useState<Step[]>([]);
  // The Encounters screen as drawn on 2026-12-22: which part of the combatant panel shows, which
  // creatures are opened in place, which groups are unfolded, and the number pad.
  const [part, setPart] = useState<"hp" | "conditions" | "sheet">("hp"),
    [infoOpen, setInfoOpen] = useState<string[]>([]),
    [groupsOpen, setGroupsOpen] = useState<string[]>([]),
    [padFor, setPadFor] = useState(""),
    [padAmount, setPadAmount] = useState(""),
    [padAlso, setPadAlso] = useState<string[]>([]),
    // The operation the pad was opened with ("" from a row's HP: none chosen), and where an
    // Enter with none chosen asked for one: in the pad, or under the panel's HP adjustment box.
    [padMode, setPadMode] = useState<HpOperation | "">(""),
    [askFor, setAskFor] = useState<"" | "pad" | "panel">(""),
    [setupAlso, setSetupAlso] = useState<string[]>([]);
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
    setPart("hp");
    // On a phone the panel comes up from the bottom: bring the row to the top of the list so it
    // stays in view above it.
    if (opening && typeof window !== "undefined" && window.matchMedia?.("(max-width: 1023px)").matches)
      requestAnimationFrame(() => root.current?.querySelector(`[data-combatant="${CSS.escape(id)}"] .run-line`)?.scrollIntoView({ block: "start", behavior: "auto" }));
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
  const openSetup = (id: string, others: string[] = []) => {
    setSetupAlso(others);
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
    // From a group's "Add lasting effect" the same effect goes on each of its members still up.
    apply([setupTarget.id, ...setupAlso].reduce((e, id) => addEffect(e, id, setupBuilt, crypto.randomUUID()), draft));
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
    setAskFor("");
  };
  // The number pad (proposal 2): opened from a row's HP, typed on big keys, then Damage or Heal.
  // Damage or Heal on a creature opens it for that operation, which Enter then follows; a row's
  // HP opens it with none, and Enter asks for one instead of choosing (desktop review C01).
  const openPad = (id: string, others: string[] = [], mode: HpOperation | "" = "") => {
    setPadAmount("");
    setPadAlso(others);
    setPadMode(mode);
    setAskFor("");
    setPadFor(id);
  };
  const padTarget = draft.combatants.find((c) => c.id === padFor) ?? null;
  const padValue = Math.max(0, Math.min(1000000, Math.floor(Number(padAmount) || 0)));
  const padKey = (digit: string) => setPadAmount((was) => (was === "0" ? digit : `${was}${digit}`).slice(0, 7));
  const strike = (sign: 1 | -1) => {
    if (!padTarget || !padValue) return;
    const ids = [padTarget.id, ...padAlso.filter((id) => draft.combatants.some((c) => c.id === id))];
    const sheets = ids.filter((id) => linked.has(id)).map((purseId) => ({ purseId, delta: sign * padValue }));
    for (const s of sheets) onSheetHp(s.purseId, s.delta);
    apply(adjustHp(draft, ids, sign * padValue), sheets);
    setPadFor("");
    setAskFor("");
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
  // One combatant's row. Its HP opens the number pad (proposal 2); the row itself opens the
  // combatant panel (proposal 3); a creature's arrow opens what it can do in place (proposal 7).
  const row = (c: Combatant) => {
    const defeated = c.hp === 0;
    const open = current?.id === c.id;
    const info = linked.has(c.id) ? null : stats(c);
    const hasInfo = !!info && (info.attacks.length > 0 || info.actions.length > 0 || info.features.length > 0 || !!(c.scores ?? info.scores));
    const shown = hasInfo && infoOpen.includes(c.id);
    const third = linked.has(c.id) ? "Character sheet" : "Attacks & features";
    return (
      <div key={c.id} role="listitem" className="run-item" data-combatant={c.id}>
        <div className={`run-line side-${sideOf(c)}${draft.activeId === c.id ? " is-active" : ""}${defeated ? " is-defeated" : ""}${open ? " is-open" : ""}`}>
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
              {(isBloodied(c) || c.conditions || c.effects?.length) && (
                <span className="run-badges">
                  {isBloodied(c) && <span className="run-badge is-damage">Bloodied</span>}
                  {conditionList(c.conditions).map((name) => (
                    <span key={`c-${name}`} className="run-badge run-conditions">
                      {name}
                    </span>
                  ))}
                  {(c.effects ?? []).map((x) => {
                    const badge = effectBadge(x);
                    return (
                      <span key={x.id} className={`run-badge run-effects${badge.damage ? " is-damage" : ""}${x.due ? " is-due" : ""}`}>
                        {x.due ? "Due: " : ""}
                        {badge.text}
                      </span>
                    );
                  })}
                </span>
              )}
            </span>
          </button>
          <button type="button" className="run-hp combat-hp" disabled={disabled} aria-label={`HP of ${c.name}: ${c.hp} of ${c.maxHp}`} onClick={() => openPad(c.id)}>
            {c.hp} / {c.maxHp}
            <small>{defeated ? "Defeated" : `AC ${c.ac}`}</small>
          </button>
          {hasInfo && (
            <button
              type="button"
              className="run-chevron"
              aria-expanded={shown}
              aria-label={`Attacks and features of ${c.name}`}
              onClick={() => setInfoOpen((ids) => (ids.includes(c.id) ? ids.filter((id) => id !== c.id) : [...ids, c.id]))}
            >
              <span aria-hidden="true">{shown ? "▾" : "▸"}</span>
            </button>
          )}
        </div>
        {shown && info && (
          <div className={`run-info side-${sideOf(c)}`} role="group" aria-label={`Attacks and features of ${c.name}`}>
            <CreatureInfo info={info} scores={c.scores ?? info.scores} />
            <div className="run-info-buttons">
              <button type="button" className="run-damage" disabled={disabled} onClick={() => openPad(c.id, [], "damage")}>
                Damage
              </button>
              <button type="button" className="run-heal" disabled={disabled} onClick={() => openPad(c.id, [], "heal")}>
                Heal
              </button>
              <button type="button" disabled={disabled || (c.effects?.length ?? 0) >= 12} onClick={() => openSetup(c.id)}>
                Add lasting effect
              </button>
            </div>
          </div>
        )}
        {open && (
          <section className="run-panel" aria-label={c.name}>
            <span className="run-panel-grip" aria-hidden="true" />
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
              <button type="button" className="run-panel-close" aria-label="Close" onClick={() => select(c.id)}>
                ✕
              </button>
            </div>
            <div className="run-parts" role="tablist" aria-label={`Parts of ${c.name}`}>
              {(
                [
                  ["hp", "HP"],
                  ["conditions", "Conditions"],
                  ["sheet", third],
                ] as const
              ).map(([value, label]) => (
                <button key={value} type="button" role="tab" aria-selected={part === value} onClick={() => setPart(value)}>
                  {label}
                </button>
              ))}
            </div>
            {part === "hp" && (
              <>
                <AbilityScores scores={c.scores ?? stats(c).scores} />
                <div className="run-pad">
                  <label>
                    HP adjustment
                    <input
                      inputMode="numeric"
                      pattern="[0-9]*"
                      placeholder="0"
                      value={amount}
                      disabled={disabled}
                      onChange={(e) => {
                        setAmount(e.target.value.replace(/\D/g, "").slice(0, 7));
                        setAskFor("");
                      }}
                      onKeyDown={(e) => {
                        // This box has no operation of its own: Enter changes nothing and asks
                        // for Damage or Heal, which are the two buttons beside it.
                        if (e.key === "Enter" && hpEnter("", value).kind === "ask") setAskFor("panel");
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
                      <button key={step} type="button" disabled={disabled} onClick={() => setAmount(String(Math.min(1000000, value + step)))}>
                        +{step}
                      </button>
                    ))}
                    <button type="button" disabled={disabled || !amount} onClick={() => setAmount("")}>
                      Clear
                    </button>
                  </div>
                </div>
                {askFor === "panel" && (
                  <p className="run-ask" role="status">
                    {CHOOSE_OPERATION}
                  </p>
                )}
                <SideSwitch name={c.name} value={sideOf(c)} disabled={disabled} onChange={(side) => apply(setSide(draft, c.id, side))} />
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
                            onClick={() => setAlso((ids) => (ids.includes(other.id) ? ids.filter((id) => id !== other.id) : [...ids, other.id]))}
                          >
                            {other.name}
                          </button>
                        ))}
                    </div>
                  </details>
                )}
              </>
            )}
            {part === "conditions" && (
              <>
                <div className="run-chips" role="group" aria-label="Conditions">
                  {[...CONDITION_CHOICES, ...conditionList(c.conditions).filter((name) => !CONDITION_CHOICES.some((known) => known.toLowerCase() === name.toLowerCase()))].map((name) => (
                    <button
                      key={name}
                      type="button"
                      disabled={disabled}
                      aria-pressed={hasCondition(c.conditions, name)}
                      onClick={() =>
                        apply({
                          ...draft,
                          combatants: draft.combatants.map((other) => (other.id === c.id ? { ...other, conditions: toggleCondition(other.conditions, name) } : other)),
                        })
                      }
                    >
                      {name}
                    </button>
                  ))}
                </div>
                <div className="run-lasting" role="group" aria-label="Lasting effects">
                  <button type="button" className="run-lasting-add" disabled={disabled || (c.effects?.length ?? 0) >= 12} onClick={() => openSetup(c.id)}>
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
                      <button type="button" disabled={disabled} aria-label={`Remove ${x.name}`} onClick={() => apply(removeEffect(draft, c.id, x.id))}>
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
            {part === "sheet" && (
              <>
                <CombatantReference
                  bare
                  info={stats(c)}
                  disabled={disabled}
                  onSlot={(level, delta) => {
                    const info = stats(c);
                    const slot = info.slots.find((x) => x.level === level);
                    if (!slot || (delta > 0 ? slot.used >= slot.max : slot.used <= 0)) return;
                    if (linked.has(c.id)) {
                      onSheetSlot(c.id, level, delta);
                      apply(draft, [], [{ purseId: c.id, level, delta }]);
                    } else
                      apply({
                        ...draft,
                        combatants: draft.combatants.map((other) => (other.id === c.id ? { ...other, slots: changeSlot(info.slots, level, delta) } : other)),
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
              </>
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
                    combatants: draft.combatants.filter((other) => other.id !== c.id),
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
  };
  const blocks = orderBlocks(draft.combatants, linked);
  // Proposal 5: a creature at 0 HP that is not in a group drops to "Defeated" at the bottom.
  // The order of turns does not change; party characters at 0 HP stay where they are.
  const isFallen = (b: (typeof blocks)[number]) => b.kind === "one" && b.c.hp === 0 && !linked.has(b.c.id);
  const standing = blocks.filter((b) => !isFallen(b));
  const fallen = blocks.filter(isFallen).map((b) => (b as { c: Combatant }).c);
  const due = draft.combatants.filter((c) => dueEffects(c).length);
  const ahead = comingTurns(draft, skip);
  const shortName = (name: string) => {
    const words = name.trim().split(/\s+/);
    const number = /^#?\d+$/.test(words[words.length - 1]) && words.length > 1 ? ` ${words[words.length - 1]}` : "";
    return `${words[0].slice(0, 9)}${number}`;
  };
  // From the strip: open that combatant where it stands (its group unfolds) and bring it into view.
  const show = (id: string) => {
    if (selected !== id) select(id);
    requestAnimationFrame(() => root.current?.querySelector(`[data-combatant="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "center", behavior: "auto" }));
  };
  return (
    <div className="run-tracker" ref={root}>
      {due.length > 0 && (
        <div className="run-due" role="group" aria-label="Due this round">
          <strong>Due this round: {due.length}</strong>
          <div>
            {due.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setRolled({});
                  setPopupFor(c.id);
                }}
              >
                {c.name}: {dueEffects(c).map((x) => `${x.dice ? `${x.dice} ` : ""}${x.name}`).join(", ")}
              </button>
            ))}
          </div>
        </div>
      )}
      {draft.combatants.length > 1 && (
        <div className="run-turnstrip" role="group" aria-label="Coming turns">
          {ahead.order.map((c, index) => (
            <Fragment key={c.id}>
              {index === ahead.nextRoundAt && index > 0 && (
                <span className="run-turnstrip-round">
                  Round
                  <br />
                  {draft.round + 1}
                </span>
              )}
              <button
                type="button"
                className={`run-turnchip side-${sideOf(c)}${c.id === draft.activeId ? " is-now" : ""}${c.hp === 0 ? " is-defeated" : ""}`}
                aria-label={`${c.name}${c.id === draft.activeId ? ", current turn" : ""}`}
                onClick={() => show(c.id)}
              >
                <span>
                  <span className="combat-side" aria-hidden="true">
                    {SIDE_MARK[sideOf(c)]}
                  </span>{" "}
                  {shortName(c.name)}
                </span>
                <HpBar hp={c.hp} max={c.maxHp} />
                {c.id === draft.activeId && <small>Current turn</small>}
              </button>
            </Fragment>
          ))}
        </div>
      )}
      <div className="run-order" role="list" aria-label="Turn order">
        {standing.map((block) => {
          if (block.kind === "one") return row(block.c);
          const up = block.members.filter((m) => m.hp > 0);
          const expanded = groupsOpen.includes(block.key) || block.members.some((m) => m.id === selected);
          const lead = block.members[0];
          const active = block.members.some((m) => m.id === draft.activeId);
          return (
            <div key={`group-${block.key}`} role="listitem" className="run-item run-group">
              <div className={`run-line side-${sideOf(lead)}${active ? " is-active" : ""}${up.length ? "" : " is-defeated"}`}>
                <button
                  type="button"
                  className="run-row run-group-head"
                  aria-expanded={expanded}
                  aria-label={`${block.name}, ${block.members.length} of them, ${up.length} up`}
                  onClick={() => {
                    if (expanded && block.members.some((m) => m.id === selected)) setSelected("");
                    setGroupsOpen((keys) => (expanded ? keys.filter((k) => k !== block.key) : [...keys, block.key]));
                  }}
                >
                  <span className="combat-side" role="img" aria-label={SIDE_LABEL[sideOf(lead)]}>
                    {SIDE_MARK[sideOf(lead)]}
                  </span>
                  <span className="initiative-number">{lead.initiative ?? "—"}</span>
                  <span className="run-name">
                    <strong>
                      {block.name} <span className="run-count">×{block.members.length}</span>
                    </strong>
                    <span className="run-pips" aria-hidden="true">
                      {block.members.map((m) => (
                        <HpBar key={m.id} hp={m.hp} max={m.maxHp} />
                      ))}
                    </span>
                  </span>
                  <span className="combat-hp">
                    {up.length} of {block.members.length} up
                    <small>{block.members.every((m) => m.ac === lead.ac) ? `AC ${lead.ac}` : ""}</small>
                  </span>
                </button>
              </div>
              {expanded && (
                <div className="run-group-body" role="list" aria-label={block.name}>
                  {block.members.map((m) => row(m))}
                  <div className="run-group-foot">
                    <button type="button" disabled={disabled || !up.length} onClick={() => openPad(up[0].id, up.slice(1).map((m) => m.id))}>
                      Apply to all {up.length}
                    </button>
                    <button type="button" disabled={disabled || !up.length} onClick={() => openSetup(up[0].id, up.slice(1).map((m) => m.id))}>
                      Add lasting effect
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {fallen.length > 0 && (
          <div role="listitem" className="run-item run-fallen">
            <h4 className="run-fallen-head">Defeated</h4>
            <div role="list" aria-label="Defeated" className="run-group-body">
              {fallen.map((c) => row(c))}
            </div>
          </div>
        )}
      </div>
      {said && (
        <p className="run-said" role="status">
          {said}
        </p>
      )}
      {padTarget && (
        <div className="effect-popup-backdrop hp-pad-backdrop">
          <div
            className="effect-popup hp-pad"
            role="dialog"
            aria-modal="true"
            aria-label={`HP of ${padTarget.name}`}
            tabIndex={-1}
            ref={(el) => el?.focus()}
            onKeyDown={(e) => {
              if (/^\d$/.test(e.key)) padKey(e.key);
              else if (e.key === "Backspace") setPadAmount((was) => was.slice(0, -1));
              else if (e.key === "Escape") setPadFor("");
              else if (e.key === "Enter") {
                // Enter follows the operation the pad was opened with. A focused Damage, Heal
                // or other button acts for itself, so nothing is applied a second time here.
                const enter = hpEnter(padMode, padValue, hpEnterFocus(e.target as HTMLElement));
                if (enter.kind === "button") return;
                e.preventDefault(); // a focused number key does not type its digit again
                if (enter.kind === "apply") strike(enter.sign);
                else if (enter.kind === "ask") setAskFor("pad");
              }
            }}
          >
            <div className="hp-pad-head">
              <h4>
                {padTarget.name}
                <small>
                  {padTarget.hp} / {padTarget.maxHp} HP · AC {padTarget.ac}
                </small>
              </h4>
              <button type="button" aria-label="Cancel" onClick={() => setPadFor("")}>
                ✕
              </button>
            </div>
            <p className="hp-pad-amount" data-pad-mode={padMode || "none"}>
              <span>{padMode === "heal" ? "Heal" : padMode === "damage" ? "Damage" : "HP adjustment"}</span>
              <output aria-label="HP adjustment">{padAmount || "0"}</output>
            </p>
            <div className="hp-pad-keys" role="group" aria-label="Number keys">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((key) => (
                <button key={key} type="button" data-pad-digit="" onClick={() => padKey(key)}>
                  {key}
                </button>
              ))}
              <button type="button" disabled={!padAmount} onClick={() => setPadAmount("")}>
                Clear
              </button>
              <button type="button" data-pad-digit="" onClick={() => padKey("0")}>
                0
              </button>
              <button type="button" aria-label="Delete the last digit" disabled={!padAmount} onClick={() => setPadAmount((was) => was.slice(0, -1))}>
                ⌫
              </button>
            </div>
            {draft.combatants.length > 1 && (
              <div className="hp-pad-also">
                <span>Apply to others too{padAlso.length ? ` (${padAlso.length})` : ""}</span>
                <div className="run-chips" role="group" aria-label="Apply to others too">
                  {draft.combatants
                    .filter((other) => other.id !== padTarget.id)
                    .map((other) => (
                      <button
                        key={other.id}
                        type="button"
                        aria-pressed={padAlso.includes(other.id)}
                        onClick={() => setPadAlso((ids) => (ids.includes(other.id) ? ids.filter((id) => id !== other.id) : [...ids, other.id]))}
                      >
                        {other.name}
                      </button>
                    ))}
                </div>
              </div>
            )}
            {askFor === "pad" && (
              <p className="hp-pad-ask" role="status">
                {CHOOSE_OPERATION}
              </p>
            )}
            <div className="hp-pad-buttons">
              <button type="button" className={`run-damage${padMode === "damage" ? " is-chosen" : ""}`} disabled={disabled || !padValue} onClick={() => strike(-1)}>
                Damage
              </button>
              <button type="button" className={`run-heal${padMode === "heal" ? " is-chosen" : ""}`} disabled={disabled || !padValue} onClick={() => strike(1)}>
                Heal
              </button>
            </div>
          </div>
        </div>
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
            <h4>
              Lasting effect on {setupTarget.name}
              {setupAlso.length ? ` and ${setupAlso.length} more` : ""}
            </h4>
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
      {activeName ? (
        <p className="text-sm text-muted">
          Round {draft.round} · {activeName} is acting. Choose Next turn when they finish.
        </p>
      ) : null}
    </div>
  );
}
