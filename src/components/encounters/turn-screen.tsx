// The current turn screen (owner's design document, 2026-12-18). Top: the opponents of the
// creature whose turn it is, as tiles with HP bars; tap one as the target. Bottom: the current
// turn display with the creature's name, portrait, health bar, AC, initiative, ability scores,
// Actions / Items / Movement and the action points display. An attack, then an enemy: in Virtual
// Mode Lootsplitter rolls to hit and for damage; in Pen & Paper mode the DM types the damage.
// It only counts and notes: the DM can mark any point, type any number and undo any step.
import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import type { combatantSchema, encounterSchema } from "@/lib/encounters/model.mjs";
import { adjustHp, setSide, SIDE_LABEL, sideOf } from "@/lib/encounters/tracker";
import { SideSwitch } from "./side-switch";
import {
  attackPenalty,
  changeSlot,
  EMPTY_TURN,
  resolveAttack,
  spend,
  togglePoint,
  TURN_RULES,
  TURN_RULES_LABEL,
  turnPoints,
  type SheetDetails,
  type SpellSlot,
  type TurnAttack,
  type TurnRules,
  type TurnUse,
} from "@/lib/encounters/turn";
import { FantasyIcon } from "@/components/fantasy-icon";
import { HpBar } from "@/components/control-panel/readouts";

type Combatant = z.infer<typeof combatantSchema>;
type Encounter = z.infer<typeof encounterSchema>;
export const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"] as const;
/** What the screen shows of one combatant beyond the tracker's own fields. */
export type TurnStats = {
  scores: Record<string, number> | null;
  speed: string;
  attacks: TurnAttack[];
  /** A party character's items; null for anyone else. */
  items: { name: string; quantity: number }[] | null;
  /** Spell slots: a party character's are the sheet's, anyone else's the tracker's own. */
  slots: SpellSlot[];
  /** A party character's sheet: who they are, saves, spells, resources and features. */
  sheet: SheetDetails | null;
};
/** A spell slot used (+1) or given back (-1) on a party character's sheet. */
export type SheetSlot = {
  purseId: string;
  level: number;
  delta: 1 | -1;
  /** Set for one of the sheet's resources (Ki, Rage…) instead of a spell slot. */
  resource?: string;
};

/** Spell slots by level: used ●, not used ○. */
export function SlotPips({ slot }: { slot: SpellSlot }) {
  const left = Math.max(0, slot.max - slot.used);
  return (
    <span className="turn-slot-pips" role="img" aria-label={`Level ${slot.level}: ${left} of ${slot.max} left`}>
      {"●".repeat(Math.min(slot.used, slot.max))}
      {"○".repeat(left)}
    </span>
  );
}
const signed = (n: number) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);
const modifier = (score: number) => Math.floor((score - 10) / 2);
const damageText = (a: TurnAttack) => a.damage.map((d) => `${d.dice}${d.type ? ` ${d.type}` : ""}`).join(" plus ");
const die = (sides: number) => {
  const limit = Math.floor(4294967296 / sides) * sides;
  let value: number;
  do value = crypto.getRandomValues(new Uint32Array(1))[0];
  while (value >= limit);
  return (value % sides) + 1;
};

/** The action points display: not used ○, used ●. The DM's are buttons; a player's are not. */
export function ActionPoints({
  rules,
  spent,
  onToggle,
  disabled,
}: {
  rules: TurnRules;
  spent: readonly string[];
  onToggle?: (id: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="turn-points" role="group" aria-label="Action points">
      {turnPoints(rules).map((p) => {
        const used = spent.includes(p.id);
        const label = `${p.label}: ${used ? "used" : "not used"}`;
        const body = (
          <>
            <span aria-hidden="true" className="turn-pip">
              {used ? "●" : "○"}
            </span>
            <small>{p.label}</small>
          </>
        );
        return onToggle ? (
          <button key={p.id} type="button" aria-pressed={used} aria-label={label} disabled={disabled} onClick={() => onToggle(p.id)}>
            {body}
          </button>
        ) : (
          <span key={p.id} role="img" aria-label={label} className="turn-point">
            {body}
          </span>
        );
      })}
    </div>
  );
}

/** STR to CHA as "8 (−1)", or a dash where the scores are not known. */
export function AbilityRow({ scores }: { scores: Record<string, number> | null }) {
  return (
    <dl className="turn-abilities" aria-label="Ability scores">
      {ABILITIES.map((key) => (
        <div key={key}>
          <dt>{key.toUpperCase()}</dt>
          <dd>{scores && Number.isFinite(scores[key]) ? `${scores[key]} (${signed(modifier(scores[key]))})` : "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function TurnScreen({
  draft,
  apply,
  disabled,
  linked,
  onSheetHp,
  onSheetSlot,
  virtual,
  stats,
  wide,
}: {
  draft: Encounter;
  /** Records one step (with any character-sheet HP that changed), so Undo can take it back. */
  apply: (next: Encounter, sheets?: { purseId: string; delta: number }[], slots?: SheetSlot[]) => void;
  /** Uses or gives back one spell slot on a party character's sheet. */
  onSheetSlot: (purseId: string, level: number, delta: 1 | -1, resource?: string) => void;
  disabled: boolean;
  linked: ReadonlySet<string>;
  onSheetHp: (purseId: string, delta: number) => void;
  /** Virtual Mode: Lootsplitter rolls. Otherwise the DM types what the table rolled. */
  virtual: boolean;
  stats: (c: Combatant) => TurnStats;
  /** A computer: the wide arrangement. */
  wide: boolean;
}) {
  const active = draft.combatants.find((c) => c.id === draft.activeId) ?? null;
  const [target, setTarget] = useState(""),
    [armed, setArmed] = useState(-1),
    [panel, setPanel] = useState<"" | "actions" | "items">(""),
    [amount, setAmount] = useState(""),
    [log, setLog] = useState<string[]>([]);
  const pad = useRef<HTMLInputElement>(null);
  // A new turn starts clean: no target, no chosen attack, nothing in this turn's list.
  useEffect(() => {
    setTarget("");
    setArmed(-1);
    setPanel("");
    setAmount("");
    setLog([]);
  }, [draft.activeId]);
  const rules: TurnRules = draft.turnRules ?? "5e";
  const rulesPicker = (
    <label className="turn-rules">
      Rules
      <select
        value={rules}
        disabled={disabled}
        onChange={(e) => apply({ ...draft, turnRules: e.target.value as TurnRules, turn: undefined })}
      >
        {TURN_RULES.map((r) => (
          <option key={r} value={r}>
            {TURN_RULES_LABEL[r]}
          </option>
        ))}
      </select>
    </label>
  );
  if (!active)
    return (
      <div className="turn-screen">
        <p className="turn-empty">No combatant has the turn yet. End turn gives it to the first in the turn order.</p>
        {rulesPicker}
      </div>
    );
  const state = draft.turn ?? EMPTY_TURN;
  const info = stats(active);
  const opponents = draft.combatants.filter((c) => sideOf(c) !== sideOf(active));
  const aimed = draft.combatants.find((c) => c.id === target) ?? null;
  const subject = aimed ?? active;
  const note = (line: string) => setLog((lines) => [...lines.slice(-7), line]);
  const use = (kind: TurnUse, line: string) => {
    const used = spend(rules, state, kind);
    apply({ ...draft, turn: used.state });
    note([line, used.note].filter(Boolean).join(" "));
  };
  const strike = (attack: TurnAttack, foe: Combatant) => {
    const penalty = attackPenalty(rules, state.attacks, active.extraAttacks ?? 0);
    const used = spend(rules, state, "attack");
    const counted = { ...draft, turn: used.state };
    setArmed(-1);
    setTarget(foe.id);
    const bonus = attack.toHit === null ? "" : ` ${signed(attack.toHit)}${penalty ? ` ${signed(penalty)}` : ""}`;
    if (!virtual || attack.toHit === null) {
      // Pen & Paper mode: the table rolls; the DM types the damage into the pad below.
      apply(counted);
      note(
        [
          `${attack.name} against ${foe.name} (AC ${foe.ac}):${bonus ? `${bonus} to hit` : ""}${attack.damage.length ? `${bonus ? "," : ""} ${damageText(attack)} damage` : ""}.`,
          "Enter the damage.",
          used.note,
        ]
          .filter(Boolean)
          .join(" "),
      );
      pad.current?.focus();
      return;
    }
    const result = resolveAttack(rules, attack, penalty, foe.ac, die);
    const sheets = result.damage && linked.has(foe.id) ? [{ purseId: foe.id, delta: -result.damage }] : [];
    for (const s of sheets) onSheetHp(s.purseId, s.delta);
    apply(result.damage ? adjustHp(counted, [foe.id], -result.damage) : counted, sheets);
    const outcome = result.outcome === "critical" ? "Critical hit." : result.outcome === "hit" ? "Hit." : "Miss.";
    const dealt =
      result.outcome === "miss"
        ? ""
        : attack.damage.length
          ? `${result.damage} damage${result.parts.length > 1 ? ` (${result.parts.map((p) => `${p.amount} ${p.type}`.trim()).join(", ")})` : result.parts[0]?.type ? ` (${result.parts[0].type})` : ""}.`
          : "Enter the damage.";
    note(
      [`${attack.name} against ${foe.name}: ${result.d20}${bonus} = ${result.total} against AC ${foe.ac}.`, outcome, dealt, used.note]
        .filter(Boolean)
        .join(" "),
    );
    if (result.outcome !== "miss" && !attack.damage.length) pad.current?.focus();
  };
  // A slot used counts an action point; a slot given back changes the slots only.
  const slot = (level: number, delta: 1 | -1) => {
    const row = info.slots.find((s) => s.level === level);
    if (!row) return;
    if (delta > 0 && row.used >= row.max) return note(`No level ${level} slots are left.`);
    if (delta < 0 && row.used <= 0) return;
    const used = delta > 0 ? spend(rules, state, "action") : { state, note: "" };
    const counted = { ...draft, turn: used.state };
    if (linked.has(active.id)) {
      onSheetSlot(active.id, level, delta);
      apply(counted, [], [{ purseId: active.id, level, delta }]);
    } else
      apply({
        ...counted,
        combatants: counted.combatants.map((c) => (c.id === active.id ? { ...c, slots: changeSlot(info.slots, level, delta) } : c)),
      });
    note([delta > 0 ? `Level ${level} spell slot used.` : `Level ${level} spell slot given back.`, used.note].filter(Boolean).join(" "));
  };
  // A spell from the sheet: a cantrip counts an action point; a levelled spell also uses one
  // slot of its level. In Virtual Mode its formula is rolled into the HP pad for the DM to apply.
  const cast = (spell: SheetDetails["spells"][number]) => {
    const row = info.slots.find((s) => s.level === spell.level);
    if (spell.level > 0 && (!row || row.used >= row.max))
      return note(`No level ${spell.level} slots are left for ${spell.name}. A higher slot can be used under Spell slots.`);
    const used = spend(rules, state, "action");
    const counted = { ...draft, turn: used.state };
    if (spell.level > 0) {
      onSheetSlot(active.id, spell.level, 1);
      apply(counted, [], [{ purseId: active.id, level: spell.level, delta: 1 }]);
    } else apply(counted);
    const formula = spell.formula.replace(/\s/g, "");
    const dice = /^(\d{1,2})?d(\d{1,4})([+-]\d{1,4})?$/i.exec(formula);
    let rolled = formula ? `${spell.formula}.` : "";
    if (virtual && dice) {
      let total = Number(dice[3] || 0);
      for (let i = 0; i < Math.min(40, Number(dice[1] || 1)); i++) total += die(Number(dice[2]));
      total = Math.max(0, total);
      setAmount(String(total));
      rolled = `Rolled ${spell.formula}: ${total}. It is in the HP adjustment; choose who it is for.`;
    }
    const sheet = info.sheet;
    note(
      [
        `${spell.name} cast${spell.level > 0 ? ` with a level ${spell.level} slot` : ""}.`,
        sheet && sheet.spellAttack !== null ? `Spell attack ${signed(sheet.spellAttack)}, save DC ${sheet.spellDc}.` : "",
        rolled,
        used.note,
      ]
        .filter(Boolean)
        .join(" "),
    );
  };
  // One of the sheet's resources used (counts an action point) or given back.
  const resource = (name: string, delta: 1 | -1) => {
    const row = info.sheet?.resources.find((r) => r.name === name);
    if (!row || (delta > 0 ? row.current <= 0 : row.current >= row.max)) return;
    const used = delta > 0 ? spend(rules, state, "action") : { state, note: "" };
    onSheetSlot(active.id, 0, delta, name);
    apply({ ...draft, turn: used.state }, [], [{ purseId: active.id, level: 0, delta, resource: name }]);
    note([`${name} ${delta > 0 ? "used" : "given back"}.`, used.note].filter(Boolean).join(" "));
  };
  const value = Math.max(0, Math.min(1000000, Math.floor(Number(amount) || 0)));
  const hit = (sign: 1 | -1) => {
    if (!value) return;
    const sheets = linked.has(subject.id) ? [{ purseId: subject.id, delta: sign * value }] : [];
    for (const s of sheets) onSheetHp(s.purseId, s.delta);
    apply(adjustHp(draft, [subject.id], sign * value), sheets);
    note(`${subject.name}: ${value} ${sign < 0 ? "damage" : "healed"}.`);
    setAmount("");
  };
  const nextPenalty = attackPenalty(rules, state.attacks, active.extraAttacks ?? 0);
  const chosen = armed >= 0 ? info.attacks[armed] : null;
  const targetsEl = (
      <section className="turn-targets" aria-label={sideOf(active) === "ally" ? "Enemies" : sideOf(active) === "enemy" ? "Allies" : "Others"}>
        {chosen && <p className="turn-hint" role="status">{chosen.name}: choose a target.</p>}
        {opponents.length === 0 && <p className="turn-empty">Nobody on the other side.</p>}
        <div className="turn-tiles">
          {opponents.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`turn-tile side-${sideOf(c)}${c.hp === 0 ? " is-defeated" : ""}${chosen ? " is-aimable" : ""}`}
              aria-pressed={target === c.id}
              disabled={disabled && !!chosen}
              onClick={() => {
                if (chosen) strike(chosen, c);
                else setTarget((was) => (was === c.id ? "" : c.id));
              }}
            >
              <strong>{c.name}</strong>
              <HpBar hp={c.hp} max={c.maxHp} />
              <small>
                {c.hp} / {c.maxHp} · {c.hp === 0 ? "Defeated" : `AC ${c.ac}`}
              </small>
              {c.conditions && <small className="run-conditions">{c.conditions}</small>}
            </button>
          ))}
        </div>
      </section>
  );
  const headEl = (
    <>
        <div className="turn-head">
          <span className="combat-portrait turn-portrait">
            <FantasyIcon entry={{ ...active, kind: "creatures" }} size={56} />
          </span>
          <div className="turn-name">
            <h4>{active.name}</h4>
            {info.sheet?.summary && <small className="turn-summary">{info.sheet.summary}</small>}
            <HpBar hp={active.hp} max={active.maxHp} />
            <small>
              {active.hp} / {active.maxHp} HP
              {info.sheet && info.sheet.tempHp > 0 ? ` · ${info.sheet.tempHp} temporary` : ""}
              {linked.has(active.id) ? " · character sheet" : ""}
            </small>
          </div>
          <dl className="turn-facts">
            <div>
              <dt>AC</dt>
              <dd>{active.ac}</dd>
            </div>
            <div>
              <dt>Initiative</dt>
              <dd>{active.initiative ?? "—"}</dd>
            </div>
          </dl>
        </div>
        {active.conditions && <p className="run-conditions">{active.conditions}</p>}
        <AbilityRow scores={info.scores} />
        {info.sheet && (
          <dl className="turn-sheet" aria-label="From the character sheet">
            <div>
              <dt>Saving throws</dt>
              <dd>
                {info.sheet.saves.map((save) => (
                  <span key={save.key} className={save.trained ? "is-trained" : undefined}>
                    {save.key.toUpperCase()} {signed(save.bonus)}
                  </span>
                ))}
              </dd>
            </div>
            <div>
              <dt>Proficiency</dt>
              <dd>{signed(info.sheet.proficiency)}</dd>
            </div>
            <div>
              <dt>Passive Perception</dt>
              <dd>{info.sheet.passivePerception}</dd>
            </div>
            {info.speed && (
              <div>
                <dt>Speed</dt>
                <dd>{info.speed}</dd>
              </div>
            )}
            {info.sheet.spellAttack !== null && (
              <div>
                <dt>Spell attack</dt>
                <dd>
                  {signed(info.sheet.spellAttack)} · save DC {info.sheet.spellDc}
                </dd>
              </div>
            )}
            {info.sheet.inspiration && (
              <div>
                <dt>Inspiration</dt>
                <dd>Yes</dd>
              </div>
            )}
          </dl>
        )}
    </>
  );
  const actionsEl = (
          <div className="turn-panel" role="group" aria-label="Actions">
            {wide && <h5>Actions</h5>}
            {info.attacks.length > 0 && (
              <>
                <h5>
                  Attacks
                  {rules !== "5e" && <small> · next attack {signed(nextPenalty)}</small>}
                </h5>
                <div className="turn-attacks">
                  {info.attacks.map((a, index) => (
                    <button
                      key={`${a.name}-${index}`}
                      type="button"
                      disabled={disabled}
                      aria-pressed={armed === index}
                      onClick={() => {
                        if (armed === index) setArmed(-1);
                        else if (aimed && sideOf(aimed) !== sideOf(active)) strike(a, aimed);
                        else setArmed(index);
                      }}
                    >
                      <strong>{a.name}</strong>
                      <small>
                        {a.toHit === null ? "" : `${signed(a.toHit + nextPenalty)} to hit`}
                        {a.toHit !== null && a.damage.length ? " · " : ""}
                        {damageText(a)}
                      </small>
                      {info.sheet?.attackNotes[a.name] && <small className="turn-attack-notes">{info.sheet.attackNotes[a.name]}</small>}
                    </button>
                  ))}
                </div>
              </>
            )}
            {rules === "custom" && (
              <label className="turn-extra">
                Extra attack features
                <select
                  value={active.extraAttacks ?? 0}
                  disabled={disabled}
                  onChange={(e) =>
                    apply({
                      ...draft,
                      combatants: draft.combatants.map((c) =>
                        c.id === active.id ? { ...c, extraAttacks: Number(e.target.value) || undefined } : c,
                      ),
                    })
                  }
                >
                  {[0, 1, 2].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {info.sheet && info.sheet.spells.length > 0 && (
              <div className="turn-spells" role="group" aria-label="Spells">
                <h5>
                  Spells
                  {info.sheet.spellAttack !== null && (
                    <small>
                      {" "}
                      · spell attack {signed(info.sheet.spellAttack)} · save DC {info.sheet.spellDc}
                    </small>
                  )}
                </h5>
                {info.sheet.spells.map((spell, index) => (
                  <div key={`${spell.name}-${index}`} className="turn-spell">
                    <details>
                      <summary>
                        <strong>{spell.name}</strong>
                        <small>
                          {spell.level === 0 ? "Cantrip" : `Level ${spell.level}`}
                          {spell.formula ? ` · ${spell.formula}` : ""}
                          {spell.level > 0 && !spell.prepared ? " · not prepared" : ""}
                        </small>
                      </summary>
                      <p>{spell.description || "The sheet has no description for this spell."}</p>
                    </details>
                    <button type="button" disabled={disabled} aria-label={`Cast ${spell.name}`} onClick={() => cast(spell)}>
                      Cast
                    </button>
                  </div>
                ))}
              </div>
            )}
            {info.slots.length > 0 && (
              <div className="turn-slots" role="group" aria-label="Spell slots">
                <h5>
                  Spell slots{linked.has(active.id) ? <small> · character sheet</small> : null}
                </h5>
                {info.slots.map((s) => (
                  <div key={s.level} className="turn-slot">
                    <span>
                      Level {s.level} <SlotPips slot={s} />
                    </span>
                    <button
                      type="button"
                      disabled={disabled || s.used >= s.max}
                      aria-label={`Use a level ${s.level} slot`}
                      onClick={() => slot(s.level, 1)}
                    >
                      Use
                    </button>
                    <button
                      type="button"
                      disabled={disabled || s.used <= 0}
                      aria-label={`Give back a level ${s.level} slot`}
                      onClick={() => slot(s.level, -1)}
                    >
                      Give back
                    </button>
                  </div>
                ))}
              </div>
            )}
            {info.sheet && info.sheet.resources.length > 0 && (
              <div className="turn-slots" role="group" aria-label="Resources">
                <h5>
                  Resources<small> · character sheet</small>
                </h5>
                {info.sheet.resources.map((r) => (
                  <div key={r.name} className="turn-slot">
                    <span>
                      {r.name}{" "}
                      <span className="turn-resource-count">
                        {r.current} / {r.max}
                      </span>
                    </span>
                    <button type="button" disabled={disabled || r.current <= 0} aria-label={`Use ${r.name}`} onClick={() => resource(r.name, 1)}>
                      Use
                    </button>
                    <button
                      type="button"
                      disabled={disabled || r.current >= r.max}
                      aria-label={`Give back ${r.name}`}
                      onClick={() => resource(r.name, -1)}
                    >
                      Give back
                    </button>
                  </div>
                ))}
              </div>
            )}
            {info.sheet?.features.trim() && (
              <details className="turn-features">
                <summary>Features</summary>
                <p>{info.sheet.features}</p>
              </details>
            )}
            <button type="button" className="turn-use" disabled={disabled} onClick={() => use("action", "Action used.")}>
              Use an action
            </button>
            {info.attacks.length === 0 && (
              <button type="button" className="turn-use" disabled={disabled} onClick={() => use("attack", "Attack.")}>
                Record an attack
              </button>
            )}
            {active.notes.trim() && (
              <div className="run-actions">
                <h5>Actions & notes</h5>
                <p>{active.notes}</p>
              </div>
            )}
          </div>
  );
  const itemsEl = (
          <div className="turn-panel" role="group" aria-label="Items">
            {wide && <h5>Items</h5>}
            {info.items && info.items.length > 0 ? (
              <ul className="turn-items">
                {info.items.map((item, index) => (
                  <li key={`${item.name}-${index}`}>
                    {item.name}
                    {item.quantity > 1 ? ` × ${item.quantity}` : ""}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="turn-empty">{info.items ? "This character carries no items." : "Items are listed for party characters."}</p>
            )}
            <button type="button" className="turn-use" disabled={disabled} onClick={() => use("item", "Item used.")}>
              Use an item
            </button>
          </div>
  );
  const pointsEl = (
    <>
        <ActionPoints
          rules={rules}
          spent={state.spent}
          disabled={disabled}
          onToggle={(id) => apply({ ...draft, turn: togglePoint(state, id) })}
        />
        {rules !== "5e" && state.attacks > 0 && (
          <p className="turn-count">
            Attacks this turn: {state.attacks}
          </p>
        )}
    </>
  );
  const padEl = (
    <>
        <SideSwitch
          name={subject.name}
          value={sideOf(subject)}
          disabled={disabled}
          onChange={(side) => {
            apply(setSide(draft, subject.id, side));
            note(`${subject.name}: ${SIDE_LABEL[side]}.`);
          }}
        />
        <div className="run-pad turn-pad">
          <label>
            HP adjustment for {subject.name}
            <input
              ref={pad}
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
        </div>
        {log.length > 0 && (
          <ol className="turn-log" aria-label="This turn" aria-live="polite">
            {log.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ol>
        )}
    </>
  );
  const moveEl = (
    <button type="button" disabled={disabled} onClick={() => use("move", `Movement${info.speed ? ` (${info.speed})` : ""}.`)}>
      Movement
    </button>
  );
  const sideClass = `turn-display side-${sideOf(active)}`;
  // A computer has the room (owner, 2026-12-18: "create a version of this for desktop to better
  // utilize the format"): the turn order stays in sight beside the current turn, Actions and Items
  // are open at once, and a tap on anyone in the order aims the HP pad at them.
  if (wide)
    return (
      <div className="turn-screen is-wide">
        <div className="turn-column">
          {targetsEl}
          <div className="turn-rail" role="group" aria-label="Turn order">
            <h5>Turn order · Round {draft.round}</h5>
            {draft.combatants.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`turn-rail-row side-${sideOf(c)}${c.id === active.id ? " is-active" : ""}${c.hp === 0 ? " is-defeated" : ""}`}
                aria-pressed={target === c.id}
                aria-current={c.id === active.id ? "true" : undefined}
                onClick={() => {
                  if (chosen && sideOf(c) !== sideOf(active)) strike(chosen, c);
                  else setTarget((was) => (was === c.id ? "" : c.id));
                }}
              >
                <span className="initiative-number">{c.initiative ?? "—"}</span>
                <strong>{c.name}</strong>
                <span className="combat-hp">
                  {c.hp} / {c.maxHp}
                </span>
              </button>
            ))}
          </div>
          <div className="turn-side">{padEl}</div>
        </div>
        <div className="turn-column">
          <section className={sideClass} aria-label="Current turn">
            {headEl}
            {pointsEl}
            <div className="turn-buttons is-single" role="group" aria-label="This turn">
              {moveEl}
            </div>
            {rulesPicker}
          </section>
          <div className="turn-panels">
            {actionsEl}
            {itemsEl}
          </div>
        </div>
      </div>
    );
  return (
    <div className="turn-screen">
      {targetsEl}
      <section className={sideClass} aria-label="Current turn">
        {headEl}
        <div className="turn-buttons" role="group" aria-label="This turn">
          <button type="button" aria-expanded={panel === "actions"} onClick={() => setPanel((was) => (was === "actions" ? "" : "actions"))}>
            Actions
          </button>
          <button type="button" aria-expanded={panel === "items"} onClick={() => setPanel((was) => (was === "items" ? "" : "items"))}>
            Items
          </button>
          <button type="button" disabled={disabled} onClick={() => use("move", `Movement${info.speed ? ` (${info.speed})` : ""}.`)}>
            Movement
          </button>
        </div>
        {panel === "actions" && actionsEl}
        {panel === "items" && itemsEl}
        {pointsEl}
        {padEl}
        {rulesPicker}
      </section>
    </div>
  );
}
