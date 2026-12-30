import { blankSheet, sheetSchema, type PlaySheet } from "../characters/model.mjs";
import { ABILITIES, SKILLS, castingAbility, upgradeBuild, type BackgroundRules, type BuildResult, type BuiltSheet, type CharacterBuild, type ClassRules } from "./rules.ts";

/** The marker a built sheet carries in `source`, followed by its build (for Edit build later). */
export const BUILD_SOURCE = "lootsplitter-build:v1:";
/** The `source` of spells the builder adds (so Edit build replaces only those). */
export const BUILDER_SPELL_SOURCE = "Character builder";
/** A spell the builder added ("Character builder", "Character builder · <book>"). */
const fromBuilder = (source: string) => source === BUILDER_SPELL_SOURCE || source.startsWith(`${BUILDER_SPELL_SOURCE} · `);

/** The sheet's limit for its features box and for the build it carries (model.mjs). */
export const SHEET_TEXT_LIMIT = 12000;
/** The builder's own features text stays within this, leaving room for the player's additions. */
const BUILT_FEATURES_BUDGET = 9000;
const SHORTENED = "Feature text above is shortened to fit the sheet. The builder's Read more has every feature in full.";

/** A feature's text cut at a sentence (or a word) to about `room` characters; "" when there is no room. */
function shortened(body: string, room: number): string {
  const text = body.replace(/\s+/g, " ").trim();
  if (text.length <= room) return text;
  if (room < 40) return "";
  const cut = text.slice(0, room);
  const sentence = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"));
  const at = sentence > room * 0.4 ? sentence + 1 : cut.lastIndexOf(" ");
  return `${cut.slice(0, at > 0 ? at : room).trimEnd()} …`;
}

/**
 * The text the builder writes into the sheet's features box: every feature, the proficiencies
 * and the source credits. A long character (a level 20 Druid's features run past 25,000
 * characters) is shortened one feature at a time, longest allowance first, and says so; names,
 * proficiencies and credits are never dropped. Nothing is cut silently.
 */
export function featuresText(sheet: BuiltSheet, credits: string[] = [], budget = BUILT_FEATURES_BUDGET): string {
  const tail = [sheet.proficiencies, credits.length ? `Sources: ${credits.join(" ")}` : ""].filter(Boolean).join("\n\n");
  // Sheets built before featureParts carry the one string only.
  const parts = sheet.featureParts ?? (sheet.features ? [{ head: sheet.features, body: "" }] : []);
  const whole = [parts.map((p) => (p.body ? `${p.head} ${p.body}` : p.head)).join("\n\n"), tail].filter(Boolean).join("\n\n");
  if (whole.length <= budget) return whole;
  for (const room of [1500, 1000, 700, 450, 300, 200, 120, 60, 0]) {
    const text = [parts.map((p) => [p.head, shortened(p.body, room)].filter(Boolean).join(" ")).join("\n\n"), SHORTENED, tail].filter(Boolean).join("\n\n");
    if (text.length <= budget) return text;
  }
  // Names alone still don't fit the budget: keep them all anyway (the caller checks the sheet's limit).
  return [parts.map((p) => p.head).join("\n\n"), SHORTENED, tail].filter(Boolean).join("\n\n");
}

/**
 * The build as the sheet carries it. The story is left out: it is the sheet's own Personality &
 * background text from then on, where the player keeps changing it. A build too large for the
 * sheet is refused, never cut (it would not read back).
 */
function buildSource(build: CharacterBuild): string {
  const source = BUILD_SOURCE + JSON.stringify({ ...build, story: undefined });
  if (source.length > SHEET_TEXT_LIMIT) throw new Error(`This build is too large to keep in the sheet (${source.length.toLocaleString("en-US")} of ${SHEET_TEXT_LIMIT.toLocaleString("en-US")} characters). Remove some choices, then save again.`);
  return source;
}

/** "8 Javelins" → { name: "Javelins", quantity: 8 }; "4 GP" → coins. */
export function kitItems(kit: string): { items: { name: string; quantity: number }[]; gp: number } {
  let gp = 0;
  const items: { name: string; quantity: number }[] = [];
  for (const raw of kit.split(/[;,]/)) {
    const part = raw.trim().replace(/^and\s+/i, "");
    if (!part) continue;
    const coins = /^(\d+)\s*GP$/i.exec(part);
    if (coins) {
      gp += Number(coins[1]);
      continue;
    }
    const counted = /^(\d+)\s+(.+)$/.exec(part);
    items.push(counted ? { name: counted[2]!.slice(0, 120), quantity: Number(counted[1]) } : { name: part.slice(0, 120), quantity: 1 });
  }
  return { items, gp };
}

/** The class's own spellcasting ability (never guessed from its primary abilities). */
const spellAbilityOf = (cls?: ClassRules) => (cls ? castingAbility(cls) : undefined);

/** The fields a build decides (everything else on the sheet is the player's). */
type SheetData = { cls?: ClassRules; background?: BackgroundRules; credits?: string[] };
function builtFields(build: CharacterBuild, result: BuildResult, data: SheetData) {
  const { sheet, scores } = result;
  const skills = new Set(result.skills ?? [...(data.background?.skills ?? []), ...build.classSkills]);
  const expertise = new Set(result.expertise ?? []);
  const hp = Number(sheet.hitPoints) || 1;
  // All the slots: the shared table plus Warlock Pact Magic at its level.
  const slots = result.slots.map((s) => ({ ...s }));
  if (result.pact.count) {
    const same = slots.find((s) => s.level === result.pact.level);
    if (same) same.max += result.pact.count;
    else slots.push({ level: result.pact.level, max: result.pact.count });
  }
  return {
    name: sheet.name || "New adventurer",
    species: sheet.race,
    classes: sheet.classLevel.slice(0, 120),
    background: sheet.background,
    level: result.level,
    edition: build.edition,
    scores,
    proficiency: Number(sheet.proficiency),
    saves: Object.fromEntries(ABILITIES.map((a) => [a.key, { rank: data.cls?.saves.includes(a.key) ? 1 : 0, extra: 0 }])) as PlaySheet["saves"],
    skills: Object.fromEntries(SKILLS.map((s) => [s.name, { rank: expertise.has(s.name) ? 2 : skills.has(s.name) ? 1 : 0, extra: result.skillExtras?.[s.name] ?? 0 }])) as PlaySheet["skills"],
    maxHp: hp,
    speed: sheet.speed,
    // The sheet's initiative value is what is added to the Dexterity modifier (Alert, half
    // proficiency), not the total: the app's sheet adds Dexterity itself when it shows and rolls
    // it (model.mjs rollSpec). The total was written here until 2026-12-28, which counted
    // Dexterity twice on every built character's sheet.
    initiative: Number(sheet.initiative) - Math.floor((scores.dex - 10) / 2),
    hitDice: sheet.hitDice.slice(0, 120),
    // Third-party and campaign content is credited on the sheet it went into.
    builtFeatures: featuresText(sheet, data.credits ?? []),
    spells: [
      ...result.spells.map((s) => ({ spell: s, note: "", prepared: true })),
      // In the spellbook but not prepared today.
      ...(result.bookOnly ?? []).map((s) => ({ spell: s, note: "Spellbook", prepared: false })),
      // Species, feat and subclass spells, with where they come from.
      ...(result.granted ?? []).map((g) => ({ ...g, prepared: true })),
    ].map(({ spell: s, note, prepared }) => ({
      name: s.name.slice(0, 120),
      level: s.level,
      prepared,
      description: s.desc.slice(0, 12000),
      formula: "",
      source: [BUILDER_SPELL_SOURCE, note, s.book].filter(Boolean).join(" · ").slice(0, 4000),
    })),
    resources: (result.resources ?? []).map((r) => ({ name: r.name.slice(0, 120), max: r.max, current: r.max, recovery: r.recovery })),
    slots: slots.sort((a, b) => a.level - b.level),
  };
}

/** The finished character sheet for a new build (the same sheet an import makes). */
export function toPlaySheet(build: CharacterBuild, result: BuildResult, data: SheetData): PlaySheet {
  const base = blankSheet();
  const f = builtFields(build, result, data);
  const { builtFeatures, slots, ...fields } = f;
  // The kit and purchases as items (SRD weight and price where known); coins are what's left.
  const items = result.items ?? kitItems(result.sheet.equipment).items.map((i) => ({ ...i, info: undefined, equipped: false }));
  const left = result.copper ?? kitItems(result.sheet.equipment).gp * 100;
  const playSheet: PlaySheet = {
    ...base,
    ...fields,
    hp: f.maxHp,
    // The Personality & background text: the personal details typed on Review (details.ts) and
    // quick character mode's story seed (trait, ideal, bond, flaw, hook), when there are any.
    ...(build.story ? { description: build.story.slice(0, SHEET_TEXT_LIMIT) } : {}),
    ac: Number(result.sheet.armorClass) || 10,
    spellAbility: result.spellAbility ?? spellAbilityOf(data.cls) ?? base.spellAbility,
    slots: slots.map((s) => ({ ...s, used: 0 })),
    equipment: items.map((i) => ({
      name: i.name.slice(0, 120),
      quantity: i.quantity,
      notes: "",
      weight: Math.min(9999, i.info?.weight ?? 0),
      equipped: i.equipped,
      ...(i.info?.copper ? { unitCopper: i.info.copper } : {}),
    })),
    attacks: (result.attacks ?? []).map((a) => ({ name: a.name, bonus: a.bonus, damage: a.damage, notes: a.notes })),
    inspiration: !!result.inspiration,
    coins: { ...base.coins, gp: Math.floor(left / 100), sp: Math.floor((left % 100) / 10), cp: left % 10 },
    features: builtFeatures,
    source: buildSource(build),
  };
  return sheetSchema.parse(playSheet);
}

/** What the previous build worked out, so a merge can tell the builder's values from the player's own. */
export type PreviousBuild = { result: BuildResult; credits?: string[] };
const isSpellRow = (notes: string) => notes === "spell attack" || /save DC/i.test(notes);
const sameRow = (a: { bonus: number; damage: string; notes: string }, b: { bonus: number; damage: string; notes: string }) => a.bonus === b.bonus && a.damage === b.damage && a.notes === b.notes;

/**
 * Armor Class and attack rows after an edit. A value the previous build wrote and the player
 * left alone follows the new build; a value the player changed on the sheet is kept and
 * reported in `kept`, so Review shows exactly what will be saved. Without the previous build
 * (older callers) the sheet's own values stay untouched, as before.
 */
export function mergeCombat(existing: PlaySheet, result: BuildResult, previous?: BuildResult): { ac: number; attacks: PlaySheet["attacks"]; kept: string[] } {
  if (!previous) return { ac: existing.ac, attacks: existing.attacks, kept: [] };
  const kept: string[] = [];
  const built = Number(result.sheet.armorClass) || existing.ac;
  const ownAc = existing.ac !== (Number(previous.sheet.armorClass) || existing.ac);
  if (ownAc && existing.ac !== built) kept.push(`Armor Class stays ${existing.ac}, as set on the sheet (the build works out ${built}).`);
  const now = (result.attacks ?? []).map((a) => ({ name: a.name.slice(0, 120), bonus: a.bonus, damage: a.damage, notes: a.notes }));
  const before = previous.attacks ?? [];
  const attacks: PlaySheet["attacks"] = [];
  for (const row of existing.attacks) {
    const was = before.find((a) => a.name === row.name);
    const next = now.find((a) => a.name === row.name);
    if (was && sameRow(was, row)) {
      // The builder's own row: follow the build, or drop a cantrip that is no longer chosen.
      if (next) attacks.push(next);
      else if (!isSpellRow(row.notes)) attacks.push(row);
    } else {
      attacks.push(row);
      if (next && !sameRow(next, row)) kept.push(`${row.name} keeps the sheet's own numbers (the build works out ${next.bonus >= 0 ? "+" : ""}${next.bonus}, ${next.damage}).`);
    }
  }
  // New rows the build adds: spells and the unarmed strike, and weapons the sheet actually carries.
  const carried = new Set(existing.equipment.map((e) => e.name.toLowerCase()));
  for (const row of now)
    if (!attacks.some((a) => a.name === row.name) && !existing.attacks.some((a) => a.name === row.name) && (isSpellRow(row.notes) || row.name === "Unarmed Strike" || carried.has(row.name.toLowerCase())))
      attacks.push(row);
  return { ac: ownAc ? existing.ac : built, attacks: attacks.slice(0, 50), kept };
}

/**
 * An existing sheet after its build was edited or levelled up. The build's fields are replaced;
 * everything the player owns is kept: damage taken (current HP keeps its distance from the
 * maximum), used slots, equipment, coins, notes, resources and spells the builder didn't add,
 * and any Armor Class or attack row changed on the sheet (mergeCombat). Text the player added
 * after the builder's features is kept after the new ones; if it cannot fit, the save is
 * refused with the reason instead of cutting it.
 *
 * `previous` is the previous build's result (preferred), or for older callers the features text
 * the builder wrote last time.
 */
export function applyBuild(
  existing: PlaySheet,
  build: CharacterBuild,
  result: BuildResult,
  data: SheetData,
  previous: PreviousBuild | string = "",
): PlaySheet {
  const f = builtFields(build, result, data);
  const { builtFeatures, slots, spells, resources, ...fields } = f;
  // Resources: the builder's set their maximum (uses left are kept); the player's own stay.
  const mergedResources = [
    ...resources.map((r) => {
      const old = existing.resources.find((x) => x.name === r.name);
      return old ? { ...r, current: Math.min(old.current, r.max) } : r;
    }),
    ...existing.resources.filter((x) => !resources.some((r) => r.name === x.name)),
  ];
  if (mergedResources.length > 50) throw new Error(`This character would have ${mergedResources.length} resources; the sheet holds 50. Remove some of your own on the sheet, then save again.`);
  // The player's own text: whatever follows the text the builder wrote last time. That text is
  // looked for as it is written today, as older versions wrote it, and as an older version cut it.
  const prior = typeof previous === "string" ? undefined : previous;
  const legacy = prior ? [prior.result.sheet.features, prior.result.sheet.proficiencies].filter(Boolean).join("\n\n") : "";
  const written = typeof previous === "string" ? [previous] : [featuresText(prior!.result.sheet, prior!.credits ?? []), legacy, legacy.slice(0, SHEET_TEXT_LIMIT)];
  const match = written.find((w) => w && existing.features.startsWith(w));
  const extra =
    match !== undefined
      ? // The builder's own credits line can follow the matched text; it is written afresh below.
        existing.features.slice(match.length).replace(/^\n\nSources: [^\n]*/, "")
      : existing.features && existing.features !== builtFeatures
        ? `\n\n${existing.features}`
        : "";
  // The builder's text gives way before the player's does.
  let features = builtFeatures + extra;
  if (features.length > SHEET_TEXT_LIMIT) features = featuresText(result.sheet, data.credits ?? [], Math.max(0, SHEET_TEXT_LIMIT - extra.length)) + extra;
  if (features.length > SHEET_TEXT_LIMIT)
    throw new Error(`Your own notes under Features are too long to keep beside the new features (${(features.length - SHEET_TEXT_LIMIT).toLocaleString("en-US")} characters over). Shorten them on the sheet, then save again.`);
  const kept = existing.spells.filter((s) => !fromBuilder(s.source));
  if (kept.length + spells.length > 200) throw new Error(`This character would have ${kept.length + spells.length} spells; the sheet holds 200. Remove some of your own on the sheet, then save again.`);
  const damage = Math.max(0, existing.maxHp - existing.hp);
  const combat = mergeCombat(existing, result, prior?.result);
  return sheetSchema.parse({
    ...existing,
    ...fields,
    hp: Math.max(0, f.maxHp - damage),
    ac: combat.ac,
    attacks: combat.attacks,
    spellAbility: result.spellAbility ?? spellAbilityOf(data.cls) ?? existing.spellAbility,
    slots: slots.map((s) => ({ ...s, used: Math.min(s.max, existing.slots.find((x) => x.level === s.level)?.used ?? 0) })),
    spells: [...kept, ...spells],
    resources: mergedResources,
    features,
    // The builder shows the sheet's own Personality & background text when it edits a sheet
    // (it puts it in `story`), so what was changed there is saved; a build without one leaves
    // the sheet's text alone.
    ...(typeof build.story === "string" ? { description: build.story.slice(0, SHEET_TEXT_LIMIT) } : {}),
    source: buildSource(build),
  });
}

/**
 * For a sheet being edited: the line that says what a save does to the initiative it shows, when
 * an earlier builder wrote the whole bonus, Dexterity included, into the sheet's initiative value
 * (the app's sheet then counted Dexterity twice). `builtBefore` is the initiative the sheet's own
 * build works out ("+3"); `result` is the build about to be saved. Nothing to say for a sheet
 * saved since, whose value is the bonus without Dexterity.
 */
export function initiativeCorrection(
  existing: { scores: { dex: number }; initiative: number },
  builtBefore: string,
  result: { sheet: { initiative: string } },
): string | undefined {
  const dexterity = Math.floor((existing.scores.dex - 10) / 2);
  if (!dexterity || existing.initiative !== Number(builtBefore)) return undefined;
  const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
  return `Initiative on the sheet ${sign(dexterity + existing.initiative)} → ${sign(Number(result.sheet.initiative))}: an earlier version of the builder counted Dexterity twice.`;
}

/** The build saved in a sheet's `source`, when the builder made it (v1 builds read as v2). */
/**
 * Whether the build a sheet carries is this build: the echo of saving it, not another character
 * or an older version. A DM's approval stamp and the rules version are added at the save, so
 * they are left out of the comparison, and so is the story: that is the sheet's own Personality &
 * background text, which the sheet does not keep in its build. The builder uses it to keep the
 * player on their step when the page keeps a changed copy before the account has answered.
 */
export function isSameBuild(stored: CharacterBuild | null, build: CharacterBuild): boolean {
  if (!stored) return false;
  const bare = (b: CharacterBuild | null) => JSON.stringify(b && { ...b, approval: undefined, calc: undefined, story: undefined });
  try {
    return bare(stored) === bare(readBuild(buildSource(build)));
  } catch {
    return false;
  }
}

export function readBuild(source: string): CharacterBuild | null {
  if (!source.startsWith(BUILD_SOURCE)) return null;
  try {
    const build = JSON.parse(source.slice(BUILD_SOURCE.length));
    if (build?.v !== 1 && build?.v !== 2) return null;
    // A story an earlier builder kept in the build is not read back: the sheet's own text is
    // the one the player has been changing since.
    const { story: _story, ...rest } = upgradeBuild(build);
    return rest;
  } catch {
    return null;
  }
}
