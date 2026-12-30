// The stat block builder (character builder phase 4): the DM builds an enemy or NPC from a target
// challenge rating, from class levels, or from an existing creature, reviews the printed block,
// and adds it to the encounter, saves it to Campaign creatures (a DM-only resource pack the
// encounter builder lists), copies it or prints it. Only the encounter builder's DM view opens it.
import { useEffect, useMemo, useState } from "react";
import { Button, Modal } from "@/components/ui";
import { parseStatblock } from "@/lib/encounters/statblock.mjs";
import { bundledCreatures } from "@/lib/encounters/bundled-creatures";
import { thirdPartyCredit } from "@/lib/quire/open5e";
import { buildSheet, spellAllowance, castingAbility, modifier, type ClassRules } from "@/lib/character-builder/rules";
import { loadBuilderData, type BuilderData } from "@/lib/character-builder/load";
import {
  CREATURE_TYPES,
  CR_STEPS,
  ROLES,
  SIZES,
  challengeRating,
  creaturePack,
  crLabel,
  fromBuild,
  fromCreatureRow,
  fromTarget,
  npcBuild,
  readBlockText,
  scaleBlock,
  statBlockText,
  xpFor,
  type Role,
  type Size,
  type StatBlock,
} from "@/lib/character-builder/stat-block";
import type { ResourcePack } from "@/lib/quire/resource-packs";

type Start = "target" | "classes" | "creature";
type Row = Record<string, any>;
const SRD_CREDIT: Record<string, string> = { "srd-2014": "SRD 5.1 by Wizards of the Coast LLC, CC BY 4.0", "srd-2024": "SRD 5.2 by Wizards of the Coast LLC, CC BY 4.0" };
const creditFor = (row: Row) => {
  const doc = String(row.document?.key ?? "");
  return SRD_CREDIT[doc] ?? thirdPartyCredit(doc);
};

export function StatBlockBuilder({
  disabled,
  onAdd,
  onSave,
}: {
  disabled: boolean;
  onAdd: (creature: ReturnType<typeof parseStatblock>) => void;
  /** Saves to Campaign creatures; absent where there is no campaign to save to (or no DM seat). */
  onSave?: (pack: ResourcePack) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState<Start>("target");
  const [name, setName] = useState("");
  const [cr, setCr] = useState(1);
  const [role, setRole] = useState<Role>("soldier");
  const [type, setType] = useState<string>("Humanoid");
  const [size, setSize] = useState<Size>("Medium");
  // From classes
  const [edition, setEdition] = useState<"2024" | "2014">("2024");
  const [data, setData] = useState<BuilderData | null>(null);
  const [classKey, setClassKey] = useState("");
  const [subclass, setSubclass] = useState("");
  const [level, setLevel] = useState(5);
  // From a creature
  const [creatures, setCreatures] = useState<Row[] | null>(null);
  const [query, setQuery] = useState("");
  const [creatureKey, setCreatureKey] = useState("");
  const [scaleTo, setScaleTo] = useState<number | "">("");
  // Result
  const [text, setText] = useState("");
  const [edited, setEdited] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || start !== "classes") return;
    let live = true;
    setData(null);
    loadBuilderData(edition, true)
      .then((d) => live && setData(d))
      .catch(() => live && setError("The class rules could not be loaded. Try again."));
    return () => {
      live = false;
    };
  }, [open, start, edition]);
  useEffect(() => {
    if (!open || start !== "creature" || creatures) return;
    bundledCreatures({ thirdParty: true })
      .then((f) => setCreatures(f.rows.filter((r: Row) => r && typeof r.key === "string")))
      .catch(() => setError("The creature list could not be loaded. Try again."));
  }, [open, start, creatures]);

  const classes = useMemo(() => [...(data?.classes.values() ?? [])].sort((a, b) => Number(!!a.book) - Number(!!b.book) || a.name.localeCompare(b.name)), [data]);
  const cls: ClassRules | undefined = data?.classes.get(classKey) ?? classes[0];
  const subclasses = useMemo(() => [...(data?.subclasses.values() ?? [])].filter((s) => cls && s.classKey === cls.key), [data, cls]);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!creatures || q.length < 2) return [];
    return creatures.filter((r) => String(r.name).toLowerCase().includes(q)).slice(0, 40);
  }, [creatures, query]);

  const { block, failed } = useMemo((): { block: StatBlock | null; failed: string } => {
    const ok = (block: StatBlock | null) => ({ block, failed: "" });
    try {
      if (start === "target") return ok(fromTarget({ name: name || "New creature", cr, role, type, size }));
      if (start === "classes") {
        if (!data || !cls) return ok(null);
        const lv = Math.max(1, Math.min(20, level));
        const ability = castingAbility(cls);
        const base = npcBuild(cls, lv, { edition, subclass: subclass || undefined });
        const castMod = ability ? modifier(base.scores.base[ability] + (base.improvements.reduce((n, i) => n + (i.asi?.[ability] ?? 0), 0))) : 0;
        const allowance = spellAllowance(cls, lv, castMod);
        const build = npcBuild(cls, lv, { edition, subclass: subclass || undefined, spells: data.spells, allowance: allowance.counted ? allowance : { ...allowance, cantrips: 3, prepared: Math.min(12, lv + 2) } });
        const result = buildSheet(build, { classes: data.classes, subclasses: data.subclasses, feats: data.feats, spells: data.spells, items: data.items });
        return ok(fromBuild(result, [cls], { name: name || `${cls.name} ${lv}`, type, size }));
      }
      const row = creatures?.find((r) => r.key === creatureKey);
      if (!row) return ok(null);
      const based = fromCreatureRow(row, creditFor(row));
      const named = name ? { ...based, name } : based;
      return ok(scaleTo === "" ? named : scaleBlock(named, scaleTo));
    } catch (e) {
      return { block: null, failed: e instanceof Error ? e.message : "This block could not be built." };
    }
  }, [start, name, cr, role, type, size, data, cls, level, edition, subclass, creatures, creatureKey, scaleTo]);

  // A new choice rebuilds the printed text unless the DM has edited it.
  useEffect(() => {
    if (!edited) setText(block ? statBlockText(block) : "");
  }, [block, edited]);

  const read = text ? readBlockText(text) : null;
  const rating = read ? challengeRating(read) : null;
  let creature: ReturnType<typeof parseStatblock> | null = null;
  try {
    creature = text ? parseStatblock(text) : null;
  } catch {
    creature = null;
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice("Copied the stat block.");
    } catch {
      setNotice("Copying isn't allowed here: select the text and copy it.");
    }
  };
  const print = () => {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;width:0;height:0;border:0;right:0;bottom:0";
    document.body.append(frame);
    const doc = frame.contentDocument;
    if (!doc) return frame.remove();
    const pre = doc.createElement("pre");
    pre.textContent = text;
    pre.style.cssText = "font:12pt/1.4 Georgia, serif; white-space:pre-wrap; margin:0";
    doc.body.append(pre);
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 1000);
  };
  const save = async () => {
    if (!onSave || !block || !read) return;
    setBusy(true);
    setError("");
    try {
      await onSave(creaturePack([{ block, text }], () => crypto.randomUUID()));
      setNotice(`${read.name} saved to Campaign creatures (DM only). Find it under Imported campaign creatures.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The stat block could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" disabled={disabled} onClick={() => setOpen(true)}>
        Build a stat block
      </button>
      <Modal open={open} onOpenChange={setOpen} title="Build a stat block">
        <div className="character-builder stat-block-builder">
          <p className="text-sm text-muted">
            Start from a creature, a challenge rating or class levels. Review the result before you
            use it in an encounter.
          </p>
          <section>
            <fieldset className="sb-start">
              <legend>Start from</legend>
              {(
                [
                  ["target", "A challenge rating and a role"],
                  ["classes", "Class levels (an NPC built like a character)"],
                  ["creature", "An existing creature (SRD or third-party), optionally rescaled"],
                ] as const
              ).map(([value, text]) => (
                <label key={value} className={start === value ? "is-chosen" : ""}>
                  <input type="radio" name="stat-block-start" checked={start === value} onChange={() => { setStart(value); setEdited(false); setError(""); }} />
                  {text}
                </label>
              ))}
            </fieldset>
            <label>
              Name
              <input value={name} maxLength={120} placeholder="The block's name" onChange={(e) => { setName(e.target.value); setEdited(false); }} />
            </label>
            {start !== "creature" && (
              <div className="character-builder-row">
                <label>
                  Creature type
                  <select value={type} onChange={(e) => { setType(e.target.value); setEdited(false); }}>
                    {CREATURE_TYPES.map((t) => <option key={t}>{t}</option>)}
                  </select>
                </label>
                <label>
                  Size
                  <select value={size} onChange={(e) => { setSize(e.target.value as Size); setEdited(false); }}>
                    {SIZES.map((s) => <option key={s}>{s}</option>)}
                  </select>
                </label>
              </div>
            )}
          </section>

          {start === "target" && (
            <section>
              <div className="character-builder-row">
                <label>
                  Challenge rating
                  <select aria-label="Challenge rating" value={cr} onChange={(e) => { setCr(Number(e.target.value)); setEdited(false); }}>
                    {CR_STEPS.map((c) => <option key={c} value={c}>{crLabel(c)} ({xpFor(c).toLocaleString("en-US")} XP)</option>)}
                  </select>
                </label>
                <label>
                  Role
                  <select aria-label="Role" value={role} onChange={(e) => { setRole(e.target.value as Role); setEdited(false); }}>
                    {(Object.keys(ROLES) as Role[]).map((r) => <option key={r} value={r}>{ROLES[r].split(" — ")[0]}</option>)}
                  </select>
                </label>
              </div>
              <p className="character-builder-summary">{ROLES[role]}. Hit points, armour, attack bonus, damage and save DC follow Lootsplitter's guideline for the rating; edit anything below.</p>
            </section>
          )}

          {start === "classes" && (
            <section>
              <div className="character-builder-row">
                <label className="character-builder-option">
                  <input type="radio" name="stat-block-edition" checked={edition === "2024"} onChange={() => { setEdition("2024"); setClassKey(""); setSubclass(""); setEdited(false); }} />
                  2024 rules
                </label>
                <label className="character-builder-option">
                  <input type="radio" name="stat-block-edition" checked={edition === "2014"} onChange={() => { setEdition("2014"); setClassKey(""); setSubclass(""); setEdited(false); }} />
                  2014 rules
                </label>
              </div>
              {!data ? (
                <p className="character-builder-summary">Loading the classes…</p>
              ) : (
                <>
                  <div className="character-builder-row">
                    <label>
                      Class
                      <select aria-label="NPC class" value={cls?.key ?? ""} onChange={(e) => { setClassKey(e.target.value); setSubclass(""); setEdited(false); }}>
                        {classes.map((c) => <option key={c.key} value={c.key}>{c.book ? `${c.name} (${c.book})` : c.name}</option>)}
                      </select>
                    </label>
                    <label>
                      Level
                      <input aria-label="NPC level" type="number" min={1} max={20} value={level} onChange={(e) => { setLevel(Math.max(1, Math.min(20, Number(e.target.value) || 1))); setEdited(false); }} />
                    </label>
                  </div>
                  {subclasses.length > 0 && cls?.subclassLevel != null && level >= cls.subclassLevel && (
                    <label>
                      Subclass
                      <select value={subclass} onChange={(e) => { setSubclass(e.target.value); setEdited(false); }}>
                        <option value="">None</option>
                        {subclasses.map((s) => <option key={s.key} value={s.key}>{s.book ? `${s.name} (${s.book})` : s.name}</option>)}
                      </select>
                    </label>
                  )}
                  <p className="character-builder-summary">The standard array goes to the class's main abilities, every Ability Score Improvement raises the main ability, and spells are picked for you. For finer choices, build the NPC in Characters → Build a new character and copy its numbers here.</p>
                </>
              )}
            </section>
          )}

          {start === "creature" && (
            <section>
              <label>
                Find a creature
                <input aria-label="Find a creature" value={query} placeholder="Goblin, wolf, knight…" onChange={(e) => setQuery(e.target.value)} />
              </label>
              {!creatures ? (
                <p className="character-builder-summary">Loading the creatures…</p>
              ) : (
                <label>
                  Creature
                  <select aria-label="Creature to start from" value={creatureKey} onChange={(e) => { setCreatureKey(e.target.value); setEdited(false); }}>
                    <option value="">{query.trim().length < 2 ? "Type two letters to search" : matches.length ? "Choose a creature" : "No creature by that name"}</option>
                    {matches.map((r) => <option key={r.key} value={r.key}>{r.name} · CR {crLabel(Number(r.challenge_rating))} · {String(r.document?.name ?? "")}</option>)}
                  </select>
                </label>
              )}
              <label>
                Rescale to challenge
                <select aria-label="Rescale to challenge" value={scaleTo} onChange={(e) => { setScaleTo(e.target.value === "" ? "" : Number(e.target.value)); setEdited(false); }}>
                  <option value="">Keep its own numbers</option>
                  {CR_STEPS.map((c) => <option key={c} value={c}>{crLabel(c)}</option>)}
                </select>
              </label>
              <p className="character-builder-summary">The block keeps its book's credit. Rescaling moves hit points, damage, attack bonuses and save DCs to the new rating.</p>
            </section>
          )}

          <section aria-label="Stat block">
            <h3>Stat block</h3>
            <label>
              Printed stat block (edit freely: what you see here is what is added or saved)
              <textarea
                aria-label="Printed stat block"
                className="sb-parchment w-full min-h-64"
                value={text}
                onChange={(e) => { setText(e.target.value); setEdited(true); }}
              />
            </label>
            {edited && (
              <p className="character-builder-summary">
                You edited the text, so changing the choices above no longer rewrites it.{" "}
                <button type="button" onClick={() => setEdited(false)}>Rebuild from the choices</button>
              </p>
            )}
            {rating && read && (
              <p className="sb-rating" aria-hidden="true">
                <span>CR {crLabel(rating.cr)}</span>
                <span>Defence {crLabel(rating.defensive)}</span>
                <span>Offence {crLabel(rating.offensive)}</span>
                <span>≈ {rating.damagePerRound} damage a round</span>
              </p>
            )}
            {rating && read ? (
              <p className="character-builder-summary" role="status">
                {read.name} · AC {read.ac} · HP {read.hp} · about {rating.damagePerRound} damage a round · rates challenge {crLabel(rating.cr)} ({xpFor(rating.cr).toLocaleString("en-US")} XP): defence {crLabel(rating.defensive)}, offence {crLabel(rating.offensive)}.
              </p>
            ) : (
              text && <p role="alert">The block needs a name on its first line, an "Armor Class" line and a "Hit Points" line.</p>
            )}
            {(error || failed) && <p role="alert">{error || failed}</p>}
            {notice && <p role="status">{notice}</p>}
          </section>

          <div className="character-builder-actions">
            <Button disabled={!text} onClick={() => void copy()}>Copy</Button>
            <Button disabled={!text} onClick={print}>Print</Button>
            {onSave && (
              <Button disabled={!read || busy || disabled} onClick={() => void save()}>
                {busy ? "Saving…" : "Save to Campaign creatures"}
              </Button>
            )}
            <Button
              disabled={!creature || disabled}
              onClick={() => {
                if (!creature) return;
                onAdd(creature);
                setOpen(false);
              }}
            >
              Add to this encounter
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
