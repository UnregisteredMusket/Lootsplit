// What the tracker shows about one combatant for reference while the DM runs the fight on paper
// (owner, 2026-12-21: "freely select creatures/ players in the list and edit them"): ability
// scores with modifiers for everyone, and for a party character what their sheet says (saving
// throws, attacks, spells, features) with their spell slots and resources to mark off. Nothing
// here rolls or decides anything.
import { useState } from "react";
import type { SheetDetails, SpellSlot, StatEntry, TurnAttack } from "@/lib/encounters/turn";


export const signed = (n: number) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);
export type TurnStats = {
  scores: Record<string, number> | null;
  speed: string;
  attacks: (TurnAttack & { detail?: string })[];
  /** A creature's actions that are not attacks (Multiattack, a breath weapon), as its stat block writes them. */
  actions: StatEntry[];
  /** A creature's features (traits), as its stat block writes them. A party character's are on `sheet`. */
  features: StatEntry[];
  /** A creature's size, kind and speed in one line, when known. */
  about: string;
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
export const ABILITY_KEYS = ["str", "dex", "con", "int", "wis", "cha"] as const;
const modifier = (score: number) => Math.floor((score - 10) / 2);

/** STR to CHA as "8 (−1)"; nothing at all when the scores are not known. */
export function AbilityScores({ scores }: { scores: Record<string, number> | null | undefined }) {
  if (!scores || !ABILITY_KEYS.every((key) => Number.isFinite(scores[key]))) return null;
  return (
    <dl className="turn-abilities" aria-label="Ability scores">
      {ABILITY_KEYS.map((key) => (
        <div key={key}>
          <dt>{key.toUpperCase()}</dt>
          <dd>
            {scores[key]} ({signed(modifier(scores[key]))})
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function CombatantReference({
  info,
  disabled,
  onSlot,
  onResource,
  bare,
}: {
  info: TurnStats;
  disabled: boolean;
  /** One spell slot of a level used (+1) or given back (-1). */
  onSlot: (level: number, delta: 1 | -1) => void;
  /** One of a party character's resources used (+1) or given back (-1). */
  onResource: (name: string, delta: 1 | -1) => void;
  /** In the combatant panel's own part: shown as it is, with no fold around it. */
  bare?: boolean;
}) {
  const sheet = info.sheet;
  const written = info.actions.length + info.features.length;
  const anything = info.attacks.length || info.slots.length || sheet || written;
  // A creature opens with what it can do in view; a character sheet is long and stays folded.
  const [open, setOpen] = useState(!sheet);
  if (!anything) return null;
  const body = (
      <div className="run-reference-body">
        {!sheet && info.about && <p className="run-reference-about">{info.about}</p>}
        {sheet && (
          <dl className="turn-sheet" aria-label="From the character sheet">
            <div>
              <dt>Saving throws</dt>
              <dd>
                {sheet.saves.map((save) => (
                  <span key={save.key} className={save.trained ? "is-trained" : undefined}>
                    {save.key.toUpperCase()} {signed(save.bonus)}
                  </span>
                ))}
              </dd>
            </div>
            {sheet.summary && (
              <div>
                <dt>Character</dt>
                <dd>{sheet.summary}</dd>
              </div>
            )}
            <div>
              <dt>Proficiency</dt>
              <dd>{signed(sheet.proficiency)}</dd>
            </div>
            <div>
              <dt>Passive Perception</dt>
              <dd>{sheet.passivePerception}</dd>
            </div>
            {info.speed && (
              <div>
                <dt>Speed</dt>
                <dd>{info.speed}</dd>
              </div>
            )}
            {sheet.spellAttack !== null && (
              <div>
                <dt>Spell attack</dt>
                <dd>
                  {signed(sheet.spellAttack)} · save DC {sheet.spellDc}
                </dd>
              </div>
            )}
          </dl>
        )}
        {info.attacks.length > 0 && (
          <div className="run-reference-list">
            <h5>Attacks</h5>
            <ul>
              {info.attacks.map((a, index) => (
                <li key={`${a.name}-${index}`}>
                  <strong>{a.name}</strong>
                  {a.toHit !== null ? ` ${signed(a.toHit)} to hit` : ""}
                  {a.damage.length ? ` · ${a.damage.map((d) => `${d.dice}${d.type ? ` ${d.type}` : ""}`).join(" plus ")}` : ""}
                  {sheet?.attackNotes[a.name] ? <small> {sheet.attackNotes[a.name]}</small> : null}
                  {!sheet && a.detail ? <small> {a.detail}</small> : null}
                </li>
              ))}
            </ul>
          </div>
        )}
        {info.actions.length > 0 && (
          <div className="run-reference-list run-reference-written">
            <h5>Actions</h5>
            {info.actions.map((entry, index) => (
              <p key={`${entry.name}-${index}`}>
                <strong>{entry.name}.</strong> {entry.note ? <small>{entry.note}. </small> : null}
                {entry.text}
              </p>
            ))}
          </div>
        )}
        {info.features.length > 0 && (
          <div className="run-reference-list run-reference-written">
            <h5>Features</h5>
            {info.features.map((entry, index) => (
              <p key={`${entry.name}-${index}`}>
                <strong>{entry.name}.</strong> {entry.text}
              </p>
            ))}
          </div>
        )}
        {info.slots.length > 0 && (
          <div className="turn-slots" role="group" aria-label="Spell slots">
            <h5>Spell slots</h5>
            {info.slots.map((s) => (
              <div key={s.level} className="turn-slot">
                <span>
                  Level {s.level} <SlotPips slot={s} />
                </span>
                <button type="button" disabled={disabled || s.used >= s.max} aria-label={`Use a level ${s.level} slot`} onClick={() => onSlot(s.level, 1)}>
                  Use
                </button>
                <button type="button" disabled={disabled || s.used <= 0} aria-label={`Give back a level ${s.level} slot`} onClick={() => onSlot(s.level, -1)}>
                  Give back
                </button>
              </div>
            ))}
          </div>
        )}
        {sheet && sheet.resources.length > 0 && (
          <div className="turn-slots" role="group" aria-label="Resources">
            <h5>Resources</h5>
            {sheet.resources.map((r) => (
              <div key={r.name} className="turn-slot">
                <span>
                  {r.name}{" "}
                  <span className="turn-resource-count">
                    {r.current} / {r.max}
                  </span>
                </span>
                <button type="button" disabled={disabled || r.current <= 0} aria-label={`Use ${r.name}`} onClick={() => onResource(r.name, 1)}>
                  Use
                </button>
                <button type="button" disabled={disabled || r.current >= r.max} aria-label={`Give back ${r.name}`} onClick={() => onResource(r.name, -1)}>
                  Give back
                </button>
              </div>
            ))}
          </div>
        )}
        {sheet && sheet.spells.length > 0 && (
          <div className="run-reference-list">
            <h5>Spells</h5>
            <ul>
              {sheet.spells.map((spell, index) => (
                <li key={`${spell.name}-${index}`}>
                  <strong>{spell.name}</strong> {spell.level === 0 ? "Cantrip" : `Level ${spell.level}`}
                  {spell.formula ? ` · ${spell.formula}` : ""}
                  {spell.level > 0 && !spell.prepared ? " · not prepared" : ""}
                </li>
              ))}
            </ul>
          </div>
        )}
        {sheet?.features.trim() && (
          <div className="run-reference-list">
            <h5>Features</h5>
            <p>{sheet.features}</p>
          </div>
        )}
      </div>
  );
  if (bare) return <div className="run-reference is-bare">{body}</div>;
  return (
    <details className="run-also run-reference" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{sheet ? "Character sheet" : written ? "Attacks & features" : "Attacks & spell slots"}</summary>
      {body}
    </details>
  );
}

/**
 * A creature opened in place in the list (proposal 7, owner 2026-12-22: "The enemy information
 * should be expandable to also show their attacks and features"): what it is, its ability scores,
 * each attack with its bonus to hit and damage, its other actions and its features. Reading only.
 */
export function CreatureInfo({ info, scores }: { info: TurnStats; scores: Record<string, number> | null | undefined }) {
  return (
    <>
      {info.about && <p className="run-reference-about">{info.about}</p>}
      <AbilityScores scores={scores} />
      {info.attacks.length > 0 && (
        <div className="info-sec" role="group" aria-label="Attacks">
          <h5>Attacks</h5>
          {info.attacks.map((a, index) => (
            <p key={`${a.name}-${index}`} className="info-row">
              <span>
                <strong>{a.name}</strong>
                {a.detail ? <small> {a.detail}</small> : null}
              </span>
              <span>
                {a.toHit !== null ? signed(a.toHit) : ""}
                {a.toHit !== null && a.damage.length ? " · " : ""}
                {a.damage.map((d) => `${d.dice}${d.type ? ` ${d.type}` : ""}`).join(" plus ")}
              </span>
            </p>
          ))}
        </div>
      )}
      {info.actions.length > 0 && (
        <div className="info-sec" role="group" aria-label="Actions">
          <h5>Actions</h5>
          {info.actions.map((entry, index) => (
            <p key={`${entry.name}-${index}`} className="info-text">
              <strong>{entry.name}.</strong> {entry.note ? <small>{entry.note}. </small> : null}
              {entry.text}
            </p>
          ))}
        </div>
      )}
      {info.features.length > 0 && (
        <div className="info-sec" role="group" aria-label="Features">
          <h5>Features</h5>
          {info.features.map((entry, index) => (
            <p key={`${entry.name}-${index}`} className="info-text">
              <strong>{entry.name}.</strong> {entry.text}
            </p>
          ))}
        </div>
      )}
    </>
  );
}
