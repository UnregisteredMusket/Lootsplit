/**
 * Changing a class or the rules edition part-way through a build (review, 2026-12-28: "Changing
 * class or edition shows the consequences before discarding dependent choices. Keep compatible
 * values, preserve a recovery revision and undo all changes if cancelled").
 *
 * Nothing here applies a change. Each function returns a plan: the build as it would be, what
 * carries over and what would be cleared, by name. The builder shows the plan, and only the
 * player's confirmation applies it (with the previous build kept for Undo).
 */
import { buildDataFor } from "./generator.ts";
import type { BuilderData } from "./load.ts";
import { ABILITIES, buildSheet, improvementSlots, spellAllowance, spellbookSize, type AbilityKey, type CharacterBuild, type Improvement } from "./rules.ts";

export type ChangePlan = {
  /** The build after the change, with everything compatible carried over. */
  next: CharacterBuild;
  /** What stays, in the player's words ("Ability scores", "Spell: Fire Bolt"). */
  kept: string[];
  /** What would be cleared and chosen again. Empty means the change loses nothing. */
  cleared: string[];
};

const abilityName = (k: string) => ABILITIES.find((a) => a.key === k)?.name ?? k;

/** A build's decisions as lines a player recognises, grouped so two builds can be compared by name. */
function described(build: CharacterBuild, data: BuilderData): Map<string, string> {
  const out = new Map<string, string>();
  const put = (id: string, text: string) => out.set(id, text);
  const species = data.species.find((s) => s.key === build.species);
  const lineage = data.species.find((s) => s.key === build.lineage);
  const background = data.backgrounds.find((b) => b.key === build.background);
  if (species) put("species", `Species: ${species.name}`);
  if (lineage) put("lineage", `Lineage: ${lineage.name}`);
  if (background) put("background", `Background: ${background.name}`);
  if (Object.values(build.bonuses).some(Boolean))
    put("bonuses", `Ability bonuses: ${Object.entries(build.bonuses).filter(([, v]) => v).map(([k, v]) => `+${v} ${abilityName(k)}`).join(", ")}`);
  build.classes.forEach((c, i) => {
    const cls = data.classes.get(c.key);
    if (!cls) return;
    put(`class:${i}`, `Class: ${cls.name} ${c.levels}`);
    const sub = c.own?.name.trim() ? { name: c.own.name.trim() } : c.subclass ? data.subclasses.get(c.subclass) : undefined;
    if (sub) put(`subclass:${cls.name}`, `Subclass: ${sub.name}`);
    for (const key of build.spells[c.key] ?? []) {
      const s = data.spells.get(key);
      if (s) put(`spell:${cls.name}:${s.name}`, `${cls.name} spell: ${s.name}`);
    }
    for (const key of build.spellbook?.[c.key] ?? []) {
      const s = data.spells.get(key);
      if (s && !(build.spells[c.key] ?? []).includes(key)) put(`book:${cls.name}:${s.name}`, `In the spellbook: ${s.name}`);
    }
  });
  for (const skill of build.classSkills) put(`skill:${skill}`, `Class skill: ${skill}`);
  for (const slot of improvementSlots(build, data.classes)) {
    const pick = build.improvements.find((i) => i.slot === slot.slot);
    if (!pick) continue;
    const what =
      pick.kind === "feat"
        ? `feat ${data.feats.get(pick.feat ?? "")?.name ?? "(not chosen)"}`
        : Object.entries(pick.asi ?? {}).filter(([, v]) => v).map(([k, v]) => `+${v} ${abilityName(k)}`).join(", ") || "(not chosen)";
    put(`improvement:${slot.cls.name}@${slot.level}`, `${slot.cls.name} ${slot.level} improvement: ${what}`);
  }
  // Options the rules ask for under this build, with the picks made.
  const result = buildSheet(build, buildDataFor(build, data));
  for (const c of result.choices) {
    const picks = (build.choices?.[c.id] ?? []).filter((v) => c.options.some((o) => o.value === v));
    if (picks.length) put(`choice:${c.label}`, `${c.label}: ${picks.map((v) => c.options.find((o) => o.value === v)?.label ?? v).join(", ")}`);
  }
  for (const p of build.purchases ?? []) put(`buy:${p.name}`, `Bought: ${p.quantity} × ${p.name}`);
  return out;
}

/** The plan for going from `before` to `after`: what `after` still says, and what only `before` said. */
function planned(before: { build: CharacterBuild; data: BuilderData }, after: { build: CharacterBuild; data: BuilderData }): ChangePlan {
  // Picks that no longer answer any question are dropped from the build, so it carries no leftovers.
  const result = buildSheet(after.build, buildDataFor(after.build, after.data));
  const asked = new Set(result.choices.map((c) => c.id));
  const slots = new Set(improvementSlots(after.build, after.data.classes).map((s) => s.slot));
  const classKeys = new Set(after.build.classes.map((c) => c.key));
  const next: CharacterBuild = {
    ...after.build,
    choices: Object.fromEntries(Object.entries(after.build.choices ?? {}).filter(([id]) => asked.has(id))),
    improvements: after.build.improvements.filter((i) => slots.has(i.slot)),
    spells: Object.fromEntries(Object.entries(after.build.spells).filter(([k]) => classKeys.has(k))),
    ...(after.build.spellbook ? { spellbook: Object.fromEntries(Object.entries(after.build.spellbook).filter(([k]) => classKeys.has(k))) } : {}),
  };
  const was = described(before.build, before.data);
  const now = described(next, after.data);
  const kept: string[] = [];
  const cleared: string[] = [];
  for (const [id, text] of was) (now.get(id) === text ? kept : cleared).push(text);
  return { next, kept, cleared };
}

/**
 * Replace the class in position `index` with another, keeping the levels. Carried over: class
 * skills the new class also offers, improvements at levels where the new class has one too,
 * and spells that are on the new class's list and castable at its level.
 */
export function changeClass(build: CharacterBuild, index: number, toKey: string, data: BuilderData): ChangePlan {
  const old = build.classes[index];
  const to = data.classes.get(toKey);
  if (!old || !to || old.key === toKey) return { next: build, kept: [], cleared: [] };
  const from = data.classes.get(old.key);
  const classes = build.classes.map((c, i) => (i === index ? { key: toKey, levels: c.levels } : c));
  const proposed: CharacterBuild = { ...build, classes };
  if (index === 0) {
    proposed.classSkills = build.classSkills.filter((s) => to.skills.from.includes(s)).slice(0, to.skills.count);
    proposed.classEquipment = "A";
  }
  // Improvements: the same class level on the new class, when it grants one there.
  const toSlots = new Set(improvementSlots(proposed, data.classes).filter((s) => s.cls.key === toKey).map((s) => s.level));
  proposed.improvements = build.improvements.flatMap((i): Improvement[] => {
    if (!from || !i.slot.startsWith(`${from.key}@`)) return [i];
    const level = Number(i.slot.slice(from.key.length + 1));
    return toSlots.has(level) ? [{ ...i, slot: `${toKey}@${level}` }] : [];
  });
  // Spells: those the new class can also prepare at this level.
  const allow = spellAllowance(to, old.levels, 0);
  const carry = (keys: string[] | undefined) =>
    (keys ?? []).filter((k) => {
      const s = data.spells.get(k);
      return !!s && s.classes.includes(to.name) && (s.level === 0 ? allow.cantrips > 0 : s.level <= allow.maxLevel);
    });
  const spells = { ...build.spells };
  const carried = carry(spells[old.key]);
  delete spells[old.key];
  if (carried.length) spells[toKey] = carried;
  proposed.spells = spells;
  if (build.spellbook) {
    const book = { ...build.spellbook };
    const pages = carry(book[old.key]).filter((k) => (data.spells.get(k)?.level ?? 0) > 0);
    delete book[old.key];
    if (pages.length && spellbookSize(to, old.levels)) book[toKey] = pages;
    proposed.spellbook = book;
  }
  return planned({ build, data }, { build: proposed, data });
}

/**
 * The same character under the other rules edition, matched by name: species and lineage,
 * background, each class and subclass, class skills, improvements at the same class levels
 * (feats by name), spells and purchases. Ability scores, hit point rolls, the name and the story
 * stay as they are. The origin's ability bonuses are always chosen again: the 2014 rules take
 * them from the species, the 2024 rules from the background.
 */
export function changeEdition(build: CharacterBuild, to: "2024" | "2014", from: BuilderData, target: BuilderData): ChangePlan {
  if (build.edition === to) return { next: build, kept: [], cleared: [] };
  const core = <T extends { name: string; book: string }>(rows: Iterable<T>, name: string | undefined) => (name ? [...rows].find((r) => r.name === name && !r.book) ?? [...rows].find((r) => r.name === name) : undefined);
  const speciesWas = from.species.find((s) => s.key === build.species);
  const species = core(target.species.filter((s) => !s.parent), speciesWas?.name);
  const lineageWas = from.species.find((s) => s.key === build.lineage);
  const lineage = species && lineageWas ? target.species.find((s) => s.parent === species.key && s.name === lineageWas.name) : undefined;
  const background = core(target.backgrounds, from.backgrounds.find((b) => b.key === build.background)?.name);
  const keyOf = new Map<string, string>();
  const classes = build.classes.map((c) => {
    const was = from.classes.get(c.key);
    const cls = core(target.classes.values(), was?.name);
    if (was && cls) keyOf.set(was.key, cls.key);
    const subWas = c.subclass ? from.subclasses.get(c.subclass) : undefined;
    const sub = cls && subWas ? [...target.subclasses.values()].find((s) => s.classKey === cls.key && s.name === subWas.name) : undefined;
    // A subclass the player wrote goes with the class under either rules.
    return { key: cls?.key ?? "", levels: c.levels, ...(sub ? { subclass: sub.key } : {}), ...(cls && c.own ? { own: c.own } : {}) };
  });
  const first = target.classes.get(classes[0]?.key ?? "");
  const proposed: CharacterBuild = {
    ...build,
    edition: to,
    species: species?.key ?? "",
    lineage: lineage?.key,
    background: background?.key ?? "",
    bonuses: {},
    classes,
    classSkills: first ? build.classSkills.filter((s) => first.skills.from.includes(s)).slice(0, first.skills.count) : [],
    classEquipment: "A",
    backgroundEquipment: "A",
    choices: {},
    purchases: (build.purchases ?? []).filter((p) => [...target.items.values()].some((i) => i.name === p.name)),
  };
  const slots = new Set(improvementSlots(proposed, target.classes).map((s) => s.slot));
  proposed.improvements = build.improvements.flatMap((i): Improvement[] => {
    const at = i.slot.lastIndexOf("@");
    const slot = `${keyOf.get(i.slot.slice(0, at)) ?? ""}${i.slot.slice(at)}`;
    if (!slots.has(slot)) return [];
    if (i.kind !== "feat") return [{ ...i, slot }];
    const feat = core(target.feats.values(), from.feats.get(i.feat ?? "")?.name);
    return feat ? [{ ...i, slot, feat: feat.key, featAbility: i.featAbility && feat.abilityChoice.includes(i.featAbility as AbilityKey) ? i.featAbility : undefined }] : [];
  });
  const mapped = (source: Record<string, string[]> | undefined) => {
    const out: Record<string, string[]> = {};
    for (const [oldKey, keys] of Object.entries(source ?? {})) {
      const cls = target.classes.get(keyOf.get(oldKey) ?? "");
      if (!cls) continue;
      const list = keys.flatMap((k) => {
        const s = core(target.spells.values(), from.spells.get(k)?.name);
        return s && s.classes.includes(cls.name) ? [s.key] : [];
      });
      if (list.length) out[cls.key] = list;
    }
    return out;
  };
  proposed.spells = mapped(build.spells);
  if (build.spellbook) proposed.spellbook = mapped(build.spellbook);
  return planned({ build, data: from }, { build: proposed, data: target });
}

/** Another species: the lineage goes with the old one; under the 2014 rules so do its chosen ability bonuses. */
export function changeSpecies(build: CharacterBuild, toKey: string, data: BuilderData): ChangePlan {
  if (build.species === toKey) return { next: build, kept: [], cleared: [] };
  const proposed: CharacterBuild = { ...build, species: toKey, lineage: undefined, ...(build.edition === "2014" ? { bonuses: {} } : {}) };
  return planned({ build, data }, { build: proposed, data });
}

/** Another background: under the 2024 rules its ability bonuses stay only if the new background lists the same abilities. */
export function changeBackground(build: CharacterBuild, toKey: string, data: BuilderData): ChangePlan {
  if (build.background === toKey) return { next: build, kept: [], cleared: [] };
  const to = data.backgrounds.find((b) => b.key === toKey);
  const chosen = Object.entries(build.bonuses).filter(([, v]) => v) as [AbilityKey, number][];
  // A background from an older book lists no abilities, so any chosen bonus still fits it.
  const fits = build.edition !== "2024" || (!!to && (!to.abilities.length || chosen.every(([k]) => to.abilities.includes(k))));
  const proposed: CharacterBuild = { ...build, background: toKey, bonuses: fits ? build.bonuses : {}, backgroundEquipment: "A" };
  return planned({ build, data }, { build: proposed, data });
}
