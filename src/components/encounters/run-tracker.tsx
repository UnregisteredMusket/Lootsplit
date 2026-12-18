// The Battle tracker while an encounter is active (owner, 2026-12-18: "difficult to use on the
// fly vs paper"). One compact row per combatant, all visible at once; tapping a row opens its
// panel (damage pad, conditions, actions) right under it on a phone and beside the order on a
// computer. The full set of fields is one tap away under "Edit combatant". Nothing here decides
// a game outcome: the DM sets every value.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { z } from "zod";
import type { combatantSchema, encounterSchema } from "@/lib/encounters/model.mjs";
import {
  adjustHp,
  advanceTurn,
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
import { TurnScreen, type SheetSlot, type TurnStats } from "./turn-screen";

type Combatant = z.infer<typeof combatantSchema>;
type Encounter = z.infer<typeof encounterSchema>;
/** One step back: the tracker as it was, and any character-sheet HP that changed with it. */
const RUN_VIEW_KEY = "lootsplit.encounter.run-view";
type Step = { draft: Encounter; sheets: { purseId: string; delta: number }[]; slots: SheetSlot[] };

export function RunTracker({
  draft,
  change,
  disabled,
  linked,
  onSheetHp,
  editor,
  onSheetSlot,
  virtual,
  stats,
  wide,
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
  /** Virtual Mode: the current turn screen rolls attacks itself. */
  virtual: boolean;
  /** Scores, speed, attacks and items for the current turn screen. */
  stats: (c: Combatant) => TurnStats;
  /** A computer opens on the turn order (its two columns); a phone on the current turn. */
  wide: boolean;
}) {
  const [selected, setSelected] = useState(draft.activeId),
    [amount, setAmount] = useState(""),
    [also, setAlso] = useState<string[]>([]),
    [editing, setEditing] = useState(false),
    [history, setHistory] = useState<Step[]>([]);
  // Both views, with a switch (owner, 2026-12-18). The choice is remembered on this device.
  const [view, setView] = useState<"turn" | "order">(() => {
    try {
      const saved = localStorage.getItem(RUN_VIEW_KEY);
      if (saved === "turn" || saved === "order") return saved;
    } catch {
      // Storage is unavailable: use the default below.
    }
    return wide ? "order" : "turn";
  });
  const show = (next: "turn" | "order") => {
    setView(next);
    try {
      localStorage.setItem(RUN_VIEW_KEY, next);
    } catch {
      // Not remembered; the switch still works for this visit.
    }
  };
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
    show("order");
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = draft.combatants.find((c) => c.id === selected) ?? null;
  const skip = draft.skipDefeated === true;
  const select = (id: string) => {
    setSelected((was) => (was === id ? "" : id));
    setAmount("");
    setAlso([]);
    setEditing(false);
  };
  const apply = (next: Encounter, sheets: Step["sheets"] = [], slots: SheetSlot[] = []) => {
    if (next === draft && !sheets.length && !slots.length) return;
    setHistory((steps) => [...steps.slice(-29), { draft, sheets, slots }]);
    change(next);
  };
  const turn = (moved: Encounter) => {
    // What the last creature used belongs to its turn only.
    const next = moved === draft ? moved : { ...moved, turn: undefined };
    apply(next);
    setSelected(next.activeId);
    setAmount("");
    setAlso([]);
    setEditing(false);
  };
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
      <div className="run-view" role="tablist" aria-label="Battle tracker view">
        <button type="button" role="tab" aria-selected={view === "turn"} onClick={() => show("turn")}>
          Current turn
        </button>
        <button type="button" role="tab" aria-selected={view === "order"} onClick={() => show("order")}>
          Turn order
        </button>
      </div>
      {view === "turn" && (
        <TurnScreen
          draft={draft}
          apply={apply}
          disabled={disabled}
          linked={linked}
          onSheetHp={onSheetHp}
          onSheetSlot={onSheetSlot}
          virtual={virtual}
          wide={wide}
          stats={stats}
        />
      )}
      {view === "order" && (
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
        </span>
        <button type="button" disabled={disabled || !history.length} onClick={undo}>
          Undo
        </button>
        <button type="button" disabled={disabled || !draft.combatants.length} onClick={() => turn(advanceTurn(draft, skip))}>
          {view === "turn" ? "End turn" : "Next turn"} <span aria-hidden="true">▶</span>
        </button>
      </div>
    </div>
  );
}
